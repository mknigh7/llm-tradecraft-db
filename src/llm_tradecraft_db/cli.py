"""Server-side administration commands. Run on the host, against the database.

This is not the API client of design 8.3; it covers work that has no
endpoint: loading ATT&CK reference data, creating the first API key or
recovering when no operator key is left (design 10.1), feed intake
(design 6.12), and the policy names are decided by (design 6.4).
"""

import argparse
import http.client
import sys
import urllib.error
from collections.abc import Callable, Sequence
from datetime import UTC, datetime, timedelta
from pathlib import Path

from alembic.util import CommandError as AlembicError
from sqlalchemy import func, select, text
from sqlalchemy.exc import DBAPIError, SQLAlchemyError
from sqlalchemy.orm import Session

from llm_tradecraft_db import audit, keys
from llm_tradecraft_db.attack.bundle import BundleError, parse_bundle, version_key
from llm_tradecraft_db.attack.loader import (
    AttackImportError,
    import_release,
    lock_reference_data,
    set_current,
)
from llm_tradecraft_db.attack.source import download_bundle, read_bundle
from llm_tradecraft_db.audit import ADMIN_CLI_ACTOR
from llm_tradecraft_db.config import get_settings
from llm_tradecraft_db.db import migrations
from llm_tradecraft_db.db.enums import ApiKeyRole, FeedDecision, FeedItemState, FeedKind
from llm_tradecraft_db.db.models import ApiKey, AttackVersion, Feed, FeedItem, Report, Technique
from llm_tradecraft_db.db.roles import APP_ROLE, RoleError, grant_app_role
from llm_tradecraft_db.db.session import make_engine, make_session_factory
from llm_tradecraft_db.enrich import (
    attribution_job,
    backfill_job,
    embedding_models,
    targeting_job,
)
from llm_tradecraft_db.feeds import admin as feed_admin
from llm_tradecraft_db.feeds import check as feed_check
from llm_tradecraft_db.feeds import items as feed_items
from llm_tradecraft_db.feeds import tick as feed_tick
from llm_tradecraft_db.feeds.parse import FeedError
from llm_tradecraft_db.ingest.fetch import check_url
from llm_tradecraft_db.ingest.recode import recode_figures
from llm_tradecraft_db.jobs.failures import MESSAGES, JobFailure
from llm_tradecraft_db.names import job as names_job
from llm_tradecraft_db.names import policy as names_policy
from llm_tradecraft_db.names import rejected as names_rejected

SessionFactory = Callable[[], Session]


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="llm-tradecraft-admin", description="Administer the llm-tradecraft-db database."
    )
    groups = parser.add_subparsers(dest="group", required=True)
    attack = groups.add_parser("attack", help="ATT&CK reference data")
    commands = attack.add_subparsers(dest="command", required=True)

    load = commands.add_parser(
        "import",
        help="import one Enterprise ATT&CK release and seed entities from it",
        description=(
            "Store the techniques of one Enterprise ATT&CK release and seed "
            "actors, tools, and malware from its groups and software. The first "
            "release imported becomes the current one."
        ),
    )
    source = load.add_mutually_exclusive_group(required=True)
    source.add_argument("--release", metavar="VERSION", help="download this release, e.g. 16.1")
    source.add_argument("--file", type=Path, help="read a bundle from a local JSON file")
    load.add_argument(
        "--current",
        action=argparse.BooleanOptionalAction,
        default=None,
        help="make, or do not make, this release the target for new mappings",
    )
    load.set_defaults(run=_import)

    listing = commands.add_parser("list", help="list imported releases")
    listing.set_defaults(run=_list)

    current = commands.add_parser(
        "set-current", help="make an imported release the target for new mappings"
    )
    current.add_argument("version")
    current.set_defaults(run=_set_current)

    key = groups.add_parser("key", help="API keys")
    commands = key.add_subparsers(dest="command", required=True)

    create = commands.add_parser(
        "create",
        help="create an API key and print it once",
        description=(
            "Create an API key directly in the database. Use it for the first "
            "operator key, or when no operator key is left; otherwise use the API."
        ),
    )
    create.add_argument("--name", required=True, type=_key_name, help="who or what the key is for")
    create.add_argument("--role", required=True, choices=[role.value for role in ApiKeyRole])
    create.add_argument(
        "--expires-in-days", type=_positive_int, metavar="DAYS", help="default: no expiry"
    )
    create.set_defaults(run=_key_create)

    listing = commands.add_parser("list", help="list API keys")
    listing.set_defaults(run=_key_list)

    revoke = commands.add_parser("revoke", help="revoke an API key")
    revoke.add_argument("prefix", type=_key_name, help="the key's prefix, as `key list` shows it")
    revoke.set_defaults(run=_key_revoke)
    _add_feed_commands(groups)
    return parser


