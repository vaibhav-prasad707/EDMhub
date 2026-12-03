import logging
import time
from typing import List, Optional

import requests

from app.lib.text import fold

logger = logging.getLogger(__name__)

SEARCH_URL = "https://api.deezer.com/search/artist"
# Deezer allows ~50 requests / 5 seconds; stay well under it.
MIN_INTERVAL_SECONDS = 0.25


def format_count(n: int) -> str:
    """4_200_000 -> '4.2M', 130_464 -> '130K', 950 -> '950'."""
    if n >= 1_000_000:
        return f"{n / 1_000_000:.1f}".rstrip("0").rstrip(".") + "M"
    if n >= 1_000:
        return f"{round(n / 1_000)}K"
    return str(n)


class DeezerClient:
    """Fan counts from the public Deezer API (no key). Spotify no longer returns follower counts to
    dev-mode apps, so this is the audience figure shown on artist cards."""

    def __init__(self, min_interval: float = MIN_INTERVAL_SECONDS):
        self._min_interval = min_interval
        self._last_call = 0.0

    def fan_count(self, artist_name: str) -> Optional[int]:
        """Fans of the best exact-name match (the most popular one if the name is shared), or None."""
        wanted = fold(artist_name)
        for attempt in range(3):
            wait = self._min_interval - (time.monotonic() - self._last_call)
            if wait > 0:
                time.sleep(wait)
            self._last_call = time.monotonic()
            try:
                resp = requests.get(SEARCH_URL, params={"q": artist_name, "limit": 10}, timeout=15)
                resp.raise_for_status()
                body = resp.json()
            except (requests.RequestException, ValueError) as exc:
                logger.warning("Deezer request failed (%s); retrying", exc)
                time.sleep(2 ** attempt)
                continue
            if "error" in body:  # e.g. quota exceeded
                time.sleep(5 * (attempt + 1))
                continue
            exact: List[int] = [r.get("nb_fan", 0) for r in body.get("data", []) if fold(r.get("name", "")) == wanted]
            return max(exact) if exact else None
        logger.warning("Giving up on Deezer lookup for %s", artist_name)
        return None


deezer_client = DeezerClient()
