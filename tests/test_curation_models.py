from datetime import date

from helpers import (
    check_deferred_constraints,
    count,
    make_behavior,
    make_extraction,
    make_report,
    make_technique,
    make_version,
    rejected,
)
from sqlalchemy import delete, insert, select
from sqlalchemy.orm import Session

from llm_tradecraft_db.db.enums import Confidence, JobKind, MappingClassification, MappingRunKind
from llm_tradecraft_db.db.models import (
    AttackVersion,
    Behavior,
    BehaviorTag,
    BehaviorTechnique,
    Brief,
    BriefBehavior,
    BriefSource,
    BriefTag,
    CampaignBehavior,
    CampaignReport,
    Cluster,
    EmulationCampaign,
    FigureTag,
    Job,
    MappingRun,
    Report,
    ReportTag,
    Tag,
)


def make_campaign(session: Session, name: str = "2026-03") -> EmulationCampaign:
    campaign = EmulationCampaign(
        name=name, period_start=date(2026, 3, 1), period_end=date(2026, 3, 31)
    )
    session.add(campaign)
    session.flush()
    return campaign


def make_brief(
    session: Session, campaign: EmulationCampaign, version: int = 1, job_id: int | None = None
) -> Brief:
    brief = Brief(
        campaign_id=campaign.id,
        version=version,
        content={"objective": "Emulate persistence"},
        prompt_version="b1",
        model_alias="brief",
        model_id="provider.model-v1",
        created_by_key_prefix="op_1",
        job_id=job_id,
    )
    session.add(brief)
    session.flush()
    return brief


def make_tag(session: Session, key: str, value: str | None = None) -> Tag:
    tag = Tag(key=key, value=value)
    session.add(tag)
    session.flush()
    return tag


def test_report_leaves_its_cluster_when_the_cluster_is_deleted(session: Session) -> None:
    cluster = Cluster(name="SolarWinds compromise", notes="Vendors disagree on initial access.")
    session.add(cluster)
    session.flush()
    report = make_report(session)
    report.cluster_id = cluster.id
    session.flush()

    with rejected(session, "uq_cluster_name"):
        session.add(Cluster(name="solarwinds compromise"))

    session.execute(delete(Cluster).where(Cluster.id == cluster.id))
    session.refresh(report)
    assert report.cluster_id is None


def test_tag_is_unique_by_key_and_value(session: Session) -> None:
    make_tag(session, "sector", "finance")
    make_tag(session, "sector", "energy")
    make_tag(session, "reviewed")

    with rejected(session, "uq_tag_key_value"):
        make_tag(session, "sector", "finance")
    # A tag without a value is unique too.
    with rejected(session, "uq_tag_key_value"):
        make_tag(session, "reviewed")


def test_tag_format_is_enforced(session: Session) -> None:
    for bad in ("Sector", "sector name", "", "-sector"):
        with rejected(session, "ck_tag_key_format"):
            make_tag(session, bad, "finance")
    with rejected(session, "ck_tag_value_not_empty"):
        make_tag(session, "sector", "")
    with rejected(session, "ck_tag_no_campaign_namespace"):
        make_tag(session, "campaign", "2026-03")


def test_tags_apply_to_reports_behaviors_figures_and_briefs(session: Session) -> None:
    report = make_report(session)
    behavior = make_behavior(session, make_extraction(session, report))
    brief = make_brief(session, make_campaign(session))
    tag = make_tag(session, "priority", "high")
    session.add_all(
        [
            ReportTag(report_id=report.id, tag_id=tag.id, applied_by_key_prefix="op_1"),
            BehaviorTag(behavior_id=behavior.id, tag_id=tag.id),
            FigureTag(figure_id=report.figures[0].id, tag_id=tag.id),
            BriefTag(brief_id=brief.id, tag_id=tag.id),
        ]
    )
    session.flush()

    with rejected(session, "pk_report_tag"):
        session.add(ReportTag(report_id=report.id, tag_id=tag.id))

    # Deleting the report removes its tag links; the tag and the brief's link stay.
    session.delete(report)
    check_deferred_constraints(session)
    assert (count(session, ReportTag), count(session, BehaviorTag), count(session, FigureTag)) == (
        0,
        0,
        0,
    )
    assert (count(session, Tag), count(session, BriefTag)) == (1, 1)

    session.execute(delete(Tag).where(Tag.id == tag.id))
    assert count(session, BriefTag) == 0


