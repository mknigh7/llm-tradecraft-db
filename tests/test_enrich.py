"""The model stages, from figure enrichment to publication.

The model is replaced by a function that answers from a list; the client
that would call it has its own tests.
"""

import dataclasses
import io
from datetime import timedelta

import pytest
from PIL import Image
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from llm_tradecraft_db.config import Settings, get_settings
from llm_tradecraft_db.db.enums import FigureRelevance, JobKind, RelevanceSource, ReportState
from llm_tradecraft_db.db.models import (
    AttackVersion,
    AuditLog,
    Behavior,
    BehaviorSource,
    BehaviorTechnique,
    Embedding,
    Entity,
    EntityAlias,
    EntityMention,
    Extraction,
    Figure,
    Job,
    MappingRun,
    Report,
    ReportEntity,
    ReportSection,
    TechnicalDetail,
    Technique,
)
from llm_tradecraft_db.enrich import (
    backfill_job,
    evidence,
    extraction_job,
    figure_job,
    index_job,
    mapping_job,
    quality_job,
    sections,
)
from llm_tradecraft_db.ingest import figures
from llm_tradecraft_db.jobs import queue
from llm_tradecraft_db.jobs.failures import FailureCode, PermanentFailure, RetryLater
from llm_tradecraft_db.jobs.registry import HANDLERS
from llm_tradecraft_db.jobs.worker import run_claim
from llm_tradecraft_db.llm import client
from llm_tradecraft_db.storage.blobs import PostgresBlobStore

TEXT = "\n".join(f"line {number}" for number in range(1, 11))


def lines(start: int, end: int) -> dict:
    return {"start_line": start, "end_line": end, "figure": None}


def figure(number: int) -> dict:
    return {"start_line": None, "end_line": None, "figure": number}


def detail(value: str = "whoami /priv", source: dict | None = None, **fields) -> dict:
    return {
        "kind": "command_line",
        "value": value,
        "platform": "Windows",
        "privilege_required": None,
        "source": source or lines(2, 2),
        **fields,
    }


def behavior(sources: list[dict] | None = None, **fields) -> dict:
    return {
        "statement": "The actor listed its privileges.",
        "classification": "report_supported",
        "confidence": "high",
        "uncertainties": [],
        "sources": [lines(1, 2)] if sources is None else sources,
        "technical_details": [],
        **fields,
    }


def document(**parts) -> dict:
    return {"behaviors": [], "technical_details": [], "entities": [], "limitations": [], **parts}


# The evidence document


def check(answer: object, figures: tuple[int, ...] = (3,)) -> evidence.Checked | None:
    return evidence.check(answer, line_count=10, figures=frozenset(figures))


def test_a_sound_document_is_kept_whole() -> None:
    answer = document(
        behaviors=[behavior([lines(1, 2), figure(3)], technical_details=[detail()])],
        technical_details=[detail("C:\\Temp\\a.exe", figure(3), kind="file_path")],
        entities=[{"name": "APT29", "kind": "actor", "source": lines(10, 10)}],
        limitations=["No commands are given."],
    )
    checked = check(answer)
    assert checked.dropped == {}
    assert checked.document.model_dump(mode="json") == answer
    assert set(answer) == set(evidence.response_schema()["required"])


@pytest.mark.parametrize(
    "source",
    [
        lines(10, 11),  # past the end of the report
        lines(0, 1),
        lines(5, 4),
        figure(4),  # not a figure the model was shown
        {"start_line": 1, "end_line": 2, "figure": 3},
        {"start_line": None, "end_line": None, "figure": None},
        {"start_line": 1, "end_line": None, "figure": None},
        {"start_line": "1", "end_line": [], "figure": None},
        "L1",
    ],
)
def test_a_citation_that_points_at_nothing_takes_its_item_with_it(source) -> None:
    checked = check(
        document(
            behaviors=[behavior([source]), behavior([source, lines(3, 3)])],
            technical_details=[detail(source=source), detail()],
            entities=[{"name": "Mimikatz", "kind": "tool", "source": source}],
        )
    )
    assert checked.dropped == {"behaviors": 1, "entities": 1, "technical_details": 1}
    (kept,) = checked.document.behaviors
    assert [source.start_line for source in kept.sources] == [3]
    assert len(checked.document.technical_details) == 1


def test_items_that_cannot_be_stored_are_left_out() -> None:
    checked = check(
        document(
            behaviors=[
                behavior(statement="  "),
                behavior(confidence="certain"),
                behavior(statement="x" * 2001),
                "not an object",
                behavior(
                    statement=" Ran a\x00 command. ",
                    uncertainties=["", 5, "Which host is unclear."],
                    technical_details=[detail(platform="", privilege_required=7), detail(kind="x")],
                ),
            ],
            limitations=["ok", None],
        )
    )
    assert checked.dropped == {"behaviors": 4, "technical_details": 1}
    (kept,) = checked.document.behaviors
    assert kept.statement == "Ran a command."
    assert kept.uncertainties == ["Which host is unclear."]
    assert (kept.technical_details[0].platform, kept.technical_details[0].privilege_required) == (
        None,
        None,
    )
    assert checked.document.limitations == ["ok"]


def test_a_name_is_mentioned_once_per_kind() -> None:
    mention = {"name": "Cobalt Strike", "kind": "tool", "source": lines(1, 1)}
    checked = check(
        document(
            entities=[
                mention,
                {**mention, "name": "cobalt strike", "source": lines(4, 4)},
                {**mention, "kind": "malware"},
            ]
        )
    )
    assert [(entity.kind, entity.name) for entity in checked.document.entities] == [
        ("tool", "Cobalt Strike"),
        ("malware", "Cobalt Strike"),
    ]


