# llm-tradecraft-db

A store of cyber threat intelligence reports, enriched by language models
and built to support adversary emulation. It takes in reports, extracts the
behaviors they describe with the lines that support each one, maps the
behaviors to MITRE ATT&CK, and serves the result to operators in a web
frontend and to Claude Code through a command-line client and a skill.

![A report's evidence: its behaviors and the techniques they are mapped to](frontend/e2e/baselines/report-panel-closed.png)

## What it does

- **Intake.** A report is submitted by address or as a file (HTML, PDF,
  text or Markdown) and converted to Markdown. An operator confirms the
  text and chooses the figures worth keeping. RSS and Atom feeds can also
  be polled, with a model judging each article against a scope you write.
- **Enrichment.** Models extract behaviors, each citing line numbers of
  the confirmed text, map them to ATT&CK techniques, describe the figures,
  and pick out the actors, tools and malware the report names.
- **Search.** Reports are found by meaning and by words, filtered by
  technique, entity, tag or cluster. Every hit points at the lines that
  support it.
- **Emulation briefs.** A campaign collects the reports and behaviors
  chosen for one exercise, and a brief is drafted from them with its
  sources cited.
- **Claude Code.** The `ltdb` client and its skill let a Claude Code
  session search the store and read the cited lines.

Everything is stored in PostgreSQL with pgvector. Model calls go through a
[LiteLLM](https://docs.litellm.ai/) proxy that you run and point the
application at, so the models are yours to choose.

The project is young: it has run on a small corpus on one machine.
[docs/known-limitations.md](docs/known-limitations.md) says what is
missing.

## Quick start

You need Docker with Compose 2.24 or newer, and a LiteLLM proxy that
serves chat models with strict JSON schema output and an embedding model
that returns vectors of 1,024 numbers
([docs/operations.md](docs/operations.md#the-model-proxy) has the detail).

```bash
cp .env.example .env
```

In `.env`, set `POSTGRES_PASSWORD` and `APP_DATABASE_PASSWORD` to random
values (`openssl rand -hex 24`), and `LITELLM_BASE_URL` and
`LITELLM_API_KEY` to your model proxy's address and key. The address must
be one a container can reach, not `localhost`.

```bash
chmod 700 backups
```

The database's dumps go to `backups/`, written by the user with ID 1000
unless `BACKUP_UID` and `BACKUP_GID` in `.env` say otherwise (`id -u`,
`id -g`): the folder must belong to that user, and the next command is
run as that user.

```bash
deploy/upgrade.sh
```

That builds the images, migrates the database and starts every service.
Then make an operator key, which is printed once, and load ATT&CK:

```bash
docker compose run --rm admin key create --name "your name" --role operator
```

```bash
docker compose run --rm admin attack import --release 20.1
```

If your embedding model is not one of the three the database knows from
the start (`.env.example` names them), register it before the first
report:

```bash
docker compose run --rm admin embeddings register
```

Open `http://127.0.0.1:8080/app/` and enter the key. The
[user guide](docs/user-guide/index.html) walks through adding a first
report.

## Documentation

| | |
|---|---|
| [docs/user-guide/index.html](docs/user-guide/index.html) | Using the web frontend, with screenshots. Open it in a browser. |
| [docs/operations.md](docs/operations.md) | Running it on a host: settings, HTTPS, keys, feed intake, the embedding model, backups, upgrades. |
| [docs/api-tour.md](docs/api-tour.md) | The API by example, and the `ltdb` client with its Claude Code skill. |
| [docs/design.md](docs/design.md) | The design: the data model, the pipeline, search, the API, security. |
| [docs/known-limitations.md](docs/known-limitations.md) | What is missing or limited, and what is planned. |
| [docs/development.md](docs/development.md) | Working on the code: setup from source, tests, migrations, layout. |
| [frontend/README.md](frontend/README.md) | Working on the web frontend. |
| [SECURITY.md](SECURITY.md) | Reporting a vulnerability. |

## Licence

Apache License 2.0. See [LICENSE](LICENSE).

The frontend's build writes the licences of the packages it bundles to
`third-party-licenses.md`, which the proxy serves beside the application
at `/app/third-party-licenses.md`.
