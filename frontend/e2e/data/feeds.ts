// What the three feed pages read, as the API gives it: the sample feeds,
// weeks and articles of the canvas's Feeds, Feed and AddFeed artboards
// (Version 56), and a `Service` that stores what is written, so that
// what is read afterwards has it.
import type { components } from "../../src/api/schema";
import { empty, refuse, reply, type Api, type Call, type Reply } from "../support/api";

type Schemas = components["schemas"];
export type Feed = Schemas["FeedOut"];
export type FeedList = Schemas["FeedList"];
export type Intake = Schemas["IntakeOut"];
export type FeedStats = Schemas["FeedStats"];
export type Week = Schemas["WeekOut"];
export type Item = Schemas["FeedItemOut"];
export type ItemList = Schemas["FeedItemList"];
export type Check = Schemas["FeedCheck"];
export type FeedIn = Schemas["FeedIn"];
export type FeedPatch = Schemas["FeedPatch"];
export type Action = Schemas["ItemAction"];
export type Job = Schemas["JobOut"];
type Verdict = NonNullable<Item["verdict"]>;

/** The artboards' "now": the afternoon of Thursday 19 November 2026. */
export const NOW = new Date("2026-11-19T14:20:00Z");
/** The Monday of the first of the thirteen weeks that end with that week. */
export const SINCE = "2026-08-24T00:00:00Z";
export const INTAKE: Intake = { feeds_enabled: true, auto_confirm: true, review_queue: true };

const copy = <T>(value: T): T => structuredClone(value);
const at = (day: string, time: string) => `${day}T${time}:00Z`;

export function feed(id: number, name: string, more: Partial<Feed> = {}): Feed {
  return {
    id,
    name,
    host: "vendor.example",
    url: "https://vendor.example/feed/",
    kind: "primary",
    enabled: true,
    auto_confirm: true,
    poll_minutes: 60,
    backfill_limit: 5,
    notes: null,
    next_poll_at: at("2026-11-19", "15:05"),
    last_polled_at: at("2026-11-19", "14:05"),
    last_success_at: at("2026-11-19", "14:05"),
    last_error: null,
    consecutive_failures: 0,
    created_at: at("2026-08-12", "09:30"),
    items: 0,
    last_item_at: null,
    ...more,
  };
}

/** The feed the Feed artboard draws. */
export const ID = 1;
export const VENDOR_ONE = "Sample Vendor One threat research";
export const NEWS_WIRE = "Sample News Wire";

