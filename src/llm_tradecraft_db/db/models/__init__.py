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
    BehaviorProcedure,
    BehaviorTechnique,
    BehaviorTool,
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

__all__ = [
    "Action",
    "ApiKey",
    "AttackVersion",
    "AuditLog",
    "Behavior",
    "BehaviorProcedure",
    "BehaviorSource",
    "BehaviorTag",
    "BehaviorTechnique",
    "BehaviorTool",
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
    "TechnicalDetail",
    "Technique",
    "TriageScope",
]
