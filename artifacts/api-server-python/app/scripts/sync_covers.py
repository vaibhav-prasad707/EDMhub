"""Fill in album art for tracks that were imported before covers were stored.

    cd artifacts/api-server-python
    python -m app.scripts.sync_covers

Safe to re-run: only tracks without a cover are looked up.
"""
from sqlmodel import Session, SQLModel, select

from app.db.migrate import apply_migrations
from app.db.models import Track
from app.db.session import engine
from app.lib.spotify_client import spotify_client


def main() -> int:
    if not spotify_client.is_available():
        print("Spotify credentials are not configured.")
        return 1
    SQLModel.metadata.create_all(engine)
    apply_migrations(engine)
    with Session(engine) as session:
        tracks = session.exec(select(Track).where(Track.cover_url.is_(None), Track.spotify_id.is_not(None))).all()
        covers = spotify_client.album_covers([t.spotify_id for t in tracks])
        for t in tracks:
            if t.spotify_id in covers:
                t.cover_url = covers[t.spotify_id]
                session.add(t)
        session.commit()
    print(f"Added covers to {len(covers)} of {len(tracks)} tracks.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
