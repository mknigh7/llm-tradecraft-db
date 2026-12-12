from compression import zstd

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from conftest import alembic_config, scratch_database
from sqlalchemy import CheckConstraint, Engine, create_engine, make_url, text
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.orm import sessionmaker

from llm_tradecraft_db import cli
from llm_tradecraft_db.db import models  # noqa: F401
from llm_tradecraft_db.db.base import Base
from llm_tradecraft_db.db.migrations import current_revision, head_revision, require_head
from llm_tradecraft_db.db.models.search import (
    EMBEDDING_INDEX_PREFIX,
    MIGRATED_EMBEDDING_MODELS,
)


def test_migrations_match_models(engine: Engine) -> None:
    with engine.connect() as connection:
        diff = compare_metadata(MigrationContext.configure(connection), Base.metadata)
    # The vector index of each embedding model is made at run time
    # (`enrich/embedding_models.py`), not by the metadata.
    diff = [
        change
        for change in diff
        if not (change[0] == "remove_index" and change[1].name.startswith(EMBEDDING_INDEX_PREFIX))
    ]
    assert diff == []


CHECK_DEFINITIONS = text(
    "SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint"
    " WHERE contype = 'c' AND conrelid = CAST(:table AS regclass)"
)


def test_check_constraints_match_models(engine: Engine) -> None:
    """Autogenerate does not compare CHECK constraints, so compare them here.

    Postgres rewrites an expression when it stores it. Each model's checks
    are therefore added to a scratch copy of the migrated table, and the two
    stored definitions are compared.
    """
    with engine.connect() as connection:
        for table in Base.metadata.tables.values():
            connection.execute(text(f'CREATE TEMP TABLE probe (LIKE public."{table.name}")'))
            for constraint in table.constraints:
                if isinstance(constraint, CheckConstraint):
                    connection.execute(
                        text(
                            f'ALTER TABLE probe ADD CONSTRAINT "{constraint.name}"'
                            f" CHECK ({constraint.sqltext})"
                        )
                    )
            expected = dict(connection.execute(CHECK_DEFINITIONS, {"table": "probe"}).all())
            actual = dict(
                connection.execute(CHECK_DEFINITIONS, {"table": f'public."{table.name}"'}).all()
            )
            connection.execute(text("DROP TABLE probe"))
            assert actual == expected, table.name


GENERATED = text(
    "SELECT a.attname, pg_get_expr(d.adbin, d.adrelid) FROM pg_attribute a"
    " JOIN pg_attrdef d ON (d.adrelid, d.adnum) = (a.attrelid, a.attnum)"
    " WHERE a.attgenerated = 's' AND a.attrelid = CAST(:table AS regclass)"
)


def test_generated_columns_match_models(engine: Engine) -> None:
    """Autogenerate does not compare a generated column's expression either,
    as of the full-text columns; compared the same way as the checks."""
    compared = 0
    with engine.connect() as connection:
        for table in Base.metadata.tables.values():
            computed = [column for column in table.columns if column.computed is not None]
            if not computed:
                continue
            connection.execute(text(f'CREATE TEMP TABLE probe (LIKE public."{table.name}")'))
            for column in computed:
                connection.execute(text(f'ALTER TABLE probe DROP COLUMN "{column.name}"'))
                connection.execute(
                    text(
                        f'ALTER TABLE probe ADD COLUMN "{column.name}" {column.type.compile()}'
                        f" GENERATED ALWAYS AS ({column.computed.sqltext}) STORED"
                    )
                )
                compared += 1
            expected = dict(connection.execute(GENERATED, {"table": "probe"}).all())
            actual = dict(connection.execute(GENERATED, {"table": f'public."{table.name}"'}).all())
            connection.execute(text("DROP TABLE probe"))
            assert actual == expected, table.name
    assert compared >= 5


