"""Authentication: Google Sign-In (free) + optional dev login, issuing our own JWT session tokens."""
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from .config import settings
from .db import get_db
from .models import User

bearer = HTTPBearer(auto_error=False)
ALGO = 'HS256'


def create_token(user: User) -> str:
    now = datetime.now(timezone.utc)
    payload = {'sub': str(user.id), 'iat': now, 'exp': now + timedelta(days=settings.jwt_expire_days)}
    return jwt.encode(payload, settings.jwt_secret, algorithm=ALGO)


def _user_from_token(token: str, db: Session) -> User | None:
    try:
        payload = jwt.decode(token, settings.jwt_secret, algorithms=[ALGO])
        return db.get(User, int(payload['sub']))
    except (jwt.PyJWTError, KeyError, ValueError):
        return None


def get_optional_user(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer), db: Session = Depends(get_db)
) -> User | None:
    return _user_from_token(creds.credentials, db) if creds else None


def get_current_user(user: User | None = Depends(get_optional_user)) -> User:
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, 'Sign in required')
    return user


def verify_google_credential(credential: str) -> dict:
    """Verify a Google Identity Services ID token. Google checks are free; needs GOOGLE_CLIENT_ID."""
    if not settings.google_client_id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, 'Google Sign-In is not configured on this server')
    from google.auth.transport import requests as google_requests
    from google.oauth2 import id_token

    try:
        info = id_token.verify_oauth2_token(credential, google_requests.Request(), settings.google_client_id)
    except ValueError as exc:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, f'Invalid Google credential: {exc}') from exc
    if not info.get('email_verified'):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, 'Google email is not verified')
    return info


def upsert_user(db: Session, *, email: str, name: str, picture: str = '', google_sub: str | None = None) -> User:
    user = None
    if google_sub:
        user = db.query(User).filter(User.google_sub == google_sub).one_or_none()
    if user is None:
        user = db.query(User).filter(User.email == email).one_or_none()
    if user is None:
        user = User(email=email, name=name, picture=picture, google_sub=google_sub)
        db.add(user)
    else:
        user.name = name or user.name
        user.picture = picture or user.picture
        user.google_sub = google_sub or user.google_sub
        user.last_login_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(user)
    return user


def user_public(user: User) -> dict:
    return {'id': user.id, 'email': user.email, 'name': user.name, 'picture': user.picture}