def _add_feed_commands(groups: argparse._SubParsersAction) -> None:
    feeds = groups.add_parser("feeds", help="feed intake: feeds and the triage scope")
    commands = feeds.add_subparsers(dest="command", required=True)

    add = commands.add_parser("add", help="add a feed to poll")
    add.add_argument("--name", required=True, help="what the feed is called; unique")
    add.add_argument("--url", required=True, help="the address of the RSS or Atom feed")
    add.add_argument("--kind", required=True, choices=[kind.value for kind in FeedKind])
    add.add_argument(
        "--auto-confirm",
        action="store_true",
        help="let in-scope articles of this feed reach `ready` with no review; "
        "never for an aggregator",
    )
    add.add_argument("--poll-minutes", type=int, default=240, metavar="MINUTES")
    add.add_argument(
        "--backfill-limit",
        type=int,
        default=5,
        metavar="COUNT",
        help="how many of the newest entries the first poll has judged",
    )
    add.add_argument("--disabled", action="store_true", help="store the feed without polling it")
    add.add_argument("--notes")
    add.set_defaults(run=_feed_add)

    listing = commands.add_parser("list", help="list the feeds")
    listing.set_defaults(run=_feed_list)

    for name, enabled in (("enable", True), ("disable", False)):
        switch = commands.add_parser(name, help=f"{name} a feed")
        switch.add_argument("name", help="the feed's name, as `feeds list` shows it")
        switch.set_defaults(run=_feed_enable, enabled=enabled)

    remove = commands.add_parser(
        "delete",
        help="delete a feed with its items",
        description=(
            "Delete a feed, its items and the verdicts on them. The reports "
            "made from its items stay. An article of the feed that another "
            "feed shows later is judged again. To stop reading a feed and "
            "keep its items, disable it."
        ),
    )
    remove.add_argument("name", help="the feed's name, as `feeds list` shows it")
    remove.set_defaults(run=_feed_delete)

    load = commands.add_parser(
        "import",
        help="create or update feeds from a TOML file",
        description=(
            "Create the feeds of the file that are new and update the others, "
            "matched by name. A feed that exists keeps being enabled or "
            "disabled as it is. One invalid entry stores nothing."
        ),
    )
    load.add_argument("file", type=Path, metavar="FILE.toml")
    load.set_defaults(run=_feed_import)

    test = commands.add_parser("test", help="fetch a feed and print its entries, storing nothing")
    test.add_argument("url", metavar="URL")
    test.set_defaults(run=_feed_test)

    tick = commands.add_parser(
        "tick",
        help="queue the polls that are due; the scheduler runs this every five minutes",
        description=(
            "One quick pass: queue a poll for every enabled feed that is due "
            "and triage jobs for new items, and mark an item failed whose "
            "triage job failed. "
            "It fetches nothing itself; the worker runs what it queues. While "
            "FEEDS_ENABLED is false it does nothing and opens no database "
            "connection."
        ),
    )
    tick.set_defaults(run=_feed_tick, answered=_feeds_disabled)

    items = commands.add_parser("items", help="list feed items, newest first")
    items.add_argument("--state", choices=[state.value for state in FeedItemState])
    items.add_argument("--decision", choices=[decision.value for decision in FeedDecision])
    items.add_argument("--feed", metavar="NAME", help="only items of this feed")
    items.add_argument("--limit", type=_positive_int, default=50, metavar="COUNT")
    items.set_defaults(run=_feed_items)

    show = commands.add_parser("show", help="show one feed item and the model's verdict on it")
    show.add_argument("id", type=_positive_int, metavar="ID")
    show.set_defaults(run=_feed_show)

    retriage = commands.add_parser(
        "retriage",
        help="have a failed or out-of-scope item judged again",
        description=(
            "Queue a new triage job for an item that failed or was judged out "
            "of scope. Not held back by the daily limit, but counted in it."
        ),
    )
    retriage.add_argument("id", type=_positive_int, metavar="ID")
    retriage.set_defaults(run=_feed_retriage)

    submit = commands.add_parser(
        "submit",
        help="make a report of a failed or out-of-scope item",
        description=(
            "Create a report from the item's link, as a URL submission does; it "
            "is fetched and then waits for review. If the article is a report "
            "already, the item becomes a duplicate of that report."
        ),
    )
    submit.add_argument("id", type=_positive_int, metavar="ID")
    submit.set_defaults(run=_feed_submit)

    scope = commands.add_parser("scope", help="the text articles are judged against")
    actions = scope.add_subparsers(dest="action", required=True)
    show = actions.add_parser("show", help="print the active scope")
    show.add_argument(
        "--text", action="store_true", help="print the text alone, as `scope set` reads it"
    )
    show.set_defaults(run=_scope_show)
    change = actions.add_parser("set", help="make a file's text the active scope")
    change.add_argument("file", type=Path, metavar="FILE")
    change.set_defaults(run=_scope_set)

    database = groups.add_parser("db", help="the database's schema and roles")
    commands = database.add_subparsers(dest="command", required=True)
    migrate = commands.add_parser(
        "migrate",
        help="bring the database to the newest migration",
        description=(
            "Bring the database to the newest migration of this code, as "
            "`alembic upgrade head` does. Run it as the account that owns the "
            "tables (DATABASE_URL), with the API, the workers and the scheduler "
            "stopped. A database already there is left as it is."
        ),
    )
    migrate.set_defaults(run=_migrate)
    role = commands.add_parser(
        "app-role",
        help="make the role the API, the worker and the scheduler connect as",
        description=(
            "Make the role the application runs as, or put it right: it can read "
            "and write the rows and nothing else. Run it as the account that owns "
            "the tables (DATABASE_URL), after the first migration and after a "
            "restore. The role's password is APP_DATABASE_PASSWORD, from the "
            "environment or .env; it is never given on the command line."
        ),
    )
    role.add_argument("--role", default=APP_ROLE, help=f"the role's name (default: {APP_ROLE})")
    role.set_defaults(run=_app_role)

    _add_embedding_commands(groups)
    _add_figure_commands(groups)

    names = groups.add_parser("names", help="the names of actors, tools and malware")
    commands = names.add_subparsers(dest="command", required=True)
    policy = commands.add_parser(
        "policy", help="the text a model is asked by when it says what a name is"
    )
    actions = policy.add_subparsers(dest="action", required=True)
    show = actions.add_parser("show", help="print the active policy")
    show.add_argument(
        "--text", action="store_true", help="print the text alone, as `policy set` reads it"
    )
    show.set_defaults(run=_policy_show)
    change = actions.add_parser("set", help="make a file's text the active policy")
    change.add_argument("file", type=Path, metavar="FILE")
    change.set_defaults(run=_policy_set)
    never = commands.add_parser(
        "rejected",
        help="the names that are never an entity",
        description=(
            "The names an operator said are never an entity of a kind. A report "
            "that writes one under that kind has it rejected without anybody "
            "being asked. An operator adds a name through the API, by rejecting "
            "a mention or deleting an entity with `remember`."
        ),
    )
    actions = never.add_subparsers(dest="action", required=True)
    listing = actions.add_parser("list", help="list the names, newest first")
    listing.set_defaults(run=_rejected_list)
    remove = actions.add_parser(
        "remove",
        help="take a name off the list",
        description=(
            "Take a name off the list, by the ID `names rejected list` shows. A later "
            "report that writes it waits for a decision again. The mentions the entry "
            "rejected stay rejected."
        ),
    )
    remove.add_argument("id", type=int, metavar="ID")
    remove.set_defaults(run=_rejected_remove)
    decide = commands.add_parser(
        "decide",
        help="queue the jobs that ask a model about the names that wait",
        description=(
            "Queue a job for every ready report that has a waiting name no model was "
            "asked about under the active policy, or one that an alias or the list of "
            "names that are never an entity decides by now. With NAME_AUTO_DECIDE on, "
            "also for a report with an answer the model was sure of that was neither "
            "applied nor held; such an answer is applied without asking the model "
            "again. A job asks about a limited number of names (NAME_MAX_PER_JOB) and "
            "makes a limited number of entities (NAME_MAX_NEW_PER_REPORT), so run the "
            "command again when its jobs have ended, until it says that nothing is "
            "queued and nothing is busy. Needs NAME_DECISIONS_ENABLED and a stored policy."
        ),
    )
    decide.add_argument(
        "--report", type=_positive_int, metavar="ID", help="only this report, if it has work"
    )
    decide.set_defaults(run=_names_decide)

    attribution = groups.add_parser(
        "attribution", help="which actor and which tools each behavior belongs to"
    )
    commands = attribution.add_subparsers(dest="command", required=True)
    attribute = commands.add_parser(
        "queue",
        help="queue the jobs that have a model attribute published behaviors",
        description=(
            "Queue an attribution job for every ready report whose published evidence "
            "no model has attributed: reports published before behaviors were "
            "attributed. Each job is one request to the model, of the size of the "
            "report's extraction, so --limit bounds what one run spends. The behaviors "
            "stay as they are. Until a report's job has succeeded, the actor and tool "
            "search filters match it by the names it mentions. Run the command again "
            "until it says that nothing is queued, busy or left."
        ),
    )
    attribute.add_argument("--report", type=_positive_int, metavar="ID", help="only this report")
    attribute.add_argument(
        "--again",
        action="store_true",
        help="also reports whose evidence has been attributed, to replace their links",
    )
    attribute.add_argument(
        "--limit", type=_positive_int, metavar="N", help="queue at most this many jobs"
    )
    attribute.set_defaults(run=_attribution_queue)

    targeting = groups.add_parser("targeting", help="who each report says was attacked")
    commands = targeting.add_subparsers(dest="command", required=True)
    target = commands.add_parser(
        "queue",
        help="queue the jobs that have a model read published reports for their targets",
        description=(
            "Queue a targeting job for every ready report whose published evidence no "
            "model has read for who was attacked: reports published before that was "
            "read. Each job is one request to the model, of the size of the report's "
            "extraction, so --limit bounds what one run spends. The behaviors stay as "
            "they are. Run the command again until it says that nothing is queued, "
            "busy or left."
        ),
    )
    target.add_argument("--report", type=_positive_int, metavar="ID", help="only this report")
    target.add_argument(
        "--again",
        action="store_true",
        help="also reports that have been read for targets, to replace what was found",
    )
    target.add_argument(
        "--limit", type=_positive_int, metavar="N", help="queue at most this many jobs"
    )
    target.set_defaults(run=_targeting_queue)


