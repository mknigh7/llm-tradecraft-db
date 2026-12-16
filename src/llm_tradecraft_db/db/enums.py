"""Controlled vocabularies stored as text columns with CHECK constraints.

Adding a value needs a migration that replaces the matching constraint.
"""

from enum import StrEnum


class ReportState(StrEnum):
    """Where a report sits in the pipeline of design section 6.1.

    Each state is a point where the report waits on a distinct actor: a job
    or an operator. Which automated stage is running is tracked by the job.
    """

    INGESTING = "ingesting"  # download, snapshot, convert to Markdown
    AWAITING_REVIEW = "awaiting_review"  # operator edits the draft, then confirms
    CAPTURING_FIGURES = "capturing_figures"  # discover, download, normalize
    AWAITING_FIGURE_SELECTION = "awaiting_figure_selection"
    ENRICHING = "enriching"  # figure enrichment through publication
    READY = "ready"
    FAILED = "failed"  # a stage failed; the report's latest job says which


class JobKind(StrEnum):
    INGEST = "ingest"
    FIGURE_CAPTURE = "figure_capture"
    FIGURE_ENRICHMENT = "figure_enrichment"
    EXTRACTION = "extraction"
    NORMALIZATION = "normalization"
    TECHNIQUE_MAPPING = "technique_mapping"
    ENTITY_RESOLUTION = "entity_resolution"
    QUALITY_SCORING = "quality_scoring"
    INDEXING = "indexing"
    DUPLICATE_DETECTION = "duplicate_detection"
    BRIEF_DRAFT = "brief_draft"
    EMBEDDING_BACKFILL = "embedding_backfill"
    ATTACK_IMPORT = "attack_import"
    ATTACK_REMAP = "attack_remap"
    FEED_POLL = "feed_poll"
    FEED_TRIAGE = "feed_triage"
    NAME_DECISION = "name_decision"
    ATTRIBUTION = "attribution"
    TARGETING = "targeting"


class JobState(StrEnum):
    QUEUED = "queued"
    RUNNING = "running"
    SUCCEEDED = "succeeded"
    FAILED = "failed"
    CANCELLED = "cancelled"


class FigureRelevance(StrEnum):
    UNDECIDED = "undecided"
    RELEVANT = "relevant"
    IRRELEVANT = "irrelevant"


class RelevanceSource(StrEnum):
    HEURISTIC = "heuristic"
    MODEL = "model"
    OPERATOR = "operator"


class ApiKeyRole(StrEnum):
    READER = "reader"
    SUBMITTER = "submitter"
    OPERATOR = "operator"


class BehaviorClassification(StrEnum):
    REPORT_SUPPORTED = "report_supported"
    INFERRED = "inferred"


class Confidence(StrEnum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"


class TechnicalDetailKind(StrEnum):
    COMMAND_LINE = "command_line"
    FILE_PATH = "file_path"
    REGISTRY_KEY = "registry_key"
    LOLBIN = "lolbin"
    SERVICE_NAME = "service_name"
    SCHEDULED_TASK = "scheduled_task"
    SCRIPT = "script"
    API_CALL = "api_call"
    NAMED_PIPE = "named_pipe"
    MUTEX = "mutex"
    OTHER = "other"


class EntityKind(StrEnum):
    ACTOR = "actor"
    TOOL = "tool"
    MALWARE = "malware"


class TargetKind(StrEnum):
    """What a report says was attacked (`llm_tradecraft_db.targets`)."""

    SECTOR = "sector"
    COUNTRY = "country"
    REGION = "region"


# A report calls a tool what ATT&CK lists as malware, so the two are one
# set of names where a name is matched to an entity. An actor is neither.
SOFTWARE = frozenset({EntityKind.TOOL, EntityKind.MALWARE})


def kinds_for(kind: str) -> list[str]:
    """The kinds of entity a name taken as this kind may be resolved to:
    its own first, then, for software, the other."""
    return [kind, *sorted(other for other in SOFTWARE if kind in SOFTWARE and other != kind)]


class MentionStatus(StrEnum):
    UNRESOLVED = "unresolved"
    RESOLVED = "resolved"
    REJECTED = "rejected"


class ToolKind(StrEnum):
    OPEN_SOURCE = "open_source"
    COMMERCIAL = "commercial"
    CUSTOM = "custom"
    LOLBIN = "lolbin"


class EntitySource(StrEnum):
    """Who maintains an entity's name and description."""

    ATTACK = "attack"  # created by an ATT&CK import, which keeps it up to date
    OPERATOR = "operator"  # created by an operator; imports do not change it
    MODEL = "model"  # created from a model's answer about a name; imports do not change it


class AliasSource(StrEnum):
    ATTACK = "attack"  # seeded from ATT&CK groups and software
    OPERATOR = "operator"
    MODEL = "model"  # the own name of an entity a model's answer created


# Sources of an entity that an ATT&CK import leaves alone. An alias has the
# same two, by the same names.
ENTITY_SOURCES_OURS = (EntitySource.OPERATOR, EntitySource.MODEL)


class MappingRunKind(StrEnum):
    MODEL = "model"  # the technique mapping pass
    UPGRADE_REMAP = "upgrade_remap"  # follows revoked-by links after an ATT&CK upgrade


class ReviewReason(StrEnum):
    """Why an ATT&CK upgrade flagged a mapping for an operator."""

    DEPRECATED = "deprecated"  # the release deprecates the technique
    REVOKED = "revoked"  # revoked, and nothing usable replaces it
    MERGED = "merged"  # several mappings of the behavior became this one
    LEFT_BEHIND = "left_behind"  # the release has no technique with the ID


class MappingClassification(StrEnum):
    SUPPORTED = "supported"
    INFERRED = "inferred"


class CampaignStatus(StrEnum):
    PLANNED = "planned"
    ACTIVE = "active"
    COMPLETED = "completed"
    CANCELLED = "cancelled"


class FeedKind(StrEnum):
    PRIMARY = "primary"  # a publisher's own research
    AGGREGATOR = "aggregator"  # news that summarizes others' research


class FeedItemState(StrEnum):
    """Where one entry of a feed stands (design 6.12)."""

    NEW = "new"  # waits for a triage job
    TRIAGING = "triaging"  # a triage job has it
    INGESTED = "ingested"  # it created a report
    # Judged and left out; no report. Out of scope, or it needed a review
    # while the review queue was off.
    OUT_OF_SCOPE = "out_of_scope"
    DUPLICATE = "duplicate"  # its article is a report already
    SKIPPED = "skipped"  # older than a new feed's backfill limit, or over a poll's limit
    FAILED = "failed"  # its triage job failed or was cancelled


class FeedDecision(StrEnum):
    """What was decided about a feed item, and by whom."""

    AUTO = "auto"  # confirmed with no human step
    REVIEW = "review"  # a report that waits for an operator
    REJECT = "reject"  # left out: out of scope, or nothing waits for review
    OPERATOR = "operator"  # an operator made a report of it


class ReviewMode(StrEnum):
    """Who confirms a report's draft and chooses its figures."""

    OPERATOR = "operator"
    AUTOMATIC = "automatic"
