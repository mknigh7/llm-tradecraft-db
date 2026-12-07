// The one place that talks to the service (design 8.6). It adds the key,
// turns an error answer into ApiError, passes a signal through so a request
// can be cancelled, and reads a figure as a blob.
import createClient from "openapi-fetch";
import { ApiError, retryAfterOf } from "./error";
import { isFigureType } from "./figureType";
import { getKey, keyNeeded, setKey } from "./key";
import type { components, paths } from "./schema";

export type Technique = components["schemas"]["TechniqueListed"];
export type CurrentKey = components["schemas"]["CurrentKey"];
export type Job = components["schemas"]["JobOut"];
export type Campaign = components["schemas"]["CampaignOut"];
type ErrorBody = components["schemas"]["ErrorResponse"];

export { ApiError };

function toError(response: Response, body: unknown): ApiError {
  const detail = (body as Partial<ErrorBody> | undefined)?.error;
  const wait = retryAfterOf(response.headers.get("Retry-After"));
  if (detail && typeof detail.code === "string" && typeof detail.message === "string") {
    return new ApiError(response.status, detail.code, detail.message, detail.fields ?? [], wait);
  }
  return new ApiError(
    response.status,
    "no_answer",
    "The service gave no readable answer.",
    [],
    wait,
  );
}

// Every request is made past the browser's cache: it is neither read nor
// written. The service's answers name no lifetime, and a browser may then
// answer a read from a copy it kept. Firefox was seen to: the list of
// figures, read again after a decision, came from the copy made before
// it, and the page showed the figure undecided again.
const http = createClient<paths>({ baseUrl: window.location.origin, cache: "no-store" });

const bearer = (key: string) => `Bearer ${key}`;

http.use({
  onRequest({ request }) {
    // A request that names its own key keeps it: that is how a key is
    // checked before it is stored.
    const key = getKey();
    if (request.headers.has("Authorization")) return request;
    if (key === null) {
      // The tab has no key: the service refused the last one, or none was
      // entered. Nothing is sent without one (design 8.6: a 401 stops
      // polling and further writes). The caller gets the refusal the
      // service would give, and the key dialog is asked for.
      keyNeeded();
      return new Response(
        JSON.stringify({
          error: { code: "unauthenticated", message: "A valid API key is required." },
        }),
        { status: 401, headers: { "Content-Type": "application/json" } },
      );
    }
    request.headers.set("Authorization", bearer(key));
    return request;
  },
  onResponse({ request, response }) {
    // A key the service refuses is dropped, which opens the key dialog
    // (design 8.6). The page that asked still gets its error. Only the key
    // the request was sent with: a late answer for an old key must not
    // remove the one that replaced it.
    const key = getKey();
    if (
      response.status === 401 &&
      key !== null &&
      request.headers.get("Authorization") === bearer(key)
    ) {
      setKey(null);
    }
    return response;
  },
});

/** The result of a call, or an ApiError thrown. A cancelled call rethrows its AbortError. */
async function unwrap<T>(
  call: Promise<{ data?: T; error?: unknown; response: Response }>,
): Promise<T> {
  let result;
  try {
    result = await call;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(0, "no_answer", "The service could not be reached.");
  }
  if (!result.response.ok) throw toError(result.response, result.error);
  return result.data as T;
}

export function currentKey(signal?: AbortSignal): Promise<CurrentKey> {
  return unwrap(http.GET("/keys/current", { signal }));
}

/** Whose key `key` is, asked with that key and not the stored one. Stores nothing. */
export function checkKey(key: string, signal?: AbortSignal): Promise<CurrentKey> {
  return unwrap(http.GET("/keys/current", { headers: { Authorization: bearer(key) }, signal }));
}

export function findTechniques(q: string, signal?: AbortSignal, limit = 20): Promise<Technique[]> {
  return unwrap(http.GET("/techniques", { params: { query: { q, limit } }, signal }));
}

