"""Fill in album art for tracks that were imported before covers were stored.

    cd artifacts/api-server-python
    python -m app.scripts.sync_covers

Saves every 50 tracks and prints progress with a running ETA, so it can be stopped (Ctrl-C) and
re-run at any time: only tracks without a cover are looked up.
"""
import time

from sqlmodel import Session, SQLModel, select

from app.db.migrate import apply_migrations
from app.db.models import Track
from app.db.session import engine
from app.lib.spotify_client import spotify_client

SAVE_EVERY = 50


def main() -> int:
    if not spotify_client.is_available():
        print("Spotify credentials are not configured.")
        return 1
    SQLModel.metadata.create_all(engine)
    apply_migrations(engine)
    started = time.monotonic()
    found = failed = 0
    with Session(engine) as session:
        tracks = session.exec(select(Track).where(Track.cover_url.is_(None), Track.spotify_id.is_not(None))).all()
        total = len(tracks)
        print(f"{total} tracks need a cover.", flush=True)
        try:
            for i, track in enumerate(tracks, 1):
                try:
                    cover = spotify_client.album_cover(track.spotify_id)
                except Exception as exc:  # rate limit, network, unknown id: keep going
                    failed += 1
                    print(f"  skip {track.id}: {str(exc)[:100]}", flush=True)
                    cover = None
                if cover:
                    track.cover_url = cover
                    session.add(track)
                    found += 1
                if i % SAVE_EVERY == 0 or i == total:
                    session.commit()
                    elapsed = time.monotonic() - started
                    rate = i / elapsed
                    eta = (total - i) / rate if rate else 0
                    print(f"  {i}/{total} done, {found} covers saved, {failed} errors, "
                          f"{rate:.1f} tracks/s, ~{eta / 60:.1f} min left", flush=True)
        except KeyboardInterrupt:
            session.commit()
            print(f"Interrupted. Saved {found} covers; re-run to continue.", flush=True)
            return 130
    print(f"Added covers to {found} of {total} tracks ({failed} errors).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