def test_campaign_constraints(session: Session) -> None:
    campaign = make_campaign(session)
    session.refresh(campaign)
    assert campaign.status == "planned"

    with rejected(session, "uq_emulation_campaign_name"):
        make_campaign(session, "2026-03")
    with rejected(session, "ck_emulation_campaign_status"):
        campaign.status = "paused"
    with rejected(session, "ck_emulation_campaign_period_ordered"):
        campaign.period_end = date(2026, 2, 1)


def test_campaign_behavior_needs_its_report_linked(session: Session) -> None:
    campaign = make_campaign(session)
    report = make_report(session)
    other = make_report(session, "b.pdf")
    behavior = make_behavior(session, make_extraction(session, report))

    def link(report_id: int) -> CampaignBehavior:
        return CampaignBehavior(
            campaign_id=campaign.id,
            behavior_id=behavior.id,
            report_id=report_id,
            linked_by_key_prefix="op_1",
        )

    with rejected(session, "fk_campaign_behavior_campaign_report"):
        session.add(link(report.id))

    session.add_all(
        [
            CampaignReport(
                campaign_id=campaign.id, report_id=report.id, linked_by_key_prefix="op_1"
            ),
            CampaignReport(
                campaign_id=campaign.id, report_id=other.id, linked_by_key_prefix="op_1"
            ),
        ]
    )
    session.flush()
    # The behavior must belong to the report named on the link.
    with rejected(session, "fk_campaign_behavior_behavior"):
        session.add(link(other.id))

    session.add(link(report.id))
    session.flush()
    with rejected(session, "pk_campaign_behavior"):
        session.add(link(report.id))

    # Unlinking the report unlinks its behaviors.
    session.execute(delete(CampaignReport).where(CampaignReport.report_id == report.id))
    assert count(session, CampaignBehavior) == 0


def test_campaign_link_survives_re_extraction_and_shows_as_superseded(session: Session) -> None:
    campaign = make_campaign(session)
    report = make_report(session)
    first = make_extraction(session, report)
    behavior = make_behavior(session, first)
    report.active_extraction_id = first.id
    session.add(
        CampaignReport(campaign_id=campaign.id, report_id=report.id, linked_by_key_prefix="op_1")
    )
    session.flush()
    session.add(
        CampaignBehavior(
            campaign_id=campaign.id,
            behavior_id=behavior.id,
            report_id=report.id,
            linked_by_key_prefix="op_1",
        )
    )
    session.flush()

    superseded = (
        select(Behavior.extraction_id != Report.active_extraction_id)
        .select_from(CampaignBehavior)
        .join(Behavior, Behavior.id == CampaignBehavior.behavior_id)
        .join(Report, Report.id == CampaignBehavior.report_id)
    )
    assert session.scalar(superseded) is False

    report.active_extraction_id = make_extraction(session, report).id
    session.flush()
    assert count(session, CampaignBehavior) == 1
    assert session.scalar(superseded) is True


def test_deleting_a_report_removes_its_campaign_links(session: Session) -> None:
    campaign = make_campaign(session)
    report = make_report(session)
    behavior = make_behavior(session, make_extraction(session, report))
    session.add(
        CampaignReport(campaign_id=campaign.id, report_id=report.id, linked_by_key_prefix="op_1")
    )
    session.flush()
    session.add(
        CampaignBehavior(
            campaign_id=campaign.id,
            behavior_id=behavior.id,
            report_id=report.id,
            linked_by_key_prefix="op_1",
        )
    )
    session.flush()

    session.delete(report)
    check_deferred_constraints(session)
    assert (count(session, CampaignReport), count(session, CampaignBehavior)) == (0, 0)
    assert count(session, EmulationCampaign) == 1