def _add_embedding_commands(groups: argparse._SubParsersAction) -> None:
    embeddings = groups.add_parser(
        "embeddings",
        help="the embedding models in use",
        description=(
            "To change the embedding model: point the alias (MODEL_EMBEDDING) at the new "
            "model in the proxy, then run register, backfill and, once the backfill's "
            "jobs have ended, drop for the old model. register and drop need the "
            "database's owner (DATABASE_URL)."
        ),
    )
    commands = embeddings.add_subparsers(dest="command", required=True)

    register = commands.add_parser(
        "register",
        help="register the model the embedding alias names now",
        description=(
            "Makes one embedding request through the alias, reads which model answered, "
            "and makes that model's vector index. From then on its vectors are stored "
            "and searched. Safe to run again."
        ),
    )
    register.set_defaults(run=_embeddings_register)

    listing = commands.add_parser("list", help="list the models and how many vectors each has")
    listing.set_defaults(run=_embeddings_list)

    backfill = commands.add_parser(
        "backfill",
        help="queue the jobs that embed published reports under the model now in use",
        description="The same as POST /embeddings/backfills. The worker runs the jobs.",
    )
    backfill.set_defaults(run=_embeddings_backfill)

    drop = commands.add_parser(
        "drop",
        help="delete a model's vectors and its vector index",
        description=(
            "Deletes every vector of the model, its vector index and its registration. "
            "Refuses the model the embedding alias names now, which it asks the proxy for."
        ),
    )
    drop.add_argument("model_id", help="the model's ID, as `embeddings list` prints it")
    drop.add_argument(
        "--force",
        action="store_true",
        help="drop although published reports still lack vectors of the model in use",
    )
    drop.set_defaults(run=_embeddings_drop)


