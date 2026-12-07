"""The seed list of feeds, `deploy/feeds.toml`: it is what `feeds import`
takes, and its aggregators never confirm automatically. Nothing is fetched."""

from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from llm_tradecraft_db.db.enums import FeedKind
from llm_tradecraft_db.db.models import Feed
from llm_tradecraft_db.feeds import admin
from llm_tradecraft_db.ingest.urls import normalize

SEED = Path(__file__).resolve().parent.parent / "deploy" / "feeds.toml"
# News about others' research, whatever else is in the list.
AGGREGATORS = {"The Hacker News", "BleepingComputer"}


def test_every_entry_of_the_seed_list_is_valid() -> None:
    specs = admin.load_file(SEED)
    assert len(specs) >= 20
    names = [spec.name for spec in specs]
    assert len(set(names)) == len(names)
    # Unique also once written in one form: no feed is listed twice.
    addresses = [normalize(spec.url) for spec in specs]
    assert None not in addresses and len(set(addresses)) == len(addresses)
    assert all(spec.url.startswith("https://") for spec in specs)
    assert not [
        spec.name for spec in specs if spec.kind == FeedKind.AGGREGATOR and spec.auto_confirm
    ]
    by_name = {spec.name: spec for spec in specs}
    for name in AGGREGATORS:
        assert (by_name[name].kind, by_name[name].auto_confirm) == (FeedKind.AGGREGATOR, False)
    # A publisher's own research is what may be confirmed unread.
    assert all(spec.auto_confirm for spec in specs if spec.kind == FeedKind.PRIMARY)
    assert all(spec.enabled and spec.notes for spec in specs)


def test_the_seed_list_is_imported_and_imported_again(
    run_cli, session: Session, feed_settings
) -> None:
    entries = len(admin.load_file(SEED))
    code, out, err = run_cli("feeds", "import", str(SEED))
    assert (code, err) == (0, "")
    assert f"{entries} created" in out
    assert session.scalar(select(func.count()).select_from(Feed)) == entries
    code, out, err = run_cli("feeds", "import", str(SEED))
    assert (code, err) == (0, "")
    assert "0 created, 0 changed" in out
    assert session.scalar(select(func.count()).select_from(Feed)) == entries
    assert (
        session.scalar(
            select(func.count())
            .select_from(Feed)
            .where(Feed.kind == "aggregator", Feed.auto_confirm)
        )
        == 0
    )