// The artboard's rows, in the order they were added. Each `w` is thirteen
// weeks, oldest first, of: confirmed automatically, sent to review, no report.
const DRAWN: { feed: Feed; w: number[] }[] = [
  {
    feed: feed(1, VENDOR_ONE, {
      host: "research.vendor-one.example",
      url: "https://research.vendor-one.example/feed/",
      notes: "The vendor's research team: campaign write-ups with endpoint detail.",
      items: 61,
      last_item_at: at("2026-11-18", "16:05"),
    }),
    w: [1,0,2, 2,1,1, 1,1,2, 3,0,1, 2,0,2, 1,1,1, 2,1,3, 3,1,1, 2,0,2, 1,1,2, 3,1,1, 2,1,2, 3,0,1],
  },
  {
    feed: feed(2, "Sample Vendor Two labs", {
      host: "labs.vendor-two.example",
      url: "https://labs.vendor-two.example/rss",
      last_polled_at: at("2026-11-19", "14:10"),
      items: 30,
      last_item_at: at("2026-11-17", "10:10"),
    }),
    w: [1,0,1, 0,1,2, 1,0,1, 2,0,1, 1,1,0, 1,0,2, 0,0,1, 2,1,1, 1,0,1, 1,0,2, 2,0,1, 1,1,1, 2,0,0],
  },
  {
    feed: feed(3, "Sample Security News Daily", {
      host: "feeds.news-daily.example",
      url: "https://feeds.news-daily.example/all.xml",
      kind: "aggregator",
      auto_confirm: false,
      poll_minutes: 30,
      last_polled_at: at("2026-11-19", "14:20"),
      items: 414,
      last_item_at: at("2026-11-19", "13:50"),
    }),
    w: [0,2,28, 0,3,31, 0,1,27, 0,2,30, 0,4,29, 0,2,33, 0,3,26, 0,1,30, 0,2,31, 0,3,28, 0,2,32, 0,4,27, 0,3,30],
  },
  {
    feed: feed(4, "Sample Researcher blog", {
      host: "researcher.example",
      url: "https://researcher.example/atom.xml",
      poll_minutes: 240,
      last_polled_at: at("2026-11-19", "12:00"),
      items: 7,
      last_item_at: at("2026-11-12", "12:00"),
    }),
    w: [0,0,0, 1,0,0, 0,0,0, 1,0,0, 0,0,1, 1,0,0, 0,0,0, 0,1,0, 1,0,0, 0,0,0, 1,0,0, 1,0,0, 0,0,0],
  },
  {
    feed: feed(5, "Sample Vendor Three blog", {
      host: "blog.vendor-three.example",
      url: "https://blog.vendor-three.example/feed",
      auto_confirm: false,
      last_polled_at: at("2026-11-19", "14:02"),
      items: 55,
      last_item_at: at("2026-11-18", "09:02"),
    }),
    w: [0,1,3, 0,0,4, 0,2,2, 0,1,3, 0,1,5, 0,0,3, 0,2,4, 0,1,2, 0,1,4, 0,0,3, 0,2,3, 0,1,4, 0,1,2],
  },
  {
    feed: feed(6, NEWS_WIRE, {
      host: "wire.example",
      url: "https://wire.example/feed?token=subscriber-secret",
      kind: "aggregator",
      auto_confirm: false,
      last_polled_at: at("2026-11-19", "13:40"),
      last_success_at: at("2026-11-17", "13:40"),
      last_error: "feed_invalid: The address did not answer with an RSS, Atom or RDF feed.",
      consecutive_failures: 3,
      items: 186,
      last_item_at: at("2026-11-17", "13:40"),
    }),
    w: [0,1,14, 0,2,16, 0,0,15, 0,1,13, 0,1,17, 0,2,12, 0,0,16, 0,1,15, 0,1,14, 0,0,13, 0,1,16, 0,1,11, 0,0,4],
  },
  {
    feed: feed(7, "Sample Vendor Four advisories", {
      host: "advisories.vendor-four.example",
      url: "https://advisories.vendor-four.example/rss.xml",
      auto_confirm: false,
      enabled: false,
      poll_minutes: 120,
      last_polled_at: at("2026-10-16", "09:00"),
      last_success_at: at("2026-10-16", "09:00"),
      next_poll_at: at("2026-10-16", "11:00"),
      items: 52,
      last_item_at: at("2026-10-16", "09:00"),
    }),
    w: [0,0,6, 0,1,7, 0,0,5, 0,0,8, 0,0,6, 0,1,7, 0,0,6, 0,0,5, 0,0,0, 0,0,0, 0,0,0, 0,0,0, 0,0,0],
  },
  {
    feed: feed(8, "Sample Vendor Five research", {
      host: "vendor-five.example",
      url: "https://vendor-five.example/research/feed",
      last_polled_at: null,
      last_success_at: null,
      next_poll_at: null,
      created_at: at("2026-11-19", "14:00"),
    }),
    w: Array<number>(39).fill(0),
  },
];

export const FEEDS: Feed[] = DRAWN.map((row) => row.feed);

/** What the triage of one article costs in the samples: 17,820 tokens. */
const INPUT = 17_000;
const OUTPUT = 820;

export function week(monday: string, more: Partial<Week> = {}): Week {
  return {
    week: monday,
    items: 0,
    reports: 0,
    auto: 0,
    review: 0,
    operator: 0,
    out_of_scope: 0,
    duplicate: 0,
    skipped: 0,
    failed: 0,
    waiting: 0,
    input_tokens: 0,
    output_tokens: 0,
    ...more,
  };
}

/** The Mondays of the thirteen weeks from `SINCE`. */
export const MONDAYS: string[] = Array.from({ length: 13 }, (_, index) =>
  new Date(Date.parse(SINCE) + index * 7 * 86_400_000).toISOString().slice(0, 10),
);

function weeksOf(w: number[]): Week[] {
  return MONDAYS.flatMap((monday, index) => {
    const [auto, review, none] = [w[index * 3]!, w[index * 3 + 1]!, w[index * 3 + 2]!];
    const items = auto + review + none;
    // As the service does: a week with nothing found is not listed.
    if (items === 0) return [];
    return [
      week(monday, {
        items,
        reports: auto + review,
        auto,
        review,
        out_of_scope: none,
        input_tokens: items * INPUT,
        output_tokens: items * OUTPUT,
      }),
    ];
  });
}