export type ReportRow = components["schemas"]["ReportSummary"];
export type ReportState = components["schemas"]["ReportState"];
export type Counts = components["schemas"]["CountsOut"];
export type AttackVersion = components["schemas"]["AttackVersionOut"];
export type SearchValues = components["schemas"]["FilterValuesOut"];
export type EntityListed = components["schemas"]["EntityListed"];
export type EntityKind = components["schemas"]["EntityKind"];
export type EntitySource = components["schemas"]["EntitySource"];
export type TagListed = components["schemas"]["TagListed"];
export type Cluster = components["schemas"]["ClusterOut"];

/** One page of the reports, newest first. `q` is text the title or the
    publisher must contain; `before` is the ID the page ends before. */
export function listReports(
  query: {
    state?: ReportState;
    q?: string;
    before?: number;
    limit?: number;
    /** Only reports with a technique mapping flagged for a check. */
    needs_review?: boolean;
  },
  signal?: AbortSignal,
): Promise<ReportRow[]> {
  return unwrap(http.GET("/reports", { params: { query }, signal }));
}

/** How many reports are in each state, and how many names wait. */
export function getCounts(signal?: AbortSignal): Promise<Counts> {
  return unwrap(http.GET("/counts", { signal }));
}

/** The imported ATT&CK releases, newest first; one of them is current. */
export function listAttackVersions(signal?: AbortSignal): Promise<AttackVersion[]> {
  return unwrap(http.GET("/attack/versions", { signal }));
}

/** The publishers and platforms of the reports that are searched. */
export function searchValues(signal?: AbortSignal): Promise<SearchValues> {
  return unwrap(http.GET("/search/values", { signal }));
}

export type SearchBody = components["schemas"]["SearchIn"];
export type SearchResult = components["schemas"]["SearchOut"];

/** A search of the published reports (design 7.3a). It is made with POST
    and is a read: it writes nothing, so a page asks again as it does for
    any read. */
export function searchReports(body: SearchBody, signal?: AbortSignal): Promise<SearchResult> {
  return unwrap(http.POST("/search", { body, signal }));
}

/** Entities of one kind, newest first; with `q`, those whose name or an
    alias contains it; with `source`, those ATT&CK lists, an operator
    made, or a model's answer made. */
export function listEntities(
  query: { kind: EntityKind; q?: string; limit?: number; source?: EntitySource },
  signal?: AbortSignal,
): Promise<EntityListed[]> {
  return unwrap(http.GET("/entities", { params: { query }, signal }));
}

/** The tags in use, newest first; with `key`, those of that key. */
export function listTags(
  query: { key?: string; limit?: number },
  signal?: AbortSignal,
): Promise<TagListed[]> {
  return unwrap(http.GET("/tags", { params: { query }, signal }));
}

export function listClusters(query: { limit?: number }, signal?: AbortSignal): Promise<Cluster[]> {
  return unwrap(http.GET("/clusters", { params: { query }, signal }));
}

/** A figure's picture. The caller owns the blob and any object URL made from it. */
export async function figureImage(
  reportId: number,
  ordinal: number,
  signal?: AbortSignal,
): Promise<Blob> {
  const blob = await unwrap(
    http.GET("/reports/{report_id}/figures/{ordinal}/image", {
      params: { path: { report_id: reportId, ordinal } },
      parseAs: "blob",
      cache: "no-store",
      signal,
    }),
  );
  if (!isFigureType(blob.type)) {
    throw new ApiError(200, "no_answer", "The service did not answer with a picture.");
  }
  return blob;
}

export type Draft = components["schemas"]["DraftOut"];
export type CampaignPatch = components["schemas"]["CampaignPatch"];

export function listJobs(signal?: AbortSignal): Promise<Job[]> {
  return unwrap(http.GET("/jobs", { signal }));
}

export function getJob(id: number, signal?: AbortSignal): Promise<Job> {
  return unwrap(http.GET("/jobs/{job_id}", { params: { path: { job_id: id } }, signal }));
}

export function retryJob(id: number): Promise<Job> {
  return unwrap(http.POST("/jobs/{job_id}/retry", { params: { path: { job_id: id } } }));
}

export function updateCampaign(id: number, body: CampaignPatch): Promise<Campaign> {
  return unwrap(
    http.PATCH("/campaigns/{campaign_id}", { params: { path: { campaign_id: id } }, body }),
  );
}

