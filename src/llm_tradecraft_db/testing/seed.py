"""The seed of the test database: a fixed set of rows that every page of
the frontend can be tested against.

Run with:
    python -m llm_tradecraft_db.testing.seed --out <directory>

It works on the database the application's settings name (`DATABASE_URL`),
and refuses any whose name does not end in `_e2e`: the address is checked,
and then the connection is asked for its own name. It empties every
application table, restarts the identities, and writes the rows through
the models in committed transactions, in the order the events would have
happened. Two runs give the same rows with the same IDs. Only three things
differ: the keys, which are random; the audit rows that name them; and
`blob.created_at`, which the storage interface sets.

Rows that record who did something carry `SEED_ACTOR`, a fixed prefix that
is no key's, so they are the same on every run.

`<directory>/keys.json` (mode 0600) holds the three keys. `manifest.json`
names what was seeded, with key names and prefixes and never a key.
Nothing secret is printed.

No model is called and no address fetched: texts are in `texts.py`,
pictures are drawn by `png.py`, and vectors come from `vectors.py`.
"""

import argparse
import json
import os
import uuid
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

from sqlalchemy import DateTime, Engine, create_engine, event, select, text
from sqlalchemy import inspect as sa_inspect
from sqlalchemy.engine import URL
from sqlalchemy.orm import Session

from llm_tradecraft_db import audit, keys
from llm_tradecraft_db.attack import remap
from llm_tradecraft_db.briefs import job as brief_job
from llm_tradecraft_db.config import get_settings
from llm_tradecraft_db.db.base import Base
from llm_tradecraft_db.db.enums import (
    ApiKeyRole,
    FeedDecision,
    FeedItemState,
    FeedKind,
    JobKind,
    JobState,
    ReportState,
    ReviewMode,
    ReviewReason,
)
from llm_tradecraft_db.db.models import (
    Action,
    AttackVersion,
    AttributionRun,
    Behavior,
    BehaviorMention,
    BehaviorProcedure,
    BehaviorSource,
    BehaviorTechnique,
    Brief,
    BriefBehavior,
    BriefSource,
    BriefTag,
    CampaignBehavior,
    CampaignReport,
    Cluster,
    Embedding,
    EmulationCampaign,
    Entity,
    EntityAlias,
    EntityMention,
    Extraction,
    Feed,
    FeedItem,
    Figure,
    Job,
    MappingRun,
    Procedure,
    ProcedureAction,
    Report,
    ReportEntity,
    ReportSection,
    ReportTag,
    Tag,
    TechnicalDetail,
    Technique,
    TriageScope,
)
from llm_tradecraft_db.db.models.search import EMBEDDING_DIMENSION
from llm_tradecraft_db.enrich import (
    attribution_job,
    evidence,
    extraction_job,
    index_job,
    mapping_job,
    quality_job,
)
from llm_tradecraft_db.enrich import sections as section_rules
from llm_tradecraft_db.feeds import stats as feed_stats
from llm_tradecraft_db.ingest import figures as figure_rules
from llm_tradecraft_db.ingest import review
from llm_tradecraft_db.ingest import text as text_rules
from llm_tradecraft_db.jobs.failures import FailureCode, error_text
from llm_tradecraft_db.names import policy as names_policy
from llm_tradecraft_db.names import prompt as names_prompt
from llm_tradecraft_db.storage.blobs import PostgresBlobStore
from llm_tradecraft_db.testing import database, texts, vectors
from llm_tradecraft_db.testing.png import make_png

# Who the seeded writes are recorded for. Shaped like a key prefix; no key has it.
SEED_ACTOR = "ltdb_5eed0001"
KEY_NAMES = {
    ApiKeyRole.READER: "e2e-reader",
    ApiKeyRole.SUBMITTER: "e2e-submitter",
    ApiKeyRole.OPERATOR: "e2e-operator",
}
OLDER_RELEASE = "18.1"
CURRENT_RELEASE = "20.1"
EXTRACTION_MODEL = "anthropic.claude-sonnet-4-5"

# The names policy the seeded answers of a model were made against.
NAMES_POLICY = """An actor is a group or a person a report holds responsible for an intrusion.
A tool is software an operator runs that is also used lawfully. Malware is software made
to do harm. A part of the operating system, a file name and a description of a role are
not entities."""

# Queries for the tests of search. `meaning` holds a word of the subject
# that no seeded text contains, so only the vectors can find the report.
SEARCH_QUERIES = {
    "rich": {"words": "LSASS MiniDump comsvcs", "meaning": "secrets"},
    "ransomware": {"words": "vssadmin shadow copies", "meaning": "extortion"},
    "phishing": {"words": "Word attachment macro", "meaning": "lure"},
}

# Techniques of the two releases: ID, name, tactics. A sub-technique follows
# its technique.
_TECHNIQUES: list[tuple[str, str, list[str]]] = [
    ("T1003", "OS Credential Dumping", ["credential-access"]),
    ("T1003.001", "LSASS Memory", ["credential-access"]),
    ("T1021", "Remote Services", ["lateral-movement"]),
    ("T1021.002", "SMB/Windows Admin Shares", ["lateral-movement"]),
    ("T1021.006", "Windows Remote Management", ["lateral-movement"]),
    ("T1028", "Windows Remote Management", ["execution", "lateral-movement"]),
    ("T1034", "Path Interception", ["persistence", "privilege-escalation"]),
    ("T1038", "DLL Search Order Hijacking", ["persistence", "defense-evasion"]),
    ("T1053", "Scheduled Task/Job", ["execution", "persistence", "privilege-escalation"]),
    ("T1053.005", "Scheduled Task", ["execution", "persistence", "privilege-escalation"]),
    ("T1059", "Command and Scripting Interpreter", ["execution"]),
    ("T1059.001", "PowerShell", ["execution"]),
    ("T1064", "Scripting", ["defense-evasion", "execution"]),
    ("T1086", "PowerShell", ["execution"]),
    ("T1175", "Component Object Model and Distributed COM", ["lateral-movement"]),
    ("T1208", "Kerberoasting", ["credential-access"]),
    ("T1486", "Data Encrypted for Impact", ["impact"]),
    ("T1490", "Inhibit System Recovery", ["impact"]),
    ("T1566", "Phishing", ["initial-access"]),
    ("T1566.001", "Spearphishing Attachment", ["initial-access"]),
    ("T1567", "Exfiltration Over Web Service", ["exfiltration"]),
    ("T1567.002", "Exfiltration to Cloud Storage", ["exfiltration"]),
    ("T1574", "Hijack Execution Flow", ["persistence", "privilege-escalation", "defense-evasion"]),
    ("T1574.001", "DLL", ["persistence", "privilege-escalation", "defense-evasion"]),
]
# What each release says of a technique beyond its name. In both, one is
# deprecated and one revoked; the newer release drops T1208 and retires four more.
_STATUS: dict[str, dict[str, dict[str, Any]]] = {
    OLDER_RELEASE: {
        "T1034": {"deprecated": True},
        "T1028": {"revoked": True, "revoked_by": "T1021.006"},
    },
    CURRENT_RELEASE: {
        "T1034": {"deprecated": True},
        "T1028": {"revoked": True, "revoked_by": "T1021.006"},
        "T1064": {"deprecated": True},
        "T1086": {"revoked": True, "revoked_by": "T1059.001"},
        "T1038": {"revoked": True, "revoked_by": "T1574.001"},
        "T1175": {"revoked": True},
        "T1208": {"absent": True},
    },
}


class Clock:
    """The time of the story being written. Every row with a time gets it."""

    def __init__(self) -> None:
        self.now = datetime(2026, 1, 5, 9, 0, tzinfo=UTC)

    def at(self, month: int, day: int, hour: int = 9, minute: int = 0) -> datetime:
        self.now = datetime(2026, month, day, hour, minute, tzinfo=UTC)
        return self.now

    def tick(self, minutes: int = 1) -> datetime:
        self.now += timedelta(minutes=minutes)
        return self.now


def empty(engine: Engine, allowed: Callable[[str | None], bool] = database.is_e2e) -> None:
    """Remove every application row and restart the identities."""
    # Not the embedding models: a row there stands for a vector index, which
    # emptying the tables leaves in place.
    tables = ", ".join(
        f'"{table.name}"'
        for table in Base.metadata.sorted_tables
        if table.name != "embedding_model"
    )
    with engine.begin() as connection:
        database.require_allowed(engine.url, connection, allowed)
        connection.execute(text(f"TRUNCATE TABLE {tables} RESTART IDENTITY CASCADE"))