/** `GET /feeds/stats?weeks=13`, of every feed or of one. */
export function stats(feedId?: number): FeedStats {
  return {
    since: SINCE,
    weeks: 13,
    feeds: DRAWN.filter((row) => feedId === undefined || row.feed.id === feedId)
      .map((row) => ({ feed_id: row.feed.id, weeks: weeksOf(row.w) }))
      .filter((one) => one.weeks.length > 0),
  };
}

// The articles of the Feed artboard.

const verdict = (
  scope: Verdict["scope"],
  confidence: Verdict["confidence"],
  kind: Verdict["article_kind"],
  summary: string,
  reasons: string[],
): Verdict => ({
  scope,
  confidence,
  article_kind: kind,
  summary,
  reasons,
  behaviors: [],
  names: [],
});

export function item(id: number, title: string, more: Partial<Item> = {}): Item {
  return {
    id,
    feed_id: ID,
    feed_name: VENDOR_ONE,
    title,
    link: `https://research.vendor-one.example/2026/11/item-${id}`,
    published_at: at("2026-11-14", "08:00"),
    discovered_at: at("2026-11-14", "09:05"),
    state: "new",
    decision: null,
    error: null,
    verdict: null,
    scope_id: null,
    prompt_version: null,
    model: null,
    triaged_at: null,
    input_tokens: null,
    output_tokens: null,
    triage_job_id: null,
    report: null,
    ...more,
  };
}

function drawn(
  id: number,
  day: string,
  found: string,
  title: string,
  slug: string,
  more: Partial<Item> = {},
): Item {
  const judged = more.verdict != null;
  return item(id, title, {
    link: `https://research.vendor-one.example/2026/11/${slug}`,
    published_at: at(day, "07:30"),
    discovered_at: at(day, found),
    ...(judged
      ? {
          scope_id: 3,
          prompt_version: "triage-1",
          model: "sample-triage-model",
          triaged_at: at(day, found),
          input_tokens: INPUT,
          output_tokens: OUTPUT,
          triage_job_id: 9000 + id,
        }
      : {}),
    ...more,
  });
}

const made = (
  id: number,
  title: string,
  state: NonNullable<Item["report"]>["state"],
  mode: NonNullable<Item["report"]>["review_mode"],
): NonNullable<Item["report"]> => ({ id, title, state, review_mode: mode });

/** The article the artboard shows beside the list. */
export const SHOWN = 4096;
export const REJECTED = 4119;
export const FAILED = 4043;
export const WAITING = 4131;
export const DUPLICATE = 4050;
export const AUTOMATIC = 4127;
export const CONFIRMED = 4012;