def _add_figure_commands(groups: argparse._SubParsersAction) -> None:
    figures = groups.add_parser("figures", help="the figures captured from reports")
    commands = figures.add_subparsers(dest="command", required=True)
    recode = commands.add_parser(
        "recode",
        help="store as WebP the figures that are still stored as PNG",
        description=(
            "Figures captured before they were kept as lossless WebP have a PNG of about "
            "twice the size. This re-encodes each one, checks that the pixels are the "
            "same, and deletes the PNG. A PNG that is also the figure's original (a region "
            "of a PDF) is left. Stop the workers first; safe to stop and to run again."
        ),
    )
    recode.set_defaults(run=_figures_recode)


class CommandError(Exception):
    """A command could not do what was asked; the message is for the operator."""


def _key_name(value: str) -> str:
    try:
        return keys.check_name(value)
    except ValueError as error:
        raise argparse.ArgumentTypeError(str(error)) from None


def _positive_int(value: str) -> int:
    number = int(value)
    if number <= 0:
        raise argparse.ArgumentTypeError("must be a positive number")
    return number


def _import(args: argparse.Namespace, session: Session) -> None:
    bundle = read_bundle(args.file) if args.file else download_bundle(args.release)
    release = parse_bundle(bundle)
    if args.release and release.version != args.release:
        raise BundleError(f"asked for ATT&CK {args.release} but received {release.version}")
    result = import_release(session, release, make_current=args.current)
    audit.record(
        session,
        actor=ADMIN_CLI_ACTOR,
        action="attack.import",
        target_type="attack_version",
        detail={"version": result.version, "is_current": result.is_current},
    )

    current = "current" if result.is_current else "not current"
    print(f"Imported ATT&CK {result.version}: {result.techniques} techniques ({current}).")
    if result.seed is not None:
        print(
            f"Entities: {result.seed.created} created, {result.seed.updated} updated, "
            f"{result.seed.aliases_added} aliases added, "
            f"{result.seed.aliases_removed} removed."
        )
    for warning in result.warnings:
        print(f"warning: {warning}", file=sys.stderr)


def _list(args: argparse.Namespace, session: Session) -> None:
    rows = session.execute(
        select(AttackVersion, func.count(Technique.id))
        .outerjoin(Technique)
        .group_by(AttackVersion.id)
    ).all()
    if not rows:
        print("No ATT&CK release is imported.")
    for attack_version, techniques in sorted(rows, key=lambda row: version_key(row[0].version)):
        released = attack_version.released_on or "unknown date"
        marker = "  (current)" if attack_version.is_current else ""
        print(f"{attack_version.version}  {released}  {techniques} techniques{marker}")


def _set_current(args: argparse.Namespace, session: Session) -> None:
    attack_version = set_current(session, args.version)
    audit.record(
        session,
        actor=ADMIN_CLI_ACTOR,
        action="attack.set_current",
        target_type="attack_version",
        target_id=attack_version.id,
        detail={"version": attack_version.version},
    )
    print(f"ATT&CK {attack_version.version} is now current.")


def _key_create(args: argparse.Namespace, session: Session) -> None:
    expires_at = None
    if args.expires_in_days is not None:
        expires_at = datetime.now(UTC) + timedelta(days=args.expires_in_days)
    row, key = keys.create_key(
        session,
        name=args.name,
        role=ApiKeyRole(args.role),
        expires_at=expires_at,
        actor=ADMIN_CLI_ACTOR,
    )
    # Committed before it is shown, so a key that is printed always works.
    session.commit()
    print(f"Created {row.role} key {row.prefix} for {row.name}.", file=sys.stderr)
    print("The key is shown only once:", file=sys.stderr)
    print(key)


