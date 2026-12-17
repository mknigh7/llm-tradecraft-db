# llm-tradecraft-db: design

The design of an LLM-enhanced system that ingests, enriches, stores, and
serves cyber threat intelligence (CTI) for adversary emulation. This is a
living document: it describes the system as built, and says where a part
is designed and not built. Undecided points, when any exist, are marked
**Open** in place and listed in section 11. Section 12 is the log of
decisions in the order they were made, and section 13 lists what was put
off. What is missing or limited in use is in
[known-limitations.md](known-limitations.md).

---

## 1. Purpose

Adversary emulation teams consume threat reports to decide what to emulate
and how to emulate it accurately. Today that work is manual: find the report,
read it, pull out the behaviors, translate them into actions. This system
turns reports into a searchable, enriched, structured corpus so that:

- **Claude Code** can search for and retrieve enriched reports and evidence
  instead of fetching and parsing raw reports itself.
- **Operators** can upload, review, tag, and manage the report inventory.
- **Automation** can submit new reports by API as they are published.
- **Downstream tools** (gap analysis, detection validation, risk metrics) can
  pull structured TTP data without re-parsing prose.

The guiding idea is **high on the pyramid of pain**: we care about behaviors,
procedures, and tools, not indicators.

## 2. Scope

### 2.1 In scope

| Capability | Notes |
| --- | --- |
| Ingest by URL or file | Section 6 |
| Feed intake | RSS and Atom feeds are polled in code, a model judges each article against an editable scope, and in-scope articles become reports (section 6.12) |
| Human review of converted text | Confirmation freezes the text; citations are stable |
| Figure capture and description | Decide which images matter; store image plus transcription/description |
| Behavior and TTP extraction | Validated, source-cited evidence (behaviors, ATT&CK mappings, procedures) |
| Technical detail extraction | Command lines, paths, registry keys, LOLBins, privilege, platform |
| Entity extraction and normalization | Actors, tools, malware families, with alias resolution |
| Tagging | Free-form and controlled labels on reports, behaviors, and figures |
| Campaign linking | Link reports and behaviors to our emulation campaigns (section 5.3) |
| Hybrid search | Full-text plus vector, fused, with metadata filters |
| Search-then-fetch API | Compact search hits, then full enriched report by ID |
| Corpus question answering | API shaped so an LLM can ask questions across reports |
| Duplicate detection and clusters | Exact duplicates by content hash; operator-managed clusters with notes (section 6.5) |
| Report quality scoring | How much reproducible technical detail a report contains |
| Emulation brief drafting | Given a campaign's linked reports, draft a campaign outline (section 9) |
| Inventory management | Browse, edit metadata, delete |

### 2.2 Enabled but external

These are valuable, but they belong in a separate tool or an LLM session that
consumes this system's API. Our job is to make the required data trivially
available.

- **Coverage gap matrix.** Observed TTPs crossed against the existing
  Mandiant Security Validation (MSV) action library. We expose per-report
  technique and procedure mappings with dates, publishers, and cluster
  membership; counting, weighting, and correlation happen elsewhere.
- **Closing the loop with detection.** Validation outcomes against TTPs. We
  expose which techniques and procedures were observed and where; the
  detection side supplies "not detected".
- **TTP frequency and trend metrics.** Weighted counts and trends are
  deferred from the first version (see section 13). A plain count of
  techniques by reports exists (`POST /search/techniques`, section 8.1b).
  The relational model keeps the inputs so a later version or an external
  tool can compute the rest.

### 2.3 Not in scope

- Specific indicators of compromise (hashes, IPs, domains). Low on the
  pyramid of pain and well served by existing platforms.
- Re-creating OpenCTI, MISP, or another full-featured threat intelligence
  platform. We borrow the STIX 2.1 vocabulary; we do not implement the
  platform.
- Executing emulations. This system informs emulation; it does not run it.

## 3. Users and usage patterns

### 3.1 Claude Code (primary consumer)

Used through a skill and a CLI. Pattern is **search, then fetch**:

1. Search with natural language and/or filters. Get back compact hits: report
   ID, title, publisher, date, actors, techniques, quality score, snippet.
2. Fetch one or more reports by ID. Get the full enriched Markdown with figure
   descriptions inlined at their original positions, plus the structured
   extraction.

Reports are a few thousand to fifty thousand tokens. Modern context windows
read a whole report comfortably, so we do not chunk reports for the consumer.
Chunking exists only inside the search index.

### 3.2 Operators

Web frontend. Upload, review and confirm converted text, select figures,
tag, edit metadata, merge or split duplicate clusters, delete.

### 3.3 Automation

Submits reports by API. Carries an idempotency key. A report submitted
this way never bypasses human review.

Feed intake (section 6.12) is the service's own automation and the one
exception: an article of a feed that allows it, which
a model judges in scope with high confidence and which passes the other
conditions of section 6.12, is confirmed and has its figures chosen with
no human step. An article judged out of scope becomes no report.
Everything else from a feed waits in review like any report, and an
operator can turn automatic confirmation off for one feed or for all.

## 4. Storage approach

### 4.1 Decision

**PostgreSQL only, with a relational core and hybrid search.** No separate
graph database and no separate vector store unless and until a traversal or
scale problem appears that SQL cannot handle.

Reasoning:

- Plain chunk-and-embed retrieval (classic RAG) is good at fuzzy prose
  retrieval and bad at counting, filtering, exact-match on IDs and tool names,
  and relationships. Most of our use cases are the latter.
- A dedicated graph database is good at relationships and traversal but adds
  schema design cost, entity resolution cost, compounding extraction noise,
  and a second system to operate. A property graph expressed as tables and
  join tables covers our relationship needs.
- The ingestion pipeline already produces structured, validated extractions.
  The right move is to index those, not to rediscover them with embeddings.

### 4.2 Components

| Layer | Technology | Purpose |
| --- | --- | --- |
| Relational core | PostgreSQL tables and join tables | Entities, relationships, provenance |
| Full-text search | `tsvector` / `tsquery` (BM25-style ranking) | Technique IDs, tool names, command fragments, exact-ish matching |
| Vector search | `pgvector` | Semantic matches when the report uses different words |
| Fusion | Reciprocal rank fusion in the query layer | Combine the two rankings; apply metadata filters |
| Documents | JSONB columns | Extraction output, run metadata, figure manifests |
| Blobs | `bytea` in a dedicated content-addressed table (section 4.4) | Original bytes, figure images |

### 4.3 Vocabulary

Entity types and relationship names borrow from **STIX 2.1** so that exports
and integrations are straightforward:

| Our entity | STIX object |
| --- | --- |
| Report | `report` |
| Actor | `intrusion-set` (with `threat-actor` where distinguished) |
| Campaign (adversary's) | `campaign` |
| Tool | `tool` |
| Malware family | `malware` |
| Technique | `attack-pattern` |
| Behavior | `observed-data` / `sighting`, loosely |
| Relationships | `uses`, `attributed-to`, `targets`, `indicates`, `derived-from` |

We do not store STIX documents natively. We store relational rows and can
emit STIX on export.

### 4.4 Blob storage

**Decided:** binary payloads live in PostgreSQL as `bytea`, in a dedicated
`blob` table keyed by SHA-256. Report and figure rows reference blobs by
hash; they do not hold bytes inline.

What counts as a blob: original report bytes (capped at 100 MiB by intake,
typically 1 to 10 MB), figure originals, the WebP copies made of them, and
optionally HTML snapshots of URL reports for later re-conversion. Text of
every kind stays in ordinary columns.

Why this and not object storage:

- Deployment is a single host running Docker Compose. One system to run and
  back up beats two.
- Expected volume is at most 75 to 100 reports per month with no backfill.
  That is on the order of 5 to 10 GB per year including figures. Postgres is
  comfortable there for many years.
- No consumer reads blobs except through the API, so presigned URLs are not
  needed.
- No requirement to purge deleted reports from backups, so blobs mixed into
  the database dump are acceptable.
- Writes are transactional: the blob and the row that references it commit
  together.
- Deletion is transactional too: deleting a report or figure removes its
  reference, then deletes the blob in the same transaction if no other
  reference remains. Shared blobs survive while any reference exists. No
  orphan sweep is needed.

Design details:

- `blob(hash PK, bytes, size, mime_type, encoding, created_at)`. Content addressing
  gives deduplication for free: the same bytes uploaded twice are stored
  once, and `report.content_hash` doubles as the blob reference.
- Separating blobs from the `report` and `figure` tables keeps those tables
  small and keeps list and search queries off TOAST storage.
- Blob columns are loaded lazily and never selected by default.
- Bytes that shrink are stored compressed (`encoding` is `zstd`, level 9;
  otherwise `identity`). The store tries everything that is not an image
  and is at least 1 KiB, and keeps the compressed form when it is at most
  nine tenths of the original: a page of HTML comes to about a seventh, a
  PDF mostly stays as it is. `hash` and `size` are those of the bytes as
  given, and those are the bytes every reader gets, so compression is the
  store's own business. The column's storage stays `EXTERNAL`: PostgreSQL
  compresses nothing itself, and a slice is read without the whole value.
- All access goes through a small storage interface (put, get, stream,
  delete, exists). Nothing else in the codebase touches the table directly.

Revisit if the database passes roughly 50 to 100 GB, the backup window
becomes painful, or deployment moves somewhere with managed object storage.
The storage interface makes that a config change plus a one-time migration
script rather than a redesign. Postgres large objects and the local
filesystem were considered and rejected: large objects add API awkwardness
and orphan management for no benefit under 100 MiB, and the filesystem
breaks as soon as API and worker are separated.

## 5. Data model

### 5.1 Core entities

This section describes the schema as implemented (`src/llm_tradecraft_db/db/models`,
migrations 0001 to 0005). Table names are given in `code`. Entity tables
have a `bigint` identity key; `blob` is keyed by its hash, and most join
tables by the pair they link.

**Intake**

- **Report** (`report`). Title, source URL, filename, MIME type, publisher,
  publish date, ingest date, final URL after redirects, content hash and
  optional HTML snapshot hash (both references to `blob`), converted
  Markdown, draft Markdown with a revision number, confirmed Markdown,
  line count, confirmation time, state (section 6.1), quality score with breakdown and operator
  override, active extraction ID (nullable), cluster ID (nullable).
- **Blob** (`blob`). Content-addressed bytes keyed by SHA-256 (section 4.4).
- **Figure** (`figure`). Belongs to a report. Per-report ordinal, cited as
  `F3`. Original bytes and normalized PNG as blob references, dimensions,
  caption, anchor line in the confirmed Markdown, relevance decision
  (undecided, relevant, irrelevant) with its source (heuristic, model,
  operator), model-generated description, OCR transcription.
- **RequestReceipt** (`request_receipt`). What a report submission with
  an idempotency key created: key prefix, operation, key, a hash of the
  request, the report, and its job. Deleted with the report (section 6.10).
- **Job** (`job`). Long-running work unit: kind (one per pipeline stage,
  plus brief drafting, embedding backfill, ATT&CK import and remap, the
  two of feed intake, and the name job of section 6.13), state,
  optional report, parameters as JSONB, the time before which it is not
  started, attempts, a claim counter and the claiming worker, heartbeat, an
  error code with its fixed message, run metadata as JSONB (section 6.9).

**Evidence**

- **Extraction** (`extraction`). Belongs to a report, with an optional
  reference to the job that produced it. The validated evidence document
  (behaviors, limitations) as JSONB, plus prompt and schema versions, model
  alias and resolved model ID, token counts.
  Mapping fields inherited from the reference schema are not used; mappings
  come from the mapping pass (section 6.3). At most one extraction per
  report is **active** (section 6.8).
- **Behavior** (`behavior`). Normalized from an extraction. Ordinal within
  the extraction, statement, classification (report-supported or inferred),
  confidence (low, medium, high), uncertainties, operator-settable
  `verified` flag with its time, and the key prefix of whoever set it
  (section 10). Has an embedding.
- **BehaviorSource** (`behavior_source`). One citation supporting a
  behavior: exactly one line range or one figure. The application writes
  at least one per behavior.
- **TechnicalDetail** (`technical_detail`). Belongs to an extraction, and
  optionally to one of that extraction's behaviors. Kind (command line, file
  path, registry key, LOLBin, service name, scheduled task, script, API
  call, named pipe, mutex, other), value, platform, privilege required, and
  one source location (line range or figure).
- **EntityMention** (`entity_mention`). A surface name the extraction found:
  text as written, entity kind (actor, tool, malware), one source location,
  resolution status (unresolved, resolved, rejected), candidate matches as
  JSONB, and the resolved entity with its kind once an exact alias match,
  an operator or a model's answer settles it, with the time and, for the
  last two, who decided: the operator's key prefix or `name-decisions`.
  Since migration 0013 also what a model answered about the name
  (`suggestion`, JSONB) and when an operator reopened it (`reopened_at`).
  Mentions are the provenance for entity links (sections 6.4 and 6.13).

**Reference data**

- **AttackVersion** (`attack_version`). One imported ATT&CK release: version
  string, release date, import job, and a flag marking the one release that
  new mappings target.
- **Technique** (`technique`). An ATT&CK technique or sub-technique as it
  exists in one release, so there is one row per technique per release.
  ATT&CK ID, STIX ID, name, description, tactics, platforms, detection text,
  data sources, URL, parent technique, deprecated and revoked flags, and the
  revoked-by technique. These fields are what the lookup endpoint serves.
- **Entity** (`entity`). A canonical actor, tool, or malware family, in one
  table with a `kind` column. Name, description, a `source` saying who
  maintains the name and description (an ATT&CK import, an operator, or,
  for an entity made from a model's answer, `model`; section 6.13), the
  ATT&CK group or software ID when it matches one, and for tools a tool kind (open source,
  commercial, custom, LOLBin) and reproducibility notes (can we legally and
  practically use it). Associations between entities, such as a malware
  family's actors, are not stored in the first version (section 13).
- **EntityAlias** (`entity_alias`). A name an entity is known by, with its
  source (ATT&CK, operator, or model). The application stores the
  canonical name as an alias too, so resolution is one lookup.
- **NamesPolicy** (`names_policy`) and **RejectedName** (`rejected_name`),
  migration 0013. The versions of the text a model is asked by when it
  says what a name is, and the names an operator said are never an entity
  of a kind (section 6.13).
- **Procedure** (`procedure`). A specific way of performing a technique,
  e.g. T1055 via queue APC vs. via thread hijacking. Name, description,
  platform, and the technique as a bare ATT&CK ID rather than a link to one
  release's row, so procedures do not churn with ATT&CK releases. Linked to
  behaviors. Candidate for an embedding.
- **Action** (`action`). A thin reference to an MSV action or equivalent
  emulation unit: external ID, name, description. Linked to procedures, so
  links can be expressed without owning the MSV catalog.

**Mapping**

- **MappingRun** (`mapping_run`). One technique mapping pass over one
  extraction's behaviors: kind (model pass or upgrade remap), ATT&CK
  release, optional job reference, token counts, and the prompt version,
  model alias, and resolved model ID, which are required for a model pass
  and optional for an upgrade remap.

**Targeting** (migration 0021, section 6.11)

- **TargetingRun** (`targeting_run`). One pass in which a model read a
  report for who it says was attacked: the extraction, the job, prompt
  version, model alias and resolved model ID, token counts.
- **Target** (`target`). One statement of a report that a sector, a
  country or a region was attacked: kind, value (a sector or a region of
  the fixed lists in `llm_tradecraft_db.targets`, or a country's ISO
  3166-1 alpha-2 code), the report's own words for it, and one source
  location (line range or figure). A value can stand several times in an
  extraction, once for each place. An extraction has the targets of its
  latest run only.

**Curation**

- **Cluster** (`cluster`). An operator-managed grouping of reports believed
  to describe the same activity. Name and operator notes (free text,
  including any conflicts between vendors). A report belongs to at most one
  cluster (section 6.5).
- **Tag** (`tag`). Key and optional value, e.g. `sector:finance`,
  `status:reviewed`, `priority:high`. Applied to reports, behaviors,
  figures, and briefs. Not used for campaign membership (section 5.3).
- **EmulationCampaign** (`emulation_campaign`). Our monthly campaign. Name,
  period start and end, objective, status (planned, active, completed,
  cancelled). Linked to reports and behaviors through join tables; owns
  briefs (section 5.3).
- **Brief** (`brief`). A drafted emulation brief. Belongs to an
  `EmulationCampaign`. Version number unique per campaign, validated content
  as JSONB, prompt version, model alias and resolved model ID, optional job
  reference, created by key prefix. Taggable (section 9).
- **BriefSource** (`brief_source`) and **BriefBehavior** (`brief_behavior`).
  The reports a brief was drafted from and the behaviors it refers to. Each
  row holds a live link plus a snapshot of the original ID (and, for a
  source, the report title), so the row outlives the report or behavior it
  points at (section 9).

**Search**

- **ReportSection** (`report_section`). A chunk of a report's confirmed
  Markdown split at headings: ordinal, heading, line range, text.
- **Embedding** (`embedding`). A vector for one report section or one
  behavior from one model (section 7.1a).

**Access**

- **ApiKey** (`api_key`) and **AuditLog** (`audit_log`), section 10.1. The
  audit log records a key prefix, not a foreign key, so entries survive key
  deletion. Other tables record who acted the same way, as a key prefix.

### 5.2 Relationships (join tables)

| Table | Links | Asserted by |
| --- | --- | --- |
| `behavior_technique` | behavior to technique | a mapping run |
| `report_entity` | report to entity | a resolved mention, or an operator |
| `behavior_mention` | behavior to a name (mention) of the same extraction | an attribution run |
| `target_mention` | target to an actor's name (mention) of the same extraction | a targeting run |
| `behavior_procedure` | behavior to procedure | an operator |
| `procedure_action` | procedure to action | an operator |
| `campaign_report` | campaign to report | an operator |
| `campaign_behavior` | campaign to behavior | an operator |
| `report_tag`, `behavior_tag`, `figure_tag`, `brief_tag` | tag to its target | an operator |

- `behavior_technique` carries the mapping run and ATT&CK release it was
  made against, the classification (supported or inferred), confidence, and
  rationale. The application keeps superseded rows and marks them inactive,
  and a row created by an upgrade remap points at the row it replaced and
  can be flagged for review (section 6.3). The database guarantees only that
  the replaced row is a mapping of the same behavior and that it cannot be
  deleted on its own while a successor points at it.
- `report_entity` replaces the earlier `report_actor`, `report_tool`, and
  `report_malware`, since entities share one table. It carries the mention
  that produced it, or the operator's key prefix, and an attribution
  confidence for the report.
- Tags use one join table per target instead of a single polymorphic
  `entity_tag`, so every tag link has a real foreign key.
- Cluster membership is the nullable `cluster_id` on `Report`, not a join
  table.

### 5.2a Rules the database enforces

The schema carries the invariants that citations and provenance depend on,
so that a bug in the application cannot silently break them.

- **Immutability, by trigger.** Blob rows never change. A report's content
  hash and its confirmed text, line count, and confirmation time are frozen
  once set.
- **Evidence is append-only, by trigger.** An extraction row never changes,
  except that its job link becomes null when the job is deleted. A
  behavior's statement, classification, confidence, and uncertainties are
  frozen, as are its citations, technical details, and a mention's text,
  kind, and location. What stays editable is what operators own: a
  behavior's `verified` fields and a mention's resolution, with the
  model's answer about it and the time it was reopened. Evidence rows
  (extractions, behaviors, citations, technical details, mentions) cannot
  be deleted while their report exists, so a citation cannot be swapped by
  deleting and re-adding it, and a superseded extraction cannot be pruned.
  They are removed only when their report is deleted.
- **Briefs are frozen, by trigger.** A brief row and its source and behavior
  reference rows cannot be changed once written. A live link (to the job,
  the source report, or the behavior) can become null only through the
  deletion of the row it points at. Reference rows are removed only when
  their brief is deleted; a brief itself can be deleted. Reference rows can
  still be added to an existing brief; the application writes them once,
  when the brief is drafted.
- **Same-report evidence, by composite foreign key.** Every evidence row
  carries its report ID. A report can only activate one of its own
  extractions, a citation can only point at a figure of the same report, and
  a technical detail can only attach to a behavior of the same extraction.
- **Citations.** A source location is exactly one line range or one figure.
  That a range lies within the report's line count is checked by the
  application before anything is stored.
- **Mappings.** A mapping's run must cover the behavior's own extraction,
  and its technique must belong to the release the run was made against. At
  most one active mapping exists per behavior and technique.
- **Entities.** Names and aliases are unique per kind, ignoring case, so an
  exact alias match is never ambiguous. A mention is `resolved` exactly when
  it has an entity, and it records that entity's kind (`resolved_kind`,
  migration 0014). The kind is the one the mention names, or the two are
  tool and malware; an actor's name never goes to software or the
  reverse. A name is on the list of names that are never an entity once
  for a kind, ignoring case. A
  `report_entity` link made from a mention requires that mention to be in
  the same report and resolved to the same entity. A `behavior_mention`
  link (migration 0018) requires the behavior, the mention and the
  attribution run to be of one extraction; the entity of a behavior is
  the one its mention is resolved to, so a decision on a name needs no
  change to the link.
- **Campaigns.** A behavior can only be linked to a campaign that its report
  is linked to; unlinking the report removes its behavior links. The
  `campaign` tag key is refused.
- **Reference data in use.** An ATT&CK release with mappings against it, an
  entity with links or resolved mentions, and a campaign with briefs cannot
  be deleted. The route that deletes an entity removes its links and puts
  its mentions back first (section 6.13).
- **Report deletion** is a single cascade from the `report` row: figures,
  jobs, extractions, behaviors, citations, technical details, mentions,
  mapping runs, mappings, entity links, tag links, campaign links, sections,
  and embeddings go with it. Brief source and behavior reference rows stay,
  with their live links nulled. Blobs are removed afterwards through the
  storage interface, which refuses while any reference remains.
- **Jobs.** A report has at most one queued or running job. A running job
  has a heartbeat and a claiming worker. Brief drafting, embedding backfill,
  and ATT&CK import jobs carry no report.
- **Vocabularies** (states, kinds, classifications) are text columns with
  check constraints, not native enum types. Adding a value means updating
  the Python vocabulary and replacing the check constraint in a migration.

Not enforced by the schema, and left to the application:

- that a `ready` report has an active extraction, and that it is the latest
  successful one;
- that a line range lies within the report, and that a behavior has at least
  one citation;
- that an entity's canonical name has an alias row;
- that whoever verified a behavior or resolved a mention is recorded;
- that superseded mappings are kept and marked inactive, and that an upgrade
  remap row names its predecessor;
- that a sub-technique's parent is the technique its ID is prefixed with
  (the ATT&CK loader checks this);
- for a brief: that its source and reference rows are complete, that the
  behavior IDs match those inside its content, that each behavior belongs to
  its recorded source report and was linked to the campaign when drafted,
  and that the title snapshot is the report's title at that time.

### 5.3 Campaign traceability

**Decided:** `EmulationCampaign` is a first-class table, and the
`campaign_report` and `campaign_behavior` join tables are the **only**
authoritative record of campaign membership. Tags are not used for campaign
membership; a `campaign:` tag namespace does not exist. This supports "which
reports fed the March campaign" and "which behaviors in this report did we
actually emulate" with referential integrity, and briefs attach to the
campaign they were drafted for.

The two options considered:

- *Tag namespace only.* A campaign is nothing more than a tag such as
  `campaign:2026-03` applied to reports and behaviors. No schema beyond the
  tag table. Flexible and zero cost to add, but a campaign has no place to
  hold attributes (period, objective, status, owner, resulting brief), a typo
  creates a phantom campaign, and nothing enforces that the tag refers to a
  real campaign.
- *First-class table.* An `emulation_campaign` row with those attributes and
  join tables to reports and behaviors. Operators create the campaign once,
  then link to it. Briefs (section 9) get a foreign key to it. Slightly more
  schema and one more thing to create before linking.

The table wins because briefs need somewhere to attach and questions such as
"which behaviors were emulated in this campaign" want referential integrity.
The frontend can still present campaign links as tag-like chips, and tags
remain the mechanism for every other kind of label.

## 6. Ingestion and enrichment pipeline

The intake, conversion, review, figure capture, and evidence extraction
stages rest on these principles:

- Reports are attacker-controllable input. Prompt injection is expected.
- Original bytes are kept verbatim and immutable.
- Human review and confirmation before any model sees the text. Feed
  intake (section 6.12) departs from this in two places, by decision: its
  triage model judges an article as fetched, before a report exists, and
  a report it confirms automatically reaches the model stages with no
  human having read it.
- Model output cites line ranges or figure IDs; the application validates
  every citation. Nothing structural is trusted until checked.
- Bounded resources, SSRF protection, sanitized failures, idempotent jobs.

### 6.1 Stages

```
feed intake (section 6.12): poll → triage: download → convert → model verdict
  → out of scope: only the feed item is kept
  → otherwise a report in awaiting_review, or confirmed automatically
submit (URL / file / API)
  → ingest: download → snapshot → convert to Markdown → awaiting_review
  → review: operator edits draft → confirm (freezes text)
                (a feed report confirmed automatically skips this)
  → figures: discover → download → normalize → operator selects
                (for a report confirmed automatically: chosen by size)
  → figure enrichment: VLM description + OCR per selected figure
  → extraction: numbered Markdown (+ figures) → model → validate → Extraction
                (active only once the chain ends, sections 6.9 and 6.11)
  → normalization: behaviors, technical details, entity mentions → rows
  → technique mapping: behaviors + cached technique list → model → validate
                → behavior_technique rows (section 6.3)
  → attribution: report + behaviors + names → model → validate
                → behavior_mention rows (section 6.11)
  → targeting: report + actor names → model → validate
                → target and target_mention rows (section 6.11)
  → entity resolution: mentions → canonical entities by exact alias; the rest
                → operator queue (section 6.4)
  → indexing: sections + embeddings (sections 6.11 and 7.1a)
  → quality scoring (section 6.6) and publication
  → ready
  → name decisions, where switched on: a job of the ready report asks a
                model about the names that still wait (section 6.13)
```

Duplicate detection is not a stage. Exact duplicates are found by content
hash when a report is read (sections 6.5 and 8.5), so nothing is stored
for them and nothing can go stale.

A report's `state` records which actor it is waiting on, not which stage is
running. A report has at most one queued or running job (section 6.9), so
the running stage is the kind of that job, and after a failure the most
recently created job for the report is the one that failed or was
cancelled. A `ready` report is the exception: a failed re-extraction,
remapping or name job (section 6.13) leaves it `ready`.

| Report state | Waiting on |
| --- | --- |
| `ingesting` | the ingest job: download, snapshot, conversion |
| `awaiting_review` | the operator, to edit and confirm the text; a feed report that is confirmed automatically passes through it inside one transaction and is never seen waiting |
| `capturing_figures` | the figure capture job |
| `awaiting_figure_selection` | the operator, to select figures |
| `enriching` | the automated stages from figure enrichment to publication |
| `ready` | nothing |
| `failed` | a retry; the report's latest job, failed or cancelled, says which stage stopped |

A report cannot enter any state other than `ingesting`, `awaiting_review`,
or `failed` without confirmed text. Jobs are `queued`, `running`, `succeeded`, `failed`, or
`cancelled`, and are deleted with their report.

Technical detail extraction is part of the extraction prompt in the first
version; it may become a separate pass later without changing the stored
shape. Linking behaviors to `Procedure` rows is operator-curated after
`ready`, optionally with model suggestions; it is not a pipeline stage.
Every model stage is a job with a versioned prompt and schema, retryable,
with run metadata recorded.

### 6.2 Figure handling

Not every image in a report matters. Logos, stock art, and vendor marketing
are noise. Screenshots of command lines, process trees, registry edits, and
code are often the only reproducible artifacts in the report.

- Discovery and capture as section 6.10 says.
- A relevance pass (model or heuristic plus operator override) marks figures
  as relevant or not.
- For relevant figures: a vision-model description and a separate OCR
  transcription. OCR text is indexed for full-text search. The description is
  inserted into the enriched Markdown at the figure's position when served to
  consumers, as an unnumbered delimited block so original line numbers are
  preserved (section 7.4).
- Captions are author claims, not proof. Observations come from pixels.
- **Describing a figure again.** A description a model got wrong is
  redone, not edited: `POST /reports/{id}/figures/{ordinal}/descriptions`
  (section 6.8) queues a `figure_enrichment` job for that one figure of a
  `ready` report.

### 6.3 ATT&CK versioning

ATT&CK changes often and changes can be significant: techniques are added,
deprecated, merged, and split. Strategy:

1. **Store the framework locally, per version.** Load the official STIX
   bundles from `mitre-attack/attack-stix-data` into the `Technique` table
   with a version column. Keep deprecation and `revoked-by` links.
2. **Record the ATT&CK version on every mapping.** A mapping is "T1059.001
   as of ATT&CK v16", never a bare ID.
3. **Give the extraction model a compact, cacheable technique list.** A list
   of IDs and names for the target version is roughly 15k tokens and changes
   rarely. Put it in a stable prompt prefix so provider-side prompt caching
   applies. The model does not need full descriptions to map a clearly
   described behavior.
4. **Provide a lookup tool for detail.** Descriptions, detection notes, and
   platform lists are served on demand through an API endpoint and exposed
   to Claude Code as a tool, rather than stuffed into the prompt.
5. **Remap on upgrade.** When a new version lands, run a migration that
   follows the official revoked-by and deprecation mapping, flags mappings
   that need human attention, and records both the original and the remapped
   technique.
6. **Prefer procedures over techniques for emulation.** Procedure rows are
   ours and do not churn with ATT&CK releases. Techniques are an index into
   procedures, not the primary unit of meaning.

**Decided:** technique mapping runs as a separate pass over normalized
behaviors, not inside the main extraction prompt. The extraction prompt
produces behaviors with citations; the mapping prompt takes behaviors plus the
cached technique list and produces mappings. This keeps the extraction prompt
stable across ATT&CK releases and makes re-mapping on upgrade a re-run of one
job kind.

**As built.** `llm-tradecraft-admin attack import` loads one Enterprise
ATT&CK release from a bundle, by version number or from a file. ICS and
Mobile bundles are refused. A release is imported once and its technique
rows are not changed afterwards. The loader checks each sub-technique's
parent against its ID prefix and refuses a bundle where they disagree;
revoked sub-techniques carry no parent link in the bundle, so their parent
is taken from the ID. One release is current, the target for new mappings:
the first import, until an operator selects another. An import runs as a
job queued through `POST /attack/imports`, or inline from the admin
command, which records no job row (section 6.9).

Releases from ATT&CK 18 on replaced per-technique detection text and data
sources with separate detection strategy objects. Those are not loaded, so
`detection` and `data_sources` are empty for such releases (checked against
20.1; 16.1 has both).

### 6.4 Entity resolution

Actor, tool, and malware names are messy. APT29, Cozy Bear, and Midnight
Blizzard are one actor; treating them separately breaks search, filtering,
and any later counting.

- Seed alias tables from ATT&CK groups, software, and campaigns data.
- Extraction produces `EntityMention` rows: surface names with type and
  source citation, status `unresolved`. No entity row and no entity link is
  created at this point.
- The resolution step resolves a mention automatically only on an **exact
  alias match** to an existing canonical entity, creating the entity link and
  marking the mention `resolved`. Fuzzy matches are attached to the mention
  as candidates but do not resolve it. The match follows
  an order of precedence (section 6.13): an entity of the name's kind
  first; then the list of names that are never an entity of that kind,
  which rejects the mention; then, for a name taken as a tool or as
  malware, an entity of the other of the two.
- Every other mention goes to the operator queue. The operator resolves it to
  an existing entity, creates a new entity from it, or rejects it.
- **Nothing is created silently**, by default. Where names are decided by a model (section 6.13,
  `NAME_DECISIONS_ENABLED`), a model is asked what each waiting name is
  and its answer is shown with the name in the queue. Where its sure
  answers are also applied (`NAME_AUTO_DECIDE`), an entity can be made,
  and a name resolved or rejected, with no operator. Nothing of that is
  hidden: such an entity has the source `model`, such a decision has the
  actor `name-decisions` on the mention and in the audit log, both can be
  listed, and both can be undone.
- The mention stays as the provenance for the link. Mentions are
  searchable by surface text so a report is findable before resolution.
- A decision can be undone (section 6.13): a resolved or rejected mention
  is reopened, and an entity that was made here is deleted. A reopened
  mention is decided only by an operator from then on.

**A decision and the same name elsewhere.** A decision is made
for one mention. What it reaches beyond that mention follows from one rule:
after the decision, every waiting mention that writes, exactly and ignoring
case, a name of the entity decided on is resolved to it, as the resolution
job would have resolved it had its report come later. So the queue does not
depend on the order reports were loaded in.

- **A new entity** has the name as written as an alias, so the same name
  waiting in other reports goes with it.
- **An existing entity** has the written form only if the operator ticks
  "remember" (`remember` on the request). It is off by default: an alias
  is a rule for every report, and a name can be an entity in one report
  and an ordinary word in another. A name another entity of the kind holds
  cannot be remembered; the decision can still be made without it.
