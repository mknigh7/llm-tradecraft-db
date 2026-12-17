# Known limitations

What llm-tradecraft-db does not do, does poorly, or has not been tried
at, and what is planned. It has been built and used by one person on
one machine. The list is long because it is meant to be complete: read
"Deployment and scale" before deploying, and the section of a feature
before relying on it.

[design.md](design.md) says how each part is meant to work, and
[operations.md](operations.md) how to run it.

- [The service](#the-service)
- [The web frontend](#the-web-frontend)
- [Data the API does not serve yet](#data-the-api-does-not-serve-yet)
- [Roadmap](#roadmap)
- [Not planned](#not-planned)

## The service

### Deployment and scale

- **Used on a small corpus by one operator.** The system has run on one machine, over plain HTTP on loopback, with a few hundred reports and one person as operator. Search ranking, the quality score, the mapping prompt and multi-report briefs are not tuned on a larger corpus, and nothing is known about behavior with several concurrent operators.
- **HTTPS with a real host name is untried.** Serving a certificate and key from files (`SITE_ADDRESS`, `TLS_CERT_FILE`, `TLS_KEY_FILE`) was tried only with a throwaway authority and a made-up name on loopback. A real name, port 443 on a network, and a browser or `ltdb` over HTTPS are first done by whoever deploys. Name both files or neither: with a host name and no files, Caddy asks Let's Encrypt for a certificate. Port 80 is not published and `http://` is not redirected.
- **The client address behind the proxy is unverified.** Failed-login limiting assumes the API sees each client's own address. On one machine every client arrived from the Docker network's gateway address and shared one counter; whether a network deployment sees real client addresses was not tried. [operations.md](operations.md#failed-logins) has a two-machine check for it.
- **Build needs public registries.** The image build fetches from Docker Hub, `ghcr.io`, PyPI and npm. Only npm can be pointed elsewhere (`NPM_CONFIG_REGISTRY`); for the others a registry mirror or build proxy on the host, or images built elsewhere and loaded, is needed. Untried.
- **Few model routes are tried.** The chat models must support strict JSON schema output, and the figure model must accept images. Only an OpenRouter-style route was used; Bedrock and Azure routes for chat and embedding models have never been run. Some models (the DeepSeek aliases tried) refuse strict schema output and cannot be used.
- **Embedding vectors are fixed at 1,024 numbers.** A model that cannot return that width cannot be used. Only one embedding model has ever been registered; changing to a second one (`embeddings register`, `backfill`, `drop`) is built but was never run against a second real model. `EMBEDDING_INPUT_TYPE=false` is the workaround if the backend refuses `input_type`.
- **Between an embedding model change and the end of its backfill, reports are found by words only.** A search reads only the vectors of the model now in use. A report that reaches indexing between the alias change and `embeddings register` fails with `embedding_model_not_indexed` and has to be retried by hand. The backfill passes over a report it cannot lock, so it is run again until `embeddings list` shows none left; it spends one small embedding request per job to learn the model.
- **Backups are on the same host by default, and a failed dump is reported nowhere but the log.** The `backup` service writes to `./backups` unless `BACKUP_DIR` names a place off the host. It skips a dump when less than `BACKUP_MIN_FREE_MB` would stay free, guessing the size from the newest dump. Check `docker compose logs backup` or the date of the newest file as routine.
- **Restores are all or nothing.** A restore goes only into a database with no tables; nothing merges two databases and there is no export or import of single reports. A key revoked after the dump was made works again after a restore until it is revoked again.
- **An upgrade stops the service.** `deploy/upgrade.sh` stops the API, workers and scheduler while it dumps and migrates; the proxy answers 502 meanwhile. After a migration has gone through, the only way back is the dump taken just before it.
- **Workers are hardened containers, not sandboxes.** The worker parses documents from the internet in a child process with dropped capabilities and a read-only file system, but with no sandbox.
- **Lists and detail responses are unpaged in places.** Evidence, a report's text, a cluster's detail (evidence of every member) and a campaign's detail (every linked behavior) are each one response; `lines=` reads part of a text. An entity's linked reports stop at 50. Several frontend lists show only the newest 200 (or 50). Texts of many thousands of lines are untried in the pages.

### API and keys

- **Failed-login limiting can lock out clients that share an address.** Ten failed authentications from one address in five minutes make further bad keys from it answer 429; a valid key is still served. Once the address has also presented about a hundred more distinct, well-formed, rejected keys in the window, everything from it is refused, valid keys included, until the window ends. Behind a gateway or load balancer that hides client addresses, one misbehaving client can therefore block all.
- **Rate-limit and failure counters are in memory, per process.** They reset on restart and are not shared between API processes. Each key gets 300 requests a minute by default (`RATE_LIMIT_REQUESTS`, `RATE_LIMIT_WINDOW_SECONDS`).
- **The last operator key can be revoked through the API.** Recovery is on the host: `docker compose run --rm admin key create --name "recovery" --role operator`. There is no key management page beyond what the Keys API offers.
- **A reader can read a report that is confirmed but not yet `ready`.** Its text and figures are served before analysis has finished.
- **Repeated writes are not deduplicated, except report intake.** Only report submission honours an `Idempotency-Key`, and the web frontend does not send one. A retry (`POST /jobs/{id}/retry`), an ATT&CK import or another write repeated after a lost response is done twice; the same address or file submitted twice becomes two reports (each report's detail lists the other).
- **Retrying a failed drafting job is not checked against a draft in flight.** `POST /campaigns/{id}/briefs` refuses a second draft while one is queued or running; `POST /jobs/{id}/retry` does not, so two brief versions, each a paid model call, can result.
- **Uploads are held in memory.** The API holds an upload while storing it, up to 100 MiB each for two uploads at a time. An unsupported file type is not refused at upload; the ingest job fails it later (the frontend checks the first bytes itself).
- **No list of a report's earlier extractions.** `GET /reports/{id}/evidence?extraction=ID` serves an earlier published extraction, but no endpoint lists the IDs. Whether an extraction was published can be worked out only from the report's scoring jobs in the database.
- **Deletion is limited.** Reports, feeds, tags on a report or brief, entries of the never-an-entity list, and entities created locally can be deleted. Campaigns, briefs, clusters, tags themselves, ATT&CK releases and ATT&CK-maintained entities cannot; a tag no report carries stays listed.
- **Entities are created only from a mention.** There is no endpoint to create an entity directly, to merge two entities, or to remove an alias.
- **Brief actions cannot be written through the API.** Suggested actions reach a brief only through rows put in the `action` tables by hand.
- **Small list data the pages would use is not served.** Among them: several states in one `GET /reports` request, oldest-first ordering of `GET /mentions` and `GET /reports`, the ATT&CK ID on a mention's candidate, counts of entities by kind and of jobs by state in `GET /counts`, a report's count of published behaviors and its cluster's name in lists, superseded-link counts for campaigns, the time and sources of a drafting job, the number of reports a remap would queue, the report title on a job, and the configured `FEED_AUTO_CONFIRM_MIN_CONFIDENCE`. The pages make extra requests or show "200+" instead.
- **Logs can still contain exception text from libraries.** Exception text is kept out of the application's own log lines and the database libraries' logged exceptions, but values a library writes into its own messages, the server's logging and Python warnings are not covered.

### Job runner

- **No worker specialisation or priority.** Every worker takes every kind of job it has a handler for; a worker cannot be dedicated to some kinds and jobs have no priority, so a burst of feed polls or backfills competes with report analysis. More workers (`deploy/upgrade.sh --scale worker=N`) is the only lever.
- **Each job costs one to two seconds of start-up.** Every job runs in a fresh child process.
- **A hung database write can hold a job.** Writing a job's outcome has no client-side deadline; a database that accepts a statement and never answers holds it until the network gives up. If the database is unreachable, the worker gives up after five tries and the job waits to be reclaimed.
- **A killed job records no run metadata for that attempt**, so its tokens and timings are lost.
- **Processes a job leaves behind are killed only when the supervisor stops the job**, not when the job ends by itself.
- **The Jobs list fills with feed polls.** With feed intake on, polls fill the newest 200 jobs within hours; the Kind filter, the state filter or the report's own page finds an older job.

### Ingestion and conversion

- **Scanned PDFs are not converted.** A PDF with no text layer fails as `conversion_empty`; there is no OCR.
- **Pages that need JavaScript convert to little or nothing** and fail as `conversion_empty`. Workaround: print the page to PDF and upload it. A browser print made before images loaded yields a PDF with captions and no pictures, and nothing warns of it; the operator sees it when selecting figures.
- **Some sites refuse non-browser clients.** Such a submission fails as `fetch_status`; upload the document instead.
- **PDF conversion depends on `reportpdf`, our own library.** Known weak spots: tables without ruling, vector diagrams, heading levels in some documents. With the current version a figure of two pictures joined by a thin drawn line under one caption is captured as two figures, the caption on the second only. The operator's review of the converted text is the backstop.
- **The HTML converter drops image captions (`figcaption`).**
- **Figure capture has blind spots.** An image reference inside an indented code block is captured as a figure (only fenced blocks and code spans count as code); a reference-style image (`![caption][label]`) is not captured. Capture was never run against live image hosts in the automated tests.
- **Figures cannot be added by hand, and a capture that succeeded cannot be run again.**
- **A figure's description is redone, not edited.** `ltdb op report redescribe` asks the figure model again for one figure of a `ready` report; no one can write a description by hand, and the earlier description is not kept. The evidence is not extracted again: a behavior or a detail drawn from the old description stays until `ltdb op report analyze`. Nor is the report scored again: a figure described for the first time this way leaves the quality score as it was, which counted the figure as undescribed, until the report is analyzed again.
- **Figure decisions are one request each**; there is no batch decision.

### Model stages

- **Providers can refuse or filter requests.** A provider's safeguards can decline an extraction, mapping or drafting request on this subject matter. The worker retries a refused request once by itself; after two refusals in a row the job fails and an operator retries it by hand. Without an account verified for security work, some routes block every drafting request.
- **Re-extraction discards operator work.** Extracting a report again makes new behaviors; verification marks, procedure links and campaign links stay with the old ones and are not carried over. Settle the extraction prompt before verifying or linking in number. Re-running mapping keeps the behaviors and loses the review flags on the report's mappings, those still to check and those cleared.
- **Whose a behavior is, is a model's reading.** The attribution stage (`attribution-1`) says which of a report's names each behavior belongs to. The prompt was checked only against a stand-in model in tests: it has not been run on a real report, so how often it gives a compared actor a behavior, or leaves the subject of a report without its behaviors, is not known. An operator cannot correct a pair; the stage can only be run again, which replaces them all. Nothing records which actor a report is about beyond the behaviors given to it.
- **Reports published before attribution are matched by name until it has been run on them.** `llm-tradecraft-admin attribution queue` runs it, one paid request for each report; until then such a report is returned for every actor and tool it names, and its behaviors say nothing of whose they are. A report an operator linked to an entity by hand is always matched by that link.
- **Attribution is one request for the whole report.** A report with very many behaviors and names is sent in one piece and can fail as too long where extraction did not; a behavior is given at most twelve names. A behavior belongs to names, not to pairs of them: nothing says that this actor used that tool.
- **A run over published evidence can leave a failed re-extraction behind.** When a report's new extraction failed at a stage, the report stays `ready`; an attribution or a mapping then asked for on its published evidence becomes the report's newest job, and the failed one can no longer be retried. Extract the report again instead. The admin commands pass such a report over; the two endpoints do not check.
- **The evidence can show the pairs of a newer run than it names** when an attribution run is stored between its two reads. Downgrading the database below migration 0018 while an attribution job is queued in a new report's chain leaves that report without a job to continue it.
- **`attribution queue --again --limit N` takes the same oldest reports each time**: nothing remembers where a bounded run over reports that have a run left off. A report whose attribution failed is passed over by the bulk command only while that failure is its newest job: after a later job of the report, such as a name decision, it is queued again. Use `--again` with `--report`, or without a limit.
- **Who a report says was attacked is a model's reading.** The targeting stage (`targeting-2`) gives a report's victim sectors, countries and regions. `targeting-1` was tried on 15 reports, once each, on one model: about one target in nine was wrong or doubtful (a recalled campaign's victims, organizations only exposed, an actor given on a possible link), and `targeting-2` names those cases. How many targets a report's reading misses was looked for by keyword only. Read the cited lines.
- **Targets are from fixed lists.** A kind of victim that fits no STIX sector (a law firm, a casino, a religious body) is left out, and the lists have no `Middle East`: the prompt has it given as `western-asia`, which leaves out Iran and Egypt. `worldwide` and alliances such as NATO are no region. The report's own words are kept beside the value.
- **Reports published before targeting have no targets until it has been run on them.** `llm-tradecraft-admin targeting queue` runs it, one paid request for each report. A report that was past attribution in its chain when the stage was installed is published without them; the same command finds it afterwards.
- **A target belongs to actors, not to behaviors or tools.** A report that describes two intrusions of one actor, against a bank and against a ministry, gives the actor both and says of no behavior which victim it was done to. A target the report gives to no actor is the report's alone. A behavior and a tool are shown their actor's targets by derivation, so each of that actor's behaviors lists both the bank and the ministry.
- **Targeting is one request for the whole report** and keeps at most 60 statements; a report that lists more countries loses the rest. A new run replaces the last one's targets, and nothing an operator could set on a target exists, so there is no way to correct one but to run it again.
- **A targeting run shares attribution's gaps over published evidence.** Asked for on a report whose new extraction failed at a stage, it becomes the report's newest job and that failed job can no longer be retried. The evidence can show targets without their actors when a run is stored between its reads; read it again. Downgrading the database below migration 0021 while a targeting job is queued or failed in a new report's chain leaves that report without a job to retry.
- **A brief draft is given the names of its behaviors, not which behavior each belongs to.** The drafting prompt is unchanged.
- **Mappings made before `mapping-2` are generous.** About a quarter of them are `inferred`, mostly with low confidence: implied resource development, Native API, Ingress Tool Transfer. `mapping-2` asks only for techniques a behavior shows and drops a mapping inferred with low confidence (1.8 techniques a behavior against 2.5 in a trial on six reports). A report mapped earlier keeps its mappings until its mapping is run again (`POST /reports/{id}/mappings`), which loses the review flags on its mappings. The new prompt leaves about one behavior in nine with no technique (214 of 1,973 when the development corpus was mapped again, against under 50 before): mostly details of how a malware works inside, but some that have a technique, such as a wiper's note or a staging directory. It can also miss a technique the old one gave. A behavior keeps the first eight techniques an answer gives it; the trial's most was six.
- **The quality score's weights and limits are a first guess**, as is the default search threshold derived from it.
- **A report longer than 600,000 numbered characters is not extracted** (`extraction_max_input_characters`).
- **The extraction prompt is lightly tested.** `extraction-3` was tried on six reports, once each, on one model. It still returns some code libraries as tools (about a third as many rejected names as before), and one run did not return a web shell an earlier run had named. Whether it still misses a technique a report leads with was looked at in two reports only. Reports extracted under `extraction-1` or `extraction-2` keep their names, among them ordinary software, runtimes and libraries taken as tools, until they are extracted again, which discards operator work (above).
- **Figures marked irrelevant get no description**, so a command shown only in such a picture is in no searchable text. Figure text and technical details are searched by full text only; they get no embeddings.
- **A transient failure during figure enrichment describes every figure again on the retry.**
- **Prompt caching is not used**, so repeated prompts are paid for in full.
- **Long extractions need a model that finishes them.** Models that reason at length were cut off at the output limit or timed out on a 325-line report.

### Search

- **No cut-off and no paging.** A query ranks every report the filters allow; poor matches are not excluded, only the limit (50 at most) cuts them off, and there is no further page. Each hit says how much of the query it holds in words (`words`, `query_words` in the client): `all` for every word in one passage, `some`, or `none`. Only `all` is a firm mark. `some` can be one word such as `task`, used in another sense, and a word that English text search drops (`the`, `at`, `can`) counts in no passage unless it is written in capitals (`AT`, `CAN bus`), so a ranked search for `at` in lower case does not find the command `at 23:00` by its words (`--exact` does), and a query typed all in capitals keeps its common words; `none` does not say how far the report is from the query. Use `--exact` for a literal string.
- **A search that coincides with a report's new extraction can mix the two.** The ranked passages, their snippets and a hit's `words` are read one after another; if a new extraction of a report is published between those reads, the hit can show a passage of the old evidence beside a `words` of the new. Search again.
- **Ranking uses a sample of passages.** Each list stops after 51 distinct reports. When a batch of 500 passages fills up first, the next batch looks for other reports. Further passages of a report already represented in that list cannot improve its score.
- **Titles are not searched by `POST /search`.** The report list has a title-or-publisher filter (`q` on `GET /reports`) instead.
- **Exact matching follows how the text was parsed.** `--exact` requires all words in one unit (a section, a behavior, a technical detail, a figure, a name), not adjacent. A name with an extension is indexed with its stem as well, so `schtasks` finds `schtasks.exe`; `schtasks.exe` finds only that form. The stems are indexed after the text, side by side, so a match by one ranks below the same words written out, and two stems from far apart in a section rank as if they were together (`certutil bitsadmin` can put a section with `certutil.exe` and, later, `bitsadmin.exe` above one that writes `certutil then launched bitsadmin`). A section's passage marks a name by the word with a dot after it, so a name in a path (`/tmp/chisel.bin`, one token) is not marked and the passage can be the section's start; and a stem is taken from any name, a domain's (`evil.com` gives `evil`) included, but not from an e-mail address's domain or a name with a dot before or after it (`agent.exe.config`). Common English words in the query are not required, and a query of such words alone finds nothing without saying why.
- **A hit lists every technique of its report**, which can be a third of the hit's size.
- **A passage is shown to its first 500 characters.** A long script or section can match on a word past that point, so the hit's `matched` does not show it; read the cited lines before setting the hit aside.
- **A report with no publication date is dated by its ingestion.** `--from` and `--to` (in `search` and `technique-counts`) then pick it by the day it was added, so an old report imported this month counts as this month's.
- **Reports published before a model was registered are found by words only** until a backfill has covered them (`POST /embeddings/backfills` or `admin embeddings backfill`). The backfill never removes vectors of a model no longer used; `embeddings drop` does.

- **Technique counts are of reports, unweighted.** `POST /search/techniques` (`ltdb technique-counts`) counts each report once per technique. Several publishers' reports of one intrusion count as several unless an operator clustered them (`activities`), and a publisher that writes often weighs more. Nothing is weighted by quality, confidence or age, an `inferred` mapping counts as a `supported` one, and there is no trend over time: two periods are two requests.
- **A count cannot be narrowed by a query.** The count takes filters only.
- **A count of techniques by sector or location is co-occurrence in a report.** `technique-counts --sector X` counts every technique of the reports that state X as a target, also those of an actor the report says attacked somebody else. No count gives the techniques used against a sector. The nearest is a behavior's `targets` in a report's evidence, which are its actor's targets: the report says the actor attacked them, not that the behavior was used on each.
- **A search by sector or location lists all of a report's actors.** `search --sector X` finds the reports that state X; a hit's `actors` are every actor with a behavior in the report. Which of them the report says attacked X is in its evidence (`targets`), and `target-counts --actor` counts by it.
- **`actors` means two things.** In a search and in the count of techniques it picks reports with a behavior of the actor; in the count of targets it picks and counts the targets a report gives to the actor. An actor whose name was not resolved to an entity is found by neither.
- **A tool's targets are two steps from the report.** They are the targets of the actors of the behaviors done with it. A report on one actor that used a tool against one of its three victims gives the tool all three.
- **Targets vary between runs and are counted as stated.** The same victim was given another sector on a second run of the same prompt (a police force as local government, then as emergency services), so a count by sector moves with it. A report that states only a country adds nothing to its region unless `rollup` is asked for, and one that states only a region is not found by a country in it.
- **A count reads every mapping of the picked reports in one request** and adds them up in the API process. This has been run on about a hundred reports, not on thousands.
- **There is no page for technique counts** in the frontend.

- **A name filter needs a behavior of the name.** `actors` and `tools` find a report only when a behavior of it was given to that name, so a report that discusses an actor without a behavior of it is found only with `mentions: true` (`ltdb search --mentions`). The search page has no control for it and always searches by behaviors; an empty result there does not say that reports name the actor.

### Briefs and campaigns

- **A step's citations show what was copied, not that the prose is right.** Since `brief-2` a step says where the words it quoted of each behavior stand, and which code in its procedure none of its behaviors holds. A quote that is found proves those words are in the behavior, not that the step describes them faithfully; a behavior the step quotes nowhere, and unsourced code, are marked and not refused. Only code written between backticks is looked up, so a path the model wrote as plain text is not checked. A brief is still a draft to be checked against its reports.
- **`brief-2` has been run with a real model once.** One draft from one report (6 behaviors) had every quote found word for word. How often that holds for other reports, and how much of a procedure is reported as not found because the model completed a command, is not known. Briefs drafted before it have no step citations and are not drafted again by themselves.
- **Code carried over from another step is not a warning.** Code that a step's own behaviors do not hold and another step's does is listed as carried over, wherever that other step stands in the brief and whatever the step does with it. A brief drafted with `brief-2` before 2026-12-08 lists such code as not found.
- **Part of a path counts as found.** Code in a procedure is found when it stands in a behavior as whole words, so a folder of a longer path, or a file name without its folder, is not reported as changed.
- **Code and quotes are compared without regard to case**, so a path whose capitals the model changed is not reported. A range of the request's behavior numbers in the prose (`B1-B3`) is not rewritten, or is rewritten end by end.
- **Code wrapped over two lines inside one pair of backticks is not looked up**, and a quote that mixes lines with and without the request's margin, or that holds the text ` [cut]`, is not found.
- **A quote found in a technical detail, the statement or a procedure does not say which one.** The page and the export name the kind of place only.
- **The indicator rule is a set of patterns.** A domain with an ending not on its list, or written with an upper-case ending, passes; a bare file name such as `a.com` is refused. A draft that breaks the rule is retried.
- **Multi-report briefs are barely tried.** Almost all drafting was from a single report.
- **A brief whose source report was deleted keeps its steps, and the line numbers its steps quoted, but nothing to read them in:** the behaviors and their citations are gone with the report. A brief drafted while a name is being reopened can read that name twice, as the entity and as written.

### ATT&CK loading and upgrades

- **No detection text or data sources for ATT&CK 18 and later.** Those releases moved detection into detection strategy objects, which the loader does not read.
- **ATT&CK campaigns are not loaded**; there is no entity kind for them.
- **Seeded tools have no tool kind** (open source, commercial, custom, LOLBin); ATT&CK does not carry it and an operator sets it.
- **The admin command's import records no job row**; an import queued through the API does.
- **A rename that collides is not resolved.** An ATT&CK rename onto a name another entity still holds (including two entities swapping names) is refused and reported, and importing again does not fix it; an operator renames or removes the alias by hand. It has not occurred between releases 16.1 and 20.1.
- **A remap follows only the release's own links.** A technique split in two, or changed in meaning under the same ID, is carried over unflagged; only a new model mapping looks at the behavior again.
- **A remap is one long request on a large corpus.** It locks and queues report by report, and a report it found busy has to be asked for again.
- **An ATT&CK import does not resolve names already waiting** in the review queue.
- **A sub-technique's parent is checked by the loader, not by the database schema.**

### Feed intake

- **Off by default, and automatic by default once on.** Nothing is polled until `FEEDS_ENABLED=true`. With it on, `FEED_AUTO_CONFIRM` defaults to `true`: an article judged in scope with high confidence, from a primary feed with `auto_confirm`, is analysed with no person reading it. Start with `FEED_AUTO_CONFIRM=false`.
- **Aggregator summaries are not followed to their primary source.** A summary that is in scope waits in review; the vendor's original becomes a report only if a polled feed lists it or an operator submits it.
- **Duplicates are shown, not always prevented.** A feed item whose article is already a report becomes a duplicate of it. But a URL submitted through the API is not refused because another report has the address, and two rejected items whose different links lead to one article, each submitted by hand, become two reports. Address normalization does not decode percent-escapes, so two spellings of one address count as two. When two reports match an item, the older is taken, which can be wrong for an address that redirects to different articles over time.
- **The daily triage budget can starve old items.** New items are handed out newest first; while more arrive each day than `FEED_TRIAGE_DAILY_LIMIT` (50), the oldest and undated ones wait, and a `new` item cannot be pushed by an operator. Raising the limit clears the backlog. Importing the full seed list queues about a week of triage at the default.
- **Every poll downloads the whole feed.** There is no conditional GET. A feed larger than `FEED_MAX_BYTES` (5 MiB) is refused, as is one that is not well-formed XML (`feed_invalid`) or uses an undeclared HTML entity. Parsing takes about 30 times the feed's size in memory for a moment.
- **The scheduler is a shell loop** that runs the tick every five minutes; no other schedule can be set. A setting that cannot be read makes every tick end with a traceback in its log.
- **Stopping intake does not stop queued work.** With the scheduler stopped, triage jobs already queued still run and can still confirm reports; set `FEED_AUTO_CONFIRM=false` and recreate the worker to prevent that. A restarted container keeps its old environment: recreate it with `docker compose up -d`.
- **Feeds cannot be renamed, and address or kind change only through `feeds import`**, which matches by name; an entry with a new name and a stored address fails the import, and the import depends on entry order when a URL moves between feeds. A feed whose URL changes keeps its poll history, so the first poll of the new address takes the per-poll limit, not the backfill limit.
- **A deleted feed leaves traces.** Its queued triage jobs hold their in-flight places until run and count against the day's budget for 24 hours. A report from it keeps `review_mode` but loses its `intake` block, and a triage job's `feed_item_id` then names an item that is gone.
- **Some items cannot be moved on.** An item whose report was deleted stays `ingested` or `duplicate` with no report; submit the address by hand if it is wanted.
- **A retriage applies the feed's policy like a first triage**, automatic confirmation included. It keeps to `FEED_TRIAGE_MAX_IN_FLIGHT` but not to the daily limit, and it is not held back by `FEEDS_ENABLED=false`.
- **Feed checks bound the transfer, not the DNS lookup.** `POST /feeds/check` limits the transfer to 20 seconds; `FEED_CHECK_CONCURRENCY` bounds how many checks can wait.
- **No response names who confirmed a report's text**, and the report pages do not yet show that a report was confirmed automatically, the verdict beside a draft in review, or a way on from a failed triage job (use `POST /feed-items/{id}/retriage` or `feeds retriage`).
- **An RSS `description` is read as HTML**, so plain text holding a literal `<tag>` loses the text from the tag on.
- **Many publishers have no usable feed.** The seed list (`deploy/feeds.toml`) omits sources whose feed is missing, empty, over the size limit or refuses automated clients; their reports have to be submitted by hand.

### Names decided by a model

- **Off by default, behind two switches.** `NAME_DECISIONS_ENABLED` has a model asked and stores its answer as a suggestion; `NAME_AUTO_DECIDE` applies the answers the model was sure of, and does nothing without the first. `MODEL_NAMES` does not follow `MODEL_TRIAGE`: with an alias the model proxy lacks, every name job fails with `model_rejected`.
- **One wrong "new entity" answer spreads.** The entity's alias resolves the same name in every report until the entity is deleted. Deleting it with `reopen` has the model asked again, and under the same policy it may answer the same; delete with `remember` to stop that. Entities made by a model should be read by a person.
- **A model's own rejection is not remembered.** It applies to that mention only; the same name in the next report is asked about again (a paid request each time). An operator's "Never a ..." is remembered.
- **Large reports need the command run again.** A job asks about at most `NAME_MAX_PER_JOB` (40) names and makes at most `NAME_MAX_NEW_PER_REPORT` (15) entities, stops asking after 600 seconds, and queues no follower. A newly published report gets at most one job by itself, so a report over either limit keeps some names waiting until `admin names decide` is run, and repeated until it prints nothing queued and nothing busy.
- **A name the model declined to answer is not asked again under the same policy**; an operator decides it. Changing the policy has every waiting name asked again.
- **A failed name job is its report's latest job** until retried or superseded; the report stays `ready` and is not listed under "Failed". While a name job is queued or running, a re-extraction, mapping rerun or remap of its report is refused. Reports whose latest job is a failed stage are passed over until that stage is retried.
- **Decisions carry over only by exact name.** A decision reaches other waiting mentions only where they write exactly a name of the entity decided on, and a report locked at that moment is passed over until its next name job or the next decision.
- **The never-an-entity list is per kind.** Making malware of a name listed for tools leaves the tools entry, and the next tool of that spelling is rejected (remove it with `ltdb op rejected-name remove`). An ATT&CK import that brings a listed name as an alias leaves a dead entry. The list has no page; it is kept through the CLI.
- **A reopened name is left to operators for good.** It is never asked about again, the list does not reject it, and its candidates are not recomputed when an entity later gets the name, so the page can offer choices the service refuses.
- **No second model, no entity merge, no alias removal.** Unsure answers go to an operator; two entities for one thing cannot be merged.
- **A write can commit and its response still fail (500)** in the milliseconds between commit and read-back, for example an alias added while another request deletes the entity. The write stands; read the state again.
- **Token usage of a request that ended without an answer is not recorded** in the job's run metadata.
- **Very long cited lines can be cut around the wrong place.** Of a line over 2,500 characters in a script written without spaces, the excerpt sent to the model may centre on another word containing the name.

### Client and skill

- **The client is installed from a checkout** (`uv tool install ./cli`); it is not published to a package index.
- **No command downloads a report's original file, and none waits for a job to finish.**
- **Evidence across reports takes one command per report.** The commands of a technique across reports need one `evidence` call for each report `technique-reports` lists; several `--lines` ranges are several requests.
- **`evidence --q` keeps every technical detail of a behavior that has the text**, so a common word returns many. Nothing groups a report's behaviors by tactic.
- **A list's answer does not say it was cut off.** The API's list endpoints return a bare array. When a page is as long as its limit, the client asks for one row more and, if there is one, writes a note to the error output with the `--before` or `--after` of the next page; the output itself stays the array. `op keys` (100 by default, its own shape) and `op feed-items` (paged by offset) give no note.
- **Text output is a plain indented listing for most commands**, and the compact output does not describe its own keys.
- **`--full` names a search's passages differently.** The compact `--json` gives a hit's passages as `matched`, each with one `cite`; `--full` gives the API's `snippets`, with the place in separate fields. The skill names the compact keys only.
- **`known` reads aliases.** An entity whose own name has no alias row would not be reported as known by that name (every creation path gives it one).
- **The skill was tried on a handful of checkable questions**, by sessions on the model that wrote it. It tells the model to go by each behavior's `actors` and `tools`, and to check them against the cited lines; that advice has not been tried by a session since behaviors were attributed.

## The web frontend

### Every page

- **Lists are not paged.** Most lists show the newest 200 rows (some 50)
  and have no pager: campaigns, clusters, entities of a kind, jobs, the
  review queue's reports, briefs by tag, a feed's articles. Only the
  Reports inventory pages ("Older reports", "Newest reports") and the
  review queue's names ("Show N more names"). An older row is reached by
  a search or filter where the page has one, or through the API, whose
  lists take `before` and `limit`.
- **Changes made elsewhere arrive late.** A page reads again when its tab
  is seen again, after its own writes, and while it follows a job. A
  change made by another client or in another tab (a link, an alias, a
  tag, a job queued) shows only then, or as the service's refusal of the
  next write.
- **A write whose answer is lost is not sent again.** The pages send no
  `Idempotency-Key` and never repeat a write. After "No connection to the
  service" the page does not know whether the write was stored; a second
  press can make a second report, a second drafting job or a second
  retried job. Reading the list again (or "Added recently" on Add a
  report) shows which happened.
- **A write that is never answered blocks its button** until the browser
  gives the request up; a reload ends it. On a report's page a dialog
  closed and opened again during that time offers its button again, so a
  second press sends a second request.
- **Writes made of several requests can stop half-way.** "Link N
  reports", "Link N behaviors", a behavior's replacement, "Create and
  link" of a procedure and "Confirm and freeze" with unsaved text are two
  or more requests. What was stored before a failure stays stored, and
  the page shows it with the service's message.
- **The keyboard focus can be lost** when a list read again takes away
  the row or control that had it (a filter's answer on Reports, a link
  changed elsewhere on a campaign, controls withdrawn on Select figures).
- **Not everything open is in the address.** A reload or Back closes the
  technique panel of a report, the figure viewer of Select figures and a
  campaign's dialogs, and resets "Citations hidden", "Hide behaviors" and
  "Show only superseded".
- **An answer the API document does not describe breaks the page.** The
  pages trust the generated types: a report state or another closed
  value the frontend has no words for, or a malformed answer, ends in
  "Unexpected Application Error". After the API changes, the types are
  generated again and the checks fail until the new value has words.
- **Service settings are not reflected.** The pages state the service's
  defaults: the search quality threshold ("0.30 · the default"), the
  100 MiB upload limit, and the confidence an automatic confirmation
  needs. A deployment that sets them otherwise still reads the default
  on those pages (the search result itself names the threshold used).
- **Two time zones.** Jobs and ATT&CK releases write times in UTC and say
  so; every other page uses the browser's zone. A brief's exported file
  carries the UTC day, the brief's page the local one, so they can
  differ near midnight UTC.
- **Nothing can be deleted but a report, a feed, a tag's link and an
  operator- or model-made entity.** There is no delete for a campaign
  (set its status to cancelled), a brief, a cluster, an ATT&CK release, a
  tag or a procedure, in the frontend or the API.

### Reports and search

- **Search returns at most 50 reports and no total.** A search lists the
  ten best reports, "Show up to 50" the best fifty; there is no paging
  and no count of all matches, only whether more match. Narrow the query
  or the filters.
- **What is searched.** Sections, behaviors, technical details, relevant
  figures and entity names of reports with published evidence. Report
  titles and procedures are not searched; find a report by title or
  publisher with the field over the Reports inventory.
- **A hit does not say how much of the query it holds.** The service
  marks each hit `all`, `some` or `none` by the query's words; the page
  does not show the mark. Read the passages, or search with every word
  required through the API (`all_words`).
- **A hit does not list its ATT&CK IDs.** The service returns up to 50
  for a hit; the page shows passages, counts and chips only. Open the
  report, or read the search answer through the API.
- **A technique in a shared address shows its ID only** until a search in
  the technique picker names it.
- **The cluster filter lists the newest 200 clusters with no find
  field.** The tag filter lists the tags in use among the newest 50;
  an older tag is found by typing its key. A tag key is matched whole,
  not in part.
- **Publisher and platform filters compare whole values.** They are
  picked from the values in the corpus; platform takes several, and a
  report must have all of them. Several values of any filter all have to
  match (two techniques find reports with both). A filter takes 20
  values at most.
- **A date range typed into the address the wrong way round** (`from`
  after `to`) is sent as it is and finds nothing; the picker refuses it
  only when it is set there.
- **Text typed in the search box and not searched for is dropped** when a
  filter is changed or Back is pressed.
- **Returning to the tab searches again**, which embeds the query again
  (one model call for each return).
- **"Show up to 50" loses the reader's place.** The list empties while
  the new answer is read, and the page is back at its heading.
- **A filter picker that cannot read its list says so in the list only**,
  without the notice at the top of the page or a countdown; it tries
  again by itself.
- **The "failed" card does not name the stage that stopped.** It reads "A
  stage stopped; retry or inspect."; the review queue and the report say
  which stage.
- **Reports confirmed automatically are not marked or filterable.** No
  page shows a report's review mode or lists the reports no operator
  read. `GET /reports?review_mode=automatic` lists them; a feed's page
  marks its own articles' reports.
- **Date fields are the browser's own**, so their calendar and keyboard
  stops differ between browsers.

### A report

- **Older extractions cannot be opened on the page.** After "Re-run extraction" only
  the published evidence is shown; a link to a behavior of an older
  extraction says it is not in the published evidence. The API serves an
  earlier published extraction by ID (`?extraction=`), but nothing lists
  the IDs.
- **No history of mapping runs.** Earlier runs are kept in the database
  and no endpoint or page lists them.
- **The technique panel is short.** It shows the release, tactics (as
  ATT&CK's data names them, such as `defense-evasion`), platforms,
  status, description and the newest ten reports mapped to the technique,
  with no total. It does not show the parent, the sub-techniques, the
  detection text, the data sources or a link to ATT&CK, which
  `GET /techniques/{id}` returns.
- **"+ N more" techniques in the details panel cannot be opened.** Every
  technique is on its behavior's card.
- **Campaigns and duplicates are cut at 50** without a line saying that
  there are more. The cluster's number of reports is missing when the
  cluster is not among the newest 200.
- **"same content as report N" is said of both kinds of duplicate.** The
  list also holds reports whose content came from the same address with
  other bytes; the API says which (`same_content`, `same_url`), the page
  does not.
- **Nothing of feed intake is on the report's page.** A report made from
  a feed does not name its feed, the triage model's verdict or whether it
  was confirmed automatically. `GET /reports/{id}` has `review_mode` and
  `intake`; the feed's page shows the verdict on its article.
- **A merged mapping names one predecessor** ("merged from T1059.006 and
  another mapping"); only one is recorded.
- **Nobody is named.** The page does not say who overrode a score, who
  marked a mapping as checked or who verified a behavior; after "Mark as
  checked" the note is simply gone.
- **Procedures.** The dialog lists the procedures of the techniques the
  behavior is mapped to; a behavior with no mapping gets no "New
  procedure" form, and a technique is not searched for by name there. A
  procedure's line does not say how many behaviors it is linked to. When
  "Create and link" stores the procedure and the link is refused, the
  procedure stays, unlinked.
- **A single behavior cannot be linked to a campaign from the report.**
  "Link to campaign" links the report; behaviors are chosen on the
  campaign's page.
- **The campaigns dialog lists the newest 200 campaigns with no search**,
  and "Change cluster" the newest 200 clusters. A new campaign or cluster
  is made on its own page.
- **Figure relevance cannot be changed on a ready report.** It is decided
  once, in Select figures. Behaviors and figures cannot be tagged; only
  reports and briefs can.
- **A behavior named in the address but hidden by the filter** opens in
  its panel while its card is not on the page.
- **"Copy enriched Markdown" can be refused by the browser** when the
  text takes more than about five seconds to arrive; choose the item
  again. "Download original" was tried with small files only.
- **"Delete this report?" does not count everything.** It names the
  number of published behaviors and says "the figures, every extraction"
  and, for 50 linked campaigns, "its campaigns", since the report's
  answer has no other counts.
- **The override field is the browser's number field**: "0,5" is
  refused, and its arrows differ between browsers.
- **Tags.** The form turns a key into lower case as it is typed; values
  are sent as typed, so `sector:Finance` and `sector:finance` are two
  tags.
- **Full text.** The first 300 lines are drawn, then the whole text at
  once; a text of many thousands of lines was not tried. An outline entry
  opened in a new tab shows the text from its top. The card of a cited
  line can cover the last lines at the right edge of a narrow window.
- **Figures.** Each figure's description is its own request, made as the
  figure comes near the window. Four pictures load at a time; one the
  service never answers holds one of the four places, and after a
  failure that may pass every picture waits, not only the one that
  failed. A Figures tab with a hundred large pictures holds them all in
  memory once scrolled through.
- **Two rare silent states.** When a later read of the evidence or of
  the figure list is refused for good (the report was deleted by someone
  else in that moment), what was shown stays with no message until the
  report itself is read again.

### Add a report

- **The file type rule is in two places.** The service takes any bytes
  and its ingest job fails a file that is neither a PDF nor text, so the
  page checks the first bytes itself by the same rule. If the two rules
  drift, a file can be let through that the job fails, or refused that it
  would take.
- **No upload progress.** The browser reads the file whole into the
  request; "Add report" stays unpressable until the service answers.
- **An upload takes no source link**, only the optional title, publisher
  and date.
- **No duplicate warning at intake.** Duplicates are found at the end of
  the pipeline and listed in the report's details panel.
- **Ctrl-click on "Cancel"** opens the list in another tab, and the first
  tab then no longer asks before unsaved text is left (the same on Add a
  feed).

### Review queue

- **Names are listed newest first**; press "Show N more names" to the end
  for the oldest. The reports are shown oldest first, but only among the
  newest 200 of each state: with more waiting, the oldest are not listed
  until newer ones are dealt with. The same 200 limit the "1 of 4" place
  on Confirm text and Select figures.
- **"waiting 4 d" is counted from the report's last change**, which also
  moves when its details are edited.
- **Only "Text to confirm" has tick boxes.** Several drafts can be
  confirmed or rejected at once; figures are selected, names resolved and
  failed jobs retried one at a time. A long run stops when the key
  reaches its limit of 300 requests a minute: the notice says how long
  to wait, the reports left stay selected, and pressing the button
  again sends the rest.
- **A run of several drafts is fixed once it starts.** A report that
  another operator confirms while the run is under way is still deleted
  by a "Reject…" that reaches it: the service deletes a report in any
  state. A run stops when the queue is left for another page, not when
  only its filter is changed. With more than 200 drafts waiting, a
  ticked report that drops out of the list and comes back is ticked
  again.
- **A candidate is named without its ATT&CK ID** ("Candidate: Volt
  Typhoon, …"); the name and the kind identify it.
- **A model's suggested entity may lack its kind.** "Is …" says "a
  malware" or "a tool" only when the entity is also one of the queue's
  candidates, although a tool and a malware family can share a name.
- **"Decided by a model" has no number**, unlike the filters of what
  waits, and is an operator's view like the rest of the queue.
- **A reopened name can be offered choices the service refuses.** When an
  entity got that name after the reopening, "New …" and "Never …" are
  still offered and the operator reads the service's refusal.
- **"Reopen" is in the queue only.** A decided name cannot be reopened
  from the entity's page or the report's page.
- **No page for the names that are never an entity.** A name gets on the
  list with "Never a …" in the queue or with a deletion on Entities;
  taking one off is done with `GET /rejected-names` and
  `DELETE /rejected-names/{id}`, or `llm-tradecraft-admin names rejected
  list|remove`.
- **How two written forms differ is the page's own comparison**
  ("spacing", "punctuation"); for scripts it does not know it says "a
  similar name".
- **Decided names and retried reports stay on the page** as they were
  when decided, until a reload; they are not counted in "Show N more
  names". A report retried elsewhere keeps "Retry" for up to 30 seconds.
- **A stale "Create …" form (rare).** After the service refused a new
  entity because the name was decided elsewhere, the form can keep its
  button when newer names arrived in between; a further press is refused
  again.

### Confirm text

- **The original cannot be viewed in the browser.** It is a download
  only; the comparison pane is the converter's output. There is no
  page-by-page view of a PDF and no "show changes" against the
  conversion.
- **No verdict panel.** For a report a feed made, the page names the feed
  under the title and nothing else of the triage model's verdict; the
  feed's page shows it on the article, and `GET /reports/{id}` has it
  (`intake`) for an operator's key.
- **The Preview alone does not say when the conversion cannot be read**;
  that is said in the converter's pane once the editor is open.
- **The preview of a long text stalls typing.** It is drawn again a
  quarter of a second after the last key, in one go; with thousands of
  lines the page does not answer for that moment. Tried with 5,000
  lines, not with the service's limit of 50,000.
- **Find.** The match is selected in the text area, and a browser paints
  that selection only once the text area has the focus (Tab from the find
  field). A match far to the right in a long line comes into view only
  with the caret.
- **A draft saved elsewhere is learned of on save or confirm**, as the
  service's conflict, with "Load the saved draft"; the draft is never
  read again by itself, so that it cannot replace text being edited.
  There is no autosave.
- **A draft confirmed by another operator can still be deleted with
  "Reject report…"** for up to 30 seconds, until the page reads the
  report again; the service deletes a report in any state.
- **A draft that starts with "# …"** gives the page a second first-level
  heading, in the preview.

### Select figures

- **No bulk decision.** Each figure is kept or dropped by itself (a
  decision in the viewer goes on to the next figure). A report has at
  most 100 figures.
- **Only very small images are suggested for dropping** (under 64
  pixels); no model suggests relevance before the selection, and
  descriptions and transcriptions exist only after it.
- **The selection cannot be changed after it is confirmed**, and Select
  figures has no "Reject report…"; delete the report from its own page.
- **A decision shows when the service has stored it.** On a slow
  connection the two buttons are dimmed until then, with no word. Every
  stored decision is followed by a read of the whole list.
- **After a reload the page cannot say what was suggested** for a figure
  an operator decided, or whose decision it was.
- **Two operators on one report.** The last write stands, and each page
  shows its own answer until it reads the list again. After any conflict
  the page withdraws its controls until the report is read again.
- **A refused decision whose figure has left the list is said nowhere.**
- **Without a key, opening a figure in the viewer opens the key dialog**
  over it.
- **Skipped references.** The page has words for the twelve reasons the
  service gives today and shows any other as it is written.

### Campaigns and briefs

- **The Campaigns list** shows the newest 200 without saying when there
  are more, counts its status filter over them, and does not say how
  many of a campaign's linked behaviors are superseded (the campaign's
  page does).
- **A linked report's card says how many behaviors are linked, not how
  many more the report has.** "Link a report" lists the newest 50
  reports (find an older one by title or publisher) without their number
  of behaviors; "Link behaviors" lists them when opened.
- **The row of a draft under way or failed has no time**, and says what
  it drafts from only for a draft this page started and until the page
  is opened again. The job's page has the times.
- **Drafting limits.** One draft at a time for a campaign; only current
  linked behaviors are given to the model, 200 at most, from 200 reports
  at most.
- **"Retry the job" and "Draft a brief" can queue a second job** when the
  first answer was lost and the button is pressed again; the campaign
  read again shows the queued job and takes the button away.
- **A job error in an unexpected form** is shown whole, without its code
  and without the line of advice.
- **After a refusal that says the page is out of date**, everything that
  sends is withdrawn until the campaign has been read again.
- **No "last edited" time** on a campaign; any status can follow any
  other.
- **A brief's prose is shown as plain text**, not rendered as Markdown,
  because it holds commands and paths. Markdown a model writes anyway
  (backticks, a list) shows with its marks.
- **Suggested actions are almost always empty.** Nothing writes the
  action catalog, so a step shows a suggested action only when rows were
  put in by hand.
- **The Markdown export.** A word that holds an address (`://`, `www.`,
  `@`) is written as code; a bare domain is left as text. It was tested
  with one Markdown renderer (GitHub's flavour) only. "Saved as …" is
  said when the download starts, whether or not the browser saved the
  file. Reading the clipboard back was tested in Chromium and Edge only.
- **Briefs by tag** shows the newest 200 and says so. "← Version N" is
  missing while the campaign's versions cannot be read.
- **A brief's page reads once.** A reference superseded or deleted while
  it is open shows when the tab is seen again.

### Entities

- **A row does not list the entity's other names.** It says "also
  {alias}" only for the alias a search matched; the entity shown beside
  the list has every name.
- **The number on a kind is the length of its list**, "200+" for a full
  one; a kind with more than 200 entities is listed by its newest 200
  and the rest are reached by the search.
- **Linked reports are the newest 50**, with "Showing 50 of N", and up to
  20 names a report; nothing pages them.
- **Entities are created only from a name in a report**, by an operator
  in the review queue or from a model's answer. There is no "New entity",
  no entity-to-entity association, and an entity's description cannot be
  edited (notes can, and a tool's kind).
- **Deleting.** An entity from ATT&CK cannot be deleted. The dialog
  offers two outcomes ("Decide its names again", or reject its names and
  remember them); the service's other two combinations are available
  through `DELETE /entities/{kind}/{id}` only. Afterwards the page says
  how many names were resolved to the entity, not how many now wait,
  went to another entity or were rejected.
- **The page does not know whether a model's answers are applied**, so
  its line on how entities are created always names both ways.
- **The three kinds are read together.** When one of the three list
  requests fails, the page shows the failure for all and tries all
  again.

- **The count of an entity's behaviors is a number only.** Each of an entity's reports says how many of its behaviors belong to the entity, or that it only names it; the behaviors are not listed there, and the report page does not filter by actor or tool.

### Clusters

- **The newest 200 clusters are listed, with no search** on the page
  (`GET /clusters?q=` finds one).
- **No delete, and nothing is merged.** A cluster shows its members'
  behaviors and technical details side by side, in one unpaged answer. A
  report is in one cluster at most; adding it elsewhere moves it.
- **"Find" in "Add a report" lists 20 reports at most** without saying
  when there are more; type a narrower title. A found report in a
  cluster that is not among the newest 200 reads "now in another
  cluster".
- **Notes can be overwritten.** Notes changed elsewhere while an operator
  has typed are not shown, and "Save notes" then writes over them; the
  service takes no revision for a cluster.

### Jobs

- **The newest 200 jobs of the filter are listed, with no pager.** An
  older job is reached by its address, a narrower State or Kind filter,
  or its report's "Jobs for this report".
- **Feed polls fill the list.** While feed intake runs, "All kinds" is
  nearly all feed polls. The Kind filter shows one kind; it cannot hide
  one, and a kind's own list is still its newest 200.
- **Only the pressed State filter has a number**, the rows listed,
  "200+" for a full list.
- **Titles come from the newest 200 reports and campaigns**; a job of an
  older one reads "Report 58" or "Campaign 12". A feed poll job does not
  name its feed.
- **A failed feed triage job cannot be retried here.** "Retry" is refused
  by the service, and the page offers nothing else. Use "Judge again" on
  the article in its feed's page, or `POST /feed-items/{id}/retriage`.
- **A job shows only what the API returns**: kind, state, report,
  attempts, error and times. Its parameters, run metadata (a remap's
  counts of what it did to the mappings) and the claiming worker are not
  shown. A succeeded import shows its summary and first 100 warnings.
- **A row's time has no date** ("finished 17:05"); the job shown has it.
- **A retried job with no report can be retried again** after a reload or
  from another tab; nothing served says that a job was retried, and the
  service queues the work again.
- **No control starts an embedding backfill**; use
  `ltdb op backfill-embeddings` or `POST /embeddings/backfills`.
- **While a job under way is shown**, the page makes three requests every
  5 seconds.

### ATT&CK releases

- **The remap dialog names no number of reports**, and "Remap to …"
  stays offered while an older release still counts a report, also when
  the remap would queue nothing (a report that was remapped and kept a
  mapping behind still counts there). The page then says "Nothing was
  queued…".
- **A remap only goes forward.** When the current release is older than
  the mappings, no remap is offered.
- **"Reports with mappings to check"** lists up to 50 reports with title,
  publisher and date, without their flagged techniques or "N to check";
  the report's page marks the mappings.
- **An import is followed only by the page that queued it**, until that
  page is loaded again. One queued elsewhere shows on Jobs, and its
  release appears when the tab is seen again. If the key is replaced by
  a lesser one while an import is followed, following stops and the line
  keeps its last state without saying so.
- **A remap the page did not queue** has a notice but no "Queue the remap
  again", though the service would accept it. A remap is declared over
  about 5 seconds after its last job ends.
- **Import warnings** are read from each release's import job, one
  request a release; an import made with the admin command has no job,
  and its warnings read "not kept".
- **"Detection text and data sources: Loaded / Not loaded"** is worked
  out from the version number (18 and later), not from a stored field.
- **A release cannot be deleted.**

### Feeds

- **A feed's articles are listed up to 200** ("Show 50 more"); older ones
  are reached with `GET /feed-items` (`limit`, `offset`). There is no
  list of articles across all feeds.
- **Articles are an operator's.** A reader sees the feeds and their
  counts, one line in place of the articles, and no switch.
- **What can be changed on a feed's page**: enabled, automatic
  confirmation and the interval. The backfill limit and notes are shown
  without a control (`PATCH /feeds/{id}` changes them); the address and
  kind change only with `llm-tradecraft-admin feeds import FILE.toml`;
  nothing changes the name. A feed file is not imported from the
  frontend, and there is no "Read now".
- **A changed interval counts after the read already planned**; a shorter
  interval does not bring the next read forward.
- **Deleting a feed removes its articles and verdicts.** The reports
  stay, but can no longer name their feed or verdict, and an article
  another feed shows later is judged again. "Disable instead" keeps the
  record. "Feed deleted." gives no count of articles.
- **The confidence an automatic confirmation needs is not shown.** The
  pages say "high, unless it is set lower".
- **Nobody is named for a confirmation**: an article's report says
  "Confirmed in the review queue."
- **Counts.** An article belongs to the feed that showed it first, so a
  feed that repeats another's articles counts fewer than it shows.
  "Report rate" is reports over all articles found in the period, the
  skipped and the waiting included. "Sent to review" includes a report an
  operator made of a settled article. "Triage tokens" is a token count,
  not a cost. "Last article" is the day a read last found a new entry,
  not the article's own date.
- **A feed's counts can lag its articles** until the tab is seen again
  or the page writes.
- **Add a feed.** "Add feed" is held back until a check found entries;
  the service itself adds any address unchecked. The name is not
  suggested from the feed. A third check while two are running is
  refused as unavailable. After the key is replaced by a lesser one the
  page still shows what the operator's check found.
- **While feed intake is switched off** no read is queued and no waiting
  article is handed out, but what was queued before, "Judge again" and
  "Make a report" are still done; the pages say so.
- **"Loading the article…" can stay** when an article named in the
  address is further down than the list reaches and the read for it is
  refused for good.

### Keys and errors

- **Keys are not managed in the frontend.** A key is made, listed and
  revoked with the admin command or the keys API. The key in use is kept
  in session storage, so each tab asks for it.
- **One message for every refused key**: the service answers alike for a
  missing, unknown, expired or revoked key. After too many failed
  attempts the page waits as long as the service says.
- **Controls a role cannot use are hidden, not disabled.** A reader or
  submitter sees no review queue, Jobs or ATT&CK releases and none of an
  operator's controls; a submitter can add reports, a reader cannot. When a lesser key replaces the one a page was opened
  with, typed text stays, with a line saying why it cannot be saved.
- **Errors use the service's wording** for a refusal (not found, too
  large, conflict), shown beside the control or under the field the
  service names. A failure that may pass is a notice with a countdown;
  the page tries again after 5, 10, 20, 40 and then 60 seconds, or as
  the service says.

### Browser support, accessibility and testing

- **Browsers.** Tested in Chromium, Firefox and Edge as Playwright ships
  them, at desktop size. Not tried: Safari, a phone or tablet, a released
  Firefox, HTTPS or a deployment other than loopback behind the bundled
  proxy.
- **No screen reader was used.** Accessibility was checked with axe on
  about 90 states of the pages, by keyboard walks, and at 200% zoom.
  Only serious and critical findings fail the check; moderate and minor
  ones, and what axe could not decide (contrast over a dimmed page), were
  not worked through.
- **Two known accessibility exceptions.** A cited line of the full text
  is a 22 px high target where WCAG 2.5.8 asks 24 px. While a find
  list of a filter picker is open, the rest of the page is hidden from a
  screen reader (the component library's behaviour) until Escape.
- **Keyboard.** The Tab walk runs at 1440 by 900; it does not measure
  the contrast of the focus ring, or whether a focused control sits
  under the review pages' bar at 200%. Menus and picker lists are worked
  with the arrow keys; Tab closes them.
- **Look.** Baseline pictures are compared in Chromium only; Firefox and
  Edge run every test without them.
- **Large inputs were not tried**: a text of tens of thousands of lines,
  a report with a hundred large figures, an upload near 100 MiB.
- **Failure states are tested with answered requests.** The test stack
  has no job worker and a high rate limit, so rate limits, service
  failures, a key lost mid-write, jobs that end and most refusals are
  tested against stand-in answers, not the service.

## Data the API does not serve yet

Small reads and checks the pages do without. Each says what a page
does instead.

- **Several states in one report list.** `GET /reports` takes one
  `state`; Reports asks once for each state of "Waiting on you" and "In
  progress" and merges the rows.
- **Oldest-first lists.** `GET /mentions` and `GET /reports` are newest
  first only; the queue lists names newest first and sorts the newest
  200 reports of a state itself.
- **A list of a report's extractions.** Nothing lists the IDs that
  `?extraction=` takes, and nothing stored tells a published extraction
  from an abandoned one; the report page shows the published evidence
  only.
- **A history of mapping runs.** Not served; not shown.
- **Describing a figure again from the pages.** `POST /reports/{id}/figures/{ordinal}/descriptions` has no button; an operator runs it with `ltdb op report redescribe`.
- **Targets in the web application.** Who a report says was attacked is served (the evidence, the search filters `sectors` and `locations`, `POST /search/targets`, an entity's `targets`) and read with `ltdb`. No page shows it or filters by it, `POST /reports/{id}/targetings` has no button, and earlier targeting runs are kept and not served. A brief is not given it.
- **Attribution from the pages.** `POST /reports/{id}/attributions` has no button; an operator runs it with `ltdb op report attribute` or the admin command. Earlier attribution runs are kept and not served.
- **Writing actions.** No endpoint writes the action catalog; a brief's
  suggested actions stay empty.
- **Report title and campaign name on a job; the feed on a poll job.**
  Jobs reads the newest 200 reports and campaigns beside its list and
  falls back to "Report 58".
- **A job's run metadata for a remap.** The counts of carried, moved,
  merged, flagged and left-behind mappings are not served; a remap job
  shows none.
- **Counts of jobs by state, and several kinds (or an excluded kind) on
  `GET /jobs`.** Only the pressed filter has a number, and feed polls
  cannot be hidden.
- **Counts of entities by kind.** Entities asks for each kind's list and
  writes "200+" for a full one.
- **An entity's aliases where entities are listed.** A row names only
  the alias a search matched.
- **The ATT&CK ID on a name's candidate, and the kind of the entity a
  model's answer chose.** The queue names a candidate without its ID and
  a suggested entity without its kind.
- **A count of names a model decided.** `GET /counts` has only the names
  that wait; the filter has no number.
- **Candidates of a reopened name, computed again.** They are those of
  the moment it was reopened, so refused choices can be offered.
- **Where a deleted entity's names went.** The delete answers how many
  names were resolved to it and how many were remembered, not how many
  wait, moved or were rejected.
- **Superseded links in the campaign list.** `GET /campaigns` counts
  linked behaviors with the superseded ones included; only the
  campaign's own page has the count.
- **A report's number of published behaviors where reports are listed**
  (campaign cards, "Link a report").
- **The time and sources of a campaign's newest drafting job.**
  `latest_draft_job` has ID, kind, state and error only.
- **The cluster's name where reports are listed.** A row has
  `cluster_id`; Clusters looks the name up in its own newest 200.
- **Flagged techniques of a report listed with `needs_review=true`.**
  ATT&CK releases lists the reports without them.
- **How many reports a remap would queue** (or a dry run). The dialog
  names no number; only the answer of `POST /attack/remaps` says what
  was queued.
- **The confidence an automatic confirmation needs**, in the `intake`
  block of `GET /feeds`. The feed pages give the default in words.
- **Who confirmed a report's text, who overrode a score, who checked a
  mapping.** No answer names a person or key for these.
- **Refusing an unsupported file at upload.** `POST /reports/upload`
  takes any bytes; the frontend repeats the ingest job's rule.
- **A state check on deleting a report**, a revision on
  `PATCH /clusters/{id}`, and a mark that a job was retried: without
  them the pages cannot refuse a late delete, an overwritten note or a
  second retry.
- **Search passage kinds as enumerations.** `kind` and `detail_kind` of
  a passage are plain text in the API document, so the frontend keeps
  its own list and shows an unknown kind in its own words.
- **Techniques by several IDs at once**, a procedure's number of linked
  behaviors, one feed item by its ID, and a feed's own title: small
  reads the pages do without.
- **Batch figure decisions.** One `PUT` per figure; no page needs more.

## Roadmap

In rough order; none is scheduled.

1. **A first deployment on a network**: HTTPS with a real name, the two-machine failed-login check, a build behind registry mirrors, backups off the host with one restore from there ([operations.md](operations.md#10-not-tried)).
2. **Other model routes**: one report through every stage and a few briefs on Bedrock or Azure chat models; a second embedding model registered, backfilled, and the old one dropped.
3. **Model and search tuning on a real corpus**: the extraction and mapping prompts on more reports and on the model in use (`extraction-3` and `mapping-2` were tried on six), mapping the older reports again, the attribution prompt on real reports and a way to correct a pair, quality score weights and the default search threshold, a threshold on distance for poor matches (a hit's `words` says only whether its words match), fewer techniques on a search hit. Prompts are to be settled on the model in use before operators verify behaviors in number.
4. **Verification of model-decided names on real data**, and a person reading the entities a model made.
5. **Queue and intake at corpus size**: oldest-first lists and the candidate's ATT&CK ID; paging of entities and an entity's other names in lists; counts by entity kind and job state in `GET /counts`; `Idempotency-Key` sent by the Add a report page; refusing an unsupported file at upload; refusing a retry of a drafting job while a draft of the same campaign is in flight.
6. **List data for the pages**: several states in one report list, behavior counts, cluster names and flagged techniques where reports are listed; superseded links and drafting-job details for campaigns; passage kinds as enumerations in the API document; the number of reports a remap would queue.
7. **Size limits, each when its trigger is reached**: paging for an entity's reports, Jobs and the other lists; long texts; unpaged evidence, cluster and campaign responses; search paging; the remap as one request.
8. **Feed intake follow-ups**: following an aggregator's summary to its primary source (designed; needs a migration); report pages that show automatic confirmation, the verdict and "Judge again"; conditional GET; a real scheduler in place of the shell loop if another schedule is wanted.
9. **Names follow-ups, for later**: a page for the never-an-entity list, remembering a model's own rejections, merging two entities, the four small things the pages cannot say without the service (the kind of the entity a model chose, how many names a model decided, where a deleted entity's names went, fresh candidates for a reopened name).
10. **Waiting on design**: a list of a report's extractions (needs a publication record); writing brief actions through the API; request receipts for retries and imports.

## Not planned

Decided against, or put off with no date.

- **Key management in the frontend** (create, list, revoke): a handful
  of operators use the admin command or the keys API.
- **A control for the embedding backfill**: started with
  `ltdb op backfill-embeddings` or the API.
- **Deleting a campaign, a brief, a cluster, an ATT&CK release or a
  tag**: all deletes but a report's, a feed's and a locally made
  entity's are deferred.
- **Creating an entity other than from a name in a report**, and
  entity-to-entity associations: not stored in this version.
- **Tags on behaviors and figures**: only reports and briefs have tag
  endpoints.
- **A history of mapping runs** and **a list of older extractions**: the
  second waits for a publication record that tells a published
  extraction from an abandoned one.
- **The action catalog**: left out of the API by decision; briefs show
  an action only when one exists.
- **A remap's counts on its job**: run metadata stays out of job
  answers; only an import's summary is served.
- **A model's relevance suggestion before figure selection**: only the
  size heuristic suggests.
- **Bulk "keep all / drop all undecided" on Select figures**: no batch
  endpoint, and a failure part-way had no design.
- **Changing figure relevance after selection**: the selection is
  frozen by design.
- **Linking a single behavior to a campaign from the report page**:
  picking on the campaign's page is enough.
- **Viewing the original file in the browser**: originals are served as
  downloads with a generic type so that a browser never renders them.
- **Page-by-page source view, PDF page counts, "Show changes" since
  conversion, and a "Places worth checking" strip** on Confirm text: the
  service has nothing to support them.
- **A page for the "never an entity" list**: kept in the admin command
  and the API.
- **"Reopen" on an entity's or a report's page**: the queue is the one
  place for it.
- **A duplicate warning at intake**: duplicate detection runs at the end
  of the pipeline.
- **Report title on a job**: left; the page reads the titles beside the
  list.
- **Bringing a feed's next read forward when its interval is
  shortened**, **keeping a deleted feed's articles**, and **having
  `POST /feeds` check the address**: each decided as built.
- **Showing a brief's prose through the Markdown renderer**: it holds
  commands and paths that a renderer would change.
- **Carrying verification and links over a re-extraction**: matching behaviors between two extractions is a design problem of its own; tuning the prompt first avoids most of the loss.
- **Export and import of single reports, or merging two databases**: data moves as a whole database dump.
- **A sandbox for the worker's child process**: only container hardening options are applied.
- **Blocking a reader from a confirmed, not yet `ready` report; protecting the last operator key from revocation; shared rate-limit counters**: low risk for a small team on an internal network, and the admin command recovers a key.
- **A previewed "decide these N names" action**: model answers applied where the model is sure take its place.
- **A second model for names the first is unsure of**: unsure names go to an operator.
- **Trend metrics and cluster proposals**: deferred by the design.
