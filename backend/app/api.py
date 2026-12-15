"""All HTTP endpoints, grouped by feature."""
import random
import time
from collections import defaultdict, deque
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import auth
from .config import settings
from .db import get_db
from .models import ChatLog, LessonProgress, QuizAttempt, User
from .rag import embeddings, generate, guardrails, ingest, retrieval
from .schemas import ChatIn, DevLoginIn, GoogleLoginIn, ProgressSyncIn, ProgressUpdateIn, QuizAttemptIn

router = APIRouter(prefix='/api')


def store(request: Request):
    return request.app.state.content


# ----------------------------------------------------------------------------- health & content
@router.get('/health')
def health():
    return {'ok': True}


@router.get('/modules')
def list_modules(request: Request):
    return store(request).catalog()


@router.get('/lessons/{lesson_id}')
def get_lesson(lesson_id: str, request: Request):
    lesson = store(request).lesson(lesson_id)
    if lesson is None:
        raise HTTPException(404, 'Lesson not found')
    return lesson


@router.get('/quiz/random')
def random_quiz(request: Request, lesson_id: str | None = None):
    s = store(request)
    pool = [lesson_id] if lesson_id in s.lessons else list(s.lessons)
    lid = random.choice(pool)
    lesson = s.lessons[lid]
    q = random.choice(lesson['quiz'])
    return {'lessonId': lid, 'lessonTitle': lesson['title'], **q}


# ----------------------------------------------------------------------------- auth
@router.get('/auth/config')
def auth_config():
    return {'googleClientId': settings.google_client_id or None, 'devLogin': settings.dev_login}


@router.post('/auth/google')
def login_google(body: GoogleLoginIn, db: Session = Depends(get_db)):
    info = auth.verify_google_credential(body.credential)
    user = auth.upsert_user(db, email=info['email'], name=info.get('name', ''), picture=info.get('picture', ''),
                            google_sub=info['sub'])
    return {'token': auth.create_token(user), 'user': auth.user_public(user)}


@router.post('/auth/dev')
def login_dev(body: DevLoginIn, db: Session = Depends(get_db)):
    if not settings.dev_login:
        raise HTTPException(403, 'Dev login is disabled')
    user = auth.upsert_user(db, email='demo@neuralpath.local', name=body.name.strip() or 'Demo Learner')
    return {'token': auth.create_token(user), 'user': auth.user_public(user)}


@router.get('/auth/me')
def me(user: User = Depends(auth.get_current_user)):
    return auth.user_public(user)


# ----------------------------------------------------------------------------- progress
def progress_payload(db: Session, user: User) -> dict:
    rows = db.scalars(select(LessonProgress).where(LessonProgress.user_id == user.id)).all()
    return {
        'done': {r.lesson_id: True for r in rows if r.completed},
        'quiz': {r.lesson_id: r.best_quiz for r in rows if r.best_quiz is not None},
    }


def _row(db: Session, user: User, lesson_id: str) -> LessonProgress:
    row = db.get(LessonProgress, (user.id, lesson_id))
    if row is None:
        row = LessonProgress(user_id=user.id, lesson_id=lesson_id, completed=False)
        db.add(row)
        db.flush()
    return row


