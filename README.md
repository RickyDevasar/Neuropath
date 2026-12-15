# NeuralPath v2 — Interactive AI/ML Tutor (FastAPI + Postgres + pgvector)

A learning project: an interactive AI/ML course website with a real backend.
Everything runs on your own computer. The only paid (optional) part is OpenAI for AI-written tutor
answers — until you add a real key, the tutor answers straight from the course text for free.

| Part | Technology | Cost |
|---|---|---|
| Website | Plain HTML/CSS/JS (lazy-loaded labs) | free |
| API | FastAPI (Python) | free |
| Database | PostgreSQL 17 + pgvector (Docker image `pgvector/pgvector`) | free, open source |
| Embeddings | `fastembed` + `BAAI/bge-small-en-v1.5` (runs locally on CPU) | free |
| Login | Google Sign-In (Google Identity Services) + optional demo login | free |
| AI answers (optional) | OpenAI chat model (default `gpt-6-luna`) | paid, pay-as-you-go (~$0.001 per question) |

## Folder structure

```
neuralpath/
├── docker-compose.yml        # db (pgvector) + api
├── .env.example              # copy to .env
├── content/                  # ALL lesson text as JSON (edit these to change lessons)
│   ├── ml.json  dl.json  nlp.json  genai.json  rag.json
├── frontend/                 # served by FastAPI at http://localhost:8000
│   ├── index.html
│   ├── css/style.css
│   └── js/
│       ├── core.js           # helper toolkit for labs + lazy lab loader
│       ├── api.js            # fetch wrapper + login session
│       ├── app.js            # router, lessons, quiz, progress, search, auth, tutor chat
│       └── widgets/          # interactive labs only (one file per module, loaded on demand)
│           └── m1-ml.js … m5-rag.js
└── backend/
    ├── Dockerfile
    ├── requirements.txt
    └── app/
        ├── main.py           # app startup, serves frontend, starts RAG indexing
        ├── config.py         # settings from .env
        ├── db.py             # SQLAlchemy engine, creates tables + pgvector extension
        ├── models.py         # users, lesson_progress, quiz_attempts, content_chunks, chat_logs
        ├── content.py        # loads content/*.json
        ├── auth.py           # Google token verification + JWT sessions
        ├── schemas.py        # request bodies
        ├── api.py            # all /api routes
        └── rag/
            ├── ingest.py     # chunk lessons -> embed locally -> store in pgvector
            ├── embeddings.py # fastembed wrapper (free, local)
            ├── retrieval.py  # hybrid search: full-text + pgvector (HNSW), RRF fusion
            ├── generate.py   # OpenAI answer (when a real key is set) or extractive answer
            └── guardrails.py # PII masking + prompt-injection check
```

## Quick start (Docker — easiest)

Requirements: [Docker Desktop](https://www.docker.com/products/docker-desktop/) (free).

```bash
cd neuralpath
cp .env.example .env          # Windows: copy .env.example .env
docker compose up --build
```

Open **http://localhost:8000**. On first start the API downloads the small embedding model (~70 MB) and
indexes the course (a few seconds). Click **Sign in → Continue as demo user** to test saving progress.

### Turning on AI answers with OpenAI (when you buy credits)

1. Create an API key at <https://platform.openai.com/api-keys> and add credit (Billing).
2. Open `.env` and replace the placeholder:
   ```
   OPENAI_API_KEY=myopenai_key      ->      OPENAI_API_KEY=sk-...your real key...
   ```
   (Optional) change `OPENAI_MODEL` to any chat model your account can use.
3. Restart: `docker compose restart api` (or restart uvicorn).

The header of the tutor chat changes to **"AI answers · gpt-…"**. While the key is still the placeholder
(or if OpenAI is unreachable / out of credit), Neo automatically falls back to answers taken directly from
the course, so nothing breaks. Keep your key only in `.env` — never put it in frontend code or Git.

## Run without Docker for the API (good for development)

```bash
docker compose up -d db                          # just the database
cd backend
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload                    # http://localhost:8000
```
No Docker at all? Install PostgreSQL 16/17 and the pgvector extension, create a database/user
`neuralpath`/`neuralpath`, and keep `DATABASE_URL` in `.env` pointing to it.

## Free Google Sign-In setup (optional)

1. Go to <https://console.cloud.google.com/> → create a project (free).
2. **APIs & Services → OAuth consent screen** → External → fill app name + your email.
3. **Credentials → Create credentials → OAuth client ID → Web application**.
4. **Authorized JavaScript origins**: `http://localhost:8000`.
5. Copy the Client ID into `.env` → `GOOGLE_CLIENT_ID=...apps.googleusercontent.com`, restart the API.

## API overview

| Method | Path | What it does |
|---|---|---|
| GET | `/api/modules` | course map (modules, lessons, concept names) |
| GET | `/api/lessons/{id}` | full lesson text, quiz, prev/next |
| GET | `/api/quiz/random` | random quiz question |
| GET | `/api/auth/config` | which login options are enabled |
| POST | `/api/auth/google` | exchange Google credential for a session token |
| POST | `/api/auth/dev` | demo login (only when `DEV_LOGIN=true`) |
| GET | `/api/auth/me` | current user |
| GET / DELETE | `/api/progress` | read / reset progress |
| PUT | `/api/progress/{lesson_id}` | mark lesson complete / incomplete |
| POST | `/api/progress/sync` | merge browser progress into the account |
| POST | `/api/quiz/{lesson_id}/attempts` | record a quiz score |
| POST | `/api/tutor/chat` | ask Neo (RAG over the course) |
| GET | `/api/tutor/status` | index size, retrieval + generator mode |

Interactive API docs: **http://localhost:8000/docs**

## How the AI tutor works (the course's Module 05, for real)

1. **Chunking** — each lesson overview and each concept card becomes one chunk (`rag/ingest.py`).
2. **Embeddings** — chunks are embedded locally with `bge-small-en-v1.5` (384-dim) and stored in a
   `vector(384)` column with an **HNSW** index.
3. **Hybrid retrieval** — Postgres full-text search (keyword) + pgvector cosine search (meaning),
   merged with **Reciprocal Rank Fusion** (`rag/retrieval.py`).
4. **Guardrails** — personal data is masked and prompt-injection attempts are blocked before retrieval.
5. **Answer** — an OpenAI model writes a grounded answer from the retrieved context (only the top 5
   chunks are sent, so each question costs a fraction of a cent), or — without a real key — an extractive
   answer is built from the best chunk. Sources link back to the lessons.
6. **Observability** — every question is logged in `chat_logs` (mode, sources, latency).

## Editing content

Change any text in `content/*.json` and restart the API — the RAG index re-builds automatically
(only when the content actually changed). Lab code lives in `frontend/js/widgets/`.

## Troubleshooting

- **"Can't load the course"** — the API isn't running; check `docker compose logs api`.
- **Tutor says "index is still being built"** — wait a few seconds after first start.
- **Tutor in keyword-only mode** — the embedding model couldn't download (offline). It retries on next start.
- **Port 5432 already in use** — stop your local Postgres or change the port mapping in `docker-compose.yml`.