class Seeder:
    """Writes the rows. One instance, one run."""

    def __init__(self, session: Session) -> None:
        self.session = session
        self.clock = Clock()
        self.blobs = PostgresBlobStore(session)
        self.techniques: dict[tuple[str, str], Technique] = {}
        self.releases: dict[str, AttackVersion] = {}
        self.entities: dict[str, Entity] = {}
        self.reports: dict[str, Report] = {}
        self.updated: dict[int, datetime] = {}
        self.manifest: dict[str, Any] = {}
        event.listen(session, "before_flush", self._stamp)

    # -- helpers ---------------------------------------------------------

    def _stamp(self, session: Session, flush_context: Any, instances: Any) -> None:
        """Give every new row the story's time where the database would
        otherwise write the time of the run."""
        for row in session.new:
            mapper = sa_inspect(type(row))
            for column in mapper.columns:
                if isinstance(column.type, DateTime) and column.server_default is not None:
                    key = mapper.get_property_by_column(column).key
                    if getattr(row, key) is None:
                        setattr(row, key, self.clock.now)

    def add(self, *rows: Any) -> Any:
        self.session.add_all(rows)
        self.session.flush()
        return rows[0] if len(rows) == 1 else rows

    def job(
        self,
        kind: JobKind,
        state: JobState = JobState.SUCCEEDED,
        *,
        report: Report | None = None,
        payload: dict[str, Any] | None = None,
        error: str | None = None,
        metadata: dict[str, Any] | None = None,
        attempts: int | None = None,
        seconds: int = 20,
    ) -> Job:
        now = self.clock.now
        row = Job(
            kind=kind,
            state=state,
            report_id=report.id if report else None,
            payload=payload or {},
            error=error,
            run_metadata=metadata or {},
            created_by_key_prefix=SEED_ACTOR,
            created_at=now,
            run_after=now,
        )
        if attempts is None:
            attempts = 0 if state in (JobState.QUEUED, JobState.CANCELLED) else 1
        row.attempts = row.lease_token = attempts
        if attempts:
            row.started_at = now + timedelta(seconds=2)
        if state == JobState.RUNNING:
            row.claimed_by = "worker-7f3a:1"
            row.heartbeat_at = now + timedelta(seconds=17)
        elif state == JobState.QUEUED and attempts:
            # Waiting for its next attempt.
            row.run_after = now + timedelta(seconds=seconds + 60)
        elif state != JobState.QUEUED:
            row.finished_at = now + timedelta(seconds=2 + seconds)
        self.add(row)
        self.clock.tick()
        return row

    def report(self, key: str, **fields: Any) -> Report:
        row = Report(created_by_key_prefix=SEED_ACTOR, ingested_at=self.clock.now, **fields)
        self.add(row)
        self.reports[key] = row
        self.updated[row.id] = self.clock.now
        return row

    def touch(self, report: Report) -> None:
        """Record when the report last changed, for `updated_at`."""
        self.updated[report.id] = self.clock.now

    def confirm(self, report: Report, markdown: str, state: ReportState) -> None:
        """Freeze the text, and move the report to the state that follows."""
        text_rules.check(markdown)
        report.state = state
        report.confirmed_markdown = markdown
        report.line_count = len(text_rules.lines(markdown))
        report.confirmed_at = self.clock.now
        self.touch(report)
        self.session.flush()

    def figures(self, report: Report, markdown: str, specs: list[dict[str, Any]]) -> list[Figure]:
        """One figure for each image reference of the text, in order, as
        the capture job stores them: a real PNG of the given size."""
        references = figure_rules.discover(markdown)
        if len(references) != len(specs):
            raise ValueError(f"{len(references)} references but {len(specs)} figures")
        made = []
        for ordinal, (reference, spec) in enumerate(zip(references, specs, strict=True), start=1):
            width, height = spec["size"]
            stored = self.blobs.put(make_png(width, height, spec["palette"]), "image/png")
            made.append(
                Figure(
                    report_id=report.id,
                    ordinal=ordinal,
                    original_hash=stored,
                    image_hash=stored,
                    source_url=reference.target,
                    width=width,
                    height=height,
                    caption=reference.caption,
                    anchor_line=reference.line,
                    relevance=spec.get("relevance", "undecided"),
                    relevance_source=spec.get("source"),
                    description=spec.get("description"),
                    ocr_text=spec.get("ocr"),
                )
            )
        self.session.add_all(made)
        self.session.flush()
        return made

    def _source(self, markdown: str, figures: list[Figure], cite: Any) -> dict[str, Any]:
        """A citation as columns: a phrase is its line, a pair of phrases a
        range of lines, a number the figure with that ordinal."""
        if isinstance(cite, int):
            return {"figure_id": figures[cite - 1].id}
        first, last = cite if isinstance(cite, tuple) else (cite, cite)
        return {
            "start_line": texts.line_of(markdown, first),
            "end_line": texts.line_of(markdown, last),
        }

    @staticmethod
    def _as_document(source: dict[str, Any], figures: list[Figure]) -> dict[str, Any]:
        ordinal = next((f.ordinal for f in figures if f.id == source.get("figure_id")), None)
        return {
            "start_line": source.get("start_line"),
            "end_line": source.get("end_line"),
            "figure": ordinal,
        }

    def extract(
        self,
        report: Report,
        markdown: str,
        figures: list[Figure],
        job: Job,
        spec: dict[str, Any],
    ) -> tuple[Extraction, dict[str, Behavior], dict[str, EntityMention]]:
        """An extraction and the rows normalized from it, as the extraction
        and normalization jobs store them."""
        document: dict[str, Any] = {
            "behaviors": [],
            "technical_details": [],
            "entities": [],
            "limitations": spec.get("limitations", []),
        }

        def detail_columns(item: tuple) -> dict[str, Any]:
            kind, value, platform, cite = item[:4]
            return {
                "kind": kind,
                "value": value,
                "platform": platform,
                "privilege_required": item[4] if len(item) > 4 else None,
                **self._source(markdown, figures, cite),
            }

        def detail_document(columns: dict[str, Any]) -> dict[str, Any]:
            kept = ("kind", "value", "platform", "privilege_required")
            return {
                **{name: columns[name] for name in kept},
                "source": self._as_document(columns, figures),
            }

        prepared = []
        for item in spec["behaviors"]:
            sources = [self._source(markdown, figures, cite) for cite in item["cite"]]
            details = [detail_columns(detail) for detail in item.get("details", [])]
            prepared.append((item, sources, details))
            document["behaviors"].append(
                {
                    "statement": item["statement"],
                    "classification": item.get("classification", "report_supported"),
                    "confidence": item.get("confidence", "high"),
                    "uncertainties": item.get("uncertainties", []),
                    "sources": [self._as_document(source, figures) for source in sources],
                    "technical_details": [detail_document(detail) for detail in details],
                }
            )
        loose = [detail_columns(detail) for detail in spec.get("details", [])]
        document["technical_details"] = [detail_document(detail) for detail in loose]
        mentions = []
        for item in spec.get("mentions", []):
            source = self._source(markdown, figures, item["cite"])
            mentions.append((item, source))
            document["entities"].append(
                {
                    "name": item["text"],
                    "kind": item["kind"],
                    "source": self._as_document(source, figures),
                }
            )
        # The seed's document must be one the application would have stored.
        evidence.Document.model_validate(document)

        made = Extraction(
            report_id=report.id,
            job_id=job.id,
            document=document,
            prompt_version=extraction_job.PROMPT_VERSION,
            schema_version=evidence.SCHEMA_VERSION,
            model_alias=get_settings().model_extraction,
            model_id=EXTRACTION_MODEL,
            input_tokens=spec.get("tokens", (9000, 2500))[0],
            output_tokens=spec.get("tokens", (9000, 2500))[1],
        )
        self.add(made)
        behaviors: dict[str, Behavior] = {}
        for ordinal, (item, sources, details) in enumerate(prepared, start=1):
            verified = item.get("verified", False)
            row = Behavior(
                extraction_id=made.id,
                report_id=report.id,
                ordinal=ordinal,
                statement=item["statement"],
                classification=item.get("classification", "report_supported"),
                confidence=item.get("confidence", "high"),
                uncertainties=item.get("uncertainties", []),
                verified=verified,
                verified_at=self.clock.now + timedelta(days=1) if verified else None,
                verified_by_key_prefix=SEED_ACTOR if verified else None,
            )
            self.add(row)
            behaviors[item["key"]] = row
            self.session.add_all(
                BehaviorSource(behavior_id=row.id, report_id=report.id, **source)
                for source in sources
            )
            self.session.add_all(
                TechnicalDetail(
                    extraction_id=made.id, report_id=report.id, behavior_id=row.id, **detail
                )
                for detail in details
            )
            self.session.flush()
        self.session.add_all(
            TechnicalDetail(extraction_id=made.id, report_id=report.id, **detail)
            for detail in loose
        )
        found: dict[str, EntityMention] = {}
        for item, source in mentions:
            entity = self.entities[item["entity"]] if item.get("entity") else None
            status = item.get("status", "resolved" if entity else "unresolved")
            # A model's answer about the name, and whether it decided it.
            answer = item.get("suggestion")
            by_model = bool(item.get("by_model"))
            decided = entity is not None or by_model
            row = EntityMention(
                extraction_id=made.id,
                report_id=report.id,
                surface_text=item["text"],
                entity_kind=item["kind"],
                status=status,
                entity_id=entity.id if entity else None,
                resolved_kind=entity.kind if entity else None,
                resolved_at=self.clock.now + timedelta(minutes=5) if decided else None,
                resolved_by_key_prefix=(
                    audit.NAMES_ACTOR
                    if by_model
                    else SEED_ACTOR
                    if item.get("by_operator")
                    else None
                ),
                suggestion=(
                    None
                    if answer is None
                    else {
                        "decision": answer["decision"],
                        "entity_id": entity.id if answer["decision"] == "existing" else None,
                        "kind": answer.get("kind", item["kind"]),
                        "confidence": answer["confidence"],
                        "reason": answer["reason"],
                        "error": None,
                        "applied": by_model,
                        "policy_id": self.policy.id,
                        "prompt_version": names_prompt.PROMPT_VERSION,
                        "model_id": EXTRACTION_MODEL,
                        "job_id": None,
                    }
                ),
                reopened_at=self.clock.now + timedelta(minutes=9) if item.get("reopened") else None,
                candidates=[
                    {
                        "entity_id": self.entities[name].id,
                        "kind": self.entities[name].kind,
                        "name": self.entities[name].name,
                        "matched_alias": alias,
                        "reason": reason,
                    }
                    for name, alias, reason in item.get("candidates", [])
                ],
                **source,
            )
            self.add(row)
            found[item.get("key", item["text"])] = row
        self.session.flush()
        return made, behaviors, found

    def map(
        self,
        extraction: Extraction,
        release: str,
        job: Job,
        behaviors: dict[str, Behavior],
        mappings: list[tuple],
    ) -> dict[tuple[str, str], BehaviorTechnique]:
        """A model's mapping run: (behavior, ATT&CK ID, classification,
        confidence, rationale, and optionally whether it awaits review)."""
        version = self.releases[release]
        run = self.add(
            MappingRun(
                extraction_id=extraction.id,
                report_id=extraction.report_id,
                job_id=job.id,
                attack_version_id=version.id,
                kind="model",
                prompt_version=mapping_job.PROMPT_VERSION,
                model_alias=get_settings().model_mapping,
                model_id=EXTRACTION_MODEL,
                input_tokens=6200,
                output_tokens=900,
            )
        )
        made = {}
        for key, attack_id, classification, confidence, rationale, *flag in mappings:
            row = BehaviorTechnique(
                behavior_id=behaviors[key].id,
                extraction_id=extraction.id,
                mapping_run_id=run.id,
                attack_version_id=version.id,
                technique_id=self.techniques[release, attack_id].id,
                classification=classification,
                confidence=confidence,
                rationale=rationale,
                needs_review=bool(flag and flag[0]),
            )
            self.add(row)
            made[key, attack_id] = row
        return made

    def attribute(
        self,
        extraction: Extraction,
        job: Job,
        behaviors: dict[str, Behavior],
        mentions: dict[str, EntityMention],
        tools: dict[str, str],
    ) -> None:
        """What the attribution job leaves: a tool with the behavior done
        with it, and an actor or a malware family with every behavior, as
        in a report about one intrusion. Any other name is only named."""
        run = self.add(
            AttributionRun(
                extraction_id=extraction.id,
                report_id=extraction.report_id,
                job_id=job.id,
                prompt_version=attribution_job.PROMPT_VERSION,
                model_alias=attribution_job.model_alias(),
                model_id=EXTRACTION_MODEL,
                input_tokens=9400,
                output_tokens=300,
            )
        )
        for key, mention in mentions.items():
            if key in tools:
                linked = [behaviors[tools[key]]]
            elif mention.entity_kind != "tool" and mention.status != "rejected":
                linked = list(behaviors.values())
            else:
                linked = []
            self.session.add_all(
                BehaviorMention(
                    behavior_id=behavior.id,
                    mention_id=mention.id,
                    extraction_id=extraction.id,
                    attribution_run_id=run.id,
                )
                for behavior in linked
            )
        self.session.flush()

    def link_mentions(self, report: Report, mentions: dict[str, EntityMention]) -> None:
        """What entity resolution leaves for each resolved mention."""
        for mention in mentions.values():
            if mention.entity_id is None:
                continue
            self.session.add(
                ReportEntity(
                    report_id=report.id, entity_id=mention.entity_id, mention_id=mention.id
                )
            )
        self.session.flush()

    def index(self, report: Report, markdown: str, behaviors: dict[str, Behavior]) -> None:
        """Sections of the confirmed text, and a vector for each section and
        each behavior, as the indexing job stores them."""

        def embedding(of: str, **unit: int) -> Embedding:
            return Embedding(
                model_id=vectors.MODEL_ID,
                dimension=EMBEDDING_DIMENSION,
                embedding=vectors.vector(of),
                **unit,
            )

        for ordinal, section in enumerate(section_rules.split(markdown), start=1):
            row = self.add(
                ReportSection(
                    report_id=report.id,
                    ordinal=ordinal,
                    heading=section.heading,
                    start_line=section.start_line,
                    end_line=section.end_line,
                    text=section.text,
                )
            )
            self.add(embedding(index_job.section_text(section), report_section_id=row.id))
        for behavior in behaviors.values():
            self.add(embedding(behavior.statement, behavior_id=behavior.id))

    def publish(self, report: Report, extraction: Extraction) -> None:
        """What the quality scoring job does: the score, and the extraction
        becomes the one that is served."""
        self.session.flush()
        score, breakdown = quality_job.score(
            **quality_job._measure(self.session, report, extraction)
        )
        report.quality_score = score
        report.quality_breakdown = breakdown
        report.active_extraction_id = extraction.id
        report.state = ReportState.READY
        self.touch(report)
        self.session.flush()

    def analyse(
        self,
        report: Report,
        markdown: str,
        figures: list[Figure],
        spec: dict[str, Any],
        release: str,
        *,
        index: bool = True,
    ) -> dict[str, Any]:
        """The chain from extraction to publication, with its jobs."""
        extract = self.job(JobKind.EXTRACTION, report=report, seconds=95)
        extraction, behaviors, mentions = self.extract(report, markdown, figures, extract, spec)
        payload = {"extraction_id": extraction.id}
        self.job(JobKind.NORMALIZATION, report=report, payload=payload, seconds=2)
        mapping = self.job(JobKind.TECHNIQUE_MAPPING, report=report, payload=payload, seconds=40)
        mappings = self.map(extraction, release, mapping, behaviors, spec.get("mappings", []))
        # A report whose spec ties tools to behaviors was attributed. The
        # others are as reports published before that stage existed.
        if "tools" in spec:
            attribution = self.job(JobKind.ATTRIBUTION, report=report, payload=payload, seconds=30)
            self.attribute(extraction, attribution, behaviors, mentions, spec["tools"])
        self.job(JobKind.ENTITY_RESOLUTION, report=report, payload=payload, seconds=1)
        self.link_mentions(report, mentions)
        self.job(JobKind.INDEXING, report=report, payload=payload, seconds=6)
        if index:
            self.index(report, markdown, behaviors)
        self.job(JobKind.QUALITY_SCORING, report=report, payload=payload, seconds=1)
        self.publish(report, extraction)
        return {
            "extraction": extraction,
            "behaviors": behaviors,
            "mentions": mentions,
            "mappings": mappings,
        }

    def intake(
        self,
        report: Report,
        markdown: str,
        figure_specs: list[dict[str, Any]],
        *,
        enrich: bool = True,
        state: ReportState = ReportState.ENRICHING,
    ) -> list[Figure]:
        """From submission to the end of figure enrichment, with its jobs."""
        self.job(JobKind.INGEST, report=report, metadata={"converter": "trafilatura"}, seconds=4)
        self.clock.tick(30)
        self.confirm(report, markdown, state)
        self.job(JobKind.FIGURE_CAPTURE, report=report, seconds=9)
        made = self.figures(report, markdown, figure_specs)
        self.clock.tick(10)
        relevant = [figure for figure in made if figure.relevance == "relevant"]
        if enrich and relevant:
            job = self.job(
                JobKind.FIGURE_ENRICHMENT,
                report=report,
                payload={"figure_ids": [figure.id for figure in relevant]},
                seconds=30,
            )
            for figure in relevant:
                figure.enrichment_job_id = job.id
            self.session.flush()
        return made

    # -- the story -------------------------------------------------------

    def api_keys(self) -> dict[str, str]:
        made: dict[str, str] = {}
        listed = {}
        for role, name in KEY_NAMES.items():
            row, key = keys.create_key(
                self.session, name=name, role=role, expires_at=None, actor="e2e-seed"
            )
            made[role.value] = key
            listed[role.value] = {"id": row.id, "name": name, "prefix": row.prefix}
        self.session.flush()
        self.manifest["keys"] = listed
        return made

    def attack_release(
        self, version: str, released: date, summary: dict[str, Any], current: bool
    ) -> None:
        """An ATT&CK release as an import job leaves it."""
        job = self.job(
            JobKind.ATTACK_IMPORT,
            payload={"version": version, "make_current": current},
            metadata={"version": version, "is_current": current, **summary},
            seconds=48,
        )
        for release in self.releases.values():
            release.is_current = release.is_current and not current
        self.session.flush()
        release = self.add(
            AttackVersion(
                version=version, released_on=released, is_current=current, import_job_id=job.id
            )
        )
        self.releases[version] = release
        status = _STATUS[version]
        rows: dict[str, Technique] = {}
        # Techniques first, so that a sub-technique finds its parent.
        for attack_id, name, tactics in sorted(_TECHNIQUES, key=lambda item: "." in item[0]):
            flags = status.get(attack_id, {})
            if flags.get("absent"):
                continue
            parent = rows[attack_id.split(".")[0]] if "." in attack_id else None
            row = Technique(
                attack_version_id=release.id,
                attack_id=attack_id,
                stix_id=f"attack-pattern--{uuid.uuid5(uuid.NAMESPACE_URL, attack_id)}",
                name=name,
                description=f"{name}, as ATT&CK {version} describes it. Seeded sample text.",
                tactics=tactics,
                platforms=["Windows"] if attack_id != "T1486" else ["Windows", "Linux", "ESXi"],
                data_sources=[],
                url="https://attack.mitre.org/techniques/" + attack_id.replace(".", "/") + "/",
                parent_id=parent.id if parent else None,
                deprecated=flags.get("deprecated", False),
                revoked=flags.get("revoked", False),
            )
            rows[attack_id] = self.add(row)
            self.techniques[version, attack_id] = row
        for attack_id, flags in status.items():
            if flags.get("revoked_by"):
                rows[attack_id].revoked_by_id = rows[flags["revoked_by"]].id
        self.session.flush()

    def entity(self, key: str, kind: str, name: str, aliases: list[tuple[str, str]], **fields: Any):
        row = Entity(kind=kind, name=name, created_at=self.clock.now, **fields)
        for alias, source in [(name, fields.get("source", "operator")), *aliases]:
            row.aliases.append(EntityAlias(alias=alias, source=source, created_at=self.clock.now))
        self.entities[key] = self.add(row)

    def reference_entities(self) -> None:
        """Entities as the first import seeded them, and three an operator made."""
        attack = {"source": "attack"}
        self.entity(
            "apt29",
            "actor",
            "APT29",
            [("Cozy Bear", "attack"), ("Midnight Blizzard", "attack"), ("NOBELIUM", "attack")],
            attack_id="G0016",
            description="A threat group attributed to Russia's Foreign Intelligence Service.",
            **attack,
        )
        self.entity(
            "scattered_spider",
            "actor",
            "Scattered Spider",
            [("Octo Tempest", "attack"), ("UNC3944", "attack")],
            attack_id="G1015",
            description="A native English-speaking group known for help desk impersonation.",
            **attack,
        )
        self.entity(
            "mimikatz",
            "tool",
            "Mimikatz",
            [],
            attack_id="S0002",
            description="A credential dumper that reads logon material from memory.",
            tool_kind="open_source",
            reproducibility_notes="Public source. Use the build in the range's tools share.",
            **attack,
        )
        self.entity(
            "psexec",
            "tool",
            "PsExec",
            [],
            attack_id="S0029",
            description="A Sysinternals tool that runs a program on another host.",
            **attack,
        )
        self.entity(
            "rclone",
            "tool",
            "Rclone",
            [],
            attack_id="S1040",
            description="A command line program that syncs files with cloud storage.",
            tool_kind="open_source",
            **attack,
        )
        self.entity(
            "cobalt_strike",
            "malware",
            "Cobalt Strike",
            [],
            attack_id="S0154",
            description="A commercial adversary simulation framework, widely abused.",
            **attack,
        )
        self.entity(
            "akira",
            "malware",
            "Akira",
            [],
            attack_id="S1129",
            description="Ransomware written in C++, with builds for Windows and Linux.",
            **attack,
        )
        self.clock.at(1, 12, 14)
        self.entity(
            "storm_1567",
            "actor",
            "Storm-1567",
            [("GOLD SAHARA", "operator"), ("Punk Spider", "operator")],
            description="Operators of the Akira ransomware service. Not an ATT&CK group.",
            created_by_key_prefix=SEED_ACTOR,
        )
        self.entity(
            "markup_tool",
            "tool",
            f"Rclone fork {texts.HTML_MARKUP} {texts.MARKDOWN_MARKUP}",
            [],
            description="An operator's entry whose name holds markup, to be shown as text.",
            tool_kind="custom",
            reproducibility_notes="Not reproduced: the fork was never recovered.",
            created_by_key_prefix=SEED_ACTOR,
        )
        self.entity(
            "pipemagic",
            "malware",
            "PipeMagic",
            [("Pipe Magic", "operator")],
            description="A modular backdoor that talks over named pipes.",
            created_by_key_prefix=SEED_ACTOR,
        )
        # Aliases an operator added to ATT&CK's entities.
        for key, alias in (("apt29", "BlueBravo"), ("cobalt_strike", "CS Beacon")):
            self.entities[key].aliases.append(
                EntityAlias(alias=alias, source="operator", created_at=self.clock.now)
            )
        self.session.flush()

    def url_report(self, key: str, markdown: str, **fields: Any) -> Report:
        """A report submitted by its address, with the page as its original."""
        original = self.blobs.put(texts.as_html(markdown), "text/html")
        fields.setdefault("final_url", fields["source_url"])
        return self.report(key, content_hash=original, mime_type="text/html", **fields)

    def rich_report(self) -> None:
        """The report with everything: first as it was first extracted."""
        self.clock.at(3, 13, 8, 30)
        markdown = texts.RICH
        report = self.url_report(
            "rich",
            markdown,
            title="Midnight Blizzard returns: credential theft in government networks",
            publisher="Northwind Threat Labs",
            published_on=date(2026, 3, 12),
            source_url="https://northwind.example/reports/midnight-blizzard-2026",
            converted_markdown=markdown,
            draft_markdown=markdown,
            draft_revision=1,
        )
        figures = self.intake(
            report,
            markdown,
            [
                {
                    "size": (640, 360),
                    "palette": 0,
                    "relevance": "relevant",
                    "source": "model",
                    "description": (
                        "A process tree: services.exe starts cmd.exe, which starts "
                        "rundll32.exe with comsvcs.dll and the MiniDump export, writing "
                        "lsass.dmp under C:\\ProgramData."
                    ),
                    "ocr": (
                        "services.exe\n  cmd.exe /c\n    rundll32.exe C:\\Windows\\System32\\"
                        "comsvcs.dll, MiniDump 624 C:\\ProgramData\\lsass.dmp full\n"
                        "Mimikatz 2.2.0"
                    ),
                },
                {
                    "size": (800, 600),
                    "palette": 1,
                    "relevance": "relevant",
                    "source": "operator",
                    "description": (
                        "Task Scheduler showing the task WinSAT Update under "
                        "Microsoft\\Windows\\Maintenance, triggered at logon and run as SYSTEM."
                    ),
                    "ocr": "WinSAT Update\nAt log on of any user\nwscript.exe C:\\ProgramData\\update.vbs",
                },
                {
                    "size": (300, 900),
                    "palette": 2,
                    "relevance": "irrelevant",
                    "source": "heuristic",
                },
            ],
        )
        first = self.analyse(
            report,
            markdown,
            figures,
            {
                "tokens": (8800, 700),
                "limitations": ["The answer was cut short; only the first sections were read."],
                "behaviors": [
                    {
                        "key": "lsass",
                        "statement": "The operators dumped LSASS memory.",
                        "cite": [
                            ("Within the first hour the operators dumped", "through rundll32:")
                        ],
                    },
                    {
                        "key": "task",
                        "statement": "The operators created a scheduled task for persistence.",
                        "cite": ["The operators registered a scheduled task"],
                        "confidence": "medium",
                    },
                    {
                        "key": "psexec",
                        "statement": "The operators moved between hosts with PsExec.",
                        "cite": ["Movement between hosts used PsExec"],
                    },
                ],
                "details": [
                    ("lolbin", "rundll32.exe", "windows", "comsvcs.dll, MiniDump 624"),
                ],
                "mentions": [
                    {
                        "text": "Midnight Blizzard",
                        "kind": "actor",
                        "cite": "government agencies that we attribute to Midnight Blizzard",
                    }
                ],
                "mappings": [
                    ("lsass", "T1003.001", "supported", "high", "The report names LSASS memory."),
                    ("task", "T1053.005", "supported", "medium", "A task run at logon."),
                    ("psexec", "T1021.002", "supported", "high", "PsExec over admin shares."),
                ],
            },
            OLDER_RELEASE,
            index=False,
        )
        self.rich = {"markdown": markdown, "figures": figures, "first": first}

    def rich_again(self) -> None:
        """The same report extracted again: the evidence that is served."""
        self.clock.at(3, 20, 10)
        report, markdown, figures = (
            self.reports["rich"],
            self.rich["markdown"],
            self.rich["figures"],
        )
        cmd = "command_line"
        second = self.analyse(
            report,
            markdown,
            figures,
            {
                "tokens": (9100, 3400),
                "limitations": [
                    "The report withholds victim names and network addresses.",
                    "How the first account was taken over is not described.",
                ],
                "behaviors": [
                    {
                        "key": "lsass",
                        "statement": (
                            "The operators dumped the memory of the LSASS process with the "
                            "MiniDump export of comsvcs.dll, run through rundll32."
                        ),
                        "cite": [
                            ("Within the first hour the operators dumped", "through rundll32:"),
                            "comsvcs.dll, MiniDump 624",
                            1,
                        ],
                        "verified": True,
                        "details": [
                            (
                                cmd,
                                (
                                    "rundll32.exe C:\\Windows\\System32\\comsvcs.dll, MiniDump 624 "
                                    "C:\\ProgramData\\lsass.dmp full"
                                ),
                                "windows",
                                "comsvcs.dll, MiniDump 624",
                                "administrator",
                            ),
                            ("lolbin", "rundll32.exe", "windows", "through rundll32:"),
                        ],
                    },
                    {
                        "key": "mimikatz",
                        "statement": (
                            "On two hosts the operators ran Mimikatz from a renamed binary, "
                            "dbg.exe, to read logon passwords."
                        ),
                        "cite": [
                            "On two hosts the operators ran Mimikatz",
                            "sekurlsa::logonpasswords",
                        ],
                        "verified": True,
                        "details": [
                            (
                                cmd,
                                (
                                    'C:\\ProgramData\\dbg.exe "privilege::debug" '
                                    '"sekurlsa::logonpasswords" exit'
                                ),
                                "windows",
                                "sekurlsa::logonpasswords",
                                "administrator",
                            ),
                        ],
                    },
                    {
                        "key": "kerberoast",
                        "statement": (
                            "The operators requested service tickets for accounts with a "
                            "service principal name and cracked them offline."
                        ),
                        "cite": [
                            (
                                "The operators requested service tickets",
                                "logs; the cracking happened",
                            )
                        ],
                        "confidence": "medium",
                    },
                    {
                        "key": "ntds",
                        "statement": (
                            "On the domain controller the operators made an install-from-media "
                            "copy with ntdsutil and took ntds.dit and the SYSTEM hive."
                        ),
                        "cite": [
                            ("On the domain controller they created", "and took ntds.dit"),
                            'ntdsutil "ac i ntds"',
                        ],
                        "details": [
                            (
                                cmd,
                                'ntdsutil "ac i ntds" "ifm" "create full C:\\ProgramData\\ifm" q q',
                                "windows",
                                'ntdsutil "ac i ntds"',
                                "domain administrator",
                            ),
                            (
                                "file_path",
                                "C:\\ProgramData\\ifm",
                                "windows",
                                'ntdsutil "ac i ntds"',
                            ),
                        ],
                    },
                    {
                        "key": "powershell",
                        "statement": (
                            "Commands were run through PowerShell with an encoded command "
                            "line; the scripts were short loaders for the next stage."
                        ),
                        "cite": [
                            (
                                "Commands were run through PowerShell",
                                "themselves were short loaders",
                            ),
                            "powershell.exe -NoProfile",
                        ],
                        "details": [
                            (
                                cmd,
                                (
                                    "powershell.exe -NoProfile -WindowStyle Hidden "
                                    "-EncodedCommand <BASE64>"
                                ),
                                "windows",
                                "powershell.exe -NoProfile",
                            ),
                        ],
                    },
                    {
                        "key": "wsh",
                        "statement": (
                            "One loader was a Windows Script Host file, update.vbs, started "
                            "by wscript.exe."
                        ),
                        "cite": ["One loader was a Windows Script Host file"],
                        "details": [
                            ("script", "update.vbs", "windows", "One loader was a Windows Script"),
                        ],
                    },
                    {
                        "key": "dcom",
                        "statement": (
                            "The operators started a helper object through DCOM "
                            "(MMC20.Application) on a neighbouring host to get a shell."
                        ),
                        "cite": [("A helper object was registered", "(MMC20.Application)")],
                        "confidence": "medium",
                        "uncertainties": ["The report does not say which account was used."],
                    },
                    {
                        "key": "task",
                        "statement": (
                            "The operators registered a scheduled task, WinSAT Update, that "
                            "ran the loader at logon as SYSTEM."
                        ),
                        "cite": [
                            "The operators registered a scheduled task",
                            'schtasks /create /tn "Microsoft',
                            2,
                        ],
                        "verified": True,
                        "details": [
                            (
                                cmd,
                                (
                                    'schtasks /create /tn "Microsoft\\Windows\\Maintenance\\WinSAT '
                                    'Update" /tr "wscript.exe C:\\ProgramData\\update.vbs" '
                                    "/sc onlogon /ru SYSTEM"
                                ),
                                "windows",
                                'schtasks /create /tn "Microsoft',
                                "administrator",
                            ),
                            (
                                "scheduled_task",
                                "Microsoft\\Windows\\Maintenance\\WinSAT Update",
                                "windows",
                                'schtasks /create /tn "Microsoft',
                            ),
                            (
                                "file_path",
                                "C:\\ProgramData\\update.vbs",
                                "windows",
                                'schtasks /create /tn "Microsoft',
                            ),
                        ],
                    },
                    {
                        "key": "dll",
                        "statement": (
                            "The operators placed a copy of version.dll next to a signed "
                            "updater so that the updater loaded it at every start."
                        ),
                        "cite": [
                            (
                                "They also dropped a copy of version.dll",
                                "updater loaded it at every start.",
                            )
                        ],
                        "classification": "inferred",
                        "confidence": "medium",
                        "uncertainties": ["The report does not name the updater."],
                    },
                    {
                        "key": "psexec",
                        "statement": (
                            "The operators moved between hosts with PsExec and the dumped "
                            "administrator hashes, over SMB admin shares."
                        ),
                        "cite": [
                            ("Movement between hosts used PsExec", "SMB admin shares:"),
                            "psexec.exe \\\\FS01",
                        ],
                        "details": [
                            (
                                cmd,
                                (
                                    "psexec.exe \\\\FS01 -accepteula -s -d cmd.exe /c "
                                    "C:\\ProgramData\\run.bat"
                                ),
                                "windows",
                                "psexec.exe \\\\FS01",
                                "administrator",
                            ),
                            (
                                "service_name",
                                "PSEXESVC",
                                "windows",
                                "The service that PsExec creates",
                            ),
                        ],
                    },
                    {
                        "key": "authenticator",
                        "statement": (
                            "The operators enrolled an authenticator of their own for the "
                            "account they had signed in with."
                        ),
                        "cite": ["portal with that account and enrolled"],
                        "classification": "inferred",
                        "confidence": "low",
                        "uncertainties": ["Whether this was done on every network is not stated."],
                    },
                ],
                "details": [
                    (
                        "file_path",
                        "C:\\ProgramData\\lsass.dmp",
                        "windows",
                        "comsvcs.dll, MiniDump 624",
                    ),
                    ("lolbin", "makecab", "windows", "The dump was compressed with makecab"),
                    ("scheduled_task", "WinSAT Update, at log on of any user", "windows", 2),
                ],
                "mentions": [
                    {
                        "text": "Midnight Blizzard",
                        "kind": "actor",
                        "cite": "government agencies that we attribute to Midnight Blizzard",
                        "entity": "apt29",
                    },
                    {
                        "key": "mimikatz",
                        "text": "Mimikatz",
                        "kind": "tool",
                        "cite": "On two hosts the operators ran Mimikatz",
                        "entity": "mimikatz",
                    },
                    {
                        "key": "psexec",
                        "text": "PsExec",
                        "kind": "tool",
                        "cite": "Movement between hosts used PsExec",
                        "entity": "psexec",
                        "by_operator": True,
                    },
                    {
                        # Rejected by a model's answer, which is kept with it.
                        "text": "PSEXESVC",
                        "kind": "tool",
                        "cite": "The service that PsExec creates",
                        "status": "rejected",
                        "by_model": True,
                        "suggestion": {
                            "decision": "not_an_entity",
                            "confidence": "high",
                            "reason": "The name of a service that PsExec creates, not a tool.",
                        },
                    },
                    {
                        # Taken as malware while a tool has the name. The
                        # two kinds are one set of names, so the name
                        # would have gone to the tool; it waits because an
                        # operator put it back, and only an operator
                        # decides it now.
                        "key": "mimikatz_as_malware",
                        "text": "Mimikatz",
                        "kind": "malware",
                        "cite": 1,
                        "candidates": [("mimikatz", "Mimikatz", "other_kind")],
                        "reopened": True,
                    },
                    {
                        # Waits with a model's answer that was not sure.
                        "text": "comsvcs.dll",
                        "kind": "tool",
                        "cite": "They did not bring a tool for it.",
                        "suggestion": {
                            "decision": "not_an_entity",
                            "confidence": "low",
                            "reason": "A library that is part of Windows, which the policy leaves out.",
                        },
                    },
                ],
                "tools": {"mimikatz": "mimikatz", "psexec": "psexec"},
                "mappings": [
                    ("lsass", "T1003.001", "supported", "high", "The report names LSASS memory."),
                    ("mimikatz", "T1003.001", "supported", "high", "sekurlsa reads LSASS."),
                    (
                        "kerberoast",
                        "T1208",
                        "supported",
                        "medium",
                        "Service tickets cracked offline.",
                    ),
                    # Flagged by hand before reasons were recorded.
                    (
                        "ntds",
                        "T1003",
                        "supported",
                        "medium",
                        "A copy of the directory database.",
                        True,
                    ),
                    ("powershell", "T1086", "supported", "high", "PowerShell ran the commands."),
                    ("powershell", "T1059.001", "supported", "medium", "An encoded command line."),
                    ("wsh", "T1064", "supported", "medium", "A script started by wscript.exe."),
                    ("dcom", "T1175", "inferred", "medium", "MMC20.Application over DCOM."),
                    ("task", "T1053.005", "supported", "high", "A task run at logon as SYSTEM."),
                    ("dll", "T1038", "inferred", "medium", "A DLL placed beside a signed program."),
                    ("psexec", "T1021.002", "supported", "high", "PsExec over SMB admin shares."),
                ],
            },
            OLDER_RELEASE,
        )
        self.rich["second"] = second

    def ransomware_report(self) -> None:
        self.clock.at(3, 16, 11)
        markdown = texts.RANSOMWARE
        report = self.url_report(
            "ransomware",
            markdown,
            title="Akira ransomware: from VPN appliance to encrypted hypervisors in 40 hours",
            publisher="Contoso Incident Response",
            published_on=date(2026, 1, 20),
            source_url="https://contoso.example/ir/akira-40h",
            converted_markdown=markdown,
            draft_markdown=markdown,
            draft_revision=1,
        )
        figures = self.intake(
            report,
            markdown,
            [
                {
                    "size": (640, 360),
                    "palette": 3,
                    "relevance": "relevant",
                    "source": "model",
                    "description": (
                        "The remote desktop connection history of the jump server, listing "
                        "sign-ins from the VPN address pool on two nights."
                    ),
                    "ocr": "JUMP01  10.20.0.14  svc_backup  01:12\nJUMP01  10.20.0.14  svc_backup  23:48",
                }
            ],
        )
        cmd = "command_line"
        made = self.analyse(
            report,
            markdown,
            figures,
            {
                "tokens": (6100, 1900),
                "limitations": [
                    "The report covers one victim; the affiliate may work differently elsewhere."
                ],
                "behaviors": [
                    {
                        "key": "vpn",
                        "statement": (
                            "The affiliate signed in to the VPN appliance with a dormant "
                            "local account that had no multi-factor authentication."
                        ),
                        "cite": [
                            (
                                "The affiliate signed in to the VPN appliance",
                                "multi-factor authentication. The account",
                            )
                        ],
                    },
                    {
                        "key": "psexec",
                        "statement": (
                            "The affiliate reached a jump server over RDP and ran commands "
                            "on the file servers with PsExec over SMB."
                        ),
                        "cite": [
                            (
                                "From the VPN pool the affiliate reached",
                                "PsExec over SMB to run commands",
                            ),
                            "psexec.exe \\\\FILE02",
                            1,
                        ],
                        "verified": True,
                        "details": [
                            (
                                cmd,
                                "psexec.exe \\\\FILE02 -u CORP\\svc_backup -p <REDACTED> cmd.exe",
                                "windows",
                                "psexec.exe \\\\FILE02",
                            ),
                        ],
                    },
                    {
                        "key": "rclone",
                        "statement": (
                            "The affiliate copied 310 GB of project data to cloud storage "
                            "with Rclone, renamed to svchost.exe."
                        ),
                        "cite": [
                            (
                                "Before any encryption the affiliate copied",
                                "storage with Rclone, renamed",
                            ),
                            "svchost.exe copy",
                        ],
                        "details": [
                            (
                                cmd,
                                "svchost.exe copy \\\\FILE02\\projects remote:projects --transfers 16 --max-age 2y",
                                "windows",
                                "svchost.exe copy",
                            ),
                        ],
                    },
                    {
                        "key": "vssadmin",
                        "statement": "The affiliate removed the volume shadow copies on every Windows server.",
                        "cite": [
                            "Volume shadow copies were removed",
                            "vssadmin.exe delete shadows",
                        ],
                        "details": [
                            (
                                cmd,
                                "vssadmin.exe delete shadows /all /quiet",
                                "windows",
                                "vssadmin.exe delete shadows",
                                "administrator",
                            ),
                        ],
                    },
                    {
                        "key": "task",
                        "statement": (
                            "A scheduled task named Windows Update Check started the "
                            "encryptor on each Windows server at 02:00."
                        ),
                        "cite": [
                            ("A scheduled task named", "Windows server at 02:00:"),
                            "schtasks /create /s FILE02",
                        ],
                        "details": [
                            (
                                cmd,
                                'schtasks /create /s FILE02 /tn "Windows Update Check" /tr C:\\Windows\\Temp\\w.exe /sc once /st 02:00 /ru SYSTEM',
                                "windows",
                                "schtasks /create /s FILE02",
                            ),
                            (
                                "file_path",
                                "C:\\Windows\\Temp\\w.exe",
                                "windows",
                                "schtasks /create /s FILE02",
                            ),
                        ],
                    },
                    {
                        "key": "encrypt",
                        "statement": (
                            "On the ESXi hosts the affiliate stopped the virtual machines "
                            "and encrypted the VMDK files with the Linux encryptor."
                        ),
                        "cite": [
                            (
                                "On the ESXi hosts the affiliate stopped",
                                "VMDK files with the Linux build",
                            ),
                            "./akira -p /vmfs/volumes",
                        ],
                        "details": [
                            (
                                cmd,
                                "./akira -p /vmfs/volumes --encryption_percent 15 --fork",
                                "esxi",
                                "./akira -p /vmfs/volumes",
                                "root",
                            ),
                            (
                                "file_path",
                                "akira_readme.txt",
                                None,
                                "A ransom note, akira_readme.txt",
                            ),
                        ],
                    },
                ],
                "mentions": [
                    {
                        "text": "Akira",
                        "kind": "malware",
                        "cite": "This is the timeline of one Akira ransomware intrusion",
                        "entity": "akira",
                    },
                    {
                        "key": "rclone",
                        "text": "Rclone",
                        "kind": "tool",
                        "cite": "storage with Rclone, renamed",
                        "entity": "rclone",
                    },
                    {
                        "key": "psexec",
                        "text": "PsExec",
                        "kind": "tool",
                        "cite": "PsExec over SMB to run commands",
                        "entity": "psexec",
                    },
                ],
                "tools": {"rclone": "rclone", "psexec": "psexec"},
                "mappings": [
                    ("psexec", "T1021.002", "supported", "high", "PsExec over SMB."),
                    ("rclone", "T1567.002", "supported", "high", "Data copied to cloud storage."),
                    ("vssadmin", "T1490", "supported", "high", "Shadow copies deleted."),
                    ("task", "T1053.005", "supported", "high", "A task started the encryptor."),
                    ("encrypt", "T1486", "supported", "high", "VMDK files were encrypted."),
                ],
            },
            OLDER_RELEASE,
        )
        self.ransomware = made
        # An attribution the report does not make, added by an operator.
        self.clock.tick(60)
        self.add(
            ReportEntity(
                report_id=report.id,
                entity_id=self.entities["storm_1567"].id,
                confidence="medium",
                asserted_by_key_prefix=SEED_ACTOR,
            )
        )

    def withdrawn_report(self) -> None:
        """A report that is deleted later, after a brief was drafted from it."""
        self.clock.at(3, 17, 9)
        markdown = texts.WITHDRAWN
        report = self.url_report(
            "withdrawn",
            markdown,
            title="Notes on an intrusion at a logistics firm",
            publisher="Tailspin Security",
            published_on=date(2025, 12, 9),
            source_url="https://tailspin.example/notes/logistics-intrusion",
        )
        self.intake(report, markdown, [])
        self.withdrawn = self.analyse(
            report,
            markdown,
            [],
            {
                "behaviors": [
                    {
                        "key": "procdump",
                        "statement": (
                            "The intruder dumped LSASS memory with procdump and reused the "
                            "credentials on the backup server."
                        ),
                        "cite": [
                            ("The intruder dumped LSASS memory with procdump", "the backup server.")
                        ],
                    }
                ],
                "mappings": [
                    ("procdump", "T1003.001", "supported", "high", "LSASS memory was dumped."),
                ],
            },
            OLDER_RELEASE,
        )
        self.withdrawn_id = report.id
        self.withdrawn_title = report.title

    def campaigns(self) -> None:
        """Campaigns, their links as they were when the briefs were drafted,
        and the two briefs."""
        self.clock.at(3, 18, 9)
        rich, ransomware = self.reports["rich"], self.reports["ransomware"]
        withdrawn = self.reports["withdrawn"]
        spring = self.add(
            EmulationCampaign(
                name="Spring 2026 purple team: identity tier 0",
                period_start=date(2026, 4, 6),
                period_end=date(2026, 4, 24),
                objective=(
                    "Show whether the blue team sees credential dumping on tier-0 hosts "
                    "and the movement that follows it."
                ),
                status="active",
                created_by_key_prefix=SEED_ACTOR,
            )
        )
        empty_campaign = self.add(
            EmulationCampaign(
                name="Summer 2026 cloud identity exercise",
                period_start=date(2026, 7, 6),
                period_end=date(2026, 7, 17),
                status="planned",
                created_by_key_prefix=SEED_ACTOR,
            )
        )
        tabletop = self.add(
            EmulationCampaign(
                name="March 2026 ransomware tabletop",
                period_start=date(2026, 3, 23),
                period_end=date(2026, 3, 27),
                objective="Walk the recovery team through an Akira-style intrusion.",
                status="completed",
                created_by_key_prefix=SEED_ACTOR,
            )
        )
        self.campaign_rows = {"spring": spring, "empty": empty_campaign, "tabletop": tabletop}

        def link(campaign: EmulationCampaign, report: Report, *behaviors: Behavior) -> None:
            exists = self.session.get(CampaignReport, (campaign.id, report.id))
            if exists is None:
                self.add(
                    CampaignReport(
                        campaign_id=campaign.id,
                        report_id=report.id,
                        linked_by_key_prefix=SEED_ACTOR,
                    )
                )
            for behavior in behaviors:
                self.add(
                    CampaignBehavior(
                        campaign_id=campaign.id,
                        behavior_id=behavior.id,
                        report_id=report.id,
                        linked_by_key_prefix=SEED_ACTOR,
                    )
                )
            self.clock.tick(2)

        self.link = link
        old = self.rich["first"]["behaviors"]
        theirs = self.ransomware["behaviors"]
        gone = self.withdrawn["behaviors"]["procdump"]
        # Of the first extraction: the second did not exist yet.
        link(spring, rich, old["lsass"])
        link(spring, ransomware, theirs["psexec"], theirs["rclone"])
        link(spring, withdrawn, gone)
        link(tabletop, ransomware, theirs["vssadmin"], theirs["encrypt"])

        lsass_action = {"external_id": "MSV-A-1021", "name": "Dump LSASS with comsvcs.dll"}
        first_content = {
            "objective": "Dump credentials on a tier-0 host and see whether it is noticed.",
            "actors": ["APT29"],
            "tools": [],
            "steps": [
                {
                    "title": "Dump LSASS memory with built-in tooling",
                    "behavior_ids": [old["lsass"].id],
                    "procedure": (
                        "From an elevated prompt on the target, call the MiniDump export of "
                        "comsvcs.dll through rundll32 and write the dump to a staging folder."
                    ),
                    "actions": [lsass_action],
                }
            ],
            "platforms": ["Windows"],
            "uncertainties": ["The first extraction read only part of the report."],
            "not_reproduced": [],
        }
        self.clock.at(3, 18, 14)
        one = self.brief(spring, 1, first_content, {rich: [old["lsass"]]})
        self.clock.at(3, 19, 10)

        def quoted(behavior: Behavior, *parts: str) -> list[dict[str, Any]]:
            """A step's citations of a behavior: its first cited lines, and
            the named parts of it."""
            source = self.session.scalars(
                select(BehaviorSource)
                .where(
                    BehaviorSource.behavior_id == behavior.id,
                    BehaviorSource.start_line.is_not(None),
                )
                .order_by(BehaviorSource.id)
            ).first()
            places = [("lines", source.start_line, source.end_line)]
            places += [(part, None, None) for part in parts]
            return [
                {
                    "behavior_id": behavior.id,
                    "found_in": found_in,
                    "start_line": start,
                    "end_line": end,
                }
                for found_in, start, end in places
            ]

        # The other two behaviors of the first extraction were linked for
        # the second draft and unlinked again when the report was read anew.
        second_content = {
            "objective": (
                "Emulate the credential theft and movement of Midnight Blizzard on the "
                "identity tier, ending with staged data leaving for cloud storage, and "
                "record at which step the blue team responds."
            ),
            "actors": ["APT29", "Storm-1567"],
            "tools": ["PsExec", "Rclone"],
            "steps": [
                {
                    "title": "Dump LSASS memory with built-in tooling",
                    "behavior_ids": [old["lsass"].id, gone.id],
                    "procedure": (
                        "From an elevated prompt on the tier-0 host, call the MiniDump "
                        "export of comsvcs.dll through rundll32. Write the dump to "
                        "<STAGING_DIR> and compress it."
                    ),
                    "actions": [lsass_action],
                    "cites": quoted(old["lsass"]),
                    "unsourced": [],
                    "elsewhere": [],
                },
                {
                    "title": "Keep access with a task that runs at logon",
                    "behavior_ids": [old["task"].id],
                    "procedure": (
                        "Register a scheduled task under `Microsoft\\Windows\\Maintenance` "
                        "that starts a harmless script as SYSTEM at logon."
                    ),
                    "actions": [],
                    # The step quotes nothing, and its path is not the report's.
                    "cites": [],
                    "unsourced": ["Microsoft\\Windows\\Maintenance"],
                    "elsewhere": [],
                },
                {
                    "title": "Move to the file servers with PsExec",
                    "behavior_ids": [old["psexec"].id, theirs["psexec"].id],
                    "procedure": (
                        "With the administrator hash dumped through `comsvcs.dll`, run a "
                        "command on <FILE_SERVER> through PsExec over the admin share. "
                        "Leave PSEXESVC in place."
                    ),
                    "actions": [],
                    # Only the newer report's behavior is quoted.
                    "cites": quoted(theirs["psexec"], "detail"),
                    "unsourced": [],
                    # The first step's behavior holds it.
                    "elsewhere": [{"code": "comsvcs.dll", "behavior_ids": [old["lsass"].id]}],
                },
                {
                    "title": "Copy staged data to cloud storage",
                    "behavior_ids": [theirs["rclone"].id],
                    "procedure": (
                        "Copy the exercise data set from <FILE_SERVER> to <CLOUD_REMOTE> "
                        "with Rclone, renamed as in the report."
                    ),
                    "actions": [],
                    "cites": quoted(theirs["rclone"], "statement"),
                    "unsourced": [],
                    "elsewhere": [],
                },
            ],
            "platforms": ["Windows", "Active Directory"],
            "uncertainties": [
                "The reports do not say how the first account was taken over.",
                "Whether the task was created on every host or only on servers is not stated.",
            ],
            "not_reproduced": [
                {
                    "what": "Offline cracking of service tickets",
                    "why": "It happens on the operators' own hardware and leaves nothing to detect.",
                },
                {
                    "what": "Encryption of hypervisor volumes",
                    "why": "Destructive; outside the rules of engagement for this exercise.",
                },
            ],
        }
        two = self.brief(
            spring,
            2,
            second_content,
            {
                rich: [old["lsass"], old["task"], old["psexec"]],
                ransomware: [theirs["psexec"], theirs["rclone"]],
                withdrawn: [gone],
            },
        )
        self.brief_rows = {"first": one, "second": two}

    def brief(
        self,
        campaign: EmulationCampaign,
        version: int,
        content: dict[str, Any],
        sources: dict[Report, list[Behavior]],
    ) -> Brief:
        """A brief as the drafting job stores it."""
        brief_job.Content.model_validate(content)
        job = self.job(
            JobKind.BRIEF_DRAFT,
            payload={"campaign_id": campaign.id, "report_ids": sorted(r.id for r in sources)},
            metadata={"steps": len(content["steps"]), "version": version},
            seconds=70,
        )
        made = self.add(
            Brief(
                campaign_id=campaign.id,
                version=version,
                content=content,
                prompt_version=brief_job.PROMPT_VERSION,
                model_alias=get_settings().model_brief,
                model_id=EXTRACTION_MODEL,
                job_id=job.id,
                created_by_key_prefix=SEED_ACTOR,
            )
        )
        for report, behaviors in sorted(sources.items(), key=lambda item: item[0].id):
            source = self.add(
                BriefSource(
                    brief_id=made.id,
                    report_id=report.id,
                    report_id_snapshot=report.id,
                    report_title=report.title,
                )
            )
            for behavior in behaviors:
                self.add(
                    BriefBehavior(
                        brief_id=made.id,
                        behavior_id=behavior.id,
                        behavior_id_snapshot=behavior.id,
                        brief_source_id=source.id,
                    )
                )
        return made

    def remap_rich(self) -> None:
        """The upgrade remap of the rich report, done by the application's
        own code, so every reason is flagged as a real remap flags it."""
        report = self.reports["rich"]
        extraction = self.rich["second"]["extraction"]
        target = self.releases[CURRENT_RELEASE]
        job = self.job(
            JobKind.ATTACK_REMAP,
            report=report,
            payload={"extraction_id": extraction.id, "attack_version": target.version},
            seconds=1,
        )
        counts = remap.remap(
            self.session,
            extraction_id=extraction.id,
            report_id=report.id,
            target=target,
            job_id=job.id,
        )
        job.run_metadata = {"attack_version": target.version, **counts}
        self.session.flush()
        self.remap_job = job

    def later_reports(self) -> None:
        """Two reports mapped against the newer release from the start."""
        self.clock.at(3, 24, 9)
        markdown = texts.PHISHING
        phishing = self.url_report(
            "phishing",
            markdown,
            title=f"Spearphishing wave {texts.HTML_MARKUP} delivering macro loaders",
            publisher="Fabrikam CERT",
            published_on=date(2025, 11, 5),
            source_url="https://fabrikam.example/cert/2025-11/spearphishing-wave",
            converted_markdown=markdown,
            draft_markdown=markdown,
            draft_revision=1,
        )
        figures = self.intake(
            phishing,
            markdown,
            [
                {
                    "size": (1024, 512),
                    "palette": 4,
                    "relevance": "relevant",
                    "source": "model",
                    "description": (
                        "A Word document with a blurred invoice and a yellow bar asking "
                        "the reader to enable content."
                    ),
                    "ocr": "SECURITY WARNING  Macros have been disabled.  Enable Content",
                }
            ],
        )
        self.phishing = self.analyse(
            phishing,
            markdown,
            figures,
            {
                "tokens": (4300, 1500),
                "behaviors": [
                    {
                        "key": "email",
                        "statement": (
                            "Suppliers to the energy sector received spearphishing emails "
                            "from a compromised mailbox, with a Word attachment that "
                            "carried a macro."
                        ),
                        "cite": [
                            (
                                "In October 2025 at least fourteen suppliers",
                                "spearphishing emails that carried",
                            ),
                            "referred to an unpaid invoice",
                            1,
                        ],
                        "verified": True,
                        "details": [
                            (
                                "file_path",
                                "Invoice_Oct2025.docm",
                                "windows",
                                "referred to an unpaid invoice",
                            ),
                        ],
                    },
                    {
                        "key": "markup",
                        "statement": (
                            f"The decoy document shows {texts.HTML_MARKUP} in place of its "
                            f"header picture, and its button is written as {texts.MARKDOWN_MARKUP}."
                        ),
                        "cite": [("The decoy document shows", "failed to load, and its button")],
                        "confidence": "low",
                    },
                    {
                        "key": "macro",
                        "statement": (
                            "When content was enabled the macro wrote a script to the "
                            "temporary directory and started it with PowerShell."
                        ),
                        "cite": [
                            (
                                "When the reader enabled content",
                                "directory and started it with PowerShell:",
                            ),
                            "powershell.exe -ExecutionPolicy Bypass",
                        ],
                        "details": [
                            (
                                "command_line",
                                "powershell.exe -ExecutionPolicy Bypass -File %TEMP%\\inv.ps1",
                                "windows",
                                "powershell.exe -ExecutionPolicy Bypass",
                            ),
                            (
                                "script",
                                "%TEMP%\\inv.ps1",
                                "windows",
                                "powershell.exe -ExecutionPolicy Bypass",
                            ),
                        ],
                    },
                    {
                        "key": "beacon",
                        "statement": (
                            "The loader started a Cobalt Strike beacon, injected into "
                            "werfault.exe, that called back over HTTPS every 60 seconds."
                        ),
                        "cite": [
                            ("The loader started a Cobalt-Strike beacon", "werfault.exe process.")
                        ],
                        "details": [
                            (
                                "other",
                                "werfault.exe (injection target)",
                                "windows",
                                "werfault.exe process.",
                            ),
                            (
                                "other",
                                "HTTPS callback every 60 seconds, 20 percent jitter",
                                None,
                                "60 seconds, with a jitter of 20 percent",
                            ),
                        ],
                    },
                ],
                "mentions": [
                    {
                        "text": "Cobalt Strike",
                        "kind": "malware",
                        "cite": "started a loader that brought in a Cobalt Strike beacon",
                        "entity": "cobalt_strike",
                    },
                    {
                        "text": "Cobalt-Strike",
                        "kind": "malware",
                        "cite": "The loader started a Cobalt-Strike beacon",
                        "candidates": [("cobalt_strike", "Cobalt Strike", "similar_name")],
                    },
                    {
                        "text": "SilentMoon",
                        "kind": "actor",
                        "cite": "Another vendor tracks it as SilentMoon",
                    },
                ],
                "mappings": [
                    ("email", "T1566.001", "supported", "high", "An attachment sent by email."),
                    ("macro", "T1059.001", "supported", "high", "PowerShell started the script."),
                ],
            },
            CURRENT_RELEASE,
        )

        self.clock.at(3, 25, 9)
        markdown = texts.ADVISORY
        advisory = self.url_report(
            "advisory",
            markdown,
            title="Advisory roundup: activity attributed to APT29, winter 2025-2026",
            publisher="National CSIRT",
            published_on=date(2026, 2, 2),
            source_url="https://csirt.example/advisories/2026-004",
            converted_markdown=markdown,
            draft_markdown=markdown,
            draft_revision=1,
        )
        self.intake(advisory, markdown, [])
        self.advisory = self.analyse(
            advisory,
            markdown,
            [],
            {
                "tokens": (1200, 300),
                "limitations": ["The advisory gives no technical detail."],
                "behaviors": [
                    {
                        "key": "spray",
                        "statement": (
                            "The actor guessed passwords for accounts without multi-factor "
                            "authentication, a few attempts per account and day."
                        ),
                        "cite": [
                            ("The actor guessed passwords", "a few attempts per account and day")
                        ],
                        "confidence": "medium",
                    }
                ],
                "mentions": [
                    {
                        "text": "APT29",
                        "kind": "actor",
                        "cite": "The activity is attributed to APT29.",
                        "entity": "apt29",
                    },
                ],
            },
            CURRENT_RELEASE,
        )

    def curation(self) -> None:
        """What operators did afterwards: clusters, tags, procedures, an
        override, and the campaign's links to the newer evidence."""
        self.clock.at(3, 26, 10)
        reports = self.reports
        blizzard = self.add(
            Cluster(
                name="Midnight Blizzard, winter 2025-2026",
                notes=(
                    "Northwind and the national CSIRT describe the same wave. The CSIRT "
                    "dates the first sign-ins a month earlier than Northwind does."
                ),
                created_by_key_prefix=SEED_ACTOR,
            )
        )
        akira = self.add(
            Cluster(name="Akira affiliates, 2026", notes=None, created_by_key_prefix=SEED_ACTOR)
        )
        self.cluster_rows = {"blizzard": blizzard, "akira": akira}
        for key, cluster in (("rich", blizzard), ("advisory", blizzard), ("ransomware", akira)):
            reports[key].cluster_id = cluster.id
            self.touch(reports[key])
        reports["ransomware"].quality_override = 0.9
        self.session.flush()

        self.clock.tick(15)
        tags = {
            "reviewed": Tag(key="reviewed"),
            "government": Tag(key="sector", value="government"),
            "finance": Tag(key="sector", value="finance"),
            "priority": Tag(key="priority", value="high"),
            "exercise": Tag(key="exercise", value="spring-2026"),
            "unused": Tag(key="todo"),
        }
        self.add(*tags.values())
        self.tag_rows = tags
        for report, names in (
            ("rich", ("reviewed", "government")),
            ("ransomware", ("finance", "priority")),
            ("phishing", ("reviewed",)),
            ("advisory", ("government",)),
        ):
            for name in names:
                self.add(
                    ReportTag(
                        report_id=reports[report].id,
                        tag_id=tags[name].id,
                        applied_by_key_prefix=SEED_ACTOR,
                    )
                )
        self.add(
            BriefTag(
                brief_id=self.brief_rows["second"].id,
                tag_id=tags["exercise"].id,
                applied_by_key_prefix=SEED_ACTOR,
            )
        )

        self.clock.tick(15)
        procedures = {
            "lsass": Procedure(
                technique_attack_id="T1003.001",
                name="Dump LSASS with the MiniDump export of comsvcs.dll",
                description="rundll32 calls comsvcs.dll, MiniDump with the process ID of LSASS.",
                platform="windows",
                created_by_key_prefix=SEED_ACTOR,
            ),
            "task": Procedure(
                technique_attack_id="T1053.005",
                name="Logon task created with schtasks",
                description="schtasks /create with /sc onlogon and /ru SYSTEM.",
                platform="windows",
                created_by_key_prefix=SEED_ACTOR,
            ),
            "shadows": Procedure(
                technique_attack_id="T1490",
                name="Delete shadow copies with vssadmin",
                description=None,
                platform="windows",
                created_by_key_prefix=SEED_ACTOR,
            ),
        }
        self.add(*procedures.values())
        self.procedure_rows = procedures
        action = self.add(
            Action(
                external_id="MSV-A-1021",
                name="Dump LSASS with comsvcs.dll",
                description="Runs the MiniDump export against LSASS and removes the dump.",
            )
        )
        self.add(
            ProcedureAction(
                procedure_id=procedures["lsass"].id,
                action_id=action.id,
                asserted_by_key_prefix=SEED_ACTOR,
            )
        )
        current = self.rich["second"]["behaviors"]
        self.add(
            BehaviorProcedure(
                behavior_id=current["lsass"].id,
                procedure_id=procedures["lsass"].id,
                asserted_by_key_prefix=SEED_ACTOR,
            )
        )

        # The campaign follows the report's newer evidence. The link to the
        # first reading of the LSASS dump was left, and is now superseded.
        self.clock.tick(15)
        self.link(
            self.campaign_rows["spring"],
            reports["rich"],
            current["lsass"],
            current["task"],
            current["psexec"],
        )

    def delete_withdrawn(self) -> None:
        """Delete the withdrawn report as the API does. The brief keeps its
        references, with the live links gone."""
        self.clock.at(3, 27, 16)
        review.delete(self.session, self.withdrawn_id, actor=SEED_ACTOR)
        self.session.flush()
        del self.reports["withdrawn"]
        del self.updated[self.withdrawn_id]

    def reports_in_progress(self) -> None:
        """A report in each state short of `ready`, each with the job that
        its state is waiting on or that put it there."""
        self.clock.at(4, 6, 10)
        ingesting = self.report(
            "ingesting",
            source_url="https://wingtip.example/blog/edr-killer-drivers",
            title="EDR killers built on vulnerable drivers",
            publisher="Wingtip Research",
        )
        self.queued_ingest = self.job(JobKind.INGEST, JobState.QUEUED, report=ingesting)

        self.clock.at(4, 6, 11)
        pdf = self.blobs.put(texts.as_pdf("Kerberos relay in hybrid tenants"), "application/pdf")
        awaiting_review = self.report(
            "review",
            filename="proseware-kerberos-relay.pdf",
            mime_type="application/pdf",
            title="Kerberos relay in hybrid tenants",
            publisher="Proseware Threat Research",
            published_on=date(2026, 3, 30),
            content_hash=pdf,
            state=ReportState.AWAITING_REVIEW,
            converted_markdown=texts.REVIEW_CONVERTED,
            draft_markdown=texts.REVIEW_DRAFT,
            # The conversion stored revision 0; an operator has saved twice.
            draft_revision=2,
        )
        self.job(JobKind.INGEST, report=awaiting_review, metadata={"converter": "reportpdf"})
        self.touch(awaiting_review)

        self.clock.at(4, 7, 9)
        markdown = texts.CAPTURING
        capturing = self.url_report(
            "capturing",
            markdown,
            title="Help desk impersonation leading to identity provider takeover",
            publisher="Woodgrove Intelligence",
            published_on=date(2026, 4, 3),
            source_url="https://woodgrove.example/intel/2026-04/help-desk",
            converted_markdown=markdown,
            draft_markdown=markdown,
            draft_revision=1,
        )
        self.job(JobKind.INGEST, report=capturing)
        self.clock.tick(20)
        self.confirm(capturing, markdown, ReportState.CAPTURING_FIGURES)
        self.running_job = self.job(JobKind.FIGURE_CAPTURE, JobState.RUNNING, report=capturing)

        self.clock.at(4, 7, 13)
        markdown = texts.SELECTION
        selection = self.url_report(
            "selection",
            markdown,
            title="Loader campaign abusing signed remote management installers",
            publisher="Litware Research",
            published_on=date(2026, 3, 28),
            source_url="https://litware.example/research/rmm-loader",
            converted_markdown=markdown,
            draft_markdown=markdown,
            draft_revision=1,
        )
        self.selection_figures = self.intake(
            selection,
            markdown,
            [
                {"size": (800, 600), "palette": 5},
                {"size": (640, 360), "palette": 4},
                {"size": (300, 900), "palette": 1},
                # Too small to be evidence: the capture job set it aside.
                {
                    "size": (120, 120),
                    "palette": 2,
                    "relevance": "irrelevant",
                    "source": "heuristic",
                },
            ],
            enrich=False,
            state=ReportState.AWAITING_FIGURE_SELECTION,
        )

        self.clock.at(4, 8, 9)
        markdown = texts.ENRICHING
        enriching = self.url_report(
            "enriching",
            markdown,
            title="Web shell on an unpatched file transfer appliance",
            publisher="Adatum Labs",
            published_on=date(2026, 4, 6),
            source_url="https://adatum.example/labs/mft-shell",
            converted_markdown=markdown,
            draft_markdown=markdown,
            draft_revision=1,
        )
        self.intake(
            enriching,
            markdown,
            [
                {
                    "size": (800, 600),
                    "palette": 3,
                    "relevance": "relevant",
                    "source": "operator",
                    "description": "Lines of an access log with POST requests to shell.jsp.",
                    "ocr": 'POST /upload/shell.jsp HTTP/1.1" 200 412',
                }
            ],
        )
        # The model asked for a pause; the job waits for its second attempt.
        self.waiting_job = self.job(
            JobKind.EXTRACTION,
            JobState.QUEUED,
            report=enriching,
            error=error_text(FailureCode.RATE_LIMITED),
            attempts=1,
        )

        self.clock.at(4, 8, 11)
        failed = self.report(
            "failed",
            source_url="https://treyresearch.example/reports/2026/supply-chain.pdf",
            title="Supply chain compromise of a build server",
            publisher="Trey Research",
            state=ReportState.FAILED,
        )
        self.failed_ingest = self.job(
            JobKind.INGEST,
            JobState.FAILED,
            report=failed,
            error=error_text(FailureCode.FETCH_STATUS),
        )
        self.touch(failed)

        # The page of the rich report again, from a mirror: the same bytes.
        self.clock.at(4, 8, 14)
        duplicate = self.report(
            "duplicate",
            source_url="https://mirror.example/northwind/midnight-blizzard-2026",
            final_url="https://mirror.example/northwind/midnight-blizzard-2026",
            mime_type="text/html",
            content_hash=self.reports["rich"].content_hash,
            title="Midnight Blizzard returns (mirror)",
            state=ReportState.AWAITING_REVIEW,
            converted_markdown=texts.RICH,
            draft_markdown=texts.RICH,
        )
        self.job(JobKind.INGEST, report=duplicate, metadata={"converter": "trafilatura"})
        self.touch(duplicate)

    def other_jobs(self) -> None:
        """Jobs of the remaining kinds and states."""
        self.clock.at(4, 9, 9)
        self.failed_import = self.job(
            JobKind.ATTACK_IMPORT,
            JobState.FAILED,
            payload={"version": "99.0", "make_current": False},
            error=error_text(FailureCode.ATTACK_RELEASE_NOT_FOUND),
        )
        # An error is one of the fixed texts in the application. This one is
        # not: it holds markup, which a page must show as text.
        self.markup_job = self.job(
            JobKind.EMBEDDING_BACKFILL,
            JobState.FAILED,
            error=f"network: A network request failed. {texts.HTML_MARKUP} {texts.MARKDOWN_MARKUP}",
            attempts=3,
        )
        spring, tabletop = self.campaign_rows["spring"], self.campaign_rows["tabletop"]
        self.failed_draft = self.job(
            JobKind.BRIEF_DRAFT,
            JobState.FAILED,
            payload={
                "campaign_id": spring.id,
                "report_ids": [self.reports["rich"].id, self.reports["ransomware"].id],
            },
            error=error_text(FailureCode.BRIEF_INDICATOR),
            metadata={"indicators": {"domain": 2, "ip": 1}},
            attempts=3,
        )
        self.refused_draft = self.job(
            JobKind.BRIEF_DRAFT,
            JobState.FAILED,
            payload={"campaign_id": tabletop.id, "report_ids": [self.reports["ransomware"].id]},
            error=error_text(FailureCode.MODEL_REFUSED),
        )
        # A new mapping of the phishing report, cancelled before it ran.
        self.cancelled_job = self.job(
            JobKind.TECHNIQUE_MAPPING,
            JobState.CANCELLED,
            report=self.reports["phishing"],
            payload={
                "extraction_id": self.phishing["extraction"].id,
                "attack_version": CURRENT_RELEASE,
            },
        )
        # A new extraction of the advisory that the model declined. The
        # report stays ready, and the job can be retried.
        self.failed_rerun = self.job(
            JobKind.EXTRACTION,
            JobState.FAILED,
            report=self.reports["advisory"],
            error=error_text(FailureCode.MODEL_REFUSED),
        )

    def feeds(self) -> None:
        """Feeds, and what they showed (design 6.12): a feed that reads
        well with an article of every state, an aggregator whose reads
        fail, a disabled feed and one never read.

        What a feed brought in is counted by the calendar, over the weeks
        up to now, so a feed's reads and its items are dated from the
        Monday of the week the seed runs in and not from the story, whose
        rows would all lie before the weeks counted. Two runs in one week
        leave the same rows. No job is written for them: a triage job in
        the list of jobs would move what the Jobs page's tests read.
        """
        self.clock.at(4, 9, 10)
        week = feed_stats.monday(datetime.now(UTC))

        def found(weeks_ago: int, day: int = 0, hour: int = 9) -> datetime:
            return week - timedelta(weeks=weeks_ago) + timedelta(days=day, hours=hour)

        # This week's are found in its first minutes: never ahead of the clock.
        early = week + timedelta(minutes=5)
        scope = self.add(
            TriageScope(
                text="Reports of adversary behavior on endpoints.",
                sha256="5" * 64,
                created_by=SEED_ACTOR,
            )
        )
        vendor = Feed(
            name="Northwind threat research",
            url="https://northwind.example/research/feed.xml?subscriber=seed-token",
            kind=FeedKind.PRIMARY,
            auto_confirm=True,
            poll_minutes=60,
            backfill_limit=5,
            notes="The vendor's own research: campaign write-ups with endpoint detail.",
            last_polled_at=early,
            last_success_at=early,
            next_poll_at=early + timedelta(minutes=60),
        )
        wire = Feed(
            name=f"Security wire {texts.HTML_MARKUP}",
            url="https://wire.example/all.rss",
            kind=FeedKind.AGGREGATOR,
            poll_minutes=30,
            last_polled_at=early,
            last_success_at=found(1, 4),
            next_poll_at=early + timedelta(minutes=30),
            last_error=error_text(FailureCode.FEED_INVALID),
            consecutive_failures=2,
        )
        advisories = Feed(
            name="Proseware advisories",
            url="https://proseware.example/advisories/atom.xml",
            kind=FeedKind.PRIMARY,
            enabled=False,
            poll_minutes=120,
            backfill_limit=0,
            last_polled_at=found(10, 1),
            last_success_at=found(10, 1),
            next_poll_at=found(10, 1, 11),
        )
        unread = Feed(
            name="Wingtip research blog",
            url="https://wingtip.example/blog/feed",
            kind=FeedKind.PRIMARY,
            auto_confirm=True,
        )
        self.add(vendor, wire, advisories, unread)
        self.feed_rows = {
            "vendor": vendor,
            "wire": wire,
            "advisories": advisories,
            "unread": unread,
        }

        def verdict(scope_: str, confidence: str, kind: str, summary: str, reason: str) -> dict:
            return {
                "scope": scope_,
                "confidence": confidence,
                "article_kind": kind,
                "reasons": [reason],
                "summary": summary,
                "behaviors": [],
                "names": [],
            }

        in_scope = verdict(
            "in_scope",
            "high",
            "primary_research",
            "First-hand analysis of an intrusion, with the commands run on the hosts.",
            "Describes what the actor did on the endpoint step by step.",
        )
        borderline = verdict(
            "in_scope",
            "medium",
            "incident_report",
            "An incident in which a relay attack is used against a hybrid tenant.",
            "Attacker behavior is described, with little that happens on an endpoint.",
        )
        marketing = verdict(
            "out_of_scope",
            "high",
            "marketing",
            "A product announcement.",
            "No attacker behavior is described.",
        )

        self.feed_items: dict[str, FeedItem] = {}

        def item(key: str, feed: Feed, at: datetime, title: str, **fields: Any) -> None:
            link = f"https://{feed.url.split('/')[2]}/posts/{key}"
            judged = fields.get("verdict") is not None
            row = FeedItem(
                feed_id=feed.id,
                guid=key,
                link=link,
                normalized_url=link,
                title=title,
                published_at=at - timedelta(hours=2),
                discovered_at=at,
                **(
                    {
                        "scope_id": scope.id,
                        "scope_sha256": scope.sha256,
                        "prompt_version": "triage-1",
                        "model_alias": "triage",
                        "model_id": "seed-triage-model",
                        "input_tokens": 16_400,
                        "output_tokens": 620,
                        "triaged_at": at + timedelta(minutes=3),
                    }
                    if judged
                    else {}
                ),
                **fields,
            )
            self.add(row)
            self.feed_items[key] = row

        reports = self.reports
        # The advisory was confirmed with no human step.
        reports["advisory"].review_mode = ReviewMode.AUTOMATIC
        item("waiting", vendor, early, "Remote management tools installed after a pretext call")
        item(
            "automatic",
            vendor,
            early,
            "Credential theft through a help-desk reset",
            state=FeedItemState.INGESTED,
            decision=FeedDecision.AUTO,
            verdict=in_scope,
            report_id=reports["advisory"].id,
        )
        item(
            "rejected",
            vendor,
            found(1, 2),
            "Quarterly product update",
            state=FeedItemState.OUT_OF_SCOPE,
            decision=FeedDecision.REJECT,
            verdict=marketing,
        )
        item(
            "failed",
            vendor,
            found(1, 3),
            "Loader abuses a signed driver",
            state=FeedItemState.FAILED,
            error=error_text(FailureCode.NETWORK),
        )
        item(
            "review",
            vendor,
            found(2, 1),
            "Kerberos relay in hybrid tenants",
            state=FeedItemState.INGESTED,
            decision=FeedDecision.REVIEW,
            verdict=borderline,
            report_id=reports["review"].id,
        )
        item(
            "duplicate",
            vendor,
            found(2, 4),
            "Midnight Blizzard returns",
            state=FeedItemState.DUPLICATE,
            report_id=reports["rich"].id,
        )
        item(
            "by_operator",
            vendor,
            found(5, 2),
            "Ransomware affiliate playbook",
            state=FeedItemState.INGESTED,
            decision=FeedDecision.OPERATOR,
            verdict=marketing,
            report_id=reports["ransomware"].id,
        )
        item("skipped", vendor, found(5, 2, 10), "An older entry", state=FeedItemState.SKIPPED)
        # Found before the thirteen weeks that are counted.
        item(
            "old",
            vendor,
            found(14, 1),
            "A webinar of last quarter",
            state=FeedItemState.OUT_OF_SCOPE,
            decision=FeedDecision.REJECT,
            verdict=marketing,
        )
        item(
            "markup",
            wire,
            found(1, 1),
            f"News of the week {texts.HTML_MARKUP} {texts.MARKDOWN_MARKUP}",
            state=FeedItemState.OUT_OF_SCOPE,
            decision=FeedDecision.REJECT,
            verdict=marketing,
        )
        item(
            "wire_failed",
            wire,
            found(3, 2),
            "A summary of others' research",
            state=FeedItemState.FAILED,
            error=error_text(FailureCode.CONVERSION_EMPTY),
        )
        item(
            "advisory_old",
            advisories,
            found(10, 1),
            "Advisory on a library update",
            state=FeedItemState.OUT_OF_SCOPE,
            decision=FeedDecision.REJECT,
            verdict=marketing,
        )

    def finish(self) -> None:
        """Set `updated_at`, which the database otherwise sets to the time
        of the run on every change."""
        self.session.flush()
        for report_id, at in self.updated.items():
            self.session.execute(
                text("UPDATE report SET updated_at = :at WHERE id = :id"),
                {"at": at, "id": report_id},
            )

    def run(self) -> dict[str, str]:
        session = self.session
        made_keys = self.api_keys()
        session.commit()

        self.clock.at(1, 5, 9, 10)
        self.attack_release(
            OLDER_RELEASE,
            date(2025, 11, 12),
            {
                "techniques": len(_TECHNIQUES),
                "entities_created": 7,
                "entities_updated": 0,
                "aliases_added": 12,
                "aliases_removed": 0,
                "warnings": [
                    "skipped G0099 (Example Group): the name is an alias of APT29",
                    "skipped S0999 (Example Tool): already stored as a malware",
                ],
            },
            current=True,
        )
        self.reference_entities()
        # What an entity is for this library: the answers of a model about
        # a name, seeded below, were made against it.
        self.policy = names_policy.set_policy(session, NAMES_POLICY, actor=SEED_ACTOR)
        session.commit()

        self.rich_report()
        self.ransomware_report()
        self.withdrawn_report()
        session.commit()

        self.campaigns()
        session.commit()

        self.rich_again()
        session.commit()

        self.clock.at(3, 23, 9)
        self.attack_release(
            CURRENT_RELEASE,
            date(2026, 3, 17),
            {
                "techniques": len(_TECHNIQUES) - 1,
                "entities_created": 0,
                "entities_updated": 2,
                "aliases_added": 1,
                "aliases_removed": 1,
                "warnings": [
                    "skipped G1099 (GOLD SAHARA): the name is an alias of Storm-1567",
                    "alias 'Dark Halo' removed from APT29: it is now the name of G1098",
                    (
                        f"skipped S1998 (Rclone fork {texts.HTML_MARKUP}): "
                        "the name belongs to another tool"
                    ),
                ],
            },
            current=True,
        )
        self.clock.tick(30)
        self.remap_rich()
        session.commit()

        self.later_reports()
        self.curation()
        self.delete_withdrawn()
        session.commit()

        self.reports_in_progress()
        self.other_jobs()
        self.feeds()
        self.finish()
        session.commit()
        return made_keys

    # -- what was written ---------------------------------------------------

    def describe(self, database_name: str) -> dict[str, Any]:
        """The manifest: IDs, names and the notable facts, and no key."""
        session = self.session
        reports = self.reports
        second = self.rich["second"]
        extraction = second["extraction"]

        def report_out(report: Report) -> dict[str, Any]:
            latest = session.scalar(
                select(Job).where(Job.report_id == report.id).order_by(Job.id.desc()).limit(1)
            )
            return {
                "id": report.id,
                "title": report.title,
                "state": report.state,
                "latest_job": {"id": latest.id, "kind": latest.kind, "state": latest.state},
            }

        flagged = session.execute(
            select(BehaviorTechnique, Technique.attack_id)
            .join(Technique, Technique.id == BehaviorTechnique.technique_id)
            .where(BehaviorTechnique.extraction_id == extraction.id, BehaviorTechnique.is_active)
            .order_by(BehaviorTechnique.id)
        ).all()
        by_reason: dict[str, Any] = {}
        clean_remap = None
        for mapping, attack_id in flagged:
            entry = {
                "id": mapping.id,
                "attack_id": attack_id,
                "behavior_id": mapping.behavior_id,
                "remapped_from_id": mapping.remapped_from_id,
            }
            if mapping.needs_review:
                by_reason[mapping.review_reason or "none"] = entry
            elif mapping.remapped_from_id is not None and clean_remap is None:
                clean_remap = entry
        missing = {reason.value for reason in ReviewReason} | {"none"}
        if missing - set(by_reason) or clean_remap is None:
            raise RuntimeError("the remap did not flag a mapping for every reason")

        def mention_out(mention: EntityMention) -> dict[str, Any]:
            return {
                "id": mention.id,
                "text": mention.surface_text,
                "kind": mention.entity_kind,
                "status": mention.status,
                "report_id": mention.report_id,
            }

        mentions = [
            *second["mentions"].values(),
            *self.ransomware["mentions"].values(),
            *self.phishing["mentions"].values(),
            *self.advisory["mentions"].values(),
        ]
        jobs = session.execute(select(Job.state, Job.kind, Job.id).order_by(Job.id)).all()
        by_state: dict[str, list[int]] = {}
        for state, _, job_id in jobs:
            by_state.setdefault(state, []).append(job_id)
        spring = self.campaign_rows["spring"]
        old_lsass = self.rich["first"]["behaviors"]["lsass"]
        return {
            "database": database_name,
            "seed_actor": SEED_ACTOR,
            "keys": self.manifest["keys"],
            "embedding": {"model_id": vectors.MODEL_ID, "dimension": EMBEDDING_DIMENSION},
            "attack": {
                "current": CURRENT_RELEASE,
                "older": OLDER_RELEASE,
                "versions": {
                    version: {
                        "id": release.id,
                        "import_job_id": release.import_job_id,
                        "techniques": sum(1 for key in self.techniques if key[0] == version),
                    }
                    for version, release in self.releases.items()
                },
                "deprecated": {OLDER_RELEASE: ["T1034"], CURRENT_RELEASE: ["T1034", "T1064"]},
                "revoked": {
                    OLDER_RELEASE: {"T1028": "T1021.006"},
                    CURRENT_RELEASE: {
                        "T1028": "T1021.006",
                        "T1038": "T1574.001",
                        "T1086": "T1059.001",
                        "T1175": None,
                    },
                },
                "only_in_older": ["T1208"],
                "technique_with_subtechniques": "T1003",
            },
            "reports": {
                **{key: report_out(report) for key, report in reports.items()},
                "deleted": {"id": self.withdrawn_id, "title": self.withdrawn_title},
            },
            "report_notes": {
                "rich": {
                    "line_count": reports["rich"].line_count,
                    "publisher": reports["rich"].publisher,
                    "quality_score": reports["rich"].quality_score,
                    "cluster_id": reports["rich"].cluster_id,
                    "duplicate_of": reports["duplicate"].id,
                    "figures": [
                        {
                            "ordinal": figure.ordinal,
                            "id": figure.id,
                            "width": figure.width,
                            "height": figure.height,
                            "relevance": figure.relevance,
                            "anchor_line": figure.anchor_line,
                        }
                        for figure in self.rich["figures"]
                    ],
                    "tags": ["reviewed", "sector:government"],
                    "actors": ["APT29"],
                },
                "ransomware": {
                    "quality_override": reports["ransomware"].quality_override,
                    "quality_score": reports["ransomware"].quality_score,
                    "mappings_all_on": OLDER_RELEASE,
                    "remap_eligible": True,
                    "actor_linked_by_operator": "Storm-1567",
                },
                "phishing": {"title_has_markup": True, "mappings_all_on": CURRENT_RELEASE},
                "advisory": {
                    "quality_score": reports["advisory"].quality_score,
                    "below_default_search_quality": True,
                },
                "review": {
                    "draft_revision": reports["review"].draft_revision,
                    "draft_differs_from_converted": True,
                },
                "duplicate": {"same_content_hash_as": reports["rich"].id, "draft_revision": 0},
                "selection": {
                    "figures": [
                        {
                            "ordinal": figure.ordinal,
                            "id": figure.id,
                            "width": figure.width,
                            "height": figure.height,
                            "relevance": figure.relevance,
                        }
                        for figure in self.selection_figures
                    ]
                },
            },
            "extractions": {
                "rich_older": self.rich["first"]["extraction"].id,
                "rich_active": extraction.id,
                "ransomware": self.ransomware["extraction"].id,
                "phishing": self.phishing["extraction"].id,
                "advisory": self.advisory["extraction"].id,
            },
            "behaviors": {
                "rich": {key: row.id for key, row in second["behaviors"].items()},
                "rich_older": {key: row.id for key, row in self.rich["first"]["behaviors"].items()},
                "ransomware": {key: row.id for key, row in self.ransomware["behaviors"].items()},
                "phishing": {key: row.id for key, row in self.phishing["behaviors"].items()},
                "advisory": {key: row.id for key, row in self.advisory["behaviors"].items()},
                "verified": sorted(
                    row.id
                    for made in (second, self.ransomware, self.phishing)
                    for row in made["behaviors"].values()
                    if row.verified
                ),
                "with_figure_citation": second["behaviors"]["lsass"].id,
                "with_procedure": second["behaviors"]["lsass"].id,
                "without_mapping": second["behaviors"]["authenticator"].id,
                "statement_has_markup": self.phishing["behaviors"]["markup"].id,
                "deleted": self.withdrawn["behaviors"]["procdump"].id,
            },
            "mappings": {
                "report_id": reports["rich"].id,
                "remap_job_id": self.remap_job.id,
                "remap_counts": self.remap_job.run_metadata,
                "flagged": by_reason,
                "remapped_clean": clean_remap,
            },
            "entities": {
                key: {"id": row.id, "kind": row.kind, "name": row.name, "source": row.source}
                for key, row in self.entities.items()
            },
            "entity_notes": {
                "name_has_markup": self.entities["markup_tool"].id,
                "operator_alias": {"entity_id": self.entities["apt29"].id, "alias": "BlueBravo"},
                "attack_alias": {
                    "entity_id": self.entities["apt29"].id,
                    "alias": "Midnight Blizzard",
                },
            },
            "mentions": {
                "resolved_by_alias": mention_out(second["mentions"]["Midnight Blizzard"]),
                "resolved_by_operator": mention_out(second["mentions"]["psexec"]),
                "rejected": mention_out(second["mentions"]["PSEXESVC"]),
                "unresolved": [
                    mention_out(mention) for mention in mentions if mention.status == "unresolved"
                ],
                "unresolved_with_candidates": [
                    mention.id
                    for mention in mentions
                    if mention.status == "unresolved" and mention.candidates
                ],
            },
            "clusters": {
                key: {
                    "id": row.id,
                    "name": row.name,
                    "members": sorted(
                        report.id for report in reports.values() if report.cluster_id == row.id
                    ),
                }
                for key, row in self.cluster_rows.items()
            },
            "tags": {
                key: {"id": row.id, "key": row.key, "value": row.value}
                for key, row in self.tag_rows.items()
            },
            "procedures": {
                key: {"id": row.id, "name": row.name, "technique": row.technique_attack_id}
                for key, row in self.procedure_rows.items()
            },
            "campaigns": {
                "spring": {
                    "id": spring.id,
                    "name": spring.name,
                    "status": spring.status,
                    "reports": [reports["rich"].id, reports["ransomware"].id],
                    "superseded_behavior_id": old_lsass.id,
                    "latest_draft_job": {
                        "id": self.failed_draft.id,
                        "state": "failed",
                        "code": FailureCode.BRIEF_INDICATOR.value,
                    },
                    "briefs": [self.brief_rows["first"].id, self.brief_rows["second"].id],
                },
                "empty": {
                    "id": self.campaign_rows["empty"].id,
                    "name": self.campaign_rows["empty"].name,
                    "status": "planned",
                },
                "tabletop": {
                    "id": self.campaign_rows["tabletop"].id,
                    "name": self.campaign_rows["tabletop"].name,
                    "status": "completed",
                    "reports": [reports["ransomware"].id],
                    "latest_draft_job": {
                        "id": self.refused_draft.id,
                        "state": "failed",
                        "code": FailureCode.MODEL_REFUSED.value,
                    },
                },
            },
            "briefs": {
                "first": {"id": self.brief_rows["first"].id, "version": 1},
                "latest": {
                    "id": self.brief_rows["second"].id,
                    "version": 2,
                    "tag": "exercise:spring-2026",
                    "superseded_behavior_ids": sorted(
                        row.id for row in self.rich["first"]["behaviors"].values()
                    ),
                    "deleted_behavior_id": self.withdrawn["behaviors"]["procdump"].id,
                    "deleted_report_id": self.withdrawn_id,
                },
            },
            "feeds": {
                key: {
                    "id": feed.id,
                    "name": feed.name,
                    "kind": feed.kind,
                    "enabled": feed.enabled,
                    "host": feed.url.split("/")[2],
                    "items": sum(1 for row in self.feed_items.values() if row.feed_id == feed.id),
                }
                for key, feed in self.feed_rows.items()
            },
            "feed_items": {
                key: {
                    "id": row.id,
                    "feed_id": row.feed_id,
                    "title": row.title,
                    "state": row.state,
                    "decision": row.decision,
                    "discovered_at": row.discovered_at.isoformat(),
                    "report_id": row.report_id,
                }
                for key, row in self.feed_items.items()
            },
            "jobs": {
                "total": len(jobs),
                "by_state": {state: len(ids) for state, ids in sorted(by_state.items())},
                "kinds": sorted({kind for _, kind, _ in jobs}),
                "queued_cancellable": self.queued_ingest.id,
                "queued_waiting_for_retry": self.waiting_job.id,
                "running": self.running_job.id,
                "failed_retryable": self.failed_ingest.id,
                "failed_import": self.failed_import.id,
                "failed_rerun_of_ready_report": self.failed_rerun.id,
                "cancelled": self.cancelled_job.id,
                "error_has_markup": self.markup_job.id,
                "import_with_warnings": self.releases[CURRENT_RELEASE].import_job_id,
                "remap": self.remap_job.id,
            },
            "search": {
                "model_id": vectors.MODEL_ID,
                "default_min_quality": get_settings().search_min_quality,
                "queries": {
                    key: {"report_id": reports[key].id, **query}
                    for key, query in SEARCH_QUERIES.items()
                },
            },
            "markup": {
                "html": texts.HTML_MARKUP,
                "markdown": texts.MARKDOWN_MARKUP,
                "report_title": reports["phishing"].id,
                "entity_name": self.entities["markup_tool"].id,
                "behavior_statement": self.phishing["behaviors"]["markup"].id,
                "job_error": self.markup_job.id,
            },
        }