export const ITEMS: Item[] = [
  drawn(4131, "2026-11-19", "13:05", "Remote monitoring tools installed after a phishing call", "remote-monitoring-after-phishing"),
  drawn(4127, "2026-11-18", "16:05", "Loader abuses a signed driver to switch off endpoint sensors", "signed-driver-loader", {
    state: "ingested",
    decision: "auto",
    report: made(212, "Loader abuses a signed driver to switch off endpoint sensors", "ready", "automatic"),
    verdict: verdict("in_scope", "high", "primary_research", "First-hand analysis of a loader that installs a vulnerable signed driver and uses it to end security processes before the payload runs.", [
      "Describes the commands and the driver load on the host step by step.",
      "The publisher's own investigation, not a summary of another report.",
    ]),
  }),
  drawn(4119, "2026-11-17", "11:05", "Quarterly product update: new console themes", "product-update-q4", {
    state: "out_of_scope",
    decision: "reject",
    verdict: verdict("out_of_scope", "high", "marketing", "A product announcement about changes to the vendor's management console.", [
      "No attacker behavior is described.",
    ]),
  }),
  drawn(4102, "2026-11-15", "08:05", "Ransomware affiliate moves from remote tools to scheduled tasks", "affiliate-scheduled-tasks", {
    state: "ingested",
    decision: "auto",
    report: made(209, "Ransomware affiliate moves from remote tools to scheduled tasks", "ready", "automatic"),
    verdict: verdict("in_scope", "high", "incident_report", "An incident response case in which an affiliate keeps access with scheduled tasks and moves through the network with built-in administration tools.", [
      "Gives the task names, command lines and the order of events on the hosts.",
    ]),
  }),
  drawn(4096, "2026-11-14", "09:05", "Credential theft campaign against help desks", "help-desk-credential-theft", {
    state: "ingested",
    decision: "review",
    report: made(207, "Credential theft campaign against help desks", "awaiting_review", "operator"),
    verdict: verdict("in_scope", "medium", "incident_report", "A campaign that calls help desks to have sign-in methods reset, then signs in and registers its own device.", [
      "Attacker behavior is described, mostly on the identity provider and little on the endpoint.",
      "Parts of the article repeat an earlier advisory by another publisher.",
    ]),
  }),
  drawn(4088, "2026-11-13", "15:05", "Webinar: what we learned in 2026", "webinar-2026", {
    state: "out_of_scope",
    decision: "reject",
    verdict: verdict("out_of_scope", "high", "marketing", "An invitation to a webinar with a short list of its topics.", [
      "An event announcement with no technical content.",
    ]),
  }),
  drawn(4071, "2026-11-12", "10:05", "Browser extension stealer hides in an update channel", "extension-stealer", {
    state: "ingested",
    decision: "auto",
    report: made(203, "Browser extension stealer hides in an update channel", "ready", "automatic"),
    verdict: verdict("in_scope", "high", "primary_research", "Analysis of a browser extension that takes session cookies and receives its instructions through the extension update mechanism.", [
      "Details how the extension is installed, what it reads and where it sends it.",
    ]),
  }),
  drawn(4064, "2026-11-11", "18:05", "Patch notes for the November advisory", "november-advisory-notes", {
    state: "out_of_scope",
    decision: "reject",
    verdict: verdict("out_of_scope", "medium", "advisory", "A list of fixed vulnerabilities with their identifiers and affected versions.", [
      "Names vulnerabilities and says nothing of how any was used.",
    ]),
  }),
  drawn(4050, "2026-11-10", "12:05", "Intrusion set returns with new persistence on Linux hosts", "linux-persistence-returns", {
    state: "duplicate",
    report: made(198, "Intrusion set returns with new persistence on Linux hosts", "ready", "operator"),
  }),
  drawn(4043, "2026-11-08", "07:05", "Macro-less document lures deliver a remote access tool", "macro-less-lures", {
    state: "failed",
    error: "network: A network request failed.",
    triage_job_id: 13043,
  }),
  drawn(4031, "2026-11-06", "14:05", "Living off cloud command lines: a case study", "cloud-command-lines", {
    state: "ingested",
    decision: "auto",
    report: made(196, "Living off cloud command lines: a case study", "ready", "automatic"),
    verdict: verdict("in_scope", "high", "incident_report", "A case in which stolen keys are used from a workstation with the cloud provider's own command-line tools.", [
      "Lists the commands run and what each one was used for.",
    ]),
  }),
  drawn(4012, "2026-11-04", "09:05", "Phishing kit proxies sign-in pages in real time", "real-time-phishing-kit", {
    state: "ingested",
    decision: "review",
    report: made(191, "Phishing kit proxies sign-in pages in real time", "ready", "operator"),
    verdict: verdict("in_scope", "medium", "primary_research", "Analysis of a phishing kit that relays the sign-in page and takes the session after the second factor.", [
      "Technical and first-hand, with little that happens on an endpoint.",
    ]),
  }),
];

// Add a feed: the address the artboard checks, and what the check finds.

export const CHECKED = "https://research.vendor-six.example/feed/";
export const NEW_NAME = "Sample Vendor Six research";
export const NOT_A_FEED = "The address did not answer with an RSS, Atom or RDF feed.";

const ENTRIES: [string, string, string][] = [
  ["2026-11-18", "Loader abuses a signed driver to switch off endpoint sensors", "signed-driver-loader"],
  ["2026-11-13", "Ransomware affiliate moves from remote tools to scheduled tasks", "affiliate-scheduled-tasks"],
  ["2026-11-10", "Webinar: what we learned in 2026", "webinar-2026"],
  ["2026-11-06", "Browser extension stealer hides in an update channel", "extension-stealer"],
  ["2026-11-03", "Living off cloud command lines: a case study", "cloud-command-lines"],
];

