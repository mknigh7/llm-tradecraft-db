"""deploy/backup.sh and deploy/restore.sh, against the Compose database.

The scripts reach the database through `docker compose exec db`, so these
tests run only where the scratch database is in that container; elsewhere
they are skipped.
"""

import os
import re
import shutil
import stat
import subprocess
import time
import uuid
from collections.abc import Iterator
from pathlib import Path

import pytest
from sqlalchemy import Engine, make_url
from sqlalchemy.orm import Session, sessionmaker

from llm_tradecraft_db.db.roles import grant_app_role
from llm_tradecraft_db.storage.blobs import PostgresBlobStore

ROOT = Path(__file__).resolve().parent.parent
# Not text, and with every byte value in it.
CONTENT = bytes(range(256)) * 64 + b"\x00backup-test"


def psql(database: str, statement: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["docker", "compose", "exec", "-T", "db"]
        + ["psql", "-U", "llm_tradecraft", "-d", database, "-X", "-At", "-c", statement],
        cwd=ROOT,
        check=False,
        capture_output=True,
        text=True,
        timeout=60,
    )


def run(script: str, *arguments: str, **environment: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [str(ROOT / "deploy" / script), *arguments],
        cwd=ROOT,
        check=False,
        env={**os.environ, **environment},
        capture_output=True,
        text=True,
        timeout=120,
    )


@pytest.fixture(scope="module")
def source(engine: Engine) -> str:
    """The name of the scratch database, if the Compose container holds it."""
    name = make_url(engine.url).database
    assert name is not None
    if shutil.which("docker") is None:
        pytest.skip("docker is not installed")
    try:
        found = psql("postgres", f"SELECT 1 FROM pg_database WHERE datname = '{name}'")
    except subprocess.TimeoutExpired:
        pytest.skip("the Compose database did not answer")
    if found.returncode != 0 or found.stdout.strip() != "1":
        pytest.skip("the test database is not in the Compose database container")
    return name


@pytest.fixture
def target() -> Iterator[str]:
    name = f"llm_tradecraft_test_restore_{uuid.uuid4().hex[:8]}"
    yield name
    psql("postgres", f"DROP DATABASE IF EXISTS {name} WITH (FORCE)")


@pytest.fixture
def stored(committed: sessionmaker[Session]) -> str:
    with committed() as session:
        blob_hash = PostgresBlobStore(session).put(CONTENT, "application/octet-stream")
        session.commit()
    return blob_hash


def dumps(folder: Path) -> list[Path]:
    return sorted(folder.glob("ltdb-*.dump"))


def test_a_dump_restores_the_schema_and_the_stored_bytes(
    source: str, target: str, stored: str, tmp_path: Path
) -> None:
    made = run("backup.sh", BACKUP_DIR=str(tmp_path), BACKUP_DATABASE=source)
    assert made.returncode == 0, made.stderr
    (dump,) = dumps(tmp_path)
    # For its owner alone: it holds reports and the hashes of keys.
    assert stat.S_IMODE(dump.stat().st_mode) == 0o600
    assert not list(tmp_path.glob(".*"))

    restored = run("restore.sh", str(dump), target)
    assert restored.returncode == 0, restored.stderr
    assert f"restored into {target}" in restored.stdout

    same = (
        "SELECT (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal),"
        " (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public'),"
        " (SELECT count(*) FROM pg_constraint c JOIN pg_namespace s ON s.oid = c.connamespace"
        "   WHERE s.nspname = 'public'),"
        " (SELECT version_num FROM alembic_version),"
        f" (SELECT md5(bytes) || ':' || size FROM blob WHERE hash = '{stored}')"
    )
    before, after = psql(source, same), psql(target, same)
    assert before.returncode == 0 and after.returncode == 0, before.stderr + after.stderr
    assert after.stdout == before.stdout
    assert f":{len(CONTENT)}" in after.stdout
    # The rules the database enforces came with it: a stored file is frozen.
    frozen = psql(target, f"UPDATE blob SET mime_type = 'text/plain' WHERE hash = '{stored}'")
    assert frozen.returncode != 0

    # A database that has tables is never written over.
    again = run("restore.sh", str(dump), target)
    assert again.returncode == 1
    assert "already has tables" in again.stderr


