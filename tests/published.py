"""A published report with every kind of evidence, for the API tests."""

from datetime import UTC, date, datetime
from types import SimpleNamespace

import pytest
from conftest import bearer
from helpers import make_entity, make_technique, make_version
from sqlalchemy import text
from sqlalchemy.orm import Session, sessionmaker

from llm_tradecraft_db.db.enums import ApiKeyRole
from llm_tradecraft_db.db.models import (
    Behavior,
    BehaviorProcedure,
    BehaviorSource,
    BehaviorTechnique,
    CampaignBehavior,
    CampaignReport,
    Cluster,
    EmulationCampaign,
    EntityMention,
    Extraction,
    Figure,
    Job,
    MappingRun,
    Procedure,
    Report,
    ReportEntity,
    TechnicalDetail,
)
from llm_tradecraft_db.storage.blobs import PostgresBlobStore

MARKDOWN = """# Evasive Panda

The actor ran schtasks to stay.
![Process tree](https://vendor.example/tree.png)
MgBot was loaded.
Last line."""


@pytest.fixture
def keys(make_key) -> dict[str, dict[str, str]]:
    return {role.value: bearer(make_key(role)[1]) for role in ApiKeyRole}


def extraction(report: Report, **document: object) -> Extraction:
    made = Extraction(
        document=document,
        prompt_version="p1",
        schema_version="s1",
        model_alias="extraction",
        model_id="provider/model",
    )
    report.extractions.append(made)
    return made


def behavior(of: Extraction, ordinal: int, statement: str) -> Behavior:
    made = Behavior(
        ordinal=ordinal, statement=statement, classification="report_supported", confidence="high"
    )
    of.behaviors.append(made)
    return made


