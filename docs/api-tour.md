# The API by example

A tour of the HTTP API with `curl`, and of the `ltdb` command-line client
that wraps it. The API lists every endpoint with its fields at `/docs`;
section 8 of [design.md](design.md) says why it is shaped as it is.

The examples use `localhost:8000`, where the API listens on the host
itself. Through the proxy the same paths are served at the site's
address. `$KEY` is an API key ([operations.md](operations.md#5-keys)):
a `reader` key searches and reads, a `submitter` key also submits
reports, and an `operator` key does everything.

```bash
curl -H "Authorization: Bearer $KEY" localhost:8000/keys/current
```

## Submitting and reviewing a report

A `submitter` key submits a report by address or as a file; an `operator`
key reviews it. HTML, PDF, text, and Markdown are converted, and after
confirmation the images the text refers to are captured as figures.

```bash
# By address. A worker fetches and converts it.
curl -X POST localhost:8000/reports/url -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" -H "Idempotency-Key: feed-item-17" \
  -d '{"url": "https://vendor.example/blog/post"}'

# As a file: the request body is the file.
curl -X POST "localhost:8000/reports/upload?filename=post.html" \
  -H "Authorization: Bearer $KEY" --data-binary @post.html

# Review: read the draft, save an edit against its revision, confirm.
curl localhost:8000/reports/1/draft -H "Authorization: Bearer $KEY"
curl -X PUT localhost:8000/reports/1/draft -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" -d '{"revision": 1, "markdown": "..."}'
curl -X POST localhost:8000/reports/1/confirm -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" -d '{"revision": 2}'

# Figures, once captured: list, view, decide each, confirm the selection.
curl localhost:8000/reports/1/figures -H "Authorization: Bearer $KEY"
curl localhost:8000/reports/1/figures/1/image -H "Authorization: Bearer $KEY" -o f1.webp
curl -X PUT localhost:8000/reports/1/figures/1 -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" -d '{"relevance": "relevant"}'
curl -X POST localhost:8000/reports/1/figures/confirm -H "Authorization: Bearer $KEY"
```

A figure's picture is served as it is stored, WebP for most (the
answer's `Content-Type` says which).

Confirming freezes the text: citations are line numbers into it. A report
whose ingest job failed shows the job in `GET /reports/{id}`; retry it with
`POST /jobs/{id}/retry`. A page that needs JavaScript converts to nothing;
save it as a PDF and upload that.

## Searching and reading

Any key can search the published reports and read what a hit points to:

```bash
curl -X POST localhost:8000/search -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" -d '{"query": "scheduled task persistence"}'

# A report: its summary, numbered text, and evidence.
curl localhost:8000/reports/1 -H "Authorization: Bearer $KEY"
curl "localhost:8000/reports/1/source?lines=120-140" -H "Authorization: Bearer $KEY"
curl localhost:8000/reports/1/enriched -H "Authorization: Bearer $KEY"
curl localhost:8000/reports/1/evidence -H "Authorization: Bearer $KEY"
curl localhost:8000/reports/1/figures/1 -H "Authorization: Bearer $KEY"
```

Every line of the text starts with its number, as `L000123: `; citations
in the evidence are those numbers. The enriched text adds each figure's
description after the line the figure is on. Evidence is a model's reading
of the report: read the cited lines before relying on a behavior.

Reference data and curation are read the same way:

```bash
curl localhost:8000/techniques/T1053.005 -H "Authorization: Bearer $KEY"
curl localhost:8000/techniques/T1053/reports -H "Authorization: Bearer $KEY"
curl "localhost:8000/entities?kind=actor&q=bear" -H "Authorization: Bearer $KEY"
curl localhost:8000/tags -H "Authorization: Bearer $KEY"
curl localhost:8000/clusters -H "Authorization: Bearer $KEY"
```

## Reviewing evidence

An operator works through the names no entity was found for, checks
behaviors against the lines they cite, and groups and labels reports:

```bash
# Names waiting, each with look-alike entities; then decide one.
curl "localhost:8000/mentions?status=unresolved" -H "Authorization: Bearer $KEY"
curl -X POST localhost:8000/mentions/7/resolve -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" -d '{"action": "resolve", "entity_id": 12}'
#   or {"action": "create"} for a new entity, {"action": "reject"} for none.
#   "remember": true with "resolve" keeps the name as written as an alias.
#   A new entity or a remembered name also resolves the same name waiting
#   in other reports; "also_resolved" in the answer counts them.
#   "remember": true with "reject" puts the name on the list of names that
#   are never an entity of its kind: it is rejected in every report.
# Undo a decision: put a decided name back to waiting.
curl -X POST localhost:8000/mentions/7/reopen -H "Authorization: Bearer $KEY"

# Mark a behavior verified after reading its cited lines.
curl -X PATCH localhost:8000/behaviors/31 -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" -d '{"verified": true}'

# Tag a report, and put it in a cluster.
curl -X POST localhost:8000/reports/1/tags -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" -d '{"key": "sector", "value": "finance"}'
curl -X PUT localhost:8000/reports/1/cluster -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" -d '{"cluster_id": 3}'
```

A published report can be worked on again. It stays `ready` and serves
what it has until the new result replaces it. One at a time: while a job
of the report is queued or running, another of these is refused with
409.

```bash
# Extract again, with the model and prompt now configured.
curl -X POST localhost:8000/reports/1/analyses -H "Authorization: Bearer $KEY"
# Map its behaviors to techniques again, against the current release.
curl -X POST localhost:8000/reports/1/mappings -H "Authorization: Bearer $KEY"
# After changing the embedding model: embed what reports lack under it.
curl -X POST localhost:8000/embeddings/backfills -H "Authorization: Bearer $KEY"
```

## Campaigns and briefs

A campaign collects the reports and behaviors chosen for one emulation,
and a brief is drafted from them:

```bash
curl -X POST localhost:8000/campaigns -H "Authorization: Bearer $KEY" \
  -H 'Content-Type: application/json' \
  -d '{"name": "March exercise", "period_start": "2027-03-01", "period_end": "2027-03-31"}'
# Link report 1, then one of its behaviors (IDs are in /reports/1/evidence).
curl -X PUT localhost:8000/campaigns/1/reports/1 -H "Authorization: Bearer $KEY" \
  -H 'Content-Type: application/json' -d '{"linked": true}'
curl -X PUT localhost:8000/campaigns/1/behaviors/7 -H "Authorization: Bearer $KEY" \
  -H 'Content-Type: application/json' -d '{"linked": true}'
# Draft a brief; when the job has succeeded, the version is listed.
curl -X POST localhost:8000/campaigns/1/briefs -H "Authorization: Bearer $KEY"
curl localhost:8000/campaigns/1/briefs -H "Authorization: Bearer $KEY"
```

Drafting uses the `MODEL_BRIEF` alias on the model proxy.

## ATT&CK releases

An operator can queue the import of a release instead of running the
admin command, and follow it at `GET /jobs/{id}`:

```bash
curl -X POST -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"version": "20.1"}' localhost:8000/attack/imports
```

After importing a newer release, an operator makes it current and moves
the existing mappings to it. No model is asked: a mapping follows what the
release says replaced its technique, and one with no clean answer is
flagged `needs_review`:

```bash
curl -H "Authorization: Bearer $KEY" localhost:8000/attack/versions
curl -X POST -H "Authorization: Bearer $KEY" localhost:8000/attack/versions/20.1/current
curl -X POST -H "Authorization: Bearer $KEY" localhost:8000/attack/remaps
```

## Jobs and keys

```bash
curl -H "Authorization: Bearer $KEY" localhost:8000/jobs/12
curl -X POST -H "Authorization: Bearer $KEY" localhost:8000/jobs/12/cancel
curl -X POST -H "Authorization: Bearer $KEY" localhost:8000/jobs/12/retry

curl -H "Authorization: Bearer $KEY" localhost:8000/keys
```

Further keys are made with `POST /keys`, by an operator.

## The command-line client and the Claude Code skill

`ltdb` is a client of the API for a terminal, for scripts, and for Claude
Code. It is a package of its own in `cli/`, with no dependencies, so it
installs on a workstation without the server.

```bash
uv tool install ./cli
ltdb login --url http://127.0.0.1:8000     # asks for the key, stores it mode 600
ltdb search "persistence through scheduled tasks" --technique T1053
ltdb evidence 1
ltdb source 1 --lines 120-140
ltdb op campaign draft-brief 1             # operator commands are under `op`
ltdb skill --install                       # the skill, to ~/.claude/skills
```

`ltdb --help` lists the commands. `--json` prints compact JSON and
`--full` the API's whole answer. The address and key are kept in
`~/.config/llm-tradecraft/config.toml` (under `XDG_CONFIG_HOME` when
that is set, or in the file `LTDB_CONFIG` names), readable by you only; `LTDB_URL`
and `LTDB_KEY` override them. A server on another machine must be reached
over https.

With the skill installed, a Claude Code session uses `ltdb` by itself
when asked what an actor does, how a technique is carried out in real
intrusions, or which reports support an emulation plan. A `reader` key
is enough for that.