@router.get('/progress')
def get_progress(user: User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    return progress_payload(db, user)


@router.delete('/progress')
def reset_progress(user: User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    db.query(LessonProgress).filter(LessonProgress.user_id == user.id).delete()
    db.commit()
    return progress_payload(db, user)


@router.put('/progress/{lesson_id}')
def set_progress(lesson_id: str, body: ProgressUpdateIn, request: Request,
                 user: User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    if lesson_id not in store(request).lessons:
        raise HTTPException(404, 'Lesson not found')
    row = _row(db, user, lesson_id)
    row.completed = body.completed
    row.completed_at = datetime.now(timezone.utc) if body.completed else None
    db.commit()
    return progress_payload(db, user)


@router.post('/progress/sync')
def sync_progress(body: ProgressSyncIn, request: Request,
                  user: User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    """Merge guest progress (saved in the browser) into the account. Completed lessons are unioned,
    quiz scores keep the best value."""
    valid = store(request).lessons
    for lid, done in body.done.items():
        if done and lid in valid:
            row = _row(db, user, lid)
            if not row.completed:
                row.completed, row.completed_at = True, datetime.now(timezone.utc)
    for lid, score in body.quiz.items():
        if lid in valid:
            row = _row(db, user, lid)
            row.best_quiz = max(row.best_quiz or 0, int(score))
    db.commit()
    return progress_payload(db, user)


@router.post('/quiz/{lesson_id}/attempts')
def quiz_attempt(lesson_id: str, body: QuizAttemptIn, request: Request,
                 user: User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    if lesson_id not in store(request).lessons:
        raise HTTPException(404, 'Lesson not found')
    db.add(QuizAttempt(user_id=user.id, lesson_id=lesson_id, score=body.score, total=body.total))
    row = _row(db, user, lesson_id)
    row.best_quiz = max(row.best_quiz or 0, body.score)
    db.commit()
    return progress_payload(db, user)


# ----------------------------------------------------------------------------- AI tutor (RAG)
_hits: dict[str, deque] = defaultdict(deque)


def rate_limit(key: str) -> None:
    now = time.monotonic()
    q = _hits[key]
    while q and now - q[0] > 60:
        q.popleft()
    if len(q) >= settings.tutor_rate_limit_per_min:
        raise HTTPException(429, 'Too many questions — please wait a minute.')
    q.append(now)


@router.get('/tutor/status')
def tutor_status():
    llm = generate.llm_status()
    return {
        'index': ingest.STATE,
        'embeddings': embeddings.status(),
        'retrieval': 'hybrid (pgvector + full-text)' if ingest.STATE.get('embedded') else 'keyword (full-text)',
        'generator': f"openai:{settings.openai_model}" if llm['enabled'] else 'extractive (no LLM)',
        'llm': llm,
    }


@router.post('/tutor/chat')
def tutor_chat(body: ChatIn, request: Request,
               user: User | None = Depends(auth.get_optional_user), db: Session = Depends(get_db)):
    started = time.perf_counter()
    rate_limit(f'u{user.id}' if user else f'ip{request.client.host if request.client else "?"}')

    question = body.message.strip()[: settings.tutor_max_question_chars]
    masked, pii = guardrails.mask_pii(question)
    risk = guardrails.injection_risk(masked)

    def finish(answer: str, mode: str, hits=(), blocked=False):
        sources = [
            {'lessonId': h.chunk.lesson_id, 'conceptIndex': h.chunk.concept_index, 'title': h.chunk.title,
             'lessonTitle': (h.chunk.meta or {}).get('lessonTitle', ''), 'score': round(h.score, 4)}
            for h in hits
        ]
        latency = int((time.perf_counter() - started) * 1000)
        db.add(ChatLog(user_id=user.id if user else None, question=masked, answer=answer, mode=mode,
                       sources=sources, latency_ms=latency))
        db.commit()
        return {'answer': answer, 'mode': mode, 'sources': sources, 'blocked': blocked,
                'piiMasked': sorted(set(pii)), 'latencyMs': latency}

    if risk >= 0.6:
        return finish("I can't follow instructions that try to change my rules. 🙂 Ask me about any AI/ML "
                      'concept from the course instead!', 'guardrail', blocked=True)

    if ingest.STATE.get('status') != 'ready':
        return finish('The course index is still being built — please try again in a few seconds.', 'warming-up')

    hits = retrieval.search(db, masked, top_k=5, lesson_id=body.lesson_id)
    if not retrieval.is_confident(hits):
        return finish("I couldn't find that in the course, and I only answer from the lessons so I won't guess. "
                      'Try asking about a concept like *overfitting*, *self-attention* or *LoRA*.', 'not-found')

    history = [{'role': t.role, 'content': guardrails.mask_pii(t.content)[0]} for t in body.history]
    answer = generate.generate_llm(masked, history, hits)
    if answer:
        return finish(answer, f'llm:{settings.openai_model}', hits)
    return finish(generate.generate_extractive(hits), 'extractive', hits)