def _migrate(args: argparse.Namespace, session: Session) -> None:
    engine = session.get_bind()
    try:
        before, after = migrations.upgrade(engine)
    except (AlembicError, SQLAlchemyError) as problem:
        # The first line says what; the rest would be the statement.
        reason = str(getattr(problem, "orig", None) or problem).strip().splitlines()[:1]
        raise CommandError(f"the migration failed: {''.join(reason)}") from None
    if before == after:
        print(f"The database is at migration {after}, the newest. Nothing was changed.")
    else:
        print(f"The database was at migration {before or 'none'} and is now at {after}.")


def _app_role(args: argparse.Namespace, session: Session) -> None:
    try:
        made = grant_app_role(session, args.role, get_settings().app_database_password)
    except RoleError as problem:
        raise CommandError(str(problem)) from None
    database = session.scalar(text("SELECT current_database()"))
    print(
        f"{'Made' if made else 'Put right'} the role {args.role}: "
        f"it reads and writes the rows of {database} and nothing else."
    )


def _configured_model() -> str:
    try:
        return embedding_models.configured()
    except JobFailure as failure:
        raise CommandError(
            f"the embedding alias did not answer: {MESSAGES[failure.code]}"
        ) from None
    except embedding_models.ModelProblem as problem:
        raise CommandError(str(problem)) from None


def _embeddings_register(args: argparse.Namespace, session: Session) -> None:
    model_id = _configured_model()
    try:
        index, made = embedding_models.register(session, model_id)
    except embedding_models.ModelProblem as problem:
        raise CommandError(str(problem)) from None
    if made:
        audit.record(
            session,
            actor=ADMIN_CLI_ACTOR,
            action="embedding.model.register",
            target_type="embedding_model",
            detail={"model_id": model_id},
        )
        print(f"Registered {model_id}; its vector index is {index}.")
        print("Its vectors are stored from now on. For the reports published before:")
        print("  llm-tradecraft-admin embeddings backfill")
    else:
        print(f"{model_id} is registered already; its vector index is {index}.")


def _embeddings_list(args: argparse.Namespace, session: Session) -> None:
    for row in embedding_models.listing(session):
        index = row.index_name or "not registered: never searched"
        lacking = embedding_models.uncovered(session, row.model_id)
        print(
            f"{row.model_id}  {_count(row.vectors, 'vector')}  "
            f"{_count(lacking, 'published report')} not fully embedded  {index}"
        )


def _figures_recode(args: argparse.Namespace, session: Session) -> None:
    done = recode_figures(session)
    if done.changed:
        print(
            f"Re-encoded {done.changed} figures: {done.bytes_before / 1e6:.1f} MB"
            f" became {done.bytes_after / 1e6:.1f} MB."
        )
    elif not done.shared:
        print("No figure is stored as a PNG.")
    if done.shared:
        print(
            f"{done.shared} are left as PNGs: each is the figure's original as well, which is kept."
        )
    if done.left:
        print(f"{done.left} could not be re-encoded and stay as PNGs.")


def _embeddings_backfill(args: argparse.Namespace, session: Session) -> None:
    try:
        job = backfill_job.queue_backfill(session, created_by=None, wait_seconds=5.0)
    except DBAPIError:
        raise CommandError("the database was busy; try again") from None
    if job is None:
        print("A backfill is queued or running already.")
        return
    audit.record(
        session,
        actor=ADMIN_CLI_ACTOR,
        action="embedding.backfill.queue",
        target_type="job",
        target_id=job.id,
    )
    print(f"Queued job {job.id}. It covers the reports in batches, a job for each batch.")
    print("When no embedding_backfill job is queued or running, the backfill has ended.")


def _embeddings_drop(args: argparse.Namespace, session: Session) -> None:
    in_use = _configured_model()
    if args.model_id == in_use:
        raise CommandError(
            f"{in_use} is the model the embedding alias names now; it is not dropped"
        )
    embedding_models.one_at_a_time(session)
    # A backfill passes over a report that is busy, so its jobs can all
    # have ended with a report left that only the old model has embedded.
    lacking = embedding_models.uncovered(session, in_use)
    if lacking and not args.force:
        raise CommandError(
            f"{_count(lacking, 'published report')} still lack vectors of {in_use}, the model "
            "in use. Run `embeddings backfill` and wait for its jobs to end, or drop with --force."
        )
    try:
        vectors, was_registered = embedding_models.drop(session, args.model_id)
    except embedding_models.ModelProblem as problem:
        raise CommandError(str(problem)) from None
    if not vectors and not was_registered:
        raise CommandError(f"no model {args.model_id} is registered or has vectors")
    audit.record(
        session,
        actor=ADMIN_CLI_ACTOR,
        action="embedding.model.drop",
        target_type="embedding_model",
        detail={"model_id": args.model_id, "vectors": vectors},
    )
    print(f"Dropped {args.model_id}: {_count(vectors, 'vector')} deleted.")