def test_brief_versions_are_unique_per_campaign(session: Session) -> None:
    campaign = make_campaign(session)
    make_brief(session, campaign, 1)
    make_brief(session, campaign, 2)
    make_brief(session, make_campaign(session, "2026-04"), 1)

    with rejected(session, "uq_brief_campaign_id_version"):
        make_brief(session, campaign, 2)
    with rejected(session, "ck_brief_version_positive"):
        make_brief(session, campaign, 0)


def test_brief_is_immutable_but_survives_its_job(session: Session) -> None:
    campaign = make_campaign(session)
    job = Job(kind=JobKind.BRIEF_DRAFT)
    session.add(job)
    session.flush()
    other_job = Job(kind=JobKind.BRIEF_DRAFT)
    session.add(other_job)
    session.flush()
    brief = make_brief(session, campaign, job_id=job.id)

    with rejected(session, "immutable"):
        brief.content = {"objective": "rewritten"}
    with rejected(session, "immutable"):
        brief.version = 5
    with rejected(session, "immutable"):
        brief.job_id = other_job.id

    session.execute(delete(Job).where(Job.id == job.id))
    session.refresh(brief)
    assert brief.job_id is None


def test_campaign_with_briefs_cannot_be_deleted(session: Session) -> None:
    campaign = make_campaign(session)
    make_brief(session, campaign)

    with rejected(session, "fk_brief_campaign_id_emulation_campaign"):
        session.execute(delete(EmulationCampaign).where(EmulationCampaign.id == campaign.id))


def source(brief: Brief, report: Report) -> BriefSource:
    return BriefSource(
        brief_id=brief.id,
        report_id=report.id,
        report_id_snapshot=report.id,
        report_title=report.title,
    )


def reference(brief: Brief, brief_source: BriefSource, behavior: Behavior) -> BriefBehavior:
    return BriefBehavior(
        brief_id=brief.id,
        behavior_id=behavior.id,
        behavior_id_snapshot=behavior.id,
        brief_source_id=brief_source.id,
    )


def test_brief_keeps_its_references_when_the_report_is_deleted(session: Session) -> None:
    report = make_report(session)
    report.title = "Persistence via scheduled tasks"
    kept = make_report(session, "b.pdf")
    lost_behavior = make_behavior(session, make_extraction(session, report))
    kept_behavior = make_behavior(session, make_extraction(session, kept))
    brief = make_brief(session, make_campaign(session))
    lost_source, kept_source = source(brief, report), source(brief, kept)
    session.add_all([lost_source, kept_source])
    session.flush()
    session.add_all(
        [reference(brief, lost_source, lost_behavior), reference(brief, kept_source, kept_behavior)]
    )
    session.flush()
    report_id, lost_id = report.id, lost_behavior.id

    session.delete(report)
    check_deferred_constraints(session)

    sources = session.execute(
        select(
            BriefSource.report_id, BriefSource.report_id_snapshot, BriefSource.report_title
        ).order_by(BriefSource.id)
    ).all()
    assert sources == [
        (None, report_id, "Persistence via scheduled tasks"),
        (kept.id, kept.id, None),
    ]
    # The lost reference still names its original behavior and its source.
    references = session.execute(
        select(
            BriefBehavior.behavior_id,
            BriefBehavior.behavior_id_snapshot,
            BriefBehavior.brief_source_id,
        ).order_by(BriefBehavior.behavior_id_snapshot)
    ).all()
    assert references == [
        (None, lost_id, lost_source.id),
        (kept_behavior.id, kept_behavior.id, kept_source.id),
    ]
    assert count(session, Brief) == 1


