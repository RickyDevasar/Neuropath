"""Turns course content into chunks (structure/layout-aware: one overview chunk per lesson and one
chunk per concept card), embeds them locally and stores them in Postgres/pgvector.

Run manually:  python -m app.rag.ingest [--force]
It also runs automatically in the background when the API starts."""
import hashlib
import html
import logging
import re
import sys

from sqlalchemy import delete, func, select

from .. import models
from ..config import settings
from ..content import ContentStore
from ..db import SessionLocal, init_db
from . import embeddings

log = logging.getLogger('neuralpath.ingest')
STATE = {'status': 'idle', 'chunks': 0, 'embedded': 0, 'detail': ''}


def clean(s) -> str:
    """HTML -> plain text."""
    s = re.sub(r'<\s*(br|/p|/li|/div)\s*/?>', '\n', str(s or ''), flags=re.I)
    s = re.sub(r'<li[^>]*>', '• ', s, flags=re.I)
    s = re.sub(r'<[^>]+>', '', s)
    s = html.unescape(s)
    return re.sub(r'[ \t]+', ' ', re.sub(r'\n\s*\n+', '\n', s)).strip()


def build_chunks(store: ContentStore) -> list[dict]:
    chunks = []
    for m in store.modules:
        for lesson in m['lessons']:
            overview = '\n'.join(filter(None, [
                clean(lesson.get('summary')),
                clean(lesson.get('simple')),
                'Analogy: ' + clean(lesson.get('analogy')) if lesson.get('analogy') else '',
                'Steps: ' + ' '.join(clean(s) for s in lesson.get('howItWorks', [])) if lesson.get('howItWorks') else '',
                'Key takeaways: ' + ' '.join(clean(t) for t in lesson.get('takeaways', [])) if lesson.get('takeaways') else '',
            ]))
            chunks.append({
                'module_id': m['id'], 'lesson_id': lesson['id'], 'concept_index': None, 'kind': 'overview',
                'title': lesson['title'], 'text': overview,
                'meta': {'lessonTitle': lesson['title'], 'simple': clean(lesson.get('simple')), 'analogy': clean(lesson.get('analogy'))},
            })
            for ci, c in enumerate(lesson.get('concepts', [])):
                parts = [
                    clean(c.get('simple')),
                    'Example: ' + clean(c.get('example')),
                    'In real life: ' + clean(c.get('realLife')),
                ]
                if c.get('formula'):
                    parts.append('Formula: ' + clean(c['formula']))
                if c.get('keywords'):
                    parts.append('Keywords: ' + ', '.join(c['keywords']))
                chunks.append({
                    'module_id': m['id'], 'lesson_id': lesson['id'], 'concept_index': ci, 'kind': 'concept',
                    'title': c['name'], 'text': '\n'.join(parts),
                    'meta': {
                        'lessonTitle': lesson['title'], 'simple': clean(c.get('simple')),
                        'example': clean(c.get('example')), 'realLife': clean(c.get('realLife')),
                        'formula': clean(c.get('formula')) if c.get('formula') else '',
                    },
                })
    for ch in chunks:
        key = f"{settings.embedding_model}|{ch['lesson_id']}|{ch['concept_index']}|{ch['title']}|{ch['text']}"
        ch['content_hash'] = hashlib.sha256(key.encode()).hexdigest()
    return chunks


def ingest(store: ContentStore, force: bool = False) -> dict:
    STATE.update(status='running', detail='')
    try:
        chunks = build_chunks(store)
        use_vectors = embeddings.available()
        with SessionLocal() as db:
            existing = set(db.scalars(select(models.ContentChunk.content_hash)))
            missing_vectors = db.scalar(
                select(func.count()).select_from(models.ContentChunk).where(models.ContentChunk.embedding.is_(None))
            ) or 0
            wanted = {c['content_hash'] for c in chunks}
            if not force and existing == wanted and not (use_vectors and missing_vectors):
                embedded = len(chunks) - missing_vectors
                STATE.update(status='ready', chunks=len(chunks), embedded=embedded, detail='up to date')
                return dict(STATE)

            vectors = [None] * len(chunks)
            if use_vectors:
                vectors = embeddings.embed_passages([f"{c['title']}. {c['text']}" for c in chunks])

            db.execute(delete(models.ContentChunk))
            db.add_all(models.ContentChunk(**c, embedding=v) for c, v in zip(chunks, vectors))
            db.commit()
        embedded = len(chunks) if use_vectors else 0
        STATE.update(status='ready', chunks=len(chunks), embedded=embedded,
                     detail='hybrid (vector + keyword)' if use_vectors else 'keyword only (embedding model unavailable)')
        log.info('Ingested %s chunks (%s with vectors)', len(chunks), embedded)
    except Exception as exc:  # noqa: BLE001
        log.exception('Ingestion failed')
        STATE.update(status='error', detail=str(exc))
    return dict(STATE)


if __name__ == '__main__':
    logging.basicConfig(level=logging.INFO)
    init_db()
    print(ingest(ContentStore(settings.content_dir), force='--force' in sys.argv))
