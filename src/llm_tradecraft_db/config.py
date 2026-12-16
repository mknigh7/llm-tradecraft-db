from functools import lru_cache

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

from llm_tradecraft_db.db.enums import Confidence


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = (
        "postgresql+psycopg://llm_tradecraft:llm_tradecraft@localhost:5432/llm_tradecraft"
    )

    # The password of the role the API, the worker and the scheduler
    # connect as in compose.yaml (db/roles.py). `llm-tradecraft-admin db
    # app-role` gives the role this password, and Compose puts it in their
    # address, so both read it from .env.
    app_database_password: str = "llm_tradecraft_app"

    # API connection pool (design 8.4). A request that waits longer than the
    # timeout for a connection is answered with the `unavailable` error.
    api_db_pool_size: int = 10
    api_db_max_overflow: int = 10
    api_db_pool_timeout_seconds: float = 5.0

    # Rate limits (design 10.1), each a count per window.
    rate_limit_requests: int = 300
    rate_limit_window_seconds: float = 60.0
    failed_auth_limit: int = 10
    failed_auth_window_seconds: float = 300.0

    # Request bodies (design 6.10). An upload is read in pieces and refused
    # once it passes the blob limit; every other body on the report
    # endpoints is refused past the smaller one, before it is parsed.
    request_body_max_bytes: int = 4 * 1024 * 1024
    upload_max_bytes: int = 100 * 1024 * 1024
    upload_concurrency: int = 2
    upload_idle_seconds: float = 30.0
    upload_total_seconds: float = 600.0

    # Job worker (design 6.9). A running job whose heartbeat is older than
    # the lease may be taken over, so the lease is several heartbeats long.
    worker_poll_seconds: float = 2.0
    worker_tick_seconds: float = 0.5
    worker_heartbeat_seconds: float = 15.0
    worker_lease_seconds: float = 90.0
    # A heartbeat that takes longer than this is abandoned and tried again
    # at the next interval. Longer than the lock timeout below.
    worker_heartbeat_timeout_seconds: float = 10.0
    # How long a job gets to finish when the worker is told to stop.
    worker_stop_grace_seconds: float = 30.0
    # How long the worker waits for a row lock before trying again later.
    worker_lock_timeout_seconds: float = 5.0
    # A retry waits the base time, doubled for each attempt made, up to the
    # cap. A wait a provider asks for is honored up to its own maximum.
    job_retry_base_seconds: float = 30.0
    job_retry_cap_seconds: float = 900.0
    job_retry_max_requested_seconds: float = 3600.0

    # Model calls (design 6.7). Every model is an alias on the LiteLLM
    # proxy; the proxy holds the provider's credentials.
    litellm_base_url: str = "http://localhost:4000"
    litellm_api_key: SecretStr = SecretStr("")
    model_extraction: str = "extraction"
    model_figure: str = "figure"
    model_mapping: str = "mapping"
    # Reads what extraction reads. Left out: the extraction alias.
    model_attribution: str | None = None
    # Reads the report for who was attacked. Left out: the extraction alias.
    model_targeting: str | None = None
    model_embedding: str = "embedding"
    # Whether an embedding request says what the text is for, a stored
    # document or a query. Cohere's models use it. Switch it off for a
    # backend that refuses a request that carries it (design 7.1a).
    embedding_input_type: bool = True
    model_brief: str = "brief"
    # Search (design 7.2, 7.3). Reports scoring below the minimum are left
    # out unless the caller lowers it. A query that cannot be embedded in
    # time is answered from matching words alone.
    search_min_quality: float = 0.3
    search_embedding_timeout_seconds: float = 10.0
    # The most a model may write in one answer, reasoning included.
    model_max_output_tokens: int = 32_000
    # A report whose numbered text is longer than this is not extracted.
    extraction_max_input_characters: int = 600_000

    # Feed intake (design 6.12). While `feeds_enabled` is off, the tick
    # queues nothing and opens no database connection.
    feeds_enabled: bool = False
    feed_max_bytes: int = 5 * 1024 * 1024
    # Of the entries a later poll finds new, how many are judged; and how
    # many triage jobs are made in 24 hours and are queued or running at once.
    feed_max_new_items_per_poll: int = 20
    feed_triage_daily_limit: int = 50
    feed_triage_max_in_flight: int = 4
    model_triage: str = "triage"
    # An article is cut to this length before the model judges it.
    triage_max_input_characters: int = 60_000
    # Automatic confirmation: the switch for all feeds, the least confidence
    # a verdict needs, and the least text an article needs.
    feed_auto_confirm: bool = True
    feed_auto_confirm_min_confidence: Confidence = Confidence.HIGH
    feed_auto_min_markdown_characters: int = 2_000
    # Figures of an automatically confirmed report: one smaller than this on
    # a side is left out, and a report with more than the maximum waits for
    # an operator's selection.
    feed_auto_figure_min_side: int = 200
    feed_auto_max_figures: int = 30
    # Whether an article that is not confirmed automatically becomes a report
    # that waits for an operator. If not, it is left out: no report is made.
    feed_review_queue: bool = True
    # How many checks of a feed's address (`POST /feeds/check`) the API
    # runs at once. Each holds one of its threads while the feed is fetched.
    feed_check_concurrency: int = 2

    # Names decided by a model (design 6.4). While off, no job asks a
    # model what a name is; a name waits for an operator unless an alias or
    # the list of names that are never an entity decides it.
    name_decisions_enabled: bool = False
    model_names: str = "triage"
    # How many names of one report a job asks about. The rest are asked
    # about by the next job (`llm-tradecraft-admin names decide`).
    name_max_per_job: int = Field(default=40, ge=1)
    # While off, what a model answers is kept on the name as a suggestion
    # and the name waits for an operator. While on, an answer the model was
    # sure of is applied where the rules allow it (`names/decide.py`):
    # the name is resolved to an entity, made an entity, or rejected.
    name_auto_decide: bool = False
    # How many entities one job makes for its report. The answers left
    # over are applied by the next job.
    name_max_new_per_report: int = Field(default=15, ge=1)


@lru_cache
def get_settings() -> Settings:
    return Settings()