def test_what_roles_may_do_is_not_restored(
    source: str, target: str, committed: sessionmaker[Session], tmp_path: Path
) -> None:
    """A dump names the application's role; a server without it must still
    take the dump, so the role is given the database afterwards instead."""
    role = f"llm_tradecraft_test_app_{uuid.uuid4().hex[:10]}"
    with committed() as session:
        grant_app_role(session, role, "test")
        session.commit()
    try:
        made = run("backup.sh", BACKUP_DIR=str(tmp_path), BACKUP_DATABASE=source)
        assert made.returncode == 0, made.stderr
        restored = run("restore.sh", str(dumps(tmp_path)[0]), target)
        assert restored.returncode == 0, restored.stderr
        assert "llm-tradecraft-admin db app-role" in restored.stdout
        may = f"SELECT has_table_privilege('{role}', 'report', 'SELECT')"
        assert psql(source, may).stdout.strip() == "t"
        assert psql(target, may).stdout.strip() == "f"
    finally:
        psql(source, f"DROP OWNED BY {role}")
        psql("postgres", f"DROP ROLE {role}")


def test_only_the_newest_dumps_are_kept(source: str, tmp_path: Path) -> None:
    # The earlier dumps are files put here under earlier names. A dump is
    # named by the second it was started in, so three made one after
    # another, a second apart, are in order only while the machine's clock
    # is not set back between them, and time synchronization does that.
    earlier = [tmp_path / f"ltdb-2020010{day}T000000Z.dump" for day in (1, 2, 3)]
    for dump in earlier:
        dump.write_bytes(b"an earlier dump")
    made = run("backup.sh", BACKUP_DIR=str(tmp_path), BACKUP_DATABASE=source, BACKUP_KEEP="2")
    assert made.returncode == 0, made.stderr
    newest = made.stdout.split()[0]
    # To the second, so that two dumps of one day are two files.
    assert re.fullmatch(r"ltdb-\d{8}T\d{6}Z\.dump", Path(newest).name)
    assert [str(path) for path in dumps(tmp_path)] == [str(earlier[2]), newest]
    lines = made.stdout.splitlines()
    assert [line.split()[1] for line in lines[1:-1]] == [str(earlier[1]), str(earlier[0])]
    # The last line says what the folder now takes.
    assert re.fullmatch(
        rf"2 dumps in {re.escape(str(tmp_path))}, \S+ in all; \d+ MB free", lines[-1]
    )


def test_a_dump_that_cannot_be_made_keeps_nothing_and_removes_nothing(
    source: str, tmp_path: Path
) -> None:
    kept = tmp_path / "ltdb-20200101T000000Z.dump"
    kept.write_bytes(b"an earlier dump")
    failed = run(
        "backup.sh", BACKUP_DIR=str(tmp_path), BACKUP_DATABASE="no_such_database", BACKUP_KEEP="1"
    )
    assert failed.returncode != 0
    assert [path.name for path in tmp_path.iterdir()] == [kept.name]


def test_no_dump_is_made_without_room_for_it(source: str, tmp_path: Path) -> None:
    kept = tmp_path / "ltdb-20200101T000000Z.dump"
    kept.write_bytes(b"an earlier dump")
    # More than any disk has free.
    refused = run(
        "backup.sh",
        BACKUP_DIR=str(tmp_path),
        BACKUP_DATABASE=source,
        BACKUP_KEEP="1",
        BACKUP_MIN_FREE_MB="999999999",
    )
    assert refused.returncode == 3
    assert "Not enough room" in refused.stderr
    assert [path.name for path in tmp_path.iterdir()] == [kept.name]


def test_the_first_dump_needs_room_for_the_database(source: str, tmp_path: Path) -> None:
    # With no dump to go by, the size of the database is what it is taken
    # to need: the message names more than the megabyte or so of nothing.
    refused = run(
        "backup.sh",
        BACKUP_DIR=str(tmp_path),
        BACKUP_DATABASE=source,
        BACKUP_MIN_FREE_MB="999999999",
    )
    assert refused.returncode == 3
    needed = re.search(r"needs about (\d+) MB", refused.stderr)
    assert needed is not None and int(needed.group(1)) >= 5
    assert not list(tmp_path.iterdir())