def _key_list(args: argparse.Namespace, session: Session) -> None:
    rows = session.scalars(select(ApiKey).order_by(ApiKey.id)).all()
    if not rows:
        print("No API keys exist.")
    now = datetime.now(UTC)
    for row in rows:
        if row.revoked_at is not None:
            state = f"revoked {row.revoked_at:%Y-%m-%d}"
        elif row.expires_at is None:
            state = "active"
        elif row.expires_at <= now:
            state = f"expired {row.expires_at:%Y-%m-%d}"
        else:
            state = f"active until {row.expires_at:%Y-%m-%d}"
        print(f"{row.prefix}  {row.role:<9}  {state:<23}  {row.name}")


def _key_revoke(args: argparse.Namespace, session: Session) -> None:
    row = session.scalar(select(ApiKey).where(ApiKey.prefix == args.prefix).with_for_update())
    if row is None:
        raise CommandError(f"no key has the prefix {args.prefix}")
    if keys.revoke_key(session, row, actor=ADMIN_CLI_ACTOR):
        session.commit()
        print(f"Revoked {row.prefix} ({row.name}).")
    else:
        print(f"{row.prefix} ({row.name}) was already revoked.")


def _feed_add(args: argparse.Namespace, session: Session) -> None:
    try:
        feed = feed_admin.add(
            session,
            feed_admin.spec(
                name=args.name,
                url=args.url,
                kind=args.kind,
                auto_confirm=args.auto_confirm,
                poll_minutes=args.poll_minutes,
                backfill_limit=args.backfill_limit,
                enabled=not args.disabled,
                notes=args.notes,
            ),
            actor=ADMIN_CLI_ACTOR,
        )
    except feed_admin.FeedProblem as problem:
        raise CommandError(str(problem)) from None
    print(f"Added the {feed.kind} feed {feed.name}.")


def _feed_list(args: argparse.Namespace, session: Session) -> None:
    feeds = session.scalars(select(Feed).order_by(Feed.id)).all()
    if not feeds:
        print("No feed is stored.")
    for feed in feeds:
        enabled = "enabled" if feed.enabled else "disabled"
        confirm = "auto-confirm" if feed.auto_confirm else "review"
        polled = f"{feed.last_success_at:%Y-%m-%d %H:%M}" if feed.last_success_at else "never"
        line = (
            f"{feed.name}  {feed.kind}  {enabled}  {confirm}  "
            f"every {feed.poll_minutes} min  last read {polled}"
        )
        if feed.last_error:
            line += f"  failing ({feed.consecutive_failures}): {feed.last_error}"
        print(line)


def _feed_enable(args: argparse.Namespace, session: Session) -> None:
    feed = feed_admin.set_enabled(session, args.name, args.enabled, actor=ADMIN_CLI_ACTOR)
    if feed is None:
        raise CommandError(f"no feed is named {args.name}")
    print(f"{feed.name} is {'enabled' if feed.enabled else 'disabled'}.")


def _feed_delete(args: argparse.Namespace, session: Session) -> None:
    feed = feed_admin.by_name(session, args.name)
    items = None if feed is None else feed_admin.delete(session, feed.id, actor=ADMIN_CLI_ACTOR)
    if items is None:
        raise CommandError(f"no feed is named {args.name}")
    print(f"Deleted {args.name} with {_count(items, 'item')}. Reports made from it stay.")


def _feed_import(args: argparse.Namespace, session: Session) -> None:
    try:
        specs = feed_admin.load_file(args.file)
        created, changed = feed_admin.import_feeds(session, specs, actor=ADMIN_CLI_ACTOR)
    except feed_admin.FeedProblem as problem:
        # Nothing is committed: the import stores every entry or none.
        raise CommandError(str(problem)) from None
    print(f"{len(specs)} feeds in the file: {created} created, {changed} changed.")


def _feed_test(args: argparse.Namespace, session: Session) -> None:
    try:
        check_url(args.url)  # its message never repeats the address
    except ValueError as problem:
        raise CommandError(str(problem)) from None
    try:
        parsed = feed_check.read(args.url, get_settings())
    except (JobFailure, FeedError) as failure:
        # The fixed message of the code; nothing of the address or the page.
        raise CommandError(MESSAGES[failure.code]) from None
    for entry in parsed.items:
        published = f"{entry.published_at:%Y-%m-%d %H:%M}" if entry.published_at else "no date"
        print(f"{published:<16}  {entry.title or '(no title)'}  {entry.link}")
    print(f"{len(parsed.items)} items; {parsed.left_out} entries left out for their link.")


def _count(number: int, noun: str) -> str:
    return f"{number} {noun}" if number == 1 else f"{number} {noun}s"


def _feeds_disabled(args: argparse.Namespace) -> bool:
    """Answer a tick while feed intake is off. Run before a database
    address is even read, so a disabled tick needs no database at all."""
    if get_settings().feeds_enabled:
        return False
    print("Feed intake is disabled (FEEDS_ENABLED is false). Nothing was queued.")
    return True


def _feed_tick(args: argparse.Namespace, session: Session) -> None:
    try:
        result = feed_tick.tick(session, get_settings())
        # Committed before anything is said, and inside the handler: the
        # flush of what the tick changed can fail too.
        session.commit()
    except SQLAlchemyError as error:
        # The scheduler's log gets the kind of error, not its text.
        raise CommandError(f"the database could not be used ({type(error).__name__})") from None
    if result.skipped:
        print("Another tick is running. Nothing was queued.")
        return
    print(
        f"Queued {_count(result.polls, 'poll')} and {_count(result.triage, 'triage job')}; "
        f"{_count(result.failed, 'item')} marked failed."
    )


