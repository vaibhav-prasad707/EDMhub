"""Fill in every artist's audience size (Deezer fan count).

    cd artifacts/api-server-python
    python -m app.scripts.sync_followers

Spotify no longer exposes follower counts to dev-mode apps, so artists show "—" until this runs.
Artists Deezer has no exact-name match for keep whatever they had. Safe to re-run.
"""
from sqlmodel import Session, select

from app.db.session import engine
from app.db.models import Artist
from app.lib.deezer_client import deezer_client, format_count


def main() -> int:
    updated, missing = 0, []
    with Session(engine) as session:
        for artist in session.exec(select(Artist).order_by(Artist.sort_order)).all():
            fans = deezer_client.fan_count(artist.name)
            if fans is None:
                missing.append(artist.name)
                continue
            artist.followers = format_count(fans)
            session.add(artist)
            updated += 1
            if updated % 25 == 0:
                session.commit()
                print(f"  {updated} done...", flush=True)
        session.commit()
    print(f"Updated {updated} artists.")
    if missing:
        print(f"No Deezer match for {len(missing)}: " + ", ".join(missing))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