def test_report_delete_with_remapped_mappings_and_a_brief(session: Session) -> None:
    """Every cascade path at once: remap lineage, the brief's job, brief references."""
    report = make_report(session)
    job = Job(kind=JobKind.EXTRACTION)
    report.jobs.append(job)
    session.flush()
    extraction = make_extraction(session, report)
    behavior = make_behavior(session, extraction)
    report.active_extraction_id = extraction.id

    v16, v17 = make_version(session, "16.1"), make_version(session, "17.0")

    def mapping(version: AttackVersion, kind: str, **fields: object) -> BehaviorTechnique:
        run = MappingRun(
            extraction_id=extraction.id,
            report_id=report.id,
            attack_version_id=version.id,
            kind=kind,
            **(
                {"prompt_version": "m1", "model_alias": "mapping", "model_id": "provider.model-v1"}
                if kind == MappingRunKind.MODEL
                else {}
            ),
        )
        session.add(run)
        session.flush()
        row = BehaviorTechnique(
            behavior_id=behavior.id,
            extraction_id=extraction.id,
            mapping_run_id=run.id,
            attack_version_id=version.id,
            technique_id=make_technique(session, version).id,
            classification=MappingClassification.SUPPORTED,
            confidence=Confidence.HIGH,
            **fields,
        )
        session.add(row)
        session.flush()
        return row

    original = mapping(v16, MappingRunKind.MODEL, is_active=False)
    mapping(v17, MappingRunKind.UPGRADE_REMAP, remapped_from_id=original.id)

    brief = make_brief(session, make_campaign(session), job_id=job.id)
    brief_source = source(brief, report)
    session.add(brief_source)
    session.flush()
    session.add(reference(brief, brief_source, behavior))
    check_deferred_constraints(session)
    report_id, behavior_id = report.id, behavior.id

    session.delete(report)
    check_deferred_constraints(session)

    assert (count(session, Report), count(session, Job)) == (0, 0)
    assert (count(session, MappingRun), count(session, BehaviorTechnique)) == (0, 0)
    assert session.execute(select(Brief.id, Brief.job_id)).all() == [(brief.id, None)]
    assert session.execute(select(BriefSource.report_id, BriefSource.report_id_snapshot)).all() == [
        (None, report_id)
    ]
    assert session.execute(
        select(BriefBehavior.behavior_id, BriefBehavior.behavior_id_snapshot)
    ).all() == [(None, behavior_id)]


def test_referenced_behavior_cannot_be_deleted_on_its_own(session: Session) -> None:
    report = make_report(session)
    behavior = make_behavior(session, make_extraction(session, report))
    brief = make_brief(session, make_campaign(session))
    brief_source = source(brief, report)
    session.add(brief_source)
    session.flush()
    session.add(reference(brief, brief_source, behavior))
    session.flush()

    with rejected(session, "behavior rows are deleted only with their report"):
        session.execute(delete(Behavior).where(Behavior.id == behavior.id))
    assert session.scalars(select(BriefBehavior.behavior_id)).all() == [behavior.id]


def test_brief_sources_and_references_are_frozen(session: Session) -> None:
    report = make_report(session)
    other = make_report(session, "b.pdf")
    behavior = make_behavior(session, make_extraction(session, report))
    other_behavior = make_behavior(session, make_extraction(session, other))
    brief = make_brief(session, make_campaign(session))
    brief_source = source(brief, report)
    session.add(brief_source)
    session.flush()
    brief_reference = reference(brief, brief_source, behavior)
    session.add(brief_reference)
    session.flush()

    with rejected(session, "uq_brief_source_brief_id_report_id_snapshot"):
        session.add(source(brief, report))
    with rejected(session, "pk_brief_behavior"):
        session.execute(
            insert(BriefBehavior).values(
                brief_id=brief.id,
                behavior_id=behavior.id,
                behavior_id_snapshot=behavior.id,
                brief_source_id=brief_source.id,
            )
        )
    with rejected(session, "ck_brief_source_snapshot_matches"):
        session.add(BriefSource(brief_id=brief.id, report_id=other.id, report_id_snapshot=999))
    with rejected(session, "must reference a live report"):
        session.add(BriefSource(brief_id=brief.id, report_id_snapshot=other.id))
    with rejected(session, "must reference a live behavior"):
        session.add(
            BriefBehavior(
                brief_id=brief.id,
                behavior_id_snapshot=other_behavior.id,
                brief_source_id=brief_source.id,
            )
        )
    with rejected(session, "immutable"):
        brief_source.report_title = "Renamed"
    with rejected(session, "immutable"):
        brief_source.report_id = other.id
        brief_source.report_id_snapshot = other.id
    with rejected(session, "immutable"):
        brief_reference.behavior_id = other_behavior.id
        brief_reference.behavior_id_snapshot = other_behavior.id


