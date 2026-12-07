"""Feed intake: feeds, their items, the triage scope, and what a report
needs for them (design 6.12).

Revision ID: 0012
Revises: 0011
"""

import hashlib

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

from llm_tradecraft_db.ingest.urls import normalize

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None

OLD_KINDS = (
    "'ingest', 'figure_capture', 'figure_enrichment', 'extraction', 'normalization',"
    " 'technique_mapping', 'entity_resolution', 'quality_scoring', 'indexing',"
    " 'duplicate_detection', 'brief_draft', 'embedding_backfill', 'attack_import',"
    " 'attack_remap'"
)
OLD_REPORTLESS = "'brief_draft', 'embedding_backfill', 'attack_import'"
POLL_ACTIVE = sa.text("kind = 'feed_poll' AND state IN ('queued', 'running')")
TRIAGE_ACTIVE = sa.text("kind = 'feed_triage' AND state IN ('queued', 'running')")

# The first triage scope: endpoint tradecraft a red team can reproduce.
# Later versions are added with `llm-tradecraft-admin feeds scope set`.
SEED_SCOPE = """\
In scope. The report shows how an attacker operated on endpoints (Windows,
Linux or macOS workstations and servers) in enough technical detail for a
red team to reproduce the behavior. Signs of that detail:
- command lines, scripts or tool invocations as the attacker ran them;
- execution chains: what started what, living-off-the-land binaries,
  loaders, injection, sideloading;
- persistence, privilege escalation, credential access, lateral movement
  or defense evasion shown at the host level: file paths, registry keys,
  services, scheduled tasks, API calls, named pipes, driver or EDR
  tampering, log tampering;
- analysis of malware or a tool that explains what it does on the host,
  not only its family name or its hashes.
Incident reports, campaign write-ups, malware analyses and offensive
research with this detail are in scope, whoever publishes them.

Borderline. Decide "borderline" for:
- tradecraft with reproducible detail that does not take place on an
  endpoint: a cloud control plane, an identity provider or SaaS tenant,
  network or edge devices, mobile devices, industrial systems;
- an exploit or vulnerability write-up whose post-exploitation detail is
  thin or absent;
- a report that names endpoint techniques but gives little procedure;
- a report whose detail is only in images or attachments that the text
  does not reproduce.

Out of scope.
- lists of indicators (hashes, addresses, domains) with no behavior;
- vulnerability announcements, patch notes and CVE roundups with no
  attacker behavior;
- product announcements, marketing, vendor capability pieces, webinars,
  events, hiring;
- news of a breach, an arrest, a fine, a policy or an opinion with no
  technical detail;
- statistics and trend reports with no procedures;
- defensive or detection guidance with no attacker procedure;
- phishing, fraud and scam awareness where nothing runs on a host.

Confidence. "high" only when the text itself shows the detail. A headline,
a teaser or a promise of detail is not detail.
"""


def _timestamp(name: str, **arguments: object) -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), **arguments)


def _created(name: str) -> sa.Column:
    return _timestamp(name, server_default=sa.text("now()"), nullable=False)