UPDATE, DELETE, ANY_CHANGE = {"UPDATE"}, {"DELETE"}, {"INSERT", "UPDATE", "DELETE"}
EXPECTED_TRIGGERS = {
    ("blob", "blob_immutable"): UPDATE,
    ("report", "report_frozen_fields"): UPDATE,
    ("extraction", "extraction_frozen"): UPDATE,
    ("behavior", "behavior_frozen"): UPDATE,
    ("entity_mention", "entity_mention_frozen"): UPDATE,
    ("behavior_source", "evidence_row_immutable"): UPDATE,
    ("technical_detail", "evidence_row_immutable"): UPDATE,
    ("extraction", "evidence_deleted_with_report"): DELETE,
    ("behavior", "evidence_deleted_with_report"): DELETE,
    ("behavior_source", "evidence_deleted_with_report"): DELETE,
    ("technical_detail", "evidence_deleted_with_report"): DELETE,
    ("entity_mention", "evidence_deleted_with_report"): DELETE,
    ("brief", "brief_immutable"): UPDATE,
    ("brief_source", "brief_source_frozen"): ANY_CHANGE,
    ("brief_behavior", "brief_behavior_frozen"): ANY_CHANGE,
}


def test_triggers_are_enabled_row_level_and_fire_before_the_right_events(engine: Engine) -> None:
    # tgtype bits: 1 row-level, 2 before, 4 insert, 8 delete, 16 update.
    with engine.connect() as connection:
        rows = connection.execute(
            text(
                "SELECT c.relname, t.tgname, p.proname, t.tgenabled, t.tgtype"
                " FROM pg_trigger t"
                " JOIN pg_class c ON c.oid = t.tgrelid"
                " JOIN pg_proc p ON p.oid = t.tgfoid"
                " WHERE NOT t.tgisinternal"
            )
        ).all()

    actual = {}
    for table, name, function, enabled, kind in rows:
        # Every trigger calls the function it is named after.
        assert function == name, (table, name)
        assert enabled == "O", (table, name)
        assert kind & 3 == 3, (table, name)
        events = {"INSERT": 4, "DELETE": 8, "UPDATE": 16}
        actual[table, name] = {event for event, bit in events.items() if kind & bit}
    assert actual == EXPECTED_TRIGGERS


def test_blob_bytes_are_stored_uncompressed_out_of_line(engine: Engine) -> None:
    with engine.connect() as connection:
        storage = connection.scalar(
            text(
                "SELECT attstorage FROM pg_attribute"
                " WHERE attrelid = 'blob'::regclass AND attname = 'bytes'"
            )
        )
    assert storage == "e"


def test_embedding_indexes_are_partial_hnsw_cosine(engine: Engine) -> None:
    with engine.connect() as connection:
        definitions = dict(
            tuple(row)
            for row in connection.execute(
                text(
                    "SELECT indexname, indexdef FROM pg_indexes"
                    " WHERE tablename = 'embedding' AND indexname LIKE 'ix_embedding_hnsw_%'"
                )
            )
        )
        registered = dict(
            tuple(row)
            for row in connection.execute(text("SELECT index_name, model_id FROM embedding_model"))
        )
    # Each registered model has its index, and there is no other.
    assert registered == {
        f"ix_embedding_hnsw_{name}": model_id
        for name, model_id in MIGRATED_EMBEDDING_MODELS.items()
    }
    assert set(definitions) == set(registered)
    for name, model_id in MIGRATED_EMBEDDING_MODELS.items():
        definition = definitions[f"ix_embedding_hnsw_{name}"]
        assert "USING hnsw (embedding vector_cosine_ops)" in definition
        assert f"WHERE (model_id = '{model_id}'::text)" in definition


def test_entity_source_is_backfilled_from_the_attack_id() -> None:
    with scratch_database() as url:
        config = alembic_config(url)
        command.upgrade(config, "0005")
        engine = create_engine(url)
        try:
            with engine.begin() as connection:
                connection.execute(
                    text(
                        "INSERT INTO entity (kind, name, attack_id) VALUES"
                        " ('actor', 'APT29', 'G0016'), ('actor', 'Local Cluster', NULL)"
                    )
                )
            command.upgrade(config, "0006")
            with engine.connect() as connection:
                rows = connection.execute(text("SELECT name, source FROM entity")).all()
            assert dict(rows) == {"APT29": "attack", "Local Cluster": "operator"}
            command.downgrade(config, "0005")
            with engine.connect() as connection:
                assert connection.scalar(text("SELECT count(*) FROM entity")) == 2
        finally:
            engine.dispose()


