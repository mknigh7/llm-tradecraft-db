"""Downloading a feed. The one place the feed code fetches a feed from, so
a test replaces the fetch here."""

from llm_tradecraft_db.config import Settings
from llm_tradecraft_db.ingest.fetch import TOTAL_SECONDS, Fetched, fetch


def download(url: str, settings: Settings, *, total_seconds: float = TOTAL_SECONDS) -> Fetched:
    """The feed's bytes and where they came from after redirects, or a job
    failure. Capped at `feed_max_bytes`, and at `total_seconds` for the
    transfer; looking the host's name up is not under that limit."""
    return fetch(url, max_bytes=settings.feed_max_bytes, total_seconds=total_seconds)