def upgrade() -> None:
    op.create_table(
        "feed",
        sa.Column("id", sa.BigInteger(), sa.Identity(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("url", sa.Text(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("enabled", sa.Boolean(), server_default=sa.true(), nullable=False),
        sa.Column("auto_confirm", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("poll_minutes", sa.Integer(), server_default=sa.text("60"), nullable=False),
        sa.Column("backfill_limit", sa.Integer(), server_default=sa.text("5"), nullable=False),
        _timestamp("next_poll_at"),
        _timestamp("last_polled_at"),
        _timestamp("last_success_at"),
        sa.Column("last_error", sa.Text()),
        sa.Column(
            "consecutive_failures", sa.Integer(), server_default=sa.text("0"), nullable=False
        ),
        sa.Column("body_hash", sa.Text()),
        sa.Column("notes", sa.Text()),
        _created("created_at"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_feed")),
        sa.UniqueConstraint("name", name=op.f("uq_feed_name")),
        sa.UniqueConstraint("url", name=op.f("uq_feed_url")),
        sa.CheckConstraint("kind IN ('primary', 'aggregator')", name=op.f("ck_feed_kind")),
        sa.CheckConstraint(
            "kind <> 'aggregator' OR NOT auto_confirm", name=op.f("ck_feed_aggregator_not_auto")
        ),
        sa.CheckConstraint("poll_minutes > 0", name=op.f("ck_feed_poll_minutes_positive")),
        sa.CheckConstraint("backfill_limit >= 0", name=op.f("ck_feed_backfill_limit_nonnegative")),
        sa.CheckConstraint(
            "consecutive_failures >= 0", name=op.f("ck_feed_consecutive_failures_nonnegative")
        ),
    )
    scope = op.create_table(
        "triage_scope",
        sa.Column("id", sa.BigInteger(), sa.Identity(), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("sha256", sa.Text(), nullable=False),
        _created("created_at"),
        sa.Column("created_by", sa.Text(), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_triage_scope")),
        sa.CheckConstraint("sha256 ~ '^[0-9a-f]{64}$'", name=op.f("ck_triage_scope_sha256_hex")),
    )
    op.bulk_insert(
        scope,
        [
            {
                "text": SEED_SCOPE,
                "sha256": hashlib.sha256(SEED_SCOPE.encode()).hexdigest(),
                "created_by": "migration",
            }
        ],
    )
    op.create_table(
        "feed_item",
        sa.Column("id", sa.BigInteger(), sa.Identity(), nullable=False),
        sa.Column("feed_id", sa.BigInteger(), nullable=False),
        sa.Column("guid", sa.Text(), nullable=False),
        sa.Column("link", sa.Text(), nullable=False),
        sa.Column("normalized_url", sa.Text(), nullable=False),
        sa.Column("title", sa.Text()),
        sa.Column("summary", sa.Text()),
        _timestamp("published_at"),
        _created("discovered_at"),
        sa.Column("state", sa.Text(), server_default="new", nullable=False),
        sa.Column("decision", sa.Text()),
        sa.Column("error", sa.Text()),
        sa.Column("verdict", JSONB()),
        sa.Column("scope_id", sa.BigInteger()),
        sa.Column("scope_sha256", sa.Text()),
        sa.Column("prompt_version", sa.Text()),
        sa.Column("model_alias", sa.Text()),
        sa.Column("model_id", sa.Text()),
        sa.Column("input_tokens", sa.Integer()),
        sa.Column("output_tokens", sa.Integer()),
        sa.Column("triage_job_id", sa.BigInteger()),
        _timestamp("triaged_at"),
        sa.Column("report_id", sa.BigInteger()),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_feed_item")),
        sa.ForeignKeyConstraint(
            ["feed_id"], ["feed.id"], name=op.f("fk_feed_item_feed_id_feed"), ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["scope_id"], ["triage_scope.id"], name=op.f("fk_feed_item_scope_id_triage_scope")
        ),
        sa.ForeignKeyConstraint(
            ["triage_job_id"],
            ["job.id"],
            name=op.f("fk_feed_item_triage_job_id_job"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["report_id"],
            ["report.id"],
            name=op.f("fk_feed_item_report_id_report"),
            ondelete="SET NULL",
        ),
        sa.UniqueConstraint("feed_id", "guid", name=op.f("uq_feed_item_feed_id_guid")),
        sa.UniqueConstraint("normalized_url", name=op.f("uq_feed_item_normalized_url")),
        sa.CheckConstraint(
            "state IN ('new', 'triaging', 'ingested', 'out_of_scope', 'duplicate',"
            " 'skipped', 'failed')",
            name=op.f("ck_feed_item_state"),
        ),
        sa.CheckConstraint(
            "decision IN ('auto', 'review', 'reject', 'operator')",
            name=op.f("ck_feed_item_decision"),
        ),
        sa.CheckConstraint(
            "input_tokens >= 0 AND output_tokens >= 0",
            name=op.f("ck_feed_item_tokens_nonnegative"),
        ),
    )
    op.create_index("ix_feed_item_state_published_at", "feed_item", ["state", "published_at"])
    op.create_index("ix_feed_item_scope_id", "feed_item", ["scope_id"])
    op.create_index("ix_feed_item_triage_job_id", "feed_item", ["triage_job_id"])
    op.create_index("ix_feed_item_report_id", "feed_item", ["report_id"])

    op.add_column(
        "report",
        sa.Column("review_mode", sa.Text(), server_default="operator", nullable=False),
    )
    op.create_check_constraint(
        op.f("ck_report_review_mode"), "report", "review_mode IN ('operator', 'automatic')"
    )
    op.add_column("report", sa.Column("normalized_source_url", sa.Text()))
    op.add_column("report", sa.Column("normalized_url", sa.Text()))
    # Reports from before these columns existed. An address that cannot be
    # put in the one form leaves its column null, and the report is then
    # not found by that address.
    connection = op.get_bind()
    rows = connection.execute(
        sa.text("SELECT id, source_url, final_url FROM report WHERE source_url IS NOT NULL")
    ).all()
    for report_id, source_url, final_url in rows:
        connection.execute(
            sa.text(
                "UPDATE report SET normalized_source_url = :source, normalized_url = :url"
                " WHERE id = :id"
            ),
            {
                "id": report_id,
                "source": normalize(source_url),
                # The source stands in only while there is no final URL.
                "url": normalize(final_url if final_url is not None else source_url),
            },
        )
    op.create_index("ix_report_normalized_source_url", "report", ["normalized_source_url"])
    op.create_index("ix_report_normalized_url", "report", ["normalized_url"])

    op.drop_constraint(op.f("ck_job_kind"), "job", type_="check")
    op.create_check_constraint(
        op.f("ck_job_kind"), "job", f"kind IN ({OLD_KINDS}, 'feed_poll', 'feed_triage')"
    )
    op.drop_constraint(op.f("ck_job_reportless_kind"), "job", type_="check")
    op.create_check_constraint(
        op.f("ck_job_reportless_kind"),
        "job",
        f"kind NOT IN ({OLD_REPORTLESS}, 'feed_poll', 'feed_triage') OR report_id IS NULL",
    )
    op.create_index(
        "uq_job_feed_poll_active",
        "job",
        [sa.text("(payload ->> 'feed_id')")],
        unique=True,
        postgresql_where=POLL_ACTIVE,
    )
    op.create_index(
        "uq_job_feed_triage_active",
        "job",
        [sa.text("(payload ->> 'feed_item_id')")],
        unique=True,
        postgresql_where=TRIAGE_ACTIVE,
    )


def downgrade() -> None:
    op.drop_index("uq_job_feed_triage_active", table_name="job", postgresql_where=TRIAGE_ACTIVE)
    op.drop_index("uq_job_feed_poll_active", table_name="job", postgresql_where=POLL_ACTIVE)
    # Before the old CHECKs come back: they refuse the two kinds.
    op.execute("DELETE FROM job WHERE kind IN ('feed_poll', 'feed_triage')")
    op.drop_constraint(op.f("ck_job_reportless_kind"), "job", type_="check")
    op.create_check_constraint(
        op.f("ck_job_reportless_kind"),
        "job",
        f"kind NOT IN ({OLD_REPORTLESS}) OR report_id IS NULL",
    )
    op.drop_constraint(op.f("ck_job_kind"), "job", type_="check")
    op.create_check_constraint(op.f("ck_job_kind"), "job", f"kind IN ({OLD_KINDS})")

    op.drop_index("ix_report_normalized_url", table_name="report")
    op.drop_index("ix_report_normalized_source_url", table_name="report")
    op.drop_column("report", "normalized_url")
    op.drop_column("report", "normalized_source_url")
    op.drop_constraint(op.f("ck_report_review_mode"), "report", type_="check")
    op.drop_column("report", "review_mode")

    op.drop_table("feed_item")
    op.drop_table("triage_scope")
    op.drop_table("feed")