export function saveDraft(reportId: number, markdown: string, revision: number): Promise<Draft> {
  return unwrap(
    http.PUT("/reports/{report_id}/draft", {
      params: { path: { report_id: reportId } },
      body: { markdown, revision },
    }),
  );
}

// A report's page: the report, its evidence and what the evidence's panels
// read.
export type Report = components["schemas"]["ReportDetail"];
export type Evidence = components["schemas"]["EvidenceOut"];
export type NumberedText = components["schemas"]["TextOut"];
export type FigureDetail = components["schemas"]["FigureDetail"];
export type TechniqueDetail = components["schemas"]["TechniqueOut"];
export type TechniqueReport = components["schemas"]["TechniqueReport"];
export type Procedure = components["schemas"]["ProcedureOut"];

/** A report: its details and state, its newest job, and a summary of its evidence. */
export function getReport(id: number, signal?: AbortSignal): Promise<Report> {
  return unwrap(http.GET("/reports/{report_id}", { params: { path: { report_id: id } }, signal }));
}

/** The evidence of the report's active extraction. A report without one is a conflict. */
export function getEvidence(id: number, signal?: AbortSignal): Promise<Evidence> {
  return unwrap(
    http.GET("/reports/{report_id}/evidence", { params: { path: { report_id: id } }, signal }),
  );
}

/** Lines of the confirmed text, numbered as the service numbers them.
    `lines` is `120` or `120-140`. */
export function getSourceLines(
  id: number,
  lines: string,
  signal?: AbortSignal,
): Promise<NumberedText> {
  return unwrap(
    http.GET("/reports/{report_id}/source", {
      params: { path: { report_id: id }, query: { lines } },
      signal,
    }),
  );
}

/** The whole confirmed text, numbered: what the Full text tab shows and
    citations point at. A report whose text is not confirmed is a conflict. */
export function getSource(id: number, signal?: AbortSignal): Promise<NumberedText> {
  return unwrap(
    http.GET("/reports/{report_id}/source", { params: { path: { report_id: id } }, signal }),
  );
}

export type FigureList = components["schemas"]["FigureList"];
export type FigureRow = components["schemas"]["FigureOut"];

/** A report's figures in document order, without their descriptions. */
export function listFigures(id: number, signal?: AbortSignal): Promise<FigureList> {
  return unwrap(
    http.GET("/reports/{report_id}/figures", { params: { path: { report_id: id } }, signal }),
  );
}

/** The whole numbered text with each relevant figure's description after its line. */
export function getEnriched(id: number, signal?: AbortSignal): Promise<NumberedText> {
  return unwrap(
    http.GET("/reports/{report_id}/enriched", { params: { path: { report_id: id } }, signal }),
  );
}

/** A figure's row with its description and transcribed text. */
export function getFigure(id: number, ordinal: number, signal?: AbortSignal): Promise<FigureDetail> {
  return unwrap(
    http.GET("/reports/{report_id}/figures/{ordinal}", {
      params: { path: { report_id: id, ordinal } },
      signal,
    }),
  );
}

/** The name a download is saved under, from the service's
    `Content-Disposition`, with nothing in it but letters, digits, dots,
    hyphens and underscores; `fallback` when the header names none. */
function downloadName(header: string | null, fallback: string): string {
  const named = /filename="([^"]*)"/.exec(header ?? "")?.[1] ?? "";
  const safe = named.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._]+|[._]+$/g, "");
  return safe === "" ? fallback : safe.slice(0, 150);
}

/** The original file of a report, as the service stored it, with the name
    to save it under. The caller owns the blob. Operators only. */
