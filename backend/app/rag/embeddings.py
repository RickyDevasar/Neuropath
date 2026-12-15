"""Free, local text embeddings with fastembed (ONNX on CPU). No API key, no cost.
If the model can't be loaded (e.g. offline on first run), the tutor falls back to keyword search."""
import logging
import threading

from ..config import settings

log = logging.getLogger('neuralpath.embeddings')
_model = None
_failed: str | None = None
_lock = threading.Lock()


def _load():
    global _model, _failed
    with _lock:
        if _model is not None or _failed is not None:
            return _model
        try:
            from fastembed import TextEmbedding

            settings.model_cache_dir.mkdir(parents=True, exist_ok=True)
            _model = TextEmbedding(model_name=settings.embedding_model, cache_dir=str(settings.model_cache_dir))
            log.info('Loaded embedding model %s', settings.embedding_model)
        except Exception as exc:  # noqa: BLE001 - any failure means "no vectors", not a crash
            _failed = f'{type(exc).__name__}: {exc}'
            log.warning('Embedding model unavailable, using keyword-only search (%s)', _failed)
        return _model


def available() -> bool:
    return _load() is not None


def status() -> dict:
    return {'model': settings.embedding_model, 'loaded': _model is not None, 'error': _failed}


def embed_passages(texts: list[str]) -> list[list[float]]:
    model = _load()
    if model is None:
        raise RuntimeError('embedding model unavailable')
    return [v.tolist() for v in model.passage_embed(texts)]


def embed_query(text: str) -> list[float] | None:
    model = _load()
    if model is None:
        return None
    return next(iter(model.query_embed([text]))).tolist()