def _feed_items(args: argparse.Namespace, session: Session) -> None:
    query = (
        select(FeedItem, Feed.name)
        .join(Feed, Feed.id == FeedItem.feed_id)
        .order_by(FeedItem.published_at.desc().nulls_last(), FeedItem.id.desc())
        .limit(args.limit)
    )
    if args.state is not None:
        query = query.where(FeedItem.state == args.state)
    if args.decision is not None:
        query = query.where(FeedItem.decision == args.decision)
    if args.feed is not None:
        if feed_admin.by_name(session, args.feed) is None:
            raise CommandError(f"no feed is named {args.feed}")
        query = query.where(Feed.name == args.feed)
    rows = session.execute(query).all()
    if not rows:
        print("No feed item matches.")
    for item, feed_name in rows:
        published = f"{item.published_at:%Y-%m-%d %H:%M}" if item.published_at else "no date"
        report = f"report {item.report_id}" if item.report_id else "no report"
        print(
            f"{item.id:>6}  {item.state:<12}  {item.decision or '-':<8}  {report:<12}  "
            f"{published:<16}  {feed_name}  {item.title or '(no title)'}"
        )


def _feed_show(args: argparse.Namespace, session: Session) -> None:
    row = session.execute(
        select(FeedItem, Feed.name)
        .join(Feed, Feed.id == FeedItem.feed_id)
        .where(FeedItem.id == args.id)
    ).one_or_none()
    if row is None:
        raise CommandError(f"no feed item has the ID {args.id}")
    item, feed_name = row
    published = f"{item.published_at:%Y-%m-%d %H:%M}" if item.published_at else "no date"
    print(f"Item {item.id} of {feed_name}: {item.title or '(no title)'}")
    print(f"link: {item.link}")
    print(f"published: {published}")
    print(f"state: {item.state}")
    print(f"decision: {item.decision or 'none'}")
    print(f"report: {item.report_id or 'none'}")
    if item.error:
        print(f"error: {item.error}")
    if item.triaged_at is not None:
        print(
            f"judged: {item.triaged_at:%Y-%m-%d %H:%M} with scope {item.scope_id}, "
            f"prompt {item.prompt_version}, model {item.model_id or item.model_alias}"
        )
    verdict = item.verdict
    if not verdict:
        print("verdict: none")
        return
    print(f"verdict: {verdict.get('scope')}, confidence {verdict.get('confidence')}")
    print(f"kind: {verdict.get('article_kind')}")
    print(f"summary: {verdict.get('summary')}")
    for label in ("reasons", "behaviors", "names"):
        for value in verdict.get(label) or []:
            print(f"{label[:-1]}: {value}")


def _feed_retriage(args: argparse.Namespace, session: Session) -> None:
    try:
        found = feed_items.retriage(session, args.id, actor=ADMIN_CLI_ACTOR)
    except feed_items.ItemConflict as conflict:
        raise CommandError(str(conflict)) from None
    if found is None:
        raise CommandError(f"no feed item has the ID {args.id}")
    item, job = found
    print(f"Item {item.id} is judged again by job {job.id}.")


def _feed_submit(args: argparse.Namespace, session: Session) -> None:
    try:
        found = feed_items.submit(session, args.id, actor=ADMIN_CLI_ACTOR)
    except feed_items.ItemConflict as conflict:
        raise CommandError(str(conflict)) from None
    if found is None:
        raise CommandError(f"no feed item has the ID {args.id}")
    item, job = found
    if job is None:
        print(f"Item {item.id} is a duplicate of report {item.report_id}; no report was made.")
    else:
        print(f"Item {item.id} is report {item.report_id}; job {job.id} fetches it.")


def _scope_show(args: argparse.Namespace, session: Session) -> None:
    scope = feed_admin.active_scope(session)
    if scope is None:
        raise CommandError("no scope is stored; add one with `feeds scope set FILE`")
    if args.text:
        sys.stdout.write(scope.text)
        return
    print(
        f"Scope {scope.id}  sha256 {scope.sha256}  "
        f"set {scope.created_at:%Y-%m-%d %H:%M} by {scope.created_by}"
    )
    print()
    print(scope.text.rstrip("\n"))


def _scope_set(args: argparse.Namespace, session: Session) -> None:
    try:
        content = args.file.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        raise CommandError("the file is not UTF-8 text") from None
    try:
        scope = feed_admin.set_scope(session, content, actor=ADMIN_CLI_ACTOR)
    except feed_admin.FeedProblem as problem:
        raise CommandError(str(problem)) from None
    if scope is None:
        print("The scope is unchanged: the file holds the active text.")
    else:
        print(f"Scope {scope.id} is now active (sha256 {scope.sha256}).")


def _policy_show(args: argparse.Namespace, session: Session) -> None:
    policy = names_policy.active(session)
    if policy is None:
        raise CommandError("no policy is stored; add one with `names policy set FILE`")
    if args.text:
        sys.stdout.write(policy.text)
        return
    print(
        f"Policy {policy.id}  sha256 {policy.sha256}  "
        f"set {policy.created_at:%Y-%m-%d %H:%M} by {policy.created_by}"
    )
    print()
    print(policy.text.rstrip("\n"))