def test_the_job_runner_migration_refuses_rows_it_would_break() -> None:
    with scratch_database() as url:
        config = alembic_config(url)
        command.upgrade(config, "0007")
        engine = create_engine(url)

        def refused(insert: str, problem: str) -> None:
            with engine.begin() as connection:
                connection.execute(text(insert))
            with pytest.raises(RuntimeError, match=problem):
                command.upgrade(config, "0008")
            with engine.begin() as connection:
                assert connection.scalar(text("SELECT version_num FROM alembic_version")) == "0007"
                connection.execute(text("DELETE FROM job"))

        try:
            refused(
                "INSERT INTO job (kind, idempotency_key) VALUES ('ingest', 'k')",
                "idempotency keys",
            )
            refused("INSERT INTO job (kind, state) VALUES ('ingest', 'running')", "marked running")
            with engine.begin() as connection:
                connection.execute(text("INSERT INTO report (filename) VALUES ('a.pdf')"))
            refused(
                "INSERT INTO job (kind, report_id) SELECT kind, id FROM report,"
                " (VALUES ('ingest'), ('extraction')) AS kinds (kind)",
                "more than one queued job",
            )
            refused(
                "INSERT INTO job (kind, report_id) SELECT 'brief_draft', id FROM report",
                "attached to a report",
            )

            with engine.begin() as connection:
                connection.execute(
                    text(
                        "INSERT INTO job (kind, state, created_at) VALUES"
                        " ('ingest', 'queued', now() - interval '1 day')"
                    )
                )
            command.upgrade(config, "0008")
            with engine.connect() as connection:
                row = connection.execute(
                    text("SELECT run_after = created_at, lease_token, payload FROM job")
                ).one()
            assert tuple(row) == (True, 0, {})
        finally:
            engine.dispose()


