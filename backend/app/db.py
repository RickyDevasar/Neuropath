"""Database engine, session factory and schema bootstrap (Postgres + pgvector)."""
from collections.abc import Iterator

from sqlalchemy import create_engine, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import settings

engine = create_engine(settings.database_url, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db() -> Iterator[Session]:
    """FastAPI dependency: one session per request."""
    with SessionLocal() as session:
        yield session


def init_db() -> None:
    """Enable pgvector and create tables/indexes if they don't exist yet.
    (For a learning project this replaces migrations; add Alembic later if the schema evolves.)"""
    from . import models  # noqa: F401  (register models on Base.metadata)

    with engine.begin() as conn:
        conn.execute(text('CREATE EXTENSION IF NOT EXISTS vector'))
    Base.metadata.create_all(engine)
