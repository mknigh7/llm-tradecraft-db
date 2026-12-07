"""Reading a feed without storing anything of it: what `feeds test` prints
and what `POST /feeds/check` answers (design 6.12)."""

from llm_tradecraft_db.config import Settings
from llm_tradecraft_db.feeds import source
from llm_tradecraft_db.feeds.parse import Parsed, parse
from llm_tradecraft_db.ingest.fetch import TOTAL_SECONDS


def read(url: str, settings: Settings, *, total_seconds: float = TOTAL_SECONDS) -> Parsed:
    """The entries of the feed at an address, all of them.

    Raises a job failure for a fetch that fails and `FeedError` for what is
    not a feed; both carry a failure code. The caller has checked the
    address's form with `check_url`.
    """
    fetched = source.download(url, settings, total_seconds=total_seconds)
    # Relative links are resolved against where the feed came from.
    return parse(fetched.body, fetched.url)