def test_what_a_cut_off_dump_left_is_removed(source: str, tmp_path: Path) -> None:
    left = tmp_path / ".ltdb-20200101T000000Z.dump.partial"
    left.write_bytes(b"half a dump")
    then = time.time() - 2 * 3600
    os.utime(left, (then, then))
    # One that may be a dump being made now stays.
    now = tmp_path / ".ltdb-20200102T000000Z.dump.partial"
    now.write_bytes(b"half a dump")
    made = run("backup.sh", BACKUP_DIR=str(tmp_path), BACKUP_DATABASE=source)
    assert made.returncode == 0, made.stderr
    assert not left.exists()
    assert now.exists()


def test_settings_not_in_the_environment_are_read_from_the_env_file(
    source: str, tmp_path: Path
) -> None:
    """The service's settings are in .env: a dump by hand must not keep
    fewer than the service was told to."""
    folder = tmp_path / "dumps"
    folder.mkdir()
    earlier = [folder / f"ltdb-2020010{day}T000000Z.dump" for day in range(1, 10)]
    for dump in earlier:
        dump.write_bytes(b"an earlier dump")
    settings = tmp_path / "env"
    settings.write_text(f"OTHER=1\nexport BACKUP_KEEP=30\nBACKUP_DIR = '{folder}'\n")
    environment = {
        name: value for name, value in os.environ.items() if not name.startswith("BACKUP_")
    }
    made = subprocess.run(
        [str(ROOT / "deploy" / "backup.sh")],
        cwd=ROOT,
        check=False,
        env={**environment, "BACKUP_ENV_FILE": str(settings), "BACKUP_DATABASE": source},
        capture_output=True,
        text=True,
        timeout=120,
    )
    assert made.returncode == 0, made.stderr
    assert len(dumps(folder)) == 10
    # The environment wins over the file.
    fewer = subprocess.run(
        [str(ROOT / "deploy" / "backup.sh")],
        cwd=ROOT,
        check=False,
        env={
            **environment,
            "BACKUP_ENV_FILE": str(settings),
            "BACKUP_DATABASE": source,
            "BACKUP_KEEP": "2",
        },
        capture_output=True,
        text=True,
        timeout=120,
    )
    assert fewer.returncode == 0, fewer.stderr
    assert len(dumps(folder)) == 2