def test_name_decisions_downgrades_with_its_jobs_and_refuses_a_models_rows() -> None:
    with scratch_database() as url:
        config = alembic_config(url)
        command.upgrade(config, "0012")
        engine = create_engine(url)

        def run(*statements: str) -> None:
            with engine.begin() as connection:
                for statement in statements:
                    connection.execute(text(statement))

        def refused(problem: str, undo: str) -> None:
            with pytest.raises(RuntimeError, match=problem):
                command.downgrade(config, "0012")
            with engine.connect() as connection:
                assert connection.scalar(text("SELECT version_num FROM alembic_version")) == "0013"
                # Nothing of the downgrade stayed: the job it deletes first is there.
                assert connection.scalar(text("SELECT count(*) FROM job")) == 2
            run(undo)

        try:
            run(
                "INSERT INTO report (filename) VALUES ('a.pdf')",
                "INSERT INTO extraction"
                " (report_id, document, prompt_version, schema_version, model_alias, model_id)"
                " SELECT id, '{}', 'p', 's', 'a', 'm' FROM report",
                "INSERT INTO entity (kind, name, source) VALUES ('actor', 'APT29', 'attack')",
                "INSERT INTO entity_alias (entity_id, kind, alias, source)"
                " SELECT id, kind, name, 'attack' FROM entity",
                "INSERT INTO entity_mention"
                " (extraction_id, report_id, surface_text, entity_kind, start_line, end_line)"
                " SELECT id, report_id, 'Cozy Bear', 'actor', 1, 1 FROM extraction",
            )
            command.upgrade(config, "0013")
            with engine.connect() as connection:
                row = connection.execute(
                    text("SELECT suggestion, reopened_at, status FROM entity_mention")
                ).one()
                policies = connection.scalar(text("SELECT count(*) FROM names_policy"))
            assert (tuple(row), policies) == ((None, None, "unresolved"), 0)

            # What the code after this revision writes.
            run(
                "INSERT INTO names_policy (text, sha256, created_by)"
                " VALUES ('A tool is a program.', repeat('0', 64), 'admin-cli')",
                "INSERT INTO rejected_name (kind, name, created_by)"
                " VALUES ('tool', 'PowerShell', 'ltdb_x')",
                'UPDATE entity_mention SET suggestion = \'{"decision": "new"}\','
                " reopened_at = now()",
                "INSERT INTO job (kind, report_id, state)"
                " SELECT 'name_decision', id, 'succeeded' FROM report",
                "INSERT INTO job (kind) VALUES ('attack_import')",
            )

            run("UPDATE entity SET source = 'model'")
            refused(
                "entities were made from a model's answers", "UPDATE entity SET source = 'attack'"
            )
            run("UPDATE entity_alias SET source = 'model'")
            refused("aliases have the source 'model'", "UPDATE entity_alias SET source = 'attack'")
            # A name the model resolved to an entity of ATT&CK's: no row of
            # the model's own, and still not to be shown as an operator's.
            run(
                "UPDATE entity_mention SET status = 'resolved', resolved_at = now(),"
                " resolved_by_key_prefix = 'name-decisions',"
                " entity_id = (SELECT id FROM entity)"
            )
            refused(
                "decided from a model's answers",
                "UPDATE entity_mention SET resolved_by_key_prefix = 'ltdb_x'",
            )

            command.downgrade(config, "0012")
            with engine.connect() as connection:
                tables = connection.scalars(
                    text(
                        "SELECT tablename FROM pg_tables WHERE schemaname = 'public'"
                        " AND tablename IN ('names_policy', 'rejected_name')"
                    )
                ).all()
                columns = connection.scalars(
                    text(
                        "SELECT column_name FROM information_schema.columns"
                        " WHERE table_name = 'entity_mention'"
                        " AND column_name IN ('suggestion', 'reopened_at')"
                    )
                ).all()
                kinds = connection.scalars(text("SELECT kind FROM job")).all()
                mention = connection.execute(
                    text("SELECT status, resolved_by_key_prefix FROM entity_mention")
                ).one()
            assert (tables, columns, kinds) == ([], [], ["attack_import"])
            assert tuple(mention) == ("resolved", "ltdb_x")
            # The old CHECKs are back.
            for statement in (
                "INSERT INTO job (kind) VALUES ('name_decision')",
                "UPDATE entity SET source = 'model'",
                "UPDATE entity_alias SET source = 'model'",
            ):
                with pytest.raises(IntegrityError), engine.begin() as connection:
                    connection.execute(text(statement))
            command.upgrade(config, "0013")
        finally:
            engine.dispose()


