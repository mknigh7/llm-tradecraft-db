# Operations

How to bring llm-tradecraft-db up on a host and keep it running. It is
written for whoever runs that host, a person or a Claude instance
working on it, who has this checkout and nothing else.

Every command is run from the root of the checkout, on the host. The
host needs Docker with Compose 2.24 or newer, and Bash with the GNU
tools of an ordinary Linux distribution (`df`, `find`, `stat`,
`realpath`), which the scripts in `deploy/` use; a minimal Alpine host
lacks them. `curl` and `openssl` are used by a few checks on this page.
It needs no Python, uv or Node; [development.md](development.md) is for
running from the source tree.

Where this page says a thing was **not tried**, it has not been done
yet by anyone and the first time is yours. Section 10 lists them.

## 1. What runs

`compose.yaml` has these services.

| Service | What it does | Started by |
|---------|--------------|------------|
| `db` | PostgreSQL 17 with pgvector. Holds everything, the original files and figures included. | `up` |
| `api` | The HTTP API, plain HTTP on `127.0.0.1:8000`. | `up` |
| `worker` | Runs queued jobs: fetching, conversion, the model stages. | `up` |
| `scheduler` | Queues feed polls every five minutes. Does nothing unless `FEEDS_ENABLED=true`. | `up` |
| `backup` | Dumps the database on a schedule into a folder of the host. | `up` |
| `proxy` | Caddy: the frontend under `/app/`, everything else passed to the API. The only service meant to be reached from the network. | `up` with `--profile frontend` |
| `admin` | The administration commands, one at a time: `docker compose run --rm admin …`. | by hand only |

Not in `compose.yaml`: the **model proxy** (LiteLLM), which every model
call goes through. It is run elsewhere, and the application is given
its address and a key (section 2).

Two database accounts exist. `llm_tradecraft` owns the tables and is a
superuser of the database container; the `admin` service, the dumps and
the restore use it. `llm_tradecraft_app` reads and writes rows and
nothing else; the API, the worker and the scheduler connect as it.

## 2. Before the first start

### The settings

Copy `.env.example` to `.env` and set at least these. `.env` holds
secrets: keep it readable by its owner alone (`chmod 600 .env`), and do
not print its values into a log or a conversation.

| Setting | Value |
|---------|-------|
| `POSTGRES_PASSWORD` | Random, letters and digits only: `openssl rand -hex 24`. Fixed when the database's volume is first made. |
| `APP_DATABASE_PASSWORD` | Another random value, made the same way. |
| `LITELLM_BASE_URL` | The model proxy's address, as a container reaches it: a host name or network address, not `localhost`. Use `https://`; over plain HTTP the key below crosses the network unprotected. |
| `LITELLM_API_KEY` | The model proxy's key for this application. |
| `MODEL_EXTRACTION`, `MODEL_MAPPING`, `MODEL_FIGURE`, `MODEL_BRIEF`, `MODEL_EMBEDDING` | The aliases the model proxy knows the models by. The defaults are `extraction`, `mapping`, `figure`, `brief`, `embedding`. |
| `MODEL_ATTRIBUTION` | The alias of the model that says whose each behavior is. Left out: the extraction alias. |
| `MODEL_TARGETING` | The alias of the model that reads a report for who was attacked. Left out: the extraction alias. |
| `SITE_ADDRESS`, `TLS_CERT_FILE`, `TLS_KEY_FILE`, `PROXY_HTTPS_BIND`, `PROXY_HTTPS_PORT` | HTTPS; section 4. |
| `BACKUP_DIR`, `BACKUP_UID`, `BACKUP_GID` | Where the dumps go and whose they are; section 7. |

Do **not** copy a development machine's `.env`: its passwords are the
defaults.

If either password has characters that mean something in a URL, such as
`@` or `/`, set `OWNER_DATABASE_URL` (for the `admin` service) or
`APP_DATABASE_URL` (for the API, the worker and the scheduler) to the
whole database URL, with the password percent-encoded and `db` as the
host.

Two settings change what enters the database without a person reading
it first. Decide them on purpose:

- `FEED_AUTO_CONFIRM` (default `true`): with feed intake on, an article
  a model judges in scope with high confidence, from a feed that allows
  it, is confirmed and analysed with no review. `false` makes every
  in-scope article wait in review (while `FEED_REVIEW_QUEUE` is `true`,
  its default; with that `false` an article not confirmed gets no
  report at all).
