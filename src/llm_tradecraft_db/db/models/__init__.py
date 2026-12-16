"""All ORM models. Importing this package registers every table on `Base.metadata`."""

from llm_tradecraft_db.db.models.auth import ApiKey, AuditLog
from llm_tradecraft_db.db.models.curation import (
    BehaviorTag,
    Brief,
    BriefBehavior,
    BriefSource,
    BriefTag,
    CampaignBehavior,
    CampaignReport,
    Cluster,
    EmulationCampaign,
    FigureTag,
    ReportTag,
    Tag,
)
from llm_tradecraft_db.db.models.evidence import (
    Behavior,
    BehaviorSource,
    EntityMention,
    Extraction,
    TechnicalDetail,
)
from llm_tradecraft_db.db.models.feeds import Feed, FeedItem, TriageScope
from llm_tradecraft_db.db.models.intake import Blob, Figure, Job, Report, RequestReceipt
from llm_tradecraft_db.db.models.mapping import (
    AttributionRun,
    BehaviorMention,
    BehaviorProcedure,
    BehaviorTechnique,
    MappingRun,
    ReportEntity,
)
from llm_tradecraft_db.db.models.names import NamesPolicy, RejectedName
from llm_tradecraft_db.db.models.reference import (
    Action,
    AttackVersion,
    Entity,
    EntityAlias,
    Procedure,
    ProcedureAction,
    Technique,
)
from llm_tradecraft_db.db.models.search import Embedding, EmbeddingModel, ReportSection
from llm_tradecraft_db.db.models.targeting import Target, TargetingRun, TargetMention

__all__ = [
    "Action",
    "ApiKey",
    "AttackVersion",
    "AttributionRun",
    "AuditLog",
    "Behavior",
    "BehaviorMention",
    "BehaviorProcedure",
    "BehaviorSource",
    "BehaviorTag",
    "BehaviorTechnique",
    "Blob",
    "Brief",
    "BriefBehavior",
    "BriefSource",
    "BriefTag",
    "CampaignBehavior",
    "CampaignReport",
    "Cluster",
    "Embedding",
    "EmbeddingModel",
    "EmulationCampaign",
    "Entity",
    "EntityAlias",
    "EntityMention",
    "Extraction",
    "Feed",
    "FeedItem",
    "Figure",
    "FigureTag",
    "Job",
    "MappingRun",
    "NamesPolicy",
    "Procedure",
    "ProcedureAction",
    "RejectedName",
    "Report",
    "ReportEntity",
    "ReportSection",
    "ReportTag",
    "RequestReceipt",
    "Tag",
    "Target",
    "TargetMention",
    "TargetingRun",
    "TechnicalDetail",
    "Technique",
    "TriageScope",
]
