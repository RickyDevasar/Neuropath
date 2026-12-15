"""NeuralPath API entry point.  Run:  uvicorn app.main:app --reload   (from the backend/ folder)"""
import logging
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from .api import router
from .config import settings
from .content import ContentStore
from .db import init_db
from .rag import ingest

logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(name)s: %(message)s')
log = logging.getLogger('neuralpath')


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.content = ContentStore(settings.content_dir)
    init_db()
    if settings.jwt_secret == 'dev-only-change-me':
        log.warning('JWT_SECRET is the development default — set a long random value before deploying.')
    # Build/refresh the RAG index in the background so the site is usable immediately.
    threading.Thread(target=ingest.ingest, args=(app.state.content,), daemon=True).start()
    yield


app = FastAPI(title='NeuralPath API', version='2.0.0', lifespan=lifespan)
app.include_router(router)

# Serve the frontend (index.html, css, js) from the same origin -> no CORS setup needed.
app.mount('/', StaticFiles(directory=settings.frontend_dir, html=True), name='frontend')
