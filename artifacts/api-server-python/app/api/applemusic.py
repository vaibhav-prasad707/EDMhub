"""Connect a user's Apple Music account so the browser can stream full tracks (MusicKit JS).

Apple's flow differs from Spotify's: there is no redirect or refresh token. The server signs a
short-lived developer token (ES256, from your MusicKit key), the browser runs MusicKit's consent
popup and receives a Music User Token, and posts it here once so the server can verify it with
Apple and remember the link. The user token is not stored; MusicKit keeps it in the browser.
"""
import time
from typing import Optional

import jwt
import requests
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlmodel import Session

from app.api.deps import get_current_user
from app.core.config import settings
from app.db.models import AppleMusicLink, User
from app.db.session import get_session

router = APIRouter(prefix="/applemusic")

STOREFRONT_URL = "https://api.music.apple.com/v1/me/storefront"
DEVELOPER_TOKEN_SECONDS = 60 * 60  # Apple allows up to 6 months; the browser just asks again


class DeveloperTokenOut(BaseModel):
    token: str
    expiresIn: int


class StatusOut(BaseModel):
    connected: bool
    storefront: Optional[str] = None


class LinkIn(BaseModel):
    musicUserToken: str = Field(min_length=1, max_length=4096)


def _private_key() -> Optional[str]:
    key = settings.APPLE_MUSIC_PRIVATE_KEY
    return key.replace("\\n", "\n").strip() if key else None


def _require_configured() -> None:
    if not (settings.APPLE_MUSIC_TEAM_ID and settings.APPLE_MUSIC_KEY_ID and _private_key()):
        raise HTTPException(status_code=503, detail="Apple Music is not configured on this server")


def make_developer_token() -> str:
    _require_configured()
    now = int(time.time())
    try:
        return jwt.encode(
            {"iss": settings.APPLE_MUSIC_TEAM_ID, "iat": now, "exp": now + DEVELOPER_TOKEN_SECONDS},
            _private_key(),
            algorithm="ES256",
            headers={"kid": settings.APPLE_MUSIC_KEY_ID},
        )
    except (ValueError, jwt.PyJWTError):
        raise HTTPException(status_code=503, detail="Apple Music key is invalid")


@router.get("/developer-token", response_model=DeveloperTokenOut)
def developer_token(user: User = Depends(get_current_user)):
    return DeveloperTokenOut(token=make_developer_token(), expiresIn=DEVELOPER_TOKEN_SECONDS)


@router.get("/status", response_model=StatusOut)
def status(session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    link = session.get(AppleMusicLink, user.id)
    return StatusOut(connected=link is not None, storefront=link.storefront if link else None)


@router.post("/link", response_model=StatusOut)
def link(body: LinkIn, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    """Verify the Music User Token with Apple, then record the link."""
    try:
        resp = requests.get(
            STOREFRONT_URL,
            headers={"Authorization": f"Bearer {make_developer_token()}", "Music-User-Token": body.musicUserToken},
            timeout=15,
        )
    except requests.RequestException:
        raise HTTPException(status_code=502, detail="Could not reach Apple Music")
    if resp.status_code in (401, 403):
        raise HTTPException(status_code=400, detail="Apple Music rejected the token")
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail="Apple Music request failed")
    data = resp.json().get("data") or []
    storefront = data[0].get("id") if data else None

    row = session.get(AppleMusicLink, user.id)
    if row is None:
        row = AppleMusicLink(user_id=user.id, storefront=storefront)
    else:
        row.storefront = storefront
    session.add(row)
    session.commit()
    return StatusOut(connected=True, storefront=storefront)


@router.delete("/link", status_code=204)
def disconnect(session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    row = session.get(AppleMusicLink, user.id)
    if row:
        session.delete(row)
        session.commit()