- `NAME_AUTO_DECIDE` (default `false`): a model's confident answer about
  what a name is, is applied without an operator.

New work of either kind is queued only when its feature is on
(`FEEDS_ENABLED`, `NAME_DECISIONS_ENABLED`; both off by default). A job
that was already queued in a restored dump is still run by the worker,
under these settings: section 3B has the dump made with nothing queued. The text the model
reads is written by a third party, so the cautious start is
`FEED_AUTO_CONFIRM=false` and `NAME_AUTO_DECIDE=false`, loosened once
the verdicts have been watched.

### The model proxy

The model proxy must have, under the aliases above:

- **Chat models** that support strict JSON schema output; the figure
  model must also accept images. The brief model writes about attack
  techniques in detail: a route whose guardrails refuse that drafts no
  briefs.
- **An embedding model** that returns vectors of 1,024 numbers. The
  application asks for that width in each request (`dimensions`), which
  `amazon.titan-embed-text-v2:0` and Azure's `text-embedding-3-large`
  and `text-embedding-3-small` accept. **Not tried** against any of
  the three; development has used `openrouter/cohere/embed-5-fast`
  alone.

### The folder of the dumps

It must exist before the first start and belong to the user the backup
service runs as (`BACKUP_UID`, `BACKUP_GID`; 1000 each unless set).
Docker does not make it. It is `./backups` unless `BACKUP_DIR` in `.env`
names another; this page writes `backups/` for it throughout, so put
your folder's path where a command has that. `./backups` comes with the
checkout; as that user, make it the user's alone:

```bash
chmod 700 backups
```

A folder elsewhere is made the same way, by that user:
`mkdir -m 700 /path/to/dumps`.

Run `deploy/upgrade.sh` as that user too: it writes a dump of its own
before each migration.

### Registries