def test_feed_intake_backfills_report_addresses_and_downgrades_with_feed_rows() -> None:
    with scratch_database() as url:
        config = alembic_config(url)
        command.upgrade(config, "0011")
        engine = create_engine(url)
        try:
            with engine.begin() as connection:
                connection.execute(
                    text(
                        "INSERT INTO report (source_url, final_url, filename) VALUES"
                        " ('https://Vendor.example/a/?utm_source=x', NULL, NULL),"
                        " ('https://vendor.example/b', 'https://vendor.example/final#x', NULL),"
                        " (NULL, NULL, 'a.pdf'),"
                        # A final URL that cannot be put in the one form.
                        " ('https://vendor.example/c', 'https://vendor.example:bad/c', NULL)"
                    )
                )
            command.upgrade(config, "0012")
            with engine.connect() as connection:
                rows = connection.execute(
                    text(
                        "SELECT normalized_source_url, normalized_url, review_mode"
                        " FROM report ORDER BY id"
                    )
                ).all()
                scope = connection.execute(
                    text(
                        "SELECT created_by, sha256 = encode(sha256(convert_to(text, 'UTF8')), 'hex')"
                        " FROM triage_scope"
                    )
                ).all()
            assert [tuple(row) for row in rows] == [
                ("https://vendor.example/a", "https://vendor.example/a", "operator"),
                ("https://vendor.example/b", "https://vendor.example/final", "operator"),
                (None, None, "operator"),
                ("https://vendor.example/c", None, "operator"),
            ]
            assert [tuple(row) for row in scope] == [("migration", True)]

            with engine.begin() as connection:
                connection.execute(
                    text(
                        "INSERT INTO feed (name, url, kind)"
                        " VALUES ('Vendor', 'https://vendor.example/feed.xml', 'primary')"
                    )
                )
                connection.execute(
                    text(
                        "INSERT INTO feed_item (feed_id, guid, link, normalized_url, report_id)"
                        " SELECT feed.id, 'a', 'https://vendor.example/a',"
                        " 'https://vendor.example/a', min(report.id) FROM feed, report"
                        " GROUP BY feed.id"
                    )
                )
                connection.execute(
                    text(
                        "INSERT INTO job (kind, payload) SELECT 'feed_poll',"
                        " jsonb_build_object('feed_id', id) FROM feed"
                    )
                )
                connection.execute(text("INSERT INTO job (kind) VALUES ('attack_import')"))
            command.downgrade(config, "0011")
            with engine.connect() as connection:
                tables = connection.scalars(
                    text(
                        "SELECT tablename FROM pg_tables WHERE schemaname = 'public'"
                        " AND tablename IN ('feed', 'feed_item', 'triage_scope')"
                    )
                ).all()
                columns = connection.scalars(
                    text(
                        "SELECT column_name FROM information_schema.columns"
                        " WHERE table_name = 'report' AND column_name IN"
                        " ('review_mode', 'normalized_source_url', 'normalized_url')"
                    )
                ).all()
                kinds = connection.scalars(text("SELECT kind FROM job")).all()
                reports = connection.scalar(text("SELECT count(*) FROM report"))
            assert (tables, columns, kinds, reports) == ([], [], ["attack_import"], 4)
            command.upgrade(config, "0012")
            with engine.connect() as connection:
                assert connection.scalar(text("SELECT count(*) FROM triage_scope")) == 1
        finally:
            engine.dispose()


