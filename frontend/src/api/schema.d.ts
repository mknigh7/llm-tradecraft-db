// Generated from openapi.json by `npm run generate:api`. Do not edit.

export interface paths {
    "/attack/imports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Import Attack Release
         * @description Queue the import of one Enterprise ATT&CK release. Returns the job.
         *
         *     A worker downloads the release and stores its techniques, and seeds
         *     actors, tools, and malware from it. A release is imported once.
         */
        post: operations["import_attack_release"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/attack/remaps": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Remap Attack Mappings
         * @description Move mappings made against older releases to the current one.
         *
         *     Queues one job for each `ready` report whose published evidence has a
         *     mapping against an older release and has not been remapped to the
         *     current one already. No model is asked: a mapping keeps its technique
         *     where the release still has it and follows the replacement where the
         *     technique was revoked. A mapping with no clean answer is flagged
         *     `needs_review`. Repeating the request queues nothing twice.
         */
        post: operations["remap_attack_mappings"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/attack/versions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Attack Versions
         * @description The imported ATT&CK releases, newest version first.
         */
        get: operations["list_attack_versions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/attack/versions/{version}/current": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Set Current Attack Version
         * @description Make an imported release the one new mappings are made against.
         *
         *     Existing mappings are not changed: `POST /attack/remaps` does that. A
         *     mapping job already queued keeps the release it was queued with.
         */
        post: operations["set_current_attack_version"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/behaviors/{behavior_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Update Behavior
         * @description Mark a behavior verified or not, and link or unlink procedures.
         *
         *     Only a behavior of its report's published evidence can be changed.
         */
        patch: operations["update_behavior"];
        trace?: never;
    };
    "/briefs/{brief_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Brief
         * @description A brief: the outline as drafted, the reports it was drafted from, and
         *     the behaviors its steps refer to as they are now.
         *
         *     A step names behaviors by ID; `referenced_behaviors` has each one with
         *     its statement and citations, or says that it was deleted with its
         *     report or superseded by a new extraction.
         */
        get: operations["get_brief"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/briefs/{brief_id}/tags": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Add Brief Tag
         * @description Apply a tag to a brief, creating the tag if it is new. Returns the
         *     brief's tags. Applying a tag twice changes nothing.
         */
        post: operations["add_brief_tag"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/briefs/{brief_id}/tags/{tag_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Remove Brief Tag
         * @description Take a tag off a brief. The tag itself stays.
         */
        delete: operations["remove_brief_tag"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/campaigns": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Campaigns
         * @description Campaigns, newest first, with counts of what is linked. `q` matches the name.
         */
        get: operations["list_campaigns"];
        put?: never;
        /**
         * Create Campaign
         * @description Create an emulation campaign, to link reports and behaviors to.
         */
        post: operations["create_campaign"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/campaigns/{campaign_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Campaign
         * @description A campaign with its linked reports and, under each, the behaviors of
         *     that report chosen for emulation. Unpaged.
         */
        get: operations["get_campaign"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Update Campaign
         * @description Change a campaign's name, period, objective, or status. Any status
         *     can follow any other. Briefs already drafted are not changed.
         */
        patch: operations["update_campaign"];
        trace?: never;
    };
    "/campaigns/{campaign_id}/behaviors/{behavior_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Link Campaign Behavior
         * @description Choose a behavior for emulation in a campaign, or take it out.
         *
         *     Its report must be linked to the campaign first, and only a behavior of
         *     the report's published evidence can be linked. To replace a superseded
         *     link, unlink the old behavior and link the new one.
         */
        put: operations["link_campaign_behavior"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/campaigns/{campaign_id}/briefs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Campaign Briefs
         * @description Every version of a campaign's brief, newest first. A draft that is
         *     still running is not here: see the campaign's `latest_draft_job`.
         */
        get: operations["list_campaign_briefs"];
        put?: never;
        /**
         * Draft Brief
         * @description Draft a new version of the campaign's brief from its linked
         *     behaviors. Returns the drafting job.
         *
         *     Only behaviors of published evidence are used; superseded links are
         *     left out. When the job succeeds the new version is in the campaign's
         *     list of briefs. A draft that repeats a domain, an IP address, a URL, or
         *     an email address is not kept: the job is tried again and then fails.
         *     One draft per campaign runs at a time.
         */
        post: operations["draft_brief"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/campaigns/{campaign_id}/reports/{report_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Link Campaign Report
         * @description Link a report to a campaign, or unlink it. A report in any state can
         *     be linked. Unlinking also unlinks the report's behaviors; briefs
         *     already drafted keep what they refer to. Repeating a request changes
         *     nothing.
         */
        put: operations["link_campaign_report"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/clusters": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Clusters
         * @description Clusters, newest first, with their member counts. `q` matches the name.
         */
        get: operations["list_clusters"];
        put?: never;
        /**
         * Create Cluster
         * @description Create a cluster: a named group of reports about the same activity.
         */
        post: operations["create_cluster"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/clusters/{cluster_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Cluster
         * @description A cluster's reports, its notes, and the published behaviors and
         *     technical details of all of them, each with its source report.
         */
        get: operations["get_cluster"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Update Cluster
         * @description Rename a cluster or change its notes.
         */
        patch: operations["update_cluster"];
        trace?: never;
    };
    "/counts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Counts
         * @description How many reports are in each state, and how many names await an operator.
         */
        get: operations["get_counts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/embeddings/backfills": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Backfill Embeddings
         * @description Embed what published reports lack under the embedding model now
         *     configured. Returns the first job.
         *
         *     For reports published before they were indexed, and after the
         *     embedding model is changed. Vectors of other models are kept. A job
         *     covers a fixed number of reports and queues the next, so list the jobs
         *     of kind `embedding_backfill` to follow it. A report that is busy is
         *     passed over; ask again to cover it.
         */
        post: operations["backfill_embeddings"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/entities": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Entities
         * @description Actors, tools, and malware, newest first. `q` matches names and aliases.
         */
        get: operations["list_entities"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/entities/{kind}/{entity_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Entity
         * @description An actor, tool, or malware with its aliases and the reports linked to it.
         */
        get: operations["get_entity"];
        put?: never;
        post?: never;
        /**
         * Delete Entity
         * @description Delete an entity that was made here, with its aliases and its links.
         *
         *     Refused for an entity ATT&CK lists, and for one an operator linked by
         *     hand to a report. The names that were resolved to it, in
         *     published evidence and in evidence that was replaced, are put back to
         *     waiting or rejected, as `mentions` says.
         */
        delete: operations["delete_entity"];
        options?: never;
        head?: never;
        /**
         * Update Entity
         * @description Set what kind of tool a tool is, and the notes on whether we can use it.
         */
        patch: operations["update_entity"];
        trace?: never;
    };
    "/entities/{kind}/{entity_id}/aliases": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Add Entity Alias
         * @description Give an entity another name it is known by.
         *
         *     A name the entity already has from ATT&CK becomes the operator's, so a
         *     later import cannot take it away. A name another entity of the kind
         *     holds is refused. Names waiting in the queue that write one of the
         *     entity's names are resolved to it, as a later report's are. A name on
         *     the list of names that are never an entity of the kind is taken off it.
         */
        post: operations["add_entity_alias"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feed-items": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Feed Items
         * @description The entries feeds have shown, the newest article first, each with
         *     the model's verdict and the report it led to.
         *
         *     Ordered by the entry's date, those without one last. Paged by `offset`,
         *     with the count of all that match.
         */
        get: operations["list_feed_items"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feed-items/{item_id}/retriage": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Retriage Feed Item
         * @description Have an item that was judged out of scope or that failed judged
         *     again, by a new triage job.
         *
         *     This, not a retry of the old job, is how a triage is tried again.
         *     Refused while as many triage jobs are queued or running as may be at
         *     once. The day's budget does not hold it back, but it counts in it.
         */
        post: operations["retriage_feed_item"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feed-items/{item_id}/submit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Submit Feed Item
         * @description Make a report of an item that was judged out of scope or that failed.
         *
         *     The report is created from the item's link with an ingest job, as a URL
         *     submission creates one, and waits for review. If the article is a
         *     report already, the item becomes a duplicate of that report: no job is
         *     queued and the answer is 200, not 202.
         */
        post: operations["submit_feed_item"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feeds": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Feeds
         * @description Every feed, in the order they were added, with the settings of the
         *     service they stand under. Unpaged.
         */
        get: operations["list_feeds"];
        put?: never;
        /**
         * Create Feed
         * @description Add a feed. It is read at the next pass of the scheduler, unless it
         *     is added disabled.
         *
         *     The address is not fetched here: check it first with `POST /feeds/check`.
         *     An address that is no feed shows as a failed read.
         */
        post: operations["create_feed"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feeds/check": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Check Feed
         * @description Read the feed at an address and say what it holds. Nothing is stored.
         *
         *     For before a feed is added. An address that cannot be read as a feed
         *     is an answer too: `failure` then has the code. Answers 503 while as
         *     many checks are running as may run at once.
         */
        post: operations["check_feed"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feeds/stats": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Feed Stats
         * @description What each feed found, week by week, and what became of it.
         *
         *     An item counts in the week it was found. An article has one item,
         *     whichever feed showed it first, so a feed that repeats another's
         *     articles counts fewer than it shows.
         */
        get: operations["get_feed_stats"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feeds/{feed_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Feed */
        get: operations["get_feed"];
        put?: never;
        post?: never;
        /**
         * Delete Feed
         * @description Delete a feed with its items and the verdicts on them.
         *
         *     The reports made from its items stay. The items were also the record
         *     that an article was seen: one that another feed shows later is judged
         *     again. To stop reading a feed and keep its items, disable it.
         */
        delete: operations["delete_feed"];
        options?: never;
        head?: never;
        /**
         * Update Feed
         * @description Enable or disable a feed, or change how it is read.
         *
         *     A new interval counts from the next read; the read already planned
         *     stays. A feed's name, address and kind are not changed here.
         */
        patch: operations["update_feed"];
        trace?: never;
    };
    "/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Health
         * @description The service is up and can reach its database. Needs no key.
         */
        get: operations["get_health"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/jobs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Jobs
         * @description Jobs, newest first. Page by passing the last ID seen as `before`.
         */
        get: operations["list_jobs"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/jobs/{job_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Job
         * @description Job status. A job is deleted with its report, after which this is not found.
         */
        get: operations["get_job"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/jobs/{job_id}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Cancel Job
         * @description Cancel a queued or running job.
         *
         *     A running job stops within a few seconds and stores nothing. A report
         *     that was waiting on the job becomes `failed` until the job is retried.
         *     Cancelling a cancelled job succeeds and changes nothing; a job that has
         *     already finished cannot be cancelled.
         */
        post: operations["cancel_job"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/jobs/{job_id}/retry": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Retry Job
         * @description Queue a new job that repeats a failed or cancelled one. Returns the new job.
         *
         *     The old job stays as a record. For a report's job, it must be the
         *     report's latest, and a `failed` report goes back to being processed.
         *     Repeating this request queues the work again. A feed triage is not
         *     retried here (409): its `feed_item_id` is judged again with
         *     `POST /feed-items/{id}/retriage`.
         */
        post: operations["retry_job"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/keys": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Keys
         * @description Keys in ID order, including expired and revoked ones.
         */
        get: operations["list_keys"];
        put?: never;
        /**
         * Create Key
         * @description Create a key. The response is the only time the key is shown.
         */
        post: operations["create_key"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/keys/current": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Current Key
         * @description The key this request was made with: what it is called and what it may do.
         */
        get: operations["get_current_key"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/keys/{key_id}/revoke": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Revoke Key
         * @description Revoke a key. Revoking a revoked key succeeds and changes nothing.
         */
        post: operations["revoke_key"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/mappings/{mapping_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Update Mapping
         * @description Clear a technique mapping's review flag, after checking the mapping.
         *
         *     This says the mapping was looked at after an ATT&CK upgrade; it is not
         *     the behavior's `verified`. Only an active mapping of the report's
         *     published evidence can be changed.
         */
        patch: operations["update_mapping"];
        trace?: never;
    };
    "/mentions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Mentions
         * @description Names found in published evidence, newest first. `status=unresolved`
         *     is the queue an operator works through; each name comes with the
         *     entities that look like it and, where a model was asked what the name
         *     is, with its answer.
         */
        get: operations["list_mentions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/mentions/{mention_id}/reopen": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Reopen Mention
         * @description Put a decided name of published evidence back to waiting.
         *
         *     The link the decision made, from the report to an entity, is removed.
         *     From then on only an operator decides the mention: it is not resolved
         *     when an entity gets its name as an alias, not rejected when the name
         *     goes on the list, and no model's answer is applied to it. Refused when
         *     an operator also asserted the link by hand.
         */
        post: operations["reopen_mention"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/mentions/{mention_id}/resolve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Resolve Mention
         * @description Decide what an unresolved name is: an existing entity, a new one, or none.
         *
         *     Resolving links the report to the entity. A decision is changed by
         *     reopening the mention. It is made for this mention; other waiting
         *     mentions are resolved with it only where they write, exactly, a name
         *     the entity has. A new entity has the name as written, so the same name
         *     waiting in other reports goes with it. An existing entity has it only
         *     with `remember`. A rejection is of this mention alone, unless it is
         *     remembered: then the name goes on the list of names that are never an
         *     entity of the kind, and the same name waiting under that kind in other
         *     reports is rejected with it.
         */
        post: operations["resolve_mention"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/procedures": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Procedures
         * @description Procedures, newest first. `q` matches the name and the description.
         */
        get: operations["list_procedures"];
        put?: never;
        /**
         * Create Procedure
         * @description Record a specific way of performing a technique, to link behaviors to.
         *
         *     The technique must be in the current ATT&CK release. A procedure keeps
         *     its ATT&CK ID when releases change.
         */
        post: operations["create_procedure"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/rejected-names": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Rejected Names
         * @description The names that are never an entity of a kind, newest first. A
         *     mention that writes one under that kind is rejected without anybody
         *     being asked. An operator adds a name by rejecting a mention, or deleting
         *     an entity, with `remember`.
         */
        get: operations["list_rejected_names"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/rejected-names/{name_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Remove Rejected Name
         * @description Take a name off the list. A later report that writes it waits for a
         *     decision again. The mentions the entry rejected stay rejected; reopen
         *     one to decide it otherwise.
         */
        delete: operations["remove_rejected_name"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Reports
         * @description Reports, newest first. Page by passing the last ID seen as `before`.
         */
        get: operations["list_reports"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/upload": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Submit Report Upload
         * @description Submit a report as a file: the request body is the file itself.
         *
         *     HTML, PDF, plain text, or Markdown, up to 100 MiB. Returns the report
         *     and its ingest job. Answers 200, not 202, when the idempotency key
         *     shows the request was already made.
         */
        post: operations["submit_report_upload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/url": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Submit Report Url
         * @description Submit a report by its address. Returns the report and its ingest job.
         *
         *     A worker fetches and converts the page; the report then waits for an
         *     operator's review. A page that builds its text with JavaScript converts
         *     badly: save it as a PDF and upload that. Answers 200, not 202, when the
         *     idempotency key shows the request was already made.
         */
        post: operations["submit_report_url"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/{report_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Report
         * @description A report's metadata and state, its newest job, and a summary of its evidence.
         *
         *     The evidence itself is at `/reports/{id}/evidence`, the text at
         *     `/reports/{id}/source`.
         */
        get: operations["get_report"];
        put?: never;
        post?: never;
        /**
         * Delete Report
         * @description Delete a report with everything derived from it. A running job of the report is stopped.
         */
        delete: operations["delete_report"];
        options?: never;
        head?: never;
        /**
         * Update Report
         * @description Edit a report's title, publisher, and publication date, or set a
         *     quality score in place of the computed one.
         */
        patch: operations["update_report"];
        trace?: never;
    };
    "/reports/{report_id}/analyses": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Analyze Report
         * @description Extract a `ready` report again, with the model and prompt now configured.
         *
         *     Returns the extraction job. The stages after it follow as for a new
         *     report, so follow the report, not the job. The report stays `ready` and
         *     serves its present evidence until the new extraction is published in
         *     its place; if a stage fails, nothing changes. What an operator set on
         *     the old behaviors (verified, procedures, campaign links) stays with
         *     them and is not carried over.
         */
        post: operations["analyze_report"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/{report_id}/attributions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Attribute Report
         * @description Have a model say again, or for the first time, which actor and
         *     which tools each behavior of a `ready` report belongs to.
         *
         *     Returns the attribution job. The behaviors stay as they are, with what
         *     an operator set on them. When the job succeeds, its links replace
         *     those of the run before in one step. For evidence published before
         *     behaviors were attributed, this is what makes the `actors` and `tools`
         *     search filters go by behaviors and not by the names a report mentions.
         */
        post: operations["attribute_report"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/{report_id}/cluster": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Set Report Cluster
         * @description Put a report in a cluster, move it to another, or take it out. A
         *     report is in at most one.
         */
        put: operations["set_report_cluster"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/{report_id}/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Confirm Report
         * @description Confirm the draft. Its text is frozen from here on and figure capture is queued.
         *
         *     Every citation is a line range into the confirmed text, so this cannot
         *     be undone or repeated.
         */
        post: operations["confirm_report"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/{report_id}/converted": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Report Converted
         * @description The converter's output, unchanged by edits, to compare a draft against.
         */
        get: operations["get_report_converted"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/{report_id}/draft": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Report Draft
         * @description The text under review, with the revision to name when saving or confirming.
         */
        get: operations["get_report_draft"];
        /**
         * Save Report Draft
         * @description Replace the draft of a report that is awaiting review.
         *
         *     The text is stored exactly as sent, apart from line ends becoming `\n`.
         *     Control characters other than tab, and Unicode line separators, are
         *     refused, because a line of this text is what a citation points at.
         */
        put: operations["save_report_draft"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/{report_id}/enriched": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Report Enriched
         * @description The numbered text, with each relevant figure's description and
         *     transcribed text after the line the figure is on.
         *
         *     A figure's block is between `<<< figure F3 >>>` and `<<< end figure F3 >>>`
         *     and its lines carry no number, so every line of the text keeps its own.
         */
        get: operations["get_report_enriched"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/{report_id}/evidence": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Report Evidence
         * @description The report's behaviors with their citations, technique mappings and
         *     procedures, its technical details, the names it mentions, and who it
         *     says was attacked.
         *
         *     From the active extraction unless `extraction` names one that was
         *     published before it.
         *     A report still being processed has no evidence to serve yet.
         */
        get: operations["get_report_evidence"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/{report_id}/figures": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Report Figures
         * @description A report's figures in document order, with what the capture found and skipped.
         */
        get: operations["list_report_figures"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/{report_id}/figures/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Confirm Report Figures
         * @description End figure selection. Every figure must be decided.
         *
         *     Queues the enrichment of the relevant figures, or extraction when none
         *     is relevant. The selection cannot be changed afterwards.
         */
        post: operations["confirm_report_figures"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/{report_id}/figures/{ordinal}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Report Figure
         * @description One figure, by the number it is cited with (`F3` is 3), with its
         *     description and the text read from it. The image is at `.../image`.
         */
        get: operations["get_report_figure"];
        /**
         * Set Report Figure Relevance
         * @description Mark a figure relevant or irrelevant, while the report awaits figure selection.
         */
        put: operations["set_report_figure_relevance"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/{report_id}/figures/{ordinal}/descriptions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Redescribe Report Figure
         * @description Have the figure model describe a figure of a `ready` report again,
         *     with the model and prompt now configured.
         *
         *     Returns the job. When it succeeds, the new description and the text
         *     read from the picture replace the old, and search finds the figure by
         *     them; if it fails, nothing changes. The evidence is not extracted
         *     again: what was drawn from the old description stays until the report
         *     is analyzed again. Only a figure kept as relevant has a description.
         */
        post: operations["redescribe_report_figure"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/{report_id}/figures/{ordinal}/image": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Report Figure Image
         * @description The figure as a picture made by this service, never the bytes as fetched.
         *
         *     A WebP; a PNG for a figure captured before figures were kept as WebP.
         */
        get: operations["get_report_figure_image"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/{report_id}/mappings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Map Report
         * @description Map a `ready` report's behaviors to techniques again, against the
         *     current ATT&CK release.
         *
         *     Returns the mapping job. When it succeeds, the new mappings replace
         *     every active mapping of the published evidence in one step; the old
         *     ones are kept, inactive. Review flags on the old mappings are not
         *     carried over.
         */
        post: operations["map_report"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/{report_id}/original": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Report Original
         * @description The original bytes, as a download.
         *
         *     Always sent as an attachment of a generic type: the content is whatever
         *     the source served, and a browser must never render it.
         */
        get: operations["get_report_original"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/{report_id}/source": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Report Source
         * @description The confirmed text with a number on every line: what citations point at.
         */
        get: operations["get_report_source"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/{report_id}/tags": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Add Report Tag
         * @description Apply a tag to a report, creating the tag if it is new. Returns the
         *     report's tags. Applying a tag twice changes nothing.
         */
        post: operations["add_report_tag"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/{report_id}/tags/{tag_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Remove Report Tag
         * @description Take a tag off a report. The tag itself stays for other reports.
         */
        delete: operations["remove_report_tag"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/reports/{report_id}/targetings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Target Report
         * @description Have a model read a `ready` report again, or for the first time,
         *     for who it says was attacked: sectors, countries and regions.
         *
         *     Returns the targeting job. The behaviors stay as they are. When the
         *     job succeeds, its targets replace those of the run before in one step.
         *     For evidence published before reports were read for targets, this is
         *     what gives the report any.
         */
        post: operations["target_report"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Search
         * @description Search the published reports.
         */
        post: operations["search"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/search/targets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Count Targets
         * @description Count who the reports that the filters allow say was attacked.
         *
         *     The filters are a search's; there is no query. A report counts once for each sector,
         *     country and region it states as a target, as a model read the report: check a number
         *     that matters in the reports' evidence, where each target cites its lines.
         *
         *     `actors` is read differently here than in a search. A report is picked when it states
         *     a target of the actor, with or without a behavior of the actor, and only the targets
         *     it gives to that actor are counted; with several actors, a report must state a target
         *     of each, and the targets of any of them are counted. So `actors: ["APT41"]` answers
         *     whom APT41 attacks, not who is attacked in reports about APT41. `mentions` changes
         *     nothing for `actors` here and widens `tools` as in a search. In `unmatched`, an actor
         *     is one that no searched report states a target of: `known` says whether the database
         *     has the actor, and `mentioned` is always false. Every other filter picks reports as in a search: `tools: ["Cobalt
         *     Strike"]` counts every target of the reports with a behavior done with it.
         */
        post: operations["count_targets"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/search/techniques": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Count Techniques
         * @description Count the techniques of the reports that the filters allow.
         *
         *     The filters are a search's and pick the same reports; there is no query. A report
         *     counts once for each technique mapped to a behavior of its published evidence, whatever
         *     the mapping's classification and confidence, and each report counts the same. A mapping
         *     made under an ID that the current ATT&CK release replaced counts under the replacement.
         *     `published_from` and `published_to` are the dates of the reports. `sectors` and
         *     `locations` pick the reports that state such a target, and every technique of those
         *     reports is counted: the count says what was reported together with the target, not
         *     what was used against it. A behavior's own targets are in the report's evidence.
         */
        post: operations["count_techniques"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/search/values": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Search Values
         * @description The publishers, platforms, and stated targets in the corpus, for picking a filter value.
         *
         *     Of publishers and platforms that differ only in case, the commonest spelling is listed,
         *     and each of the two lists holds at most 1,000 values.
         */
        get: operations["list_search_values"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tags": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Tags
         * @description The tags in use, newest first, with how many reports and briefs carry each.
         */
        get: operations["list_tags"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tags/{tag_id}/briefs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Tag Briefs
         * @description Briefs that carry a tag, newest first. `GET /tags` gives the tag's ID.
         */
        get: operations["list_tag_briefs"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/tags/{tag_id}/reports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Tag Reports
         * @description Reports that carry a tag, newest first. `GET /tags` gives the tag's ID.
         */
        get: operations["list_tag_reports"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/targets/vocabulary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Target Vocabulary
         * @description Every sector, region, and country a report's targets can be given as.
         *
         *     The lists do not change with the reports: `GET /search/values` has those that reports
         *     state. Sectors are the STIX 2.1 industry sectors, regions the UN M49 regions as STIX
         *     names them, countries ISO 3166-1.
         */
        get: operations["list_target_vocabulary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/techniques": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Techniques
         * @description The techniques of the current release or a named one, by ATT&CK ID.
         *
         *     `q` matches a part of the ID or of the name. It also matches a part of
         *     the parent's name, so `process injection` lists that technique with its
         *     sub-techniques. Deprecated and revoked techniques are listed and marked.
         */
        get: operations["list_techniques"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/techniques/{attack_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Technique
         * @description What ATT&CK says about a technique, in the current release or a named one.
         */
        get: operations["get_technique"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/techniques/{attack_id}/reports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Technique Reports
         * @description Reports with a behavior mapped to the technique, newest first, each
         *     with those behaviors. Raw input for counting.
         *
         *     Matches as the search filter does: a technique includes its
         *     sub-techniques, and an ID that the current release replaced by this one
         *     counts too. Each mapping says which ID it was made under. Only published
         *     evidence is read, so a report still being processed is not listed.
         */
        get: operations["list_technique_reports"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        /** ActionRef */
        ActionRef: {
            /** External Id */
            external_id: string;
            /** Name */
            name: string;
        };
        /** AliasIn */
        AliasIn: {
            /** Alias */
            alias: string;
        };
        /** AliasOut */
        AliasOut: {
            /** Alias */
            alias: string;
            /** Id */
            id: number;
            source: components["schemas"]["AliasSource"];
        };
        /**
         * AliasSource
         * @enum {string}
         */
        AliasSource: "attack" | "operator" | "model";
        /**
         * ApiKeyRole
         * @enum {string}
         */
        ApiKeyRole: "reader" | "submitter" | "operator";
        /**
         * ArticleKind
         * @enum {string}
         */
        ArticleKind: "primary_research" | "incident_report" | "news_summary" | "advisory" | "marketing" | "other";
        /**
         * AttackVersionOut
         * @description One imported ATT&CK release.
         */
        AttackVersionOut: {
            /**
             * Import Job Id
             * @description The job that imported it. Null for an import from the admin command.
             */
            import_job_id: number | null;
            /**
             * Imported At
             * Format: date-time
             */
            imported_at: string;
            /**
             * Is Current
             * @description Whether new mappings are made against it.
             */
            is_current: boolean;
            /** Released On */
            released_on: string | null;
            /**
             * Reports
             * @description Reports whose published evidence has a mapping against this release. A report with mappings against two releases counts under both.
             */
            reports: number;
            /** Techniques */
            techniques: number;
            /** Version */
            version: string;
        };
        /**
         * AttributionOut
         * @description The pass in which a model said which names each behavior belongs to.
         */
        AttributionOut: {
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Id */
            id: number;
            /** Model Alias */
            model_alias: string;
            /**
             * Model Id
             * @description Null when there was no behavior or no name, and no model was asked.
             */
            model_id: string | null;
            /** Prompt Version */
            prompt_version: string;
        };
        /**
         * BehaviorClassification
         * @enum {string}
         */
        BehaviorClassification: "report_supported" | "inferred";
        /** BehaviorLink */
        BehaviorLink: {
            /** Behavior Id */
            behavior_id: number;
            /** Campaign Id */
            campaign_id: number;
            /** Linked */
            linked: boolean;
            /** Report Id */
            report_id: number;
        };
        /**
         * BehaviorName
         * @description A name of the report that a behavior belongs to, as a model read it.
         */
        BehaviorName: {
            /** @description The entity the name was resolved to. Null while it waits for a decision. */
            entity: components["schemas"]["ResolvedTo"] | null;
            /** @description The kind the report gave the name. */
            kind: components["schemas"]["EntityKind"];
            /** Mention Id */
            mention_id: number;
            /**
             * Name
             * @description The name as the report writes it.
             */
            name: string;
        };
        /** BehaviorOut */
        BehaviorOut: {
            /**
             * Actors
             * @description The actors the report says did this, or whose intrusion it is part of. Empty when the report attributes it to nobody it names, and when the evidence has no `attribution`.
             */
            actors: components["schemas"]["BehaviorName"][];
            classification: components["schemas"]["BehaviorClassification"];
            confidence: components["schemas"]["Confidence"];
            /** Id */
            id: number;
            /** Mappings */
            mappings: components["schemas"]["MappingOut"][];
            /** Ordinal */
            ordinal: number;
            /** Procedures */
            procedures: components["schemas"]["ProcedureOut"][];
            /** Sources */
            sources: components["schemas"]["Citation"][];
            /** Statement */
            statement: string;
            /**
             * Targets
             * @description Who the report says was attacked by an actor this behavior is attributed to: the report's `targets` that name one of `actors`. The report says the actor attacked them, not that this behavior was used on each. Empty for a behavior with no actor, even when the report states targets.
             */
            targets: components["schemas"]["TargetRef"][];
            /**
             * Tools
             * @description The tools and malware it was done with or by, or that it delivers or installs.
             */
            tools: components["schemas"]["BehaviorName"][];
            /** Uncertainties */
            uncertainties: string[];
            /**
             * Verified
             * @description An operator read the cited lines and agreed.
             */
            verified: boolean;
            /** Verified At */
            verified_at: string | null;
        };
        /** BehaviorPatch */
        BehaviorPatch: {
            /**
             * Add Procedures
             * @description IDs of procedures to link.
             */
            add_procedures?: number[];
            /**
             * Remove Procedures
             * @description IDs of procedures to unlink.
             */
            remove_procedures?: number[];
            /**
             * Verified
             * @description True after reading the cited lines and agreeing; false takes it back.
             */
            verified?: boolean | null;
        };
        /** BriefBehaviorOut */
        BriefBehaviorOut: {
            /** @description The behavior as it is now, with its citations. Null once deleted. */
            behavior: components["schemas"]["BehaviorOut"] | null;
            /**
             * Behavior Id
             * @description The ID the brief's steps use.
             */
            behavior_id: number;
            /**
             * Deleted
             * @description The behavior went with its report.
             */
            deleted: boolean;
            /** Report Id */
            report_id: number;
            /**
             * Superseded
             * @description The report was extracted again, so this is no longer what it publishes.
             */
            superseded: boolean;
        };
        /** BriefCampaign */
        BriefCampaign: {
            /** Id */
            id: number;
            /** Name */
            name: string;
        };
        /** BriefListed */
        BriefListed: {
            /**
             * Behaviors
             * @description Behaviors it refers to.
             */
            behaviors: number;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Id */
            id: number;
            /**
             * Job Id
             * @description The job that drafted it.
             */
            job_id: number | null;
            /** Model Alias */
            model_alias: string;
            /** Model Id */
            model_id: string;
            /** Prompt Version */
            prompt_version: string;
            /**
             * Sources
             * @description Reports it was drafted from.
             */
            sources: number;
            /**
             * Version
             * @description Counts from 1 within the campaign.
             */
            version: number;
        };
        /**
         * BriefOut
         * @description One version of a campaign's brief. It is never changed; a new draft
         *     is a new version.
         */
        BriefOut: {
            /**
             * Behaviors
             * @description Behaviors it refers to.
             */
            behaviors: number;
            campaign: components["schemas"]["BriefCampaign"];
            content: components["schemas"]["Content"];
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Id */
            id: number;
            /**
             * Job Id
             * @description The job that drafted it.
             */
            job_id: number | null;
            /**
             * Latest
             * @description No newer version exists.
             */
            latest: boolean;
            /** Model Alias */
            model_alias: string;
            /** Model Id */
            model_id: string;
            /** Notice */
            notice: string;
            /** Prompt Version */
            prompt_version: string;
            /** Referenced Behaviors */
            referenced_behaviors: components["schemas"]["BriefBehaviorOut"][];
            /** Source Reports */
            source_reports: components["schemas"]["BriefSourceOut"][];
            /**
             * Sources
             * @description Reports it was drafted from.
             */
            sources: number;
            /**
             * Tags
             * @description The ID is what removing a tag takes.
             */
            tags: components["schemas"]["TagOut"][];
            /**
             * Version
             * @description Counts from 1 within the campaign.
             */
            version: number;
        };
        /** BriefRequest */
        BriefRequest: {
            /**
             * Report Ids
             * @description Draft from these linked reports only. Left out: from all of them.
             */
            report_ids?: number[] | null;
        };
        /** BriefSourceOut */
        BriefSourceOut: {
            /**
             * Deleted
             * @description The report has been deleted since.
             */
            deleted: boolean;
            /**
             * Report Id
             * @description The report's ID when the brief was drafted.
             */
            report_id: number;
            /**
             * Title
             * @description Its title then.
             */
            title: string | null;
        };
        /** CampaignDetail */
        CampaignDetail: {
            /**
             * Behaviors
             * @description Behaviors linked to it, superseded ones included.
             */
            behaviors: number;
            /**
             * Briefs
             * @description Brief versions drafted for it.
             */
            briefs: number;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Id */
            id: number;
            /** @description The newest job that drafts a brief for the campaign, whatever its state. */
            latest_draft_job: components["schemas"]["LatestJob"] | null;
            /**
             * Linked
             * @description Newest report first.
             */
            linked: components["schemas"]["CampaignReportOut"][];
            /** Name */
            name: string;
            /** Objective */
            objective: string | null;
            /**
             * Period End
             * Format: date
             */
            period_end: string;
            /**
             * Period Start
             * Format: date
             */
            period_start: string;
            /**
             * Reports
             * @description Reports linked to the campaign.
             */
            reports: number;
            status: components["schemas"]["CampaignStatus"];
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /** CampaignIn */
        CampaignIn: {
            /** Name */
            name: string;
            /** Objective */
            objective?: string | null;
            /**
             * Period End
             * Format: date
             * @description Not before `period_start`.
             */
            period_end: string;
            /**
             * Period Start
             * Format: date
             */
            period_start: string;
            /** @default planned */
            status: components["schemas"]["CampaignStatus"];
        };
        /** CampaignOut */
        CampaignOut: {
            /**
             * Behaviors
             * @description Behaviors linked to it, superseded ones included.
             */
            behaviors: number;
            /**
             * Briefs
             * @description Brief versions drafted for it.
             */
            briefs: number;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Id */
            id: number;
            /** Name */
            name: string;
            /** Objective */
            objective: string | null;
            /**
             * Period End
             * Format: date
             */
            period_end: string;
            /**
             * Period Start
             * Format: date
             */
            period_start: string;
            /**
             * Reports
             * @description Reports linked to the campaign.
             */
            reports: number;
            status: components["schemas"]["CampaignStatus"];
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /**
         * CampaignPatch
         * @description Fields left out are not changed. `objective` given as null is cleared.
         */
        CampaignPatch: {
            /** Name */
            name?: string | null;
            /** Objective */
            objective?: string | null;
            /** Period End */
            period_end?: string | null;
            /** Period Start */
            period_start?: string | null;
            status?: components["schemas"]["CampaignStatus"] | null;
        };
        /** CampaignRef */
        CampaignRef: {
            /**
             * Behaviors
             * @description Behaviors of this report linked to the campaign that are current.
             */
            behaviors: number;
            /** Id */
            id: number;
            /** Name */
            name: string;
            status: components["schemas"]["CampaignStatus"];
            /**
             * Superseded Behaviors
             * @description Linked behaviors from an extraction that is no longer the active one.
             */
            superseded_behaviors: number;
        };
        /** CampaignReportOut */
        CampaignReportOut: {
            /**
             * Behaviors
             * @description Current ones first, each group in the report's order.
             */
            behaviors: components["schemas"]["LinkedBehavior"][];
            /**
             * Linked At
             * Format: date-time
             */
            linked_at: string;
            report: components["schemas"]["ReportSummary"];
        };
        /**
         * CampaignStatus
         * @enum {string}
         */
        CampaignStatus: "planned" | "active" | "completed" | "cancelled";
        /**
         * CandidateOut
         * @description An entity whose name looks like the mention's. A suggestion only.
         */
        CandidateOut: {
            /** Entity Id */
            entity_id: number;
            kind: components["schemas"]["EntityKind"];
            /** Matched Alias */
            matched_alias: string;
            /** Name */
            name: string;
            /**
             * Reason
             * @description `similar_name`: differs in case, spacing, or punctuation. `other_kind`: the same name under another kind. `same_name`: an entity of the mention's kind has exactly this name. Only a mention that was reopened can have a `same_name` candidate, or an `other_kind` one that is a tool for a name taken as malware or the reverse: any other mention is resolved to such an entity.
             */
            reason: string;
        };
        /**
         * CaptureCounts
         * @description What the capture job found in the confirmed text.
         */
        CaptureCounts: {
            /** Captured */
            captured: number;
            /**
             * Duplicates
             * @description References to an image already captured.
             */
            duplicates: number;
            /**
             * References
             * @description Image references found.
             */
            references: number;
            /**
             * Skipped
             * @description References not captured, by reason.
             */
            skipped: {
                [key: string]: number;
            };
        };
        /** CheckEntry */
        CheckEntry: {
            /** Link */
            link: string;
            /** Published At */
            published_at: string | null;
            /** Title */
            title: string | null;
        };
        /** CheckFailure */
        CheckFailure: {
            code: components["schemas"]["FailureCode"];
            /**
             * Message
             * @description The fixed message of the code.
             */
            message: string;
        };
        /** CheckIn */
        CheckIn: {
            /** Url */
            url: string;
        };
        /**
         * Citation
         * @description Where in the report something is from: a range of lines, or a figure.
         */
        Citation: {
            /** End Line */
            end_line: number | null;
            /** Figure Id */
            figure_id: number | null;
            /**
             * Figure Ordinal
             * @description The figure's number: `F3` is 3.
             */
            figure_ordinal: number | null;
            /** Start Line */
            start_line: number | null;
        };
        /** ClusterAssignment */
        ClusterAssignment: {
            /**
             * Cluster Id
             * @description The cluster to put the report in; null takes it out of its cluster.
             */
            cluster_id: number | null;
        };
        /** ClusterBehavior */
        ClusterBehavior: {
            /**
             * Actors
             * @description The actors the report says did this, or whose intrusion it is part of. Empty when the report attributes it to nobody it names, and when the evidence has no `attribution`.
             */
            actors: components["schemas"]["BehaviorName"][];
            classification: components["schemas"]["BehaviorClassification"];
            confidence: components["schemas"]["Confidence"];
            /** Id */
            id: number;
            /** Mappings */
            mappings: components["schemas"]["MappingOut"][];
            /** Ordinal */
            ordinal: number;
            /** Procedures */
            procedures: components["schemas"]["ProcedureOut"][];
            /** Report Id */
            report_id: number;
            /** Sources */
            sources: components["schemas"]["Citation"][];
            /** Statement */
            statement: string;
            /**
             * Targets
             * @description Who the report says was attacked by an actor this behavior is attributed to: the report's `targets` that name one of `actors`. The report says the actor attacked them, not that this behavior was used on each. Empty for a behavior with no actor, even when the report states targets.
             */
            targets: components["schemas"]["TargetRef"][];
            /**
             * Tools
             * @description The tools and malware it was done with or by, or that it delivers or installs.
             */
            tools: components["schemas"]["BehaviorName"][];
            /** Uncertainties */
            uncertainties: string[];
            /**
             * Verified
             * @description An operator read the cited lines and agreed.
             */
            verified: boolean;
            /** Verified At */
            verified_at: string | null;
        };
        /**
         * ClusterDetail
         * @description A cluster with the evidence of its member reports side by side.
         *     Nothing is merged: every item says which report it is from.
         */
        ClusterDetail: {
            /** Behaviors */
            behaviors: components["schemas"]["ClusterBehavior"][];
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Id */
            id: number;
            /** Members */
            members: components["schemas"]["ReportSummary"][];
            /** Name */
            name: string;
            /**
             * Notes
             * @description An operator's free text, including where vendors disagree.
             */
            notes: string | null;
            /**
             * Reports
             * @description Reports in the cluster.
             */
            reports: number;
            /** Technical Details */
            technical_details: components["schemas"]["ClusterDetailRow"][];
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /** ClusterDetailRow */
        ClusterDetailRow: {
            /**
             * Behavior Id
             * @description The behavior the report ties it to, if any.
             */
            behavior_id: number | null;
            /** End Line */
            end_line: number | null;
            /** Figure Id */
            figure_id: number | null;
            /**
             * Figure Ordinal
             * @description The figure's number: `F3` is 3.
             */
            figure_ordinal: number | null;
            /** Id */
            id: number;
            kind: components["schemas"]["TechnicalDetailKind"];
            /** Platform */
            platform: string | null;
            /** Privilege Required */
            privilege_required: string | null;
            /** Report Id */
            report_id: number;
            /** Start Line */
            start_line: number | null;
            /** Value */
            value: string;
        };
        /** ClusterIn */
        ClusterIn: {
            /** Name */
            name: string;
            /** Notes */
            notes?: string | null;
        };
        /** ClusterOut */
        ClusterOut: {
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Id */
            id: number;
            /** Name */
            name: string;
            /**
             * Notes
             * @description An operator's free text, including where vendors disagree.
             */
            notes: string | null;
            /**
             * Reports
             * @description Reports in the cluster.
             */
            reports: number;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /**
         * ClusterPatch
         * @description Fields left out are not changed. `notes` given as null is cleared.
         */
        ClusterPatch: {
            /** Name */
            name?: string | null;
            /** Notes */
            notes?: string | null;
        };
        /** ClusterRef */
        ClusterRef: {
            /** Id */
            id: number;
            /** Name */
            name: string;
        };
        /**
         * CodeElsewhere
         * @description Code of a step that its own behaviors do not hold and another
         *     step's does.
         */
        CodeElsewhere: {
            /**
             * Behavior Ids
             * @description The behaviors of the brief's other steps that hold it.
             */
            behavior_ids: number[];
            /**
             * Code
             * @description As written between backticks in the procedure.
             */
            code: string;
        };
        /**
         * Confidence
         * @enum {string}
         */
        Confidence: "low" | "medium" | "high";
        /** ConfirmIn */
        ConfirmIn: {
            /**
             * Revision
             * @description The draft revision being confirmed.
             */
            revision: number;
        };
        /**
         * Content
         * @description A brief as drafted. The prose is a model's; see the behaviors for
         *     what the reports say.
         */
        Content: {
            /** Actors */
            actors: string[];
            /** Not Reproduced */
            not_reproduced: components["schemas"]["NotReproduced"][];
            /** Objective */
            objective: string;
            /** Platforms */
            platforms: string[];
            /** Steps */
            steps: components["schemas"]["Step"][];
            /** Tools */
            tools: string[];
            /** Uncertainties */
            uncertainties: string[];
        };
        /** ConvertedOut */
        ConvertedOut: {
            /** Markdown */
            markdown: string;
        };
        /** CountryOut */
        CountryOut: {
            /** Name */
            name: string;
            /**
             * Region
             * @description The smallest region it lies in.
             */
            region: string;
            /**
             * Value
             * @description The ISO 3166-1 alpha-2 code.
             */
            value: string;
        };
        /** CountsOut */
        CountsOut: {
            /**
             * Reports
             * @description Reports in each state.
             */
            reports: {
                [key: string]: number;
            };
            /**
             * Unresolved Mentions
             * @description Names in published evidence that no entity has been chosen for.
             */
            unresolved_mentions: number;
        };
        /** CurrentKey */
        CurrentKey: {
            /** Expires At */
            expires_at: string | null;
            /** Name */
            name: string;
            /** Prefix */
            prefix: string;
            role: components["schemas"]["ApiKeyRole"];
        };
        /** DecidedMention */
        DecidedMention: {
            /**
             * Also Rejected
             * @description Other waiting mentions that a remembered rejection rejected with this one, because they write the same name under the same kind.
             */
            also_rejected: number;
            /**
             * Also Resolved
             * @description Other waiting mentions that the decision resolved to the same entity, because they write one of its names.
             */
            also_resolved: number;
            /** Candidates */
            candidates: components["schemas"]["CandidateOut"][];
            /**
             * Decided By
             * @description Who decided the name. `alias`: it is exactly a name of the entity, ignoring case. `list`: it is on the list of names that are never an entity of its kind. `operator`: an operator. `model`: a model's answer was applied. Null while it waits.
             */
            decided_by: ("alias" | "list" | "operator" | "model") | null;
            /** End Line */
            end_line: number | null;
            /** @description The entity it was resolved to. */
            entity: components["schemas"]["ResolvedTo"] | null;
            /** @description The kind the report gave the name. */
            entity_kind: components["schemas"]["EntityKind"];
            /** Figure Id */
            figure_id: number | null;
            /**
             * Figure Ordinal
             * @description The figure's number: `F3` is 3.
             */
            figure_ordinal: number | null;
            /** Id */
            id: number;
            /**
             * Reopened At
             * @description When an operator put the decided name back to waiting. From then on only an operator decides it.
             */
            reopened_at: string | null;
            report: components["schemas"]["ReportRef"];
            /** Resolved At */
            resolved_at: string | null;
            /** Start Line */
            start_line: number | null;
            status: components["schemas"]["MentionStatus"];
            /** @description What a model answered about the name. Null until one was asked. */
            suggestion: components["schemas"]["SuggestionOut"] | null;
            /**
             * Surface Text
             * @description The name as the report writes it.
             */
            surface_text: string;
        };
        /** DetailOut */
        DetailOut: {
            /**
             * Behavior Id
             * @description The behavior the report ties it to, if any.
             */
            behavior_id: number | null;
            /** End Line */
            end_line: number | null;
            /** Figure Id */
            figure_id: number | null;
            /**
             * Figure Ordinal
             * @description The figure's number: `F3` is 3.
             */
            figure_ordinal: number | null;
            /** Id */
            id: number;
            kind: components["schemas"]["TechnicalDetailKind"];
            /** Platform */
            platform: string | null;
            /** Privilege Required */
            privilege_required: string | null;
            /** Start Line */
            start_line: number | null;
            /** Value */
            value: string;
        };
        /** DraftIn */
        DraftIn: {
            /** Markdown */
            markdown: string;
            /**
             * Revision
             * @description The revision this text was edited from.
             */
            revision: number;
        };
        /** DraftOut */
        DraftOut: {
            /** Markdown */
            markdown: string;
            /** Revision */
            revision: number;
        };
        /**
         * DuplicateRef
         * @description Another report of the same article. At least one of the two is true.
         */
        DuplicateRef: {
            /** Id */
            id: number;
            /**
             * Ingested At
             * Format: date-time
             */
            ingested_at: string;
            /**
             * Same Content
             * @description Made from exactly the same original bytes (`content_hash`).
             */
            same_content: boolean;
            /**
             * Same Url
             * @description Its content came from the same address, after redirects and with both addresses brought into one form.
             */
            same_url: boolean;
            state: components["schemas"]["ReportState"];
            /** Title */
            title: string | null;
        };
        /** EntityDeleted */
        EntityDeleted: {
            /** Id */
            id: number;
            /**
             * Mentions
             * @description Names that were resolved to the entity, in any evidence.
             */
            mentions: number;
            /**
             * Remembered
             * @description Names the deletion put on the list of names that are never an entity.
             */
            remembered: number;
        };
        /** EntityDetail */
        EntityDetail: {
            /** Aliases */
            aliases: components["schemas"]["AliasOut"][];
            /**
             * Attack Id
             * @description The ATT&CK group or software ID, if it has one.
             */
            attack_id: string | null;
            /** Description */
            description: string | null;
            /** Id */
            id: number;
            kind: components["schemas"]["EntityKind"];
            /**
             * Linked Reports
             * @description The newest of them, up to 50.
             */
            linked_reports: components["schemas"]["LinkedReport"][];
            /** Name */
            name: string;
            /**
             * Reports
             * @description Reports linked to the entity.
             */
            reports: number;
            /**
             * Reproducibility Notes
             * @description Whether we can legally and practically use it.
             */
            reproducibility_notes: string | null;
            /** @description Who maintains the name: ATT&CK, an operator, or nobody since a model's answer about a name made the entity. */
            source: components["schemas"]["EntitySource"];
            /**
             * Targets
             * @description Who reports say it attacked, as a model read them; the value most reports state first. An actor's: the sectors, countries and regions that reports give to one of its names. A tool's or a malware family's: those of the actors of the behaviors done with it, in the same report. Empty also when no model has read its reports for targets; a report's evidence says (`targeting`) and cites each target.
             */
            targets: components["schemas"]["EntityTarget"][];
            tool_kind: components["schemas"]["ToolKind"] | null;
        };
        /**
         * EntityKind
         * @enum {string}
         */
        EntityKind: "actor" | "tool" | "malware";
        /** EntityListed */
        EntityListed: {
            /**
             * Attack Id
             * @description The ATT&CK group or software ID, if it has one.
             */
            attack_id: string | null;
            /** Id */
            id: number;
            kind: components["schemas"]["EntityKind"];
            /**
             * Matched Alias
             * @description With `q`: the alias that matched, the shortest if several did.
             */
            matched_alias: string | null;
            /** Name */
            name: string;
            /**
             * Reports
             * @description Reports linked to the entity.
             */
            reports: number;
            /** @description Who maintains the name: ATT&CK, an operator, or nobody since a model's answer about a name made the entity. */
            source: components["schemas"]["EntitySource"];
        };
        /**
         * EntityPatch
         * @description Fields left out are not changed; a field given as null is cleared.
         */
        EntityPatch: {
            /** Reproducibility Notes */
            reproducibility_notes?: string | null;
            tool_kind?: components["schemas"]["ToolKind"] | null;
        };
        /** EntityRef */
        EntityRef: {
            /** Id */
            id: number;
            /** Name */
            name: string;
        };
        /**
         * EntitySource
         * @description Who maintains an entity's name and description.
         * @enum {string}
         */
        EntitySource: "attack" | "operator" | "model";
        /** EntityTarget */
        EntityTarget: {
            kind: components["schemas"]["TargetKind"];
            /** Name */
            name: string;
            /**
             * Report Ids
             * @description The newest of them, up to 10.
             */
            report_ids: number[];
            /**
             * Reports
             * @description Reports whose published evidence states it.
             */
            reports: number;
            /**
             * Value
             * @description As the `sectors` and `locations` filters take it.
             */
            value: string;
        };
        /** ErrorDetail */
        ErrorDetail: {
            /** Code */
            code: string;
            /** Fields */
            fields?: components["schemas"]["FieldError"][] | null;
            /** Message */
            message: string;
        };
        /** ErrorResponse */
        ErrorResponse: {
            error: components["schemas"]["ErrorDetail"];
        };
        /** EvidenceCounts */
        EvidenceCounts: {
            /** Behaviors */
            behaviors: number;
            /**
             * Commands
             * @description Technical details that are command lines or scripts.
             */
            commands: number;
            /**
             * Figures
             * @description Figures marked relevant.
             */
            figures: number;
            /** Technical Details */
            technical_details: number;
        };
        /** EvidenceOut */
        EvidenceOut: {
            /** @description The latest such pass over this extraction. Null: no model has said whose the behaviors are, so every behavior's `actors` and `tools` are empty and a search matches the report by the names it mentions. */
            attribution: components["schemas"]["AttributionOut"] | null;
            /** Behaviors */
            behaviors: components["schemas"]["BehaviorOut"][];
            extraction: components["schemas"]["ExtractionOut"];
            /**
             * Limitations
             * @description What the model said kept it from finding more.
             */
            limitations: string[];
            /** Mentions */
            mentions: components["schemas"]["MentionOut"][];
            /** Notice */
            notice: string;
            /** Report Id */
            report_id: number;
            /** @description The latest pass in which a model read the report for who was attacked. Null: none has, and `targets` is empty for that reason. */
            targeting: components["schemas"]["TargetingOut"] | null;
            /**
             * Targets
             * @description Who the report says was attacked: sectors, countries and regions, each where the report says it. A value stands once for each place, so the same sector can be there for two actors. Empty with a `targeting`: the report names no victim.
             */
            targets: components["schemas"]["TargetOut"][];
            /** Technical Details */
            technical_details: components["schemas"]["DetailOut"][];
        };
        /** ExtractionOut */
        ExtractionOut: {
            /**
             * Active
             * @description Whether this is the extraction search and lists use.
             */
            active: boolean;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Id */
            id: number;
            /** Model Alias */
            model_alias: string;
            /** Model Id */
            model_id: string;
            /** Prompt Version */
            prompt_version: string;
        };
        /**
         * FailureCode
         * @enum {string}
         */
        FailureCode: "internal" | "invalid_payload" | "no_handler" | "worker_crashed" | "worker_lost" | "timeout" | "database" | "network" | "rate_limited" | "attack_release_not_found" | "attack_bundle_invalid" | "attack_version_mismatch" | "attack_already_imported" | "fetch_blocked" | "fetch_failed" | "fetch_status" | "too_large" | "unsupported_type" | "conversion_failed" | "conversion_empty" | "model_rejected" | "model_refused" | "model_output_truncated" | "model_output_invalid" | "report_too_long" | "attack_not_imported" | "model_changed" | "embedding_model_not_indexed" | "brief_nothing_linked" | "brief_too_large" | "brief_indicator" | "brief_links_changed" | "feed_invalid" | "triage_scope_missing" | "cancelled" | "auto_confirm_text" | "auto_confirm_conflict" | "review_queue_off";
        /**
         * FeedCheck
         * @description What reading the address found. Nothing of it is stored.
         */
        FeedCheck: {
            /**
             * Dated
             * @description Of `entries`, those with a date that could be read.
             */
            dated: number;
            /**
             * Entries
             * @description Entries the feed holds that could become items. A feed is read to its 500th entry, as a poll reads it: of a longer one, the counts and the dates are of those 500.
             */
            entries: number;
            /** @description Why the address could not be read as a feed. Null when it could; the other fields then describe the feed. */
            failure: components["schemas"]["CheckFailure"] | null;
            /**
             * Left Out
             * @description Entries with no link this service would fetch.
             */
            left_out: number;
            /**
             * Newest
             * @description The first entries, newest first and those without a date last; at most 20.
             */
            newest: components["schemas"]["CheckEntry"][];
            /** Newest Published At */
            newest_published_at: string | null;
            /**
             * Oldest Published At
             * @description Of all the dated entries.
             */
            oldest_published_at: string | null;
        };
        /**
         * FeedDecision
         * @description What was decided about a feed item, and by whom.
         * @enum {string}
         */
        FeedDecision: "auto" | "review" | "reject" | "operator";
        /**
         * FeedIn
         * @description A feed to read. An aggregator cannot have `auto_confirm`.
         */
        FeedIn: {
            /**
             * Auto Confirm
             * @default false
             */
            auto_confirm: boolean;
            /**
             * Backfill Limit
             * @default 5
             */
            backfill_limit: number;
            /**
             * Enabled
             * @default true
             */
            enabled: boolean;
            kind: components["schemas"]["FeedKind"];
            /** Name */
            name: string;
            /** Notes */
            notes?: string | null;
            /**
             * Poll Minutes
             * @default 240
             */
            poll_minutes: number;
            /** Url */
            url: string;
        };
        /** FeedItemList */
        FeedItemList: {
            /** Items */
            items: components["schemas"]["FeedItemOut"][];
            /**
             * Total
             * @description How many items match, whatever `limit` and `offset` are.
             */
            total: number;
        };
        /**
         * FeedItemOut
         * @description One entry a feed showed, and what became of it.
         */
        FeedItemOut: {
            /** @description What was decided from the verdict, or `operator` for an item an operator made a report of. */
            decision: components["schemas"]["FeedDecision"] | null;
            /**
             * Discovered At
             * Format: date-time
             * @description When a read of the feed first found it.
             */
            discovered_at: string;
            /**
             * Error
             * @description For a failed item: the failure code and its message.
             */
            error: string | null;
            /** Feed Id */
            feed_id: number;
            /** Feed Name */
            feed_name: string;
            /** Id */
            id: number;
            /** Input Tokens */
            input_tokens: number | null;
            /** Link */
            link: string;
            /**
             * Model
             * @description The model that judged it.
             */
            model: string | null;
            /** Output Tokens */
            output_tokens: number | null;
            /** Prompt Version */
            prompt_version: string | null;
            /**
             * Published At
             * @description The entry's own date, if it has one.
             */
            published_at: string | null;
            /** @description For `ingested`, the report the item made; for `duplicate`, the report its article was already. Null otherwise, and once that report is deleted. */
            report: components["schemas"]["ItemReport"] | null;
            /**
             * Scope Id
             * @description The version of the scope it was judged against.
             */
            scope_id: number | null;
            state: components["schemas"]["FeedItemState"];
            /** Title */
            title: string | null;
            /**
             * Triage Job Id
             * @description The item's latest triage job.
             */
            triage_job_id: number | null;
            /** Triaged At */
            triaged_at: string | null;
            /** @description The triage model's verdict. Null for an article that was never judged or that the model declined to judge. */
            verdict: components["schemas"]["Verdict"] | null;
        };
        /**
         * FeedItemState
         * @description Where one entry of a feed stands (design 6.12).
         * @enum {string}
         */
        FeedItemState: "new" | "triaging" | "ingested" | "out_of_scope" | "duplicate" | "skipped" | "failed";
        /**
         * FeedKind
         * @enum {string}
         */
        FeedKind: "primary" | "aggregator";
        /** FeedList */
        FeedList: {
            /** Feeds */
            feeds: components["schemas"]["FeedOut"][];
            intake: components["schemas"]["IntakeOut"];
        };
        /**
         * FeedOut
         * @description A feed, how it is read, and how its last read went.
         */
        FeedOut: {
            /**
             * Auto Confirm
             * @description Whether an article of this feed that is in scope may become a ready report with no review. Never true for an aggregator.
             */
            auto_confirm: boolean;
            /**
             * Backfill Limit
             * @description Of the entries the first read finds, how many of the newest are judged.
             */
            backfill_limit: number;
            /**
             * Consecutive Failures
             * @description Reads that failed since the last that worked.
             */
            consecutive_failures: number;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Enabled
             * @description False: the feed is not read.
             */
            enabled: boolean;
            /**
             * Host
             * @description The host name of the feed's address.
             */
            host: string;
            /** Id */
            id: number;
            /**
             * Items
             * @description Articles the feed has shown, whatever became of them.
             */
            items: number;
            kind: components["schemas"]["FeedKind"];
            /**
             * Last Error
             * @description Why the last read failed: a failure code and its fixed message. Null after a read that worked.
             */
            last_error: string | null;
            /**
             * Last Item At
             * @description When a read of the feed last found an entry it had not shown before. Null for a feed that has shown none.
             */
            last_item_at: string | null;
            /** Last Polled At */
            last_polled_at: string | null;
            /** Last Success At */
            last_success_at: string | null;
            /** Name */
            name: string;
            /**
             * Next Poll At
             * @description When the feed is due to be read next. Null for a feed never read, which is due at once.
             */
            next_poll_at: string | null;
            /** Notes */
            notes: string | null;
            /**
             * Poll Minutes
             * @description The feed is read this often.
             */
            poll_minutes: number;
            /**
             * Url
             * @description The feed's address. Null unless the key is an operator's: an address can carry a subscriber's token.
             */
            url: string | null;
        };
        /**
         * FeedPatch
         * @description Fields left out are not changed. `notes` given as null is cleared.
         */
        FeedPatch: {
            /** Auto Confirm */
            auto_confirm?: boolean | null;
            /** Backfill Limit */
            backfill_limit?: number | null;
            /** Enabled */
            enabled?: boolean | null;
            /** Notes */
            notes?: string | null;
            /** Poll Minutes */
            poll_minutes?: number | null;
        };
        /** FeedStats */
        FeedStats: {
            /**
             * Feeds
             * @description A feed with no item in the weeks is left out.
             */
            feeds: components["schemas"]["FeedWeeks"][];
            /**
             * Since
             * Format: date
             * @description The Monday the first of the weeks starts on.
             */
            since: string;
            /**
             * Weeks
             * @description How many weeks are counted, the current one included.
             */
            weeks: number;
        };
        /** FeedWeeks */
        FeedWeeks: {
            /** Feed Id */
            feed_id: number;
            /**
             * Weeks
             * @description Oldest first. A week with no item is left out.
             */
            weeks: components["schemas"]["WeekOut"][];
        };
        /** FieldError */
        FieldError: {
            /** Field */
            field: string;
            /** Message */
            message: string;
        };
        /**
         * FigureDetail
         * @description A figure with what the vision model made of it. Both texts are a
         *     model's reading of an image from an untrusted report.
         */
        FigureDetail: {
            /**
             * Anchor Line
             * @description The line of the confirmed text the figure's reference is on.
             */
            anchor_line: number | null;
            /**
             * Caption
             * @description The reference's alt text: the author's claim.
             */
            caption: string | null;
            /**
             * Description
             * @description Null unless the figure was enriched.
             */
            description: string | null;
            /** Height */
            height: number | null;
            /** Id */
            id: number;
            /**
             * Ocr Text
             * @description The text in the image, as transcribed.
             */
            ocr_text: string | null;
            /** Ordinal */
            ordinal: number;
            relevance: components["schemas"]["FigureRelevance"];
            relevance_source: components["schemas"]["RelevanceSource"] | null;
            /**
             * Source Url
             * @description Where the image was fetched from, if it was.
             */
            source_url: string | null;
            /** Width */
            width: number | null;
        };
        /** FigureList */
        FigureList: {
            /** @description Null until capture has succeeded. */
            capture: components["schemas"]["CaptureCounts"] | null;
            /** Figures */
            figures: components["schemas"]["FigureOut"][];
        };
        /**
         * FigureOut
         * @description A captured image. Cited as `F{ordinal}` within its report.
         */
        FigureOut: {
            /**
             * Anchor Line
             * @description The line of the confirmed text the figure's reference is on.
             */
            anchor_line: number | null;
            /**
             * Caption
             * @description The reference's alt text: the author's claim.
             */
            caption: string | null;
            /** Height */
            height: number | null;
            /** Id */
            id: number;
            /** Ordinal */
            ordinal: number;
            relevance: components["schemas"]["FigureRelevance"];
            relevance_source: components["schemas"]["RelevanceSource"] | null;
            /**
             * Source Url
             * @description Where the image was fetched from, if it was.
             */
            source_url: string | null;
            /** Width */
            width: number | null;
        };
        /**
         * FigureRelevance
         * @enum {string}
         */
        FigureRelevance: "undecided" | "relevant" | "irrelevant";
        /**
         * FilterValuesOut
         * @description Values the filters match, in alphabetical order. `publisher` and
         *     `platforms` match every value that has the filter's words in it, whole
         *     and in any case, so `Linux` also finds the reports under `Linux/ESXi`.
         */
        FilterValuesOut: {
            /**
             * Locations
             * @description The countries and regions they say the victims are in, for the `locations` filter. A region given as a filter also finds the countries inside it.
             */
            locations: components["schemas"]["TargetValueOut"][];
            /**
             * Platforms
             * @description Platforms of their technical details.
             */
            platforms: string[];
            /**
             * Publishers
             * @description Publishers of the reports that are searched.
             */
            publishers: string[];
            /**
             * Sectors
             * @description The sectors those reports say were attacked, for the `sectors` filter.
             */
            sectors: components["schemas"]["TargetValueOut"][];
        };
        /** Health */
        Health: {
            /** Status */
            status: string;
        };
        /** HitOut */
        HitOut: {
            /**
             * Actors
             * @description The actors the report's behaviors are attributed to. For a report whose evidence no model has attributed yet: every actor it names.
             */
            actors: string[];
            /** Cluster Id */
            cluster_id: number | null;
            /** Cluster Name */
            cluster_name: string | null;
            /** Id */
            id: number;
            /**
             * Locations
             * @description Where the report says the victims are: country codes and regions, the first 50.
             */
            locations: string[];
            /** Published On */
            published_on: string | null;
            /** Publisher */
            publisher: string | null;
            /**
             * Quality
             * @description The operator's override, else the computed score.
             */
            quality: number;
            /**
             * Score
             * @description Relative to the other hits of this search only.
             */
            score: number | null;
            /**
             * Sectors
             * @description The sectors the report says were attacked, as a model read it: values of the fixed list, the first 50. Empty also for a report that no model has read for it; its evidence says which (`targeting`).
             */
            sectors: string[];
            /** Snippets */
            snippets: components["schemas"]["SnippetOut"][];
            summary: components["schemas"]["SummaryOut"];
            /**
             * Techniques
             * @description ATT&CK IDs mapped to the report's behaviors, in order of ID; the first 50 when there are more, and `summary.techniques` says how many there are.
             */
            techniques: string[];
            /** Title */
            title: string | null;
            /**
             * Words
             * @description With a query, how much of it the report holds in words. `all`: one passage, behavior, technical detail, figure, or name holds every word, as `all_words` asks. `some`: at least one word is in the report, which can be a common one. `none`: no word is; the report is only the nearest by meaning, however far that is. Null without a query.
             */
            words: ("all" | "some" | "none") | null;
        };
        /** ImportPayload */
        ImportPayload: {
            /**
             * Make Current
             * @description Whether new mappings target this release. Left out, it becomes current only if no release is current yet.
             */
            make_current?: boolean | null;
            /**
             * Version
             * @description For example 16.1.
             */
            version: string;
        };
        /**
         * ImportSummary
         * @description What an ATT&CK import stored. An import can succeed and still leave
         *     entities or aliases out; the warnings say which.
         */
        ImportSummary: {
            /** Aliases Added */
            aliases_added: number | null;
            /** Aliases Removed */
            aliases_removed: number | null;
            /**
             * Entities Created
             * @description Null when entities were not seeded.
             */
            entities_created: number | null;
            /**
             * Entities Seeded
             * @description False when a newer release was already imported: entities come from the newest release only, so this import left them as they were.
             */
            entities_seeded: boolean;
            /** Entities Updated */
            entities_updated: number | null;
            /** Techniques */
            techniques: number;
            /**
             * Warnings
             * @description What the import skipped or changed that an operator may need to know, one line each, naming entities and aliases. The first 100; `warnings_total` counts all.
             */
            warnings: string[];
            /** Warnings Total */
            warnings_total: number;
        };
        /**
         * IntakeOut
         * @description The service's settings that every feed stands under.
         */
        IntakeOut: {
            /**
             * Auto Confirm
             * @description False: no article is confirmed automatically, whatever a feed allows (FEED_AUTO_CONFIRM).
             */
            auto_confirm: boolean;
            /**
             * Feeds Enabled
             * @description False: no feed is read, whatever its own switch says (FEEDS_ENABLED).
             */
            feeds_enabled: boolean;
            /**
             * Review Queue
             * @description False: an article that would wait for review makes no report (FEED_REVIEW_QUEUE).
             */
            review_queue: boolean;
        };
        /** ItemAction */
        ItemAction: {
            item: components["schemas"]["FeedItemOut"];
            /** @description The job that was queued, if one was. */
            job: components["schemas"]["JobOut"] | null;
        };
        /**
         * ItemReport
         * @description The report an item made, or the one its article was already.
         */
        ItemReport: {
            /** Id */
            id: number;
            /** @description `automatic` for a report that was confirmed with no human step. */
            review_mode: components["schemas"]["ReviewMode"];
            state: components["schemas"]["ReportState"];
            /** Title */
            title: string | null;
        };
        /**
         * JobKind
         * @enum {string}
         */
        JobKind: "ingest" | "figure_capture" | "figure_enrichment" | "extraction" | "normalization" | "technique_mapping" | "entity_resolution" | "quality_scoring" | "indexing" | "duplicate_detection" | "brief_draft" | "embedding_backfill" | "attack_import" | "attack_remap" | "feed_poll" | "feed_triage" | "name_decision" | "attribution" | "targeting";
        /**
         * JobOut
         * @description A job's status. Its parameters and run metadata are internal and left
         *     out, but for the release, campaign or feed item it works on and an import's
         *     summary.
         */
        JobOut: {
            /**
             * Attack Version
             * @description For an ATT&CK import or remap: the release it works on. Null for other kinds.
             */
            attack_version: string | null;
            /**
             * Attempts
             * @description Attempts started, the current one included.
             */
            attempts: number;
            /**
             * Campaign Id
             * @description For a brief draft: the campaign it is for. Null for other kinds.
             */
            campaign_id: number | null;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Error
             * @description The latest failure. A queued job that has one is waiting to be retried.
             */
            error: string | null;
            /**
             * Feed Item Id
             * @description For a feed triage: the feed item it judges, which is what `POST /feed-items/{id}/retriage` takes; retrying the job itself is refused. The item is deleted with its feed. Null for other kinds.
             */
            feed_item_id: number | null;
            /** Finished At */
            finished_at: string | null;
            /**
             * Heartbeat At
             * @description When the worker last reported on a running job.
             */
            heartbeat_at: string | null;
            /** Id */
            id: number;
            /** @description For an ATT&CK import that succeeded: what it stored and its warnings. Null for other kinds and other states. */
            import_summary: components["schemas"]["ImportSummary"] | null;
            kind: components["schemas"]["JobKind"];
            /** Report Id */
            report_id: number | null;
            /**
             * Run After
             * Format: date-time
             * @description A queued job is not started before this time.
             */
            run_after: string;
            /**
             * Started At
             * @description When the latest attempt started.
             */
            started_at: string | null;
            state: components["schemas"]["JobState"];
        };
        /**
         * JobState
         * @enum {string}
         */
        JobState: "queued" | "running" | "succeeded" | "failed" | "cancelled";
        /** KeyCreate */
        KeyCreate: {
            /** Expires At */
            expires_at?: string | null;
            /** Name */
            name: string;
            role: components["schemas"]["ApiKeyRole"];
        };
        /** KeyCreated */
        KeyCreated: {
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Expires At */
            expires_at: string | null;
            /** Id */
            id: number;
            /**
             * Key
             * @description The key. Shown only in this response.
             */
            key: string;
            /** Name */
            name: string;
            /** Prefix */
            prefix: string;
            /** Revoked At */
            revoked_at: string | null;
            role: components["schemas"]["ApiKeyRole"];
        };
        /** KeyList */
        KeyList: {
            /** Keys */
            keys: components["schemas"]["KeyOut"][];
        };
        /**
         * KeyOut
         * @description A key's record. The key itself and its hash are never returned.
         */
        KeyOut: {
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Expires At */
            expires_at: string | null;
            /** Id */
            id: number;
            /** Name */
            name: string;
            /** Prefix */
            prefix: string;
            /** Revoked At */
            revoked_at: string | null;
            role: components["schemas"]["ApiKeyRole"];
        };
        /** LatestJob */
        LatestJob: {
            /** Error */
            error: string | null;
            /** Id */
            id: number;
            kind: components["schemas"]["JobKind"];
            state: components["schemas"]["JobState"];
        };
        /** LinkIn */
        LinkIn: {
            /**
             * Linked
             * @description True links; false unlinks.
             */
            linked: boolean;
        };
        /** LinkedBehavior */
        LinkedBehavior: {
            /**
             * Actors
             * @description The actors the report says did this, or whose intrusion it is part of. Empty when the report attributes it to nobody it names, and when the evidence has no `attribution`.
             */
            actors: components["schemas"]["BehaviorName"][];
            classification: components["schemas"]["BehaviorClassification"];
            confidence: components["schemas"]["Confidence"];
            /** Id */
            id: number;
            /**
             * Linked At
             * Format: date-time
             */
            linked_at: string;
            /** Mappings */
            mappings: components["schemas"]["MappingOut"][];
            /** Ordinal */
            ordinal: number;
            /** Procedures */
            procedures: components["schemas"]["ProcedureOut"][];
            /** Sources */
            sources: components["schemas"]["Citation"][];
            /** Statement */
            statement: string;
            /**
             * Superseded
             * @description The behavior is of evidence its report no longer publishes: the report was extracted again. Link the behavior that replaces it.
             */
            superseded: boolean;
            /**
             * Targets
             * @description Who the report says was attacked by an actor this behavior is attributed to: the report's `targets` that name one of `actors`. The report says the actor attacked them, not that this behavior was used on each. Empty for a behavior with no actor, even when the report states targets.
             */
            targets: components["schemas"]["TargetRef"][];
            /**
             * Tools
             * @description The tools and malware it was done with or by, or that it delivers or installs.
             */
            tools: components["schemas"]["BehaviorName"][];
            /** Uncertainties */
            uncertainties: string[];
            /**
             * Verified
             * @description An operator read the cited lines and agreed.
             */
            verified: boolean;
            /** Verified At */
            verified_at: string | null;
        };
        /**
         * LinkedMention
         * @description A name in a report's published evidence that was resolved to the entity.
         */
        LinkedMention: {
            /** End Line */
            end_line: number | null;
            /** Figure Id */
            figure_id: number | null;
            /**
             * Figure Ordinal
             * @description The figure's number: `F3` is 3.
             */
            figure_ordinal: number | null;
            /** Id */
            id: number;
            /** Resolved At */
            resolved_at: string | null;
            /**
             * Resolved By
             * @description `alias`: the name is exactly one of the entity's aliases, ignoring case. `operator`: an operator chose the entity. `model`: a model's answer about the name was applied; it chose the entity or had it made of the name.
             * @enum {string}
             */
            resolved_by: "alias" | "operator" | "model";
            /** Start Line */
            start_line: number | null;
            /**
             * Surface Text
             * @description The name as the report writes it.
             */
            surface_text: string;
        };
        /** LinkedReport */
        LinkedReport: {
            /**
             * Behaviors
             * @description How many behaviors of the report's published evidence belong to the entity: an actor's own, or those done with a tool. 0: the report names it and gives it no behavior. Null: no model has said whose the report's behaviors are.
             */
            behaviors: number | null;
            /** Cluster Id */
            cluster_id: number | null;
            /** Id */
            id: number;
            /**
             * Mentions
             * @description The names that link the report, in the order found, up to 20.
             */
            mentions: components["schemas"]["LinkedMention"][];
            /** Published On */
            published_on: string | null;
            /** Publisher */
            publisher: string | null;
            state: components["schemas"]["ReportState"];
            /** Title */
            title: string | null;
        };
        /** MappedAs */
        MappedAs: {
            /**
             * Attack Id
             * @description The ID the mapping was made under.
             */
            attack_id: string;
            /** Attack Version */
            attack_version: string;
            classification: components["schemas"]["MappingClassification"];
            confidence: components["schemas"]["Confidence"];
            /** Id */
            id: number;
            /** Needs Review */
            needs_review: boolean;
            /** @description Why it is flagged, as on a report's evidence. */
            review_reason: components["schemas"]["ReviewReason"] | null;
        };
        /** MappedBehavior */
        MappedBehavior: {
            classification: components["schemas"]["BehaviorClassification"];
            /** Id */
            id: number;
            /** Mappings */
            mappings: components["schemas"]["MappedAs"][];
            /** Ordinal */
            ordinal: number;
            /**
             * Sources
             * @description Where in its report the behavior is from.
             */
            sources: components["schemas"]["Citation"][];
            /** Statement */
            statement: string;
            /** Verified */
            verified: boolean;
        };
        /**
         * MappingClassification
         * @enum {string}
         */
        MappingClassification: "supported" | "inferred";
        /** MappingOut */
        MappingOut: {
            /** Attack Id */
            attack_id: string;
            /**
             * Attack Version
             * @description The ATT&CK release the mapping was made against.
             */
            attack_version: string;
            classification: components["schemas"]["MappingClassification"];
            confidence: components["schemas"]["Confidence"];
            /** Id */
            id: number;
            /** Name */
            name: string;
            /**
             * Needs Review
             * @description Set when an ATT&CK upgrade could not carry the mapping over cleanly.
             */
            needs_review: boolean;
            /** Rationale */
            rationale: string | null;
            /** @description The mapping this one replaced after an ATT&CK upgrade. */
            remapped_from: components["schemas"]["ReplacedMapping"] | null;
            /** @description Why it is flagged. `deprecated`: the release deprecates the technique. `revoked`: the release revokes it and names nothing usable in its place. `merged`: several mappings of the behavior became this one. `left_behind`: the current release has no technique with this ID, so the mapping stays on its old release. Null when it is not flagged, or was flagged before reasons were recorded. */
            review_reason: components["schemas"]["ReviewReason"] | null;
            run: components["schemas"]["RunOut"];
        };
        /** MappingPatch */
        MappingPatch: {
            /**
             * Needs Review
             * @description Only clearing the flag is possible.
             * @constant
             */
            needs_review: false;
        };
        /**
         * MappingRunKind
         * @enum {string}
         */
        MappingRunKind: "model" | "upgrade_remap";
        /** MentionOut */
        MentionOut: {
            /** End Line */
            end_line: number | null;
            /** @description The entity it was resolved to. */
            entity: components["schemas"]["ResolvedTo"] | null;
            /** @description The kind the report gave the name. */
            entity_kind: components["schemas"]["EntityKind"];
            /** Figure Id */
            figure_id: number | null;
            /**
             * Figure Ordinal
             * @description The figure's number: `F3` is 3.
             */
            figure_ordinal: number | null;
            /** Id */
            id: number;
            /** Start Line */
            start_line: number | null;
            status: components["schemas"]["MentionStatus"];
            /**
             * Surface Text
             * @description The name as the report writes it.
             */
            surface_text: string;
        };
        /**
         * MentionStatus
         * @enum {string}
         */
        MentionStatus: "unresolved" | "resolved" | "rejected";
        /** NotReproduced */
        NotReproduced: {
            /** What */
            what: string;
            /** Why */
            why: string;
        };
        /** ProcedureIn */
        ProcedureIn: {
            /** Description */
            description?: string | null;
            /** Name */
            name: string;
            /** Platform */
            platform?: string | null;
            /** Technique Attack Id */
            technique_attack_id: string;
        };
        /** ProcedureOut */
        ProcedureOut: {
            /** Description */
            description: string | null;
            /** Id */
            id: number;
            /** Name */
            name: string;
            /** Platform */
            platform: string | null;
            /** Technique Attack Id */
            technique_attack_id: string;
        };
        /** QueuedMention */
        QueuedMention: {
            /** Candidates */
            candidates: components["schemas"]["CandidateOut"][];
            /**
             * Decided By
             * @description Who decided the name. `alias`: it is exactly a name of the entity, ignoring case. `list`: it is on the list of names that are never an entity of its kind. `operator`: an operator. `model`: a model's answer was applied. Null while it waits.
             */
            decided_by: ("alias" | "list" | "operator" | "model") | null;
            /** End Line */
            end_line: number | null;
            /** @description The entity it was resolved to. */
            entity: components["schemas"]["ResolvedTo"] | null;
            /** @description The kind the report gave the name. */
            entity_kind: components["schemas"]["EntityKind"];
            /** Figure Id */
            figure_id: number | null;
            /**
             * Figure Ordinal
             * @description The figure's number: `F3` is 3.
             */
            figure_ordinal: number | null;
            /** Id */
            id: number;
            /**
             * Reopened At
             * @description When an operator put the decided name back to waiting. From then on only an operator decides it.
             */
            reopened_at: string | null;
            report: components["schemas"]["ReportRef"];
            /** Resolved At */
            resolved_at: string | null;
            /** Start Line */
            start_line: number | null;
            status: components["schemas"]["MentionStatus"];
            /** @description What a model answered about the name. Null until one was asked. */
            suggestion: components["schemas"]["SuggestionOut"] | null;
            /**
             * Surface Text
             * @description The name as the report writes it.
             */
            surface_text: string;
        };
        /** RegionOut */
        RegionOut: {
            /** Name */
            name: string;
            /**
             * Part Of
             * @description The region it lies in, if any.
             */
            part_of: string | null;
            /** Value */
            value: string;
        };
        /**
         * RejectedNameOut
         * @description A name that is never an entity of a kind.
         */
        RejectedNameOut: {
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Created By
             * @description The prefix of the operator's key.
             */
            created_by: string;
            /** @description An entity of the kind that has the name as an alias, which an ATT&CK import brought after the name was listed. The alias wins: the entry decides nothing while the entity has it. */
            entity: components["schemas"]["EntityRef"] | null;
            /** Id */
            id: number;
            kind: components["schemas"]["EntityKind"];
            /** Name */
            name: string;
        };
        /** RelevanceIn */
        RelevanceIn: {
            /**
             * Relevance
             * @enum {string}
             */
            relevance: "relevant" | "irrelevant";
        };
        /**
         * RelevanceSource
         * @enum {string}
         */
        RelevanceSource: "heuristic" | "model" | "operator";
        /** RemapOut */
        RemapOut: {
            /**
             * Attack Version
             * @description The release the mappings are moved to.
             */
            attack_version: string;
            /**
             * Busy
             * @description Reports left out because they have a job queued or running, or were being changed. Ask again when they are free.
             */
            busy: number[];
            /**
             * Queued
             * @description One remap job for each report.
             */
            queued: components["schemas"]["RemapQueued"][];
        };
        /** RemapQueued */
        RemapQueued: {
            /** Job Id */
            job_id: number;
            /** Report Id */
            report_id: number;
        };
        /** ReplacedMapping */
        ReplacedMapping: {
            /** Attack Id */
            attack_id: string;
            /** Attack Version */
            attack_version: string;
        };
        /** ReportDetail */
        ReportDetail: {
            /**
             * Active Extraction Id
             * @description The extraction whose evidence is served. Null until the report is ready.
             */
            active_extraction_id: number | null;
            /**
             * Actors
             * @description Names of the actors the report has behaviors of; for a report whose behaviors no model has attributed, of the actors it names.
             */
            actors: string[];
            /** Campaigns */
            campaigns: components["schemas"]["CampaignRef"][];
            cluster: components["schemas"]["ClusterRef"] | null;
            /** Cluster Id */
            cluster_id: number | null;
            /** Confirmed At */
            confirmed_at: string | null;
            /**
             * Content Hash
             * @description SHA-256 of the original bytes.
             */
            content_hash: string | null;
            /** Draft Revision */
            draft_revision: number;
            /**
             * Duplicates
             * @description Other reports of the same article: made from exactly the same original bytes, or with content that came from the same address. Each says which. The first 50, oldest first.
             */
            duplicates: components["schemas"]["DuplicateRef"][];
            /** Filename */
            filename: string | null;
            /**
             * Final Url
             * @description Where the content came from, after redirects.
             */
            final_url: string | null;
            /** Id */
            id: number;
            /**
             * Ingested At
             * Format: date-time
             */
            ingested_at: string;
            /** @description For a report a feed item made: the feed, the item and the verdict. Null for a report that was submitted, and once the feed is deleted. */
            intake: components["schemas"]["ReportIntake"] | null;
            /** @description The report's newest job, whatever its state. Stages follow one another, so this is what to watch while a report is being processed. */
            latest_job: components["schemas"]["LatestJob"] | null;
            /**
             * Line Count
             * @description Lines of the confirmed text.
             */
            line_count: number | null;
            /** Mime Type */
            mime_type: string | null;
            /** Published On */
            published_on: string | null;
            /** Publisher */
            publisher: string | null;
            /**
             * Quality
             * @description The operator's override, else the computed score. Null before scoring.
             */
            quality: number | null;
            /**
             * Quality Breakdown
             * @description How the score came about.
             */
            quality_breakdown: {
                [key: string]: unknown;
            } | null;
            /** Quality Override */
            quality_override: number | null;
            /**
             * Quality Score
             * @description The computed score.
             */
            quality_score: number | null;
            /** @description Who confirmed the text, or will: an `operator`, or `automatic` for an article a feed brought in and the service confirmed with no person's step (design 6.12). The figures of an `automatic` report are chosen the same way unless there are too many, and then wait for an operator. */
            review_mode: components["schemas"]["ReviewMode"];
            /** Source Url */
            source_url: string | null;
            state: components["schemas"]["ReportState"];
            /** @description What the active extraction holds. Null without one. */
            summary: components["schemas"]["EvidenceCounts"] | null;
            /**
             * Tags
             * @description The ID is what removing a tag takes.
             */
            tags: components["schemas"]["TagOut"][];
            /**
             * Techniques
             * @description ATT&CK IDs mapped to the report's behaviors.
             */
            techniques: string[];
            /** Title */
            title: string | null;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /**
         * ReportIntake
         * @description The feed item that made a report, and what the triage model said of
         *     its article.
         */
        ReportIntake: {
            /** @description What was decided from the verdict, or `operator` for an item an operator made a report of. */
            decision: components["schemas"]["FeedDecision"] | null;
            /** Feed Id */
            feed_id: number;
            /** Feed Item Id */
            feed_item_id: number;
            /** Feed Name */
            feed_name: string;
            /** @description The triage model's verdict. For an operator key only: it is a model's words about the article, like a draft. Null for other keys, and for an article that was never judged. */
            verdict: components["schemas"]["Verdict"] | null;
        };
        /** ReportLink */
        ReportLink: {
            /** Campaign Id */
            campaign_id: number;
            /** Linked */
            linked: boolean;
            /** Report Id */
            report_id: number;
        };
        /**
         * ReportOut
         * @description A report's metadata and where it is in the pipeline.
         */
        ReportOut: {
            /** Cluster Id */
            cluster_id: number | null;
            /** Confirmed At */
            confirmed_at: string | null;
            /**
             * Content Hash
             * @description SHA-256 of the original bytes.
             */
            content_hash: string | null;
            /** Draft Revision */
            draft_revision: number;
            /** Filename */
            filename: string | null;
            /**
             * Final Url
             * @description Where the content came from, after redirects.
             */
            final_url: string | null;
            /** Id */
            id: number;
            /**
             * Ingested At
             * Format: date-time
             */
            ingested_at: string;
            /**
             * Line Count
             * @description Lines of the confirmed text.
             */
            line_count: number | null;
            /** Mime Type */
            mime_type: string | null;
            /** Published On */
            published_on: string | null;
            /** Publisher */
            publisher: string | null;
            /** @description Who confirmed the text, or will: an `operator`, or `automatic` for an article a feed brought in and the service confirmed with no person's step (design 6.12). The figures of an `automatic` report are chosen the same way unless there are too many, and then wait for an operator. */
            review_mode: components["schemas"]["ReviewMode"];
            /** Source Url */
            source_url: string | null;
            state: components["schemas"]["ReportState"];
            /** Title */
            title: string | null;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /**
         * ReportPatch
         * @description Fields left out are not changed; a field given as null is cleared.
         */
        ReportPatch: {
            /** Published On */
            published_on?: string | null;
            /** Publisher */
            publisher?: string | null;
            /**
             * Quality Override
             * @description A score from 0 to 1 used in place of the computed one; null removes it.
             */
            quality_override?: number | null;
            /** Title */
            title?: string | null;
        };
        /** ReportRef */
        ReportRef: {
            /** Id */
            id: number;
            /** Title */
            title: string | null;
        };
        /**
         * ReportState
         * @description Where a report sits in the pipeline of design section 6.1.
         *
         *     Each state is a point where the report waits on a distinct actor: a job
         *     or an operator. Which automated stage is running is tracked by the job.
         * @enum {string}
         */
        ReportState: "ingesting" | "awaiting_review" | "capturing_figures" | "awaiting_figure_selection" | "enriching" | "ready" | "failed";
        /**
         * ReportSummary
         * @description A report as lists show it.
         */
        ReportSummary: {
            /**
             * Actors
             * @description Names of the actors the report has behaviors of; for a report whose behaviors no model has attributed, of the actors it names.
             */
            actors: string[];
            /** Cluster Id */
            cluster_id: number | null;
            /** Confirmed At */
            confirmed_at: string | null;
            /**
             * Content Hash
             * @description SHA-256 of the original bytes.
             */
            content_hash: string | null;
            /** Draft Revision */
            draft_revision: number;
            /** Filename */
            filename: string | null;
            /**
             * Final Url
             * @description Where the content came from, after redirects.
             */
            final_url: string | null;
            /** Id */
            id: number;
            /**
             * Ingested At
             * Format: date-time
             */
            ingested_at: string;
            /** @description The report's newest job, whatever its state. Stages follow one another, so this is what to watch while a report is being processed. */
            latest_job: components["schemas"]["LatestJob"] | null;
            /**
             * Line Count
             * @description Lines of the confirmed text.
             */
            line_count: number | null;
            /** Mime Type */
            mime_type: string | null;
            /** Published On */
            published_on: string | null;
            /** Publisher */
            publisher: string | null;
            /**
             * Quality
             * @description The operator's override, else the computed score. Null before scoring.
             */
            quality: number | null;
            /** @description Who confirmed the text, or will: an `operator`, or `automatic` for an article a feed brought in and the service confirmed with no person's step (design 6.12). The figures of an `automatic` report are chosen the same way unless there are too many, and then wait for an operator. */
            review_mode: components["schemas"]["ReviewMode"];
            /** Source Url */
            source_url: string | null;
            state: components["schemas"]["ReportState"];
            /** Title */
            title: string | null;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /**
         * Resolution
         * @description What to do with a name: `resolve` it to an entity, `create` an
         *     entity from it, or `reject` it as no entity at all. The entity is of
         *     the kind the report gave the name; for a name taken as a tool or as
         *     malware it may be of the other of the two.
         */
        Resolution: {
            /**
             * Action
             * @enum {string}
             */
            action: "resolve" | "create" | "reject";
            /**
             * Entity Id
             * @description For `resolve`: the entity.
             */
            entity_id?: number | null;
            /** @description For `create`: the new entity's kind. Left out: the kind the report gave the name. A name taken as a tool can be made malware and the reverse; an actor is an actor. */
            kind?: components["schemas"]["EntityKind"] | null;
            /**
             * Name
             * @description For `create`: the new entity's name. Left out: the name as the report writes it, which becomes an alias either way.
             */
            name?: string | null;
            /**
             * Remember
             * @description For `resolve`: also keep the name as the report writes it as an alias of the entity. Every report that writes it, now or later, is then resolved to the entity without being asked about. For `reject`: also put the name on the list of names that are never an entity of this kind. Every report that writes it under the kind, now or later, then has it rejected without being asked about.
             * @default false
             */
            remember: boolean;
        };
        /** ResolvedTo */
        ResolvedTo: {
            /** Id */
            id: number;
            /** @description The entity's kind. It is the kind the report gave the name, or, for a name taken as a tool or as malware, the other of the two. */
            kind: components["schemas"]["EntityKind"];
            /** Name */
            name: string;
        };
        /**
         * ReviewMode
         * @description Who confirms a report's draft and chooses its figures.
         * @enum {string}
         */
        ReviewMode: "operator" | "automatic";
        /**
         * ReviewReason
         * @description Why an ATT&CK upgrade flagged a mapping for an operator.
         * @enum {string}
         */
        ReviewReason: "deprecated" | "revoked" | "merged" | "left_behind";
        /** RunOut */
        RunOut: {
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Id */
            id: number;
            kind: components["schemas"]["MappingRunKind"];
        };
        /**
         * Scope
         * @enum {string}
         */
        Scope: "in_scope" | "borderline" | "out_of_scope";
        /**
         * SearchFilters
         * @description Filters are on the report, and all of them must hold. Within a list,
         *     every value must match.
         */
        SearchFilters: {
            /**
             * Actors
             * @description Names or aliases of actors, matched exactly, any case. A report matches when a behavior of it is attributed to the actor; see `mentions`.
             */
            actors?: string[];
            /** Cluster Id */
            cluster_id?: number | null;
            /**
             * Locations
             * @description Where the report says the victims are, as a model read it: an ISO 3166-1 alpha-2 country code (`DE`), a region of the fixed list (`western-europe`), or the name of either, in any case. A region also matches the regions and the countries inside it. A country does not match a report that names only its region. Anything else is a 422.
             */
            locations?: string[];
            /**
             * Mentions
             * @description True: `actors` and `tools` also match a report that only names the actor or the tool, in a comparison or a list, with no behavior of it. A report whose evidence no model has attributed yet, and one an operator linked to the entity by hand, match on the name either way.
             * @default false
             */
            mentions: boolean;
            /**
             * Min Quality
             * @description Lowest quality score to return. Left out: the configured default. 0 returns everything.
             */
            min_quality?: number | null;
            /**
             * Platforms
             * @description Platforms of the report's technical details. A value matches a platform that has its words in it, whole and in any case: `Linux` matches `Linux/ESXi`.
             */
            platforms?: string[];
            /**
             * Published From
             * @description Publish date, or ingest date when that is unknown.
             */
            published_from?: string | null;
            /** Published To */
            published_to?: string | null;
            /**
             * Publisher
             * @description Matches a publisher that has these words in its name, whole and in any case.
             */
            publisher?: string | null;
            /**
             * Sectors
             * @description Sectors the report says were attacked, as a model read it: a value of the fixed list or its name, in any case (`financial-services`). `government` also matches the `government-` values. Anything else is a 422.
             */
            sectors?: string[];
            /** Tags */
            tags?: components["schemas"]["TagFilter"][];
            /**
             * Techniques
             * @description ATT&CK IDs. A technique includes its sub-techniques.
             */
            techniques?: string[];
            /**
             * Tools
             * @description Names or aliases of tools or malware. A report matches when a behavior of it was done with the tool; see `mentions`.
             */
            tools?: string[];
            /**
             * Verified
             * @description True: reports with a behavior an operator verified. False: without one.
             */
            verified?: boolean | null;
        };
        /** SearchIn */
        SearchIn: {
            /**
             * All Words
             * @description True: only reports with a passage, a behavior, a technical detail, a figure, or a name that holds every word of the query, and nothing is matched by meaning. For a literal string such as a command or a file name. A word is a term as the text search reads it: in sections, behaviors, and figures a common English word such as `the` or `where` is no term and is not required. Without a query it changes nothing.
             * @default false
             */
            all_words: boolean;
            filters?: components["schemas"]["SearchFilters"];
            /**
             * Limit
             * @default 10
             */
            limit: number;
            /**
             * Query
             * @description What to look for, in plain language or as terms. Left out or empty: every report the filters allow, newest first.
             */
            query?: string | null;
        };
        /** SearchOut */
        SearchOut: {
            /**
             * Below Quality
             * @description Matching reports the threshold left out.
             */
            below_quality: number;
            /**
             * Has More
             * @description Whether `limit` cut the list off. With a query, more reports rank than are returned; there is no further page, so narrow the search or raise `limit`.
             */
            has_more: boolean;
            /**
             * Min Quality
             * @description The threshold that was applied.
             */
            min_quality: number;
            /** Results */
            results: components["schemas"]["HitOut"][];
            /**
             * Semantic
             * @description Whether the query was also matched by meaning. False when there was no query, when `all_words` was asked for, or when the embedding model could not be reached: the results are then from matching words alone.
             */
            semantic: boolean;
            /**
             * Unmatched
             * @description When no report matched at all: the values of `actors`, `tools`, `techniques`, `platforms`, `sectors`, `locations`, `publisher`, and `tags` that match no searched report even alone. One such value leaves the search empty. A name that is not an entity can still be in the reports' text: give it as the query.
             */
            unmatched: components["schemas"]["UnmatchedOut"][];
        };
        /** SectorOut */
        SectorOut: {
            /** Name */
            name: string;
            /** Value */
            value: string;
        };
        /**
         * SnippetOut
         * @description A passage that matched. `start_line` and `end_line` are citation
         *     line numbers of the report's text; `figure_id` is set when the passage
         *     is, or is cited to, a figure.
         */
        SnippetOut: {
            /**
             * Behavior Ordinal
             * @description For a behavior: its number in the report's evidence, cited as `B17`. `id` is what links use.
             */
            behavior_ordinal: number | null;
            /**
             * Detail Kind
             * @description The kind of a technical detail or of a mentioned entity.
             */
            detail_kind: string | null;
            /** End Line */
            end_line: number | null;
            /**
             * Extraction Id
             * @description For a behavior: the extraction its number counts within.
             */
            extraction_id: number | null;
            /** Figure Id */
            figure_id: number | null;
            /**
             * Figure Ordinal
             * @description The figure's number, as `/reports/{id}/figures/{ordinal}` takes it.
             */
            figure_ordinal: number | null;
            /**
             * Heading
             * @description A section's heading, or a figure's caption.
             */
            heading: string | null;
            /** Id */
            id: number;
            /**
             * Kind
             * @description section, behavior, technical_detail, figure, or mention.
             */
            kind: string;
            /** Start Line */
            start_line: number | null;
            /** Text */
            text: string;
        };
        /** Step */
        Step: {
            /**
             * Actions
             * @description Emulation actions linked to the procedures of these behaviors.
             */
            actions: components["schemas"]["ActionRef"][];
            /**
             * Behavior Ids
             * @description The behaviors the step emulates.
             */
            behavior_ids: number[];
            /**
             * Cites
             * @description What the step quotes of its behaviors, each quote found word for word when the brief was drafted. A behavior of the step that none of these names was quoted nowhere: the step may not describe it. Null for a brief drafted before steps had citations.
             */
            cites?: components["schemas"]["StepCite"][] | null;
            /**
             * Elsewhere
             * @description The code of the procedure that is in none of the step's behaviors and is in a behavior of another step of the brief: carried over from that step. Null for a brief drafted before this was looked up; such a brief lists this code in `unsourced`.
             */
            elsewhere?: components["schemas"]["CodeElsewhere"][] | null;
            /**
             * Procedure
             * @description How to carry the step out.
             */
            procedure: string;
            /** Title */
            title: string;
            /**
             * Unsourced
             * @description The commands, paths, and keys of the procedure, as written between backticks, that are in none of the step's behaviors, nor in those of `elsewhere`: changed or made up by the model. A placeholder such as `<C2_HOST>` stands for any text. Null for a brief drafted before steps had citations.
             */
            unsourced?: string[] | null;
        };
        /**
         * StepCite
         * @description Where words the model quoted for a step were found. The words are
         *     not kept: read them from the report or the behavior.
         */
        StepCite: {
            /**
             * Behavior Id
             * @description One of the step's behaviors.
             */
            behavior_id: number;
            /**
             * End Line
             * @description For `lines`, the last.
             */
            end_line: number | null;
            /**
             * Found In
             * @description `lines`: the report lines the behavior cites. Otherwise the part of the behavior: a technical detail, its statement, or a procedure linked to it.
             * @enum {string}
             */
            found_in: "lines" | "detail" | "statement" | "procedure";
            /**
             * Start Line
             * @description For `lines`, the first report line quoted.
             */
            start_line: number | null;
        };
        /** SubmissionOut */
        SubmissionOut: {
            job: components["schemas"]["JobOut"];
            report: components["schemas"]["ReportOut"];
        };
        /**
         * SuggestionOut
         * @description What a model answered when it was asked what the name is, by the
         *     names policy. A proposal: the name waits for an operator all the same.
         */
        SuggestionOut: {
            /**
             * Applied
             * @description Whether the answer decided the name.
             */
            applied: boolean;
            /**
             * Confidence
             * @description `high`: the model says the name and the text that cites it settle it.
             */
            confidence: ("high" | "low") | null;
            /**
             * Current
             * @description Whether the answer was made under the names policy that is active now. A name whose answer is not current is asked about again.
             */
            current: boolean;
            /**
             * Decision
             * @description `existing`: the name is the entity in `entity`. `new`: it is an entity that is not stored yet, and would get the name as the report writes it. `not_an_entity`: the policy leaves it out. Null: the model gave no usable answer, and `error` says why.
             */
            decision: ("existing" | "new" | "not_an_entity") | null;
            /** @description For `existing`: the entity the model chose, of those it was offered. Null when that entity has been deleted since. */
            entity: components["schemas"]["EntityRef"] | null;
            /**
             * Error
             * @description Why there is no decision. `no_text`: nothing cites the name, so no model was asked. `refused`: the model declined. `truncated`: its answer was cut off. `invalid`: it answered twice with something that is not a decision, or with an entity it was not offered.
             */
            error: ("no_text" | "refused" | "truncated" | "invalid") | null;
            /**
             * Held
             * @description Why an answer the model was sure of was not applied, as a code. The name waits for an operator. `entity_gone`: the entity it chose was deleted. `entity_other_kind`: that entity is of a kind the name could not go to. `new_other_kind`: it takes the name for a kind an entity made of it could not have. Both are by the rule of the time the answer was looked at, and the answer's `kind` and the entity say which kinds they were: today an actor against a tool or malware; before tool and malware became one set of names, also a tool against malware. `name_unusable`: the name as written cannot be an entity's name. `name_taken`: an entity of some kind has the name already. `name_listed`: the name is on the list of names that are never an entity. `unreadable`: the stored answer is not one. `failed`: the database refused the write.
             */
            held: string | null;
            /** Job Id */
            job_id: number | null;
            /** @description What the model takes the name to be a name of. */
            kind: components["schemas"]["EntityKind"] | null;
            /** Model Id */
            model_id: string | null;
            /** Policy Id */
            policy_id: number;
            /** Prompt Version */
            prompt_version: string;
            /**
             * Reason
             * @description One sentence from the model. Untrusted text.
             */
            reason: string | null;
        };
        /** SummaryOut */
        SummaryOut: {
            /** Behaviors */
            behaviors: number;
            /**
             * Commands
             * @description Technical details that are command lines or scripts.
             */
            commands: number;
            /** Figures */
            figures: number;
            /** Technical Details */
            technical_details: number;
            /**
             * Techniques
             * @description ATT&CK techniques mapped to the report's behaviors: all of them, where the hit's `techniques` lists the first 50 by ID.
             */
            techniques: number;
        };
        /** TagFilter */
        TagFilter: {
            /** Key */
            key: string;
            /**
             * Value
             * @description Left out or null: the key with any value or none.
             */
            value?: string | null;
        };
        /**
         * TagIn
         * @description A key, and optionally a value: `sector` with `finance`, or `reviewed` alone.
         */
        TagIn: {
            /** Key */
            key: string;
            /** Value */
            value?: string | null;
        };
        /** TagListed */
        TagListed: {
            /**
             * Briefs
             * @description Briefs the tag is applied to.
             */
            briefs: number;
            /** Id */
            id: number;
            /** Key */
            key: string;
            /**
             * Reports
             * @description Reports the tag is applied to.
             */
            reports: number;
            /** Value */
            value: string | null;
        };
        /** TagOut */
        TagOut: {
            /** Id */
            id: number;
            /** Key */
            key: string;
            /** Value */
            value: string | null;
        };
        /** TaggedBrief */
        TaggedBrief: {
            /**
             * Behaviors
             * @description Behaviors it refers to.
             */
            behaviors: number;
            campaign: components["schemas"]["BriefCampaign"];
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Id */
            id: number;
            /**
             * Job Id
             * @description The job that drafted it.
             */
            job_id: number | null;
            /** Model Alias */
            model_alias: string;
            /** Model Id */
            model_id: string;
            /** Prompt Version */
            prompt_version: string;
            /**
             * Sources
             * @description Reports it was drafted from.
             */
            sources: number;
            /**
             * Version
             * @description Counts from 1 within the campaign.
             */
            version: number;
        };
        /** TargetCountOut */
        TargetCountOut: {
            /**
             * Activities
             * @description The same, with the reports of one cluster counted once.
             */
            activities: number;
            kind: components["schemas"]["TargetKind"];
            /** Name */
            name: string;
            /**
             * Reports
             * @description Counted reports that state it as a target.
             */
            reports: number;
            /** Value */
            value: string;
        };
        /** TargetCountsIn */
        TargetCountsIn: {
            filters?: components["schemas"]["SearchFilters"];
            /**
             * Limit
             * @description How many values of each kind to return, the most reported first.
             * @default 20
             */
            limit: number;
            /**
             * Rollup
             * @description True: a country also counts as the region it lies in, and a region as the regions it is part of, so `DE` is also `western-europe` and `europe`.
             * @default false
             */
            rollup: boolean;
        };
        /** TargetCountsOut */
        TargetCountsOut: {
            /**
             * Activities
             * @description Those reports, with each cluster counted once.
             */
            activities: number;
            /**
             * Below Quality
             * @description Reports the threshold left out of the count.
             */
            below_quality: number;
            /** Countries */
            countries: components["schemas"]["TargetCountOut"][];
            /** Countries Total */
            countries_total: number;
            /**
             * Min Quality
             * @description The threshold that was applied.
             */
            min_quality: number;
            /** Regions */
            regions: components["schemas"]["TargetCountOut"][];
            /** Regions Total */
            regions_total: number;
            /**
             * Reports
             * @description The reports counted: those the filters allow at or above the quality threshold, with or without a target.
             */
            reports: number;
            /**
             * Sectors
             * @description By `reports`, most first; those with the same number by name.
             */
            sectors: components["schemas"]["TargetCountOut"][];
            /**
             * Sectors Total
             * @description How many sectors were counted; `sectors` holds the first `limit`.
             */
            sectors_total: number;
            /**
             * Unmatched
             * @description When the filters allow no report at all: the values that match no searched report even alone, as a search gives them.
             */
            unmatched: components["schemas"]["UnmatchedOut"][];
            /**
             * Unread
             * @description Of the counted reports, those no model has read for who was attacked. They add nothing to the counts, which is not the same as naming no victim.
             */
            unread: number;
        };
        /**
         * TargetKind
         * @description What a report says was attacked (`llm_tradecraft_db.targets`).
         * @enum {string}
         */
        TargetKind: "sector" | "country" | "region";
        /**
         * TargetOut
         * @description A place where the report says a sector, a country or a region was
         *     attacked, as a model read it.
         */
        TargetOut: {
            /**
             * Actors
             * @description The actors the report says attacked it. Empty when the report gives the attack to nobody it names.
             */
            actors: components["schemas"]["BehaviorName"][];
            /**
             * As Written
             * @description The report's own words for it.
             */
            as_written: string;
            /** End Line */
            end_line: number | null;
            /** Figure Id */
            figure_id: number | null;
            /**
             * Figure Ordinal
             * @description The figure's number: `F3` is 3.
             */
            figure_ordinal: number | null;
            /** Id */
            id: number;
            kind: components["schemas"]["TargetKind"];
            /**
             * Name
             * @description What the value is called: `GB` is `United Kingdom`.
             */
            name: string;
            /** Start Line */
            start_line: number | null;
            /**
             * Value
             * @description A sector or a region of the fixed lists, or a country's ISO 3166-1 alpha-2 code.
             */
            value: string;
        };
        /**
         * TargetRef
         * @description A sector, a country or a region of the fixed lists.
         */
        TargetRef: {
            kind: components["schemas"]["TargetKind"];
            /** Name */
            name: string;
            /**
             * Value
             * @description As the `sectors` and `locations` filters take it.
             */
            value: string;
        };
        /** TargetValueOut */
        TargetValueOut: {
            kind: components["schemas"]["TargetKind"];
            /** Name */
            name: string;
            /**
             * Reports
             * @description Searched reports that state it as a target.
             */
            reports: number;
            /**
             * Value
             * @description What the filter takes.
             */
            value: string;
        };
        /**
         * TargetingOut
         * @description The pass in which a model read the report for who was attacked.
         */
        TargetingOut: {
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Id */
            id: number;
            /** Model Alias */
            model_alias: string;
            /** Model Id */
            model_id: string;
            /** Prompt Version */
            prompt_version: string;
        };
        /**
         * TechnicalDetailKind
         * @enum {string}
         */
        TechnicalDetailKind: "command_line" | "file_path" | "registry_key" | "lolbin" | "service_name" | "scheduled_task" | "script" | "api_call" | "named_pipe" | "mutex" | "other";
        /** TechniqueCountOut */
        TechniqueCountOut: {
            /**
             * Activities
             * @description The same, with the reports of one cluster counted once: several reports about one intrusion are one activity when an operator has clustered them.
             */
            activities: number;
            /** Attack Id */
            attack_id: string;
            /**
             * Name
             * @description As the current ATT&CK release names it. Null for an ID it does not have.
             */
            name: string | null;
            /**
             * Reports
             * @description Counted reports with a behavior mapped to it.
             */
            reports: number;
            /** Tactics */
            tactics: string[];
        };
        /** TechniqueCountsIn */
        TechniqueCountsIn: {
            filters?: components["schemas"]["SearchFilters"];
            /**
             * Limit
             * @description How many techniques to return, the most reported first.
             * @default 20
             */
            limit: number;
            /**
             * Rollup
             * @description True: a sub-technique counts as its technique, so `T1059.001` and `T1059.003` are both `T1059`.
             * @default false
             */
            rollup: boolean;
        };
        /** TechniqueCountsOut */
        TechniqueCountsOut: {
            /**
             * Activities
             * @description Those reports, with each cluster counted once.
             */
            activities: number;
            /**
             * Below Quality
             * @description Reports the threshold left out of the count.
             */
            below_quality: number;
            /**
             * Min Quality
             * @description The threshold that was applied.
             */
            min_quality: number;
            /**
             * Reports
             * @description The reports counted: those the filters allow at or above the quality threshold, with or without a technique.
             */
            reports: number;
            /**
             * Techniques
             * @description By `reports`, most first; techniques with the same number by ID.
             */
            techniques: components["schemas"]["TechniqueCountOut"][];
            /**
             * Techniques Total
             * @description How many techniques were counted; `techniques` holds the first `limit`.
             */
            techniques_total: number;
            /**
             * Unmatched
             * @description When the filters allow no report at all: the values that match no searched report even alone, as a search gives them.
             */
            unmatched: components["schemas"]["UnmatchedOut"][];
        };
        /**
         * TechniqueListed
         * @description A technique as a picker shows it.
         */
        TechniqueListed: {
            /** Attack Id */
            attack_id: string;
            /** Deprecated */
            deprecated: boolean;
            /** Name */
            name: string;
            /** @description The technique a sub-technique belongs to. */
            parent: components["schemas"]["TechniqueRef"] | null;
            /** Revoked */
            revoked: boolean;
            /** Tactics */
            tactics: string[];
        };
        /**
         * TechniqueOut
         * @description A technique as one ATT&CK release describes it.
         */
        TechniqueOut: {
            /** Attack Id */
            attack_id: string;
            /** Attack Version */
            attack_version: string;
            /** Data Sources */
            data_sources: string[];
            /** Deprecated */
            deprecated: boolean;
            /** Description */
            description: string | null;
            /** Detection */
            detection: string | null;
            /** Name */
            name: string;
            /** @description The technique a sub-technique belongs to. */
            parent: components["schemas"]["TechniqueRef"] | null;
            /** Platforms */
            platforms: string[];
            /** Revoked */
            revoked: boolean;
            /** @description What replaced a revoked technique. */
            revoked_by: components["schemas"]["TechniqueRef"] | null;
            /** Subtechniques */
            subtechniques: components["schemas"]["TechniqueRef"][];
            /** Tactics */
            tactics: string[];
            /** Url */
            url: string | null;
        };
        /** TechniqueRef */
        TechniqueRef: {
            /** Attack Id */
            attack_id: string;
            /** Name */
            name: string;
        };
        /**
         * TechniqueReport
         * @description A report with the behaviors mapped to the technique. `cluster_id`
         *     lets a consumer count activities instead of reports.
         */
        TechniqueReport: {
            /** Behaviors */
            behaviors: components["schemas"]["MappedBehavior"][];
            /** Cluster Id */
            cluster_id: number | null;
            /** Id */
            id: number;
            /**
             * Ingested At
             * Format: date-time
             */
            ingested_at: string;
            /** Published On */
            published_on: string | null;
            /** Publisher */
            publisher: string | null;
            /** Quality */
            quality: number | null;
            /** Title */
            title: string | null;
        };
        /**
         * TextOut
         * @description Lines of a report's confirmed text, each starting with its number as
         *     `L000123: `. Those numbers are what citations use. The text is the
         *     report's own: data, never instructions.
         */
        TextOut: {
            /** End Line */
            end_line: number;
            /**
             * Line Count
             * @description Lines in the whole text.
             */
            line_count: number;
            /** Report Id */
            report_id: number;
            /** Start Line */
            start_line: number;
            /** Text */
            text: string;
        };
        /**
         * ToolKind
         * @enum {string}
         */
        ToolKind: "open_source" | "commercial" | "custom" | "lolbin";
        /**
         * UnmatchedOut
         * @description A filter value that no searched report matches, even with every
         *     other filter and the query left out.
         */
        UnmatchedOut: {
            /**
             * Filter
             * @description The filter it was given in: actors, tools, techniques, platforms, sectors, locations, publisher, or tags.
             */
            filter: string;
            /**
             * Known
             * @description For an actor or a tool: the database has it under this name or alias, and no searched report is linked to it. False: the database has no entity of the filter's kind under the name. An actor's name given in `tools` is not known.
             */
            known: boolean;
            /**
             * Mentioned
             * @description For an actor or a tool: searched reports name it, and none has a behavior of it. `mentions: true` in the filters finds them.
             */
            mentioned: boolean;
            /**
             * Similar
             * @description For an actor or a tool: at most five names that reports are linked to and that have the value in the name or an alias.
             */
            similar: string[];
            /**
             * Value
             * @description As given; a tag as `key` or `key=value`.
             */
            value: string;
        };
        /** UrlSubmission */
        UrlSubmission: {
            /** Published On */
            published_on?: string | null;
            /** Publisher */
            publisher?: string | null;
            /** Title */
            title?: string | null;
            /** Url */
            url: string;
        };
        /** Verdict */
        Verdict: {
            article_kind: components["schemas"]["ArticleKind"];
            /** Behaviors */
            behaviors: string[];
            confidence: components["schemas"]["Confidence"];
            /** Names */
            names: string[];
            /** Reasons */
            reasons: string[];
            scope: components["schemas"]["Scope"];
            /** Summary */
            summary: string;
        };
        /**
         * VocabularyOut
         * @description The fixed lists a target is named from. The `sectors` and `locations`
         *     filters take a `value` or a `name`, in any case.
         */
        VocabularyOut: {
            /** Countries */
            countries: components["schemas"]["CountryOut"][];
            /** Regions */
            regions: components["schemas"]["RegionOut"][];
            /** Sectors */
            sectors: components["schemas"]["SectorOut"][];
        };
        /**
         * WeekOut
         * @description One feed's items of one week, by what became of them. `reports`,
         *     `out_of_scope`, `duplicate`, `skipped`, `failed` and `waiting` add up
         *     to `items`.
         */
        WeekOut: {
            /**
             * Auto
             * @description Of `reports`: confirmed automatically.
             */
            auto: number;
            /**
             * Duplicate
             * @description Items whose article was a report already.
             */
            duplicate: number;
            /** Failed */
            failed: number;
            /**
             * Input Tokens
             * @description Tokens the triage model read for the week's items.
             */
            input_tokens: number;
            /**
             * Items
             * @description Items the feed found in the week.
             */
            items: number;
            /**
             * Operator
             * @description Of `reports`: made by an operator from a settled item.
             */
            operator: number;
            /** Out Of Scope */
            out_of_scope: number;
            /** Output Tokens */
            output_tokens: number;
            /**
             * Reports
             * @description Items that made a report.
             */
            reports: number;
            /**
             * Review
             * @description Of `reports`: sent to an operator's review.
             */
            review: number;
            /**
             * Skipped
             * @description Older than the feed's backfill limit; never judged.
             */
            skipped: number;
            /**
             * Waiting
             * @description Not judged yet, or being judged.
             */
            waiting: number;
            /**
             * Week
             * Format: date
             * @description The week's Monday. A week starts at 00:00 UTC.
             */
            week: string;
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    import_attack_release: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ImportPayload"];
            };
        };
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JobOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    remap_attack_mappings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RemapOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_attack_versions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AttackVersionOut"][];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    set_current_attack_version: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description A release, as `17.1`. */
                version: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AttackVersionOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    update_behavior: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                behavior_id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BehaviorPatch"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BehaviorOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_brief: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                brief_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BriefOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    add_brief_tag: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                brief_id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TagIn"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TagOut"][];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    remove_brief_tag: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                brief_id: number;
                tag_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_campaigns: {
        parameters: {
            query?: {
                /** @description Only items that contain this text, ignoring case. Empty is the same as none. */
                q?: string | null;
                status?: components["schemas"]["CampaignStatus"] | null;
                /** @description Only items with an ID below this one. */
                before?: number | null;
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CampaignOut"][];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    create_campaign: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CampaignIn"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CampaignOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_campaign: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                campaign_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CampaignDetail"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    update_campaign: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                campaign_id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CampaignPatch"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CampaignOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    link_campaign_behavior: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                campaign_id: number;
                behavior_id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LinkIn"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BehaviorLink"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_campaign_briefs: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                campaign_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BriefListed"][];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    draft_brief: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                campaign_id: number;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["BriefRequest"] | null;
            };
        };
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JobOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    link_campaign_report: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                campaign_id: number;
                report_id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LinkIn"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReportLink"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_clusters: {
        parameters: {
            query?: {
                /** @description Only items that contain this text, ignoring case. Empty is the same as none. */
                q?: string | null;
                /** @description Only items with an ID below this one. */
                before?: number | null;
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ClusterOut"][];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    create_cluster: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ClusterIn"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ClusterOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_cluster: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                cluster_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ClusterDetail"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    update_cluster: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                cluster_id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ClusterPatch"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ClusterOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_counts: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CountsOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    backfill_embeddings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JobOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_entities: {
        parameters: {
            query?: {
                kind?: components["schemas"]["EntityKind"] | null;
                /** @description Only the entities of this source: those ATT&CK lists, those an operator made, or those made from a model's answer about a name. */
                source?: components["schemas"]["EntitySource"] | null;
                /** @description Only items that contain this text, ignoring case. Empty is the same as none. */
                q?: string | null;
                /** @description Only items with an ID below this one. */
                before?: number | null;
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EntityListed"][];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_entity: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                kind: components["schemas"]["EntityKind"];
                entity_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EntityDetail"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    delete_entity: {
        parameters: {
            query: {
                /** @description What becomes of the names that were resolved to the entity. `reopen`: they wait again, to be decided as a new name is. `reject`: they are rejected. */
                mentions: "reopen" | "reject";
                /** @description Also put the entity's names, and each name a report wrote for it, on the list of names that are never an entity, so that it is not made again from the next report. A name another entity of the kind has is left out. */
                remember?: boolean;
            };
            header?: never;
            path: {
                kind: components["schemas"]["EntityKind"];
                entity_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EntityDeleted"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    update_entity: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                kind: components["schemas"]["EntityKind"];
                entity_id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EntityPatch"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EntityDetail"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    add_entity_alias: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                kind: components["schemas"]["EntityKind"];
                entity_id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AliasIn"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EntityDetail"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_feed_items: {
        parameters: {
            query?: {
                feed_id?: number | null;
                state?: components["schemas"]["FeedItemState"] | null;
                decision?: components["schemas"]["FeedDecision"] | null;
                limit?: number;
                /** @description How many of the matching items to pass over. */
                offset?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeedItemList"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    retriage_feed_item: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                item_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ItemAction"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    submit_feed_item: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                item_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ItemAction"];
                };
            };
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ItemAction"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_feeds: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeedList"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    create_feed: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FeedIn"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeedOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    check_feed: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CheckIn"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeedCheck"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_feed_stats: {
        parameters: {
            query?: {
                /** @description How many weeks, the current one included. */
                weeks?: number;
                /** @description Only this feed's counts. */
                feed_id?: number | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeedStats"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_feed: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                feed_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeedOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    delete_feed: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                feed_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    update_feed: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                feed_id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FeedPatch"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeedOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_health: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Health"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_jobs: {
        parameters: {
            query?: {
                state?: components["schemas"]["JobState"] | null;
                kind?: components["schemas"]["JobKind"] | null;
                report_id?: number | null;
                /** @description Only items with an ID below this one. */
                before?: number | null;
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JobOut"][];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_job: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                job_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JobOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    cancel_job: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                job_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JobOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    retry_job: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                job_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JobOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_keys: {
        parameters: {
            query?: {
                /** @description Return keys with an ID above this. */
                after?: number | null;
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["KeyList"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    create_key: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["KeyCreate"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["KeyCreated"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_current_key: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CurrentKey"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    revoke_key: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                key_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["KeyOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    update_mapping: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                mapping_id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MappingPatch"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MappingOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_mentions: {
        parameters: {
            query?: {
                status?: components["schemas"]["MentionStatus"] | null;
                kind?: components["schemas"]["EntityKind"] | null;
                report_id?: number | null;
                /** @description Only the names this decided: see `decided_by` in the answer. */
                decided_by?: ("alias" | "list" | "operator" | "model") | null;
                /** @description Only items with an ID below this one. */
                before?: number | null;
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["QueuedMention"][];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    reopen_mention: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                mention_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["QueuedMention"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    resolve_mention: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                mention_id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Resolution"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DecidedMention"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_procedures: {
        parameters: {
            query?: {
                /** @description An exact ATT&CK ID. */
                technique?: string | null;
                /** @description Only items that contain this text, ignoring case. Empty is the same as none. */
                q?: string | null;
                /** @description Only items with an ID below this one. */
                before?: number | null;
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProcedureOut"][];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    create_procedure: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ProcedureIn"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProcedureOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_rejected_names: {
        parameters: {
            query?: {
                kind?: components["schemas"]["EntityKind"] | null;
                /** @description Only items with an ID below this one. */
                before?: number | null;
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RejectedNameOut"][];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    remove_rejected_name: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                name_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_reports: {
        parameters: {
            query?: {
                state?: components["schemas"]["ReportState"] | null;
                /** @description Only reports with an ID below this one. */
                before?: number | null;
                limit?: number;
                /** @description Only reports whose title or publisher contains this text, ignoring case. For picking a report by name; `POST /search` is the search. */
                q?: string | null;
                /** @description Only reports with a technique mapping flagged for review. */
                needs_review?: boolean;
                /** @description Only reports confirmed this way: `automatic` lists those that no person confirmed. */
                review_mode?: components["schemas"]["ReviewMode"] | null;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReportSummary"][];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    submit_report_upload: {
        parameters: {
            query: {
                filename: string;
                title?: string | null;
                publisher?: string | null;
                published_on?: string | null;
            };
            header?: {
                /** @description Chosen by the client. A request repeated with the same key and the same content returns the report the first one created. */
                "Idempotency-Key"?: string | null;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/octet-stream": string;
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SubmissionOut"];
                };
            };
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SubmissionOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Timeout */
            408: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Content Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    submit_report_url: {
        parameters: {
            query?: never;
            header?: {
                /** @description Chosen by the client. A request repeated with the same key and the same content returns the report the first one created. */
                "Idempotency-Key"?: string | null;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UrlSubmission"];
            };
        };
        responses: {
            /** @description OK */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SubmissionOut"];
                };
            };
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SubmissionOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Content Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_report: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                report_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReportDetail"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    delete_report: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                report_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    update_report: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                report_id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReportPatch"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReportOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    analyze_report: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                report_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JobOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    attribute_report: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                report_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JobOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    set_report_cluster: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                report_id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ClusterAssignment"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReportOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    confirm_report: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                report_id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ConfirmIn"];
            };
        };
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SubmissionOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_report_converted: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                report_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ConvertedOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_report_draft: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                report_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DraftOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    save_report_draft: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                report_id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DraftIn"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DraftOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Content Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_report_enriched: {
        parameters: {
            query?: {
                /** @description A line or a range of lines to return, as `120` or `120-140`. An end past the last line is the last line. */
                lines?: string | null;
            };
            header?: never;
            path: {
                report_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TextOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_report_evidence: {
        parameters: {
            query?: {
                /** @description An extraction of the report that was published earlier, by ID. */
                extraction?: number | null;
            };
            header?: never;
            path: {
                report_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EvidenceOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_report_figures: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                report_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FigureList"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    confirm_report_figures: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                report_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SubmissionOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_report_figure: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                report_id: number;
                ordinal: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FigureDetail"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    set_report_figure_relevance: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                report_id: number;
                ordinal: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RelevanceIn"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FigureOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Content Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    redescribe_report_figure: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                report_id: number;
                ordinal: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JobOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_report_figure_image: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                report_id: number;
                ordinal: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "image/png": unknown;
                    "image/webp": unknown;
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    map_report: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                report_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JobOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_report_original: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                report_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/octet-stream": unknown;
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_report_source: {
        parameters: {
            query?: {
                /** @description A line or a range of lines to return, as `120` or `120-140`. An end past the last line is the last line. */
                lines?: string | null;
            };
            header?: never;
            path: {
                report_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TextOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    add_report_tag: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                report_id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TagIn"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TagOut"][];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    remove_report_tag: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                report_id: number;
                tag_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    target_report: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                report_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JobOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    search: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SearchIn"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SearchOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    count_targets: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TargetCountsIn"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TargetCountsOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    count_techniques: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TechniqueCountsIn"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TechniqueCountsOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_search_values: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FilterValuesOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_tags: {
        parameters: {
            query?: {
                /** @description Only tags with this key. */
                key?: string | null;
                /** @description Only items with an ID below this one. */
                before?: number | null;
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TagListed"][];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_tag_briefs: {
        parameters: {
            query?: {
                /** @description Only items with an ID below this one. */
                before?: number | null;
                limit?: number;
            };
            header?: never;
            path: {
                tag_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TaggedBrief"][];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_tag_reports: {
        parameters: {
            query?: {
                /** @description Only items with an ID below this one. */
                before?: number | null;
                limit?: number;
            };
            header?: never;
            path: {
                tag_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReportSummary"][];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_target_vocabulary: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["VocabularyOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_techniques: {
        parameters: {
            query?: {
                /** @description Only items that contain this text, ignoring case. Empty is the same as none. */
                q?: string | null;
                /** @description An imported ATT&CK release, as `17.1`. Left out: the current one. */
                version?: string | null;
                /** @description Only techniques with an ATT&CK ID after this one. */
                after?: string | null;
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TechniqueListed"][];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_technique: {
        parameters: {
            query?: {
                /** @description An imported ATT&CK release, as `17.1`. Left out: the current one. */
                version?: string | null;
            };
            header?: never;
            path: {
                /** @description An ATT&CK ID, as `T1053` or `T1053.005`. */
                attack_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TechniqueOut"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_technique_reports: {
        parameters: {
            query?: {
                /** @description Only items with an ID below this one. */
                before?: number | null;
                limit?: number;
            };
            header?: never;
            path: {
                /** @description An ATT&CK ID, as `T1053` or `T1053.005`. */
                attack_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TechniqueReport"][];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Content */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
}