def test_lists_are_cut_at_their_limits(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(evidence, "MAX_BEHAVIORS", 2)
    monkeypatch.setattr(evidence, "MAX_DETAILS", 3)
    checked = check(
        document(
            behaviors=[behavior(technical_details=[detail(), detail()])] * 3,
            technical_details=[detail()],
        )
    )
    assert checked.dropped == {"behaviors": 1, "technical_details": 2}
    assert [len(kept.technical_details) for kept in checked.document.behaviors] == [2, 1]
    assert checked.document.technical_details == []


@pytest.mark.parametrize("answer", [None, [], "text", {}, {"behaviors": {}}])
def test_what_is_not_a_document_is_refused(answer) -> None:
    assert check(answer) is None


# What the models are sent


def test_a_tool_is_offensive_or_dual_use_software_the_attacker_brings() -> None:
    """Since extraction-2 (design 6.11) what comes with the operating system
    is not asked for as a tool; since extraction-3 neither is ordinary
    software, a runtime, a packer or a code library."""
    prompt = " ".join(extraction_job.SYSTEM.split())
    assert "built into the system" not in prompt
    assert "software an attacker uses that others also use" not in prompt
    assert "exists for offensive or dual use and that the attacker brings to the host" in prompt
    for excluded in (
        "What comes with the operating system, whoever uses it",
        "Ordinary software and services that were only present, abused, or imitated",
        "Programming languages, runtimes, compilers, packers, build tools, and code libraries",
        "A name that could be either is not an entity.",
    ):
        assert excluded in prompt
    # A prompt that asks for something else is another version.
    assert extraction_job.PROMPT_VERSION == "extraction-3"


def test_the_mapping_prompt_asks_for_no_guesses() -> None:
    """Since mapping-2 (design 6.11)."""
    prompt = " ".join(mapping_job.SYSTEM.split())
    assert "A mapping you would call inferred with low confidence is not given." in prompt
    assert mapping_job.PROMPT_VERSION == "mapping-2"


def test_the_text_is_numbered_with_figure_blocks_after_their_lines() -> None:
    notes = [
        extraction_job.FigureNote(2, 1, "Figure 1: a shell", "A terminal.", "whoami\nhostname"),
        extraction_job.FigureNote(5, None, None, "A diagram.", None),
    ]
    assert extraction_job.numbered("first\n\nlast", notes).split("\n") == [
        "L000001: first",
        "<<< figure F2 >>>",
        "caption: Figure 1: a shell",
        "description: A terminal.",
        "text in the image:",
        "whoami",
        "hostname",
        "<<< end figure F2 >>>",
        "L000002: ",
        "L000003: last",
        "<<< figure F5 >>>",
        "description: A diagram.",
        "<<< end figure F5 >>>",
    ]


def png(width: int = 80, height: int = 80, mode: str = "RGB", noise: bool = False) -> bytes:
    image = Image.new(mode, (width, height), (10, 120, 200, 128)[: len(mode)])
    if noise:
        image = Image.effect_noise((width, height), 90).convert(mode)
    out = io.BytesIO()
    image.save(out, format="PNG")
    return out.getvalue()


def test_a_picture_is_made_small_enough_for_a_model(monkeypatch: pytest.MonkeyPatch) -> None:
    small = png()
    assert figure_job.for_model(small) == (small, "image/png")
    data, media_type = figure_job.for_model(png(4000, 1000, "RGBA"))
    sent = Image.open(io.BytesIO(data))
    assert (media_type, sent.size, sent.mode) == ("image/png", (2048, 512), "RGB")
    # A stored WebP goes to the model as a PNG of the same pixels.
    stored = figures.normalize(png(90, 60, "RGBA")).data
    data, media_type = figure_job.for_model(stored)
    with Image.open(io.BytesIO(data)) as sent, Image.open(io.BytesIO(stored)) as kept:
        assert (media_type, sent.format, sent.tobytes()) == ("image/png", "PNG", kept.tobytes())
    data, media_type = figure_job.for_model(figures.normalize(png(4000, 1000)).data)
    assert (media_type, Image.open(io.BytesIO(data)).size) == ("image/png", (2048, 512))
    monkeypatch.setattr(figure_job, "MODEL_PNG_BYTES", 20_000)
    data, media_type = figure_job.for_model(figures.normalize(png(600, 600, noise=True)).data)
    assert media_type == "image/jpeg"
    data, media_type = figure_job.for_model(png(600, 600, noise=True))
    assert media_type == "image/jpeg"
    assert Image.open(io.BytesIO(data)).size == (600, 600)


# The jobs


@pytest.fixture
def release(committed: sessionmaker[Session]):
    with committed() as session:
        version = AttackVersion(version="99.0", is_current=True)
        session.add(version)
        session.flush()

        def technique(attack_id: str, name: str, **fields) -> Technique:
            row = Technique(
                attack_version_id=version.id,
                attack_id=attack_id,
                stix_id=f"attack-pattern--{attack_id}",
                name=name,
                tactics=["execution"],
                **fields,
            )
            session.add(row)
            session.flush()
            return row

        technique("T1033", "System Owner/User Discovery")
        parent = technique("T1059", "Command and Scripting Interpreter")
        powershell = technique("T1059.001", "PowerShell", parent_id=parent.id)
        technique("T1086", "PowerShell (old)", revoked=True, revoked_by_id=powershell.id)
        technique("T1064", "Scripting", deprecated=True)
        session.commit()
    yield "99.0"
    with committed() as session:
        session.query(Report).delete()
        session.query(AttackVersion).delete()
        session.commit()


@pytest.fixture
def entities(committed: sessionmaker[Session]):
    """Canonical entities to resolve against, by name."""
    names = {
        ("actor", "APT29"): ["APT29", "Cozy Bear"],
        ("malware", "Cobalt Strike"): ["Cobalt Strike"],
        ("tool", "Mimikatz"): ["Mimikatz"],
    }
    ids = {}
    with committed() as session:
        for (kind, name), aliases in names.items():
            entity = Entity(kind=kind, name=name)
            session.add(entity)
            session.flush()
            session.add_all(
                EntityAlias(entity_id=entity.id, kind=kind, alias=alias, source="operator")
                for alias in aliases
            )
            ids[name] = entity.id
        session.commit()
    yield ids
    with committed() as session:
        session.query(Report).delete()
        session.query(Entity).delete()
        session.commit()


def add_report(
    committed: sessionmaker[Session],
    kind: JobKind,
    pictures: int = 0,
    markdown: str = TEXT,
    payload: dict | None = None,
) -> tuple[int, list[int]]:
    """A report waiting on the model stages, with its figures and one job."""
    with committed() as session:
        report = Report(
            filename="report",
            state=ReportState.ENRICHING,
            confirmed_markdown=markdown,
            line_count=markdown.count("\n") + 1,
        )
        report.confirmed_at = func.now()
        blobs = PostgresBlobStore(session)
        for ordinal in range(1, pictures + 1):
            picture = blobs.put(png(80 + ordinal), "image/png")
            report.figures.append(
                Figure(
                    ordinal=ordinal,
                    original_hash=picture,
                    image_hash=picture,
                    anchor_line=ordinal,
                    caption=f"Figure {ordinal}",
                    relevance=FigureRelevance.RELEVANT,
                    relevance_source=RelevanceSource.OPERATOR,
                )
            )
        session.add(report)
        session.flush()
        figure_ids = [figure.id for figure in report.figures]
        if payload is None:
            payload = {"figure_ids": figure_ids} if kind == JobKind.FIGURE_ENRICHMENT else {}
        queue.enqueue(session, kind=kind, payload=payload, report_id=report.id)
        session.commit()
        return report.id, figure_ids


def run(committed: sessionmaker[Session]) -> JobKind | None:
    """Run the report's queued job, if a handler exists for it."""
    with committed() as session:
        # Due whatever the clock says: a day before it was made, which keeps
        # the order and survives the machine's clock being set back.
        for job in session.scalars(select(Job).where(Job.state == "queued")):
            job.run_after = job.created_at - timedelta(days=1)
        session.commit()
        claim = queue.claim(session, worker="test", kinds=list(HANDLERS))
        session.commit()
    if claim is None:
        return None
    run_claim(committed, claim, HANDLERS, Settings())
    return claim.kind


def jobs(committed: sessionmaker[Session], report_id: int) -> list[Job]:
    with committed() as session:
        return list(session.scalars(select(Job).where(Job.report_id == report_id).order_by(Job.id)))


def state(committed: sessionmaker[Session], report_id: int) -> str:
    with committed() as session:
        return session.get(Report, report_id).state


def test_selected_figures_are_described(committed: sessionmaker[Session], model) -> None:
    report_id, _ = add_report(committed, JobKind.FIGURE_ENRICHMENT, pictures=3)
    model.answers += [
        {"description": " A terminal. ", "text": "C:\\> whoami\n"},
        PermanentFailure(FailureCode.MODEL_REFUSED),
        {"description": "A logo.", "text": ""},
    ]
    assert run(committed) == JobKind.FIGURE_ENRICHMENT

    done, following = jobs(committed, report_id)
    assert (done.state, following.kind, following.state) == ("succeeded", "extraction", "queued")
    assert following.payload == {}
    assert done.run_metadata == {
        "prompt_version": "figure-1",
        "model_alias": get_settings().model_figure,
        "model_id": "provider/model-1",
        "figures": 3,
        "described": 2,
        "undescribed": {"refused": 1},
        "input_tokens": 200,
        "output_tokens": 40,
    }
    with committed() as session:
        found = session.scalars(select(Figure).order_by(Figure.ordinal)).all()
        # The calls run side by side, so which figure got which answer varies.
        described = [figure for figure in found if figure.description]
        assert sorted((figure.description, figure.ocr_text) for figure in described) == [
            ("A logo.", None),
            ("A terminal.", "C:\\> whoami"),
        ]
        assert {figure.enrichment_job_id for figure in described} == {done.id}
        assert [figure.enrichment_job_id for figure in found if not figure.description] == [None]
    assert state(committed, report_id) == "enriching"
    call = model.calls[0]
    assert call["alias"] == get_settings().model_figure
    assert call["schema"] == figure_job.SCHEMA
    assert "untrusted" in call["messages"][0]["content"]
    (part,) = call["messages"][1]["content"]
    assert part["image_url"]["url"].startswith("data:image/png;base64,iVBOR")


def test_a_transient_model_failure_stores_nothing_and_is_retried(
    committed: sessionmaker[Session], model
) -> None:
    report_id, _ = add_report(committed, JobKind.FIGURE_ENRICHMENT, pictures=2)
    model.answers += [
        {"description": "A terminal.", "text": ""},
        RetryLater(FailureCode.RATE_LIMITED, 5),
    ]
    run(committed)
    (job,) = jobs(committed, report_id)
    assert (job.state, job.attempts) == ("queued", 1)
    assert job.error.startswith("rate_limited:")
    with committed() as session:
        assert session.scalars(select(Figure.description)).all() == [None, None]

    model.answers += [{"description": "One.", "text": ""}, {"description": "Two.", "text": ""}]
    run(committed)
    assert [job.state for job in jobs(committed, report_id)] == ["succeeded", "queued"]


def test_figures_not_reached_in_time_stay_undescribed(
    committed: sessionmaker[Session], model, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(figure_job, "WORK_SECONDS", -1.0)
    report_id, _ = add_report(committed, JobKind.FIGURE_ENRICHMENT, pictures=2)
    run(committed)
    done, following = jobs(committed, report_id)
    assert (done.state, following.kind) == ("succeeded", "extraction")
    assert done.run_metadata["undescribed"] == {"not_reached": 2}
    assert model.calls == []


def test_a_rejected_request_fails_the_report(committed: sessionmaker[Session], model) -> None:
    report_id, _ = add_report(committed, JobKind.FIGURE_ENRICHMENT, pictures=1)
    model.answers.append(PermanentFailure(FailureCode.MODEL_REJECTED))
    run(committed)
    (job,) = jobs(committed, report_id)
    assert (job.state, state(committed, report_id)) == ("failed", "failed")
    assert job.error.startswith("model_rejected:")


def test_figures_that_are_not_the_reports_selected_ones_are_refused(
    committed: sessionmaker[Session], model
) -> None:
    _, other = add_report(committed, JobKind.EXTRACTION, pictures=1)
    report_id, _ = add_report(
        committed, JobKind.FIGURE_ENRICHMENT, pictures=1, payload={"figure_ids": other}
    )
    while run(committed) != JobKind.FIGURE_ENRICHMENT:
        model.answers.append(document())
    job = jobs(committed, report_id)[0]
    assert job.error.startswith("invalid_payload:")
    assert all("image_url" not in str(call["messages"]) for call in model.calls)


ANSWER = document(
    behaviors=[
        behavior([lines(1, 2), figure(1)], technical_details=[detail()]),
        behavior([lines(99, 99)]),
        behavior(
            statement="The actor copied a tool to disk.",
            classification="inferred",
            confidence="low",
        ),
    ],
    technical_details=[detail("HKCU\\Software\\Run", figure(1), kind="registry_key")],
    entities=[{"name": "APT29", "kind": "actor", "source": lines(3, 3)}],
    limitations=["The report gives no commands for lateral movement."],
)


def test_a_report_is_extracted_and_normalized(
    committed: sessionmaker[Session], model, release
) -> None:
    report_id, figure_ids = add_report(committed, JobKind.FIGURE_ENRICHMENT, pictures=2)
    model.answers += [{"description": "A terminal.", "text": "whoami /priv"}] * 2 + [ANSWER]
    assert [run(committed) for _ in range(3)] == [
        JobKind.FIGURE_ENRICHMENT,
        JobKind.EXTRACTION,
        JobKind.NORMALIZATION,
    ]

    _, extracted, normalized, mapping = jobs(committed, report_id)
    with committed() as session:
        extraction = session.scalars(select(Extraction)).one()
        report = session.get(Report, report_id)
        # Not published: the chain has not ended (design 6.9).
        assert (report.state, report.active_extraction_id) == ("enriching", None)
        assert (extraction.report_id, extraction.job_id) == (report_id, extracted.id)
        assert (extraction.prompt_version, extraction.schema_version) == (
            "extraction-3",
            "evidence-1",
        )
        assert (extraction.model_alias, extraction.model_id) == (
            get_settings().model_extraction,
            "provider/model-1",
        )
        assert (extraction.input_tokens, extraction.output_tokens) == (100, 20)
        assert len(extraction.document["behaviors"]) == 2
        assert extraction.document["limitations"] == ANSWER["limitations"]

        first, second = session.scalars(select(Behavior).order_by(Behavior.ordinal)).all()
        assert (first.ordinal, first.statement, first.classification, first.confidence) == (
            1,
            "The actor listed its privileges.",
            "report_supported",
            "high",
        )
        assert (second.ordinal, second.classification, second.confidence) == (2, "inferred", "low")
        sources = session.execute(
            select(
                BehaviorSource.behavior_id,
                BehaviorSource.start_line,
                BehaviorSource.end_line,
                BehaviorSource.figure_id,
            ).order_by(BehaviorSource.id)
        ).all()
        assert sources == [
            (first.id, 1, 2, None),
            (first.id, None, None, figure_ids[0]),
            (second.id, 1, 2, None),
        ]
        details = session.execute(
            select(
                TechnicalDetail.behavior_id,
                TechnicalDetail.kind,
                TechnicalDetail.value,
                TechnicalDetail.platform,
                TechnicalDetail.start_line,
                TechnicalDetail.figure_id,
            ).order_by(TechnicalDetail.id)
        ).all()
        assert details == [
            (first.id, "command_line", "whoami /priv", "Windows", 2, None),
            (None, "registry_key", "HKCU\\Software\\Run", "Windows", None, figure_ids[0]),
        ]
        mention = session.scalars(select(EntityMention)).one()
        assert (mention.surface_text, mention.entity_kind, mention.status, mention.start_line) == (
            "APT29",
            "actor",
            "unresolved",
            3,
        )

    assert extracted.run_metadata == {
        "prompt_version": "extraction-3",
        "schema_version": "evidence-1",
        "model_alias": get_settings().model_extraction,
        "model_id": "provider/model-1",
        "input_characters": len(model.calls[-1]["messages"][1]["content"]) - 34,
        "figures": 2,
        "input_tokens": 100,
        "output_tokens": 20,
        "behaviors": 2,
        "technical_details": 2,
        "entities": 1,
        "dropped": {"behaviors": 1},
    }
    assert normalized.payload == {"extraction_id": extraction.id}
    assert normalized.run_metadata == {"behaviors": 2, "technical_details": 2, "mentions": 1}
    assert (mapping.kind, mapping.state) == ("technique_mapping", "queued")
    assert mapping.payload == {"extraction_id": extraction.id, "attack_version": release}

    call = model.calls[-1]
    assert call["schema"] == evidence.response_schema()
    system, user = call["messages"]
    assert "untrusted" in system["content"]
    assert user["content"].startswith("<<< report >>>\nL000001: line 1\n<<< figure F1 >>>\n")
    assert (
        "caption: Figure 2\ndescription: A terminal.\ntext in the image:\nwhoami /priv"
        in (user["content"])
    )
    assert user["content"].endswith("L000010: line 10\n<<< end report >>>")


def test_an_answer_that_is_no_document_is_asked_for_again(
    committed: sessionmaker[Session], model, release
) -> None:
    report_id, _ = add_report(committed, JobKind.EXTRACTION)
    model.answers += [["nonsense"], document()]
    run(committed)
    (job,) = jobs(committed, report_id)
    assert (job.state, job.error.split(":")[0]) == ("queued", "model_output_invalid")
    run(committed)
    assert [job.state for job in jobs(committed, report_id)] == ["succeeded", "queued"]
    with committed() as session:
        assert session.scalars(select(Extraction)).one().document == document()


def test_a_refused_extraction_is_asked_for_once_more(
    committed: sessionmaker[Session], model, release
) -> None:
    report_id, _ = add_report(committed, JobKind.EXTRACTION)
    model.answers += [PermanentFailure(FailureCode.MODEL_REFUSED), document()]
    run(committed)
    (job,) = jobs(committed, report_id)
    assert (job.state, job.attempts, job.error.split(":")[0]) == ("queued", 1, "model_refused")
    assert state(committed, report_id) == "enriching"
    run(committed)
    assert [job.state for job in jobs(committed, report_id)] == ["succeeded", "queued"]
    with committed() as session:
        assert session.scalars(select(Extraction)).one().document == document()


def test_an_extraction_refused_twice_in_a_row_fails(
    committed: sessionmaker[Session], model, release
) -> None:
    report_id, _ = add_report(committed, JobKind.EXTRACTION)
    model.answers += [PermanentFailure(FailureCode.MODEL_REFUSED)] * 2 + [document()]
    run(committed)
    run(committed)
    (job,) = jobs(committed, report_id)
    assert (job.state, job.attempts, job.error.split(":")[0]) == ("failed", 2, "model_refused")
    assert state(committed, report_id) == "failed"
    # The third answer was never asked for.
    assert len(model.calls) == 2
    assert run(committed) is None


def test_a_refusal_after_another_failure_is_still_asked_for_once_more(
    committed: sessionmaker[Session], model, release
) -> None:
    report_id, _ = add_report(committed, JobKind.EXTRACTION)
    model.answers += [
        RetryLater(FailureCode.NETWORK),
        PermanentFailure(FailureCode.MODEL_REFUSED),
        document(),
    ]
    for _ in range(3):
        run(committed)
    extracted = jobs(committed, report_id)[0]
    assert (extracted.state, extracted.attempts) == ("succeeded", 3)


def test_a_refusal_on_the_last_attempt_fails(
    committed: sessionmaker[Session], model, release
) -> None:
    report_id, _ = add_report(committed, JobKind.EXTRACTION)
    model.answers += [
        RetryLater(FailureCode.NETWORK),
        RetryLater(FailureCode.NETWORK),
        PermanentFailure(FailureCode.MODEL_REFUSED),
    ]
    for _ in range(3):
        run(committed)
    (job,) = jobs(committed, report_id)
    assert (job.state, job.attempts, job.error.split(":")[0]) == ("failed", 3, "model_refused")


def test_a_report_too_long_for_one_request_is_not_sent(
    committed: sessionmaker[Session], model, release, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("EXTRACTION_MAX_INPUT_CHARACTERS", "50")
    get_settings.cache_clear()
    try:
        report_id, _ = add_report(committed, JobKind.EXTRACTION)
        run(committed)
    finally:
        monkeypatch.undo()
        get_settings.cache_clear()
    (job,) = jobs(committed, report_id)
    assert (job.state, job.error.split(":")[0]) == ("failed", "report_too_long")
    assert state(committed, report_id) == "failed"
    assert model.calls == []


def test_nothing_is_extracted_before_a_release_is_imported(
    committed: sessionmaker[Session], model
) -> None:
    report_id, _ = add_report(committed, JobKind.EXTRACTION)
    run(committed)
    (job,) = jobs(committed, report_id)
    assert (job.state, job.error.split(":")[0]) == ("failed", "attack_not_imported")
    assert model.calls == []


def test_an_extraction_is_normalized_once(committed: sessionmaker[Session], model, release) -> None:
    report_id, _ = add_report(committed, JobKind.EXTRACTION)
    model.answers.append(document(behaviors=[behavior()]))
    assert [run(committed), run(committed)] == [JobKind.EXTRACTION, JobKind.NORMALIZATION]
    with committed() as session:
        extraction_id = session.scalars(select(Extraction.id)).one()
        # As a retried job would be, had the first one somehow stored its rows.
        session.execute(Job.__table__.delete().where(Job.kind == JobKind.TECHNIQUE_MAPPING))
        queue.enqueue(
            session,
            kind=JobKind.NORMALIZATION,
            payload={"extraction_id": extraction_id},
            report_id=report_id,
        )
        session.commit()
    run(committed)
    assert jobs(committed, report_id)[-1].error.startswith("internal:")
    with committed() as session:
        assert session.scalar(select(func.count()).select_from(Behavior)) == 1


# Mapping, resolution, scoring, publication


def mapping(number: int, technique: str, **fields) -> dict:
    return {
        "behavior": number,
        "technique": technique,
        "classification": "supported",
        "confidence": "high",
        "rationale": "The statement names it.",
        **fields,
    }


EVIDENCE = document(
    behaviors=[
        behavior(technical_details=[detail()]),
        behavior(
            [lines(4, 5)],
            statement="The actor copied\na tool to disk.",
            classification="inferred",
            confidence="low",
        ),
    ],
    technical_details=[detail("C:\\Temp\\a.ps1", lines(7, 7), kind="script")],
    entities=[
        {"name": "cozy bear", "kind": "actor", "source": lines(3, 3)},
        {"name": "cobalt-strike", "kind": "tool", "source": lines(4, 4)},
        {"name": "Mimikatz", "kind": "malware", "source": lines(5, 5)},
        {"name": "Something New", "kind": "tool", "source": lines(6, 6)},
    ],
)
MAPPINGS = {
    "mappings": [
        mapping(1, "T1033"),
        mapping(
            1, " t1059.001", classification="inferred", confidence="medium", rationale="x" * 1001
        ),
        # A guess is not kept (since mapping-2).
        mapping(2, "T1059", classification="inferred", confidence="low"),
        mapping(1, "T1033"),
        mapping(2, "T1086"),  # revoked in this release
        mapping(2, "T1064"),  # deprecated
        mapping(2, "T9999"),
        mapping(9, "T1033"),
        mapping(2, "T1033", confidence="certain"),
        mapping(2, "T1033", classification=[]),
        mapping(2, "T1033", confidence={}),
        "junk",
    ]
}
CHAIN = [
    JobKind.EXTRACTION,
    JobKind.NORMALIZATION,
    JobKind.TECHNIQUE_MAPPING,
    JobKind.ATTRIBUTION,
    JobKind.TARGETING,
    JobKind.ENTITY_RESOLUTION,
    JobKind.INDEXING,
    JobKind.QUALITY_SCORING,
    None,
]


def publish(committed: sessionmaker[Session], model, evidence_answer: dict, *mapped: dict) -> int:
    """A report taken through the whole chain."""
    report_id, _ = add_report(committed, JobKind.EXTRACTION)
    model.answers += [evidence_answer, *mapped]
    assert [run(committed) for _ in CHAIN] == CHAIN
    return report_id


def test_a_report_is_mapped_resolved_scored_and_published(
    committed: sessionmaker[Session], model, release, entities
) -> None:
    report_id = publish(committed, model, EVIDENCE, MAPPINGS)
    _, _, mapped, _, _, resolved, indexed, scored = jobs(committed, report_id)
    with committed() as session:
        report = session.get(Report, report_id)
        extraction = session.scalars(select(Extraction)).one()
        assert (report.state, report.active_extraction_id) == ("ready", extraction.id)

        run_row = session.scalars(select(MappingRun)).one()
        assert (run_row.extraction_id, run_row.job_id, run_row.kind) == (
            extraction.id,
            mapped.id,
            "model",
        )
        assert (run_row.prompt_version, run_row.model_alias, run_row.model_id) == (
            "mapping-2",
            get_settings().model_mapping,
            "provider/model-1",
        )
        assert (run_row.input_tokens, run_row.output_tokens) == (100, 20)
        assert session.get(AttackVersion, run_row.attack_version_id).version == release
        rows = session.execute(
            select(
                Behavior.ordinal,
                Technique.attack_id,
                BehaviorTechnique.classification,
                BehaviorTechnique.confidence,
                BehaviorTechnique.rationale,
                BehaviorTechnique.is_active,
            )
            .join(Behavior, Behavior.id == BehaviorTechnique.behavior_id)
            .join(Technique, Technique.id == BehaviorTechnique.technique_id)
            .order_by(BehaviorTechnique.id)
        ).all()
        assert rows == [
            (1, "T1033", "supported", "high", "The statement names it.", True),
            (1, "T1059.001", "inferred", "medium", None, True),
        ]

        mentions = {
            mention.surface_text: mention
            for mention in session.scalars(select(EntityMention).order_by(EntityMention.id))
        }
        known = mentions["cozy bear"]
        assert (known.status, known.entity_id, known.resolved_by_key_prefix) == (
            "resolved",
            entities["APT29"],
            None,
        )
        assert known.resolved_at is not None
        assert (known.entity_kind, known.resolved_kind) == ("actor", "actor")
        # Taken as malware; the only software that has the name is a tool.
        software = mentions["Mimikatz"]
        assert (software.status, software.entity_id, software.resolved_by_key_prefix) == (
            "resolved",
            entities["Mimikatz"],
            None,
        )
        assert (software.entity_kind, software.resolved_kind) == ("malware", "tool")
        links = session.scalars(select(ReportEntity).order_by(ReportEntity.id)).all()
        assert [(link.report_id, link.entity_id, link.mention_id) for link in links] == [
            (report_id, entities["APT29"], known.id),
            (report_id, entities["Mimikatz"], software.id),
        ]
        assert [mention.status for mention in mentions.values()] == [
            "resolved",
            "unresolved",
            "resolved",
            "unresolved",
        ]
        assert mentions["cobalt-strike"].candidates == [
            {
                "entity_id": entities["Cobalt Strike"],
                "kind": "malware",
                "name": "Cobalt Strike",
                "matched_alias": "Cobalt Strike",
                "reason": "similar_name",
            }
        ]
        assert mentions["Mimikatz"].candidates == []
        assert mentions["Something New"].candidates == []

        # 2 details of 15, 2 commands of 5, 1 stated behavior of 15, no
        # figures, and half the lines cited where a quarter is full marks.
        assert report.quality_score == pytest.approx(0.2567)
        assert report.quality_override is None
        breakdown = report.quality_breakdown
        assert (breakdown["version"], breakdown["score"]) == ("quality-1", report.quality_score)
        assert breakdown["parts"]["commands"] == {
            "value": 2,
            "full_at": 5,
            "weight": 0.25,
            "score": 0.4,
        }
        assert breakdown["counts"] == {
            "technical_details_by_kind": {"command_line": 1, "script": 1},
            "supported_behaviors": 1,
            "inferred_behaviors": 1,
            "cited_lines": 5,
            "text_lines": 10,
        }

    assert mapped.payload == {"extraction_id": extraction.id, "attack_version": release}
    assert mapped.run_metadata == {
        "prompt_version": "mapping-2",
        "model_alias": get_settings().model_mapping,
        "model_id": "provider/model-1",
        "attack_version": release,
        "behaviors": 2,
        "techniques": 3,
        "calls": 1,
        "input_tokens": 100,
        "output_tokens": 20,
        "mappings": 2,
        "unmapped_behaviors": 1,
        "dropped": {
            "malformed": 4,
            "repeated": 1,
            "unknown_behavior": 1,
            "unknown_technique": 3,
            "weak": 1,
        },
    }
    assert resolved.run_metadata == {
        "mentions": 4,
        "resolved": 2,
        "rejected": 0,
        "with_candidates": 1,
    }
    assert indexed.payload == {"extraction_id": extraction.id}
    assert indexed.run_metadata == {
        "model_alias": get_settings().model_embedding,
        "model_id": "openrouter/cohere/embed-5-fast",
        "sections": 1,
        "behaviors": 2,
        "requests": 1,
        "input_tokens": 7,
    }
    assert scored.run_metadata == {
        "score_version": "quality-1",
        "score": report.quality_score,
        "extraction_id": extraction.id,
        "replaced_extraction_id": None,
    }

    call = model.calls[-1]
    assert (call["alias"], call["schema"]) == (get_settings().model_mapping, mapping_job.SCHEMA)
    system, user = call["messages"]
    assert system["content"].endswith(
        "T1033 | System Owner/User Discovery | execution\n"
        "T1059 | Command and Scripting Interpreter | execution\n"
        "T1059.001 | PowerShell | execution"
    )
    assert user["content"] == (
        "<<< behaviors >>>\n"
        "B1: The actor listed its privileges.\n"
        "    command_line: whoami /priv\n"
        "B2: The actor copied a tool to disk.\n"
        "<<< end behaviors >>>"
    )


def test_the_cache_and_reasoning_counts_of_the_calls_are_recorded(
    committed: sessionmaker[Session], model, release, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(mapping_job, "BATCH", 1)
    # What the stand-in model reports with every answer.
    model.usage.update(cached_input_tokens=60, reasoning_tokens=5)
    report_id = publish(
        committed,
        model,
        EVIDENCE,
        {"mappings": [mapping(1, "T1033")]},
        {"mappings": [mapping(2, "T1059")]},
    )
    extracted, _, mapped = jobs(committed, report_id)[:3]
    assert (extracted.kind, mapped.kind) == (JobKind.EXTRACTION, JobKind.TECHNIQUE_MAPPING)
    counts = ("cached_input_tokens", "cache_write_tokens", "reasoning_tokens")
    assert [extracted.run_metadata.get(count) for count in counts] == [60, None, 5]
    # Two calls, summed. What no call reported is not there at all.
    assert [mapped.run_metadata.get(count) for count in counts] == [120, None, 10]
    assert "cache_write_tokens" not in mapped.run_metadata


def test_behaviors_are_mapped_in_batches(
    committed: sessionmaker[Session], model, release, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(mapping_job, "BATCH", 1)
    report_id = publish(
        committed,
        model,
        EVIDENCE,
        # An answer is held to the behaviors it was asked about.
        {"mappings": [mapping(1, "T1033"), mapping(2, "T1059")]},
        {"mappings": [mapping(2, "T1059")]},
    )
    mapped = jobs(committed, report_id)[2]
    assert mapped.run_metadata["calls"] == 2
    assert mapped.run_metadata["dropped"] == {"unknown_behavior": 1}
    assert (mapped.run_metadata["input_tokens"], mapped.run_metadata["mappings"]) == (200, 2)
    assert [call["messages"][1]["content"].splitlines()[1][:3] for call in model.calls[1:]] == [
        "B1:",
        "B2:",
    ]


def test_batches_answered_by_different_models_are_mapped_again(
    committed: sessionmaker[Session], model, release, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(mapping_job, "BATCH", 1)
    report_id, _ = add_report(committed, JobKind.EXTRACTION)
    model.answers += [EVIDENCE, {"mappings": []}, {"mappings": []}]
    assert [run(committed), run(committed)] == CHAIN[:2]
    complete = client.complete

    def repointed(**call) -> client.Completion:
        completion = complete(**call)
        return dataclasses.replace(completion, model_id=f"provider/model-{len(model.calls)}")

    monkeypatch.setattr(client, "complete", repointed)
    run(committed)
    job = jobs(committed, report_id)[2]
    assert (job.state, job.error.split(":")[0]) == ("queued", "model_changed")
    with committed() as session:
        assert session.scalar(select(func.count()).select_from(MappingRun)) == 0


def test_a_mapping_answer_of_the_wrong_shape_is_asked_for_again(
    committed: sessionmaker[Session], model, release
) -> None:
    report_id, _ = add_report(committed, JobKind.EXTRACTION)
    model.answers += [EVIDENCE, {"mappings": "none"}, {"mappings": []}]
    assert [run(committed) for _ in range(3)] == CHAIN[:3]
    job = jobs(committed, report_id)[2]
    assert (job.state, job.error.split(":")[0]) == ("queued", "model_output_invalid")
    with committed() as session:
        assert session.scalar(select(func.count()).select_from(MappingRun)) == 0
    assert [run(committed) for _ in range(6)] == CHAIN[2:8]
    with committed() as session:
        assert session.scalar(select(func.count()).select_from(MappingRun)) == 1
        assert session.scalar(select(func.count()).select_from(BehaviorTechnique)) == 0
    assert state(committed, report_id) == "ready"


def test_a_report_with_nothing_to_map_is_published_without_a_model_call(
    committed: sessionmaker[Session], model, release
) -> None:
    report_id = publish(committed, model, document(limitations=["No technical content."]))
    assert len(model.calls) == 1  # the extraction
    with committed() as session:
        report = session.get(Report, report_id)
        assert (report.state, report.quality_score) == ("ready", 0.0)
        assert report.active_extraction_id is not None
        assert session.scalar(select(func.count()).select_from(MappingRun)) == 0
    assert jobs(committed, report_id)[2].run_metadata["model_id"] is None


def test_mapping_again_replaces_the_mappings_of_a_published_extraction(
    committed: sessionmaker[Session], model, release
) -> None:
    report_id = publish(committed, model, EVIDENCE, {"mappings": [mapping(1, "T1033")]})
    with committed() as session:
        extraction_id = session.get(Report, report_id).active_extraction_id
        queue.enqueue(
            session,
            kind=JobKind.TECHNIQUE_MAPPING,
            payload={"extraction_id": extraction_id, "attack_version": release},
            report_id=report_id,
        )
        session.commit()
    model.answers.append({"mappings": [mapping(1, "T1033"), mapping(2, "T1059")]})
    assert [run(committed), run(committed)] == [JobKind.TECHNIQUE_MAPPING, None]
    with committed() as session:
        first, second = session.scalars(select(MappingRun.id).order_by(MappingRun.id)).all()
        rows = session.execute(
            select(
                BehaviorTechnique.mapping_run_id,
                Technique.attack_id,
                BehaviorTechnique.is_active,
            )
            .join(Technique, Technique.id == BehaviorTechnique.technique_id)
            .order_by(BehaviorTechnique.id)
        ).all()
        assert rows == [(first, "T1033", False), (second, "T1033", True), (second, "T1059", True)]
        report = session.get(Report, report_id)
        assert (report.state, report.active_extraction_id) == ("ready", extraction_id)


def test_a_failed_mapping_leaves_the_report_unpublished(
    committed: sessionmaker[Session], model, release
) -> None:
    report_id, _ = add_report(committed, JobKind.EXTRACTION)
    # Refused twice in a row: the first refusal is asked again.
    model.answers += [EVIDENCE] + [PermanentFailure(FailureCode.MODEL_REFUSED)] * 2
    assert [run(committed) for _ in range(5)] == [*CHAIN[:3], CHAIN[2], None]
    mapping_job_row = jobs(committed, report_id)[-1]
    assert (mapping_job_row.state, mapping_job_row.attempts) == ("failed", 2)
    assert mapping_job_row.error.startswith("model_refused:")
    with committed() as session:
        report = session.get(Report, report_id)
        assert (report.state, report.active_extraction_id, report.quality_score) == (
            "failed",
            None,
            None,
        )


def test_a_refused_mapping_is_asked_for_once_more(
    committed: sessionmaker[Session], model, release
) -> None:
    report_id, _ = add_report(committed, JobKind.EXTRACTION)
    model.answers += [
        EVIDENCE,
        PermanentFailure(FailureCode.MODEL_REFUSED),
        {"mappings": [mapping(1, "T1033")]},
    ]
    assert [run(committed) for _ in range(3)] == CHAIN[:3]
    refused = jobs(committed, report_id)[-1]
    assert (refused.kind, refused.state, refused.attempts) == ("technique_mapping", "queued", 1)
    assert refused.error.startswith("model_refused:")
    assert state(committed, report_id) == "enriching"
    # Nothing of the refused run was kept; the second one is the whole job.
    assert [run(committed) for _ in CHAIN[2:]] == CHAIN[2:]
    with committed() as session:
        assert session.get(Report, report_id).state == "ready"
        assert session.scalars(select(MappingRun.id)).all() != []
        assert len(session.scalars(select(BehaviorTechnique.id)).all()) == 1


def test_evidence_that_was_not_mapped_is_not_published(
    committed: sessionmaker[Session], model, release
) -> None:
    report_id, _ = add_report(committed, JobKind.EXTRACTION)
    model.answers.append(EVIDENCE)
    assert [run(committed), run(committed)] == CHAIN[:2]
    with committed() as session:
        extraction_id = session.scalars(select(Extraction.id)).one()
        session.execute(Job.__table__.delete().where(Job.kind == JobKind.TECHNIQUE_MAPPING))
        queue.enqueue(
            session,
            kind=JobKind.QUALITY_SCORING,
            payload={"extraction_id": extraction_id},
            report_id=report_id,
        )
        session.commit()
    run(committed)
    assert jobs(committed, report_id)[-1].error.startswith("internal:")
    with committed() as session:
        assert session.get(Report, report_id).active_extraction_id is None


def test_an_older_extraction_does_not_replace_a_newer_one(
    committed: sessionmaker[Session], model, release
) -> None:
    report_id = publish(committed, model, document())
    with committed() as session:
        report = session.get(Report, report_id)
        older = report.active_extraction_id
        newer = Extraction(
            report_id=report_id,
            document=document(),
            prompt_version="extraction-1",
            schema_version="evidence-1",
            model_alias="extraction",
            model_id="provider/model-1",
        )
        session.add(newer)
        session.flush()
        report.active_extraction_id = newer.id
        queue.enqueue(
            session,
            kind=JobKind.QUALITY_SCORING,
            payload={"extraction_id": older},
            report_id=report_id,
        )
        session.commit()
        newer_id = newer.id
    run(committed)
    assert jobs(committed, report_id)[-1].error.startswith("internal:")
    with committed() as session:
        report = session.get(Report, report_id)
        # A failed job on a ready report leaves it serving what it had.
        assert (report.state, report.active_extraction_id) == ("ready", newer_id)


def test_the_score_is_full_when_every_part_is() -> None:
    total, breakdown = quality_job.score(
        details={"command_line": 30, "file_path": 4},
        supported_behaviors=40,
        inferred_behaviors=100,
        figures=9,
        cited_lines=90,
        text_lines=100,
    )
    assert total == 1.0
    assert all(part["score"] == 1.0 for part in breakdown["parts"].values())
    empty, _ = quality_job.score(
        details={},
        supported_behaviors=0,
        inferred_behaviors=12,
        figures=0,
        cited_lines=0,
        text_lines=0,
    )
    assert empty == 0.0


# Indexing

LONG = "\n".join(
    [
        "Preamble.",
        "",
        "# Initial access #",
        "## Phishing",
        "The actor sent a lure.",
        "",
        "````",
        "```",
        "# a comment, not a heading",
        "````",
        "",
        "## Execution",
        "",
        "x" * 30,
        "",
        "y" * 30,
        "z" * 30,
        "w" * 80,
        "",
    ]
)


def test_text_is_split_at_headings_and_long_sections_at_blank_lines(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(sections, "MAX_CHARACTERS", 70)
    found = [
        (section.heading, section.start_line, section.end_line, section.text)
        for section in sections.split(LONG)
    ]
    assert found == [
        (None, 1, 1, "Preamble."),
        # The heading above a sub-heading has no text of its own.
        (
            "Phishing",
            4,
            10,
            "The actor sent a lure.\n\n````\n```\n# a comment, not a heading\n````",
        ),
        ("Execution", 12, 14, "x" * 30),
        ("Execution", 16, 17, "y" * 30 + "\n" + "z" * 30),
        # A line longer than the limit is kept whole.
        ("Execution", 18, 18, "w" * 80),
    ]
    assert sections.split("\n\n") == []
    # Too many headings to be the outline of a report: cut by size alone.
    monkeypatch.setattr(sections, "MAX_SECTIONS", 3)
    assert [section.heading for section in sections.split(LONG)] == [None] * 5


def indexed(session: Session) -> list[tuple]:
    """Each embedding as (section ordinal, behavior ordinal, model, first number)."""
    return session.execute(
        select(ReportSection.ordinal, Behavior.ordinal, Embedding.model_id, Embedding.embedding)
        .outerjoin(ReportSection, ReportSection.id == Embedding.report_section_id)
        .outerjoin(Behavior, Behavior.id == Embedding.behavior_id)
        .order_by(ReportSection.ordinal, Behavior.ordinal)
    ).all()


def test_sections_and_behaviors_are_embedded(
    committed: sessionmaker[Session], model, release, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(index_job, "BATCH", 2)
    monkeypatch.setattr(index_job, "MAX_CHARACTERS", 30)
    markdown = "# Summary\nline 2\n\n# Details\n" + "\n".join(f"line {n}" for n in range(5, 11))
    report_id, _ = add_report(committed, JobKind.EXTRACTION, markdown=markdown)
    model.answers += [EVIDENCE, {"mappings": []}]
    assert [run(committed) for _ in CHAIN] == CHAIN
    assert state(committed, report_id) == "ready"

    first, second = model.embedded
    assert first == {
        "alias": get_settings().model_embedding,
        "texts": ["Summary\n\nline 2", "Details\n\nline 5\nline 6\nline 7\n"],
        "input_type": "search_document",
        "dimension": 1024,
        "timeout": index_job.CALL_SECONDS,
    }
    # Cut to what one request may carry; the stored statement is whole.
    assert second["texts"] == ["The actor listed its privilege", "The actor copied\na tool to dis"]
    with committed() as session:
        rows = session.execute(
            select(
                ReportSection.ordinal,
                ReportSection.heading,
                ReportSection.start_line,
                ReportSection.end_line,
                ReportSection.text,
            ).order_by(ReportSection.ordinal)
        ).all()
        assert rows == [
            (1, "Summary", 1, 2, "line 2"),
            (2, "Details", 4, 10, "\n".join(f"line {n}" for n in range(5, 11))),
        ]
        model_id = "openrouter/cohere/embed-5-fast"
        found = [
            (section, behavior, name, vector[0], chr(int(vector[1])))
            for section, behavior, name, vector in indexed(session)
        ]
        assert found == [
            (1, None, model_id, 15.0, "2"),
            (2, None, model_id, 30.0, "\n"),
            (None, 1, model_id, 30.0, "e"),
            (None, 2, model_id, 30.0, "s"),
        ]
        assert (
            session.scalar(
                select(func.count()).select_from(Embedding).where(Embedding.dimension != 1024)
            )
            == 0
        )
        hit = session.scalar(
            select(ReportSection.ordinal).where(
                ReportSection.search_vector.op("@@")(func.plainto_tsquery("english", "details"))
            )
        )
        assert hit == 2


def test_a_model_without_a_vector_index_is_not_used(
    committed: sessionmaker[Session], model, release
) -> None:
    model.embedding_models[:] = ["provider/unknown-embedder"]
    report_id, _ = add_report(committed, JobKind.EXTRACTION)
    model.answers.append(document())
    assert [run(committed) for _ in CHAIN[:7]] == CHAIN[:7]
    job = jobs(committed, report_id)[-1]
    assert (job.kind, job.state) == ("indexing", "failed")
    assert job.error.startswith("embedding_model_not_indexed:")
    assert job.run_metadata["model_id"] == "provider/unknown-embedder"
    with committed() as session:
        report = session.get(Report, report_id)
        assert (report.state, report.active_extraction_id) == ("failed", None)
        assert session.scalar(select(func.count()).select_from(ReportSection)) == 0


def test_a_report_embedded_by_two_models_is_indexed_again(
    committed: sessionmaker[Session], model, release, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(index_job, "BATCH", 1)
    model.embedding_models[:] = ["openrouter/cohere/embed-5-fast", "cohere.embed-v4:0"]
    report_id, _ = add_report(committed, JobKind.EXTRACTION)
    model.answers += [EVIDENCE, {"mappings": []}]
    assert [run(committed) for _ in CHAIN[:7]] == CHAIN[:7]
    job = jobs(committed, report_id)[-1]
    assert (job.state, job.error.split(":")[0]) == ("queued", "model_changed")
    with committed() as session:
        assert session.scalar(select(func.count()).select_from(Embedding)) == 0
    # From here on the alias answers with the second model alone.
    assert [run(committed) for _ in CHAIN[6:]] == CHAIN[6:]
    with committed() as session:
        assert {name for _, _, name, _ in indexed(session)} == {"cohere.embed-v4:0"}
        assert session.scalar(select(func.count()).select_from(Embedding)) == 3


def test_a_report_that_was_not_indexed_is_not_published(
    committed: sessionmaker[Session], model, release
) -> None:
    report_id, _ = add_report(committed, JobKind.EXTRACTION)
    model.answers.append(document())
    assert [run(committed) for _ in CHAIN[:6]] == CHAIN[:6]
    with committed() as session:
        extraction_id = session.scalars(select(Extraction.id)).one()
        session.execute(Job.__table__.delete().where(Job.kind == JobKind.INDEXING))
        queue.enqueue(
            session,
            kind=JobKind.QUALITY_SCORING,
            payload={"extraction_id": extraction_id},
            report_id=report_id,
        )
        session.commit()
    run(committed)
    assert jobs(committed, report_id)[-1].error.startswith("internal:")
    with committed() as session:
        assert session.get(Report, report_id).active_extraction_id is None


def test_extracting_again_indexes_the_new_behaviors_only(
    committed: sessionmaker[Session], model, release
) -> None:
    report_id = publish(committed, model, EVIDENCE, {"mappings": []})
    with committed() as session:
        report = session.get(Report, report_id)
        first = report.active_extraction_id
        section_id = session.scalars(select(ReportSection.id)).one()
        queue.enqueue(session, kind=JobKind.EXTRACTION, payload={}, report_id=report_id)
        session.commit()
    model.answers += [document(behaviors=[behavior(statement="The actor left.")]), {"mappings": []}]
    assert [run(committed) for _ in CHAIN[:7]] == CHAIN[:7]
    with committed() as session:
        # Indexed, not yet published: the first extraction is still served
        # and still has its embeddings.
        assert session.get(Report, report_id).active_extraction_id == first
        assert len(indexed(session)) == 4
    assert [run(committed) for _ in CHAIN[7:]] == CHAIN[7:]
    with committed() as session:
        report = session.get(Report, report_id)
        assert (report.state, report.active_extraction_id != first) == ("ready", True)
        assert session.scalars(select(ReportSection.id)).one() != section_id
        assert [
            (section, behavior, vector[0]) for section, behavior, _, vector in indexed(session)
        ] == [
            (1, None, float(len(TEXT))),
            (None, 1, 15.0),
        ]
        kept = session.scalars(
            select(Behavior.extraction_id).join(Embedding, Embedding.behavior_id == Behavior.id)
        ).all()
        assert kept == [report.active_extraction_id]


# Starting work again on a published report


def test_a_ready_report_is_extracted_again_on_request(
    client, keys, committed: sessionmaker[Session], model, release
) -> None:
    report_id = publish(committed, model, EVIDENCE, {"mappings": [mapping(1, "T1033")]})
    with committed() as session:
        first = session.get(Report, report_id).active_extraction_id
    path = f"/reports/{report_id}/analyses"
    assert client.post(path, headers=keys["submitter"]).status_code == 403
    assert client.post("/reports/999999/analyses", headers=keys["operator"]).status_code == 404
    queued = client.post(path, headers=keys["operator"])
    assert queued.status_code == 202, queued.text
    assert (queued.json()["kind"], queued.json()["state"]) == ("extraction", "queued")
    # One job at a time, and the report goes on serving what it has.
    for again in (path, f"/reports/{report_id}/mappings"):
        refused = client.post(again, headers=keys["operator"])
        assert (refused.status_code, refused.json()["error"]["code"]) == (409, "conflict")
    assert state(committed, report_id) == "ready"

    model.answers += [document(behaviors=[behavior(statement="The actor left.")]), {"mappings": []}]
    assert [run(committed) for _ in CHAIN[:2]] == CHAIN[:2]
    with committed() as session:
        report = session.get(Report, report_id)
        assert (report.state, report.active_extraction_id) == ("ready", first)
    assert [run(committed) for _ in CHAIN[2:]] == CHAIN[2:]
    with committed() as session:
        report = session.get(Report, report_id)
        assert (report.state, report.active_extraction_id > first) == ("ready", True)
        statements = session.scalars(
            select(Behavior.statement).where(Behavior.extraction_id == report.active_extraction_id)
        ).all()
        assert statements == ["The actor left."]
        (row,) = session.scalars(select(AuditLog).where(AuditLog.action == "report.analyze"))
        assert (row.target_id, row.detail) == (report_id, {"job_id": queued.json()["id"]})


def test_a_failed_extraction_leaves_a_ready_report_as_it_was(
    client, keys, committed: sessionmaker[Session], model, release
) -> None:
    report_id = publish(committed, model, EVIDENCE, {"mappings": []})
    with committed() as session:
        first = session.get(Report, report_id).active_extraction_id
    assert (
        client.post(f"/reports/{report_id}/analyses", headers=keys["operator"]).status_code == 202
    )
    # Refused twice: the first refusal is asked again.
    model.answers += [PermanentFailure(FailureCode.MODEL_REFUSED)] * 2
    assert [run(committed), run(committed)] == [JobKind.EXTRACTION] * 2
    with committed() as session:
        report = session.get(Report, report_id)
        assert (report.state, report.active_extraction_id) == ("ready", first)
    assert jobs(committed, report_id)[-1].state == "failed"


def test_a_ready_report_is_mapped_again_on_request(
    client, keys, committed: sessionmaker[Session], model, release
) -> None:
    report_id = publish(committed, model, EVIDENCE, {"mappings": [mapping(1, "T1033")]})
    waiting, _ = add_report(committed, JobKind.EXTRACTION)
    refused = client.post(f"/reports/{waiting}/mappings", headers=keys["operator"])
    assert (refused.status_code, refused.json()["error"]["code"]) == (409, "conflict")
    path = f"/reports/{report_id}/mappings"
    assert client.post(path, headers=keys["submitter"]).status_code == 403
    queued = client.post(path, headers=keys["operator"])
    assert queued.status_code == 202, queued.text
    assert queued.json()["kind"] == "technique_mapping"
    with committed() as session:
        extraction_id = session.get(Report, report_id).active_extraction_id
        assert session.get(Job, queued.json()["id"]).payload == {
            "extraction_id": extraction_id,
            "attack_version": release,
        }
    model.answers.append({"mappings": [mapping(2, "T1059")]})
    with committed() as session:
        # The other report's extraction is older in the queue; leave it be.
        session.execute(Job.__table__.delete().where(Job.report_id == waiting))
        session.commit()
    assert [run(committed), run(committed)] == [JobKind.TECHNIQUE_MAPPING, None]
    with committed() as session:
        rows = session.execute(
            select(Technique.attack_id, BehaviorTechnique.is_active)
            .join(Technique, Technique.id == BehaviorTechnique.technique_id)
            .order_by(BehaviorTechnique.id)
        ).all()
        assert [tuple(row) for row in rows] == [("T1033", False), ("T1059", True)]
        report = session.get(Report, report_id)
        assert (report.state, report.active_extraction_id) == ("ready", extraction_id)
        assert session.scalars(
            select(AuditLog.action).where(AuditLog.action == "report.map")
        ).all() == ["report.map"]

    with committed() as session:
        session.query(AttackVersion).update({"is_current": False})
        session.commit()
    for action in ("mappings", "analyses"):
        refused = client.post(f"/reports/{report_id}/{action}", headers=keys["operator"])
        assert (refused.status_code, refused.json()["error"]["code"]) == (409, "conflict")


# The embedding backfill


def backfill(client, keys) -> dict:
    response = client.post("/embeddings/backfills", headers=keys["operator"])
    assert response.status_code == 202, response.text
    return response.json()


def backfill_jobs(committed: sessionmaker[Session]) -> list[Job]:
    with committed() as session:
        return list(
            session.scalars(
                select(Job).where(Job.kind == JobKind.EMBEDDING_BACKFILL).order_by(Job.id)
            )
        )


def test_retrying_a_backfill_waits_for_the_other_backfill_to_end(
    client, keys, committed: sessionmaker[Session]
) -> None:
    with committed() as session:
        old = queue.enqueue(
            session, kind=JobKind.EMBEDDING_BACKFILL, payload={"after_report_id": 42}
        )
        session.commit()
    headers = keys["operator"]
    assert client.post(f"/jobs/{old.id}/cancel", headers=headers).status_code == 200
    other = backfill(client, keys)
    retry = f"/jobs/{old.id}/retry"
    assert client.post(retry, headers=headers).status_code == 409
    with committed() as session:
        queue.claim(session, worker="test", kinds=[JobKind.EMBEDDING_BACKFILL])
        session.commit()
    assert client.post(retry, headers=headers).status_code == 409
    assert client.post(f"/jobs/{other['id']}/cancel", headers=headers).status_code == 200
    assert client.post(retry, headers=headers).status_code == 202
    assert client.post("/embeddings/backfills", headers=headers).status_code == 409
    first, second, resumed = backfill_jobs(committed)
    assert (first.state, second.state, resumed.state) == ("cancelled", "cancelled", "queued")
    assert resumed.payload == old.payload


def test_a_report_published_without_an_index_is_backfilled(
    client, keys, committed: sessionmaker[Session], model, release
) -> None:
    report_id = publish(committed, model, EVIDENCE, {"mappings": []})
    with committed() as session:
        # As a report published before indexing existed.
        session.query(ReportSection).delete()
        session.query(Embedding).delete()
        session.commit()
    model.embedded.clear()
    assert client.post("/embeddings/backfills", headers=keys["submitter"]).status_code == 403
    job = backfill(client, keys)
    assert (job["kind"], job["report_id"], job["state"]) == ("embedding_backfill", None, "queued")
    refused = client.post("/embeddings/backfills", headers=keys["operator"])
    assert (refused.status_code, refused.json()["error"]["code"]) == (409, "conflict")

    assert [run(committed), run(committed)] == [JobKind.EMBEDDING_BACKFILL, None]
    model_id = "openrouter/cohere/embed-5-fast"
    with committed() as session:
        assert [(section, behavior, name) for section, behavior, name, _ in indexed(session)] == [
            (1, None, model_id),
            (None, 1, model_id),
            (None, 2, model_id),
        ]
        section = session.scalars(select(ReportSection)).one()
        assert (section.report_id, section.start_line, section.end_line) == (report_id, 1, 10)
    (done,) = backfill_jobs(committed)
    assert (done.state, done.run_metadata) == (
        "succeeded",
        {
            "model_alias": get_settings().model_embedding,
            "model_id": model_id,
            "reports": 1,
            "requests": 2,
            "input_tokens": 14,
            "filled": 1,
            "skipped": 0,
            "vectors": 3,
        },
    )
    assert model.embedded[0]["texts"] == ["probe"]

    # Nothing is missing now: only the model is asked which one it is.
    model.embedded.clear()
    backfill(client, keys)
    assert run(committed) == JobKind.EMBEDDING_BACKFILL
    assert len(model.embedded) == 1
    assert backfill_jobs(committed)[-1].run_metadata["vectors"] == 0

    # Another model: its vectors are added beside the first one's.
    model.embedding_models = ["cohere.embed-v4:0"]
    backfill(client, keys)
    assert run(committed) == JobKind.EMBEDDING_BACKFILL
    with committed() as session:
        names = [name for _, _, name, _ in indexed(session)]
        assert sorted(names) == ["cohere.embed-v4:0"] * 3 + [model_id] * 3
        assert session.scalar(select(func.count()).select_from(ReportSection)) == 1

    # A model with no vector index is refused before anything is stored.
    model.embedding_models = ["provider/unknown"]
    backfill(client, keys)
    assert run(committed) == JobKind.EMBEDDING_BACKFILL
    failed = backfill_jobs(committed)[-1]
    assert (failed.state, failed.error.split(":")[0]) == ("failed", "embedding_model_not_indexed")


def test_a_backfill_covers_the_corpus_in_several_jobs(
    client, keys, committed: sessionmaker[Session], model, release, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(backfill_job, "REPORTS_PER_JOB", 1)
    first = publish(committed, model, EVIDENCE, {"mappings": []})
    second = publish(committed, model, document(), {"mappings": []})
    # Not published: no job touches it.
    add_report(committed, JobKind.EXTRACTION)
    with committed() as session:
        session.execute(Job.__table__.delete().where(Job.state == "queued"))
        session.query(Embedding).delete()
        session.commit()
    backfill(client, keys)
    assert [run(committed) for _ in range(4)] == [JobKind.EMBEDDING_BACKFILL] * 3 + [None]
    done = backfill_jobs(committed)
    assert [job.payload["after_report_id"] for job in done] == [0, first, second]
    assert [job.run_metadata["reports"] for job in done] == [1, 1, 0]
    assert {job.created_by_key_prefix for job in done} == {done[0].created_by_key_prefix}
    with committed() as session:
        # A section each, and the first report's two behaviors.
        assert session.scalar(select(func.count()).select_from(Embedding)) == 4