def test_software_names_fills_the_kind_and_goes_back_only_without_a_name_across_kinds() -> None:
    with scratch_database() as url:
        config = alembic_config(url)
        command.upgrade(config, "0013")
        engine = create_engine(url)

        def run(*statements: str) -> None:
            with engine.begin() as connection:
                for statement in statements:
                    connection.execute(text(statement))

        def refused(statement: str) -> None:
            with pytest.raises(IntegrityError), engine.begin() as connection:
                connection.execute(text(statement))

        def to(entity: str) -> str:
            return f"(SELECT id FROM entity WHERE name = '{entity}')"

        try:
            run(
                "INSERT INTO report (filename) VALUES ('a.pdf')",
                "INSERT INTO extraction"
                " (report_id, document, prompt_version, schema_version, model_alias, model_id)"
                " SELECT id, '{}', 'p', 's', 'a', 'm' FROM report",
                "INSERT INTO entity (kind, name) VALUES"
                " ('actor', 'APT29'), ('malware', 'Cobalt Strike'), ('tool', 'Mimikatz')",
                "INSERT INTO entity_mention"
                " (extraction_id, report_id, surface_text, entity_kind, start_line, end_line)"
                " SELECT id, report_id, name, kind, 1, 1 FROM extraction,"
                " (VALUES ('Cozy Bear', 'actor'), ('cobalt strike', 'malware'), ('PsExec', 'tool'))"
                " AS written (name, kind)",
                "UPDATE entity_mention SET status = 'resolved',"
                f" entity_id = {to('APT29')} WHERE surface_text = 'Cozy Bear'",
                "UPDATE entity_mention SET status = 'resolved',"
                f" entity_id = {to('Cobalt Strike')} WHERE surface_text = 'cobalt strike'",
            )
            command.upgrade(config, "0014")
            with engine.connect() as connection:
                rows = connection.execute(
                    text(
                        "SELECT surface_text, entity_kind, resolved_kind"
                        " FROM entity_mention ORDER BY id"
                    )
                ).all()
            assert [tuple(row) for row in rows] == [
                ("Cozy Bear", "actor", "actor"),
                ("cobalt strike", "malware", "malware"),
                ("PsExec", "tool", None),
            ]
            # The kind is the entity's, and is written exactly when one is.
            refused("UPDATE entity_mention SET resolved_kind = NULL WHERE entity_id IS NOT NULL")
            refused("UPDATE entity_mention SET resolved_kind = 'tool' WHERE entity_id IS NULL")
            refused(
                "UPDATE entity_mention SET resolved_kind = 'tool'"
                " WHERE surface_text = 'cobalt strike'"
            )
            # An actor's name is not given to software.
            refused(
                f"UPDATE entity_mention SET entity_id = {to('Mimikatz')}, resolved_kind = 'tool'"
                " WHERE surface_text = 'Cozy Bear'"
            )

            # A malware name given to a tool: what the older code cannot hold.
            run(
                f"UPDATE entity_mention SET entity_id = {to('Mimikatz')}, resolved_kind = 'tool'"
                " WHERE surface_text = 'cobalt strike'"
            )
            with pytest.raises(RuntimeError, match="the other software kind"):
                command.downgrade(config, "0013")
            with engine.connect() as connection:
                assert connection.scalar(text("SELECT version_num FROM alembic_version")) == "0014"
            run(
                f"UPDATE entity_mention SET entity_id = {to('Cobalt Strike')},"
                " resolved_kind = 'malware' WHERE surface_text = 'cobalt strike'"
            )
            command.downgrade(config, "0013")
            with engine.connect() as connection:
                columns = connection.scalars(
                    text(
                        "SELECT column_name FROM information_schema.columns"
                        " WHERE table_name = 'entity_mention' AND column_name = 'resolved_kind'"
                    )
                ).all()
                resolved = connection.scalar(
                    text("SELECT count(*) FROM entity_mention WHERE entity_id IS NOT NULL")
                )
            assert (columns, resolved) == ([], 2)
            # The old rule is back: an entity of the name's kind only.
            refused(
                f"UPDATE entity_mention SET entity_id = {to('Mimikatz')}"
                " WHERE surface_text = 'cobalt strike'"
            )
            command.upgrade(config, "0014")
        finally:
            engine.dispose()


def test_upgrade_settles_only_items_waiting_on_terminal_triage_jobs() -> None:
    with scratch_database() as url:
        config = alembic_config(url)
        command.upgrade(config, "0019")
        engine = create_engine(url)
        try:
            with engine.begin() as connection:
                connection.execute(
                    text(
                        "INSERT INTO feed (name, url, kind)"
                        " VALUES ('Vendor', 'https://example.org', 'primary')"
                    )
                )
                connection.execute(
                    text(
                        "INSERT INTO job (kind, state, error) VALUES"
                        " ('feed_triage', 'failed', 'fetch_status: error'),"
                        " ('feed_triage', 'cancelled', 'network: earlier retry'),"
                        " ('feed_triage', 'queued', NULL)"
                    )
                )
                connection.execute(
                    text(
                        "INSERT INTO feed_item"
                        " (feed_id, guid, link, normalized_url, state, triage_job_id)"
                        " SELECT feed.id, job.id::text, job.id::text, job.id::text, 'triaging', job.id"
                        " FROM feed CROSS JOIN job"
                    )
                )
            command.upgrade(config, "0020")
            with engine.connect() as connection:
                rows = connection.execute(
                    text("SELECT state, error FROM feed_item ORDER BY triage_job_id")
                ).all()
                assert rows == [
                    ("failed", "fetch_status: error"),
                    ("failed", "cancelled: The job was cancelled."),
                    ("triaging", None),
                ]
        finally:
            engine.dispose()