@pytest.fixture
def published(committed: sessionmaker[Session]):
    """A published report with every kind of evidence, an older and a newer
    extraction, a duplicate, a cluster, and a campaign."""
    with committed() as session:
        blobs = PostgresBlobStore(session)
        original = blobs.put(b"the original bytes", "application/pdf")
        picture = blobs.put(b"png", "image/png")
        cluster = Cluster(name="Panda activity")
        session.add(cluster)
        session.flush()
        report = Report(
            title="Evasive Panda 100% uncovered",
            publisher="Vendor",
            published_on=date(2025, 3, 1),
            filename="panda.pdf",
            state="ready",
            content_hash=original,
            confirmed_markdown=MARKDOWN,
            line_count=6,
            confirmed_at=datetime.now(UTC),
            quality_score=0.6,
            quality_breakdown={"version": "quality-1"},
            cluster_id=cluster.id,
        )
        report.figures.append(
            Figure(
                ordinal=1,
                original_hash=picture,
                image_hash=picture,
                anchor_line=4,
                caption="Process tree",
                description="A process tree under cmd.exe.",
                ocr_text="cmd.exe /c schtasks",
                relevance="relevant",
                relevance_source="operator",
            )
        )
        report.figures.append(
            Figure(
                ordinal=2,
                original_hash=picture,
                anchor_line=5,
                relevance="irrelevant",
                relevance_source="operator",
            )
        )
        twin = Report(
            title="Same bytes", filename="b.pdf", state="awaiting_review", content_hash=original
        )
        other = Report(
            title="Another report",
            filename="c.pdf",
            state="enriching",
            confirmed_markdown="One line.",
            line_count=1,
            confirmed_at=datetime.now(UTC),
        )
        session.add_all([report, twin, other])
        old = extraction(report)
        abandoned = extraction(report)
        active = extraction(report, limitations=["The appendix was an image."])
        foreign = extraction(other)
        session.flush()
        old_behavior = behavior(old, 1, "An older reading.")
        first = behavior(active, 1, "The actor created a scheduled task.")
        second = behavior(active, 2, "The actor loaded MgBot.")
        session.flush()
        figure = report.figures[0]
        first.sources.append(BehaviorSource(report_id=report.id, start_line=3, end_line=3))
        first.sources.append(BehaviorSource(report_id=report.id, figure_id=figure.id))
        second.sources.append(BehaviorSource(report_id=report.id, start_line=5, end_line=5))

        earlier, current = make_version(session, "16.1"), make_version(session, "17.0")
        current.is_current = True
        was = make_technique(session, earlier, "T1053")
        now = make_technique(session, current, "T1053")
        runs = [
            MappingRun(
                extraction_id=active.id,
                report_id=report.id,
                attack_version_id=release.id,
                kind=kind,
                prompt_version="m1",
                model_alias="mapping",
                model_id="provider/model",
            )
            for release, kind in ((earlier, "model"), (current, "upgrade_remap"))
        ]
        session.add_all(runs)
        session.flush()
        replaced = BehaviorTechnique(
            behavior_id=first.id,
            extraction_id=active.id,
            mapping_run_id=runs[0].id,
            attack_version_id=earlier.id,
            technique_id=was.id,
            classification="supported",
            confidence="high",
            rationale="It names the tool.",
            is_active=False,
        )
        session.add(replaced)
        session.flush()
        mapping = BehaviorTechnique(
            behavior_id=first.id,
            extraction_id=active.id,
            mapping_run_id=runs[1].id,
            attack_version_id=current.id,
            technique_id=now.id,
            classification="supported",
            confidence="high",
            rationale="It names the tool.",
            needs_review=True,
            review_reason="deprecated",
            remapped_from_id=replaced.id,
        )
        procedure = Procedure(technique_attack_id="T1053", name="schtasks at logon")
        session.add_all([mapping, procedure])
        session.flush()
        session.add(
            BehaviorProcedure(
                behavior_id=first.id, procedure_id=procedure.id, asserted_by_key_prefix="test"
            )
        )
        active.technical_details.append(
            TechnicalDetail(
                behavior_id=first.id,
                kind="command_line",
                value="schtasks /create /tn Updater",
                platform="windows",
                start_line=3,
                end_line=3,
            )
        )
        panda = make_entity(session, "actor", "Evasive Panda")
        named = EntityMention(
            surface_text="Evasive Panda",
            entity_kind="actor",
            status="resolved",
            entity_id=panda.id,
            resolved_kind="actor",
            resolved_at=datetime.now(UTC),
            start_line=1,
            end_line=1,
        )
        unnamed = EntityMention(surface_text="MgBot", entity_kind="malware", figure_id=figure.id)
        active.mentions += [named, unnamed]
        # A name of an extraction that was replaced awaits nobody.
        old.mentions.append(
            EntityMention(surface_text="Gone", entity_kind="tool", start_line=1, end_line=1)
        )
        session.flush()
        session.add(ReportEntity(report_id=report.id, entity_id=panda.id, mention_id=named.id))

        campaign = EmulationCampaign(
            name="Spring exercise", period_start=date(2026, 3, 1), period_end=date(2026, 3, 31)
        )
        session.add(campaign)
        session.flush()
        session.add(
            CampaignReport(
                campaign_id=campaign.id, report_id=report.id, linked_by_key_prefix="test"
            )
        )
        session.flush()
        for linked in (first, old_behavior):
            session.add(
                CampaignBehavior(
                    campaign_id=campaign.id,
                    behavior_id=linked.id,
                    report_id=report.id,
                    linked_by_key_prefix="test",
                )
            )
        # What publishing leaves behind: the scoring job that succeeded.
        session.add(
            Job(
                kind="quality_scoring",
                state="succeeded",
                report_id=report.id,
                payload={"extraction_id": old.id},
            )
        )
        session.add(
            Job(
                kind="quality_scoring",
                state="failed",
                report_id=report.id,
                payload={"extraction_id": abandoned.id},
                error="x: y",
            )
        )
        session.flush()
        done = Job(kind="quality_scoring", state="succeeded", report_id=report.id)
        session.add(done)
        report.active_extraction_id = active.id
        session.flush()
        # Being built: nothing of it is served yet.
        newer = extraction(report)
        session.commit()
        ids = SimpleNamespace(
            report=report.id,
            twin=twin.id,
            other=other.id,
            old=old.id,
            abandoned=abandoned.id,
            active=active.id,
            newer=newer.id,
            foreign=foreign.id,
            first=first.id,
            second=second.id,
            figure=figure.id,
            mapping=mapping.id,
            run=runs[1].id,
            procedure=procedure.id,
            panda=panda.id,
            cluster=cluster.id,
            campaign=campaign.id,
            job=done.id,
            named=named.id,
            unnamed=unnamed.id,
            old_behavior=old_behavior.id,
            replaced=replaced.id,
        )
    yield ids
    with committed() as session:
        session.execute(text("DELETE FROM report"))
        for table in (
            "brief",
            "emulation_campaign",
            "job",
            "action",
            "procedure",
            "entity",
            "attack_version",
            "cluster",
            "tag",
        ):
            session.execute(text(f"DELETE FROM {table}"))
        session.commit()
