from typing import Optional
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Required: e.g. postgresql://postgres:pw@localhost:5432/edm_hub
    DATABASE_URL: str

    # Auth: sign session cookies with this secret (use a long random string).
    #   python -c "import secrets; print(secrets.token_urlsafe(48))"
    JWT_SECRET: str = Field(min_length=32)
    SESSION_HOURS: int = 24 * 7
    # Set to true when served over HTTPS (production).
    COOKIE_SECURE: bool = False

    # Spotify API credentials (server-side only)
    SPOTIPY_CLIENT_ID: Optional[str] = None
    SPOTIPY_CLIENT_SECRET: Optional[str] = None
    # Must be registered verbatim in the Spotify dashboard. Spotify only allows http for the
    # loopback IP literal, so use 127.0.0.1 (not localhost) and open the app at that address.
    SPOTIFY_REDIRECT_URI: str = "http://127.0.0.1:18796/api/spotify/callback"

    # Apple Music (MusicKit). Needs an Apple Developer account: create a MusicKit key at
    # https://developer.apple.com/account/resources/authkeys/list and fill in all three values.
    APPLE_MUSIC_TEAM_ID: Optional[str] = None
    APPLE_MUSIC_KEY_ID: Optional[str] = None
    # Contents of the .p8 file; newlines may be written as \n so it fits on one .env line.
    APPLE_MUSIC_PRIVATE_KEY: Optional[str] = None


settings = Settings()
