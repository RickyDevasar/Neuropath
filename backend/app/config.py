"""App settings, read from environment variables or a .env file (see .env.example)."""
from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[2]  # neuralpath/


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=(PROJECT_ROOT / '.env', '.env'), extra='ignore')

    # Database (free, local Postgres + pgvector via Docker)
    database_url: str = 'postgresql+psycopg://neuralpath:neuralpath@localhost:5432/neuralpath'

    @field_validator('database_url', mode='before')
    @classmethod
    def _normalize_database_url(cls, value: str) -> str:
        """Accept standard postgres:// or postgresql:// URLs from cloud hosts and use the psycopg3 driver."""
        if isinstance(value, str):
            value = value.strip()
            for prefix in ('postgres://', 'postgresql://'):
                if value.startswith(prefix):
                    return 'postgresql+psycopg://' + value[len(prefix):]
        return value

    # Where the lesson JSON and the static frontend live
    content_dir: Path = PROJECT_ROOT / 'content'
    frontend_dir: Path = PROJECT_ROOT / 'frontend'

    # Auth
    jwt_secret: str = 'dev-only-change-me'
    jwt_expire_days: int = 7
    google_client_id: str = ''   # free: create an OAuth "Web application" client in Google Cloud Console
    dev_login: bool = True       # "Continue as demo user" button for local learning; set false when deploying

    # Free local embeddings (fastembed / ONNX, runs on CPU, no API key)
    embedding_model: str = 'BAAI/bge-small-en-v1.5'
    embedding_dim: int = 384
    model_cache_dir: Path = Path.home() / '.cache' / 'fastembed'

    # OpenAI (paid, optional). Until a real key is added, the tutor answers straight from the course text.
    openai_api_key: str = 'myopenai_key'
    openai_model: str = 'gpt-6-luna'      # cheap model; change to any chat model your account can use
    openai_timeout_s: float = 30.0
    openai_max_output_tokens: int = 600

    # Tutor limits
    tutor_rate_limit_per_min: int = 20
    tutor_max_question_chars: int = 1000

    @property
    def openai_enabled(self) -> bool:
        """True only for a real-looking key (OpenAI keys start with 'sk-'); placeholders are ignored."""
        return self.openai_api_key.strip().startswith('sk-')


settings = Settings()
