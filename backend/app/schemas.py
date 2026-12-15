"""Request/response schemas."""
from pydantic import BaseModel, Field


class GoogleLoginIn(BaseModel):
    credential: str


class DevLoginIn(BaseModel):
    name: str = Field(default='Demo Learner', max_length=80)


class ProgressUpdateIn(BaseModel):
    completed: bool


class ProgressSyncIn(BaseModel):
    done: dict[str, bool] = {}
    quiz: dict[str, int] = {}


class QuizAttemptIn(BaseModel):
    score: int = Field(ge=0, le=50)
    total: int = Field(ge=1, le=50)


class ChatTurn(BaseModel):
    role: str = Field(pattern='^(user|assistant)$')
    content: str = Field(max_length=4000)


class ChatIn(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    history: list[ChatTurn] = Field(default_factory=list, max_length=20)
    lesson_id: str | None = None