export async function reportOriginal(
  id: number,
  signal?: AbortSignal,
): Promise<{ blob: Blob; filename: string }> {
  let result;
  try {
    result = await http.GET("/reports/{report_id}/original", {
      params: { path: { report_id: id } },
      parseAs: "blob",
      cache: "no-store",
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(0, "no_answer", "The service could not be reached.");
  }
  if (!result.response.ok) throw toError(result.response, result.error);
  return {
    blob: result.data as unknown as Blob,
    filename: downloadName(
      result.response.headers.get("Content-Disposition"),
      `report-${id}-original`,
    ),
  };
}

/** What a release says of a technique: the current one, or the one `version` names. */
export function getTechnique(
  attackId: string,
  version: string | null,
  signal?: AbortSignal,
): Promise<TechniqueDetail> {
  return unwrap(
    http.GET("/techniques/{attack_id}", {
      params: { path: { attack_id: attackId }, query: version === null ? {} : { version } },
      signal,
    }),
  );
}

/** The reports with a behavior mapped to the technique, newest first. */
export function listTechniqueReports(
  attackId: string,
  limit: number,
  signal?: AbortSignal,
): Promise<TechniqueReport[]> {
  return unwrap(
    http.GET("/techniques/{attack_id}/reports", {
      params: { path: { attack_id: attackId }, query: { limit } },
      signal,
    }),
  );
}

/** The procedures of one technique, newest first. */
export function listProcedures(
  technique: string,
  limit: number,
  signal?: AbortSignal,
): Promise<Procedure[]> {
  return unwrap(http.GET("/procedures", { params: { query: { technique, limit } }, signal }));
}

// What changes a report. Each is the operator's, and none is ever sent
// again by the page: a function here makes one request.
export type ReportOut = components["schemas"]["ReportOut"];
export type ReportPatch = components["schemas"]["ReportPatch"];
export type Tag = components["schemas"]["TagOut"];
export type TagIn = components["schemas"]["TagIn"];
export type BehaviorOut = components["schemas"]["BehaviorOut"];
export type BehaviorPatch = components["schemas"]["BehaviorPatch"];
export type MappingOut = components["schemas"]["MappingOut"];
export type ProcedureIn = components["schemas"]["ProcedureIn"];
export type ReportLink = components["schemas"]["ReportLink"];

/** Changes a report's details or its score override. A field left out
    is unchanged; one given as null is cleared. */
export function updateReport(id: number, body: ReportPatch): Promise<ReportOut> {
  return unwrap(http.PATCH("/reports/{report_id}", { params: { path: { report_id: id } }, body }));
}

/** Applies a tag to a report, and answers with the report's tags. */
export function addReportTag(id: number, body: TagIn): Promise<Tag[]> {
  return unwrap(
    http.POST("/reports/{report_id}/tags", { params: { path: { report_id: id } }, body }),
  );
}

export function removeReportTag(id: number, tagId: number): Promise<void> {
  return unwrap(
    http.DELETE("/reports/{report_id}/tags/{tag_id}", {
      params: { path: { report_id: id, tag_id: tagId } },
    }),
  ) as Promise<void>;
}

/** Puts a report in a cluster; null takes it out of its cluster. */
export function setReportCluster(id: number, clusterId: number | null): Promise<ReportOut> {
  return unwrap(
    http.PUT("/reports/{report_id}/cluster", {
      params: { path: { report_id: id } },
      body: { cluster_id: clusterId },
    }),
  );
}

/** Sets or takes back a behavior's verified mark, or links and unlinks procedures. */
export function updateBehavior(id: number, body: BehaviorPatch): Promise<BehaviorOut> {
  return unwrap(
    http.PATCH("/behaviors/{behavior_id}", { params: { path: { behavior_id: id } }, body }),
  );
}

/** Clears a mapping's review flag: the one change the service takes. */
export function clearMappingCheck(id: number): Promise<MappingOut> {
  return unwrap(
    http.PATCH("/mappings/{mapping_id}", {
      params: { path: { mapping_id: id } },
      body: { needs_review: false },
    }),
  );
}

export function createProcedure(body: ProcedureIn): Promise<Procedure> {
  return unwrap(http.POST("/procedures", { body }));
}

/** The campaigns, newest first. */
export function listCampaigns(query: { limit?: number }, signal?: AbortSignal): Promise<Campaign[]> {
  return unwrap(http.GET("/campaigns", { params: { query }, signal }));
}

/** Links a report to a campaign, or unlinks it. */
export function linkCampaignReport(
  campaignId: number,
  reportId: number,
  linked: boolean,
): Promise<ReportLink> {
  return unwrap(
    http.PUT("/campaigns/{campaign_id}/reports/{report_id}", {
      params: { path: { campaign_id: campaignId, report_id: reportId } },
      body: { linked },
    }),
  );
}

/** Queues an extraction of a ready report, and answers with the job. */
export function analyzeReport(id: number): Promise<Job> {
  return unwrap(http.POST("/reports/{report_id}/analyses", { params: { path: { report_id: id } } }));
}

/** Queues a technique mapping of a ready report, and answers with the job. */
export function mapReport(id: number): Promise<Job> {
  return unwrap(http.POST("/reports/{report_id}/mappings", { params: { path: { report_id: id } } }));
}

export function deleteReport(id: number): Promise<void> {
  return unwrap(
    http.DELETE("/reports/{report_id}", { params: { path: { report_id: id } } }),
  ) as Promise<void>;
}

// Adding a report and the review queue. None of these writes is ever sent
// again by the page.
export type Submission = components["schemas"]["SubmissionOut"];
export type UrlSubmission = components["schemas"]["UrlSubmission"];
export type UploadQuery = {
  filename: string;
  title?: string;
  publisher?: string;
  published_on?: string;
};
export type QueuedMention = components["schemas"]["QueuedMention"];
export type DecidedMention = components["schemas"]["DecidedMention"];
export type MentionCandidate = components["schemas"]["CandidateOut"];
// `remember` has a default, so it need not be sent.
export type Resolution = Omit<components["schemas"]["Resolution"], "remember"> & {
  remember?: boolean;
};

/** Adds a report by its address. The service fetches nothing now: it
    answers with the report and the ingest job it queued. */
export function submitReportUrl(body: UrlSubmission): Promise<Submission> {
  return unwrap(http.POST("/reports/url", { body }));
}

/** Adds a report as a file. The request body is the file itself, not a
    form (design 6.10); its name and the details are query parameters.
    The type sent is the file's own, as the browser knows it. */
export function submitReportUpload(query: UploadQuery, file: Blob): Promise<Submission> {
  return unwrap(
    http.POST("/reports/upload", {
      params: { query },
      // The document types the body as text; it is the file's bytes.
      body: file as unknown as string,
      bodySerializer: (body) => body as unknown as Blob,
      headers: { "Content-Type": file.type === "" ? "application/octet-stream" : file.type },
    }),
  );
}

/** Names of published evidence, newest first: those no entity was chosen
    for, or those a model's answer decided, resolved and rejected alike.
    `before` is the ID the page ends before. */
export function listMentions(
  query: ({ status: "unresolved" } | { decided_by: "model" }) & { limit: number; before?: number },
  signal?: AbortSignal,
): Promise<QueuedMention[]> {
  return unwrap(http.GET("/mentions", { params: { query }, signal }));
}

/** Puts a decided name back to waiting and removes the link its decision
    made. From then on only an operator decides it. */
export function reopenMention(id: number): Promise<QueuedMention> {
  return unwrap(
    http.POST("/mentions/{mention_id}/reopen", { params: { path: { mention_id: id } } }),
  );
}

/** Decides what a name is: an entity, a new one, or none. It cannot be undone. */
export function resolveMention(id: number, body: Resolution): Promise<DecidedMention> {
  return unwrap(
    http.POST("/mentions/{mention_id}/resolve", {
      params: { path: { mention_id: id } },
      // The generated type asks for `remember`; the service has a default.
      body: body as components["schemas"]["Resolution"],
    }),
  );
}

// Confirm text: the draft under review, the converter's output it started
// from, and the confirmation that freezes it.
export type Converted = components["schemas"]["ConvertedOut"];

/** The draft and the revision to name when saving or confirming. */
export function getDraft(id: number, signal?: AbortSignal): Promise<Draft> {
  return unwrap(
    http.GET("/reports/{report_id}/draft", { params: { path: { report_id: id } }, signal }),
  );
}

/** The converter's output, which no save changes. */
export function getConverted(id: number, signal?: AbortSignal): Promise<Converted> {
  return unwrap(
    http.GET("/reports/{report_id}/converted", { params: { path: { report_id: id } }, signal }),
  );
}

/** Confirms the draft the service holds at `revision`: its text is frozen
    and figure capture is queued. */
export function confirmReport(id: number, revision: number): Promise<Submission> {
  return unwrap(
    http.POST("/reports/{report_id}/confirm", {
      params: { path: { report_id: id } },
      body: { revision },
    }),
  );
}

// Select figures: the operator's decision on one figure, and the
// confirmation that ends the selection.
export type FigureDecision = components["schemas"]["RelevanceIn"]["relevance"];

/** Marks a figure relevant ("Keep") or irrelevant ("Drop"), while the
    report awaits figure selection. Answers the figure as stored. */
export function setFigureRelevance(
  id: number,
  ordinal: number,
  relevance: FigureDecision,
): Promise<FigureRow> {
  return unwrap(
    http.PUT("/reports/{report_id}/figures/{ordinal}", {
      params: { path: { report_id: id, ordinal } },
      body: { relevance },
    }),
  );
}

/** Ends figure selection: every figure must be decided. The enrichment
    of the relevant figures is queued, or extraction when none is. */
export function confirmFigures(id: number): Promise<Submission> {
  return unwrap(
    http.POST("/reports/{report_id}/figures/confirm", { params: { path: { report_id: id } } }),
  );
}

// The campaign pages. `listCampaigns`, `updateCampaign`,
// `linkCampaignReport` and `retryJob` are above. None of these writes is
// ever sent again by the page.
export type CampaignDetail = components["schemas"]["CampaignDetail"];
export type CampaignIn = components["schemas"]["CampaignIn"];
export type BriefListed = components["schemas"]["BriefListed"];
export type BehaviorLink = components["schemas"]["BehaviorLink"];

/** A campaign with its linked reports, their linked behaviors, and its
    newest drafting job. */
export function getCampaign(id: number, signal?: AbortSignal): Promise<CampaignDetail> {
  return unwrap(
    http.GET("/campaigns/{campaign_id}", { params: { path: { campaign_id: id } }, signal }),
  );
}

export function createCampaign(body: CampaignIn): Promise<Campaign> {
  return unwrap(http.POST("/campaigns", { body }));
}

/** Chooses a behavior for a campaign, or takes it out. Its report must
    be linked, and only a behavior of published evidence can be linked. */
export function linkCampaignBehavior(
  campaignId: number,
  behaviorId: number,
  linked: boolean,
): Promise<BehaviorLink> {
  return unwrap(
    http.PUT("/campaigns/{campaign_id}/behaviors/{behavior_id}", {
      params: { path: { campaign_id: campaignId, behavior_id: behaviorId } },
      body: { linked },
    }),
  );
}

/** Every version of a campaign's brief, newest first. A draft that is
    under way is not among them. */
export function listCampaignBriefs(id: number, signal?: AbortSignal): Promise<BriefListed[]> {
  return unwrap(
    http.GET("/campaigns/{campaign_id}/briefs", { params: { path: { campaign_id: id } }, signal }),
  );
}

/** Queues the draft of a new brief version from these linked reports,
    and answers with the job. */
export function draftBrief(id: number, reportIds: number[]): Promise<Job> {
  return unwrap(
    http.POST("/campaigns/{campaign_id}/briefs", {
      params: { path: { campaign_id: id } },
      body: { report_ids: reportIds },
    }),
  );
}

// The brief page. `listCampaignBriefs` and `getSourceLines` are above.
// Neither write is ever sent again by the page.
export type Brief = components["schemas"]["BriefOut"];
export type TaggedBrief = components["schemas"]["TaggedBrief"];

/** One version of a campaign's brief: the outline as drafted, its source
    reports, and the behaviors its steps refer to as they are now. */
export function getBrief(id: number, signal?: AbortSignal): Promise<Brief> {
  return unwrap(http.GET("/briefs/{brief_id}", { params: { path: { brief_id: id } }, signal }));
}

/** The briefs that carry a tag, newest first. */
export function listTagBriefs(
  tagId: number,
  query: { limit?: number },
  signal?: AbortSignal,
): Promise<TaggedBrief[]> {
  return unwrap(
    http.GET("/tags/{tag_id}/briefs", { params: { path: { tag_id: tagId }, query }, signal }),
  );
}

/** Applies a tag to a brief, creating the tag if it is new, and answers
    with the brief's tags. */
export function addBriefTag(id: number, body: TagIn): Promise<Tag[]> {
  return unwrap(http.POST("/briefs/{brief_id}/tags", { params: { path: { brief_id: id } }, body }));
}

export function removeBriefTag(id: number, tagId: number): Promise<void> {
  return unwrap(
    http.DELETE("/briefs/{brief_id}/tags/{tag_id}", {
      params: { path: { brief_id: id, tag_id: tagId } },
    }),
  ) as Promise<void>;
}

// Entities and clusters. `listEntities`, `listClusters`, `getCounts`,
// `listReports` and `setReportCluster` are above. No write is ever sent
// again by the page.
export type EntityDetail = components["schemas"]["EntityDetail"];
export type EntityPatch = components["schemas"]["EntityPatch"];
export type ToolKind = components["schemas"]["ToolKind"];
export type LinkedReport = components["schemas"]["LinkedReport"];
export type LinkedMention = components["schemas"]["LinkedMention"];
export type ClusterDetail = components["schemas"]["ClusterDetail"];
export type ClusterPatch = components["schemas"]["ClusterPatch"];

/** An actor, tool or malware with its aliases and the reports linked to it. */
export function getEntity(kind: EntityKind, id: number, signal?: AbortSignal): Promise<EntityDetail> {
  return unwrap(
    http.GET("/entities/{kind}/{entity_id}", {
      params: { path: { kind, entity_id: id } },
      signal,
    }),
  );
}

export type EntityDeleted = components["schemas"]["EntityDeleted"];

/** Deletes an entity that was made here, with its aliases and its links.
    The names that were resolved to it are decided again (`reopen`) or
    rejected; with `remember` its names are never an entity again. */
export function deleteEntity(
  kind: EntityKind,
  id: number,
  query: { mentions: "reopen" | "reject"; remember?: boolean },
): Promise<EntityDeleted> {
  return unwrap(
    http.DELETE("/entities/{kind}/{entity_id}", {
      params: { path: { kind, entity_id: id }, query },
    }),
  );
}

/** Gives an entity another name it is known by, and answers with the entity. */
export function addEntityAlias(kind: EntityKind, id: number, alias: string): Promise<EntityDetail> {
  return unwrap(
    http.POST("/entities/{kind}/{entity_id}/aliases", {
      params: { path: { kind, entity_id: id } },
      body: { alias },
    }),
  );
}

/** Sets a tool's kind and an entity's notes: a field left out is not
    changed, null clears it. */
export function updateEntity(kind: EntityKind, id: number, body: EntityPatch): Promise<EntityDetail> {
  return unwrap(
    http.PATCH("/entities/{kind}/{entity_id}", {
      params: { path: { kind, entity_id: id } },
      body,
    }),
  );
}

/** A cluster with its reports and their evidence side by side. */
export function getCluster(id: number, signal?: AbortSignal): Promise<ClusterDetail> {
  return unwrap(
    http.GET("/clusters/{cluster_id}", { params: { path: { cluster_id: id } }, signal }),
  );
}

export function createCluster(name: string): Promise<Cluster> {
  return unwrap(http.POST("/clusters", { body: { name } }));
}

/** Renames a cluster or changes its notes: a field left out is not
    changed, `notes` null clears them. */
export function updateCluster(id: number, body: ClusterPatch): Promise<Cluster> {
  return unwrap(
    http.PATCH("/clusters/{cluster_id}", { params: { path: { cluster_id: id } }, body }),
  );
}

// Jobs and ATT&CK releases.

export type JobKind = components["schemas"]["JobKind"];
export type JobState = components["schemas"]["JobState"];
export type ImportSummary = components["schemas"]["ImportSummary"];
export type ImportBody = components["schemas"]["ImportPayload"];
export type Remap = components["schemas"]["RemapOut"];

/** Jobs, newest first: of one state, one kind or one report when the
    query says so. For operators. */
export function findJobs(
  query: { state?: JobState; kind?: JobKind; report_id?: number; before?: number; limit?: number },
  signal?: AbortSignal,
): Promise<Job[]> {
  return unwrap(http.GET("/jobs", { params: { query }, signal }));
}

/** Cancels a queued or running job; the job as it then is. A job that
    has finished is the service's conflict. */
export function cancelJob(id: number): Promise<Job> {
  return unwrap(http.POST("/jobs/{job_id}/cancel", { params: { path: { job_id: id } } }));
}

/** Queues the import of one Enterprise ATT&CK release; the queued job. */
export function importAttackRelease(body: ImportBody): Promise<Job> {
  return unwrap(http.POST("/attack/imports", { body }));
}

/** Makes an imported release the one new mappings are made against. */
export function makeAttackCurrent(version: string): Promise<AttackVersion> {
  return unwrap(
    http.POST("/attack/versions/{version}/current", { params: { path: { version } } }),
  );
}

/** Queues one remap job for each report whose mappings are on a release
    older than the current one; what was queued and what was left out. */
export function remapAttackMappings(): Promise<Remap> {
  return unwrap(http.POST("/attack/remaps"));
}

// Feed intake (design 6.12): the feeds, a check of an address, the weekly
// counts, and a feed's articles. Every key may read the feeds and their
// counts; the articles and every write are an operator's.
export type Feed = components["schemas"]["FeedOut"];
export type FeedList = components["schemas"]["FeedList"];
export type FeedIn = components["schemas"]["FeedIn"];
export type FeedPatch = components["schemas"]["FeedPatch"];
export type FeedKind = components["schemas"]["FeedKind"];
export type FeedCheck = components["schemas"]["FeedCheck"];
export type FeedStats = components["schemas"]["FeedStats"];
export type FeedWeek = components["schemas"]["WeekOut"];
export type FeedItem = components["schemas"]["FeedItemOut"];
export type FeedItemList = components["schemas"]["FeedItemList"];
export type FeedItemState = components["schemas"]["FeedItemState"];
export type FeedItemAction = components["schemas"]["ItemAction"];

/** Every feed, in the order they were added, and the settings of the
    service they stand under. A feed's whole address is given to an
    operator's key only. */
export function listFeeds(signal?: AbortSignal): Promise<FeedList> {
  return unwrap(http.GET("/feeds", { signal }));
}

export function getFeed(id: number, signal?: AbortSignal): Promise<Feed> {
  return unwrap(http.GET("/feeds/{feed_id}", { params: { path: { feed_id: id } }, signal }));
}

/** What each feed found, week by week, over the last `weeks` weeks; of
    one feed with `feed_id`. Only weeks and feeds with items are listed. */
export function feedStats(
  query: { weeks: number; feed_id?: number },
  signal?: AbortSignal,
): Promise<FeedStats> {
  return unwrap(http.GET("/feeds/stats", { params: { query }, signal }));
}

/** Adds a feed. The service does not read its address. */
export function createFeed(body: FeedIn): Promise<Feed> {
  return unwrap(http.POST("/feeds", { body }));
}

/** Changes what is given and nothing else; the feed as it then is. */
export function updateFeed(id: number, body: FeedPatch): Promise<Feed> {
  return unwrap(http.PATCH("/feeds/{feed_id}", { params: { path: { feed_id: id } }, body }));
}

/** Deletes a feed with its articles and the verdicts on them. Its reports stay. */
export function deleteFeed(id: number): Promise<void> {
  return unwrap(
    http.DELETE("/feeds/{feed_id}", { params: { path: { feed_id: id } } }),
  ) as Promise<void>;
}

/** Reads the feed at an address once and stores nothing. An address that
    cannot be read as a feed is an answer (`failure`), not an error. */
export function checkFeed(url: string): Promise<FeedCheck> {
  return unwrap(http.POST("/feeds/check", { body: { url } }));
}

/** A feed's articles, newest first, with the count of all of them. */
export function listFeedItems(
  query: { feed_id: number; limit: number; offset?: number },
  signal?: AbortSignal,
): Promise<FeedItemList> {
  return unwrap(http.GET("/feed-items", { params: { query }, signal }));
}

/** Makes a report of an article that was left out or failed. `job` is
    null when the article is a report already. */
export function submitFeedItem(id: number): Promise<FeedItemAction> {
  return unwrap(http.POST("/feed-items/{item_id}/submit", { params: { path: { item_id: id } } }));
}

/** Queues a new triage job for an article that was left out or failed. */
export function retriageFeedItem(id: number): Promise<FeedItemAction> {
  return unwrap(http.POST("/feed-items/{item_id}/retriage", { params: { path: { item_id: id } } }));
}