/** A check that found a feed: twenty entries over 46 days, as drawn. */
export function check(more: Partial<Check> = {}): Check {
  const newest = [
    ...ENTRIES.map(([day, title, slug]) => ({
      title,
      link: `https://research.vendor-six.example/2026/11/${slug}`,
      published_at: at(day, "08:00"),
    })),
    ...Array.from({ length: 15 }, (_, index) => ({
      title: `An older entry ${index + 1}`,
      link: `https://research.vendor-six.example/2026/10/older-${index + 1}`,
      published_at: at("2026-10-03", "08:00"),
    })),
  ];
  return {
    failure: null,
    entries: 20,
    left_out: 0,
    dated: 20,
    oldest_published_at: at("2026-10-03", "08:00"),
    newest_published_at: at("2026-11-18", "08:00"),
    newest,
    ...more,
  };
}

/** A check of an address that is no feed: an answer, not an error. */
export function notAFeed(code = "feed_invalid", message = NOT_A_FEED): Check {
  return check({
    failure: { code: code as NonNullable<Check["failure"]>["code"], message },
    entries: 0,
    dated: 0,
    oldest_published_at: null,
    newest_published_at: null,
    newest: [],
  });
}

export function job(id: number, more: Partial<Job> = {}): Job {
  return {
    id,
    kind: "feed_triage",
    state: "queued",
    report_id: null,
    campaign_id: null,
    attack_version: null,
    feed_item_id: null,
    import_summary: null,
    attempts: 0,
    error: null,
    created_at: NOW.toISOString(),
    run_after: NOW.toISOString(),
    started_at: null,
    heartbeat_at: null,
    finished_at: null,
    ...more,
  };
}

// The refusals of a service.
export const down = () => refuse(503, "unavailable", "The service is temporarily unavailable.");
export const broken = () => refuse(500, "internal", "Internal error.");
export const notFound = (what = "Feed") => refuse(404, "not_found", `${what} not found.`);
export const conflict = (message: string, field?: string) =>
  refuse(409, "conflict", message, field === undefined ? undefined : [{ field, message }]);
export const invalid = (message: string, fields?: { field: string; message: string }[]) =>
  refuse(422, "validation_error", message, fields);
export const NAME_TAKEN = "A feed with that name exists.";
export const URL_TAKEN = "Another feed has that URL.";
export const NOT_SETTLED = "Only a failed or rejected item can be judged again.";

/** A service's feeds, their weeks and their articles. A write is stored,
    and what is read afterwards has it. */
export class Service {
  feeds: Feed[];
  intake: Intake;
  /** The articles of each feed, newest first. */
  items: Record<number, Item[]>;
  /** The weeks, as `GET /feeds/stats` gives them for every feed. */
  weeks: FeedStats;
  /** What `POST /feeds/check` answers. */
  checked: Check | Reply<never> = check();
  nextFeed = 9;
  nextJob = 15001;
  nextReport = 301;

  constructor(given: { feeds?: Feed[]; items?: Item[]; intake?: Partial<Intake>; weeks?: FeedStats } = {}) {
    this.feeds = copy(given.feeds ?? FEEDS);
    this.intake = { ...INTAKE, ...given.intake };
    this.items = { [ID]: copy(given.items ?? ITEMS) };
    this.weeks = copy(given.weeks ?? stats());
  }

  feed(id: number): Feed | undefined {
    return this.feeds.find((one) => one.id === id);
  }

  /** `GET /feeds`, as a key of that role gets it. */
  list(operator: boolean): FeedList {
    return copy({
      intake: this.intake,
      feeds: this.feeds.map((one) => (operator ? one : { ...one, url: null })),
    });
  }

  /** `GET /feeds/stats`. */
  stats(feedId?: number): FeedStats {
    return copy({
      ...this.weeks,
      feeds: this.weeks.feeds.filter((one) => feedId === undefined || one.feed_id === feedId),
    });
  }

  /** `PATCH /feeds/{id}`. */
  patch(id: number, body: FeedPatch): Feed {
    const found = this.feed(id)!;
    for (const [name, value] of Object.entries(body)) {
      (found as Record<string, unknown>)[name] = value;
    }
    return copy(found);
  }

  /** `POST /feeds`. */
  create(body: FeedIn): Feed {
    const added = feed(this.nextFeed++, body.name, {
      host: new URL(body.url).hostname,
      url: body.url,
      kind: body.kind,
      enabled: body.enabled ?? true,
      auto_confirm: body.auto_confirm ?? false,
      poll_minutes: body.poll_minutes ?? 240,
      backfill_limit: body.backfill_limit ?? 5,
      notes: body.notes ?? null,
      last_polled_at: null,
      last_success_at: null,
      next_poll_at: null,
      created_at: NOW.toISOString(),
    });
    this.feeds.push(added);
    return copy(added);
  }

