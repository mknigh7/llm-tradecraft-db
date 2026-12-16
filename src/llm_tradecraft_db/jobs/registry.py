"""The handlers the worker runs. A kind with no entry here is never claimed."""

from llm_tradecraft_db.attack import job as attack_import
from llm_tradecraft_db.attack import remap as attack_remap
from llm_tradecraft_db.briefs import job as brief_job
from llm_tradecraft_db.db.enums import JobKind
from llm_tradecraft_db.enrich import (
    attribution_job,
    backfill_job,
    extraction_job,
    figure_job,
    index_job,
    mapping_job,
    normalize_job,
    quality_job,
    resolution_job,
    targeting_job,
)
from llm_tradecraft_db.feeds import poll_job, triage_job
from llm_tradecraft_db.ingest import capture
from llm_tradecraft_db.ingest import job as ingest
from llm_tradecraft_db.jobs.handlers import Registry
from llm_tradecraft_db.names import job as name_job

HANDLERS: Registry = {
    JobKind.ATTACK_IMPORT: attack_import.HANDLER,
    JobKind.ATTACK_REMAP: attack_remap.HANDLER,
    JobKind.EMBEDDING_BACKFILL: backfill_job.HANDLER,
    JobKind.BRIEF_DRAFT: brief_job.HANDLER,
    JobKind.INGEST: ingest.HANDLER,
    JobKind.FIGURE_CAPTURE: capture.HANDLER,
    JobKind.FIGURE_ENRICHMENT: figure_job.HANDLER,
    JobKind.EXTRACTION: extraction_job.HANDLER,
    JobKind.NORMALIZATION: normalize_job.HANDLER,
    JobKind.TECHNIQUE_MAPPING: mapping_job.HANDLER,
    JobKind.ATTRIBUTION: attribution_job.HANDLER,
    JobKind.TARGETING: targeting_job.HANDLER,
    JobKind.ENTITY_RESOLUTION: resolution_job.HANDLER,
    JobKind.INDEXING: index_job.HANDLER,
    JobKind.QUALITY_SCORING: quality_job.HANDLER,
    JobKind.FEED_POLL: poll_job.HANDLER,
    JobKind.FEED_TRIAGE: triage_job.HANDLER,
    JobKind.NAME_DECISION: name_job.HANDLER,
}