def test_the_service_container_makes_the_same_dump(source: str, tmp_path: Path) -> None:
    """One dump by the `backup` service's container, with its own pg_dump."""
    made = subprocess.run(
        ["docker", "compose", "run", "--rm", "--no-deps", "-T"]
        + ["--entrypoint", "/deploy/backup.sh", "backup"],
        cwd=ROOT,
        check=False,
        env={
            **os.environ,
            "BACKUP_DIR": str(tmp_path),
            "BACKUP_DATABASE": source,
            "BACKUP_UID": str(os.getuid()),
            "BACKUP_GID": str(os.getgid()),
        },
        capture_output=True,
        text=True,
        timeout=180,
    )
    assert made.returncode == 0, made.stderr
    (dump,) = dumps(tmp_path)
    # The host's user owns it and nobody else reads it, so restore.sh can.
    assert dump.stat().st_uid == os.getuid()
    assert stat.S_IMODE(dump.stat().st_mode) == 0o600
    listing = subprocess.run(
        ["docker", "compose", "exec", "-T", "db", "pg_restore", "--list"],
        cwd=ROOT,
        check=False,
        stdin=dump.open("rb"),
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert "TABLE DATA public report " in listing.stdout


def service(folder: Path, stub: Path, **environment: str) -> subprocess.Popen[str]:
    """deploy/backup-service.sh, looking at the folder every second, with a
    stand-in for backup.sh."""
    return subprocess.Popen(
        [str(ROOT / "deploy" / "backup-service.sh")],
        env={
            **os.environ,
            "BACKUP_DIR": str(folder),
            "BACKUP_SCRIPT": str(stub),
            "BACKUP_CHECK_SECONDS": "1",
            **environment,
        },
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )


def stand_in(tmp_path: Path, body: str) -> tuple[Path, Path]:
    """A script in place of backup.sh that notes each time it is run."""
    runs = tmp_path / "runs"
    stub = tmp_path / "stub.sh"
    stub.write_text(f"#!/usr/bin/env bash\necho run >>{runs}\n{body}\n")
    stub.chmod(0o700)
    return stub, runs


def count(runs: Path) -> int:
    return len(runs.read_text().splitlines()) if runs.exists() else 0


def waited(runs: Path, seconds: float) -> bool:
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if count(runs):
            return True
        time.sleep(0.1)
    return False


@pytest.mark.parametrize("age_hours", [None, 30])
def test_the_service_dumps_when_no_dump_is_newer_than_the_interval(
    age_hours: int | None, tmp_path: Path
) -> None:
    folder = tmp_path / "dumps"
    folder.mkdir()
    if age_hours is not None:
        old = folder / "ltdb-20200101T000000Z.dump"
        old.write_bytes(b"an earlier dump")
        then = time.time() - age_hours * 3600
        os.utime(old, (then, then))
    stub, runs = stand_in(tmp_path, "exit 0")
    running = service(folder, stub, BACKUP_INTERVAL_HOURS="24")
    try:
        assert waited(runs, 20)
    finally:
        running.kill()
        running.wait()


def test_the_service_waits_while_a_dump_is_newer_than_the_interval(tmp_path: Path) -> None:
    folder = tmp_path / "dumps"
    folder.mkdir()
    recent = folder / "ltdb-20200101T000000Z.dump"
    recent.write_bytes(b"a dump made by hand")
    then = time.time() - 3 * 3600
    os.utime(recent, (then, then))
    stub, runs = stand_in(tmp_path, "exit 0")
    running = service(folder, stub, BACKUP_INTERVAL_HOURS="24")
    try:
        assert not waited(runs, 4)
    finally:
        running.kill()
        running.wait()


def test_a_dump_that_failed_is_not_tried_again_at_once(tmp_path: Path) -> None:
    folder = tmp_path / "dumps"
    folder.mkdir()
    stub, runs = stand_in(tmp_path, "exit 1")
    running = service(folder, stub, BACKUP_INTERVAL_HOURS="24")
    try:
        assert waited(runs, 20)
        # Several looks at the folder later, still the one try.
        time.sleep(4)
        assert count(runs) == 1
    finally:
        running.kill()
        _, errors = running.communicate()
    assert "The next try is in 60 minutes" in errors


def test_an_interval_of_zero_makes_no_dumps(tmp_path: Path) -> None:
    folder = tmp_path / "dumps"
    folder.mkdir()
    stub, runs = stand_in(tmp_path, "exit 0")
    running = service(folder, stub, BACKUP_INTERVAL_HOURS="0")
    try:
        assert not waited(runs, 3)
        # It stays up: a service that ended would be started again.
        assert running.poll() is None
    finally:
        running.kill()
        running.wait()


@pytest.mark.parametrize("hours", ["daily", "-1", "1.5"])
def test_the_service_refuses_an_interval_that_is_not_hours(hours: str, tmp_path: Path) -> None:
    stub, runs = stand_in(tmp_path, "exit 0")
    running = service(tmp_path, stub, BACKUP_INTERVAL_HOURS=hours)
    assert running.wait(timeout=10) == 2
    assert not runs.exists()


def test_a_file_that_is_not_a_dump_leaves_the_database_empty(target: str, tmp_path: Path) -> None:
    if shutil.which("docker") is None or psql("postgres", "SELECT 1").returncode != 0:
        pytest.skip("the Compose database is not there")
    broken = tmp_path / "ltdb-broken.dump"
    broken.write_bytes(b"not a dump")
    failed = run("restore.sh", str(broken), target)
    assert failed.returncode != 0
    tables = psql(target, "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")
    assert tables.stdout.strip() == "0"


@pytest.mark.parametrize(
    ("script", "arguments", "environment"),
    [
        ("backup.sh", [], {"BACKUP_KEEP": "0"}),
        ("backup.sh", [], {"BACKUP_KEEP": "many"}),
        ("backup.sh", [], {"BACKUP_DATABASE": "a; DROP DATABASE b"}),
        ("backup.sh", [], {"BACKUP_MIN_FREE_MB": "plenty"}),
        ("restore.sh", [], {}),
        ("restore.sh", ["/no/such/file.dump"], {}),
        ("restore.sh", [__file__, "a; DROP DATABASE b"], {}),
    ],
)
def test_a_wrong_setting_is_refused_before_anything_runs(
    script: str, arguments: list[str], environment: dict[str, str], tmp_path: Path
) -> None:
    refused = run(script, *arguments, BACKUP_DIR=str(tmp_path / "dumps"), **environment)
    assert refused.returncode == 2
    assert not (tmp_path / "dumps").exists()