  /** `DELETE /feeds/{id}`. */
  remove(id: number): void {
    this.feeds = this.feeds.filter((one) => one.id !== id);
    delete this.items[id];
  }

  /** `GET /feed-items?feed_id=&limit=&offset=`. */
  listItems(feedId: number, limit: number, offset = 0): ItemList {
    const all = this.items[feedId] ?? [];
    return copy({ total: all.length, items: all.slice(offset, offset + limit) });
  }

  item(id: number): Item | undefined {
    return Object.values(this.items)
      .flat()
      .find((one) => one.id === id);
  }

  /** `POST /feed-items/{id}/submit`: a report of the article, and its ingest job. */
  submit(id: number): Action {
    const found = this.item(id)!;
    const report = this.nextReport++;
    Object.assign(found, {
      state: "ingested",
      decision: "operator",
      error: null,
      report: { id: report, title: null, state: "ingesting", review_mode: "operator" },
    } satisfies Partial<Item>);
    return copy({ item: found, job: job(this.nextJob++, { kind: "ingest", report_id: report }) });
  }

  /** `POST /feed-items/{id}/retriage`: a new triage job has the article. */
  retriage(id: number): Action {
    const found = this.item(id)!;
    const queued = job(this.nextJob++, { feed_item_id: id });
    Object.assign(found, {
      state: "triaging",
      decision: null,
      error: null,
      triage_job_id: queued.id,
    } satisfies Partial<Item>);
    return copy({ item: found, job: queued });
  }

  /** The triage job of an article ends, as a worker would end it. */
  settle(id: number, more: Partial<Item>): void {
    Object.assign(this.item(id)!, more);
  }
}

/** Answers `GET /feeds/stats` from a service. A test that registers its
    own answer for `GET /feeds/{feed_id}` calls this after it: the answer
    registered last is tried first, and that pattern takes `stats` for a
    feed's ID. */
export function answerStats(api: Api, service: Service): void {
  api.answer("get", "/feeds/stats", (call) => {
    const feedId = call.query["feed_id"]?.[0];
    return service.stats(feedId === undefined ? undefined : Number(feedId));
  });
}

/** The role a request was made with: the tests' keys are told apart by
    what `GET /keys/current` was last answered with. */
export type Asked = { operator: boolean };

const number = (call: Call, name: string) => Number(call.params[name]);
const first = (call: Call, name: string) => call.query[name]?.[0];

/** Answers everything the three pages read and write from a service,
    which is given back. `operator` says which key the reads are for. */
export function answerFeeds(
  api: Api,
  service: Service = new Service(),
  asked: Asked = { operator: true },
): Service {
  api.answer("get", "/feeds", () => service.list(asked.operator));
  api.answer("get", "/feeds/{feed_id}", (call) => {
    const found = service.feed(number(call, "feed_id"));
    if (found === undefined) return notFound();
    return copy(asked.operator ? found : { ...found, url: null });
  });
  // After a feed's own address: the answer registered last is tried first,
  // and `stats` would be taken for a feed's ID.
  answerStats(api, service);
  api.answer("patch", "/feeds/{feed_id}", (call) => {
    const id = number(call, "feed_id");
    return service.feed(id) === undefined ? notFound() : service.patch(id, call.body as FeedPatch);
  });
  api.answer("delete", "/feeds/{feed_id}", (call) => {
    const id = number(call, "feed_id");
    if (service.feed(id) === undefined) return notFound();
    service.remove(id);
    return empty();
  });
  api.answer("post", "/feeds", (call) => reply(service.create(call.body as FeedIn), 201));
  api.answer("post", "/feeds/check", () => service.checked);
  api.answer("get", "/feed-items", (call) => {
    if (!asked.operator) {
      return refuse(403, "forbidden", "This key is not allowed to do that. An operator key is needed.");
    }
    return service.listItems(
      Number(first(call, "feed_id")),
      Number(first(call, "limit") ?? 50),
      Number(first(call, "offset") ?? 0),
    );
  });
  api.answer("post", "/feed-items/{item_id}/submit", (call) => {
    const id = number(call, "item_id");
    return service.item(id) === undefined ? notFound("Feed item") : reply(service.submit(id), 202);
  });
  api.answer("post", "/feed-items/{item_id}/retriage", (call) => {
    const id = number(call, "item_id");
    return service.item(id) === undefined ? notFound("Feed item") : reply(service.retriage(id), 202);
  });
  return service;
}
