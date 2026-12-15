"""Hybrid retrieval: Postgres full-text search (keyword) + pgvector HNSW (semantic), fused with
Reciprocal Rank Fusion (RRF) — exactly the techniques taught in Module 05."""
import re
from dataclasses import dataclass

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import ContentChunk
from . import embeddings

STOP = set(
    'what whats is are the a an explain how does do work works working me tell about define definition meaning mean '
    'of in on to simple simply words why use used using can you please i want know learn understand difference between '
    'and or with for it its this that kya hai hota ka ki ke ko samjhao batao mujhe se aur give show vs versus'.split()
)
RRF_K = 60


@dataclass
class Hit:
    chunk: ContentChunk
    score: float
    keyword_rank: int | None
    vector_rank: int | None
    similarity: float | None


def _keyword(db: Session, query: str, limit: int) -> list[int]:
    words = [w for w in re.findall(r'[a-z0-9]+', query.lower()) if len(w) > 1 and w not in STOP][:12]
    if not words:
        return []
    tsq = func.to_tsquery('english', ' | '.join(words))  # OR-query: rank by how many terms match
    rank = func.ts_rank_cd(ContentChunk.tsv, tsq)
    rows = db.execute(
        select(ContentChunk.id).where(ContentChunk.tsv.op('@@')(tsq)).order_by(rank.desc()).limit(limit)
    ).all()
    return [r[0] for r in rows]


def _vector(db: Session, query: str, limit: int) -> list[tuple[int, float]]:
    qv = embeddings.embed_query(query)
    if qv is None:
        return []
    dist = ContentChunk.embedding.cosine_distance(qv)
    rows = db.execute(
        select(ContentChunk.id, dist.label('d')).where(ContentChunk.embedding.is_not(None)).order_by(dist).limit(limit)
    ).all()
    return [(r[0], 1 - float(r[1])) for r in rows]


def search(db: Session, query: str, top_k: int = 5, lesson_id: str | None = None) -> list[Hit]:
    kw = _keyword(db, query, 20)
    vec = _vector(db, query, 20)
    scores: dict[int, float] = {}
    kw_rank = {cid: i + 1 for i, cid in enumerate(kw)}
    vec_rank = {cid: i + 1 for i, (cid, _) in enumerate(vec)}
    sims = dict(vec)
    for cid, r in kw_rank.items():
        scores[cid] = scores.get(cid, 0) + 1 / (RRF_K + r)
    for cid, r in vec_rank.items():
        scores[cid] = scores.get(cid, 0) + 1 / (RRF_K + r)
    if not scores:
        return []
    chunks = {c.id: c for c in db.scalars(select(ContentChunk).where(ContentChunk.id.in_(scores)))}
    if lesson_id:  # small boost for the lesson the learner is currently reading
        for cid, c in chunks.items():
            if c.lesson_id == lesson_id:
                scores[cid] += 0.002
    ranked = sorted(scores, key=scores.get, reverse=True)[:top_k]
    return [Hit(chunks[c], scores[c], kw_rank.get(c), vec_rank.get(c), sims.get(c)) for c in ranked if c in chunks]


def is_confident(hits: list[Hit]) -> bool:
    """Guard against answering questions the course doesn't cover."""
    if not hits:
        return False
    top = hits[0]
    if top.keyword_rank is not None:
        return True
    return (top.similarity or 0) >= 0.72