def _write(path: Path, content: dict[str, Any], mode: int) -> None:
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, mode)
    with os.fdopen(descriptor, "w", encoding="utf-8") as file:
        # A file left by an earlier run keeps its mode otherwise.
        os.fchmod(file.fileno(), mode)
        json.dump(content, file, indent=2)
        file.write("\n")


def seed(
    url: str | URL,
    out: Path,
    *,
    allowed: Callable[[str | None], bool] = database.is_e2e,
) -> dict[str, Any]:
    """Empty the database at `url` and write the seed. Returns the manifest.

    `allowed` says which database names may be written to. The command line
    never passes it, so it always requires a name ending in `_e2e`; the
    seed's own tests pass one that admits their scratch database.
    """
    engine = create_engine(url)
    try:
        with engine.connect() as connection:
            name = database.require_allowed(engine.url, connection, allowed)
        empty(engine, allowed)
        with Session(engine, expire_on_commit=False) as session:
            seeder = Seeder(session)
            made_keys = seeder.run()
            manifest = seeder.describe(name)
    finally:
        engine.dispose()
    out.mkdir(mode=0o700, parents=True, exist_ok=True)
    # The directory holds keys: git leaves it alone wherever it is.
    (out / ".gitignore").write_text("*\n")
    _write(out / "keys.json", made_keys, 0o600)
    _write(out / "manifest.json", manifest, 0o644)
    return manifest


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Seed the frontend's test database.")
    parser.add_argument(
        "--out", type=Path, required=True, help="where keys.json and manifest.json go"
    )
    arguments = parser.parse_args(argv)
    try:
        manifest = seed(get_settings().database_url, arguments.out)
    except database.WrongDatabase as refusal:
        print(refusal, flush=True)
        return 2
    jobs = manifest["jobs"]
    print(
        f"seeded {manifest['database']}: {len(manifest['reports']) - 1} reports, "
        f"{jobs['total']} jobs, {len(manifest['entities'])} entities; "
        f"keys.json and manifest.json are in {arguments.out}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