The first build fetches base images from Docker Hub and from `ghcr.io`
(the application's, `ghcr.io/astral-sh/uv`), Python packages from PyPI
and the frontend's packages from npm. `NPM_CONFIG_REGISTRY`
in `.env` names another npm registry. Nothing names a mirror for PyPI,
Docker Hub or `ghcr.io`; where they cannot be reached, that is to be solved on
the host (Docker's registry mirror, a proxy for the build) or the
images built elsewhere and loaded. **Not tried.**

## 3. The first start

There are two ways to begin, and the choice cannot be changed
afterwards: nothing merges two databases.

### A. Empty

```bash
deploy/upgrade.sh
```

It builds the images, migrates the database, makes the application's
role and starts every service, the proxy with the frontend among them.
The frontend is built into the proxy's image (`deploy/proxy.Dockerfile`),
so nothing is built on the host. Then make the first key (section 5) and
import ATT&CK, which technique mapping and entity resolution need:

```bash
docker compose run --rm admin attack import --release 20.1
```

That downloads the release from GitHub. Where the host cannot, fetch
`enterprise-attack-20.1.json` from
[mitre-attack/attack-stix-data](https://github.com/mitre-attack/attack-stix-data)
elsewhere and import the file. A command of the `admin` service that
reads a file needs it mounted, under `/tmp` for one:

```bash
docker compose run --rm -v "$PWD/enterprise-attack-20.1.json:/tmp/bundle.json:ro" admin attack import --file /tmp/bundle.json
```

The container runs as a user of its own, not as you: the file must be
readable by others (mode 644), or the command be given your user with
`--user "$(id -u):$(id -g)"` after `--rm` (rootful Docker without
user-namespace remapping). The same holds for every file mounted into
the `admin` container on this page.

The import stores the release's techniques and seeds actors, tools and
malware, with their aliases, from its groups and software. Names it
could not assign to exactly one entity are printed as warnings.

Then register the embedding model if it is not one of the three known
from the start (section 6, step 2 alone).

### B. With the data of another installation

To carry over what a trial installation has collected. The dump must go
in **before** the first migration: a restore refuses a database that
has tables.

1. On the old machine, stop what writes, see that no job is
   left queued or running, dump, note the counts, and start again:

   ```bash
   docker compose stop api worker scheduler
   ```

   ```bash
   docker compose exec -T db psql -U llm_tradecraft -d llm_tradecraft -At -c "SELECT count(*) FROM job WHERE state IN ('queued', 'running')"
   ```

   That must print `0`. If it does not, start the three again, let the
   jobs end (the Jobs page shows them), and begin once more: a job in
   the dump is run by the new host's worker.

   ```bash
   deploy/backup.sh
   ```

   ```bash
   docker compose exec -T db psql -U llm_tradecraft -d llm_tradecraft -At -c "SELECT (SELECT count(*) FROM report), (SELECT count(*) FROM blob)"
   ```

   ```bash
   docker compose start api worker scheduler
   ```

   The dump's name is printed by `deploy/backup.sh`, and the command
   after it prints the number of reports and of stored files in it. The dump
   holds the reports, which are copyrighted, and the hashes of the API
   keys: copy it to the new host over a channel fit for both,
   into the folder of the dumps there. What the old installation takes
   in after the dump is not carried.

2. On the new host, with `.env` written, start the database
   alone. Leave `PROXY_HTTPS_BIND` out of `.env` until step 5 is done:
   the old installation's keys work here until they are revoked, and
   the proxy should not be on the network before that.

   ```bash
   docker compose up -d --wait db
   ```

3. Restore. The name is the dump's:

   ```bash
   deploy/restore.sh backups/ltdb-20261201T194407Z.dump
   ```

   It prints the migration, the number of reports and the number of
   stored files. The two numbers must be those noted in step 1.

4. Build, migrate and start everything:

   ```bash
   deploy/upgrade.sh
   ```

   It migrates the restored database if this code is newer than the
   dump, and gives the application's role the database, which a restore
   does not carry.

5. Replace the keys. A key that worked on the old installation works
   here until it is revoked:

   ```bash
   docker compose run --rm admin key list
   ```

   ```bash
   docker compose run --rm admin key revoke PREFIX
   ```

   once for each, then make the new host's first operator key (section
   5). Only then put the proxy on the network (section 4).

6. If the new host uses another embedding model, change it (section
   6). Until its backfill has ended, the carried reports are found by
   their words only.

The feeds come along with what they have seen. ATT&CK comes along too:
no import is needed.

### What a good start looks like

```bash
docker compose --profile frontend ps
```

shows `db` and `api` healthy and `worker`, `scheduler`, `backup` and
`proxy` up. Then:

```bash
curl -s http://127.0.0.1:8000/health
```

answers `{"status":"ok"}`. If the API is not up, its log says why
(`docker compose logs api --tail 30`): usually the database is not at
this code's migration (`docker compose run --rm admin db migrate`), or
the application's role is missing or has another password
(`docker compose run --rm admin db app-role`). The API does not start
again by itself: after putting the cause right,
`docker compose --profile frontend up -d --wait`.

## 4. HTTPS

Without settings the proxy speaks plain HTTP on `127.0.0.1:8080`, which
is for a trial on the host itself. For the network, with a certificate
from files (one of your own authority, for example), in `.env`:

```
SITE_ADDRESS=tradecraft.example.org
TLS_CERT_FILE=/etc/ltdb/tls/cert.pem
TLS_KEY_FILE=/etc/ltdb/tls/key.pem
PROXY_HTTPS_BIND=0.0.0.0
PROXY_HTTPS_PORT=443
```

```bash
docker compose --profile frontend up -d --build proxy
```

- The certificate file is PEM, the server's certificate first and the
  certificates between it and the authority after it. The certificate
  must name `SITE_ADDRESS`.
- The key has no passphrase, belongs to root and has mode `0400`. (Under
  rootless Docker: to the user the daemon runs as.) Both are whole paths
  from `/`.
- With both files named the proxy asks no authority for a certificate,
  even when the certificate is for another name than `SITE_ADDRESS`:
  clients are then refused, and the certificate is to be put right.
  **Name both or neither.** With a host name and no files, Caddy would
  ask Let's Encrypt for a certificate, sending the name outside; a host
  on a private network cannot get one that way.
- Plain HTTP on port 8080 is not served once `SITE_ADDRESS` is a host
  name. HTTPS is published where `PROXY_HTTPS_BIND` and
  `PROXY_HTTPS_PORT` say; without a port, on a free one of loopback
  (`docker compose --profile frontend port proxy 443` shows it).
- If the proxy is not up, `docker compose --profile frontend logs proxy
  --tail 20` says why: one file named without the other, a key root
  cannot read (`permission denied`), or a file that is not PEM.
- After a renewed certificate is put in place:
  `docker compose --profile frontend restart proxy`.
- Port 80 is not published; `http://` to the name is not redirected.

Check from **another machine**:

```bash
curl -s https://tradecraft.example.org/health
```

If curl refuses the certificate, that machine does not trust the
authority; `--cacert authority.pem` names it for the test. A browser
takes the authority from the system's store or its own. `ltdb` uses the
system's store, or the file `SSL_CERT_FILE` names.

Tried with a throwaway authority and a made-up name on loopback.
**Not tried:** a real name, port 443 on a network, a browser or `ltdb`
over HTTPS.

## 5. Keys

The first operator key is made on the host, and printed once:

```bash
docker compose run --rm admin key create --name "who it is for" --role operator
```

`--expires-in-days N` gives it an end; without it a key never expires.
Roles are `reader`, `submitter` and `operator`: a reader searches and
reads, which is what Claude Code with the skill needs; a submitter also
submits reports; an operator does everything. Further keys are better made
with `POST /keys`, by an operator. On
the host, `key list` and `key revoke PREFIX` are for when no operator
key is left.

A key is a secret: give it to its user over a channel fit for one, and
do not leave it in a log.

## 6. The embedding model

Vectors are stored under the ID of the model that made them, and a
search reads the vectors of the model now in use alone. A model's
vectors are stored once the model is registered, and the model must
return vectors of 1,024 numbers. To move from one model to another
(the examples drop `openrouter/cohere/embed-5-fast`):

1. Point the `MODEL_EMBEDDING` alias at the new model in the model
   proxy. Do step 2 straight after: between the two, a report that
   reaches indexing fails with `embedding_model_not_indexed`. Such a
   job is not tried again by itself; retry it from the Jobs page after
   step 2.
2. Register it. The command makes one request through the alias, reads
   which model answered, and builds that model's index:

   ```bash
   docker compose run --rm admin embeddings register
   ```

   If the request is refused because of `input_type`, which Cohere's
   models take and Titan's or Azure's may not, set
   `EMBEDDING_INPUT_TYPE=false` in `.env`, run `docker compose up -d`,
   and register again. If it is refused for the vector's width, the
   model does not return 1,024 numbers and cannot be used.

3. Embed the published reports again; the worker runs the jobs:

   ```bash
   docker compose run --rm admin embeddings backfill
   ```

4. When the Jobs page shows no `embedding_backfill` job queued or
   running:

   ```bash
   docker compose run --rm admin embeddings list
   ```

   The new model's line must say "0 published reports not fully
   embedded". If it does not, run the backfill again: it passes over a
   report that is busy.

5. Drop the old model, with its vectors and index:

   ```bash
   docker compose run --rm admin embeddings drop openrouter/cohere/embed-5-fast
   ```

   It refuses the model in use, and refuses while a report lacks the
   new model's vectors. It holds the `embedding` table for the moment
   it takes, so searches wait. Do it when no job is queued or running:
   a report that was indexed under the old model and is published only
   after the drop has no vectors until the next backfill, which is
   safe to run at any time.

Check: a search by meaning in the frontend finds a report that was
there before the change. Until the backfill has ended, a report not yet
embedded again is found by its words only.

**Not tried:** any second model. Development could reach one only.

## 7. Backups and restore

The `backup` service dumps the database every `BACKUP_INTERVAL_HOURS`
(24) into `BACKUP_DIR` (`./backups`) and keeps the newest `BACKUP_KEEP`
(7). It makes no dump when less than `BACKUP_MIN_FREE_MB` (1024) would
stay free, taking the dump to be as large as the newest one: after a
large intake the next dump is larger than that guess, so leave room.
PostgreSQL holds everything the application stores, the original files
and the figures included, so a dump is a whole backup. It also holds
the hashes of the API keys: keep it where the reports may be kept.

| Setting | Default | |
|---------|---------|---|
| `BACKUP_INTERVAL_HOURS` | 24 | Hours between dumps. 0 makes none. |
| `BACKUP_KEEP` | 7 | Dumps kept. The folder holds one more for a moment, while a new one is made. |
| `BACKUP_MIN_FREE_MB` | 1024 | Megabytes that must stay free after a dump. |
| `BACKUP_DIR` | `./backups` | The folder on the host: an absolute path, or one that starts with `./`. |
| `BACKUP_UID`, `BACKUP_GID` | 1000 | The user the dumps belong to (`id -u`, `id -g`). |

The disk the dumps take is about `BACKUP_KEEP` + 1 times the size of
one dump. The age of the newest dump decides when the next is made, so
a container made again does not dump again, and a dump made by hand
puts the next one off by an interval. A dump that fails is tried again
after an hour. After changing a setting: `docker compose up -d backup`.

```bash
docker compose logs backup --tail 20
```

shows each dump, what the folder holds and what is free. **Nothing
else reports a failed dump**: look at that log, or at the date of the
newest file, as part of routine.

`./backups` is on the same host as the database. Set `BACKUP_DIR` to a
place that survives the loss of the host, as a whole path, owned by
`BACKUP_UID`.

A dump by hand, at any time, while the application runs:

```bash
deploy/backup.sh
```

To put a dump back in place of the database in use (the backup service
is stopped too: a dump in progress would hold the database's name):

```bash
docker compose stop api worker scheduler backup
```

```bash
docker compose exec db psql -U llm_tradecraft -d postgres -c "ALTER DATABASE llm_tradecraft RENAME TO llm_tradecraft_old"
```

```bash
deploy/restore.sh backups/ltdb-20261201T194407Z.dump
```

```bash
UPGRADE_SKIP_BACKUP=1 deploy/upgrade.sh
```

The last one migrates the restored database if it is older than the
code, gives the application's role the database, and starts
everything, the backup service included. A key revoked after the dump
was made works again from that moment: revoke it again at once
(`docker compose run --rm admin key revoke PREFIX`). The old database stays as `llm_tradecraft_old` until it is
dropped by hand. A restore never writes over a database that has
tables.

Do one restore into a database beside the real one, to know it works
on your host:

```bash
deploy/restore.sh backups/ltdb-20261201T194407Z.dump restore_trial
```

and, after comparing the counts it prints,

```bash
docker compose exec db psql -U llm_tradecraft -d postgres -c "DROP DATABASE restore_trial"
```

## 8. Routine

### An upgrade

With the new code checked out:

```bash
deploy/upgrade.sh
```

It builds the images, stops the API, the workers and the scheduler,
dumps the database, migrates it, and starts everything. The proxy
answers 502 for that time.

If a step fails, the script stops there and its last line says where
things stand. A failed build is before anything was stopped: the old
application still runs. A failure after that leaves the API, the
workers and the scheduler stopped, when the script's last line says so. A failure of the last step leaves
the database migrated and some services started; `docker compose
--profile frontend ps` shows which. So look before acting on any of
the three.

A migration that fails changes nothing: put the fault right and run
the script again. To go back to the old code instead, check it out and
run the script again; that works while the database is still at the
old code's migration. Once a migration has gone through, the way back
is the dump taken just before it, restored as section 7 has it, with
the old code.

With more than one worker: `deploy/upgrade.sh --scale worker=3`.

#### Once, after the upgrade to migration 0017

From 0017 on, the original pages of reports are stored compressed and
figures as lossless WebP, about half the size of the PNGs before. The
migration compresses the pages that are there. The figures that are
there stay PNGs, and are shown as before, until this is run:

```bash
docker compose stop worker
docker compose --profile admin run --rm admin figures recode
docker compose up -d worker
```

It re-encodes each figure, checks that the pixels are the same, and
deletes the PNG. The workers are stopped for it, since a job that
describes a figure would not find a picture replaced under it; the
API can run, and a page open on a figure at that moment may need a
reload. It commits figure by figure, so it can be stopped and run
again, and it prints what it saved. A PNG that is also the figure's
original, which a region of a PDF is, is left as it is: the original is
kept, so a WebP beside it would add to what is stored. PostgreSQL reuses the room the PNGs took for new rows; the files
of the database shrink only with `VACUUM FULL blob` (which locks the
table while it runs) and the dumps shrink by themselves.

#### Once, after the upgrade to migration 0018

From 0018 on, a new report's behaviors say which actor did them and
which tools they were done with, and a search by actor or tool finds a
report by those behaviors. The reports that are there have none: they
are found by every name they mention, as before, until a model has read
them once more. That is one request to the extraction model for each
report, of about the size of its extraction's input, so it costs what
the provider charges for it. Try a few first:

```bash
docker compose --profile admin run --rm admin attribution queue --limit 5
```

It queues a job for each of the oldest `ready` reports that has none
and prints their IDs; the workers do the rest, and Jobs shows them as
"Attribution". Read the behaviors of those reports, then run it without
`--limit` for the rest. A report with a job queued or running is passed
over and named; run the command again later for it. `--report ID`
queues one report, and `--again` replaces what an earlier run said. A
job that fails leaves its report as it was, and the command passes that
report over from then on: read the job's error on Jobs, and queue the
report again with `--report ID`.

#### Once, after the upgrade to migration 0021

From 0021 on, a new report is read for who it says was attacked: the
sectors, countries and regions of its victims, which its evidence lists
as `targets`. The reports that are there have none until a model has
read them once more, at one request to the extraction model for each
report. The command is the attribution one under another name, with the
same options and the same answers:

```bash
docker compose --profile admin run --rm admin targeting queue --limit 5
```

Jobs shows the jobs as "Targeting". Read the targets of those reports
against the lines they cite (`ltdb evidence ID`), then run it without
`--limit` for the rest. A report that was being processed during the
upgrade can be published without having been read: run the command once
more when no report is being processed, and it queues those.

### A changed setting

A container keeps the environment it was made with. After editing
`.env`:

```bash
docker compose --profile frontend up -d
```

makes again the containers whose settings changed. After changing
`APP_DATABASE_PASSWORD`, first
`docker compose run --rm admin db app-role`. `POSTGRES_PASSWORD` cannot
be changed this way: it is fixed when the volume is made.

### Looking

| What | Command |
|------|---------|
| What is up | `docker compose --profile frontend ps` |
| The API's log | `docker compose logs api --tail 50` |
| A worker's log | `docker compose logs worker --tail 50` |
| Jobs, failed and waiting | the frontend's Jobs page |
| Disk the database takes | `docker system df -v` (the `pgdata` volume) |

### Failed logins

Ten failed logins from one address in five minutes make the API refuse
that address's further bad keys with 429. A request with a valid key is
still served, unless the address has also sent more than a hundred
different key-shaped wrong keys in those five minutes: then everything
from it is refused until they have passed.

Apart from failed logins, each key is served 300 requests a minute
(`RATE_LIMIT_REQUESTS`, `RATE_LIMIT_WINDOW_SECONDS`) and gets 429 past
that. The counters are in the API's memory: a restart clears
them.

This rests on the API seeing each client's own address. Check it with
two machines: from the first, send eleven requests with a
wrong key,

```bash
for i in $(seq 11); do curl -s -o /dev/null -w "%{http_code}\n" -H "Authorization: Bearer wrong" https://tradecraft.example.org/keys/current; done
```

which ends in `429`. From the second, one request with a wrong key
must answer `401`. If it answers `429`, the API sees one address for
everyone (a load balancer or gateway in front of the proxy), and all
clients share one counter. **Not tried** with two machines.

### Workers

A worker runs one job at a time. Start more for more throughput:
`docker compose up -d --scale worker=3`. A worker told to stop gives its
running job 30 seconds to finish, then puts it back in the queue. An
operator cancels a job, or queues a failed or cancelled one again, from
the Jobs page. Run the API as one process: its rate limit counters are
held in memory.

### A new ATT&CK release

```bash
docker compose run --rm admin attack import --release 21.0
```

```bash
docker compose run --rm admin attack list
```

The first release imported becomes the current one, which new mappings
target. A later import leaves that unchanged unless given `--current`;
`attack set-current VERSION` changes it afterwards. The frontend's
ATT&CK releases page does the same, and moves the existing mappings to
the new release: no model is asked, a mapping follows what the release
says replaced its technique, and one with no clean answer is flagged
for review.

A release is imported once and its techniques are never changed.
Entities are seeded only from the newest release imported. Entities and
aliases that operators created are kept: an import does not rename them
or reassign their aliases.

## 9. Feed intake and names decided by a model

Both are off until `.env` says otherwise, and both let a model's answer
change what is stored. Read the two settings of section 2 first.
`.env.example` lists every setting of each with its default.

The commands below that read a file need it mounted into the `admin`
container, as in section 3A:
`docker compose run --rm -v "$PWD/scope.txt:/tmp/scope.txt:ro" admin feeds scope set /tmp/scope.txt`.

### Feed intake

RSS and Atom feeds are polled, a model judges each new article against
a scope you write, and what is in scope becomes a report. It is
confirmed with no human step when the verdict is `in_scope` with high
confidence (`FEED_AUTO_CONFIRM_MIN_CONFIDENCE`), the article is not a
summary of others' research and is long enough, and the feed allows it;
it waits in review otherwise. An article that is out of scope leaves
only a row that says so. The `scheduler` service queues the polls and
the triage jobs that are due, every five minutes; the worker runs them.

A feed is `primary` (a publisher's own research) or `aggregator` (news
about others' research). Only a primary feed can be given
`--auto-confirm`.

To turn it on:

1. Make a dump (`deploy/backup.sh`).
2. Look at the scope, and change it if it is not yours, before anything
   is judged against it. `--text` prints
   the text alone, to edit and set again:

   ```bash
   docker compose run --rm admin feeds scope show
   ```

   ```bash
   docker compose run --rm admin feeds scope show --text > scope.txt
   ```

   ```bash
   docker compose run --rm -v "$PWD/scope.txt:/tmp/scope.txt:ro" admin feeds scope set /tmp/scope.txt
   ```

3. In `.env`, set `FEEDS_ENABLED=true` and, to begin with,
   `FEED_AUTO_CONFIRM=false`. `MODEL_TRIAGE` names the alias of the
   model that judges articles. Then:

   ```bash
   docker compose --profile frontend up -d
   ```

4. Add feeds: on the frontend's Feeds page, one at a time with
   `feeds add`, or from a file. `deploy/feeds.toml` is a seed list. With
   all of it imported, the first days' triage is held to
   `FEED_TRIAGE_DAILY_LIMIT` (50 a day); to start small, import a file
   with a few of its entries.

   ```bash
   docker compose run --rm admin feeds test https://vendor.example/feed.xml
   ```

   ```bash
   docker compose run --rm admin feeds add --name "Vendor Labs" --url https://vendor.example/feed.xml --kind primary
   ```

   ```bash
   docker compose run --rm -v "$PWD/deploy/feeds.toml:/tmp/feeds.toml:ro" admin feeds import /tmp/feeds.toml
   ```

   `feeds test` stores nothing.

5. Watch: the Feeds page and the review queue, or

   ```bash
   docker compose logs -f scheduler
   ```

   ```bash
   docker compose run --rm admin feeds items --state out_of_scope
   ```

   `feeds show ID` prints an item and the model's verdict, `feeds submit
   ID` makes a report of a rejected item, and `feeds retriage ID` has a
   failed item judged again.

6. After a week or so, compare the verdicts with what you decided in
   review. When an `in_scope`, `high` verdict is one you would confirm
   unread, remove `FEED_AUTO_CONFIRM=false` and run `docker compose up
   -d`. From then on the feeds with `auto_confirm` confirm by
   themselves; `feeds items --decision auto` lists what was.

**No review at all.** `FEED_REVIEW_QUEUE=false`, then `docker compose
up -d api worker` (the API too, since the Feeds page says what the
settings are). An article that would have waited for review (a
borderline or less than confident verdict, a news summary, a short
text, a model's refusal, any article of a feed without `auto_confirm`)
gets no report. It is listed with `feeds items --state out_of_scope`,
and `feeds submit ID` still makes a report of it. Reports already
waiting are not touched, and a report with more than
`FEED_AUTO_MAX_FIGURES` figures still waits for its figures to be
selected.

**Stopping at once.** `docker compose stop scheduler`. No more polls or
triage jobs are queued, but the jobs already queued still run, and a
triage job among them can still make a report and confirm it. To
prevent that, set `FEED_AUTO_CONFIRM=false` and make the API and the
worker again, `docker compose up -d api worker` (with no service named,
the scheduler would start again). A job the old worker had already taken
runs with the old setting. An operator's "Judge again" or `feeds
retriage ID`, on an item that failed or was out of scope, still queues
a triage job while the scheduler is stopped. A report already confirmed goes on to
`ready`; cancel its job on the Jobs page to stop it sooner.

**Keeping it off.** `FEEDS_ENABLED=false`, then `docker compose up -d
api scheduler`. `docker compose restart scheduler` is not enough: a
restarted container keeps its environment. To check,

```bash
docker compose exec scheduler /app/.venv/bin/llm-tradecraft-admin feeds tick
```

must say that feeds are disabled.

### Names decided by a model

Extraction takes the actors, tools and malware a report names. A name
that is exactly an alias of an entity is settled by itself; every other
name waits for an operator under "Names to resolve". A model can be
asked what each waiting name is. There are three parts, and each is a
place to stop: with both switches off, operators decide every name;
with asking on, the model's answer is stored as a suggestion and
nothing is applied; applying comes last.

1. Write the policy, the text the model is asked by.
   `deploy/names-policy.txt` is a draft; edit a copy and set it:

   ```bash
   docker compose run --rm -v "$PWD/names-policy.txt:/tmp/policy.txt:ro" admin names policy set /tmp/policy.txt
   ```

   `names policy show --text` prints the text now in use.

2. Turn asking on: `NAME_DECISIONS_ENABLED=true` in `.env`, with
   `NAME_AUTO_DECIDE` left out, then `docker compose up -d`.
   `MODEL_NAMES` names the alias of the model asked. Unless set it is
   `triage`, whatever `MODEL_TRIAGE` says: with an alias the model
   proxy lacks, every name job fails with `model_rejected`.

3. Ask about the names that wait:

   ```bash
   docker compose run --rm admin names decide
   ```

   It prints the reports it queued a job for, those that are busy, and
   those it passed over because their latest job is a failed stage
   (retry that stage first). A job asks about 40 names of its report
   (`NAME_MAX_PER_JOB`), so run the command again when its jobs have
   ended, until it prints nothing queued and nothing busy.

4. Read the suggestions in the review queue: each name shows the
   answer, whether the model was sure, and its reason. Where answers
   are wrong in a way the policy can say, change the policy and run
   `names decide` again: every name that waits for a model's answer is
   asked again.

5. Turn applying on, when a sure answer is one you would take unread:
   `NAME_AUTO_DECIDE=true`, `docker compose up -d`, then `names decide`
   again, repeated as before. The sure answers already stored are
   applied without asking the model again, with at most 15 new entities
   for a report in one job (`NAME_MAX_NEW_PER_REPORT`). From then on
   each newly published report with names to settle gets one job by
   itself; for a report with more names than one job asks about, or
   more new entities than one job makes, run `names decide` now and
   then to settle the rest.

6. Watch: "Decided by a model" in the review queue, and the Entities
   page with the source "Model". An entity a model made resolves the
   same name in every later report, so read them.

**Undoing.** "Reopen" on a decided name puts it back to waiting, and
only an operator decides it from then on. "Delete" on an entity's page
removes an entity that ATT&CK does not maintain, with the choice of
rejecting its names so that it is not made again.

**Stopping.** Remove `NAME_AUTO_DECIDE=true`, then `docker compose up
-d api worker`; to stop asking as well, `NAME_DECISIONS_ENABLED=false` the
same way. A job the old worker had taken can finish with the old
setting. Nothing decided is taken back.

The names that are never an entity of their kind (an operator's "Never
a …") are listed and removed with `names rejected list` and `names
rejected remove`.

## 10. Not tried

None of these has been done yet. On a first deployment, do them in this
order and write down what happened.

1. The build on another host than the development machine, and behind
   a network that reaches the public registries only through mirrors:
   `docker compose --profile frontend --profile admin build`.
2. The restore of a dump on another host, and after it
   `deploy/upgrade.sh`: a first start, and a migration of a restored
   database through the `admin` service (section 3B).
3. HTTPS with a real certificate on a real name: `curl`, a browser
   opening `https://{host}/app/` and signing in with a key, `ltdb` with
   a reader key searching and fetching the lines a hit cites, and a
   Claude Code session with the skill answering one question.
4. The two-machine check of failed logins (section 8).
5. A second embedding model, on Bedrock or Azure for example: its ID as
   the model proxy reports it, its width, whether it takes
   `input_type`; then the backfill and the drop of the old model.
6. Chat models on another route than the one development used: put one
   report through every stage, and draft a few briefs, before the route
   is relied on.
7. The dumps in a place off the host, and one restore from there.

## 11. Where things are

| | |
|---|---|
| [README.md](../README.md) | What the application is, and the shortest way to a first start |
| `.env.example` | Every setting, with its default |
| [design.md](design.md) | Why it is built as it is |
| [known-limitations.md](known-limitations.md) | What is missing or limited |
| [api-tour.md](api-tour.md) | The API by example, and the `ltdb` client |
| [development.md](development.md) | Running from the source tree, tests |
| `deploy/` | The proxy's configuration and image, the upgrade, backup and restore scripts |