def test_brief_reference_cannot_use_another_briefs_source(session: Session) -> None:
    report = make_report(session)
    behavior = make_behavior(session, make_extraction(session, report))
    campaign = make_campaign(session)
    first = make_brief(session, campaign, 1)
    second = make_brief(session, campaign, 2)
    first_source = source(first, report)
    session.add(first_source)
    session.flush()

    with rejected(session, "fk_brief_behavior_source"):
        session.add(reference(second, first_source, behavior))


def test_brief_reference_survives_campaign_unlinking(session: Session) -> None:
    report = make_report(session)
    behavior = make_behavior(session, make_extraction(session, report))
    campaign = make_campaign(session)
    session.add(
        CampaignReport(campaign_id=campaign.id, report_id=report.id, linked_by_key_prefix="op_1")
    )
    session.flush()
    session.add(
        CampaignBehavior(
            campaign_id=campaign.id,
            behavior_id=behavior.id,
            report_id=report.id,
            linked_by_key_prefix="op_1",
        )
    )
    brief = make_brief(session, campaign)
    brief_source = source(brief, report)
    session.add(brief_source)
    session.flush()
    session.add(reference(brief, brief_source, behavior))
    session.flush()

    session.execute(delete(CampaignReport).where(CampaignReport.report_id == report.id))
    assert count(session, CampaignBehavior) == 0
    assert count(session, BriefBehavior) == 1


def test_brief_links_cannot_be_nulled_while_their_target_exists(session: Session) -> None:
    report = make_report(session)
    behavior = make_behavior(session, make_extraction(session, report))
    job = Job(kind=JobKind.BRIEF_DRAFT)
    session.add(job)
    session.flush()
    brief = make_brief(session, make_campaign(session), job_id=job.id)
    brief_source = source(brief, report)
    session.add(brief_source)
    session.flush()
    brief_reference = reference(brief, brief_source, behavior)
    session.add(brief_reference)
    session.flush()

    with rejected(session, "brief_source rows are immutable"):
        brief_source.report_id = None
    with rejected(session, "brief_behavior rows are immutable"):
        brief_reference.behavior_id = None
    with rejected(session, "brief rows are immutable"):
        brief.job_id = None


def test_brief_references_are_deleted_only_with_their_brief(session: Session) -> None:
    report = make_report(session)
    behavior = make_behavior(session, make_extraction(session, report))
    brief = make_brief(session, make_campaign(session))
    brief_source = source(brief, report)
    session.add(brief_source)
    session.flush()
    session.add(reference(brief, brief_source, behavior))
    session.flush()

    with rejected(session, "brief_behavior rows are deleted only with their brief"):
        session.execute(delete(BriefBehavior).where(BriefBehavior.brief_id == brief.id))
    with rejected(session, "rows are deleted only with their brief"):
        session.execute(delete(BriefSource).where(BriefSource.id == brief_source.id))

    # Briefs themselves stay deletable, and take their references with them.
    session.execute(delete(Brief).where(Brief.id == brief.id))
    assert (count(session, BriefSource), count(session, BriefBehavior)) == (0, 0)
    assert count(session, Report) == 1