def _policy_set(args: argparse.Namespace, session: Session) -> None:
    try:
        content = args.file.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        raise CommandError("the file is not UTF-8 text") from None
    try:
        policy = names_policy.set_policy(session, content, actor=ADMIN_CLI_ACTOR)
    except names_policy.PolicyProblem as problem:
        raise CommandError(str(problem)) from None
    if policy is None:
        print("The policy is unchanged: the file holds the active text.")
    else:
        print(f"Policy {policy.id} is now active (sha256 {policy.sha256}).")


def _rejected_list(args: argparse.Namespace, session: Session) -> None:
    entries = names_rejected.listed(session, limit=10_000)
    if not entries:
        print("No name is on the list.")
    for entry, entity_id, name in entries:
        line = (
            f"{entry.id}  {entry.kind}  {entry.name}  "
            f"added {entry.created_at:%Y-%m-%d %H:%M} by {entry.created_by}"
        )
        if entity_id is not None:
            # An alias wins over the list (design 6.4).
            line += f"  decides nothing: {entry.kind} {entity_id} ({name}) has the name"
        print(line)


def _rejected_remove(args: argparse.Namespace, session: Session) -> None:
    lock_reference_data(session)
    if not names_rejected.remove(session, args.id, actor=ADMIN_CLI_ACTOR):
        raise CommandError(f"no name on the list has the ID {args.id}")
    print(f"Name {args.id} is off the list.")


def _names_decide(args: argparse.Namespace, session: Session) -> None:
    try:
        found = names_job.queue_reports(session, report_id=args.report, actor=ADMIN_CLI_ACTOR)
    except names_job.NamesProblem as problem:
        raise CommandError(str(problem)) from None

    def reports(ids: list[int]) -> str:
        return ", ".join(str(report_id) for report_id in ids)

    if found.queued:
        print(f"Queued a job for {len(found.queued)} reports: {reports(found.queued)}")
    else:
        print("Nothing queued.")
    if found.busy:
        print(
            f"Busy, {len(found.busy)} reports with a job that is queued or running: "
            f"{reports(found.busy)}"
        )
    if found.passed_over:
        print(
            f"Passed over, {len(found.passed_over)} reports whose latest job failed or was "
            f"cancelled; retry that job first: {reports(found.passed_over)}"
        )
    if found.queued or found.busy:
        print("Run the command again when these jobs have ended.")


def _attribution_queue(args: argparse.Namespace, session: Session) -> None:
    _stage_queue(args, session, attribution_job.queue_reports, "attribution")


def _targeting_queue(args: argparse.Namespace, session: Session) -> None:
    _stage_queue(args, session, targeting_job.queue_reports, "targeting")


def _stage_queue(args: argparse.Namespace, session: Session, queue_reports, stage: str) -> None:
    if args.report is not None and session.get(Report, args.report) is None:
        raise CommandError(f"no report has the ID {args.report}")
    found = queue_reports(
        session, report_id=args.report, actor=ADMIN_CLI_ACTOR, again=args.again, limit=args.limit
    )

    def reports(ids: list[int]) -> str:
        return ", ".join(str(report_id) for report_id in ids)

    if found.queued:
        print(f"Queued a job for {len(found.queued)} reports: {reports(found.queued)}")
    else:
        print("Nothing queued.")
    if found.busy:
        print(
            f"Busy, {len(found.busy)} reports with a job that is queued or running: "
            f"{reports(found.busy)}"
        )
    if found.passed_over:
        print(
            f"Passed over, {len(found.passed_over)} reports whose latest job failed or was "
            f"cancelled; retry that job first, or for a failed {stage} give the report "
            f"with --report: {reports(found.passed_over)}"
        )
    if found.left:
        print(f"Left for the next run by --limit: {found.left} reports.")
    if (found.busy or found.left) and args.again:
        # Run again as it is, --again would queue the reports just done.
        print(
            "Do not run the command again with --again for these: it would queue the "
            "reports already done once more. Give each with --report ID --again."
        )
    elif found.busy or found.left:
        print("Run the command again when these jobs have ended.")


def main(argv: Sequence[str] | None = None, session_factory: SessionFactory | None = None) -> int:
    args = build_parser().parse_args(argv)
    answered = getattr(args, "answered", None)
    if answered is not None and answered(args):
        return 0
    engine = None
    if session_factory is None:
        try:
            engine = make_engine()
        except ValueError, SQLAlchemyError:
            # The error would quote the address, and a password with it.
            print("error: the database address (DATABASE_URL) is not valid", file=sys.stderr)
            return 1
        session_factory = make_session_factory(engine)
    try:
        with session_factory() as session:
            args.run(args, session)
            session.commit()
    except (
        CommandError,
        BundleError,
        AttackImportError,
        OSError,
        urllib.error.URLError,
        # A download cut off part way through.
        http.client.HTTPException,
    ) as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    finally:
        if engine is not None:
            engine.dispose()
    return 0


if __name__ == "__main__":
    sys.exit(main())