- **A rejection** is of that mention alone, and nothing is remembered,
  unless the operator asks for it (`remember` on the request, "Never a
  tool" on the page). The name then goes on the list of names that are
  never an entity of its kind, and the waiting mentions of that kind that
  write it are rejected with it, as are later ones (section 6.13).
- **Adding an alias** to an entity resolves the waiting mentions that
  write it, in the same way.

Only the names of that one entity are looked at, never all aliases. They
are looked for under the entity's kind and, for a tool or malware, under
the other of the two, by the order of precedence of section 6.13. A
mention an operator reopened is passed over. Only
mentions of published evidence are resolved. A mention resolved this way is
recorded as resolved by an alias, like the resolution job's, and one audit
entry (`mention.carry_over`) lists the mentions and reports and names
whose decision caused it: the operator, or `name-decisions` for an
entity a model's answer made. A report that something else is writing
to at that moment is passed over, and its names stay in the queue. An
ATT&CK import does not do this: names it adds resolve later reports only.

**Seeding as built.** The ATT&CK import seeds entities from active groups
(actors) and software (tools and malware) of the newest imported release;
an older release imported later adds techniques only. The rules:

- Deprecated objects are skipped. A revoked object's names become aliases
  of the object that replaced it, so UNC2452 resolves to APT29.
- An alias that two entities of one kind both claim is given to neither,
  and an alias that is another entity's name stays with that entity. Both
  are reported as warnings. ATT&CK 20.1 has four such names.
- Operator data wins. A name or alias already held by a different entity is
  left alone and reported. An operator-made entity with the same kind and
  name and no ATT&CK ID is adopted: it gains the ATT&CK ID and aliases and
  keeps its own name and description, in that import and in later ones.
  Only a description left empty is filled in. Ownership is stored in
  `entity.source` (migration 0006): `attack` for an entity an import
  created, `operator` otherwise. An entity made from a model's answer
  has `model` (section 6.13), and an import treats it as an operator's
  wherever it tests the source of an entity or of an alias.
- A later release updates the name and description of an entity whose
  source is `attack`, and adds aliases. A former name stays as an alias.
  Entities already stored are processed before new ones, so a name one
  entity gives up in a release can go to a new entity in the same release.
- Entities are never removed, and neither are operator aliases. An alias
  seeded from an earlier release is removed in two cases, both reported:
  the newer release has two entities claiming it, or has a new entity with
  that name. Otherwise a stale alias would keep resolving to one entity
  after ATT&CK stopped saying so.
- ATT&CK campaigns are not seeded: there is no entity kind for an
  adversary's campaign.

### 6.5 Duplicates and clusters

The same activity is often written up by several vendors. The first version
keeps this deliberately small.

- **Exact duplicates** are detected by content hash. The report detail lists
  other reports with the same hash, and since feed intake (section 6.12)
  those whose content came from the same address; each entry says which
  of the two it is (`same_content`, `same_url`). Nothing is merged
  automatically.
- **Clusters** are operator-managed. An operator creates a `Cluster`, names
  it, and assigns reports to it. A report belongs to at most one cluster.
  There is no automated clustering in the first version.
- **Merged view.** `GET /clusters/{id}` returns the member reports and the
  union of their active behaviors and technical details, each item carrying
  its source report. This is a query, not stored state.
- **Conflicts** between vendors (attribution, initial access, tool names)
  are recorded as free-text operator notes on the cluster.
- Cluster membership is exposed on every report so a consumer that counts can
  count clusters rather than reports.

Automated cluster proposals from entity, technique, and embedding overlap,
and structured conflict records with provenance, are deferred (section 13).

### 6.6 Quality scoring

A per-report score for how much reproducible technical detail it contains.
Inputs: count and kind of technical details, count of report-supported
behaviors vs. inferred, presence of command lines or code, presence of
legible relevant figures, length of substantive text vs. boilerplate. The
score is explainable (component breakdown stored) and used for ranking and
as a default search filter (section 7.3). It never deletes or hides a report;
a low-scoring report is still fetchable by ID and still returned when the
filter is relaxed. Operators can override the score.

### 6.7 Model providers

All model calls, for extraction, technique mapping, figure description,
brief drafting, and embeddings, go through a **LiteLLM proxy** that forwards
to **AWS Bedrock**. The application speaks the OpenAI-compatible API to the
proxy and refers to models by alias. The proxy configuration maps aliases to
Bedrock model IDs and holds the AWS credentials, so the application never
holds cloud credentials and a model change is a proxy config change.

Each job records the alias and the resolved provider model identity in its
run metadata, so results remain attributable after an alias is repointed.

#### 6.7.1 Configuration

The application reads its model settings from environment variables, with a
`.env` file under Docker Compose and built-in defaults. Nothing about model
selection is hard-coded.

| Setting | Purpose |
|---|---|
| `LITELLM_BASE_URL`, `LITELLM_API_KEY` | Proxy endpoint and virtual key. |
| `MODEL_EXTRACTION` | Report extraction and normalization. |
| `MODEL_MAPPING` | ATT&CK technique mapping pass (section 6.3). |
| `MODEL_FIGURE` | Vision model for figure description and OCR (section 6.2). |
| `MODEL_BRIEF` | Brief drafting (section 9). |
| `MODEL_EMBEDDING` | Embedding model (section 7.1a). |
| `MODEL_TRIAGE` | The scope verdict on a feed's article (section 6.12). |
| `MODEL_NAMES` | What a waiting name is (section 6.13). The default is the alias `triage`, not what `MODEL_TRIAGE` is set to. |

Every `MODEL_*` value is a LiteLLM alias, which gives two ways to change a
model. Repoint the alias in the proxy configuration for a swap the
application never needs to know about. Change the environment variable to
select a different alias, for example to run a second extraction model side
by side. Neither touches application code.

Changing `MODEL_EMBEDDING` is not a plain edit: it must follow the
re-embed procedure in section 7.1a; the application does not
re-embed automatically. `EMBEDDING_INPUT_TYPE` (true by default) says
whether an embedding request carries `input_type`; it is switched off for
a backend that refuses a request with it. The vector width is not a setting. It is fixed at
1024 in the code and the `embedding` column, every embedding request asks
for it, and an answer of another width is not stored; changing it is a
schema migration.

### 6.8 Re-extraction and active evidence

Extraction and mapping can be re-run on a `ready` report, for a new model, a
new prompt version, or a new ATT&CK release. Rules:

- Every run creates a new `Extraction` (or mapping run). Nothing is
  overwritten. Superseded rows are retained for provenance.
- Each report has at most one **active** extraction, and exactly one once it
  has been extracted successfully. In the first version it is always the
  most recent successful one. Pinning an older extraction as
  active is deferred (section 13).
- Only behaviors, mappings, technical details, and mentions belonging to the
  active extraction are searched and returned by the evidence and enriched
  endpoints by default. The full-text indexes cover all retained evidence,
  so every query restricts itself to active extractions; embeddings are
  written for active evidence. Older extractions are fetchable by ID.
- Campaign links and brief behavior references point to specific behavior IDs.
  When a new extraction becomes active, links to behaviors from the previous
  one are not deleted; they are flagged `superseded` in the campaign and
  brief views so an operator can re-link. The API exposes the flag. The flag
  is derived, not stored: a link is superseded when its behavior's
  extraction is no longer the report's active one.
- Re-linking applies to the campaign. Briefs are immutable (section 9), so
  after re-linking the operator drafts a new brief version. Earlier versions
  keep their content and reference IDs; their flags are derived, so they
  reflect the current active extraction whenever the brief is viewed.
- A mapping re-run replaces only `behavior_technique` rows for the behaviors
  it processed, recording the ATT&CK version used. Earlier mapping rows are
  retained with their version.

### 6.9 Job runner

**Built** (migration 0008, the `jobs` package).

**Process.** A separate command, `llm-tradecraft-worker`, in the same
package and image, with a `worker` service in Compose. It refuses to start
unless the database is at the newest migration. A worker runs one job at a
time and polls about every two seconds when idle; more throughput means
more worker processes. It claims only kinds it has a handler for. There is
no broker, no notification channel, and no priority.

**Supervisor and child.** The worker is a supervisor. For each job it
commits the claim, then starts a child process, in its own process group,
that runs the handler. The supervisor heartbeats, watches for the child's
exit, and kills the child and its descendants when a per-kind deadline
passes, when it sees the job cancelled, or when it finds the claim lost. A
thread cannot be killed, and handlers convert attacker-controlled documents
and call models, so a hung handler would otherwise hold the worker forever.
This bounds execution; it is not a sandbox. Memory limits can be added at
the same boundary later.

- The child records every outcome it can classify itself: success, a
  permanent failure, or a retry. There is no result message between the
  processes.
- An exception the child does not recognize is recorded by the child as a
  permanent failure.
- After the child exits, the supervisor reads the job row in a fresh
  transaction. Only if the job is still running under its own claim does it
  record an outcome: `worker_crashed`, or `timeout` after a deadline kill.
  Both are retried while attempts remain.
- When the job was cancelled or the claim was lost, the supervisor kills
  the child and writes nothing.
- On a stop signal the supervisor claims nothing more, and gives back
  unstarted a job it was claiming at that moment. It keeps heartbeating
  while the child gets a grace period. Then it kills the child, waits for
  it, and puts the job back in the queue without charging the attempt.
- The worker and the child both install the log scrubbing of section 8.4
  and catch everything at the top, startup, shutdown, and interrupts
  included, so exception text is not printed.

**Claim.** One statement picks the oldest queued job whose `run_after` has
passed, with `FOR UPDATE SKIP LOCKED`, marks it running, and increments
both counters below. It commits before any work starts.

**Two counters.**

- `lease_token` increases at every claim and never decreases. Every write
  made on behalf of a claim (heartbeat, outcome, release) applies only
  where the job is `running` with that token. A worker whose job was
  reclaimed or cancelled can therefore change nothing.
- `attempts` is the retry budget. It also increases at claim, so a crash or
  a kill is charged without further bookkeeping. The one decrease is the
  release at a graceful stop.

**Lease.** The supervisor heartbeats every 15 seconds from a thread of its
own, so a database call that hangs cannot keep it from watching the child,
the time limit, and the stop signal. Each heartbeat uses a connection of
its own, not one of the worker's, and has a ten second deadline enforced by
the worker; one that misses it is abandoned and its connection dropped. If no heartbeat
succeeds for a whole lease, it stops the child and writes nothing, since
another worker may hold the job by then. A running job whose heartbeat is older than
90 seconds may be reclaimed. Being past the lease only makes a job
eligible: the claim is revoked when a reclaim commits, and until then the
old worker can still finish. A reclaim rechecks state, token, and heartbeat
under the row lock, skips locked rows, handles a bounded number per pass,
and either requeues the job with a delay or fails it if its attempts are
used up. A heartbeat that times out waiting for the row lock counts as the
claim being held, not lost: the child's final transaction holds that lock,
possibly for longer than a lease, and while it is locked nobody can reclaim
the job.

**One final transaction.** A handler does its downloads, conversions, and
model calls outside any write transaction. It then stores everything in one
transaction that holds, together: the result rows, the job's success, the
report's state change, and the next job if there is one. The job's update
is flushed before the next job is inserted. Handlers cannot commit on their
own. This is what keeps a crashed attempt from leaving evidence behind,
which matters because evidence rows cannot be deleted (section 5.2a). The
same transaction rechecks whatever the handler read earlier that could
have changed since. A handler that needs to save progress part way needs
its own design.

External effects can repeat: a job reclaimed after a model call makes the
call again. That costs money and nothing else, and is accepted.

**Lock order.** A transaction that touches a report and its job locks the
report first. Report deletion locks the report and then its jobs, so the
opposite order could deadlock. Claims and heartbeats touch only the job.

**Failure and retry.**

- Handlers raise a permanent failure or a retry, each with a code. Shared
  code classifies the transient cases: a dropped database connection, a
  deadlock, a network timeout, a provider rate limit. Anything else fails
  the job at once; a bug is not retried.
- A retry puts the job back to `queued` with `run_after` in the future: 30
  seconds, doubling, capped at 15 minutes, with jitter. A delay the
  provider asked for is used as given, up to a maximum.
- Each kind has a maximum number of attempts in code, three by default.
- `error` holds a code and a fixed message chosen by that code, never text
  built from an exception, a URL, or a document.
- When a commit fails and its result is unknown, the row is read again
  before anything else is decided.
- Run metadata describes the latest claim only. It is replaced, not merged,
  by the transaction that ends the claim. A claim that was killed leaves
  none, so the model identity of a killed attempt is not recorded.

**Reports.** A partial unique index allows one `queued` or `running` job
per report. This replaces the convention of section 6.1 that one job runs
at a time. An action that would add a second gets a conflict response.
Only pipeline kinds may carry a report; brief drafting, embedding backfill,
and ATT&CK import never do, and the index does not protect what they touch,
so each needs its own check or lock.

When a job fails for good or is cancelled, its report becomes `failed`,
unless the report is `ready`. Jobs on a ready report are re-extraction and
remapping, which leave it ready with its previous evidence. Section 6.1's
description of `failed` widens to cover a cancelled job.

**Inputs.** A new `payload` column holds a job's parameters, validated by a
model per kind. Inputs that must not drift are fixed there when the job is
queued: the extraction, the ATT&CK version, the selected figures. The
prompt version and the model identity are recorded in run metadata, the
identity taken from the provider's response.

**Idempotency keys** leave the `job` table. A key identifies a request that
creates something, not one run of a job. Requests that create a report will
store a receipt: API key prefix, operation, key, a hash of the request, and
the report and job created. The same key and hash returns the original; the
same key with a different hash is a conflict. A rotated API key starts a
new namespace. The receipt table is created with the first endpoint that
uses it, in the ingestion step. Until then a retry or import request
repeated after a lost response can queue the work a second time.

**Endpoints**, all for operators and audited in the same transaction:

- `POST /jobs/{id}/cancel`. A conditional change from `queued` or `running`
  to `cancelled`. If the job finished first, the response is a conflict and
  nothing changes. Cancelling again returns the job as it is. A running
  child may work for a few seconds more, but can store nothing.
- `POST /jobs/{id}/retry`. Creates a new job with the same kind and
  payload; the old row stays as history. For a report's job it must be the
  report's latest, with no active job, checked under the report lock, and a
  `failed` report returns to the state that kind runs in. Retrying an
  embedding backfill resumes its batch only when no backfill is active.
  A feed poll needs no other active poll for its feed. A triage is
  retried through its item (section 6.12).
- `POST /attack/imports`. Queues the import of one release.
- `GET /jobs/{id}` gains `run_after` and `heartbeat_at`.

**First handler: ATT&CK import.** The worker downloads and parses the
bundle, then imports it and marks the job succeeded in one transaction. The
admin command stays as it is, imports inline, and records no job: it is the
only way to import a local file and works with no worker running. Both
paths, and `attack set-current`, take one advisory lock before they read
which releases exist, so imports cannot interleave. The worker takes that
lock before it locks the job row, so a wait does not block heartbeats. It
waits up to 30 seconds for the lock and is otherwise queued again. The
admin command's import and change of current release are written to the
audit log, as the request that queues an import is.

**Schema changes** (migration 0008): add `run_after`, `lease_token`,
`payload`, and `claimed_by`; drop `idempotency_key` and its constraint; add
the claim index and the one-active-job index; require a running job to have
a heartbeat and an owner. The migration refuses if existing rows break the
new rules.

**Left out of this step:** a filter for which kinds a worker takes, memory
limits on the child, priorities, a history of attempts, and the receipt
table. A process that a job started and left running after the job ended
by itself is not killed; only a job the supervisor stops has its whole
process group killed.

**Publication of an extraction.** The review found a gap the runner
exposes: section 6.1 makes an extraction active when the extraction job
succeeds, before its behaviors are normalized, mapped, and indexed, so
consumers could be served a half-built replacement. The proposed rule, to
be built with the model stages: one named stage at the end of the chain
publishes, setting the report's active extraction in its final transaction.
Report-level values derived from the extraction, such as quality scores,
are written at publication too. A mapping-only re-run swaps old mappings
for new in one transaction. Built as described in section 6.11.

### 6.10 Ingestion

**Built** (migration 0009, the `ingest` package), in two parts, PDF
conversion included. Covers intake, download, conversion, review,
confirmation, and figure capture and selection: everything in section 6.1
before the first model call.

**Build order.** Two parts, each with its own review: (1) receipts, intake,
download, conversion, review, and confirmation; (2) figure capture and
selection.

**Intake.** Two endpoints, both for `submitter` and above:

- `POST /reports/url` takes a JSON body: the URL and optional title,
  publisher, and publication date.
- `POST /reports/upload` takes the file as the raw request body, with the
  filename and the optional metadata as query parameters. No multipart
  form.

Each creates the report (`ingesting`), its `ingest` job, the receipt, and
an audit row in one transaction, and answers 202 with the report and job.
An upload stores its bytes as a blob and sets the report's content hash in
that same transaction. The API never fetches a URL; only a worker does.
The request checks the URL's form only: `http` or `https`, a host name, no
user name or password, at most 2,000 characters.

**Reading an upload.** The framework would collect the whole body before
the endpoint runs, so the upload route has its own wrapper, in this order:
authenticate; check the role; take one of two upload permits without
waiting (a third upload gets `unavailable`); read the body in pieces,
refusing it as soon as it passes the 100 MiB cap of section 4.4, with a 30
second limit between pieces and ten minutes in total; then run the
synchronous endpoint that writes. No database transaction is open while
the body arrives. The permit is held until the bytes are written or
dropped, including when the client disconnects.

**Request receipts** (the table section 6.9 deferred to this step).
`request_receipt`: API key prefix, operation, key, request hash, report,
job, creation time; unique on prefix, operation, and key. A request with
no key writes no receipt.

- The key is an optional `Idempotency-Key` header, 1 to 200 printable
  ASCII characters. Without it, every request creates a report.
- The request hash is taken over the validated request in one fixed form
  (sorted fields, defaults filled in), so field order or an omitted default
  is not a difference. For an upload it covers the SHA-256 of the file and
  the validated parameters.
- Same key and same hash: the report and the job the request created are
  returned, with 200 instead of 202. Same key and a different hash:
  `conflict`.
- Two requests with one key at the same moment: the second fails on the
  receipt's unique constraint, and only on that one rolls back everything
  it wrote, reads the first one's receipt, compares hashes, and answers
  from it.
- A receipt is deleted with its report (a cascading foreign key), so the
  key can then be used again. Receipts are otherwise kept for good.

**Fetching** (the `work` half of the ingest job, and of figure capture).
One fetch function, used for every outbound request a report causes. It
makes the request with `curl-cffi`, a build of libcurl that presents a
browser's TLS and HTTP/2 handshake and a browser's headers (publishers
behind a bot filter refuse the standard library's client). libcurl is left no decision
that the rules below depend on: the code resolves and checks the address,
names the one address to connect to, follows redirects, and counts the
body itself.

- `http` and `https` only, to ports 80 and 443 only.
- The host name is resolved once per hop. Every address returned must be a
  public one: loopback, private, link-local, carrier NAT, multicast,
  reserved, unspecified, and IPv4-mapped forms of those are refused.
  libcurl is then told to connect to the checked address whatever host and
  port it reads in the URL, so it never resolves a name, and a second DNS
  answer cannot redirect it. The original name is used for the `Host`
  header, the TLS server name, and the certificate check. One connection
  per request; none is reused.
- Redirects are followed by hand, five at most, each hop checked the same
  way. A redirect from `https` to `http` is refused.
- No cookies, no credentials, and no proxy settings from the environment.
  The request carries the headers of the newest Chrome the library knows,
  its `User-Agent` included. TLS certificates are verified.
- The request offers gzip, deflate, Brotli, and Zstandard, as the browser
  does, and libcurl decompresses the answer, handing the body over in
  pieces of a few kilobytes, so the size cap applies before the memory is
  allocated. An encoding it does not know, a body that is not the encoding
  it claims, and a gzip body of more than one member are refused. A body
  that ends before its announced length is not accepted as a document.
  Known gap: a compressed body that stops in the middle of its stream,
  with an announced length that matches, is accepted as far as it goes.
- Limits: 10 seconds to connect, 30 seconds without a byte, 120 seconds per
  fetch, and a cap on the body as received and as decompressed: 100 MiB
  for a report, 10 MiB for an image. The error page of a refused request
  and the body of a redirect are not read.
- No headless browser. A page that builds its text with JavaScript converts
  badly or to nothing; the operator saves it as a PDF and uploads that.

The fetch function turns every outcome into a failure with a fixed code
itself; it does not rely on the general classification of section 6.9,
which does not know this client's errors. Retried: a failed DNS lookup, a
refused or dropped connection, a timeout, HTTP 429 and 5xx. Permanent: a
blocked address or port, a refused redirect or encoding, a size limit, any
other HTTP error status, a malformed response.

**Document types.** HTML, PDF, plain text, and Markdown. The type is
decided from the first bytes of the content, with the declared type and
the file extension only as tie-breakers for text. Anything else fails the
job as `unsupported_type`. Word documents are left out.

**Conversion** runs in the job's child process, which the supervisor kills
at the deadline (five minutes for ingest).

- HTML: `trafilatura`, which keeps the article and drops navigation,
  scripts, and raw HTML, and outputs Markdown with headings, lists, tables,
  code blocks, links, and images as `![alt](url)`. It is given the bytes
  already fetched and is never given a URL to fetch.
- A small adapter of ours runs before it and owns what the library does
  not promise: every article image keeps a reference, including images
  whose address has no file extension, lazy-loaded ones (the real
  address in `data-src` or `srcset`), and ones wrapped in a `button`,
  `picture`, `span`, or `noscript` element, and each address is made
  absolute against the document's base or the final URL. An uploaded HTML file has
  no final URL, so its relative image addresses cannot be captured.
- Title, site name, and date from the page's metadata fill the report's
  title, publisher, and publication date, each only if it is still empty
  when the job stores its result.
- PDF: `reportpdf`, our own layout library on PDFium (see the decision
  below), with its prose written unescaped (`escape="structure"`) so that
  a path or a defanged address is in the text exactly as printed. No OCR. A
  scanned PDF with no text layer therefore fails as `conversion_empty`.
  At most 500 pages; more fails as `too_large`. An encrypted or unreadable
  PDF fails as `conversion_failed`. The title is the first top-level
  heading, or failing that the file's title field; a PDF's creation date
  is not taken as the publication date.
- A figure in a PDF is a region of a page, not an embedded image object:
  a process tree drawn as vector graphics is a figure too, and image
  objects can come in pieces or with separate masks. Each region the
  converter reports becomes a line
  `![](pdf-figure:PAGE:X0,Y0,X1,Y1)`. The reference carries everything
  needed to find the region again, so nothing else has to be kept between
  conversion and capture. Page numbering, the coordinate system (origin,
  rotation, crop box), and the rendering resolution are fixed ("PDF
  converter" and "Figure capture" below), because a reference is frozen
  at confirmation.
- Text and Markdown: decoded and cleaned by the text rules below.
- Decoding, for HTML, text, and Markdown: a byte order mark decides;
  otherwise the character set of the response header, then the one the
  HTML declares; otherwise UTF-8. An unknown character set name is treated
  as UTF-8. Undecodable bytes are replaced.
- The child gets an address space limit (`RLIMIT_AS`, 4 GiB), set before
  any document is parsed. It is a new optional field on a handler, used by
  both handlers of this step.
- The libraries' own diagnostics are turned off before any input is
  handled: the loggers of the converter libraries, and any message and
  warning output of their own, as PyMuPDF has. They can contain URLs and
  document text, and the scrubbing of section 8.4 covers only the
  database libraries. A test submits a URL with a marker in its query and
  a malformed document, and checks that the marker reaches no log.

**Why these converters.** Both were chosen on a trial with six report
PDFs and four vendor pages, each converted in a child process under the
memory limit.

- For PDFs, PyMuPDF 2.1 gave the best structure (222 headings and 53 code
  blocks across the six, with pictures, captions, tables and page
  furniture labelled), at 3 to 14 seconds and about 400 MB a document,
  but is licensed AGPL or commercially. A permissively licensed pair,
  `pdfplumber` for the text and `pypdfium2` for the figure regions, with
  about sixty lines of rules of our own, took 0.5 to 4 seconds and 60 to
  265 MB, but found 64 headings and no code blocks, left one line for
  each printed line, and counted embedded image objects where PyMuPDF
  reported figure regions: closing that gap means writing a layout
  engine. That engine is
  `reportpdf` ("PDF converter" below).
- For HTML, `trafilatura` (Apache-2.0) gave good text and metadata for all four pages
  but kept an image only in some markup: none of the five on a page that
  wraps each in a `button`. With the adapter described above (real
  address, wrapper removed, a stand-in address ending in `.png`) every
  article image was kept and navigation and related-post images were
  dropped.

**Text rules.** Line numbers are citation coordinates, and analysts copy
commands out of this text, so the text is changed as little as possible.

- A line is exactly the text between `\n` characters: the lines are
  `text.split("\n")` and the line count is the number of `\n` plus one.
  One function yields the lines for confirmation, figure discovery,
  extraction numbering, and the source endpoints.
- Not allowed in the text: `\r`, and every control character other than
  `\n` and tab, and the other characters Python's `splitlines` treats as
  line ends (form feed, vertical tab, U+001C to U+001E, U+0085, U+2028,
  U+2029).
- Converter output is cleaned to meet that rule: `\r\n` and `\r` become
  `\n`, the other line-end characters become a space, and remaining
  control characters are removed. The original bytes are kept, so nothing
  is lost.
- A draft an operator saves is checked, not rewritten, apart from `\r\n`
  and `\r` becoming `\n`. A save with a disallowed character is refused
  with the line it is on. Unicode is not normalized, and newlines at the
  end are kept, so a command pasted into the draft is stored exactly.
- Limits: 2 MiB as UTF-8 and 50,000 lines. Text that is empty or only
  whitespace fails conversion as `conversion_empty`, and cannot be saved
  or confirmed. Figure references do not count as text, so a scanned PDF
  that yields only figures is empty.

**What the ingest job stores**, in its final transaction: the blob and
content hash (URL reports), final URL, detected MIME type, the converted
Markdown, a copy of it as the draft at revision 1, any metadata it filled
in, and the report state `awaiting_review`. No next job. `snapshot_hash`
stays unused: for a URL report the original bytes are the page as fetched.

**Review.** For operators unless noted:

- `GET /reports?state=` lists reports; `GET /reports/{id}` returns
  metadata and state. Both are open to `reader`.
- `GET /reports/{id}/draft` returns the draft and its revision number.
  `GET /reports/{id}/converted` returns the converter's output, unchanged
  by edits, for comparison.
- `GET /reports/{id}/original` downloads the original bytes as an
  attachment with a safe filename, a generic content type, and `nosniff`,
  so a browser never renders them. The operator needs the original beside
  the conversion.
- `PUT /reports/{id}/draft` replaces the draft, in `awaiting_review` only.
  It carries the revision it was based on and is refused as a conflict if
  the draft has moved on; a save adds one to the revision. The request
  body is capped before it is parsed, and the text rules are applied, so
  what the operator reads back is what confirmation will freeze.
  `report.draft_revision` is a new column.
- `PATCH /reports/{id}` edits title, publisher, and publication date. Tags
  wait for the endpoint step.
- `POST /reports/{id}/confirm` carries the revision and conflicts the same
  way. Under the report's row lock it writes the draft as the confirmed
  text with its line count and time (frozen from then on by the existing
  trigger), after checking it against the text rules once more, sets the
  state to `capturing_figures`, and queues the `figure_capture` job. Only
  an `awaiting_review` report can be confirmed.
- `DELETE /reports/{id}`. Locks the report, then its jobs, deletes the
  report (the cascade of section 5.2a), then removes its blobs through the
  storage interface. A running job of that report loses its row, so its
  child can store nothing, and the supervisor kills it at the next
  heartbeat.

A failed ingest is retried with the existing `POST /jobs/{id}/retry`.

**Figure capture.** Queued by confirmation, not by a request; section
8.2's `POST /reports/{id}/figures/capture` is dropped, and a failed capture
is retried like any job. A capture that succeeded is not run again.

- Discovery reads the **confirmed** Markdown and takes every image
  reference in it, in order, leaving out those inside fenced code blocks
  and code spans (an indented code block is not recognised; a span is
  looked for within one line). A reference is the inline form
  `![caption](address)`; the reference-style form `![caption][label]` is
  not recognised, and neither converter writes it. A figure's anchor line is the line its reference is on, and an
  image the operator deleted from the draft is not captured.
- An `http(s)` reference is fetched with the fetch function above. A
  `pdf-figure:` reference is operator-editable text, so it is parsed
  strictly: accepted only on a PDF report, with a page that exists and
  finite, ordered coordinates of a nonempty box inside that page. The size
  of the rendering is worked out first, and a region over the pixel limit
  is skipped without being rendered. A `data:` reference is decoded
  strictly. Anything else is skipped.
- Each image is decoded with Pillow under a 50 megapixel limit and
  re-encoded as a lossless RGB or RGBA WebP with metadata dropped, scaled down to
  fit 4,096 pixels on the longer side. For an animation the first frame is
  used. SVG is skipped. The original bytes and the WebP are both stored as
  blobs. The WebP has the pixels a PNG would, in about half the bytes;
  figures captured before migration 0017 have a PNG, served as such, until
  `llm-tradecraft-admin figures recode` re-encodes them (not one that is
  also the figure's original). A caption is the reference's alt text, if any. Decoding is
  limited to PNG, JPEG, GIF, WebP, and BMP. A region of a PDF has no
  bytes of its own, so its rendering is stored as both; it is rendered at
  up to 200 dots per inch within 16 megapixels.
- Budget: 100 references, 10 MiB per image, and 512 MiB for everything the
  job keeps (originals plus our copies). Images are handled one at a time and
  only the encoded results are kept. References beyond a limit are
  skipped and counted. An image fetch gets 30 seconds in total. The job
  stops fetching after ten minutes and counts the references it did not
  reach as skipped, well inside the 15 minute deadline at which the
  supervisor kills it.
- An image that fails for a permanent reason (blocked, not found, not an
  image, too large) is skipped and counted by reason. One that fails for a
  transient reason makes the job retry; on the job's last attempt it is
  skipped and counted instead, so a host that stays down does not fail
  the report. A crash or a kill at the deadline still fails the job.
- Two references whose captured bytes are identical become one figure, at
  the first position.
- Ordinals follow document order over the captured figures and are never
  renumbered, so `F3` is the third captured figure for good.
- Images smaller than 64 pixels on either side are marked `irrelevant` by
  `heuristic`. The rest stay `undecided`.
- Final transaction: the figure rows and blobs, and the report state
  `awaiting_figure_selection`. Only when the confirmed text has no image
  reference at all does the report go straight to `enriching` with the
  `extraction` job queued. If references existed and none was captured,
  the operator still has to look and confirm.

**Figure selection.** For operators:

- `GET /reports/{id}/figures` lists a report's figures, with the capture
  job's counts: references found, captured, and skipped by reason. These
  are fixed counters read from that job's run metadata.
  `GET /reports/{id}/figures/{ordinal}/image` serves the normalized copy
  (`image/webp`, or `image/png` for a figure not yet re-encoded),
  never the original bytes, with `nosniff`.
- `PUT /reports/{id}/figures/{ordinal}` sets `relevant` or `irrelevant`,
  with source `operator`.
- `POST /reports/{id}/figures/confirm` requires that no figure is
  `undecided`, sets the report to `enriching`, and queues
  `figure_enrichment` with the IDs of the relevant figures in its payload,
  or `extraction` if none is relevant.

Both writes lock the report and are allowed only in
`awaiting_figure_selection`, so a page left open cannot change a selection
after it was confirmed. Changing relevance later has consequences for the
evidence and is not designed here.

Until the model stages are built no worker has a handler for those two
kinds, so the queued job waits. It is the visible end of this step.

**Failure codes added:** `fetch_blocked`, `fetch_failed`, `fetch_status`,
`too_large`, `unsupported_type`, `conversion_failed`, `conversion_empty`.

**Run metadata** holds byte counts, the detected type, the number of
redirects, converter name and version, and figure counts. No URL and no
report text.

**New dependencies:** `trafilatura`, `reportpdf` (which brings `pypdfium2`
and `pillow`), and `curl-cffi` (which brings `cffi` and `certifi`).

**Schema changes** (migration 0009): the `request_receipt` table and
`report.draft_revision`.

**Left out:** a headless browser, OCR of scanned PDFs, Word documents, SVG
figures, adding a figure by hand, re-running a capture that succeeded, a
warning at intake that the same URL is already in the corpus (duplicate
detection is a later stage), and an outbound proxy for fetches.

**PDF converter:** `reportpdf`, a separate library written for this
purpose: rule-based layout analysis on `pypdfium2`, Apache-2.0. AGPL and
local models were ruled out, which excluded PyMuPDF and Docling. On the
six trial PDFs version 0.2.0 found 180 headings and 64 code blocks at 0.6 to 2.8
seconds and under 120 MB each. Its coordinate system is the one figure
references use: points, origin at the top left of the page as displayed
(its crop box, after the page's rotation), x to the right and y down,
pages from 1. It stays a separate project, released on PyPI; it is
installed from there, and the lock file holds the version.

**Also decided:** no headless browser, with PDF upload as the way
around JavaScript pages; figure capture starts at confirmation and is not
re-run once it succeeds, and finishing selection queues figure enrichment when a figure is
relevant and extraction otherwise; uploads as a raw request body; idempotency keys are
optional and deleting a report frees its key; fetches go to ports 80 and
443 only.

### 6.11 Model stages

**Built** (no migration): the model client, figure enrichment, extraction,
normalization, technique mapping, attribution (migration 0018, below),
targeting (migration 0021, below), entity resolution, indexing, quality scoring, and publication. A report now runs from figure selection to
`ready`.

**Client.** One function makes one chat request to the proxy and returns
the parsed answer, the alias, the provider model the alias resolved to
(the proxy's `x-litellm-model-name` response header, else the model named
in the answer), and the token counts. Where the proxy reports them, it
also returns how much of the input was read from the provider's prompt
cache, how much was written to it, and how much of the output was
reasoning; a job that calls a model puts these in its run metadata
(`cached_input_tokens`, `cache_write_tokens`, `reasoning_tokens`), summed
over its calls, and leaves out a count that no call reported. Every request
asks for strict JSON schema output; a provider that cannot give it is not usable for a stage.
Redirects are not followed, so the key goes only to the configured
address. Nothing the proxy or a model sends back is logged or stored in an
error. Outcomes:

| What happened | Result |
| --- | --- |
| Proxy unreachable, timeout, 408, 5xx | retried (`network`) |
| 429 | retried after the wait asked for (`rate_limited`) |
| Any other error status | fails (`model_rejected`): address, key, alias, or request size |
| The answer ends with `content_filter`, or is a refusal | fails (`model_refused`); an extraction, a mapping or a brief is asked once more first (below) |
| The answer was cut off at the output limit | fails (`model_output_truncated`) |
| The answer is not JSON, or not the document asked for | retried (`model_output_invalid`) |

**Settings** beyond section 6.7.1: `MODEL_MAX_OUTPUT_TOKENS` (32,000) and
`EXTRACTION_MAX_INPUT_CHARACTERS` (600,000). `MODEL_EXTRACTION`,
`MODEL_FIGURE`, and `MODEL_MAPPING` default to the aliases `extraction`,
`figure`, and `mapping`.

**Figure enrichment** (`figure-1`). Its parameters are the figures the
operator selected. Each gets one call to `MODEL_FIGURE` with the picture
and no surrounding text, answering with a description and a transcription
of the legible text: one call, two fields, not two calls. The picture sent
is at most 2,048 pixels on a side and about 3 MiB, and is a PNG or a JPEG
whatever the stored copy is; the stored copy is
unchanged. Four calls run at a time. A figure the model refuses, cuts off,
or answers unusably stays without a description and is counted; a
transient failure retries the whole job, and every figure is described
again. No call starts after twenty minutes of work; figures not reached
by then stay undescribed and are counted. The job then queues extraction.

**Extraction** (`extraction-3`, document `evidence-1`). One call to
`MODEL_EXTRACTION` with the confirmed text numbered as in section 7.4 and,
after its anchor line, a block for every relevant figure that has a
description. A figure without one is not shown and cannot be cited. Of
the names it takes, `malware` is software made to be malicious, a named
family or a named component of one, and not the file name of a sample
while the report has another name for it. A `tool` is a named program
that exists for offensive or dual use and that the attacker brings to
the host, as the names policy of section 6.13 has it. Not a tool and not
an entity:

- what comes with the operating system, whoever uses it: its programs
  and commands, shells, libraries and programming interfaces (PowerShell,
  rundll32, curl, ssh, WMI), also when it was copied to another system or
  renamed;
- ordinary software and services that were only present, abused or
  imitated (7-Zip, Telegram, GitHub);
- programming languages, runtimes, compilers, packers, build tools and
  code libraries (Node.js, PyInstaller, UPX, Boto3);
- a vendor, a technique or a lure.

The use of one of these is a behavior and what was run is a technical
detail; a name that could be either is not an entity. An address, a
domain or a hash standing by itself is an indicator and no technical
detail, also as the place something was downloaded from; inside a command
line or a script it stays. A step the report states only in its summary
or overview is asked for like any other. The title is not asked for: it
is kept beside the text and has no line to cite.

The first prompt version, `extraction-1`, took what comes with the
operating system as a tool ("built into the system"), and such names
were about 50 of 123 tool names a model was sure are no entities. The
second, `extraction-2`, still took any "software an attacker uses that
others also use": of 96 tool names in the reports extracted under it, 55
were rejected. Evidence stored under an earlier version keeps its names
and its version; nothing is extracted again by itself, because a new
extraction loses the operators' work on the old one (section 6.8).

*The trial of `extraction-3`* (2026-12-07): six reports of the
development corpus, each extracted once with `extraction-2` and once
with `extraction-3` by the same model on the same day, nothing stored.
Tool names that earlier decisions had rejected went from 17 to 5 (Rust
libraries in one report, a remote management product and an agent
framework), bare addresses as technical details from 4 to 0, behaviors
from 148 to 152 and technical details from 216 to 213. Two tool names
that had been resolved were not returned (one a library, one a web
shell). A first wording let the file names of three components through
as malware; the sentence on file names was added and the two reports
with such names were extracted again, and the counts here are of those
two answers and the first four. One answer per report and prompt:
differences of a name or two are within what two runs of one prompt
give. A
report longer than the input limit fails as `report_too_long`; splitting a
long report is not designed. The job refuses to start, before any call,
when no ATT&CK release is imported.

**A refused request is asked for once more**, in the extraction, the
technique mapping and the brief drafting jobs (`llm/refusal.py`). A
provider's safeguards decline some requests for one report and answer
others: of three identical extraction requests for one report,
`anthropic/claude-sonnet-5.5` answered two and declined one,
and drafting showed the same on the direct route (section 9). So the
first refusal queues the job again, with the usual wait, and a refusal
straight after a refusal fails it as before. The job knows of the earlier
refusal from its own `error`, which a job queued again keeps. It stays
within the job's three attempts: a refusal on the last one fails. A new
job made by `POST /jobs/{id}/retry` starts the count again. A mapping job
of several batches is asked again whole, since nothing of a run is kept
unless every batch was answered. Figure enrichment is as it was: a
refused figure stays without a description and the report goes on.

The answer holds behaviors (statement, classification, confidence,
uncertainties, sources, technical details), technical details tied to no
behavior, entity names, and limitations. A source is a line range or a
figure number. Each item is checked on its own:

- A citation must be one well-formed line range inside the report or one
  figure the model was shown. A technical detail or an entity whose
  citation fails is left out. A behavior keeps its valid citations and is
  left out when none remain, with its details.
- Text must be storable and within limits (2,000 characters for a
  statement, 8,000 for a detail's value). An item that breaks them is left
  out, not shortened.
- A name is kept once per kind, ignoring case.
- At most 300 behaviors, 1,000 details, 500 names.

What is left out is counted in the run metadata; what is kept is stored as
the extraction's document. An answer that is not a document at all is
asked for again. That a detail's value appears in the lines it cites is
not checked: Markdown escaping and line wrapping would fail true values.

The extraction is stored but is not the report's active one. That is set
by publication at the end of the chain (section 6.9).

**Normalization.** No model. In one transaction the document becomes
behavior, citation, technical detail, and mention rows, figure numbers
becoming figure IDs. It refuses an extraction that already has rows. It
queues technique mapping with the extraction and the current ATT&CK
release fixed in the parameters, and fails as `attack_not_imported` when
there is none.

**Technique mapping** (`mapping-2`). The release named in the parameters
is used, even if another has become current since. The system message is
the instructions followed by every technique of that release that is
neither revoked nor deprecated, one per line as ID, name, and tactics:
about 38,000 characters for ATT&CK 20.1, identical for every call against
one release. The user message is a batch of at most 40 behaviors, each as
its number, its statement, and up to ten of its technical details.
Batches are sent one after the other. The answer is a list of mappings:
behavior number, technique ID, classification (supported or inferred),
confidence, and a one-sentence rationale. Each is checked on its own and
left out, and counted by reason, when:

- it is malformed, or names a behavior that was not in the batch;
- its technique is not in the list sent, which covers invented IDs and
  revoked or deprecated ones;
- it is inferred with low confidence (`weak`): a guess, which the prompt
  asks the model not to give;
- it repeats a behavior and technique already given;
- its behavior already has eight mappings.

*What the prompt asks for.* Every technique that the statement or its
details show, and at least one for a behavior that says what was done.
`supported` is a technique the behavior shows; `inferred` is one it does
not spell out but could hardly have been done without. Left out are a
technique that is only a possible reading, how a tool, a file, an account
or infrastructure was once obtained or staged (unless the behavior states
that), and a mechanism nearly every program uses, such as the system's
API or a web protocol, where it is only the means. A command interpreter
that the behavior names is mapped. A technique or one of its
sub-techniques is given, not both.

*Why.* The first version, `mapping-1`, asked for "a likely reading" as
`inferred`. Of 4,970 active mappings made under it, 1,218 were inferred
and 1,003 of those of low confidence: implied resource development,
Native API, Ingress Tool Transfer, Masquerading. Somebody who looks a
technique up wants the behaviors that show how it is done.

*The trial of `mapping-2`* (2026-12-07): the 149 stored behaviors of
the six reports above, mapped once with `mapping-2` and compared with
their stored `mapping-1` run by the same model. Mappings went from 370 to
273 (2.5 to 1.8 a behavior), 14 of them dropped by the check as `weak`.
Mappings that were supported with high confidence stayed at 156; inferred
ones went from 98 to 11. Six behaviors were left with no technique, among
them the operators' test machines and a staged package release. Three
earlier wordings were tried and dropped: two that said most behaviors are
one technique lost the main technique of some (a web shell kept only as
Web Protocols), and one with an example of a web shell was refused
eight times in eight for one report. That report is refused six times in
eight under `mapping-1` and under `mapping-2` alike.

*The development corpus mapped again* (2026-12-07, 77 ready reports).
72 were mapped with `mapping-2`; five were refused by the provider four
times each and keep their `mapping-1` run. On the 72, mappings went from
4,570 to 3,426 (2.3 to 1.7 a behavior), inferred ones from 1,112 to 69,
and those supported with high confidence from 1,797 to 1,777. The check
dropped 195 as `weak` and 7 over the limit of eight. Behaviors with no
technique rose to 214 of 1,973, from under 50: more than the trial's six
of 149 foretold. Most describe how a malware works inside (its logs, its
licence key, a local listener); some have a technique that the prompt
now misses.

A rationale that cannot be stored or is longer than 1,000 characters is
left out and its mapping kept. An answer that is not a list of mappings is
asked for again, and a cut-off batch, or one refused twice in a row (see
"A refused request is asked for once more" above), fails the job: every
behavior is mapped or none is. A run records one model, so when two
batches are answered by different models, the alias having been repointed
in between, the job is retried from the first batch (`model_changed`).

One transaction then stores a mapping run and its rows. Active mappings of
the same extraction from earlier runs are marked inactive first, so a
second run replaces the first (section 6.8). An extraction with no
behaviors makes no call and stores no run. What follows depends on the
extraction: if it is already the report's active one, this was a mapping
of published evidence and the chain ends; otherwise entity resolution is
queued.

**Entity resolution.** No model. In one transaction that takes the
reference-data lock before its report, each unresolved
mention of the extraction whose name equals an alias of an entity of the
mention's kind, ignoring case, is marked resolved and the report linked to
that entity through the mention (section 6.4). A name on
the list of names that are never an entity of its kind is rejected, and
a name taken as a tool or as malware that only an entity of the other
of the two has is resolved to that entity: ATT&CK lists as malware much
of what a report calls a tool (the order of precedence, section 6.13).
Each other mention gets
candidates, at most ten: entities with an alias that matches once both
names are reduced to their letters and digits. That finds `Cobalt-Strike`
for `Cobalt Strike` (reason `similar_name`), and an exact name held by an
entity of another kind (reason `other_kind`), which for a name that waits
is an actor's against software. A mention an operator reopened can also
have an entity of its own kind with exactly the name (reason
`same_name`), or of the other software kind (`other_kind`), since
nothing resolves it. A candidate
records the entity, its kind and name, the alias matched, and the reason.
Candidates resolve nothing. No model is asked in this stage; where names
are decided by a model, a job of its own asks after the report is
published (section 6.13).

Links from behaviors to names are not made by this stage: attribution
makes them, before it.

**Attribution** (`attribution-1`, migration 0018). It runs after
technique mapping and before entity resolution. Its parameter is the
extraction. A model reads the report as extraction read it, numbered and
with its figure notes, then the extraction's names (`N4: actor | APT41`)
and its behaviors (`B12 [lines 40-44]: statement`), and answers for each
behavior the numbers of the names it belongs to. One request is made for
a report, with `MODEL_ATTRIBUTION`, or the extraction alias when that is
not set. Evidence with no behavior or no name asks no model and still
records a run, so that it counts as attributed.

*What the prompt asks for.* An actor is given a behavior when the report
says the actor did it, or when the behavior is part of an intrusion the
report attributes to that actor; in a report about one actor's activity
those behaviors are that actor's also where the sentence does not repeat
the name. An actor named only for comparison, as an overlap, as an
earlier user of a tool, in a list of groups or as background gets none. A
tool or a malware family is given the behaviors done with it or by it.
The model goes by the cited lines and the text around them, never by
what it knows of the name.

*The check.* An item is left out and counted by reason when it is
malformed, names a behavior or a name that was not sent, repeats a pair
(a behavior given twice has the names of both rows),
or gives a behavior more than twelve names. An answer of which every
item was left out is asked for again, as one of the wrong shape is: it
would take the names off every behavior. An empty list is an answer.

*What is stored.* An `attribution_run` row (prompt version, alias, model,
tokens, the job) and a `behavior_mention` row for each pair, in one
transaction that first deletes the pairs of the extraction's earlier
run. Runs are kept; only the newest run's pairs are. A pair is of the
name as the report writes it, not of an entity: the entity is whatever
that mention is resolved to when it is read, and a rejected name is a
name of no behavior. So resolving, reopening and deleting an entity
change nothing here.

*Failure.* In the chain a failure fails the report, as any stage does.
A run over evidence that is already published (below) leaves the report
`ready` and the earlier pairs in place, and does not keep the name job
from that report.

*Running it again.* `POST /reports/{id}/attributions` (operator, audited
as `report.attribute`) queues a run over the active extraction of a
`ready` report; it ends there and queues nothing after it.
`llm-tradecraft-admin attribution queue` does it for every `ready` report
whose active extraction has no run, oldest first: `--limit N` for a
part, `--report ID` for one, `--again` to replace a run. A report with a
queued or running job, or whose newest job failed in the chain, is
passed over and named; so is one whose newest job is a failed
attribution, unless it is asked for with `--report`, since every run
would otherwise queue it again before the others.

*What reads the pairs.* The evidence (`actors` and `tools` on a behavior,
and `attribution`, the newest run or null: section 8.1a); search's
`actors` and `tools` filters and a hit's `actors` (section 7.3a); the
count of an entity's behaviors in each of its reports (`behaviors` in
`GET /entities/{kind}/{id}`: 0 for a report that only names it, null for
one with no run); and the brief draft, which is given the names of the
behaviors offered to it instead of every name of the report, when the
report has a run.

**Targeting** (`targeting-2`, migration 0021). It runs after attribution
and before entity resolution, and is built as attribution is: a stage of
its own, so that it can run over evidence that is published without
making new behaviors. Its parameter is the extraction. A model reads the
report as extraction read it, numbered and with its figure notes, then
the extraction's actor names (`N1: APT41`; software attacks nobody and is
not listed), and answers with the report's targets. One request is made
for a report, with `MODEL_TARGETING`, or the extraction alias when that
is not set. A report with no actor name is read all the same.

*The lists.* A target is a `sector`, a `country` or a `region`, and its
value is from a fixed list (`llm_tradecraft_db.targets`): sectors are
the STIX 2.1 `industry-sector-ov` values (34), regions its `region-ov`
values (29, the UN M49 regions, each with the region it is part of),
countries the ISO 3166-1 alpha-2 codes (249), each with the M49 region
it lies in. The lists are code. The database checks a sector and a
region against the list and a country for the shape of a code; adding a
sector or a region is a migration. ATT&CK was looked at as a source and
has nothing to import: groups and campaigns carry no sector or country
field and no `targets` relationship, only prose.

*What the prompt asks for.* One target for each sector, country or
region that the report says was attacked or aimed at, at each place
where it says so of a different actor, with the report's own words
(`as_written`), one source location, and the numbers of the actor names
the report says attacked it. The narrowest sector the text supports; a
country when it is named and a region only when the report names the
region and not its countries; `Middle East` is `western-asia`, and
`worldwide` or an alliance of states is no region. An actor is given as
attribution gives one: in a report about one actor's activity the
victims are that actor's, and an actor named for comparison has none.
Not a target: where an actor is from or who sponsors it, where the
publisher or a vendor is, where infrastructure is hosted, the theme of a
lure or the organization impersonated, the maker of an exploited
product, and general background. Since `targeting-2` also not: the
victims of an earlier campaign the report recalls, and an organization
that is only exposed or that the report suspects was attacked without
saying so; and an actor is given only where the report attributes the
attack to it, not for a possible link or an overlap. The model goes by
the report, never by what it knows of an actor. A report that names no victim is answered
with an empty list.

*The check.* An item is left out and counted by reason when it is
malformed, has a value that is not on its list (a country is matched in
any case, a sector and a region in lower case), or cites lines outside
the report or a figure the model was not shown. The same kind and value
at the same place is one statement with the actors of both. A name that
was not sent is left off its target, and the target stays. More than 60
statements are cut. The report's words are cut to 200 characters. An
answer of which every item was left out is asked for again, as one of
the wrong shape is: stored, it would take away the targets of the run
before. An empty list is an answer.

*What is stored.* A `targeting_run` row and a `target` row for each
statement, with a `target_mention` row for each of its actors, in one
transaction that first deletes the targets of the extraction's earlier
run. Runs are kept; only the newest run's targets are. A target is
linked to the name as the report writes it, as a behavior is, so
resolving, reopening and deleting an entity change nothing here, and a
rejected name is an actor of no target. A target with no actor is one
the report gives to nobody it names.

*Failure and running it again* are attribution's. In the chain a failure
fails the report. `POST /reports/{id}/targetings` (operator, audited as
`report.target`) queues a run over the active extraction of a `ready`
report, and `llm-tradecraft-admin targeting queue` does it for every
`ready` report whose active extraction has no run, with `--limit`,
`--report` and `--again` as the attribution command has them. A failed
run over published evidence leaves the report `ready` and its earlier
targets in place, and holds back neither the name job nor a later
queue of either stage.

*What reads the targets.* The evidence (`targets`, and `targeting`, the
newest run or null: section 8.1a), the search filters `sectors` and
`locations` (section 7.3), the count of targets (section 8.1b), and what
follows.

*Whose a target is.* Only the link from a target to the actor names the
report gives it to is stored. The rest is derived when it is read
(`llm_tradecraft_db.search.targeting`), so an operator's later decision
about a name changes it at once:

- An actor's targets (`targets` of `GET /entities/actor/{id}`) are those
  linked to a name resolved to it, in the active extraction of any
  report.
- A behavior's targets (`targets` on a behavior, wherever one is served)
  are the targets of its extraction that are linked to an actor name the
  behavior belongs to: the same name, or another name resolved to the
  same entity. The report says the actor attacked them; nothing says the
  behavior was used on each. A target the report gives to no actor stays
  the report's and is no behavior's, and a behavior with no actor has
  none.
- A tool's or a malware family's targets are those of the behaviors done
  with it. They are two steps from the report's words: the report says
  an actor used the tool in a behavior, and that the actor attacked the
  target.

**Indexing.** Its parameter is the extraction. It splits the confirmed
text into sections and embeds each section and each behavior of the
extraction with `MODEL_EMBEDDING` (default alias `embedding`). The
full-text columns need nothing from it; the database generates them.

- A section is a heading and the text under it. A `#` line inside a fenced
  code block is not a heading; a block ends only at a fence of the same
  character at least as long as the one that opened it. A heading with no text of its own, such as
  one directly above a sub-heading, makes no section. Text before the
  first heading is a section without a heading.
- A section longer than 4,000 characters is cut into pieces, at a blank
  line where there is one; each piece carries the heading. A single line
  longer than that is a piece of its own. A text with more than 2,000
  sections is cut by size alone.
- Each section stores its heading, its text, and the line range it covers
  in citation line numbers; the first piece under a heading starts at the
  heading line.
- A section is embedded as its heading, a blank line, and its text; a
  behavior as its statement. At most 8,000 characters of a text are sent.
  Requests carry 32 texts, the input type `search_document`, and the width
  1024. An answer that is not one vector of that width per text is asked
  for again (`model_output_invalid`).
- The model ID stored with each vector is the one the proxy names in the
  response header, as for chat calls. A model that is not registered
  (section 7.1a) fails the job with `embedding_model_not_indexed`, since
  its vectors would be stored and never found. Requests answered by two
  different models are retried (`model_changed`).
- Storing replaces the report's sections, and their embeddings with them,
  and writes the behaviors' embeddings, in one transaction. The confirmed
  text never changes, so a second run writes the same sections again.

The job's metadata records the alias, the model, the counts of sections,
behaviors, and requests, and the input tokens. For a report of 21
sections and 18 behaviors: two requests, 11,688 tokens, 1.2 seconds.

**Quality scoring and publication** (`quality-1`). No model. The score is
from 0 to 1, a weighted sum of five parts, each a count divided by the
count at which the part is full:

| Part | Counts | Full at | Weight |
| --- | --- | --- | --- |
| `technical_details` | technical details of the extraction | 15 | 0.30 |
| `commands` | those that are command lines or scripts | 5 | 0.25 |
| `supported_behaviors` | behaviors the report states | 15 | 0.25 |
| `figures` | relevant figures with a description | 3 | 0.10 |
| `cited_text` | share of non-blank lines cited by a behavior or detail | 0.25 | 0.10 |

Inferred behaviors are counted in the breakdown and add nothing. The
numbers are a first guess, to be set against scored reports. The breakdown
stores the version, each part's value, limit, weight, and score, and the
counts behind them.

The same transaction publishes: it writes the score and breakdown, makes
the extraction the report's active one, and moves the report to `ready`.
The operator's override is not touched. It refuses when the report's
active extraction is a newer one, when the extraction has behaviors but no
mapping run, and when the report has no sections. It deletes the
embeddings of the behaviors of the report's other extractions, so vectors
exist for active evidence only (section 6.8). Until this transaction a new report serves no
evidence, and a `ready` report under re-extraction serves its previous
extraction; a failure anywhere in the chain leaves both as they were.

A report's entity links come from mentions, so a link made from a mention
of a superseded extraction stays in the table. Whoever reads links must
keep to mentions of the active extraction, as section 8.5 already says for
actors.

### 6.12 Feed intake

**Built** (migration 0012, the `feeds` package), without two parts of
its design that are left for later (below).

**What it does.** Feeds are polled in code. Each new article is fetched
and converted, and a model judges it against a scope an operator can edit.
What becomes of the article is decided in code from that verdict:

- out of scope: only the feed item is kept, with the verdict. No report
  and no blob.
- in scope with high confidence, from a feed that allows it, not a
  summary of others' research and long enough to be an article (the rule
  is `decide()`, below): a report that is confirmed and has its figures
  chosen with no human step, and goes on through the pipeline to `ready`.
  One with more figures than a limit stops for an operator to choose them.
- anything else in scope or borderline: a report in `awaiting_review`,
  like one an operator submitted.
- an article that is a report already: the item becomes a duplicate of
  that report.

A malicious page can at most push one report into the ordinary pipeline:
the model supplies no URL, no state, and no decision that is used as
given.

**Tables.**

- `feed`: name and URL (each unique), kind (`primary` for a publisher's
  own research, `aggregator` for news about others'), `enabled`,
  `auto_confirm`, the poll interval, the backfill limit, and the state of
  polling (`next_poll_at`, last poll and last success, the last error as a
  code, consecutive failures, the hash of the body last parsed). A CHECK
  refuses `auto_confirm` on an aggregator.
- `triage_scope`: versions of the scope text with their SHA-256. Rows are
  only added; the newest is the active one. The migration seeds the first.
- `feed_item`: one entry of a feed, kept whatever became of it: guid,
  link, the link in normalized form (unique across feeds, so an article
  has one item whichever feed showed it first), title, summary, date,
  `state`, `decision`, `error`, the verdict with the scope, prompt
  version, model and token counts it was made with, its latest triage
  job, and its report. Deleting the report clears the link and keeps the
  item.
- `report` gains `review_mode` (`operator` or `automatic`),
  `normalized_source_url` and `normalized_url`.
- Two job kinds, `feed_poll` and `feed_triage`, that carry no report. A
  partial unique index allows one queued or running poll per feed and one
  triage per item.

| Item state | Meaning |
| --- | --- |
| `new` | waits for a triage job |
| `triaging` | a triage job has it |
| `ingested` | it created a report (`decision` says how: `auto`, `review`, or `operator`) |
| `out_of_scope` | judged and left out (`decision` `reject`) |
| `duplicate` | its article is a report already |
| `skipped` | older than a new feed's backfill limit; never judged |
| `failed` | its triage job failed or was cancelled; `error` holds the code |

**Normalized addresses** (`ingest/urls.py`). Lower-case scheme and host,
no default port, no fragment, no `utm_*`, `fbclid`, `gclid`, `mc_*` or
`ref` parameter, the query sorted, no trailing slash, percent-escapes in
upper case. The result is only ever compared; nothing is fetched from it.
The migration fills the two report columns for existing reports.

**The parser** (`feeds/parse.py`) reads RSS 2.0, Atom and RSS 1.0 (RDF)
as untrusted input: entities are not expanded, no DTD is loaded and
nothing is fetched; at most 500 entries are read; a title is cut to 500
characters and a summary, with its markup removed, to 2,000; a link is
resolved against the address the feed came from and must have a form the
fetch function accepts (`http` or `https`, a standard port, no user
name). Where the name leads is checked only when the article is fetched.
It is strict: what is not well-formed XML is not a feed.

**The scheduler** is a third service in Compose, `scheduler`, built from
the same Dockerfile. It runs `llm-tradecraft-admin feeds tick` every five
minutes in a shell loop. The tick is quick, holds an advisory lock so that
one runs at a time, fetches nothing and calls no model. It:

1. queues a `feed_poll` job for each enabled feed that is due and has no
   poll queued or running, and moves `next_poll_at` forward at once;
2. repairs any items still waiting for a failed, cancelled or missing job;
3. hands out `feed_triage` jobs for `new` items, newest first, while fewer
   than `FEED_TRIAGE_DAILY_LIMIT` triage jobs were created in the last 24
   hours and fewer than `FEED_TRIAGE_MAX_IN_FLIGHT` are queued or running.

While `FEEDS_ENABLED` is false, the default, the tick prints one line and
opens no database connection. The worker runs the jobs with its usual
leases, retries, and limits; the worker loop is unchanged.

**The poll job** downloads one feed (at most `FEED_MAX_BYTES`, 5 MiB by
default) and stores the entries it has not seen. A first poll makes only
the newest `backfill_limit` entries `new` and the rest `skipped`; a later
poll stores at most `FEED_MAX_NEW_ITEMS_PER_POLL` and leaves the rest for
the next. A body with the hash of the one last parsed is not parsed
again, unless that poll left entries over. A poll that
fails is a result, not a failed job: the failure's code is written on the
feed, and the feed waits a full interval. Polls store one at a time.

**The triage job** runs before a report exists. A terminal failure or
cancellation marks the waiting item `failed` in the same transaction,
with the job's failure code or `cancelled`. This also covers manual
triage when the scheduler is off. Migration 0020 repairs items left
waiting by earlier versions.

- `read` takes the item's link and the active scope.
- `work` fetches and converts the article with the code of the ingest job
  (`acquire`), then asks `MODEL_TRIAGE` once (prompt `triage-1`). The
  system message holds the instructions and the scope; the article is the
  user message, cut to `TRIAGE_MAX_INPUT_CHARACTERS`, each line prefixed,
  between markers, and declared untrusted data. The answer is a strict
  JSON verdict: `scope` (`in_scope`, `borderline`, `out_of_scope`),
  `confidence`, `article_kind` (`primary_research`, `incident_report`,
  `news_summary`, `advisory`, `marketing`, `other`), reasons, a summary,
  behaviors and names. An answer of another shape is asked for again. A
  first refusal queues the job again (section 6.11); a second is a result,
  and the article goes to review without a verdict.
- `store` first takes an advisory lock on the normalized link and the
  normalized final address, then locks the item, which must still be this
  job's. If a report has either address, as the one it was submitted with
  or the one its content came from, the item becomes its duplicate. The
  URL submission endpoint takes the same lock before it creates its
  report. Otherwise `decide()` is applied, with the feed's `auto_confirm`
  as it is at that moment.

`decide()` (`feeds/decide.py`) is a pure function. It returns `reject`
for `out_of_scope`; `auto` when the scope is `in_scope`, the confidence
is at least `FEED_AUTO_CONFIRM_MIN_CONFIDENCE` (`high`), the kind is not
`news_summary`, `FEED_AUTO_CONFIRM` is on, the feed's `auto_confirm` is
on, and the text has at least `FEED_AUTO_MIN_MARKDOWN_CHARACTERS`
characters; and `review` for everything else, a refusal included.

With `FEED_REVIEW_QUEUE` off, nothing waits for review: an article whose
decision is `review` gets no report. Its item ends as a rejected one does
(`out_of_scope`, decision `reject`), with the code `review_queue_off` as
its error, or `model_refused` if the model declined, and with the model's
verdict, which tells it from an article that is out of scope. An operator
can still make a report of it with `feeds submit ID`. Together with
`FEED_AUTO_CONFIRM=false`, or for a feed whose `auto_confirm` is off,
this means that no report is made at all.

A report is created as the ingest job leaves one: the blob, the final
address, the converted text as draft revision 1. What the page does not
say about itself the feed says: the item's title and date, and the feed's
name as publisher.

**The automatic path.** For `auto`, the same transaction then confirms
the draft as an operator's confirmation would (`review.confirm`), inside
a savepoint, with `review_mode` `automatic`. If the text breaks the text
rules or the confirmation conflicts, the savepoint is rolled back, the
report waits in review as if nothing had been tried, and the item records
the reason as a code. With `FEED_REVIEW_QUEUE` off the report is taken
back as well, and the item is left out as above. Figure capture then decides the figures of an
automatic report itself: a figure under `FEED_AUTO_FIGURE_MIN_SIDE` pixels
on its smaller side is `irrelevant`, the others `relevant`, all by
`heuristic`, and the first model stage is queued. A report with more than
`FEED_AUTO_MAX_FIGURES` figures waits in `awaiting_figure_selection`,
whatever `FEED_REVIEW_QUEUE` says: it is confirmed already.
Every job and audit row of the automatic path names `feed-intake`.

**An operator's way on** is the admin command, and the endpoints below
for what the feed pages do: `feeds add`, `list`, `enable`, `disable`,
`delete NAME`, `import FILE.toml` (the seed list is `deploy/feeds.toml`),
`test URL`, `items`, `show ID`,
`retriage ID` (a new triage job for a failed or rejected item; the generic
retry of a triage job is refused, because the item has to point at the
job that judges it), `submit ID` (a report of a failed or rejected item,
through an ingest job, ending in review), and `scope show` and
`scope set FILE`.

**The endpoints** (`api/routes/feeds.py`, for the feed pages). They
call the functions the admin command calls, and audit under the key's
prefix.

- `GET /feeds` (reader): every feed with how its last read went, how
  many items it has and when a read last found a new one
  (`last_item_at`), and beside the list the three settings every feed
  stands under (`FEEDS_ENABLED`, `FEED_AUTO_CONFIRM`,
  `FEED_REVIEW_QUEUE`). `GET /feeds/{id}` is one feed. A feed's address can
  carry a subscriber's token, so only an operator's key is given it; the
  others get its host name.
- `POST /feeds` (operator) takes what `feeds add` takes. It does not fetch
  the address.
- `PATCH /feeds/{id}` (operator) changes `enabled`, `auto_confirm`,
  `poll_minutes`, `backfill_limit` and `notes`. The feed as it would be is
  checked as a new one is. A new interval counts from the next read: the
  read already planned stays where it is. Address and kind are
  changed by an import only, which knows a feed by its name; nothing
  renames a feed.
- `DELETE /feeds/{id}` (operator) deletes the feed with its items and the
  verdicts on them; the reports made from them stay. The items were also
  the record that an article was seen, so an article another feed shows
  later is judged again. A poll or a triage that is queued or under way is
  left alone: it finds its row gone and writes nothing.
- `POST /feeds/check` (operator) reads the feed at an address and stores
  nothing, as `feeds test` does: how many entries it holds, how many were
  left out for their link, the oldest and the newest date, and the first
  twenty entries. An address that cannot be read as a feed is an answer
  too, with the failure code and its fixed message, not an error. It is
  the one endpoint that fetches inside the request, through the fetcher of
  section 6.10 with the limits a poll has. The transfer has 20 seconds,
  not a job's 120. Looking the host's name up is not under that limit, so
  no more than `FEED_CHECK_CONCURRENCY` checks (2) run at once, and one
  more is answered 503 without waiting. It holds no database connection
  while it fetches.
- `GET /feeds/stats?weeks=13` (reader), optionally for one feed: for each
  feed and each week in which it found items, how many, and what became
  of them. Every item has one outcome (`reports`, `out_of_scope`,
  `duplicate`, `skipped`, `failed`, `waiting`), so they add up to the
  week's items. A report is an item whose state is `ingested`; `auto`,
  `review` and `operator` say how many of the reports by decision. With
  them, the triage tokens of the week's items. A week starts on Monday at
  00:00 UTC and an item counts in the week it was found. An article has
  one item, whichever feed showed it first, so a feed that repeats
  another's articles counts fewer than it shows.
- `GET /feed-items` (operator), by `feed_id`, `state` and `decision`: the
  items with the verdict, what it was made with, and the report an item
  made or is a duplicate of (ID, title, state, `review_mode`). The newest
  article first, those without a date last. That order cannot be paged by
  an ID, so this one list is paged by `offset` and answers with the count
  of all that match. It is the operator's: the titles come from the feeds
  and the verdict is a model's words about an article nobody has read,
  like a report's draft.
- `POST /feed-items/{id}/submit` and `POST /feed-items/{id}/retriage`
  (operator) do what `feeds submit` and `feeds retriage` do, and answer
  with the item and the job. A submit whose article is a report already
  queues no job and answers 200, not 202. An item in another state is a
  409, as is a retriage while `FEED_TRIAGE_MAX_IN_FLIGHT` triage jobs are
  queued or running.

**The report side** (no migration):

- Every report response carries `review_mode`, and `GET /reports` filters
  by it: `review_mode=automatic` lists the reports whose text no person
  confirmed. It says nothing of the figures: those of such a report wait
  for an operator when there are more than `FEED_AUTO_MAX_FIGURES`.
- `GET /reports/{id}` carries `intake`: the feed (ID and name), the feed
  item that made the report, the item's decision, and the verdict. The
  item is the one whose state is `ingested`; an item whose article was a
  report already is that report's `duplicate` and is not it. The verdict
  is given to an operator's key only, as on `GET /feed-items`, and is
  null for the others. `intake` is null for a report that was submitted,
  and for a feed's report once the feed is deleted, since its items go
  with it; `review_mode` still says how such a report was confirmed.
- A job response carries `feed_item_id` for a `feed_triage` job, from its
  parameters. The retry of such a job is still refused (409), and the
  refusal names `POST /feed-items/{id}/retriage`, which is what the Jobs
  page is to offer in its place. It does not yet: its "Retry as a new
  job" on such a job still gets the 409. The item can be gone, with its
  feed; the retriage is then a 404.
- A report's `duplicates` says of each entry whether it has the same
  original bytes (`same_content`), the same address the content came
  from (`same_url`), or both. The field's description had named the
  bytes only.

A retriage, by the command or the endpoint, takes the tick's advisory
lock before the item's row and holds it until it commits. Counting the
triage jobs in flight and adding one is then a single step: two
retriages, or a retriage and a tick, cannot both take the last place. A
tick that finds the lock held leaves its pass out, as it does for another
tick.

**Settings**, all with defaults: `FEEDS_ENABLED` (false),
`FEED_MAX_BYTES`, `FEED_MAX_NEW_ITEMS_PER_POLL` (20),
`FEED_TRIAGE_DAILY_LIMIT` (50), `FEED_TRIAGE_MAX_IN_FLIGHT` (4),
`MODEL_TRIAGE` (the alias `triage`), `TRIAGE_MAX_INPUT_CHARACTERS`
(60,000), `FEED_AUTO_CONFIRM` (true), `FEED_AUTO_CONFIRM_MIN_CONFIDENCE`
(`high`), `FEED_AUTO_MIN_MARKDOWN_CHARACTERS` (2,000),
`FEED_AUTO_FIGURE_MIN_SIDE` (200), `FEED_AUTO_MAX_FIGURES` (30),
`FEED_REVIEW_QUEUE` (true), `FEED_CHECK_CONCURRENCY` (2).

**Failure codes added:** `feed_invalid`, `triage_scope_missing`,
`cancelled`, `auto_confirm_text`, `auto_confirm_conflict`,
`review_queue_off`.

**In more detail.**

*A feed's defaults and limits.* A feed is read every 240 minutes and its first read takes the newest 5
entries, unless it says otherwise. `auto_confirm` is off unless it is
set for the feed. The interval is 1 to 10,080 minutes, the backfill
limit 0 to 500, a name one printable line of at most 200 characters,
notes at most 2,000. A feed file holds `[[feed]]` entries and nothing
else, at most 1,000, with names and addresses unique in the file. The
admin command refuses `auto_confirm` for an aggregator with a message;
the CHECK is the backstop. There are no API keys for single feeds:
everything a feed causes is attributed to `feed-intake`.

*The feed's kind and `decide()`.* `decide()` is not given the feed's kind. An aggregator's `auto_confirm`
is always off, by the CHECK, so the kind adds nothing to the rule.

*Normalized addresses.* An address with a user name or password, with whitespace or with a
control character has no normalized form, as the fetch function refuses
it; nor has one that cannot be parsed. The path and the query are
written as the fetch function writes them (the same percent-encoding,
the host in IDNA form), so that an address as a feed gives it and the
same address as fetched come out alike. Percent-escapes are not
decoded: an unreserved character written as an escape differs from the
character itself.

*The parser.* An entry without a guid, or with one longer than 2,000 characters, is
known by its link; an RSS item with no `link` takes a `guid` that is a
permalink. A title keeps its markup as text and is put on one line; a
summary loses its markup, `script` and `style` with their content.
Characters that are not printable (a direction override, a zero-width
joiner) are removed from titles, summaries and guids. An entry's fields
are read from elements with no namespace or of RSS 1.0, RSS 0.9, Atom
1.0, Atom 0.3, the content module and Dublin Core; others
(`media:title`) are passed over. The limit of 500 counts the entries
read, those left out for their link included. An HTML entity the feed
does not declare (`&nbsp;`) makes it not well-formed. Every parser
failure has one code, `feed_invalid`.

*The poll job.* A feed that was deleted, disabled or given another address between the
poll's read and its store is left as it was; the job succeeds and says
`discarded`. A feed that is disabled when the job starts is not
fetched. On a first poll an entry that is another feed's item already
does not use up the backfill limit. Entries over the per-poll limit are
not stored, and the body's hash is then not kept, so the next poll
reads the feed again though its bytes are the same. Disabling a feed
stops its polls only: the items it has shown are still judged. An
import that gives a feed a new address keeps its poll history, so the
new address's first poll takes up to the per-poll limit and not the
backfill limit.

*The two limits.* The daily limit counts triage jobs by when they were created, whoever
queued them. It stops the tick only: an operator's retriage is counted
and never refused by it. The limit in flight refuses a retriage too
(409), so the number in flight holds whoever queues. While more
articles arrive in a day than the daily limit, the newest are judged
and the oldest and the undated wait as `new`; raising the limit clears
them. `feeds tick` reports a database it cannot use as one line with
the kind of error and exits 1, so the scheduler's log holds no SQL and
no address.

*The request and the verdict.* The article is cut first; then every line gets the prefix `| `, between
the lines `<<< article >>>` and `<<< end article >>>`, so a marker
inside the article is never a line of its own. The scope stands in the
system message between `<<< scope >>>` markers. In the verdict, at most
five reasons and five behaviors of 500 characters, a summary of 1,000
and ten names of 200 are kept, each cleaned and put on one line; a
longer list is cut, not refused. A missing or extra field, a value
outside its set or a wrong type is no verdict. With no scope stored the
job fails as `triage_scope_missing` before anything is fetched. A scope
is at most 20,000 characters and passes the text rules of section 6.10;
`feeds scope show --text` prints the text alone, for editing.

*Duplicates, `submit` and `retriage`.* An item whose article is a report already becomes `duplicate` with that
report and no decision, and keeps the verdict the model gave. When two
reports match, one by the address it was submitted with and one by the
address its content came from, the older is taken. `feeds submit`
creates the report as a URL submission does and leaves title, publisher
and date to the page; if the article is a report already, the item
becomes its duplicate with the decision `operator`. `feeds retriage`
clears the item's decision and error and keeps the last verdict until
the new job writes its own. A retriage is judged by the same rule as a
first triage: an article of a feed with `auto_confirm` can be confirmed
automatically by it. To keep one article in review, turn the feed's
`auto_confirm` off first or use `submit`, which always ends in review.
An item whose report was deleted keeps its state with no report, and
neither command takes it; the address is submitted by hand.

Audit actions: `feed.create`, `feed.update` (with the names of the
fields changed), `feed.enable`, `feed.disable`, `feed.delete`,
`triage_scope.set`, `feed_item.submit`, `feed_item.retriage`, and
`report.figures.auto` for figures chosen with no operator. No audit row
repeats a feed's address.

*Locks.* The lock is on a hash of `report-url:` and the normalized address, the
addresses taken in sorted order. The order of locks everywhere is: a
report's row, a job's row, the address locks, a feed item's row. The
ingest job takes no address lock: it holds its report's row already,
and a triage that found that report as a duplicate would wait for the
row while holding the address. So a report an operator submits is not
refused when a feed made a report of the same article; each one's
detail lists the other. The URL submission waits for the address lock
without a limit; a triage holds it only while it stores. The tick takes
feed rows with `SKIP LOCKED`, inserts jobs, and takes no address lock.
Polls store one at a time, under an advisory lock taken before the
job's row.

*The automatic path.* A report is created as one that waits for review, with `review_mode`
`operator`; the mode is set to `automatic` inside the savepoint, so a
confirmation that fails takes it back. A report with more figures than
the limit keeps `review_mode` `automatic`, since its text was confirmed
so, and has its figures as an operator's report has them: those under
64 pixels `irrelevant`, the rest undecided. An automatic report whose
image references all failed to be captured goes on to extraction; an
operator's report in that case waits for the operator. A job an
operator queues on an automatic report (a retry, a confirmation of its
figures) carries the operator's key, and the jobs after it inherit it.

*When the feed's policy is read.* The job's read takes the scope, which the verdict records, and not the
feed's `auto_confirm`: a feed whose automatic confirmation was turned
off while an article was being fetched and judged does not confirm it.

*The seeded scope.* The seeded scope is endpoint-first. In scope: how an attacker operated
on Windows, Linux or macOS hosts in enough detail to reproduce
(commands as run, execution chains, host-level persistence, privilege
escalation, credential access, lateral movement and evasion, malware
analysis that says what the sample does on the host). Borderline:
reproducible tradecraft that is not on an endpoint (cloud control
plane, identity provider, network device, mobile, industrial), an
exploit write-up with little after the exploit, techniques named with
little procedure, detail that is only in images. Out of scope:
indicator lists, vulnerability and patch notices, marketing, news with
no technical detail, statistics, defensive guidance with no attacker
procedure, phishing awareness where nothing runs on a host. Confidence
is `high` only when the text itself shows the detail. The text is a
constant of migration 0012, stored with `created_by` `migration`.

*The seed list.* The seed list holds 62 feeds: 55 `primary` with `auto_confirm` on and 7
`aggregator` (news sites and blogs that mostly summarize). A source is
in the list when its feed parsed and held at least one entry. Sources
left out had no feed that could be read (an empty feed, an HTML page at
the feed's address, a site that refuses the client) or a feed larger
than `FEED_MAX_BYTES`. Several kept feeds are a company's whole blog;
the triage model is what tells research from an announcement. The file
leaves interval, backfill limit and `enabled` to their defaults, so the
first polls make up to 310 items `new`, and the daily limit spreads
their triage over about a week, newest first.

**Not built.**

- *Following primary sources.* An aggregator's summary of a vendor's
  write-up is not followed to the original. An in-scope summary waits in
  review. The design is in section 13.
- *A cron runner.* The scheduler is a shell loop.

**Known gaps** are listed in `known-limitations.md`. The chief ones: a report an
operator submits is not refused because a feed already made a report of
the same article (each one's detail lists the other); no conditional GET,
so every poll downloads the whole feed; outside the feed pages the
frontend does not yet show which reports were confirmed automatically,
though the service says so.

### 6.13 Names decided by a model

**Built** (migrations 0013 and 0014, the `names` package). Both of its
switches are off by
default, and without them the names of a report are settled as section
6.4 says, with the order of precedence, the undo and the list below.

**Why.** Measured on a first corpus: 43 ready reports held 431
names, of which 46 matched an entity and 294 waited for an operator,
about 8 for each report with names. 262 of the 294 were distinct, so
grouping the queue would have gained little. A rejection was not
remembered (`PowerShell` waited 8 times), a decision could not be undone,
and a name taken as a tool could not be given to an entity ATT&CK lists
as malware (`Cobalt Strike`). In a read-only trial the triage model was
sure about 272 of the 294, and where it was sure it agreed with 68 of
the 77 decisions an operator had made.

**What it does.**

- A waiting name is settled by one order of precedence, in one function
  that the resolution job, the carry-over of a decision and the name job
  all use.
- A model is asked about each name that still waits, each name by
  itself, against a policy an operator can edit. Its answer is kept on the
  name as a suggestion. The model answers; code decides what becomes of
  the name.
- With `NAME_AUTO_DECIDE` on, an answer the model was sure of is applied
  when the rules below allow it: the name is resolved to the entity the
  model chose, made a new entity, or rejected. Every other answer stays a
  suggestion and the name waits for an operator.
- What a model or an operator decided can be undone: a decided name is
  reopened, and an entity that was made here is deleted.
- A correction holds: a name an operator said is never an entity of a
  kind is rejected wherever it is written under that kind.
- Tool and malware are one set of names for matching.

**Tables.**

- `names_policy`: versions of the policy text with their SHA-256 and who
  set each. Rows are only added; the newest is the active one. None is
  seeded: without a policy no model is asked.
- `rejected_name`: the names that are never an entity of a kind, each
  with its kind, who added it and when. Unique on the kind and the name,
  ignoring case.
- `entity_mention` gains `suggestion` (JSONB, null until a name job has
  an answer for the name, `no_text` included), `reopened_at` (null until an operator reopens the mention) and,
  with migration 0014, `resolved_kind`: the kind of the entity the name
  was resolved to, which is the name's own kind or, between tool and
  malware, the other (section 5.2a). `resolved_by_key_prefix` holds
  `name-decisions` for a decision a model's answer made.
- `entity.source` and `entity_alias.source` also take `model`.
  `entity.created_by_key_prefix` holds `name-decisions` for such an
  entity.
- One job kind, `name_decision`, that carries a report.

The downgrade of 0013 deletes the `name_decision` jobs and refuses while
an entity or an alias has the source `model` or a mention was decided by
`name-decisions`, which the older code would show as an operator's. The
downgrade of 0014 refuses while a name is resolved across the two
software kinds.

**The order of precedence** (`names/settle.py`). For a waiting name that
no operator reopened:

| The name was taken as | An entity of its kind has it | It is listed for its kind | An entity of the other software kind has it | It becomes |
| --- | --- | --- | --- | --- |
| any kind | yes | either | either | resolved to the entity of its kind |
| any kind | no | yes | either | rejected |
| tool or malware | no | no | yes | resolved to the entity of the other kind |
| tool or malware | no | no | no | waits |
| actor | no | no | not looked at | waits |

"Has it" means as an alias, exactly and ignoring case, as in section 6.4.
Only a name that waits after this is a model's to answer about. Actors
are never matched with software: "Black Basta" is a group in one report
and ransomware in another. A decision already made is kept: a tool name
that went to malware X stays there when a tool X is made later, and the
next report's tool name goes to the tool.

**A reopened name is outside the order.** Only an operator decides it:
no alias, no list entry and no model's answer settles it. Otherwise the
next job, or the next decision about the same entity, would repeat what
the operator had just undone. It keeps the mark after it is decided
again.

**The policy** says what an actor, a tool and a malware family are for
this library and what is not an entity. `llm-tradecraft-admin names
policy show|set FILE` reads and sets it; setting it takes the
reference-data lock. Each stored answer records the policy it was made
against. A draft is in `deploy/names-policy.txt`, to be edited before
it is set.

**The request** (`names/prompt.py`, version `names-1`; the answer is
checked by `names/answer.py`). The system text quotes the policy. The
user text gives the name, the kind the report gave it, the report's
title, the text that cites the name, and up to 8 entities with a similar
name, of any kind (`names/candidates.py`). Each is data, in a block of
prefixed lines, as the triage prompt quotes an article.

- The cited text is the cited lines with two before and two after, or,
  for a name whose source is a figure, what extraction is given for the
  figure (its caption, description and transcription). It is cut at 2,500
  characters, around the name.
- An entity is offered when its name or an alias equals the written name
  once both are reduced to letters and digits and a trailing `.exe` or
  `.dll` is dropped, when one is inside the other and both have 5
  letters and digits or more, or when `difflib` gives the two a similarity of 0.82 or more.
- The answer is `existing` with the ID of an offered entity, `new` or
  `not_an_entity`, with a kind, a confidence (`high` or `low`) and one
  sentence of reason. It holds no name: a new entity gets the name as the
  report writes it.

**The job** (`names/job.py`, kind `name_decision`, payload
`{extraction_id}`).

- *Queued* by the quality job in the transaction that publishes an
  extraction, and by `llm-tradecraft-admin names decide [--report ID]`
  for reports that are ready already. Both need `NAME_DECISIONS_ENABLED`
  and a stored policy, and both ask one question of a report: has it a
  waiting name that the order of precedence decides, one with no answer
  under the active policy, or, with `NAME_AUTO_DECIDE` on, an answer the
  model was sure of that was neither applied nor held.
- *Outside the chain that makes a report `ready`.* A failed name job
  leaves the report ready and its names waiting. It is the
  report's latest job until it is retried or a later job of the report
  is queued, shows on Jobs and in the
  report's job notice, and is not in the review queue's "Failed" list,
  which goes by state. While the job is queued or running, a
  re-extraction, a mapping rerun or a remap of that report is refused or
  lists it as busy, as during any other job of the report.
- *Asking.* One request to `MODEL_NAMES` for a name, and one more when
  the answer is no decision; at most `NAME_MAX_PER_JOB` (40) names of
  the report, by mention ID. A name that the order of precedence decides
  is not asked about. No name is begun after 600 seconds of asking; the
  names not reached are left for the next job. The proxy unreachable or
  a rate limit retries the job (three attempts, a deadline of 900
  seconds), and a failure that is not of one request, such as a key the
  proxy rejects, fails it; none of that attempt's answers is stored. A
  refusal,
  a cut-off answer and an answer that is no decision each cost one
  name:

  | `decision` | `error` | When |
  | --- | --- | --- |
  | `existing`, `new`, `not_an_entity` | null | the model answered |
  | null | `refused` | the model declined |
  | null | `truncated` | its answer was cut off |
  | null | `invalid` | twice, an answer that is no decision, or an entity that was not offered |
  | null | `no_text` | nothing cites the name; no model was asked |

  Each of these is the name's answer under its policy, and the name is
  not asked about again until the policy changes.
- *Storing*, in one transaction that takes the reference-data lock before
  its report. Nothing is written unless the extraction is still the
  report's active one. Every waiting name of the extraction is settled by
  the order of precedence, so an entity or a list entry made since the
  job read is honoured. Each new answer is written on its name. If the
  policy changed while the model was asked, no answer is written, and
  the names are asked about again under the new policy.
- *Applying*, in the same transaction and only with `NAME_AUTO_DECIDE`
  on: every answer of the active policy that the model was sure of, and
  that was neither applied nor held, goes through the rules with facts
  read at that moment. The answers just written and the ones an earlier
  job stored are treated alike, so answers stored while the switch was
  off are applied by the jobs after it is turned on, with no second
  request to the model: by the first, up to the limit of new entities
  below. Each is applied in a savepoint.
- *Run metadata:* the requests made, the names asked about, what was
  suggested, applied and held, each by decision or code, the names
  without an answer and still waiting, the other names that went with
  a new entity by a carry-over, and the tokens.

**What an answer the model was sure of becomes** (`names/decide.py`, a
function with no database in it):

| Answer | Applied when | Otherwise held as |
| --- | --- | --- |
| `existing` | the entity still exists and is of the name's kind, or the two are tool and malware: the name is resolved to it. No alias is added: an alias is a rule for every report, and the model is asked again next time | `entity_gone`, `entity_other_kind` |
| `new` | the kind the model gives is the name's own or, between tool and malware, the other; the name as written can be an entity's name (one line, at most 200 characters); no entity of any kind has it as its name or an alias; and it is not on the list for the kind the entity would have: an entity of the source `model` is made with the name as written, the name is resolved to it, and the same name waiting in other reports goes with it (section 6.4) | `new_other_kind`, `name_unusable`, `name_taken`, `name_listed` |
| `not_an_entity` | always: this mention is rejected, and nothing is remembered | |

- At most `NAME_MAX_NEW_PER_REPORT` (15) entities are made for a report
  in one job, counted as they are made. A `new` answer that only this
  number stops is neither applied nor held; the report has work, and the
  next job applies it.
- An answer the database refuses is held as `failed`, with nothing of it
  written, and the others of the job are kept. A stored answer that
  cannot be read, which only a row written by hand is, is held as
  `unreadable`.
- An answer is used once: applied or held, it is not looked at again
  under the same policy. An answer the model was not sure of is never
  applied and never held.
- A new entity is a rule, as an operator's is: its name is an alias, so
  the same name in other reports and in later ones is resolved to it.
  One wrong `new` answer therefore reaches every report that writes the
  name, until the entity is deleted. The names carried are recorded in
  the audit row `mention.carry_over` under the actor `name-decisions`.

**Undo.**

- *Reopen a name* (`POST /mentions/{id}/reopen`). A resolved or rejected
  mention of published evidence waits again. The link the decision made
  is removed first; a link an operator also asserted by hand refuses the
  reopen (409). The status, the entity, the time and the actor are
  cleared, `reopened_at` is set, and the candidates are computed again.
  The stored answer is kept. Audit `mention.reopen`.
- *Delete an entity* (`DELETE /entities/{kind}/{id}?mentions=reopen|reject&remember=`).
  Only an entity that ATT&CK does not list and that no operator linked by
  hand to a report or a behavior; otherwise 409. Across every extraction,
  the links made from names are deleted, the names that were resolved to
  the entity wait again or are rejected, as `mentions` says, and the
  aliases and the entity go. A name put back this way is not marked
  reopened and loses its stored answer, so it is decided as a new name
  is: by the order of precedence at once, and by a model's answer in the
  next job, which under the same policy may make the entity again. A
  name an operator had reopened before keeps that mark and waits for
  an operator.
  `remember` is how to stop that. Audit `entity.delete`.

**The list of names that are never an entity** (`names/rejected.py`).
Only an operator adds to it: by rejecting a name with `remember`, or by
deleting an entity with `remember`, which lists the entity's names under
its kind and each name a report wrote for it under the kind the report
gave it.

- Adding a name rejects the waiting names of that kind that write it, in
  reports that are not locked at that moment, as an alias added resolves
  them. One audit row (`mention.carry_rejection`) lists them.
- A name that an entity of that kind has as an alias is not added: the
  alias would win. A rejection with `remember` of such a name is refused
  (409); a deletion leaves the name out.
- An operator who makes an entity of a listed name, or adds it as an
  alias, removes the entry for that kind. An ATT&CK import that brings a
  listed name as an alias leaves the entry; it decides nothing while the
  entity has the name, and the list marks it.
- A model's own rejection is of one mention and is not remembered.
- `GET /rejected-names`, `DELETE /rejected-names/{id}`, and
  `llm-tradecraft-admin names rejected list|remove`. No page shows the
  list.

**Locks.** Every writer of a link to an entity holds the reference-data
lock, taken before any report: the route that decides a name, the
resolution job and the name job (in `before_fence`), an alias added, a
list entry added, a policy set. The route that deletes an entity holds
it too and then locks the reports that refer to the entity in ID order,
with the bounded wait the other routes use (503 when it is passed). So
what refers to an entity cannot change under a deletion, and no request
waits for a report while another waits for the entity. Deciding a name
therefore waits for a running ATT&CK import, up to the bounded wait.

**Untrusted text.** The cited lines are data from a web page. A page
cannot choose an entity that was not offered, name an entity, or add an
alias beyond the name extraction took. It can at most cause, for a
mention, one wrong entity under that name, one wrong link to an entity
that was offered for it, or one wrong rejection, and each can be
undone. The model's one sentence of reason is stored and shown as
text.

**Who decided a name** is served as `decided_by`: `alias` (it is exactly
a name of the entity, by the order of precedence or a carry-over), `list`,
`operator`, `model`, or null while it waits. Only an operator's decision
and a model's record an actor on the mention.

**The endpoints** are in section 8.1b. The client has a command for each:
`ltdb op mention reopen`, `ltdb op entity delete`, `ltdb op
rejected-names`, `ltdb op rejected-name remove`, `--remember` with
`--reject` and `--kind` with `--create` on `ltdb op mention resolve`,
`ltdb op mentions --decided-by`, and `ltdb entities --source`.

**Settings**, each in `.env.example`: `NAME_DECISIONS_ENABLED` (false;
a model is asked), `NAME_AUTO_DECIDE` (false; a sure answer is applied),
`MODEL_NAMES` (the alias `triage`; the model must support strict JSON
schema output), `NAME_MAX_PER_JOB` (40), `NAME_MAX_NEW_PER_REPORT` (15).

**The pages** (section 8.6).

- *The review queue.* A waiting name shows a model's answer about it
  ("Model: is Cobalt Strike", sure or not sure, why a sure answer was not
  applied, and the model's reason) and at most two buttons: the choice
  the answer proposes, and one that opens the other choices. "Never a
  tool" (or malware, or an actor) rejects with `remember`. A decided name
  has "Reopen". A sixth filter, "Decided by a model", lists what a
  model's answers decided, each with the reason and "Reopen".
- *Entities.* A filter by source (ATT&CK, operator, model), and "Delete"
  on an entity that was made here, with a dialog that asks what becomes
  of its names.

**The extraction prompt** is narrowed (`extraction-2`, section
6.11): what comes with the operating system is no longer taken as a tool.
`extraction-3` narrows it further, to the names policy's own words.

**In more detail.**

*What a suggestion holds.* A suggestion holds the decision (null with an `error` when the model
gave no usable answer), the entity chosen, the kind, the confidence,
the reason, whether it was applied, why a sure answer was held, and
what it was made with: the policy's ID and hash, the prompt version,
the model and the job. The kind is in the answer from the first prompt
version on, so that every stored answer was made by the request in use.

*The candidates.* Every alias is read once for a job and compared in memory. A name with
no Latin letter or digit is like itself only. A trigram index is the
answer if the entities grow past tens of thousands.

*A job that finds asking off.* A job that was queued and then finds `NAME_DECISIONS_ENABLED` off asks
nothing. It still settles what the order of precedence decides.

*`names decide`.* The command queues a job for each ready report with work and no job
under way, and prints three lists: queued, busy, and passed over
because the report's latest job is a failed or cancelled stage, which a
newer job would make impossible to retry. A report with more names
than one job asks about, or more new entities than one job makes, has
work again after its job; so the command is run again when its jobs
have ended, until it prints nothing queued and nothing busy. After a
policy change every waiting name is without an answer under the active
policy.

*Held answers.* A `new` answer that gives the name a kind the name may not go to
(an actor for software, or the reverse) is held and not made under the
report's kind: that would go against the answer. Only an answer the
model was sure of counts as work to apply; an answer it was not sure of
would otherwise be work for ever.

*Briefs.* The brief job reads a report's linked names by the rule search uses: a
link counts while its mention is of the active extraction, or when an
operator made it directly. It also gives the written form of each name
that still waits.

*An operator's own link.* No route writes an operator's own link from a report or a behavior to
an entity. One that is added must take the reference-data lock first.

*One request for each name*, so that a refusal costs one name.

*On the page* a new entity is of the name's own kind, or of the kind a `new` answer gave; the client (`--kind`) can give the other software kind for any name.

*Audit actions* besides those named above: `names_policy.set`, `rejected_name.add` and `rejected_name.remove`.

**Bringing it into use** is by hand and in three parts: set the policy;
turn asking on and read the suggestions; turn applying on.
`operations.md`, section 9, has the commands.

**Not built** (see also section 13): merging two
entities, which a deletion with `reopen` and a new decision do in more
steps; removing an alias; remembering a model's own rejections; a second
model for the names the first is not sure of; a page for the list;
changing the decisions made before this.

**Known gaps** are listed in `known-limitations.md`. The chief ones: a name
the model declined to answer about is not asked about again under the
same policy; a report with more names than one job asks about is found
again only by `names decide`; three things the pages cannot say because
the service does not serve them (the kind of the entity a model chose,
how many names a model decided, where a deleted entity's names went),
and the candidates of a reopened name are those of the reopening.

## 7. Search and retrieval

### 7.1 Index units

- **Report sections.** Confirmed Markdown split at headings, bounded in
  size, with line ranges retained. Full-text and vector indexed.
- **Behaviors.** Each behavior statement. Full-text and vector indexed.
- **Figure OCR and descriptions.** Full-text indexed, linked to figure and
  report.
- **Technical details.** Full-text indexed with a kind filter.
- **Entity mentions.** Surface text is full-text indexed, so a report is
  findable by a name before the mention is resolved (section 6.4), and
  also by a name that was rejected, by an operator, by the list or by a
  model's answer (section 6.13): the mention is searched whatever its
  status.

Full-text columns are generated by the database from the text they index.
Sections, behaviors, and figures use English stemming. Technical details and
mentions use the `simple` configuration: they are tokenized and lowercased
but not stemmed, so `schtasks` does not match `schtask`. This is still
full-text search, not literal matching; punctuation inside a path or command
line splits it into tokens. A file name with an extension parses as one
token, so each column also indexes the stems of the text's file names,
after the text: `vssadmin.exe` is indexed as `vssadmin.exe` and, at the
end, `vssadmin`, and a search for `vssadmin` finds it (migration 0019, with
the function `file_stems` that lists them). The text itself is parsed as
before, so a stem only adds a match; one found by a stem ranks as if the
stem stood apart from the words around the name. No stem is taken from a
name with a dot before or after it (`agent.exe.config`) or from an e-mail
address's domain; an extension is two to four letters and digits, the
first a letter. A section's passage marks the name by the word as
written followed by a dot (`'vssadmin.':*`), since the text it is cut from
has no stem.

### 7.1a Embeddings

**Decided:** embeddings come from AWS Bedrock through the LiteLLM proxy, the
same proxy that fronts the extraction and mapping models (section 6.7).

- **Model.** Cohere Embed v4 (`cohere.embed-v4:0`) at 1024 dimensions. The
  Bedrock region is us-east-1, where it is available. Chosen for its
  retrieval quality on dense technical prose, long input, and its separate
  `search_document` and `search_query` input types. Amazon Titan Text
  Embeddings V2 (`amazon.titan-embed-text-v2:0`) at 1024 is the fallback if
  Embed v4 becomes unavailable or underperforms.
- **Fixed dimension.** 1024 for either model so the `pgvector` column width
  does not change on fallback.
- **Storage.** A separate `embedding` table keyed by source unit (section or
  behavior), **resolved provider model identity** (the Bedrock model ID the
  proxy reports, never the alias), and dimension, with an HNSW index per
  model. Repointing an alias therefore never mixes vectors from two models
  under one key. The table has a partial HNSW index (cosine distance) for
  each registered model, keyed on its model ID. A search must filter on
  the model ID to use that model's index.
- **Registered models.** The `embedding_model`
  table lists the models whose vectors are stored and searched: a model
  ID and the name of its index. Migrations made the first three rows: the
  two models named above and the test route's below. Any other is
  registered while the application runs:
  `llm-tradecraft-admin embeddings register` asks the alias which model
  answers, adds the row and makes the index in one transaction. It
  refuses an answer that names no model (the alias itself would be
  stored). `embeddings drop MODEL_ID` deletes a model's vectors, index
  and row, and refuses the model the alias names now. Both need the
  owner of the `embedding` table; the application's role cannot make or
  drop an index. The indexing and backfill jobs read the registered
  models when they start, and before they store they hold the model's
  row to the end of the transaction, so a model is not dropped under a
  job that is storing its vectors, and a job that comes after a drop
  stores nothing. The indexes are not in the models' metadata.
- **`input_type`.** Every request says `search_document` or
  `search_query`, which Cohere's models use. A backend that refuses the
  parameter is served by `EMBEDDING_INPUT_TYPE=false`, which leaves it
  out of every request.
- **Model ID as reported.** The stored ID is the string the proxy's model
  info endpoint reports for the alias, route prefix included, with no
  normalization. The same model reached by another route is therefore a
  different ID and needs its own index and a re-embed.
- **Test route.** Until the Bedrock backend is in place, the proxy routes
  to OpenRouter and the embedding model is Cohere Embed 5 Fast, stored as
  `openrouter/cohere/embed-5-fast` and indexed by migration 0007. Its
  default width is 2048, so every embedding call sends `dimensions: 1024`.
- **Alias resolution.** Configuration names an alias (`MODEL_EMBEDDING`),
  but the table is keyed by resolved model ID. As built, nothing is
  resolved at startup or cached: every embedding response carries the
  resolved model in the proxy's `x-litellm-model-name` header, the same
  header the chat calls use, and that string is the model ID. The `model`
  field of the response body is the fallback; the proxy as deployed for
  testing returns the alias there, which has no index and so fails the
  job. Indexing writes rows under the resolved ID. A search embeds its
  query with the same alias and reads rows under the ID that response
  names, so after an alias is repointed a search finds only what the new
  model has embedded, which is the signal that a re-embed is due.
- **Model change.** Embed the corpus with the new model side by side in a
  background job, compare if desired, then switch the configured model.
  As built, the backfill job (section 8.1c) embeds with the model the
  alias names when it runs, so the order is: repoint the alias, register
  the model, run the backfill (`embeddings backfill`, or
  `POST /embeddings/backfills`), and drop the old model when the backfill
  has ended. Until it finishes, a search finds by meaning only the
  reports already embedded with the new model; full text is unaffected.
  At roughly 100 reports per month a full re-embed is minutes, so a model
  change is an operational task, not a project.
- **Call path.** The application calls the proxy's OpenAI-compatible
  embeddings endpoint with a model alias. The alias-to-Bedrock-model mapping
  lives in the proxy configuration, so switching models or providers does
  not touch application code.

Cohere Embed English v3 was rejected for its 512-token input limit. Amazon
Nova 2 Multimodal Embeddings was rejected as newer, single-region, and more
than a text index needs.

### 7.2 Query flow

1. Parse filters: tags, actors, techniques, tools, publisher, date range,
   quality threshold, platform, cluster.
2. Run full-text and vector queries in parallel against the index units.
3. Fuse with reciprocal rank fusion. Aggregate unit hits to report level.
4. Return compact report hits with the matched snippets and the structured
   summary.

Search results are **report-level** in the first version. Behavior-level
hits are deferred (section 13).

### 7.3 Filter semantics

- Filters apply at the report level. A report matches a technique, tool,
  actor, or platform filter if any behavior or link belonging to its
  **active** extraction matches. Multiple filters are ANDed at the report
  level; they need not be satisfied by the same behavior.
- Tags match tags on the report itself. Behavior and figure tags are not
  consulted by report search.
- Date range filters the report's publish date, falling back to ingest date
  when publish date is unknown.
- Technique filters are evaluated against the current configured ATT&CK
  version. A filter on a technique with revoked-by or deprecation links also
  matches mappings recorded against the predecessor ID.
- The quality threshold defaults to a configured minimum and can be set to
  zero by the caller to include everything.
- Cluster filter returns the members of one cluster.
- `sectors` and `locations` (built 2026-12-16, section 6.11) match the
  targets of the report's active extraction. A value is of the fixed
  lists, given as the value or its name in any case; anything else is a
  422, so a misspelt sector cannot pass for one that no report states.
  `government` also matches the `government-` sectors. A region matches a
  target that is the region, a region inside it, or a country inside it;
  a country does not match a target that names only its region. Like
  every filter they are on the report: `actors: [A]` with `sectors: [X]`
  finds reports with a behavior of A that state X as a target, whoever
  the report says attacked X. A hit carries its report's `sectors` and
  `locations`, and `GET /search/values` lists those that reports state,
  each with its number of reports. `GET /targets/vocabulary` serves the
  whole lists.

### 7.3a Search as built

**Built** (no migration): `POST /search`, open to `reader`. It writes
nothing and is not audited.

**Request.** `query`, `filters`, `limit` (1 to 50, default 10), and
`all_words`; all optional. There is no paging: a caller narrows the
search instead.

| Filter | Matches a report when |
| --- | --- |
| `tags` | it carries the tag: `{key}` for any value or none, `{key, value}` for that value |
| `actors` | a behavior of its active extraction belongs to an actor with that name or alias (see below) |
| `tools` | a behavior of its active extraction belongs to a tool or malware with that name or alias |
| `mentions` | true: `actors` and `tools` match on the name alone, as they did before behaviors were attributed |
| `techniques` | an active mapping of its active extraction is to that ATT&CK ID |
| `platforms` | a technical detail of its active extraction has a platform with those words in it |
| `publisher` | its publisher's name has those words in it |
| `published_from`, `published_to` | its publish date, or ingest date when unknown, is in the range |
| `cluster_id` | it belongs to that cluster |
| `verified` | true: a behavior of its active extraction is verified; false: none is |
| `min_quality` | its effective score, the override or else the computed one, is at least that |

- An actor's or a tool's name is compared whole, ignoring case.
- A platform and the publisher match by their words: the value given must be in the stored one, as
  whole words, in order, in any case. `Linux` matches `Linux/ESXi` and
  `Unix/Linux`; `Java` does not match `JavaScript`. Reports and the
  extraction model write these in many forms: the first fifty reports
  had 65 platforms, and `Linux` as a whole value found nine of the
  thirteen reports with a Linux platform. Nothing in the value is an
  operator of a pattern.
- **A value that matches nothing is named.** When no report matched at
  all, the response lists in `unmatched` each value of `actors`,
  `tools`, `techniques`, `platforms`, `publisher`, and `tags` that
  matches no searched report even with every other filter and the query
  left out. One such value leaves the search empty, and before this an
  empty answer did not say why: `tools: ["vssadmin"]` found nothing
  while the query `vssadmin` found the reports, since a name that was
  never made an entity matches no name filter. For an actor or a tool
  the item carries `similar`: at most five entities that searched
  reports are linked to and that have the value in their name or an
  alias (`Lazarus` gives `Lazarus Group`). It also
  carries `known`: true when the database has an actor, or a tool or
  malware, under that name or alias and no searched report is linked to
  it, as for an ATT&CK group that no report names. The list is empty
  when a report matched, shown or hidden by the quality threshold, and
  when each value matches some report and no report matches them all.
- A list holds at most 20 values, and **every value must match**, as every
  filter must. Section 7.3 says this of filters; applying it within a list
  is a choice made here, so a search for two techniques finds reports with
  both.
- An entity is linked through a resolved mention of the active extraction
  or directly by an operator (section 6.11).
- A technique ID without a sub-technique part also matches its
  sub-techniques. An ID also matches the IDs that the current release
  revokes in its favor, or in favor of one of its sub-techniques,
  following revoked-by links, so a mapping made against an older release
  is found. Deprecation has no link to follow.
- **A name matches by its behaviors.** A report matches an actor or a
  tool when it is linked to the entity and a behavior of its active
  extraction belongs to a name resolved to that entity (attribution,
  section 6.11). A report that names an actor once in a comparison is
  not found by it. Three cases match by the link alone, since nothing
  says whose the behaviors are: a link an operator made by hand, a
  report whose active extraction has no attribution run (evidence older
  than the stage, until it is run), and a request with `mentions: true`.
  A hit's `actors` are chosen the same way and do not change with
  `mentions`.
- An item of `unmatched` for an actor or a tool carries `mentioned`: true
  when searched reports name it and none has a behavior of it, so the
  same search with `mentions` finds them.
- `min_quality` left out is `SEARCH_MIN_QUALITY` (0.3, a first guess like
  the score's weights). The response gives the threshold used and
  `below_quality`, the number of matching reports it left out.

**Without a query** the result is every report the filters allow, newest
first by the date the range filter uses, with no snippets and no score.

**With a query.** White space is collapsed and the query is embedded with
`MODEL_EMBEDDING` as a `search_query`, before any database work. Then
the service applies the quality threshold before ranking units in
seven lists. It counts matching reports below the threshold separately,
once per report, even if several lists match.

| List | Units | Matching |
| --- | --- | --- |
| Full text, English | sections; behaviors; relevant figures | any word of the query, ranked by `ts_rank_cd` |
| Full text, `simple` | technical details; entity mentions | the same, unstemmed |
| Vector | sections; behaviors | nearest by cosine distance among the vectors of the query's model |

- The words of a query are alternatives, not requirements. A question in
  plain language rarely has all its words in one passage, and ranking
  already puts passages with more of them first. Nothing in a query is
  an operator: it is parsed as text is, and each resulting term is
  matched as it stands, so an address with `&` in it stays one term.
- The vector queries set `hnsw.iterative_scan`, so a narrow filter still
  gets its nearest units instead of whatever the index's first candidates
  leave after filtering.
- Fusion is reciprocal rank fusion with the usual constant: a unit at rank
  r of a list adds 1 / (60 + r) to its score. A report's score is the sum
  of its three best units, and those are its snippets. Of two units with
  the same score, the one found by words comes first.
- The vector lists hold the nearest units however far they are, so a
  query ranks the allowed reports; it does not exclude any until the limit
  does. The score compares hits of one search and means nothing across
  searches.
- **The limit counts reports.** Each list is read until it has 51
  distinct reports or runs out. The extra report lets the service set
  `has_more` even when the caller asks for 50. If a batch of 500 units
  fills up first, the next batch skips reports already represented.
  Only the first three units of a report advance the rank. Later units
  of that report share the next rank and can still contribute to fusion.
  A unit that is fourth by words and fourth by meaning can be the
  report's best.
- **A hit says how much of the query it holds in words** (`words`),
  since the score does not: `all` when one unit of the report holds
  every term of the query, which is what `all_words` asks; `some` when
  a unit holds at least one; `none` when no unit holds any and the
  report is in the result only as the nearest by meaning. It is read
  for the returned reports from all their units, not from the ranked
  lists, which hold only the best. `some` is weak: one word such as
  `task` is enough. A word that English text search drops (`the`, `is`)
  is no term of a ranked search, in a technical detail or a name as in
  prose, unless it is written in capitals: `CAN` in `CAN bus` and `AT`
  are acronyms and commands. With `all_words` it is still required of a
  detail or a name, matched as written. On eighty reports `what is the weather in Paris` had 29 reports with
  `some` and none with `all`, and `persistence through scheduled tasks`
  had 23 with `all`. No distance is given and no hit is left out for
  it: a threshold on distance waits for measurements on a larger corpus
  ([known-limitations.md](known-limitations.md#search)).
- The lists are read one after another in the request's session, not in
  parallel as section 7.2 has it. Each takes milliseconds at this size.
- If the query cannot be embedded, within
  `SEARCH_EMBEDDING_TIMEOUT_SECONDS` (10) or at all, the search is
  answered from the full-text lists and `semantic` is false in the
  response.
- **`all_words`** is for a literal string: a command,
  a file name, a registry key. The query is not embedded, the vector
  lists are not read, and a unit is in a full-text list only when it
  has every term of the query, so the result is the reports with one
  unit that holds them all, and it can be empty. `semantic` is false.
  Without it a query for `schtasks` on the first fifty reports put the
  four reports that write the word at places 1, 3, 13, and 20 among 29,
  with nothing to tell them from the others. The terms are still what
  the text parses to, in the unit's own configuration, so `schtasks.exe`
  does not find `schtasks` (though `schtasks` finds both), the words
  need not be next to each other, and in a section, a behavior, or a
  figure a stop word of English (`the`, `where`) is no term and is not required: `where
  python` finds a section with `python` alone. The quality threshold
  applies as always, so an empty result with `below_quality` above zero
  is not an absence. Without a query it changes nothing.

**A hit** carries the report's ID, title, publisher, publish date,
effective quality, cluster, its actors' names, the ATT&CK IDs of its
active mappings (at most 50 of each), a summary (counts of behaviors,
technical details, those that are commands, relevant figures, and
mapped techniques), its score, `words` (null without a query), and its
snippets. The techniques are in
order of ID, so a report with more than 50 loses the highest of them
from the list; the summary's `techniques` counts them
all, and a reader can tell that the list is cut.

**A snippet** has a `kind` (`section`, `behavior`, `technical_detail`,
`figure`, `mention`), the unit's ID, a text of at most 500 characters, and
where it is in the report: `start_line` and `end_line` in citation line
numbers, or `figure_id`. A section's text is the part of it around the
matching words (`ts_headline`, without markup), and it carries its heading.
A behavior is located by its first source. A technical detail and a
mention carry their kind in `detail_kind`. A figure's text is its
description, and its line is the one it is anchored to.

### 7.4 Citation coordinates in served text

Citations are line ranges into the confirmed Markdown. Consumers must be
able to resolve them against the text they receive.

- `GET /reports/{id}/source` returns the confirmed Markdown exactly as
  numbered for extraction, one `L000123:` prefix per line. This is the
  canonical citation target.
- `GET /reports/{id}/enriched` returns the same lines with the same prefixes,
  and inserts each relevant figure's description and OCR as an unnumbered
  block delimited by `<<< figure F3 >>>` and `<<< end figure F3 >>>` at the
  figure's position. Inserted blocks carry no line prefix, so every numbered
  line keeps its original number.
- The skill tells Claude to cite report ID plus line numbers taken from the
  prefixes, never counted positions.
- `GET /reports/{id}/source?lines=120-140` returns a bounded range for
  verifying a citation without fetching the whole report.

## 8. API design

Design principle: **make it simple for Claude to ask questions.** Few
endpoints, predictable shapes, compact defaults, full detail on request.

### 8.1 Consumer endpoints (Claude Code, downstream tools)

| Endpoint | Purpose |
| --- | --- |
| `POST /search` | Hybrid search with filters. Returns compact report hits with matched snippets (section 7.2). |
| `GET /reports/{id}` | Metadata plus structured extraction summary. |
| `GET /reports/{id}/source` | Confirmed Markdown with line prefixes; optional `lines=` range (section 7.4). |
| `GET /reports/{id}/enriched` | Same, with figure descriptions inserted as unnumbered blocks (section 7.4). |
| `GET /reports/{id}/evidence` | Active extraction's behaviors, mappings, procedures, technical details, with citations. `?extraction=` selects an older one. |
| `GET /reports/{id}/figures/{ordinal}` | A figure by its citation number, with description and OCR; the picture is at `.../image`. |
| `GET /clusters/{id}` | Members, operator notes, and merged evidence view (section 6.5). |
| `GET /techniques/{id}` | ATT&CK detail for a technique at a given version (the lookup tool). |
| `GET /entities/{type}/{id}` | Actor, tool, or malware with aliases and linked reports. |
| `GET /techniques/{id}/reports` | Reports and behaviors mapped to a technique, with dates, publishers, and cluster IDs. Raw input for external counting. |
| `POST /search/techniques` | The techniques of the reports a search's filters pick, by number of reports (section 8.1b). |
| `POST /search/targets` | The sectors, countries and regions those reports state as targets, by number of reports (section 8.1b). |
| `GET /targets/vocabulary` | The fixed lists of sectors, regions and countries (section 6.11). |
| `GET /tags`, `GET /tags/{tag_id}/reports` | Tag discovery and tag-based retrieval. A tag is addressed by its ID, so a value never travels in a path. |
| `GET /campaigns`, `GET /campaigns/{id}` | Campaign list and detail, including linked reports and behaviors with `superseded` flags. |
| `GET /campaigns/{id}/briefs`, `GET /briefs/{id}` | List a campaign's briefs; fetch one version. |

### 8.1a Reading endpoints as built

**Built** (no migration), all open to `reader`; none writes or is audited.

- **Text.** `GET /reports/{id}/source` and `/enriched` answer
  `{report_id, line_count, start_line, end_line, text}`. The text is
  numbered by the function that numbers it for extraction, as `L000123: `
  and the line, so a consumer sees exactly what the model saw. `lines` is
  `120` or `120-140`; an end past the last line is the last line, and a
  start outside the text is a validation error. Both are served from
  confirmation on, before the report is `ready`; an unconfirmed report is
  a conflict. The enriched text adds a block for each relevant figure that
  has a description, after the line the figure is on, when that line is in
  the range.
- **Evidence.** `GET /reports/{id}/evidence` answers the extraction's
  identity (ID, model, prompt version, whether it is the active one), the
  notice of section 10, the model's stated limitations, the behaviors in
  order (each with its citations, active mappings as section 8.5 lists
  them, procedures, and `actors` and `tools`: the names the behavior
  belongs to, each as written and with the entity it is resolved to),
  the technical details, the mentions with the entity each was resolved
  to, `attribution`: the newest attribution run of the extraction,
  or null when no model has said whose its behaviors are, and `targets`
  with `targeting` (section 6.11): who the report says was attacked, each
  with its kind, value, the value's name, the report's words, a citation
  and the actor names it is said of, and the newest targeting run or null. A citation is a line range or a figure,
  given as both the figure's ID and its number. A report with no active
  extraction is a conflict. `?extraction=` takes an extraction of the same
  report that was published before: one named by a succeeded quality
  scoring job of the report, since that job publishes in the transaction
  that marks it succeeded (section 6.9). An extraction whose chain stopped
  or is still running is not found.
- **Figures.** `GET /reports/{id}/figures/{ordinal}` adds the description
  and transcribed text to the figure's row. Figures are addressed by
  ordinal, the number in `F3`, as the selection endpoints already do.
  Search snippets and citations carry `figure_ordinal` beside `figure_id`
  for that reason.
- **Report detail.** Beyond section 8.5: `active_extraction_id`, a
  `summary` of counts and the mapped ATT&CK IDs, both as a search hit has
  them, and `cluster_id` on every report response. Campaigns and
  duplicates are capped at 50 each.

### 8.1b Reference and review endpoints as built

**Built** (no migration). Reads are open to `reader`; writes need
`operator` and are audited in the transaction that makes them. Lists follow
section 8.5: descending ID, `before` and `limit`, `q` a literal substring.

- **Techniques.** `GET /techniques/{id}` reads the current release, or the
  one `version` names, and gives the parent, the sub-techniques, and what
  replaced a revoked technique. `GET /techniques/{id}/reports` lists
  reports, paged, each with the behaviors mapped to the technique, each
  behavior's citations (`sources`, as on a report's evidence), and each mapping's own ATT&CK ID and release. It matches as the search filter
  does (section 7.3): a technique includes its sub-techniques, and an ID
  the current release replaced by this one counts. A consumer that wants
  the exact ID filters on the mapping's.
- **Counting targets.** `POST /search/targets` (`ltdb target-counts`,
  built 2026-12-16) takes the same `filters` and threshold as the count
  of techniques below, and answers with `sectors`, `countries` and
  `regions`: each value by how many of the picked reports state it,
  most first and then by name, the first `limit` of each kind (20 unless
  given, 250 at most) with `sectors_total` and its like. A report counts
  once for a value however often it states it. `rollup: true` counts a
  country also as its region and a region as the regions it is part of.
  `unread` is how many of the counted reports have no targeting run.
  One filter is read differently here: `actors` picks the reports that
  state a target linked to a name of the actor, with or without a
  behavior of it, and only those targets are counted (with several
  actors a report must state a target of each, and the targets of any
  are counted). Read as in a search, the filter would count every target
  of a report on two actors for both. Every other filter picks reports
  as a search does, and all their targets count.
- **Counting techniques.** `POST /search/techniques` takes the `filters`
  of `POST /search` (section 7.3a), with the same quality threshold, and
  no query: a query ranks reports and picks no set of them. It answers
  with the techniques mapped to the reports the filters pick, by how many
  of those reports each is mapped to, most first and then by ID; `limit`
  is 20 unless given and 200 at most, and `techniques_total` says how
  many there are. The choices, where section 13 left them open:
  - The unit is the report. A report counts once for a technique,
    however many of its behaviors are mapped to it, and every report
    counts the same: no weight for the publisher, the quality score, or
    the age. `activities` is given beside `reports`, with the reports of
    one cluster counted once, and the list is not ranked by it: clusters
    are made by hand and few reports are in one.
  - Every active mapping of the published evidence counts, `inferred`
    as `supported` and at any confidence, as the technique filter of a
    search reads them.
  - A sub-technique is counted as itself; `rollup: true` counts it as
    its technique. A mapping under an ID that the current release
    revoked counts under the ID its revoked-by links end at, so reports
    mapped against different releases are counted together. A name and
    tactics are the current release's.
  - The period is the reports' (`published_from`, `published_to`: the
    publish date, or the ingest date when that is unknown), not the
    intrusions'.
  The response says how many reports were counted and how many the
  threshold left out, and, when the filters allow no report, the
  `unmatched` values as a search does. Nothing is written. There is no
  page for it in the frontend.
- **Entities.** As section 8.5. The detail lists the newest 50 linked
  reports and the count of all. Adding an alias takes the reference-data
  lock; adding one the entity has from ATT&CK makes it the operator's, and
  adding one twice changes nothing. A new alias resolves the mentions in
  the queue that write one of the entity's names (section 6.4). Notes can
  be set on any entity, a tool kind only on a tool.
  `GET /entities` takes `source` (`attack`, `operator`, `model`), and
  `DELETE /entities/{kind}/{id}?mentions=reopen|reject&remember=`
  deletes an entity that was made here, with its aliases and links
  (section 6.13). The answer has the entity's `id` and two counts:
  `mentions`, the names that were resolved to it in any evidence, and
  `remembered`, the names it put on the list.
- **The queue.** `GET /mentions` lists the mentions of active extractions
  with `status`, `kind`, `report_id`, and `decided_by` filters; each
  carries its report's title and the candidates entity resolution left,
  without a candidate whose entity is gone. Each also
  has `decided_by` (`alias`, `list`, `operator`, `model`, or null while
  it waits), `reopened_at`, a resolved mention's entity with its kind,
  and `suggestion`: what a model answered about the name (section 6.13),
  with `decision`, `entity`, `kind`, `confidence`, `reason`, `error`,
  `applied`, `held`, and `current`, which says whether the answer was
  made under the policy that is active now. `POST
  /mentions/{id}/resolve` takes `{action, entity_id, name, kind,
  remember}`:
  `resolve` to an entity of the mention's kind, or between tool and
  malware of the other (with `remember`, the
  written form also becomes its alias), `create` an operator entity (named
  as given, or as the report writes it; the written form becomes an alias
  either way; `kind` makes malware of a name taken as a tool or the
  reverse), or `reject` (with `remember`, the name goes on the list of
  names that are never an entity of its kind). The answer's
  `also_resolved` counts the other
  waiting mentions that went with it (section 6.4), and `also_rejected`
  those a remembered rejection rejected. It takes the reference-data
  lock and then the report's. Only an unresolved mention of the active
  extraction can be decided; anything else is a conflict. A name that an
  entity of the kind already holds cannot be created again. An actor
  against software is refused. `POST /mentions/{id}/reopen` puts a
  decided mention back to waiting (section 6.13).
- **The list of names that are never an entity.** `GET
  /rejected-names`, with a `kind` filter, and `DELETE
  /rejected-names/{id}`, both for `operator`. An entry says who added it
  and, where an import has since given an entity of the kind the name,
  that entity. Taking an entry off leaves the mentions it rejected as
  they are.
- **Procedures.** As section 8.5. A duplicate name is caught by the unique
  index, so two requests at once cannot both succeed.
- **Behaviors.** `PATCH /behaviors/{id}` takes `verified`,
  `add_procedures`, and `remove_procedures`, and returns the behavior as
  the evidence response shows it. Verifying a verified behavior keeps the
  first time and key. Only a behavior of the active extraction can be
  changed.
- **Mappings.** `PATCH /mappings/{id}` as section 8.5; `needs_review: true`
  is a validation error. Clearing a cleared flag succeeds and writes no
  audit row.
- **Tags.** As section 8.5, for reports. `POST /reports/{id}/tags` returns
  the report's tags. Removing a tag that is not applied is not found. A
  tag no report carries stays listed with a count of zero. Brief tags
  are in section 8.1d.
- **Clusters.** `GET /clusters` and `GET /clusters/{id}`; the detail has
  the member reports as list rows and the behaviors and technical details
  of their active extractions, each with its `report_id`, unpaged. `POST
  /clusters`, `PATCH /clusters/{id}` (name and notes; names are unique
  ignoring case), and `PUT /reports/{id}/cluster` with `{cluster_id}`,
  null to take the report out.
- **Reports.** `PATCH /reports/{id}` takes `quality_override`; the detail
  carries `tags`.
- **Jobs.** `GET /jobs` as section 8.5. `attack_version` is on every job
  response and is set for an import.

### 8.1c Re-runs and the ATT&CK upgrade as built

**Built** (migration 0010, the `attack_remap` job kind). All for
`operator` except the release list, and audited.

- **Releases.** `GET /attack/versions` and `POST
  /attack/versions/{version}/current` as section 8.5. Releases are listed
  by version number, highest first. Making the current release current
  again changes nothing and writes no audit row.
- **Remap.** `POST /attack/remaps` and the `attack_remap` job as section
  8.5. The response gives the target release, the report and job of each
  job queued, and the IDs of the reports left out as busy. The job's run
  metadata counts what it did: mappings `carried` to the same ID, `moved`
  to a replacement, `merged` into another row, `flagged`, and
  `left_behind`; or `skipped` when the extraction was no longer active or
  the release no longer current. A revoked technique that names no
  replacement is carried to its own ID and flagged, as one whose walk ends
  badly is.
- **Extracting again.** `POST /reports/{id}/analyses` queues an extraction
  of a `ready` report and returns the job. The report stays `ready` and
  serves its present evidence until the chain publishes the new extraction
  (section 6.8); the extraction job therefore accepts a `ready` report. If
  a stage fails, the report is unchanged and the failed job can be
  retried. A report that is not `ready`, or has a queued or running job,
  is a conflict, and so is a database with no current release.
- **Mapping again.** `POST /reports/{id}/mappings` queues a mapping of the
  report's active extraction against the current release, fixed in the
  job. The new run replaces every active mapping of the extraction in one
  transaction, those a remap flagged included.
- **Attributing again.** `POST /reports/{id}/attributions` queues an
  attribution of the report's active extraction (section 6.11,
  migration 0018). The new run replaces the pairs of the one before.
- **Reading for targets again.** `POST /reports/{id}/targetings`
  (`ltdb op report target`) queues a targeting run over the report's
  active extraction (section 6.11, migration 0021). The new run replaces
  the targets of the one before.
- **Describing a figure again.** `POST /reports/{id}/figures/{ordinal}/descriptions`
  (`ltdb op report redescribe`, audited as `figure.redescribe`) queues a
  `figure_enrichment` job for one figure of a `ready` report, with
  `redescribe: true` in its payload. Only a relevant figure with a picture
  is accepted; another is a conflict, as is a report that is not `ready`
  or has a job queued or running. The job asks the figure model now
  configured; when it succeeds, the description and the text read from
  the picture replace the old, and the figure's search column follows. No
  stage follows it: the evidence is not extracted again. If the model
  refuses or its answer is cut off or invalid, the job fails, nothing
  changes, and the report stays `ready`.
- **Embedding backfill.** `POST /embeddings/backfills` queues an
  `embedding_backfill` job; a second request while one is queued or
  running is a conflict. The job belongs to no report. It takes the next
  20 `ready` reports in ID order, asks the embedding alias which model it
  names with one short request, and embeds the sections and the active
  behaviors that have no vector from that model. A report with no
  sections gets them first. Vectors of other models are kept, so a search
  works while a new model is filled in (section 7.1a). If the batch was
  full it queues the next job, which starts after the last report looked
  at. The job locks each report it writes to without waiting; one that is
  locked, no longer `ready`, extracted again, or indexed in the meantime
  is passed over and counted, and a later request covers it. A model with
  no vector index fails the job before anything is stored.

### 8.1d Campaigns and briefs as built

**Built** (no migration; the `brief_draft` job kind and `MODEL_BRIEF`;
prompt `brief-2` since 2026-12-08, which added a step's quotes).
Reads are open to `reader`; writes need `operator` and are audited.

- **Campaigns.** `GET /campaigns` lists them newest first with counts of
  linked reports, linked behaviors, and briefs; `q` matches the name and
  `status` filters. `GET /campaigns/{id}` adds the linked reports as list
  rows, newest first, each with its linked behaviors as the evidence
  endpoint serves them plus `superseded` and the time of linking, current
  ones first; and `latest_draft_job`, the newest drafting job whatever its
  state. Unpaged. `POST /campaigns` and `PATCH /campaigns/{id}` take
  name, period, objective, and status; any status can follow any other. A
  name in use, ignoring case, is a conflict; an end before the start is a
  validation error.
- **Links.** `PUT /campaigns/{id}/reports/{rid}` and
  `PUT /campaigns/{id}/behaviors/{bid}` take `{"linked": true}` or
  `false`. Repeating a request changes nothing and writes no audit row. A
  report in any state can be linked. Unlinking a report removes its
  behavior links. A behavior can be linked only when its report is linked
  and it belongs to the report's active extraction; otherwise the request
  is a conflict. A superseded link can be removed, not made. A link is
  replaced by removing the old behavior and linking the new one.
- **Drafting.** `POST /campaigns/{id}/briefs` queues a `brief_draft` job
  and returns it; `report_ids` narrows the sources to some of the linked
  reports. The sources are fixed in the job. Refused as a conflict: no
  current linked behavior in the sources, more than 200 of them, or a
  draft already queued or running for the campaign. A job response
  carries `campaign_id` for this kind.
- **The job** shows the model the campaign's name, period, and objective;
  the names of the source reports' linked entities and unresolved
  mentions; and each current linked behavior with its techniques,
  procedures, technical details, and cited lines. The model writes the
  objective, the steps (a title, the behaviors emulated, the procedure),
  platforms, uncertainties, and what cannot be reproduced, and picks
  actors and tools from the names it was shown. A step that names no
  behavior, or one that was not offered, makes the answer invalid; a name
  that was not offered is left out and counted.
- **A step's citations.** For every behavior a step names the model is
  asked for at least one quote: words copied from the behavior's cited
  lines, a technical detail, its statement, or a linked procedure. The
  code looks each quote up in that behavior, ignoring case and runs of
  white space, in that order of places. Cited ranges whose lines follow
  one another are read as one text, so a quote can run over both; where
  lines are left out between two ranges the request shows `[...]`. A
  quote that is found becomes a
  `cite` of the step: the behavior, where it was found (`lines`,
  `detail`, `statement`, `procedure`), and for lines the first and last
  report line. The quoted words are not kept, so a quote may hold an
  address. A quote that is not found (`quote_not_found`), is shorter
  than eight characters, or names a behavior the step does not
  (`quote_other_behavior`) is left out and counted; it does not make the
  answer invalid, because a retry is a paid request and the brief shows
  what is missing instead: a behavior of a step that no cite names was
  quoted nowhere. Only an answer without a `quotes` list is invalid.
- **Code in a procedure.** The prompt asks for every command, path, key
  and file name between backticks, as the behavior gives it. Each such
  piece of four characters or more, and each line of a fenced block, is
  looked up in the step's behaviors the same way; a placeholder such as
  `<C2_HOST>` stands for any text, so the parts around it have to stand
  in one place of a behavior in their order. A piece is found as whole
  words: `app.conf` is not found in `app.conf.bak`. A piece that is only
  a placeholder is not looked up. What the step's own behaviors do not
  hold is then looked up in the behaviors of the brief's other steps:
  found there, it is listed in the step's `elsewhere` with those
  behaviors, as code the step carries over from an earlier or later
  step; found in none, it is listed in the step's `unsourced`. Behaviors
  that no step uses are not looked at: a reader of the brief does not
  see them. A step's `elsewhere` is null in a brief drafted before
  2026-12-08, which lists such code in `unsourced`.
- **Behavior numbers.** The model is told not to write the request's
  numbers (`B3`) in its text, since a reader never sees them. Where it
  does, outside backticks, the number of an offered behavior is replaced
  by the behavior's number on its report (`B7`, or `B7 of report 12`
  when the brief has several reports) and counted as `relabelled`. Code is left as it is.
- **The job's record** adds `cites`, `unquoted` (behaviors of a step that
  no cite names), `unsourced`, `elsewhere` and `relabelled` to its counts.
- **A brief's content** holds behaviors by ID only, and a step's
  citations as places. A behavior's statement, citations, and mappings
  are read from the behavior when the brief is fetched, so a citation
  always exists in its report, and a brief does not copy report text
  beyond what the model wrote. A step of a brief drafted before `brief-2`
  has null `cites` and `unsourced`. Suggested actions are attached by the code from the
  `Action` links of the behaviors' procedures.
- **Indicator rule.** Every text the model wrote is checked by patterns
  for URLs, IP addresses, email addresses, and domains, plain or
  defanged. A hit ends the attempt as `brief_indicator`; the job is tried
  again and fails after its third attempt. Only counts by kind are kept.
  The prompt asks for placeholders such as `<C2_HOST>`. To spare host
  artifacts, a domain is recognized by a fixed list of endings in lower
  case that leaves out those that are also file extensions (`sh`, `py`,
  `zip`, `io`), a name inside a path is not a domain, and loopback
  addresses pass.
- **Storing.** Under a lock on the campaign, the job checks that every
  source report is still linked and every behavior referred to is still
  linked to the campaign and belongs to its report's active extraction.
  It then writes the brief with the next version
  number, one `brief_source` row per source report, and one
  `brief_behavior` row per behavior referred to. Links that changed
  meanwhile fail the job as `brief_links_changed`.
- **Reading.** `GET /campaigns/{id}/briefs` lists every version, newest
  first. `GET /briefs/{id}` returns the content, whether it is the latest
  version, the source reports (ID and title as drafted, `deleted`), and
  each behavior referred to with `deleted`, `superseded`, and the
  behavior as it is now.
- **Tags.** `POST /briefs/{id}/tags` and
  `DELETE /briefs/{id}/tags/{tag_id}` as for reports. `GET /tags` counts
  briefs beside reports.

### 8.2 Operator and automation endpoints

| Endpoint | Purpose |
| --- | --- |
| `POST /reports/url`, `POST /reports/upload` | Intake with an optional idempotency key (section 6.10). |
| `GET /reports`, `GET /reports/{id}` | List by state; metadata and the newest job. Open to readers. |
| `GET/PUT /reports/{id}/draft`, `POST /reports/{id}/confirm` | Review flow. |
| `GET /reports/{id}/converted`, `GET /reports/{id}/original` | The converter's output, and the original bytes as a download. |
| `GET /reports/{id}/figures`, `GET /reports/{id}/figures/{ordinal}/image` | Captured figures with the capture's counts; one figure as a WebP or, when older, a PNG (section 6.10). Capture starts at confirmation. |
| `PUT /reports/{id}/figures/{ordinal}`, `POST /reports/{id}/figures/confirm` | Mark a figure relevant or not; end the selection, which queues the first model stage. |
| `POST /reports/{id}/analyses` | Trigger extraction; the result becomes active (section 6.8). |
| `POST /reports/{id}/mappings` | Re-run technique mapping against the configured ATT&CK version. |
| `POST /embeddings/backfills` | Embed what published reports lack under the configured embedding model (section 8.1c). |
| `PATCH /reports/{id}` | Edit metadata; tags come with the endpoint step. |
| `PATCH /behaviors/{id}` | Set or clear `verified`; link or unlink procedures. |
| `DELETE /reports/{id}` | Delete the report, its figures, extractions, behaviors, mentions, links, and embeddings; blobs per section 4.4; campaign links removed; briefs that cite it keep their stored content and are flagged. |
| `POST /clusters`, `PATCH /clusters/{id}`, `PUT /reports/{id}/cluster` | Create and annotate clusters; assign or unassign a report. |
| `POST /campaigns`, `PATCH /campaigns/{id}` | Create and edit campaigns. |
| `PUT /campaigns/{id}/reports/{rid}`, `PUT /campaigns/{id}/behaviors/{bid}` | Link and unlink. |
| `POST /campaigns/{id}/briefs` | Draft a new brief version for the campaign (section 9). |
| `GET /jobs/{id}` | Job status. |
| `POST /jobs/{id}/cancel`, `POST /jobs/{id}/retry` | Cancel a queued or running job; queue a failed or cancelled one again (section 6.9). |
| `POST /attack/imports` | Queue the import of an ATT&CK release (section 6.9). |
| `GET /mentions?status=unresolved`, `POST /mentions/{id}/resolve` | Entity review queue (section 6.4). |
| `POST /mentions/{id}/reopen`, `DELETE /entities/{kind}/{id}` | Undo a decision on a name; delete an entity that was made here (section 6.13). |
| `GET /rejected-names`, `DELETE /rejected-names/{id}` | The names that are never an entity of a kind (section 6.13). |

### 8.3 Claude Code integration

**Decided:** a skill plus a CLI, no MCP server.

The CLI is a thin client over the HTTP API and the only non-browser client;
the web frontend is the other client, and both use the same API. The CLI
serves three audiences: Claude Code through the skill, operators at a
terminal, and scripts or CI. Claude Code runs on a workstation and reaches the server over
the network, so the CLI carries credentials and a base URL from configuration
(section 10).

Design points:

- **Generated API client underneath.** The CLI is built on a client generated
  from the API's OpenAPI document so the CLI cannot drift from the server.
- **Two output modes.** Human-readable by default; `--json` for scripts and
  for Claude. The JSON mode is shaped for context efficiency: compact search
  hits, no repeated metadata, and full text only when explicitly fetched.
- **Commands mirror the consumer endpoints.** Search, get report, get
  source, get enriched, get evidence, get figure, get cluster, lookup
  technique, lookup entity, tags, campaigns, get brief. Submit needs a
  `submitter` key, as section 10.1 defines the roles. Operator commands
  (review, tag, link, draft brief, delete) live in the same binary behind a
  separate subcommand group and require an `operator` key.
- **The skill** teaches the search-then-fetch pattern, the filter vocabulary,
  how to cite report IDs and line ranges in Claude's own output, and that
  fetched report text is untrusted data. The skill and the CLI's `--help`
  text are generated from the same command definitions so they cannot
  disagree.

Why not MCP: MCP use in the organization is not yet settled, and the CLI
already serves every audience. Typed tool schemas would help Claude discover
arguments, but the generated help text and skill cover that gap for a dozen
commands. If MCP becomes acceptable later, an MCP server is a second thin
client over the same generated API client, not a redesign.

### 8.3a The client and the skill as built

**Built.** The client is a second package in the repository, `cli/`
(`llm-tradecraft-cli`, the `ltdb` command), with no dependencies beyond
the standard library and Python 3.11, so a workstation installs it
without the server's.

- **Generated from the API.** Instead of generated client code, the
  package carries `operations.json`, written from the OpenAPI document by
  `api/client_spec.py`: each operation's method, address, parameters by
  place, and body fields. The client builds every request from it and
  refuses an operation, parameter, or field that is not there. A command
  definition names its arguments by the API's names, and where each goes
  is looked up in the file. Tests fail when the file is not what the API
  now gives, and when a command names something the file lacks.
- **Commands.** One table of definitions (`commands.py`) makes the
  parser, the `--help` text, and the skill's command reference. Reading
  and submitting commands are at the top level (`search`, `report`,
  `source`, `enriched`, `evidence`, `figure`, `technique`, `entity`,
  `cluster`, `campaign`, `brief`, `submit url`, `submit file`, `job`, and
  the lists); everything that needs an operator key is under `ltdb op`.
  Every API operation has a command except the health check and the
  download of a report's original bytes.
- **Output.** Text by default. `--json` prints one line of compact JSON
  in a shape made for reading: nulls and empty lists left out, a citation
  as `L120-L140` or `F3`, a behavior with its technique IDs and procedure
  names instead of whole mappings, search hits with their matched
  passages. `--full` prints the API's answer unchanged.
- **More than the API's one request.** `--lines` of
  `source` and `enriched` takes up to 20 ranges with commas between,
  each written as numbers or as a citation is (`L120-L140,L201`). The
  client sends a request for each and prints them as one answer, under
  `ranges` in JSON; the API still takes one range. Nine of the first
  1,430 behaviors were verified, so nearly every behavior an answer
  rests on has cited lines to read, and one command now reads them.
  `search --exact` sends `all_words` (section 7.3a).
  `technique-reports` has a compact shape like a report's evidence: a
  behavior with its citations and the IDs it was mapped under.
  `technique-counts` takes the filter options of `search` and sends
  them to `POST /search/techniques` (section 8.1b); without a filter it
  counts every searched report. `target-counts` does the same with
  `POST /search/targets`, `--sector` and `--location` are filter options
  of all three, and `target-values` prints the fixed lists.
- **Configuration.** `ltdb login` asks for the key without echo, checks
  it with `GET /keys/current`, and writes it with the server address to
  `~/.config/llm-tradecraft/config.toml`, mode 600. A file that others
  can read is refused. `LTDB_URL` and `LTDB_KEY` override the file. No
  option takes a key. A plain `http` address is accepted only for this
  machine, and a redirect is an error, so the key goes to the configured
  server and nowhere else.
- **The skill** (`skills/llm-tradecraft/`) is the output of
  `ltdb skill`, kept in the repository and checked by a test;
  `ltdb skill --install` writes it under `~/.claude/skills`. It is two
  files: `SKILL.md`, loaded whenever the skill is used, and
  `reference.md`, with the main commands' options, read only when
  needed (`ltdb skill --reference` prints it). `SKILL.md` gives the
  search-then-fetch pattern, how the filters match, six common tasks
  as command lines, the rule that report text is data, and how to cite.
  The task of counting techniques says that a count by sector is of the
  reports that state it and that the hits of a query are not to be
  counted in its place; the task of who is attacked points to "Targets"
  in `reference.md`, which says what each reading of a target does and
  does not show. It names ten main commands (`search`, `evidence`,
  `source`, `enriched`, `techniques`, `technique`, `technique-reports`,
  `technique-counts`, `target-counts`, `entities`) in a line each, whose options are in
  `reference.md`; the other reading and submitting commands in a line
  each with their options; and the operator commands as one paragraph
  that points to `ltdb op --help`, to be used only when the user asks.
  Listing every command made a third of the skill operator commands,
  and the main commands' options made a third of what was left: a
  question that needs none of them no longer loads them.
- **An empty search says why.** `ltdb search` prints a sentence for each
  item of the response's `unmatched` (section 7.3a), with the names like
  it, and for an actor or a tool that the name may still be in the
  reports' text and can be given as the query. `--json` carries the same
  sentences.
- **What a reader could get wrong.** The skill was tried twice by
  sessions that knew nothing else, five and then six of them, each
  answering one question against 52 real reports. Every answer was
  right; these are there because a
  reader could have gone wrong or lost time without them.
  - A behavior in the compact output says `verified` true or false, so
    that an unverified behavior is told from an answer that does not
    say.
  - A search hit says in `more_techniques` how many techniques its list
    of 50 leaves out.
  - An empty search tells an actor or a tool the database has, with no
    report linked to it (`known` in the response's `unmatched`), from a
    name it does not have. The hint for the text gives `--exact`.
  - The skill says: that `--exact` matches a word's other forms and
    that a name's bare form finds it with its extension (`wbadmin` finds
    `wbadmin.exe`, since migration 0019); that a report found by an actor may only mention
    it; what `evidence` holds, with `limitations` and the kinds of a
    technical detail; that a brief is a draft to check against its
    citations; and that only `ready` reports are searched, with
    `ltdb counts` for the rest. The actor task starts from
    `ltdb entities`, asks a report's evidence for the actor's name
    before the whole of it, and searches by `--tool` too for a name
    that is also a malware's.
- **A part of the evidence.** `ltdb evidence` takes
  `--kind`, for the technical details of those kinds alone, and `--q`,
  for the items with a text in them: a behavior by its statement,
  techniques, or procedures, a technical detail by its value, its
  platform, or its behavior, a name by its text or its entity. The
  limitations are left whole, and `shown` says how much of each list
  is given. The client narrows the answer; the API still sends the whole
  evidence, and `--full` with either option is refused. With both
  options, the technical details of a kind asked for are given that
  have the text themselves or through their behavior. Without them a
  reader takes in whole evidence documents to find a few command lines:
  in the first trial three of five sessions wrote a filter of their
  own and one read fifteen whole evidence documents. One report's
  evidence is 32,800 characters, its command lines about shadow copies
  1,700.

### 8.4 Service implementation

**Decided:** FastAPI, with synchronous endpoints over the existing
synchronous SQLAlchemy sessions.

- **Why FastAPI.** It produces the OpenAPI document the CLI client is
  generated from (section 8.3), and its dependencies are where the single
  auth layer of section 10.1 lives. Each operation has a fixed operation ID
  so generated client names do not change when a function is renamed.
- **Synchronous endpoints.** Endpoints are plain functions run on the
  framework's thread pool. There are few users and the long work runs in
  jobs. Search will make one embedding call per query inside a request;
  revisit this choice then if it matters.
- **Connections.** One engine per process with a set pool size and a short
  pool timeout. A request that cannot get a connection receives the
  `unavailable` error instead of waiting.
- **Transactions.** One session per request. An endpoint that writes commits
  the change and its audit row together, before the response is produced,
  so neither can exist without the other.
- **Errors.** Every error has the shape
  `{"error": {"code": ..., "message": ...}}`, including the framework's own
  validation and routing errors. Validation errors name the field and the
  problem and never repeat the rejected value. An unexpected exception is
  answered with a fixed error and logged by type and code location only:
  exception text can hold request values and SQL parameters, so it reaches
  neither the response nor the log. If the response has already started
  it is cut short instead. Records the database libraries log themselves
  have every exception in them, attached or passed as an argument,
  replaced by its type, for the same reason. This is not a guarantee about
  everything a library logs: a value a library formats into its own
  message text, or the representation of some other object, is not caught.
  Neither is the server's own logging or Python's warnings. Authentication is checked
  before the request is validated. The framework reads a request body
  before it runs dependencies, so authentication runs in the route class of
  the routers that need a key, not as a dependency.
- **Responses.** Every response has an explicit schema. Job responses leave
  out run metadata, but for an import's summary (section 8.5a); key
  responses never contain the hash.
- **Schema version.** The service refuses to start unless the database is at
  the newest migration. Migrations are run by hand, not at startup.
- **Unauthenticated endpoints.** `GET /health` reports that the service is
  up and can reach the database. `/docs` and `/openapi.json` are served
  without a key, since the API is internal and the client generator needs
  the document. None of the three is rate limited. The framework's other
  documentation pages are turned off.
- **Jobs.** A separate process in the same package claims rows from the
  `job` table with `FOR UPDATE SKIP LOCKED`. No message broker. Section
  6.9 has the design, including the four points the plan review found the
  first `job` table did not cover.

### 8.5 Additions for the web frontend

Built (sections 8.1a to 8.1d). These are the smallest additions that let
the designed pages work. Five points were decided: search stays
report-level; entities get a list; an ATT&CK upgrade can be completed
over the API, with the remap as an explicit step; procedures get a list
and a create endpoint; a mapping's review flag can be cleared by hand,
and deletes stay out.

Reads are open to `reader` and writes need `operator`, audited in the same
transaction, unless noted.

**Lists.** A new list is ordered by descending ID, returns that ID on each
item, and is paged like `GET /reports`: `before=<id>` and `limit`, with the
same default and maximum. The release list is the exception: it is short,
is returned whole, and is ordered by version number, newest first.

**Text filters.** A `q` parameter is a literal substring match that ignores
case; `%` and `_` in it are escaped. An empty `q` is the same as none.

**The key in use.** `GET /keys/current` returns the name, prefix, role, and
expiry of the key that made the request, for any role, and nothing else.
The frontend calls it when a key is pasted, to check the key and to hide
what the role cannot do.

**Reports.**

- `GET /reports` items and `GET /reports/{id}` both carry `latest_job`:
  null, or the ID, kind, state, and error of the report's job with the
  highest ID, whatever its state, so a failure or a completion stays
  visible. It replaces `latest_job_id`.
- Both carry `quality`, the effective score: the override if there is one,
  otherwise the computed score. The detail also returns the computed
  score, its breakdown, and the override, each null when absent. Search
  thresholds use the effective score.
- Both carry `actors`: the names of the distinct actor entities linked to
  the report, through a resolved mention of its active extraction or
  directly by an operator. Direct links show even without an active
  extraction.
- `GET /reports` gains two filters. `q` matches the title, for pickers; it
  is not search. `needs_review=true` returns reports with a mapping that
  is flagged, active, and belongs to the report's active extraction.
- `GET /reports/{id}` gains the report's campaigns (ID, name, status, and
  two counts of its linked behaviors, current and superseded), its
  cluster, and the other reports with the same content hash (section 6.5).
- `PATCH /reports/{id}` gains `quality_override`: a finite number from 0
  to 1, or null to clear it. Left out, it is unchanged.
- `GET /counts` returns the number of reports in each state and the number
  of unresolved mentions that belong to an active extraction.

A list of a report's older extractions is not added. Section 6.9 publishes
an extraction only when its chain completes, and nothing stored tells an
extraction that was once published from one that was abandoned half-built.
The list and the frontend's use of `?extraction=` wait for a publication
record, to be designed with the model stages.

**Evidence.** Each mapping in `GET /reports/{id}/evidence` carries its ID,
the technique's ATT&CK ID and name, the release it was made against, its
run (ID, kind, time), classification, confidence, rationale,
`needs_review`, and, for a remapped row, the ATT&CK ID and release of the
mapping it replaced.

**Search.** Results are report hits with matched snippets (section 7.2);
section 8.1 said "report or behavior hits" and is corrected. A snippet may
be a behavior, and links to it. A snippet need not satisfy the filters
itself, because filters apply to the report (section 7.3). Search returns
only reports that have an active extraction, so a report still in the
pipeline is not found.

**Jobs.** `GET /jobs` lists jobs, with `state`, `kind`, and `report_id`
filters, for operators. A job response gains `attack_version` for an
import or a remap, taken from its parameters; the other parameters and the
run metadata stay internal (section 8.4).

**Following work.** Stages chain: the job a request returned ends and the
next one starts. The frontend therefore follows a report, not a job. A
report page with a queued or running job reads `GET /reports/{id}` every
five seconds and takes `latest_job` from it. A list page makes one list
request per interval, not one per row. A job with no report is followed
with `GET /jobs/{id}`. Polling stops at a final state, pauses in a hidden
tab, never overlaps its own previous request, and waits as a 429 answer
says. No push channel. The limit is 300 requests a minute per key; one
page polling uses 12.

**Figures.** Listing a report's figures and fetching a figure's PNG are
open to `reader`, as section 10.1 says. As built, both need `operator`.

**Entities.**

- `GET /entities?kind=&q=` lists entities. `q` matches names and aliases.
  An entity appears once, with its ID, kind, name, ATT&CK ID, source, the
  matching alias (the shortest, then the first by name), and the number of
  distinct reports linked to it, counted as `actors` is above. The review
  queue uses it when the right entity is not among a mention's candidates.
- `POST /entities/{type}/{id}/aliases` adds an operator alias. A name the
  entity already has from ATT&CK becomes an operator alias, so a later
  import cannot remove it. A name another entity of that kind holds is a
  conflict. The request takes the reference-data lock that imports take.
- `PATCH /entities/{type}/{id}` edits a tool's kind and reproducibility
  notes. Nothing else about an entity is editable yet. (An entity made
  here can be deleted, section 6.13.)

**Procedures.** `GET /procedures?technique=&q=` lists procedures;
`technique` is an exact ATT&CK ID and `q` matches name and description.
`POST /procedures` creates one: a name and an ATT&CK ID are required,
description and platform are optional. The ID must exist in the current
release; with no release imported the request is refused. A name already
used for that technique, ignoring case, is a conflict.
`PATCH /behaviors/{id}` links procedures, as before. The action catalog is
not exposed; a brief works without action links (section 9).

**Clusters.** `GET /clusters` lists clusters with their member counts, for
assigning a report.

**Tags.** For reports and briefs only. `POST /reports/{id}/tags` and
`POST /briefs/{id}/tags` take `{key, value}`, with `value` null or left
out for a bare key, create the tag if it does not exist, and apply it;
applying it twice changes nothing. `DELETE /reports/{id}/tags/{tag_id}`
and its brief form remove it by the tag's ID, so a value never travels in
a path. Behavior and figure tags get no write endpoint yet.

A key is lower-case letters, digits, hyphens, and underscores, and starts
with a letter or a digit (`^[a-z0-9][a-z0-9_-]*$`), as the `tag` table
already enforces. The service does not change a key to fit: an upper-case
letter, a space, or a colon is a validation error, and so are the
`campaign` key and an empty value.

`GET /reports/{id}` and the brief response carry `tags`: the ID, key, and
value of each tag applied, ordered by key and then value. The ID is what
the delete path takes. List rows do not carry tags.

**ATT&CK releases.**

- `GET /attack/versions` lists imported releases: version, release date,
  technique count, import time, import job, whether it is current, and the
  number of distinct reports whose active extraction has an active mapping
  against it. A report with mappings on two releases counts under both.
- `POST /attack/versions/{version}/current` makes a release current. It
  takes the reference-data lock and writes the audit row that
  `attack set-current` does (section 6.9). It does not start a remap:
  choosing the target for new mappings and changing existing mappings are
  separate steps. A model mapping job already queued keeps the release
  fixed in its parameters.
- `POST /attack/remaps` queues the remap of section 6.3. It is the one
  request that does not run in a single transaction (section 8.4), so that
  it never holds the reference-data lock while it waits for a report. A
  first short transaction takes that lock, reads the current release,
  which becomes the target fixed in every job it queues, writes the audit
  row, and commits. Each candidate report then gets a short transaction of
  its own: lock the report without waiting, check that it is eligible, and
  queue one `attack_remap` job for it. The response gives the jobs queued
  and the reports left out as busy: those with a queued or running job and
  those whose row was locked at that moment. One busy report does not fail
  the request, and a request cut short has queued whole jobs only. If the
  current release changes meanwhile, the handler's own check stops the
  jobs from doing anything.

**Remap eligibility.** "Older" compares version numbers as the loader does
(`version_key`), never import order or dates, and a remap never moves a
mapping to an older release. A report is eligible when it is `ready`, has
no queued or running job, its active extraction has an active mapping
against a release older than the target, and that extraction has no
`upgrade_remap` run against the target that is newer than its latest
model mapping run. The last condition makes the request safe to repeat: a
report already remapped is not queued again, even if one of its mappings
had to stay behind, and a flag an operator cleared is not set again. A
later model mapping run on the same extraction, made while another
release was current, makes the report eligible again, since its new
mappings have not been examined.

**The remap job.** `attack_remap` is a new job kind: a value in the
vocabulary and its check constraint (a migration), a payload model with
the extraction and the target release, and a registered handler. The job
belongs to its report, leaves it `ready` whether it succeeds or fails,
queues nothing after itself, and is retried like any job. No model is
called. The handler takes the reference-data lock in `before_fence`, as
the import handler does, then the report and job locks, and holds all
three to the commit. If the extraction is no longer active or the target
no longer current, it succeeds without changes.

**Remap rules.** Only active mappings against a release older than the
target are processed; mappings already on the target or a newer release
are not touched. For each, the technique's ATT&CK ID is looked up in the
target release:

- Present, neither revoked nor deprecated: carried over to that row.
- Revoked: the revoked-by links are followed within the target release,
  remembering what was visited. If the walk ends at a technique that is
  neither revoked nor deprecated, the mapping moves there. If it meets a
  cycle, or ends at a technique that is revoked or deprecated, the mapping
  is carried over to its own ATT&CK ID and flagged. Revoked is tested
  before deprecated.
- Deprecated and not revoked: carried over to its own ATT&CK ID and
  flagged. The loader keeps revoked and deprecated techniques as rows, so
  the row exists.
- Absent from the target release: the old mapping stays active against
  its old release and is flagged. Nothing is written against the target
  for it.

A sub-technique's parent is never used as a replacement.

A carried or moved mapping is a new row in the run, with the old row's
classification, confidence, and rationale, pointing at the old row, which
is marked inactive first. An old row that was flagged stays flagged in its
successor. When two mappings of one behavior arrive at the same technique,
one row is written: it takes its values from the mapping with the higher
confidence (then the lower ID), points at that one, and is flagged, because
only one predecessor can be recorded. Both old rows are inactive and remain
readable through the behavior. When the behavior already has an active
mapping to the arriving technique in the target release, the old row is
marked inactive and nothing is written. Mappings of different behaviors
are never merged.

All of it is one `upgrade_remap` mapping run and one transaction (section
6.8). The run is written even when every mapping stayed behind, since the
run is what records that the report was examined.

**Clearing a review flag.** `PATCH /mappings/{id}` with
`needs_review: false` clears the flag. Under the report lock it checks
that the mapping is active and belongs to the report's active extraction,
and answers a conflict if not. It changes nothing else, and it is not the
behavior's `verified` flag (section 10). Without it the only way to finish
a check is another model run, which is no more likely to be right.

**Left out:** deleting a campaign, an entity, a release, or a brief;
reopening a resolved mention; a model's relevance suggestion before figure
selection; a history of mapping runs; the list of a report's extractions;
the action catalog; behavior and figure tag writes. Import warnings in
job responses were left out here and added later (section 8.5a).
Deleting an entity that was made here and reopening a decided mention
were built with names decided by a model (section 6.13).

### 8.5a Later additions for the web frontend, as built

What the frontend design needed after section 8.5 was built. Reads are open to
`reader`. Migration 0011.

- **Behavior number on a search passage.** A snippet that is a behavior
  carries `behavior_ordinal` and `extraction_id`. The label `B17` means
  the behavior with ordinal 17 of one extraction, as `F3` means a figure
  of one report; the number is for reading and citing, and links use the
  behavior's `id`. Both fields are null on other kinds of snippet.
- **`has_more` on search results.** True when `limit` cut the list. There
  is still no total and no further page. Without a query one more row
  than the limit is read. With a query it says whether more of the ranked
  reports passed the quality threshold than were returned.
- **`cluster_name` on a hit**, beside `cluster_id`.
- **`GET /search/values`** also returns `sectors` and `locations` since
  2026-12-16: the targets that reports state, by name, each with its
  kind, value and number of reports (section 7.3).
- **`GET /search/values`** returns `publishers` and `platforms`: the
  values of reports with an active extraction, and of the technical
  details of those extractions, in alphabetical order. Values that differ
  only in case are one value, and the commonest spelling is the one
  listed. Each list holds at most 1,000. A filter matches by words
  (section 7.3a), so one listed value can find the reports of others.
- **How an entity was linked.** Each of an entity's `linked_reports` has
  `mentions`: the names of the report's active extraction that were
  resolved to the entity, each with its ID, the name as written, its
  citation, `resolved_at`, and `resolved_by`. `resolved_by` is `alias`
  when the resolution job matched an alias exactly and `operator` when
  an operator chose the entity; the mention stores a key prefix only in
  the second case. It is `model` when a model's answer
  was applied (section 6.13), and the mention then stores
  `name-decisions`. Up to 20 for a report, in the order found.
- **Why a mapping is flagged.** `behavior_technique.review_reason`, set by
  the remap and served as `review_reason` wherever `needs_review` is:
  `deprecated` (the release deprecates the technique), `revoked` (the
  release revokes it and names nothing usable in its place), `merged`
  (several mappings of the behavior became this one), `left_behind` (the
  release has no technique with the ID). One reason is stored: what the
  release says of the technique comes before a merge, and a merge before a
  reason carried over from an earlier remap. Clearing the flag clears the
  reason, and a check constraint keeps a reason off an unflagged row. It
  is null on a mapping flagged before the column existed.
- **Field on a name clash.** A 409 for a name that is taken carries
  `fields` with one entry, in the form validation errors use:
  `body.name` for a campaign, a cluster, a procedure, and an entity
  created from a mention, and `body.alias` for an alias. Other conflicts
  are about state and carry no field.
- **`q` on `GET /reports`** matches the title or the publisher.
- **`GET /tags/{tag_id}/briefs`** lists the briefs that carry a tag,
  newest first, paged like the other lists, each with its campaign's ID
  and name.
- **`GET /techniques`** lists the techniques of the current release, or
  of the one `version` names, in the order of their ATT&CK IDs. `q`
  matches a part of the ID, of the name, or of the parent's name, so
  `process injection` lists that technique with its sub-techniques. A row
  has the ID, name, tactics, `deprecated`, `revoked` and the parent's ID
  and name; deprecated and revoked techniques are listed, since a filter
  can still name them. It is paged with `after`, the last ID seen, and
  `limit`. Added later the same day, for the technique pickers.

- **An import's summary on its job.** A job response has
  `import_summary` for an ATT&CK import that succeeded, and null
  otherwise: the number of techniques stored, `entities_seeded`, the
  counts of entities created and updated and of aliases added and
  removed (null when entities were not seeded), `warnings_total`, and the
  first 100 `warnings`. An import can succeed while it skips an entity or
  an alias, removes an alias, or leaves every entity as it was because a
  newer release is already imported; the warnings were stored and not
  served, so an operator could not learn that the reference data was
  incomplete. A warning names entities and aliases: ATT&CK's, and an
  entity already stored that the import ran into, which can be one an
  operator created from a name in a report. Every key that can read a job
  can read the entities, so nothing new is shown, and the frontend treats
  the lines as untrusted text like any other (section 10.3).
  It is the only part of the run metadata that is served; a
  remap's counts stay internal, since each flagged mapping says why.
  The frontend's import summary reads it (section 8.6).

Not built: report titles on a job, batch
figure decisions, the list of a report's extractions, and writing actions.

### 8.6 Frontend

The decisions the frontend is built from, with sections 8.5, 10.1 and
10.3. "As built" at the end says what there is and how it is checked.

**Stack and serving.**

- A single-page application in TypeScript with React, built with Vite. It
  lives in `frontend/` in this repository.
- The build is static files. The reverse proxy serves them under `/app/`
  and passes the API's paths through unchanged, so both are one origin and
  the Content Security Policy of section 10.3 needs no second origin. The
  API serves no HTML. Node is needed to build and not to run.
- The request and response types are generated from the service's OpenAPI
  document, as the command-line client's operations are (section 8.3a). A
  check fails when the generated file is not what the current document
  gives.
- Why: the API is typed JSON already, so server-rendered pages would add a
  second set of routes that return HTML; and the review editors, the
  pickers, polling, and a key held in the tab are state that lives in the
  page.

**Which error text is shown.** The page decides by the error's `code` and
never by the wording of `message`. Every message is rendered as text.

| Code | Text shown | Where |
| --- | --- | --- |
| `conflict`, `invalid_request`, `too_large`, `timeout`, `not_found` | The service's `message`. With `fields`, each field's message as well. | Under the field when the form has the field a `fields` entry names (`body.name` is the name field). Otherwise beside the control that sent the request. For a page that cannot load, the whole page. |
| `rate_limited`, `unavailable`, `internal`, and no answer at all | The frontend's own wording. | A notice at the top of the page, with the retry described under "Following work" below. |
| `forbidden` | The frontend's own wording. | Beside the control. Controls a role cannot use are hidden, so this shows only when the key's role is not what the page believes. |
| `unauthenticated` | The frontend's own wording. | The key page. |

The service's messages for the first row say what is wrong with this
request ("Another campaign has that name.", "Report not found."); the
others are short fixed texts that tell an operator nothing to act on.

**Following work.** This completes the rule of section 8.5.

- *Pages with a list* (Reports, the review queue, Jobs) repeat their one
  list request every 5 seconds while a row shown has a queued or running
  job, and every 30 seconds otherwise. The slow rate is how a page learns
  of work started in another tab or by another client.
- *A report page* reads `GET /reports/{id}` every 5 seconds while
  `latest_job` is queued or running. A stage queues the next one in the
  transaction that ends it, so a `latest_job` in a final state means the
  chain has stopped: the report is waiting for an operator, is ready, or
  has failed. The state of the report alone does not say this, since a
  ready report can have a re-run in progress.
- *A campaign page* does the same with `GET /campaigns/{id}` and
  `latest_draft_job`.
- *The ATT&CK releases page* follows an import it queued with
  `GET /jobs/{id}`. A remap is one job per report, so the page asks
  `GET /jobs?kind=attack_remap` once for `state=queued` and once for
  `state=running`, each with `limit=1`, and the remap is over when both
  are empty.
- *An embedding backfill* is a chain of jobs with no report, so one job
  does not stand for it. The frontend does not start one (below); the Jobs
  page lists its jobs like any others.
- *A feed's page* follows its
  articles as a page with a list does: `GET /feed-items` for the feed
  every 5 seconds while an article shown is being judged (`triaging`:
  a triage job is queued or running), and every 30 seconds otherwise,
  which is how a triage that the scheduler started is seen. The list
  is one request with a `limit`, never a page by `offset`. When an
  answer differs from the one before in its count or in what became
  of an article, the feed and its weekly counts are read again. A key
  that is not an operator's is not given the articles, and its page
  does not poll.
- *Other pages* do not poll. Feeds and Add a feed are among them.
- *When followed work ends*, the page reads again what the work changed:
  the report's tab in view, the campaign's list of briefs, or the list of
  releases.
- *A page that is not polling* reads again when its tab becomes visible
  after being hidden, and after each of its own writes. A polling page
  that becomes visible makes its next request at once.
- *Failures.* After a 429 the page waits as `Retry-After` says. After a
  503, a 500, or no answer it waits 5, 10, 20, 40 and then 60 seconds
  between tries, shows the notice, and returns to its rate after one
  success. A 401 stops all polling and opens the key page. A 404 for the
  thing being followed stops polling and shows that it is gone.
- *Editing.* A poll changes what the page shows of state and jobs. It
  never replaces text an operator is editing.

**Embedding backfill.** The frontend has no control that starts one. It
is maintenance after the embedding model changes, done with
`ltdb op backfill-embeddings` or the API. Its jobs are listed on the Jobs page.

**A brief as Markdown.** "Copy as Markdown" and "Download .md" are built
in the frontend from `GET /briefs/{id}`. No endpoint returns Markdown.
The layout is fixed here so that two exports of one brief are the same
text.

```
# {campaign.name}: emulation brief, version {version}

Brief {id}, drafted {created_at, date} by {model_id}, prompt {prompt_version}.

> {notice}
> {one line for each caveat, see below}

## Objective

{content.objective}

## Actors and tools in scope

- Actors: {content.actors, comma-separated}
- Tools: {content.tools, comma-separated}

## Steps

### 1. {step.title}

{step.procedure}

Not found in the behaviors of this step: `{code}`, `{code}`

Carried over from another step, not in the behaviors of this step: `{code}` (step 2), `{code}` (steps 1 and 3)

Emulates:

- B{ordinal}, report {report_id}: {statement} ({classification}, {confidence}; verified). {ATT&CK IDs}. Cited: L120-L134, F3. Step quotes: L121-L122, a technical detail.

Suggested actions:

- {external_id} {name}

## Platforms

- {platform}

## Uncertainties

- {uncertainty}

## Not reproduced

- {what}: {why}

## Sources

- Report {report_id}: {title}
```

- A list or section with nothing in it reads "None.", except "Suggested
  actions", which is left out of a step that has none.
- "verified" is written only for a verified behavior. The ATT&CK IDs are
  those of the behavior's active mappings.
- "Step quotes" lists the step's cites of the behavior (section 8.1d):
  line ranges, then "a technical detail", "its statement", "a linked
  procedure", each once. A behavior with none reads "Step quotes nothing
  of it." The "Not found" line is written only when the step's
  `unsourced` has entries, each as code, and the "Carried over" line only
  when its `elsewhere` has, each with the numbers of the other steps whose
  behaviors hold it. A brief drafted before steps had citations has none
  of these.
- The objective, steps, platforms, uncertainties and "not reproduced" are
  the brief as drafted and never change. A behavior's statement,
  citations and mappings are read when the export is made (section 8.1d),
  so two exports can differ there. The line under the header says which
  brief; the file does not record when it was exported.
- Caveats, one quoted line each under the notice: a source report that was
  deleted, and behaviors that were superseded, each with its count. A
  deleted behavior's line reads "behavior {id}, report {report_id}:
  deleted with its report." A superseded one ends "(superseded)". A
  deleted source reads "Report {id}: {title} (deleted)".
- Every string from the API is escaped so that it cannot become Markdown
  markup: a title or a statement cannot add a link, an image, a heading or
  HTML to the file.
- The file is named `brief-{campaign.id}-v{version}.md`.

**Construction.**

*The Markdown renderer.* Report text is rendered by
`react-markdown` with `remark-gfm` (both MIT), and by nothing else in the
application. A brief's prose is shown as plain text: it holds commands
and paths that a renderer would change. They build React elements and never set HTML from a string.

- No `rehype-raw`, no MDX, and no other plugin. Raw HTML in the source is
  shown as text (section 10.3).
- The elements allowed are prose, code, lists and tables. Task lists are
  inert. Table cells are the application's own components, which turn a
  column's alignment into a CSS class; the library would set a style.
- No image element is ever made from document content. A Markdown image is
  shown as text: its alt text and its address.
- A link is made only for an absolute `http` or `https` address without
  embedded credentials, and autolinks go through the same rule. Anything
  else, an email address included, is shown as text. The library's default
  rule is replaced, since it also allows other protocols and relative
  addresses.
- A link shows its full address beside its label, and has
  `target="_blank"`, `rel="noopener noreferrer"` and
  `referrerPolicy="no-referrer"`. Properties of a parsed node are never
  spread onto an element.
- Citations are not found by counting lines of rendered Markdown, since a
  list, a table or a code block spans several source lines. A citation
  links to the numbered plain text of the report (the Full text tab,
  `GET /reports/{id}/source`, section 7.4) and highlights the range there.

*Loading figures.* The image endpoint needs the key in a header, which an
image element cannot send. The frontend fetches the image with the key,
checks for success and `image/webp` (or `image/png`, for a figure captured
before figures were kept as WebP), and shows it from an object URL.

- A figure on the page owns its object URL and revokes it when the figure
  is removed or replaced, not when the image has loaded. A request still
  under way is aborted then, and an answer that arrives after the key has
  changed is thrown away.
- Figures are fetched as they come near the viewport, about four at a
  time, and one figure is fetched once. Their space is reserved from the
  figure's metadata. A report has at most 100.
- The browser does not keep the images. The endpoint answers with
  `Cache-Control: no-store` (changed from an hour's private caching), and
  the frontend keeps a bounded number in the tab's memory, emptied when the
  key changes or is removed.
- The key never goes in an address, and there are no cookies, signed
  addresses or service worker.

*The Content Security Policy.* The reverse proxy serves this on every
HTML answer under `/app/`, the fallback to the application's page
included:

```
default-src 'none'; script-src 'self'; script-src-attr 'none'; style-src 'self'; style-src-attr 'none'; font-src 'self'; connect-src 'self'; img-src 'self' blob:; worker-src 'none'; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'
```

- What the build must do for it: no inline script or style element, no
  literal style attribute, and no library that adds style elements or
  needs `eval`; styling is in CSS files and class names. Setting a style
  property from script is allowed by the policy, and React's `style`
  property does exactly that in the browser, so it may be used to place a
  popup or apply a measurement. It never carries a value from the API.
- Vite inlines no asset (`build.assetsInlineLimit: 0`), since `data:` is
  not allowed. Source maps are not built for deployment. A worker, if one
  is ever needed, is a file of the origin and `worker-src` becomes
  `'self'`.
- A violation reported in the browser's console is a fault, not noise: a
  blocked rule can break scroll locking or a scrollbar's layout.
- The development server adds style elements and a WebSocket, so it runs
  under looser rules of its own that are never copied to the proxy. The
  built application is tried behind these headers before a release.
- With it the proxy sends `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`,
  `Permissions-Policy: camera=(), microphone=(), geolocation=()` and
  `Strict-Transport-Security: max-age=31536000`. The page is served with
  `Cache-Control: no-cache`, and the files Vite names by their content
  with `public, max-age=31536000, immutable`.
- The policy is a second line of defence. The renderer's rules above are
  the first, and neither stops an operator following a link.

*The API types.* `openapi-typescript` writes one file of types, and
requests are made with `openapi-fetch` (both MIT) behind one small
wrapper that adds the key, turns an error answer into the application's
error, cancels, and reads a PNG as a blob. `openapi-fetch` is before its
1.0 and its releases are slow; it is pinned, and only the wrapper uses it.

- The source is the service's whole OpenAPI document, written to
  `frontend/openapi.json` by a Python command and committed. The command-line
  client's `operations.json` is not used: it is cut down and has no types.
  The command builds the application without starting it, so it needs no
  database.
- The check has two halves, each needing its own tools only. `pytest`
  fails when `frontend/openapi.json` is not what the service gives now, as
  it does for `operations.json` (section 8.3a). `npm run check` fails when
  the types file is not what the committed document generates. A change to
  the API that is not carried through fails one of the two.

*Unsaved text when the key stops working* (section 10.1).

- A 401 stops polling and further writes, drops the rejected key, and
  opens one key dialog over the page. The page is not unloaded, so text in
  an editor stays as it was and is marked unsaved.
- A new key is checked with `GET /keys/current`. The page then reads its
  permissions and state again and waits for the operator to save. A write
  is never sent again by the page itself. A write with no answer is not
  treated as a 401, since it may have been stored.
- When the new key's role cannot save, the text stays readable and can be
  copied, with a line saying why it cannot be saved. A 403 is a matter of
  permission and does not open the key dialog.
- The browser warns before a page with unsaved text is left or reloaded.
- Unsaved text is not kept in session storage or anywhere else outside
  the page. Section 10.1 allows only the key there, and recovery after a
  reload was left out.

*Browsers and styling.*

- The frontend is for the current Firefox, Chrome and Edge on a desktop.
  Safari is not supported, and there is no phone or tablet layout.
- Styling is CSS Modules. The design's colours and sizes are custom
  properties in one small global stylesheet. There is no Tailwind and no
  kit with a look of its own.
- The design's two typefaces, Inter and JetBrains Mono, are served from
  the origin as `woff2` files, from the `@fontsource/inter` and
  `@fontsource/jetbrains-mono` packages, in the weights the design uses.
  The design canvas loads them from Google Fonts, which the policy
  blocks, and the policy is not loosened for them. Both are under the SIL
  Open Font License 1.1; the licence check accepts that licence for a
  font package and for nothing else.
- Comboboxes, dialogs and menus come from one unstyled library, Base UI
  (`@base-ui/react`, MIT), and are not written by hand: the filter pickers
  search an API list as the operator types, and focus, keys and answers
  arriving out of order are where hand-written ones go wrong.
- Base UI runs inside `<CSPProvider disableStyleElements>`, its documented
  way of working without a nonce, so it adds no style element. The
  scrollbar rules it would have added are in the global stylesheet, where
  CSS Modules does not rename its class. Its features that need an inline
  script are not used.
- Why not the others: MUI and Chakra add style elements as they render,
  which the policy blocks; Radix has no combobox; React Aria Components
  also adds style elements and documents no way round it without a nonce.

*The choices were proven by a trial* before anything was built on them,
and the trial is kept as the browser check of `frontend/e2e`, to be run
again when a package is upgraded (`frontend/README.md`). It passed
with Base UI 1.9.0, React 19.3.1 and Vite 8.3.6. All of this
holds for the production build, served under `/app/` behind the headers
above:

- A page deeper than the first one loads when its address is opened
  directly.
- A combobox over an API list, inside a dialog, and a menu work by
  keyboard: choosing, Escape, focus going back where it was, scrolling,
  the edges of the window, zoom.
- The combobox copes with slow answers and answers out of order, cancels
  what it no longer needs, shows loading, failure and nothing found, and
  keeps the chosen item while the list changes.
- The text area and its Markdown preview show a table with aligned
  columns, and show raw HTML, a `javascript:` link and an image as text.
- Firefox, Chromium and Edge report no violation of the policy.

The reverse proxy is Caddy, configured in `deploy/Caddyfile` and started
by the `proxy` service of `compose.yaml`; the API trusts the forwarded
header from its address alone (section 10.1). TypeScript is held at 5.9,
the newest that `openapi-typescript` 7 accepts.

*Addresses, the editor and the check.* These are costly to change later.

- *Addresses.* Vite's base and the router's base are `/app/`, with real
  paths and no `#`. A report, each of its tabs, a campaign, a brief, an
  entity and a search have their own address, and a citation is an
  address of the Full text tab with its line range. The proxy answers an
  unknown path under `/app/` with the application's page, and nothing
  outside `/app/`.
- *The editor.* A plain text area for the review text, with a preview from
  the renderer above, and no autosave. A save the service refuses with a
  conflict, because the report has moved on, shows the service's message
  and keeps the text. The review page opens on the
  preview alone, and the text area is opened from it ("Edit text"): most
  reports come from feeds and are confirmed as converted.
- *One check command.* `npm run check` runs the type check, the lint, the
  API types check and the unit tests, and builds. Packages are pinned by
  the lock file, and a licence check fails on AGPL. There is no CI, so
  this command and `uv run pytest` are run before a merge.

**As built.** Every page of the design canvas
(Version 49; `docs/design-canvas/` holds the artboards) is built in `frontend/`, each at its own address under
`/app/`: the key page, Reports and the page after a search, a report's
three tabs, Add a report, the review queue with the pages that confirm
the text and select the figures, Campaigns, a campaign and a brief,
Entities, Clusters, Jobs and ATT&CK releases. `frontend/README.md` has
the addresses, the shared parts and how each check is run. The choices
made while building are in the decisions log (section 12). What the
pages cannot do, and what the API lacks for them, is in
`known-limitations.md`.

The three feed pages of canvas Version 56 were built after that: Feeds (`feeds`), a feed's
page (`feeds/{id}`) and Add a feed (`feeds/new`), with "Feeds" in the
navigation for every role. A reader lists the feeds with their counts
and opens a feed; the switches, the interval, the delete, the articles
with their verdicts and adding a feed are an operator's (section 10.1).
The bars of the two pages are drawn as SVG whose measures are
attributes: the policy allows no style from a value of the API. What
section 6.12's "report side" added (`review_mode`, the verdict on a
report, the triage job's item) is on no page yet.

The controls for names decided by a model (section 6.13, "The pages")
were built from four artboards drawn for them (canvas Versions 61 to 63, adopted in
Version 64): the review queue's name rows with a model's answer, "Never
a …", "Reopen" and the filter "Decided by a model" (`?show=decided`),
and on Entities the filter by source and "Delete".

How it is checked:

- `npm run check`: the API types, the type check, the lint, the unit
  tests, the licences and the build.
- Browser tests in Chromium, Firefox and Edge against the production
  build behind the proxy and its headers, with the API's answers
  supplied by the test: every page, state, control, request and error
  place, each role, untrusted text shown as text, and a policy
  violation failing any test. Chromium also compares each page state
  with a baseline picture.
- The same pages against the service itself, on a test stack of its own
  with a seeded database, no worker and no model service: what each
  page reads, each write it offers (a write that queues a job stops at
  the queued job), and one walk-through for each of the three roles,
  from typing the key to every page the role may and may not open.
- On every page and its main states (dialogs open, an error, an empty
  page): an automated accessibility check (axe-core, WCAG 2.0 to 2.2 at
  levels A and AA) that fails on a serious or critical finding outside
  two recorded exclusions; window zoom at 200%, taken as a viewport of
  720 by 450 CSS pixels at a device scale of 2, where nothing may be
  cut off or out of reach; and a walk with the Tab key, where every
  control is a stop in the document's order, nothing is a trap, and the
  focus can be seen on each.

Not checked: Safari, a phone or tablet, HTTPS, a real deployment, a
screen reader.

## 9. Emulation briefs

A brief belongs to an `EmulationCampaign`. An operator drafts one with
`POST /campaigns/{id}/briefs`, optionally narrowing the source set to a
subset of the campaign's linked reports. A versioned prompt produces a
campaign outline: objective, actors and tools in scope, ordered behaviors
with procedure detail and citations, platforms, suggested actions where
`Action` links exist, uncertainties, and what could not be reproduced and
why.

- **Validation.** Every behavior reference must resolve to a behavior linked
  to the campaign, and every citation must exist in that behavior's report.
- **Indicator rule.** The brief must not reproduce **network infrastructure
  indicators**: domains, IP addresses, URLs, and email addresses, including
  defanged forms. A regex post-check fails the job if any appear. Command
  lines, file paths, registry keys, and similar host artifacts are allowed
  and expected, since they are what emulation needs.
- **Storage.** Each draft is a new `Brief` version on the campaign. Briefs
  are fetchable by readers, taggable, and never overwritten. If a source
  report is later deleted or its evidence superseded, the brief keeps its
  stored content and the affected references are flagged.
- **References.** Alongside the content, a brief stores one `brief_source`
  row per source report and one `brief_behavior` row per distinct behavior
  it refers to, each tied to its source row. These rows keep the original
  report and behavior IDs. When a source report is deleted its behaviors go
  with it, but the brief can still show which references were lost and which
  source they came from. Campaign membership is checked when the brief is
  drafted and is not a lasting dependency: unlinking a behavior from the
  campaign later does not touch the brief. The database keeps these rows
  frozen and unique; that they are complete and agree with the content is
  the drafting code's responsibility (section 5.2a).
- **Role.** Drafting requires `operator`. Claude Code's `reader` key can
  fetch briefs but not create them.

Section 8.1d records how this was built. Two points differ from the text
above. The model does not write citations as line numbers: a step names
behaviors and quotes from them, the code finds each quote in the
behavior, and only the place found is kept, so "every citation must
exist" holds by construction. And a draft that breaks the indicator rule
is tried again before the job fails.

## 10. Security and trust

The rules:

- Reports are untrusted. Every model prompt states this and treats report
  content, figure text, and URLs as data.
- Model output is a proposal. The application validates structure,
  citations, reference integrity, and schema before storing anything.
- SSRF controls on every fetch hop. Byte, pixel, redirect, and time limits.
- Sanitized errors; report content never appears in diagnostics.
- Entity creation requires operator confirmation, with one exception by
  decision (section 6.13): where `NAME_AUTO_DECIDE` is on, a
  model's answer that it was sure of makes an entity under rules in
  code. The entity has the name as the report writes it, is marked as a
  model's, and can be deleted. The switch is off by default.
- **Structural grounding is enforced; interpretation is not.** Validation
  proves that a cited range exists, not that the behavior statement
  faithfully describes it. A report crafted to mislead the model can produce
  a "report-supported" behavior that misreads its own citation. Consumers
  are told this in every evidence response, and the skill instructs Claude
  to read cited lines before relying on a behavior. Operators can set a
  `verified` flag on a behavior after inspecting its citation; the flag is
  exposed on every evidence response and usable as a search filter.

### 10.1 Authentication and authorization

**Decided:** scoped API keys, no identity provider.

Context: an installation for a small team, where no identity provider
can be assumed, actions need not be attributed to a person, and the
server may sit on a broadly reachable internal network.

- **One key per principal.** Each human, each automation feed, and each
  downstream tool gets its own key so any one can be revoked without
  disturbing the others. Keys are random, shown once at creation, and stored
  hashed. A short key prefix is kept in clear for identification.
- **Key format and lookup.** A key is `ltdb_`, eight hex characters, `_`,
  and 32 random bytes in URL-safe base64. The stored prefix is the part
  before the second underscore. The stored hash is the SHA-256 of the whole
  key; a slow password hash would add nothing to a random key of this size.
  A presented key is found by its hash, never by its prefix, so a right
  prefix with a wrong secret is handled exactly like an unknown key.
- **First key and recovery.** `llm-tradecraft-admin key create` makes a key
  directly in the database, because the key endpoints need an operator key.
  The same command recovers a deployment whose operator keys are all lost
  or revoked. It is an administrative exception to section 8.3: it runs on
  the host, not over HTTP. Its writes are audited under the name
  `admin-cli`.
- **Three roles.** `reader` (search, fetch reports, source, enriched text,
  evidence, figures, clusters, campaigns, briefs, tags, technique and entity
  lookup, the list of feeds with their counts, without a feed's
  address, and which feed item made a report, without the verdict on
  it), `submitter` (reader plus intake endpoints), `operator`
  (everything, including review, tagging, entity queue, cluster and campaign
  management, brief drafting, deletion, key management, and the feeds:
  adding, changing and deleting one, and its items with the verdicts on
  them). Claude Code
  keys are `reader`; automation keys are `submitter`.
- **Transport.** Keys are sent in an `Authorization: Bearer` header. All
  traffic is TLS. On the single host this is a reverse proxy terminating TLS
  in front of the API and frontend; plain HTTP is not exposed on the network.
- **Frontend.** Operators paste their key once; the frontend keeps it in
  session storage and sends it as the bearer header. No separate login
  system. Because the key is reachable from page script, the rendering policy
  in section 10.3 is what protects it.
- **CLI.** Reads the key from a config file with restrictive permissions,
  overridable by an environment variable, never from a command-line flag, so
  it does not land in shell history or in Claude's transcript.
- **Hardening for a broadly reachable network.** Per-key rate limits on every
  authenticated endpoint and a stricter limit on failed authentication.
  Constant-time key comparison. Keys can carry an optional expiry.
  Unauthenticated requests receive the same fixed error whether the key is
  missing, malformed, unknown, expired, or revoked.
- **Rate limit keys.** Failed authentication is counted per client address,
  so it cannot be evaded by varying the key. Every attempt is counted
  before the key is looked up and kept only if the key is rejected, so
  attempts made at the same moment cannot outrun the limit. A count is
  taken back when the key is accepted, or when the lookup itself fails,
  and only from the window it was counted in. An address at its limit of
  failures is refused (429) whatever it sends, except a usable key, which
  is served up to a second limit (below): many people can
  share one address behind a gateway or a jump host, and one failing
  script must not lock the others out. At the limit, a request reaches
  the database only if what it presents has the shape of a key and was
  not rejected in the last window (the hashes of rejected keys are
  remembered in memory, bounded in number); the rest is refused without
  a lookup, so a script that retries a revoked key costs one lookup. An
  address at its limit may have ten times the limit of different keys
  looked up and rejected in a window; past that, which takes someone who
  means it, it is refused whatever it presents, a usable key too, as
  every address at its limit was before. Keys are 256 random bits, so letting a
  right one through gives a guesser nothing. Authenticated requests are
  counted per key. Counters are
  held in memory, bounded in number, and reset on restart, so the API runs
  as one process. Behind the reverse proxy the client address comes from
  the forwarded header, which is trusted only from the proxy's address.
- **Until TLS is in place** the API listens on the loopback interface only.
- **System actors.** Besides `admin-cli`, what feed intake does with no
  human step carries the name `feed-intake` (section 6.12): it is the
  creator of the jobs the scheduler queues and of the reports triage
  creates, and the actor of the audit rows for a report made from a feed
  item, its automatic confirmation, and its automatic figure selection.
  Queuing a job writes no audit row, here as elsewhere. What a model's
  answer about a name decides carries the name `name-decisions` (section
  6.13): on the mention, on an entity it made, and in the audit rows for
  the entity and for the names carried to other reports. Feeds have no
  API keys of their own. Review by an operator is no longer a step every
  report passes: a report whose `review_mode` is `automatic` was
  confirmed by feed intake, on a verdict of the triage model and the
  policy of section 6.12.
- **Minimal audit.** Committed writes record the key prefix and timestamp.
  This is for debugging and revocation decisions, not for user attribution.
  Failed authentication is rate limited and logged, not audited.

The auth layer is a single function in the API, run for every endpoint that
needs a key before the request body is read, so an identity-provider path
could be added later without touching endpoints. Not planned.

### 10.2 Internal use constraint

Vendor threat reports are copyrighted. This system stores original bytes and
serves full converted text, which is acceptable because the corpus is for
internal security research use by a small team and is gated by API keys.

This is a standing constraint, not a feature: **reports and derived text are
never presented to a public or external audience.** Every report carries its
source URL and publisher so attribution is always available. If the system's
audience ever changes, this section must be revisited before that happens.
No per-publisher license tracking is planned.

### 10.3 Frontend rendering policy

Report text, figure captions, OCR output, and model output are all
attacker-influenced and are rendered in a browser that holds an operator
key. The frontend therefore treats every string from the API as untrusted:

- Markdown is rendered through a sanitizing renderer. Raw HTML in the source
  is escaped, never rendered. No inline scripts, styles, iframes, or forms.
- Links are rendered with the full target visible, open with
  `rel="noopener noreferrer"`, and never auto-navigate. `javascript:` and
  `data:` URLs are stripped.
- Images are loaded only from this system's own figure endpoints. Remote
  image URLs in report text are shown as text.
- A strict Content Security Policy is served by the reverse proxy: scripts
  only from self, no inline script, no remote connections except the API
  origin.
- Model output (behaviors, descriptions, briefs) is rendered as text or
  sanitized Markdown under the same rules.

## 11. Open questions

None. Earlier open questions and their resolutions are in the decisions
log (section 12) and the deferred list (section 13).

## 12. Decisions log

| Date | Decision |
| --- | --- |
| 2026-11-08 | PostgreSQL only: relational core plus tsvector plus pgvector with reciprocal rank fusion. No graph DB. |
| 2026-11-08 | Borrow STIX 2.1 vocabulary; do not adopt OpenCTI or store STIX natively. |
| 2026-11-08 | Search-then-fetch for Claude Code; no consumer-side chunking. |
| 2026-11-08 | Gap matrix and detection loop are external consumers, not features. |
| 2026-11-08 | Tags are the primary campaign traceability mechanism. *Superseded the same day by the `EmulationCampaign` table decision below.* |
| 2026-11-08 | Follow an earlier in-house ingestion pipeline for intake, review, figures, and extraction. |
| 2026-11-08 | ATT&CK technique mapping is a separate pass over normalized behaviors, not part of the extraction prompt. |
| 2026-11-08 | `EmulationCampaign` is a first-class table with join tables to reports, behaviors, and briefs. Tags cover all other labels. |
| 2026-11-08 | No prompt injection screening pass. Structural controls (no tools, validated citations) are the defense. |
| 2026-11-08 | Blobs stored as `bytea` in a content-addressed `blob` table behind a storage interface. Single-host Docker Compose, ~100 reports/month, no backfill. |
| 2026-11-08 | Claude Code integration is a skill plus a CLI over the HTTP API. No MCP server; organizational MCP policy is unsettled. CLI also serves operators and scripts. |
| 2026-11-08 | Auth is scoped API keys (`reader`, `submitter`, `operator`), one per principal, hashed at rest, TLS via reverse proxy, per-key rate limits. No IdP; ~3 users; no attribution requirement. |
| 2026-11-08 | All model calls go through a LiteLLM proxy to AWS Bedrock; the application uses model aliases. |
| 2026-11-08 | Embeddings from Bedrock at 1024 dims: Cohere Embed v4 preferred, Titan Text Embeddings V2 fallback. Separate `embedding` table keyed by unit, model, dimension. |
| 2026-11-08 | TTP frequency and trend metrics removed from the first version. The API exposes raw per-technique report lists instead; counting and weighting are external or deferred. |
| 2026-11-08 | Bedrock region is us-east-1; Cohere Embed v4 confirmed as the embedding model. |
| 2026-11-08 | Internal use only, as a standing constraint. No public or external audience for reports or derived text; no per-publisher license tracking. |
| 2026-11-08 | An external design review produced 18 findings. All accepted as valid; 15 applied to v1 on 2026-11-09, 3 scaled down or deferred (see section 13). |
| 2026-11-09 | Campaign membership lives only in join tables; no `campaign:` tag namespace. |
| 2026-11-09 | Each report has one active extraction, always the latest successful. Superseded evidence retained; links flagged. |
| 2026-11-09 | Served text keeps original line prefixes; figure descriptions are unnumbered delimited blocks. New `/source` endpoint. |
| 2026-11-09 | `EntityMention` table; only exact alias matches auto-resolve; everything else goes to the operator queue. |
| 2026-11-09 | Clusters are operator-managed in v1: content-hash duplicates, manual membership, free-text notes. Automated clustering and structured conflicts deferred. |
| 2026-11-09 | Briefs belong to campaigns, are operator-created, versioned, and reader-fetchable. Indicator rule narrowed to network infrastructure, enforced by regex. |
| 2026-11-09 | Search is report-level in v1 with the filter semantics in section 7.3. Behavior-level hits deferred. |
| 2026-11-09 | Quality score is a ranking signal and default filter only; nothing is auto-discarded. |
| 2026-11-09 | Embeddings keyed by resolved provider model ID, not alias. Blob deletion is transactional by reference count. |
| 2026-11-09 | Trust statement on evidence plus operator `verified` flag. Frontend rendering policy and CSP in section 10.3. |
| 2026-11-09 | All model selection is environment configuration (`MODEL_*` aliases, proxy URL and key, embedding dimension), section 6.7.1. Dimension mismatch with the existing column is a startup failure. |
| 2026-11-09 | Embedding alias is resolved to a provider model ID at startup via the proxy's model info endpoint, cached, and used for both indexing and search. |
| 2026-11-09 | Data model implemented in migrations 0001 to 0005; section 5 rewritten to match (v0.4). |
| 2026-11-09 | Actors, tools, and malware families share one `entity` table with a `kind` column and one `entity_alias` table. `report_entity` replaces `report_actor`, `report_tool`, `report_malware`. |
| 2026-11-09 | Tags use one join table per target (`report_tag`, `behavior_tag`, `figure_tag`, `brief_tag`), not a polymorphic `entity_tag`. |
| 2026-11-09 | Entity tables use `bigint` identity keys. Figures have a per-report ordinal for `F3`-style citations. Vocabularies are text columns with check constraints. |
| 2026-11-09 | Report state records which actor the report waits on (seven states, section 6.1); the running stage is the job kind. Jobs are deleted with their report. |
| 2026-11-09 | Core invariants are enforced in the database: immutability by trigger, same-report evidence by composite foreign keys (section 5.2a). |
| 2026-11-09 | Review of the implemented data model: six defects fixed. Evidence rows are append-only by trigger, tool links and remap lineage are tied to their behavior, brief links can only be nulled by deletion of their target. Briefs stay deletable. |
| 2026-11-09 | Techniques are stored one row per ATT&CK release. Mappings belong to a `mapping_run`; superseded mappings are kept and marked inactive. Procedures reference a bare ATT&CK ID. |
| 2026-11-09 | `superseded` on campaign and brief references is derived from the active extraction, not stored. |
| 2026-11-09 | Briefs store `brief_source` and `brief_behavior` reference rows that keep original IDs and outlive deleted reports and behaviors (after a Review of the option). Re-linking means re-linking the campaign and drafting a new brief version. |
| 2026-11-09 | Full-text columns are database-generated; technical details and mentions are not stemmed. Embedding column fixed at 1024 dimensions with a partial HNSW index per named model. |
| 2026-11-10 | Evidence rows cannot be deleted while their report exists (trigger); they go only with the report. Pruning superseded extractions is not supported. Decided after the re-review found that deletes bypassed the update freeze. |
| 2026-11-10 | ATT&CK loader: Enterprise only, one immutable import per release, sub-technique parents checked against the ID prefix, run from an admin command (section 6.3). Detection strategies of ATT&CK 18 and later are not loaded. |
| 2026-11-10 | Entity seeding: newest release only, ambiguous aliases assigned to no entity, operator names win, revoked names pass to the replacement, ATT&CK campaigns not seeded (section 6.4). |
| 2026-11-10 | Review of the ATT&CK loader: seven defects fixed. Operator-named entities keep their name and description across later imports; an alias is never added over another entity's name; a seeded alias that a newer release makes ambiguous is removed; duplicate STIX IDs and malformed objects are refused as bundle errors. |
| 2026-11-10 | `entity.source` (`attack` or `operator`) records who maintains an entity's name and description (migration 0006). It replaces inferring ownership from alias rows, which the re-review showed to misclassify entities in both directions. |
| 2026-11-10 | For testing, the proxy routes to OpenRouter instead of Bedrock. The embedding model ID is stored exactly as the proxy reports it; `openrouter/cohere/embed-5-fast` gets its own vector index (migration 0007). `EMBEDDING_DIMENSION` stays 1024, sent explicitly because the model defaults to 2048. |
| 2026-11-10 | API framework: FastAPI with synchronous endpoints (section 8.4). Key format, hash lookup, the admin command for the first key, rate limit keys, and loopback-only until TLS (section 10.1). Reviewed before implementation. The submit command needs a `submitter` key, not `operator`: section 8.3 corrected to agree with 10.1. |
| 2026-11-10 | Review of the API skeleton: four defects fixed. Unexpected exceptions no longer reach the server log with their text; failed authentication attempts are counted before the lookup so simultaneous attempts cannot outrun the limit; key names refuse control characters; the Compose file accepts a whole database URL for passwords with URL characters. Key creation retries only a prefix collision. |
| 2026-11-10 | Re-review of those fixes: two were incomplete and the rate limit change had two new defects, all fixed. A failed-authentication count is taken back only from its own window, and also when the lookup fails; a failure to send the error response is contained; database library log records lose their exception text; row IDs outside the database's range are invalid requests. |
| 2026-11-10 | Third pass: three of those fixes confirmed, three incomplete and now fixed. The unexpected-error handler finishes handling the exception before it logs or responds, so a cancellation or a logging failure cannot carry it out; library log records have exception arguments replaced before the message is formatted; the concurrency test holds the lookups open while the refusals are observed. |
| 2026-11-10 | Job runner designed in two review rounds and built (section 6.9, migration 0008). The first round replaced per-transaction handler commits with one final transaction, split the fencing counter from the retry budget, made unknown exceptions fail at once, and moved idempotency keys from jobs to request receipts. |
| 2026-11-10 | Review of the job runner: four defects fixed. Heartbeats moved to their own thread so a hung database call cannot stall supervision; a heartbeat refused by the row lock counts as the claim being held; a worker told to stop claims nothing more; an error at worker startup is logged by type only. |
| 2026-11-11 | Ingestion designed in two review rounds (section 6.10); proposed, with six decisions open. The first round added the upload wrapper, a figure capture budget, bounded decompression, retry of transient image failures, PDF figures as page regions, a locked figure selection, and exact text rules. The second replaced rewriting of saved drafts with validation, so pasted commands are stored exactly. |
| 2026-11-11 | Ingestion decisions agreed: no headless browser; figure capture starts at confirmation and is not re-run; uploads as a raw request body; optional idempotency keys freed by deletion; ports 80 and 443 only. The PDF converter stays open after the trial (section 6.10): PyMuPDF is much the better converter and is AGPL or commercial. |
| 2026-11-11 | Ingestion part 1 built (migration 0009). The handler interface gained a `read` step, for what a job loads from the database before its work, and a memory limit for the child. The fetch is built on the standard library client and connects to the address it checked. A worker prints only its own log records and the database libraries'. |
| 2026-11-11 | Review of ingestion part 1: four defects, all reproduced and fixed, all in the fetch. The time limit is enforced by cutting the connection, not by socket timeouts alone; truncated bodies and truncated or trailing gzip data are refused; several gzip members are read; URL parser errors no longer quote the address. |
| 2026-11-11 | Re-review of those fixes: two confirmed, two incomplete, and the heartbeat thread could hold both of the worker's connections when a call hung. Heartbeats now use their own connection with a deadline enforced by the worker; the worker's top-level error handling covers shutdown and interrupts. From here, a review finding is fixed only if it is valid and easily reproduced. |
| 2026-11-11 | PDF converter decided: `reportpdf`, our own rule-based layout library on PDFium (Apache-2.0), built and reviewed as a separate project after AGPL and local models were ruled out. Wired into ingestion with prose unescaped; a PDF over 500 pages fails as `too_large`, an encrypted or unreadable one as `conversion_failed`, a scan as `conversion_empty`. |
| 2026-11-11 | Frontend design traced against this document and the code; additions proposed in section 8.5, not built. Decided: search stays report-level (8.1 corrected); an entity list; release listing, make-current, and an explicit remap over the API, one job per report; procedure list and create, actions left out; a review flag can be cleared by hand; deletes left out. Review of the section: sixteen findings, all worked in, most by stating a rule the draft left open. The remap fixes its target under the reference-data lock, walks revoked-by links with a cycle check, merges only within a behavior, and is made repeatable by one remap run per extraction and target. The list of older extractions was taken out until publication is recorded. Second round: two findings, both fixed. Queueing a remap no longer holds the reference-data lock while it locks reports, and a model mapping run after a remap makes the report eligible again. No defect found in the key endpoint, the roles, or the search rule. |
| 2026-11-11 | Indexing built (section 6.11): sections split at headings and cut at 4,000 characters, embeddings for sections and behaviors, placed before quality scoring so publication stays the last step. The embedding model ID is read from each response's header, not resolved at startup. `EMBEDDING_DIMENSION` is not a setting. Duplicate detection is a query on the content hash, not a stage. |
| 2026-11-11 | `POST /search` built (section 7.3a): seven ranked lists fused by reciprocal rank, a report scored by its three best units. Chosen while building: query words are alternatives; every value in a filter list must match; a technique filter includes sub-techniques; a query that cannot be embedded is answered from words alone; no paging; default quality threshold 0.3. |
| 2026-11-12 | Re-runs and the ATT&CK upgrade built (section 8.1c). Chosen while building: a report stays `ready` while it is extracted again, so the extraction job accepts a `ready` report; the remap response lists report and job IDs, not whole jobs; the embedding backfill is one job per 20 reports that queues the next, learns the model with a one-word request, adds vectors beside those of other models, and passes over a report it cannot lock. |
| 2026-11-12 | Campaigns and briefs built (section 8.1d). Chosen while building: links are `PUT` with `{"linked": bool}`; only a behavior of the active extraction can be linked; a brief's content holds behavior IDs and the model's prose, with citations read from the behaviors when the brief is fetched instead of written by the model; actors and tools are picked from names the reports give; one draft per campaign at a time; an indicator in a draft is retried, then fails the job; the domain pattern trades some misses for not refusing file names. |
| 2026-11-12 | The client and the skill built (section 8.3a). Chosen while building: a separate standard-library package in `cli/`; a file of operations generated from the OpenAPI document in place of generated client code; the command is `ltdb`; compact output shapes with `--full` for the API's own answer; the key only from a private file or the environment, `http` only to this machine, no redirects followed. |
| 2026-11-12 | Later frontend additions built (section 8.5a). Chosen while building: `B17` is a behavior's ordinal within its extraction, so a search snippet carries both; `has_more` in place of a total; one stored review reason for a flagged mapping, cleared with the flag; a name clash names its field as validation errors do; of filter values that differ in case, the commonest spelling is listed. |
| 2026-11-12 | `GET /techniques` lists and finds techniques, for pickers (section 8.5a). Decided before the frontend is built (section 8.6): a static React and TypeScript application built with Vite and served by the reverse proxy on the API's origin, with types generated from the OpenAPI document; the service's message is shown for conflicts, invalid requests, too-large, timeout and not-found answers, and the frontend's own wording for the rest, chosen by code; the polling rule of 8.5 completed (which pages, rates, failures, what is read again); no frontend control for the embedding backfill; the layout of a brief as Markdown fixed, built in the frontend. Against the earlier decision, a succeeded import's summary and warnings are served on its job, because an import can succeed with entities or aliases left out; a remap's counts stay internal. |
| 2026-11-12 | The frontend's construction settled (section 8.6): `react-markdown` with `remark-gfm` and a fixed rule for links and images; figures fetched with the key and shown from object URLs, and the figure endpoint answers `no-store`; the exact Content Security Policy and the proxy's other headers; types by `openapi-typescript` and requests by `openapi-fetch`, from a committed `frontend/openapi.json` that `pytest` checks against the service while `npm run check` checks the types against it; a 401 opens the key dialog over the page and no write is sent again by the page. Against the review's advice: the check is split so that `pytest` needs no Node, and unsaved text is not kept in session storage. |
| 2026-11-13 | The frontend's browsers and styling (section 8.6), after checking the libraries' current documentation: current Firefox, Chrome and Edge on a desktop, no Safari, no phone or tablet layout; CSS Modules with the design's values as custom properties; Base UI as the one unstyled component library, run with its style elements off so that the Content Security Policy holds without a nonce. Setting style properties from script is allowed and used for positioning; a policy violation in the console is a fault. The first frontend step is a trial of the production build behind the real headers. |
| 2026-11-13 | The last points of the frontend's construction (section 8.6): addresses are real paths under `/app/`, with one for each report, tab, campaign, brief, entity and search, and a citation is an address with its line range; the review editor is a plain text area with a preview and no autosave; `npm run check` is the one command for the type check, lint, API types check, unit tests, build and licence check. |
| 2026-11-13 | The frontend trial built and passed (section 8.6): the production build behind the real headers, in Chromium, Firefox and Edge, with no violation of the Content Security Policy. Chosen while building: Caddy as the reverse proxy (`deploy/Caddyfile`, the `proxy` service of `compose.yaml`), with a fixed address that the API trusts for the forwarded header; the browser check is Playwright, kept in `frontend/e2e`; the licence check is the project's own script over the lock file; TypeScript 5.9, because `openapi-typescript` 7 accepts nothing newer. |
| 2026-11-13 | The frontend's query parameters (section 8.6, "Addresses"; `frontend/README.md` has the table). A search is `search?q=…` with its filters as `platform`, `technique`, `actor`, `tool` and `tag` (each repeated for several values; a tag is `key` or `key:value`), `from`, `to`, `publisher`, `cluster` (an ID), `quality`, `verified` and `limit`. Reports keeps the filters chosen before a search under the same names, and its own `state` (`ready`, `waiting`, `running`, `failed`), `find` and `before`. They stay as they are, since pages link to each other with them. The filter pickers are drawn as the canvas draws them, a panel under the chips, and their find fields are comboboxes that search as they are typed in, as this section says; the canvas's "Find" button is not built. |
| 2026-11-13 | `reportpdf` stays a separate, private project, and this one installs its wheel from `vendor/` instead of a checkout beside the repository. The image build could not reach that checkout, and a private git dependency would need a token in every build. With it the `api` image builds again, and the proxy with the API in compose was tried: the browser check passes against it. |
| 2026-11-13 | The frontend's fonts and its test stack (section 8.6). Inter and JetBrains Mono are served from the origin by the `@fontsource` packages, under the Open Font License, which the licence check accepts for font packages only; the Content Security Policy is unchanged. The browser tests run against a stack of their own (`deploy/e2e/`): a second database, `llm_tradecraft_e2e`, filled by a seed command (`llm_tradecraft_db.testing.seed`) that refuses any database whose name does not end in `_e2e`; the API with no worker; and a stand-in for the embedding model, chosen over a test-only way of starting the application after a Codex opinion, since it exercises the real client. |
| 2026-11-13 | The key and failing reads in the frontend (section 8.6). With no key in the tab every address goes to the key page, which keeps the address asked for in the history entry and leads on to it once a key is accepted. A 401 in mid-session opens the one key dialog of "Unsaved text when the key stops working", which wins over the error table's shorter "the key page"; the dialog can be closed, so that unsaved text can be read and copied, and the header then offers it again. The key in the header opens the key page, which shows the key in use. After a 429 to `GET /keys/current` the page says how long to wait as `Retry-After` gives it. A read that fails for a reason that may pass (no answer, 500, 503, 429) is tried again on every page, polling or not, on the waits of "Following work", with the notice counting down; a 401, 403, 404 or 422 is not tried again, and a write never is. |
| 2026-11-13 | The page after a search (section 8.6). `POST /search` writes nothing (section 7.3a), so the frontend treats it as a read: it is tried again after a 429, a 503, a 500 or no answer on the waits of "Following work", and made again when its tab is seen again; a write is still never sent twice. A citation's addresses: `reports/{id}/text?lines=96-117` for lines (one line as `lines=104`), `reports/{id}/figures?figure=3` for a figure, and `reports/{id}?behavior={id}` for a behavior, by its ID and not its number (section 8.5a). The result of the search before is not kept on the page while another is read. |
| 2026-11-13 | A report's page, as far as it reads (section 8.6). The three tabs of a report are one shell that reads the report, its evidence and the releases, and follows `latest_job`; when the followed job ends the evidence is read again, unless that read is waiting after a failure, whose wait is kept. What the page has open is in its address: `behavior={id}` (the panel of that behavior, which a search passage links to), `panel=details`, `show` (the filter); changing them replaces the history entry. "Back to results" is the search a report was opened from, carried in the history entry and not stored. The technique panel reads the technique in the release the mapping records. "Copy enriched Markdown" strips the line numbers of `GET /reports/{id}/enriched`; the original file is fetched with the key and saved from an object URL that is revoked afterwards, by the module the figure loader is to share. It links to `jobs?job={id}` and `jobs?report={id}`, for the Jobs page to read. |
| 2026-11-13 | What changes a report, in the frontend (section 8.6). A place that writes has one request under way at most, and its button is marked `aria-disabled`, not disabled, so that it keeps the focus. A write's answer is put on the page at once and the page then reads again what the write changed; a read that waits after a failure keeps its wait. After a refusal that says the page is out of date (a conflict, a not-found) the report and its evidence are read again. A failure that may pass is the notice at the top of the dialog or panel the write was made from, not of the page, which is dimmed and hidden from a screen reader behind it; once that place is closed, a refusal is said under the header's buttons with what was not done. |
| 2026-11-14 | A report's Full text and Figures tabs and the figure loader, in the frontend (section 8.6, "Loading figures"). One loader for the tab, shared by every page: "about four at a time" is four; one fetch for a figure serves every place that shows it, each with an object URL of its own; "a bounded number" is 24 pictures that no place shows any more; near the viewport is within 400 pixels. It is emptied in the moment the key is dropped or replaced. A figure is known to it by its row, not its number, so a recapture is fetched anew. A picture that fails says so in its own box and is tried again on the waits of "Following work"; a refusal is not tried again. Each figure has a box of the fixed size the canvas draws, so its space is reserved before anything is known, and a size from the API is never put into a style. The Full text tab reads the whole numbered text once, draws its first 300 lines until more is asked for, and marks the range of the address; a report whose text is not confirmed is not asked for it. |
| 2026-11-14 | Adding a report and the review queue in the frontend (section 8.6). `POST /reports/upload` takes the file as the request's body and refuses no file type; the type is read from the content by the ingest job (section 6.10). The frontend therefore reads a file's first 4,096 bytes by the same rule before sending it, and refuses a file that is neither a PDF nor text, an empty file and one over 100 MiB under the file's field; the rule is in two places until the upload route refuses such a file itself. The review queue reads `GET /counts`, the reports of the three states it lists and the unresolved names, whatever its filter (`review?show=`) shows; reports are shown with the longest wait first, names newest first, as `GET /mentions` pages them. A name is decided at once by "Is …", "Reject" or a choice in the picker, and after a confirmation for a new entity; a decision cannot be undone. After "Retry" the queue follows the report with `GET /reports/{id}` until its work ends, since a report being worked on is in none of the queue's lists. The way a write is made (one request for a place, its failure placed by its code) is one module for every page. |
| 2026-11-14 | Confirming the text in the frontend (section 8.6). The review page reads the draft once and never again by itself, so that nothing replaces text being edited; "Load the saved draft" (offered after a conflict) and "Restore conversion" are the two controls that replace it, and each asks first when the text has unsaved changes. `POST /reports/{id}/confirm` confirms the draft the service holds, so the page saves unsaved text first and confirms the revision that save came to. A conflict that names no field is taken as a change of state: the service's message is shown, the report is read again, and when it no longer awaits review the text stays and the controls that send are withdrawn. Beyond "Following work": while a report awaits review its review page reads `GET /reports/{id}` every 30 seconds, the rate that section gives a page for learning of work done elsewhere, so that a text confirmed or a report deleted by another client is noticed; the text is not touched by it. The preview is drawn a quarter of a second after the last key, not with every key. |
| 2026-11-14 | Selecting figures in the frontend (section 8.6). A figure is shown as kept or dropped when the service has stored the decision, not at the press; each figure's decision is a request of its own, and a list of the figures that was asked for before a decision was stored never takes the decision off the page. The confirmation is offered when no figure is undecided, is not sent while a decision is under way, and nothing can be decided while it is under way. A conflict that names no field, or a not-found, is taken as a change of state as it arrives: the service's message is shown, the controls that send are withdrawn, the report and the figures are read again, and the controls come back only when the report still awaits figure selection; the figures always stay. As on the page that confirms the text, the report is read every 30 seconds while it awaits figure selection. The viewer is not in the address. After an operator's decision the service no longer says what the capture job suggested, so the page says it only for decisions made while it was open. |
| 2026-11-14 | The campaign pages in the frontend (section 8.6). Campaigns reads `GET /campaigns` once and does not poll; its order (newest period first) and its status filter (`campaigns?status=`) are the page's own. A campaign's page follows `GET /campaigns/{id}` while `latest_draft_job` is queued or running and reads the versions again when that job has ended, as "Following work" says. A draft always names its source reports (`report_ids`), those the operator saw and included. A drafting job's `error` is shown as its code and its sentence, the form `jobs/failures.py` writes. A superseded link is replaced by two requests, the new behavior linked first and the old one unlinked second, so that a failure between them loses nothing. A conflict that names no field, or a not-found, is taken as "the page is out of date" as it arrives: the service's message is shown, what sends is withdrawn, and the campaign is read again; a conflict that names a field is the form's to correct. One request is made for a place also when a dialog is closed and opened again while it is under way. Left out for want of data: the superseded count in the list, a report's count of published behaviors, and the time and sources of a drafting job. |
| 2026-11-14 | The brief page in the frontend (section 8.6). A brief's content strings are shown as text (React text nodes; the objective and a procedure keep their line breaks) and are not rendered as Markdown. This departs from the sentence of "The Markdown renderer" in section 8.6 that brief prose is rendered by `react-markdown`, which read by itself requires it; that sentence still stands in what it forbids, since no other renderer is used. The reasons: the API specifies no Markdown format for these strings, the drafting prompt asks for commands, paths and placeholders as they are, which a Markdown reader would change, section 10.3 allows model output as text, the export escapes the same strings, and the artboard draws plain paragraphs. A second opinion recommended this; a brief whose text does hold Markdown shows its markup as characters. The user confirmed the departure on 2026-11-14. The list of briefs by tag is on the brief's page, with the open tag in the address (`briefs/{id}?tag=`). The cited lines are read from the report's text when asked for. In the export the date is the UTC day of `created_at`; a character that can open markup is escaped with a backslash, and a word that holds an address is written as code, since a backslash does not stop a reader of GitHub's flavour from making a link of a bare address. |
| 2026-11-14 | Entities and Clusters in the frontend (section 8.6). Each is one page at two addresses, the list's and an entry's (`entities`, `entities/{kind}/{id}`; `clusters`, `clusters/{id}`), with the list beside the entity or cluster shown. A list's address leads on to its first entry's, replacing itself in the history: what is shown is always what the address names, so another kind, another search and Back are a change of path, which the unsaved-text warning asks about. `kind` (left out: actors) and `q` are the list's parameters; `q` stays on an entity's address so that the list beside it is the one it was opened from. Entities reads each kind's list (the newest 200) for the lists and their counts, since no answer counts a kind; the rows are ordered by name in the page. An entity or cluster that is not found is said where it would be shown, with the list beside it, not as the whole page. Neither page polls. The notes of a cluster are the operator's text once changed: no read replaces them. Backend gaps 24 to 26 are recorded. |
| 2026-11-14 | Jobs and ATT&CK releases in the frontend (section 8.6). Jobs keeps its State filter, the job shown and a report whose jobs alone are listed in its address (`jobs?state=&job=&report=`); `jobs` leads on to its first job, and the job shown is read by itself (`GET /jobs/{id}`, with its report), so it stays when its row leaves the list that polls. Report titles and campaign names beside the jobs are read from `GET /reports` and `GET /campaigns`. Times on both pages are written in UTC, as the pages say. A retry opens the new job, and the job it repeated cannot be retried from the page again. The remap is followed as "Following work" says, with one refinement: it is over when a remap was under way and no remap job is queued or running in two rounds one after another, since a job that moves between the two states can be missed by one round whichever request is answered first. The import form refuses what it can tell itself under the version field; the service's conflicts name no field and are shown beside the button. The remap dialog names no number of reports, which no answer gives beforehand. |
| 2026-11-14 | The whole frontend checked (section 8.6, "As built"). One walk-through for each role against the test stack: the key typed in, every page the role may open read against the service, every page it may not open saying why, each kind of write the role may make, a queued job left queued. An automated accessibility check with axe-core on every page and its main states: serious and critical findings were fixed, and two are recorded as known gaps and excluded, each one rule on one element (a cited line of the full text is 22 pixels high, the canvas's line height, under the 24 that WCAG 2.5.8 asks of a target; Base UI hides the page outside an open find list with its controls in it). For WCAG 2.5.3 the accessible name of the key in the header and of a cited line now holds the words shown, which changes the canvas's labels. The sentence of a notice that counts down is not announced every second. Window zoom at 200% is defined as a viewport of 720 by 450 CSS pixels at a device scale of 2, and nothing may be cut off or out of reach there; no page failed. A walk with Tab over every page and state: every control a stop in the document's order, no trap, the focus measured as visible on each; one fault was fixed (a figure's buttons came to rest under the bar of Select figures). What nothing used was removed (a shared heading component, one function, a type, test fixtures and helpers); nothing a test exercises was. The placeholder address `_trial/unbuilt` and its tests are kept, against the plan's "placeholder pages". |
| 2026-11-15 | A decision on a name also resolves the waiting mentions that write, exactly, a name of the entity decided on; a resolution to an existing entity keeps the written form as an alias only with `remember` (section 6.4, section 8.1). |
| 2026-11-16 | The fetch function makes its request with `curl-cffi` instead of the standard library's client (section 6.10). A publisher's bot filter answered the old client with HTTP 520 on every attempt; a request with a browser's TLS handshake and headers is answered. The address check, the hand-followed redirects, the size cap, and the time limits are unchanged and still this code's own: libcurl is told the one checked address to connect to. Changed with it: the request carries Chrome's headers instead of a generic `User-Agent`; deflate, Brotli, and Zstandard bodies are read; a gzip body of several members is refused; and a compressed body cut off in mid-stream with a matching length is no longer noticed (a known gap). |
| 2026-11-16 | Feed intake (section 6.12). RSS and Atom feeds are polled in code from a list an operator keeps; a model is used only for the scope decision, on the fetched article and before a report exists; decisions are made in code from the verdict. An in-scope article of high confidence, from a feed that allows it and under the further conditions of section 6.12, is confirmed and has its figures chosen with no human step, which changes sections 3.3, 6 and 10.1; an article out of scope becomes no report, and everything else waits in review. The scope is an editable text, versioned in the database. |
| 2026-11-18 | Feed intake as built (section 6.12). Left out for now: following an aggregator's summary to its primary source, the feed endpoints, and supercronic (the scheduler is a shell loop). `FEEDS_ENABLED` is off by default. An aggregator never confirms automatically, by a CHECK. A failed poll is a result written on the feed, not a failed job. The feed's policy is read when the decision is made, not when the job starts. The seed scope is endpoint-first. |
| 2026-11-19 | Feed endpoints (section 6.12), for the feed pages drawn that day. Deleting a feed deletes its items and the verdicts on them, as the schema cascades, and leaves the reports; no migration. A change of a feed's interval leaves the read already planned where it is. Adding a feed does not fetch its address; checking an address is a request of its own. A feed's address is given to an operator's key only. |
| 2026-11-19 | The report side of feed intake (section 6.12, "The report side"): `review_mode` on every report response and as a filter, the `intake` block on a report's detail, `feed_item_id` on a triage job, and which kind each of a report's `duplicates` is. The verdict in the `intake` block is given to an operator's key only, as the feed items are. No migration. |
| 2026-11-19 | The feed pages of the frontend (section 8.6, "As built"). Addresses `feeds`, `feeds/new` and `feeds/{id}`, with `show`, `weeks`, `sort` and `item` as query parameters. A feed's page follows its articles as a page with a list does (5 seconds while one is being judged, else 30). Everything not confirmed automatically is shown as "sent to review", an operator's own report of an article included. Of the answer to a change of a feed only the field changed is taken into the page. A check belongs to the address it was sent with, and a feed is added with the address that was checked. The pages read the service's three feed settings, so that none promises a read or a confirmation the settings prevent. Bars are SVG with measured attributes, never styles. |
| 2026-11-20 | Names decided by a model (section 6.13). A model is asked what each waiting name is, against a policy an operator edits; the model answers and code decides. With `NAME_AUTO_DECIDE` on, an answer it was sure of is applied under rules read at that moment, which changes section 6.4 ("Nothing is created silently") and section 10; an entity made so has the source `model`, a decision the actor `name-decisions`. Built before anything is applied: a decided mention can be reopened and is then decided only by an operator, an entity made here can be deleted, and a name an operator said is never an entity of a kind is rejected wherever it is written. One order of precedence settles a waiting name: an alias of its kind, the list, an entity of the other software kind, then a model's answer. Tool and malware are one set of names for matching; actors are never matched with software. The job is outside the chain that makes a report `ready`. Both switches are off by default. |
| 2026-11-22 | Names decided by a model as built (section 6.13). Chosen while building: the delete route has the kind in its path; a job stops asking after 600 seconds; the job settles every waiting name of the published evidence, not only those it read; a `new` answer of another kind than the report's is held, and since migration 0014 may cross between tool and malware; only an answer the model was sure of counts as one to apply. In the review queue the button is the choice the answer proposes and every other choice is one press further, and a rejection is remembered with a second button, "Never a tool", not a tick box. |
| 2026-11-22 | The extraction prompt no longer takes what comes with the operating system as a tool (`extraction-2`, section 6.11). Built before names decided by a model had run on new reports. Tried on six of the first corpus's reports, once each and with nothing stored: 56 tool names became 15, and every one of the 41 that were parts of an operating system is still written in a behavior or a technical detail. |
| 2026-11-22 | Search filters that say what they did not match (section 7.3a), after a review of the client and the skill against fifty real reports. The `platforms` and `publisher` filters match by whole words in the stored value instead of the whole value. A search with no report names in `unmatched` each actor, tool, technique, platform, publisher, and tag given that matches no report alone, with similar entity names for an actor or a tool; the other filters are not looked at. The skill is cut to the commands a question is answered with, and the operator commands are left to `--help` (section 8.3a). No migration. |
| 2026-11-22 | Three more changes from the review of the client and the skill (sections 7.3a, 8.1b, 8.3a). `all_words` on `POST /search` returns only reports with a unit that holds every term of the query and matches nothing by meaning (`ltdb search --exact`). The behaviors of `GET /techniques/{id}/reports` carry their citations. `ltdb source` and `ltdb enriched` take several ranges in `--lines`, a request for each, since the API takes one. No migration. Not done: a score or a mark on the hits of an ordinary query, and a shorter technique list on a hit. |
| 2026-11-23 | Changes after a trial of the skill by five sessions that knew nothing else (sections 7.3a, 8.3a). A hit's summary counts the mapped techniques, so a list cut at 50 is seen to be cut. An item of `unmatched` says in `known` that the database has the actor or tool and no report is linked to it. The client prints `verified` on every behavior, true or false. The skill says how `--exact` reads words, that a report found by an actor may only mention it, and what `evidence` holds. No migration. Not done: a mark on a report of whether an actor is its subject, and a search that finds `wbadmin.exe` for `wbadmin`. |
| 2026-11-23 | `ltdb evidence --kind` and `--q` give a part of a report's evidence (section 8.3a). Done in the client, on the compact answer: the API is unchanged, so a reader of the API still gets the whole evidence. Chosen over a filter in the API because the need was the client's reader's, and the evidence of one report is one request either way. Not done: technical details on `GET /techniques/{id}/reports`, which would give the commands of a technique across reports in one answer. |
| 2026-11-23 | The figure viewer of Select figures goes on by itself (section 8.6; the row of 2026-11-14). "Keep" or "Drop" pressed in the viewer takes it to the next figure in order, once the service has stored the decision and while the viewer still shows that figure; a refused or failed decision leaves it where it is, with what the service said. It stops at the last figure: it does not go round to the first and does not close. "←" and "→" go round the ends as before, and a decision on a card moves nothing. A press on the choice a figure already has (a suggested drop the operator agrees with) sends nothing, as before, and goes on. The focus, when it is on the figure's buttons, goes to the same choice of the next figure, so the figures can be decided by keyboard one after another. One press decides one figure: a press in the viewer within 300 ms of its going on is not taken, which is the second press of a quick double click (one slower than that is two presses), and Enter repeating while it is held down is not taken either. The artboard's viewer stays on its figure; the canvas was not changed. |
| 2026-12-05 | Confirm text opens on the Preview (section 8.6, "The editor"): most reports now come from feeds and are confirmed as they were converted, so the editor is no longer the first thing shown. The page opens with the rendered draft as its only pane, as long as its text. "Edit text" opens the text area at its left; the Preview then shares its place with the converter's output behind two buttons, and "Close editor" goes back. Closing neither saves nor drops what was typed. "Save draft" is in the bar while the editor is open or the text has changes that are not saved. The bar and the Preview's heading say whether the text is the conversion as it came, a saved draft, or has changes not saved; the line under the title names the feed of a report a feed made. No endpoint changed. |
| 2026-12-05 | `reportpdf` is installed from its git repository, `github.com/mknigh7/reportpdf`, at the tag `v0.3.0`: the repository is public now, so a build needs no token, which was the reason for the wheel in `vendor/` (2026-11-13). `vendor/` is removed. The lock file holds the commit; the image build installs `git` and needs to reach GitHub. This also takes the library from 0.2.0 to 0.3.0. |
| 2026-12-06 | `reportpdf` is installed from PyPI, where 0.3.0 is now published: the same files as the tag `v0.3.0`. The git source, and `git` in the image, are removed, so a build no longer needs GitHub or Debian's mirrors. uv's waiting time for new releases, where one is set, is switched off for this package alone, as it is our own. |
| 2026-12-07 | The extraction and mapping prompts are narrowed (`extraction-3`, `mapping-2`, section 6.11). A tool is a program for offensive or dual use that the attacker brings, in the words of the names policy; ordinary software, services, runtimes, packers and code libraries are no entities, nor is a sample's file name malware; an address or hash by itself is no technical detail. A mapping is a technique the behavior shows: how something was once obtained and mechanisms every program uses are left out, and a mapping inferred with low confidence is dropped by the check (`weak`). Each was tried beside the old prompt on six reports, nothing stored: rejected tool names 17 to 5, mappings a behavior 2.5 to 1.8 with the high-confidence ones unchanged. Stored evidence keeps its versions; no report is extracted or mapped again by this change. |
| 2026-12-08 | A brief's steps carry citations of their own (`brief-2`, section 8.1d; no migration, no further model request). The model quotes, for each behavior a step names, the words the step carries out; the code finds each quote in the behavior and keeps where it stood, as report lines or a part of the behavior, never the words. Code written between backticks in a procedure is looked up in the step's behaviors too, and what is in none of them is listed on the step. Neither check fails a draft: a retry costs a request, so the brief shows what was not found, on its page, in the export and in the API. The request's own behavior numbers in the prose are replaced by the numbers a reader sees. Briefs drafted before are unchanged and say nothing of quotes. Not tried with a real model yet. |
| 2026-12-08 | Code that a step carries over from another step is said apart from code that no behavior holds (section 8.1d; prompt unchanged). The first real draft with `brief-2` (6 behaviors, 11 quotes, all found) reported three pieces of code as not found, and each was in an earlier step's behavior: a later step refers back to an earlier one. A step now has `elsewhere`, the code with the other steps' behaviors that hold it, shown without the warning; `unsourced` keeps what no behavior of the brief's steps holds. |
| 2026-12-08 | Techniques are counted (section 8.1b): `POST /search/techniques` and `ltdb technique-counts` give the techniques of the reports that a search's filters pick, by number of reports. Chosen: the report is the unit and every report counts the same; `activities` beside it counts a cluster once; every active mapping counts, inferred or not; a revoked ID counts under its replacement; `rollup` counts a sub-technique as its technique; no query. Weights, recency decay, trends over time, and the victim's sector stay out (section 13). No migration. |
| 2026-12-07 | Behaviors say whose they are (`attribution-1`, sections 6.11 and 7.3a, migration 0018). A stage of its own after technique mapping asks a model, for each behavior, which of the report's names it belongs to: the actor the report says did it and the software it was done with. Chosen over a field in the extraction document, with the user, because a stage can be run over published evidence without making new behaviors, which would lose what operators verified and linked, and because the extraction prompt, just tuned, stays as it is; the cost is one more request for a report. A pair is of a behavior and a mention, so name decisions change nothing in it. Search's `actors` and `tools` filters now match by behaviors; `mentions: true` gives the old matching, and a report with no run is matched as before until `llm-tradecraft-admin attribution queue` has covered it. `behavior_tool`, which only test data wrote, is dropped. Not tried on real reports yet. |
| 2026-12-10 | A file name is found by its bare name (section 7.1, migration 0019). Each full-text column also indexes, after the text, the stems of its file names, listed by a function `file_stems`, so `vssadmin delete shadows` finds `vssadmin.exe Delete Shadows`; before, a trial of the skill found that report only by `vssadmin.exe`. Chosen over writing the stem into the text beside the name, which a review showed to split URLs and names such as `agent.exe.config` and lose their matches. The query is not changed, so `vssadmin.exe` still finds only that form. |
| 2026-12-10 | A common English word is no term of a ranked search in technical details and names (section 7.3a). Their text search configuration is `simple`, which keeps `the` and `is`, so a detail such as an error message ranked high for a question in plain language and made its report hold `some` of it; in a trial of the skill, a detail that shared only `the`, `is` and `and` with `how the task is created and hidden` came second of its list. A query's words are now dropped from every list when English text search drops them. `all_words` is unchanged, so a command such as `at 23:00` is still matched as written. No migration. |
| 2026-12-10 | A common English word written in capitals stays a term of a ranked search in technical details and names: `CAN bus` ranks a `CAN bus` detail above a `USB bus` one, which the entry above had lost. Chosen with the user over leaving such queries to `--exact`. A query typed all in capitals keeps its common words. No migration. |
| 2026-12-10 | A figure of a published report can be described again (sections 6.2 and 6.8): `ltdb op report redescribe`. A trial of the skill found one garbled description among 466, and nothing could change a description after analysis. Chosen over an operator editing the text, so a description stays a model's reading of the picture, and over a new job kind: the figure enrichment job takes `redescribe` in its payload, stores on a `ready` report and queues nothing. No migration. |
| 2026-12-15 | Several drafts decided at once in the review queue (section 8.6; the user's request). Each row of "Text to confirm" has a tick box, and a bar over the rows has "Select all", "Reject…" and "Confirm text…", which ask first. No endpoint was added: the page sends `POST /reports/{id}/confirm` or `DELETE /reports/{id}` once for each selected report, one after another, so every report has its own answer and its own audit entry. A confirmation names the draft revision the queue listed, so a draft saved since is refused, not confirmed. Confirming from the queue confirms a text nobody read on that page; the dialog says so. A refusal about one report is listed with the service's message and the run goes on; a failure that is not about one report (the key, the request limit, the service, the connection) stops the run, and what is left stays selected. A report decided on the page is no row from then on, and a selected report that leaves the list while the question is open is not sent. "Figures to select" and the other sections are as they were. No artboard draws it; the canvas was not changed. |
| 2026-12-16 | Reports are read for who was attacked (`targeting-1`, section 6.11, migration 0021; the user's request to associate industries, sectors and geographies with actors and their tools and behaviors). Decided with the user: targeting only, not an actor's origin; each target cited to the report and linked to the actor names it is said of, with tools and behaviors to get theirs by derivation; values from fixed lists (STIX 2.1 sectors and regions, ISO 3166-1 countries), the report's words kept beside them; the `ltdb` client and the skill first, pages later. Chosen: a stage of its own after attribution, so that published reports are read without a new extraction; a row for each place a value is stated, so that two actors' targets in one report stay apart, deduplicated when counted. Not chosen: importing from ATT&CK, which has no such fields; a field on the entity, which would have no citation; free text resolved like names, which needs a review queue. A target the report gives to no actor stays the report's and is given to no behavior. |
| 2026-12-16 | `targeting-2` after a trial of `targeting-1` on 15 published reports with a real model (section 6.11). Of 69 targets, 61 were what the cited lines say; 2 were the victims of a 2022 campaign the report recalled, 6 were banks said to be exposed and a probe the report only suspected, and in one report 7 targets were given to an actor the report links to the malware as a possibility. The three reports that name no victim got none. The prompt now names those cases, and asks for the report's words as ten words at most. |
| 2026-12-16 | Targets are read (sections 6.11, 7.3, 8.1b; no migration): the search filters `sectors` and `locations`, `POST /search/targets` (`ltdb target-counts`), `GET /targets/vocabulary`, `targets` on an actor, a tool, a malware family and a behavior, and the skill's guidance. Chosen: only the link from a target to an actor's name is stored and the rest is derived when read; a filter value must be on the fixed lists (422 otherwise) and a region includes its countries; in the count of targets `actors` picks and counts the targets given to that actor, where every other filter and every other endpoint stays at the level of the report; `technique-counts --sector` is co-occurrence in a report and its help says so. Not built: pages and filters in the web application, corrections by an operator, targets in a brief (docs/known-limitations.md). |

## 13. Deferred

Features agreed to be valuable but excluded from the first version. The data
model is designed so they can be added without migration pain.

- **TTP frequency and trend metrics.** Weighted counts by technique or
  procedure over time. Open design points when revisited: counting unit
  (reports vs. clusters), publisher corroboration weighting, recency
  decay and half-life, whether inferred mappings count, whether quality
  score feeds in, and technique vs. procedure granularity. Until then the
  per-technique report list endpoint provides the raw inputs, and
  `POST /search/techniques` an unweighted count by reports (section 8.1b).
- **Automated cluster proposals.** Suggesting clusters from overlapping
  entities, techniques, time window, and embedding similarity, with operator
  confirm, merge, and split. V1 clusters are manual (section 6.5).
- **Structured conflict records.** Per-cluster records of where vendors
  disagree, each with provenance to the source reports. V1 uses free-text
  operator notes on the cluster.
- **Behavior-level search results.** Returning individual behaviors as hits
  with their own filter semantics. V1 search is report-level (section 7.2).
- **Entity associations.** Links between entities, such as a malware
  family's associated actors and tools. Not stored in v1; the `entity` table
  allows an entity-to-entity table to be added later.
- **Stable blob streaming.** A blob deleted by another transaction while it
  is being streamed ends the stream with an error. Acceptable while deletes
  are rare operator actions; a row lock for the duration of the stream would
  close it.
- **Deletes other than reports.** Deleting a campaign without briefs, an
  ATT&CK release without mapping runs, or a brief. The schema allows
  each; no endpoint does it (section 8.5). An entity that was made here
  can be deleted (section 6.13); one ATT&CK lists
  cannot.
- **More for names** (section 6.13, "Not built"). Merging two entities;
  removing an alias; remembering a model's own rejection of a name; a
  second model for the names the first is not sure of; a page for the
  list of names that are never an entity, which the admin command and
  the API show.
- **The action catalog.** Listing and creating `Action` rows and linking
  them to procedures. Briefs work without them.
- **Pinning an active extraction.** Letting an operator keep an older
  extraction active after a re-run. V1 always activates the latest
  successful extraction (section 6.8).
- **Following primary sources from feeds.** When an article is a news
  summary, or comes from an aggregator, and links to the write-up it
  summarizes, the original is ingested as the report and the summary's
  item is linked to it. The design: candidate links come from the
  article's own body, at most 20, without the aggregator's host and
  share hosts; the model chooses one by its number in that list and
  cannot supply an address. The summary's item points at the item of
  the original (many summaries may point at one) and waits until the
  tick settles it from that item's state: it takes the original's
  report, or, when the original failed or was out of scope, the summary
  is judged again and can only go to review. One level only: an item
  another item points at never follows a link itself. The original is
  judged on its own merits, under a setting of its own for automatic
  confirmation and not under the aggregator's. A summary with no link
  to follow goes to review. The schema has no column for this yet.
- **The feed side of the report pages.** The service says how a report
  was confirmed (`review_mode`) and carries the feed, the item and the
  verdict on a report (section 6.12, "The report side"). Outside the
  feed pages the frontend shows none of it yet.
- **Conditional GET for feeds.** Every poll downloads the whole feed.
- **Briefings from feed items.** A feed item keeps the verdict's summary,
  behaviors and names so that a periodic briefing can be generated from
  them and the ready reports.