def test_the_downgrade_drops_the_index_of_a_model_registered_since() -> None:
    with scratch_database() as url:
        config = alembic_config(url)
        command.upgrade(config, "head")
        engine = create_engine(url)
        try:
            with engine.begin() as connection:
                connection.execute(
                    text(
                        "CREATE INDEX ix_embedding_hnsw_model_4 ON embedding USING hnsw"
                        " (embedding vector_cosine_ops) WHERE model_id = 'provider/new'"
                    )
                )
            command.downgrade(config, "0015")
            with engine.connect() as connection:
                names = set(
                    connection.scalars(
                        text(
                            "SELECT indexname FROM pg_indexes WHERE tablename = 'embedding'"
                            " AND indexname LIKE 'ix_embedding_hnsw_%'"
                        )
                    )
                )
            assert names == {f"ix_embedding_hnsw_{name}" for name in MIGRATED_EMBEDDING_MODELS}
        finally:
            engine.dispose()


def test_db_migrate_brings_an_empty_database_to_the_newest_migration(
    capsys: pytest.CaptureFixture[str],
) -> None:
    with scratch_database() as url:
        engine = create_engine(url)
        factory = sessionmaker(bind=engine)
        try:
            head = head_revision()
            assert cli.main(["db", "migrate"], session_factory=factory) == 0
            assert f"was at migration none and is now at {head}" in capsys.readouterr().out
            assert current_revision(engine) == head
            require_head(engine)

            assert cli.main(["db", "migrate"], session_factory=factory) == 0
            assert "Nothing was changed" in capsys.readouterr().out
        finally:
            engine.dispose()


def test_db_migrate_says_why_it_failed_without_the_address(
    capsys: pytest.CaptureFixture[str],
) -> None:
    with scratch_database() as url:
        # An account the server does not have.
        wrong = make_url(url).set(username="llm_tradecraft_nobody", password="s3cret-word")
        engine = create_engine(wrong)
        try:
            assert cli.main(["db", "migrate"], session_factory=sessionmaker(bind=engine)) == 1
            said = capsys.readouterr().err
            assert said.startswith("error: the migration failed: ")
            assert "s3cret-word" not in said
            assert len(said.splitlines()) == 1
        finally:
            engine.dispose()


def test_blob_compression_migrates_the_blobs_already_there_both_ways() -> None:
    page = b"<html>" + b"<p>The dump was copied out over the VPN session.</p>" * 300 + b"</html>"
    picture = b"\x89PNG" + b"<p>not tried, as an image</p>" * 300
    rows = {"a" * 64: (page, "text/html"), "b" * 64: (picture, "image/png")}
    held = text("SELECT hash, encoding, size, octet_length(bytes), bytes FROM blob ORDER BY hash")
    with scratch_database() as url:
        config = alembic_config(url)
        command.upgrade(config, "0016")
        engine = create_engine(url)
        try:
            with engine.begin() as connection:
                for blob_hash, (data, mime_type) in rows.items():
                    connection.execute(
                        text(
                            "INSERT INTO blob (hash, bytes, size, mime_type)"
                            " VALUES (:hash, :bytes, :size, :mime_type)"
                        ),
                        {
                            "hash": blob_hash,
                            "bytes": data,
                            "size": len(data),
                            "mime_type": mime_type,
                        },
                    )
                connection.execute(
                    text(
                        "INSERT INTO report (source_url, content_hash) VALUES ('https://a.example', :hash)"
                    ),
                    {"hash": "a" * 64},
                )
            command.upgrade(config, "0017")
            with engine.connect() as connection:
                first, second = connection.execute(held).all()
                assert (first.encoding, first.size) == ("zstd", len(page))
                assert first.octet_length < len(page) // 10
                assert zstd.decompress(bytes(first.bytes)) == page
                assert (second.encoding, bytes(second.bytes)) == ("identity", picture)
                # The rows cannot be changed again once the migration is done.
                with pytest.raises(DBAPIError, match="immutable"):
                    connection.execute(text("UPDATE blob SET mime_type = 'text/plain'"))
            command.downgrade(config, "0016")
            with engine.connect() as connection:
                assert [
                    bytes(row)
                    for row in connection.scalars(text("SELECT bytes FROM blob ORDER BY hash"))
                ] == [page, picture]
                with pytest.raises(DBAPIError, match="immutable"):
                    connection.execute(text("UPDATE blob SET mime_type = 'text/plain'"))
        finally:
            engine.dispose()
