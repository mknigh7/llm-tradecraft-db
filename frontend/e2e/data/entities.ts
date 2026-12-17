// Entities as `GET /entities` and `GET /entities/{kind}/{id}` give them:
// the sample of the canvas's Entities artboard (five actors, five tools,
// four malware families, with their aliases, notes and linked reports),
// and a `Service` that holds them as a service does: a search answers
// with the alias that matched, an alias that is added is stored and
// answered afterwards. Typed with the API types, so a fixture that does
// not match the API fails the type check.
import type { components } from "../../src/api/schema";
import type { Api, Call } from "../support/api";
import { refuse } from "../support/api";
import { COUNTS } from "./reports";

type Schemas = components["schemas"];
export type EntityKind = Schemas["EntityKind"];
export type EntityListed = Schemas["EntityListed"];
export type EntityDetail = Schemas["EntityDetail"];
export type EntityPatch = Schemas["EntityPatch"];
export type Alias = Schemas["AliasOut"];
export type AliasSource = Schemas["AliasSource"];
export type ToolKind = Schemas["ToolKind"];
export type LinkedReport = Schemas["LinkedReport"];
export type LinkedMention = Schemas["LinkedMention"];

export const KINDS: EntityKind[] = ["actor", "tool", "malware"];

/** The names that wait, as the artboard's notice counts them. */
const WAITING = 11;

/** The service's words for a name another entity of the kind holds. */
export const ALIAS_TAKEN = "Another entity of that kind has that name.";

const A: AliasSource = "attack";
const O: AliasSource = "operator";

let mentions = 500;
/** A name in a report, linked by an exact alias match, by an operator, or
    by a model's answer about the name. */
export function mention(
  written: string,
  line: number,
  by: LinkedMention["resolved_by"] = "alias",
  more: Partial<LinkedMention> = {},
): LinkedMention {
  return {
    id: ++mentions,
    surface_text: written,
    start_line: line,
    end_line: line,
    figure_id: null,
    figure_ordinal: null,
    resolved_by: by,
    resolved_at: by === "alias" ? "2026-10-22T09:00:00Z" : "2026-10-22T12:00:00Z",
    ...more,
  };
}

type Source = { id: number; title: string; publisher: string; published_on: string };
export const R: Record<"oauth" | "kit" | "helpdesk" | "supply" | "edge", Source> = {
  oauth: { id: 140, title: "OAuth application abuse in mail tenants", publisher: "Sample Publisher One", published_on: "2026-10-21" },
  kit: { id: 133, title: "Phishing kit targets identity provider sign-in pages", publisher: "Sample Publisher Five", published_on: "2026-10-30" },
  helpdesk: { id: 121, title: "Help-desk impersonation leads to remote tool installs", publisher: "Sample Publisher Two", published_on: "2026-09-18" },
  supply: { id: 184, title: "Supply chain implant in build pipelines", publisher: "Sample Publisher Three", published_on: "2026-10-02" },
  edge: { id: 118, title: "Edge device access to utility networks", publisher: "Sample Publisher Four", published_on: "2026-08-27" },
};

export function linked(source: Source, ...found: LinkedMention[]): LinkedReport {
  return { ...source, state: "ready", cluster_id: null, mentions: found, behaviors: null };
}

type Sample = {
  id: number;
  kind: EntityKind;
  name: string;
  attack: string | null;
  source: "attack" | "operator";
  total: number;
  desc: string;
  toolKind?: ToolKind;
  repro?: string;
  aliases: [string, AliasSource][];
  reports: LinkedReport[];
};

const op = (written: string, line: number, on = "2026-10-22") =>
  mention(written, line, "operator", { resolved_at: `${on}T12:00:00Z` });

// The artboard's entities. The IDs are the fixture's: the newest of a
// kind is the last of its lines here.
const SAMPLES: Sample[] = [
  {
    id: 1, kind: "actor", name: "APT29", attack: "G0016", source: A, total: 7,
    desc: "Threat group attributed to a foreign intelligence service, active against government, diplomatic and technology targets.",
    aliases: [["APT29", A], ["Cozy Bear", A], ["Midnight Blizzard", A], ["NOBELIUM", A], ["The Dukes", A], ["UNC2452", A], ["Blue Kitsune", O]],
    reports: [
      linked(R.supply, mention("Midnight Blizzard", 14), mention("APT29", 52)),
      linked(R.oauth, op("Blue Kitsune", 9)),
    ],
  },
  {
    id: 2, kind: "actor", name: "Scattered Spider", attack: "G1015", source: A, total: 4,
    desc: "Financially motivated group known for help-desk social engineering and identity provider abuse.",
    aliases: [["Scattered Spider", A], ["Octo Tempest", A], ["Roasted 0ktapus", A], ["UNC3944", A]],
    reports: [linked(R.helpdesk, mention("UNC3944", 6)), linked(R.kit, op("the Spider crew", 12, "2026-10-31"))],
  },
  {
    id: 3, kind: "actor", name: "Volt Typhoon", attack: "G1017", source: A, total: 3,
    desc: "State-sponsored group that relies on built-in system tools and compromised edge devices for access to critical infrastructure.",
    aliases: [["Volt Typhoon", A], ["BRONZE SILHOUETTE", A], ["Vanguard Panda", A], ["Insidious Taurus", A]],
    reports: [linked(R.edge, mention("Volt Typhoon", 3))],
  },
  {
    id: 4, kind: "actor", name: "Cluster Amber", attack: null, source: O, total: 2,
    desc: "Our working name for the operators behind the mail tenant consent phishing reports. No public attribution.",
    aliases: [["Cluster Amber", O], ["TA-Amber", O]],
    reports: [linked(R.oauth, op("the Amber cluster", 21)), linked(R.kit, mention("TA-Amber", 5))],
  },
  {
    id: 5, kind: "actor", name: "FIN7", attack: "G0046", source: A, total: 0,
    desc: "Financially motivated group active against retail and hospitality organisations.",
    aliases: [["FIN7", A], ["Carbon Spider", A], ["GOLD NIAGARA", A], ["Sangria Tempest", A]],
    reports: [],
  },
  {
    id: 11, kind: "tool", name: "Evilginx", attack: null, source: O, total: 2, toolKind: "open_source",
    desc: "Reverse-proxy phishing framework that relays a sign-in session and captures the session cookie.",
    repro: "Usable. Open source, runs on our own infrastructure. Needs a registered domain and certificate set up before the campaign starts.",
    aliases: [["Evilginx", O], ["Evilginx2", O], ["Evilginx3", O]],
    reports: [linked(R.kit, mention("Evilginx3", 31))],
  },
  {
    id: 12, kind: "tool", name: "ScreenConnect", attack: null, source: O, total: 3, toolKind: "commercial",
    desc: "Commercial remote management agent, abused for interactive access after a pretext call.",
    repro: "Usable with our own licence only. Trial instances must not be used for emulation.",
    aliases: [["ScreenConnect", O], ["ConnectWise Control", O]],
    reports: [linked(R.helpdesk, mention("ScreenConnect", 24))],
  },
  {
    id: 13, kind: "tool", name: "Mimikatz", attack: "S0002", source: A, total: 6, toolKind: "open_source",
    desc: "Credential dumper able to obtain plaintext account logins and passwords from memory.",
    repro: "Usable. Detected by default on managed hosts, so agree exclusions with the defenders beforehand or expect an early stop.",
    aliases: [["Mimikatz", A]],
    reports: [linked(R.supply, mention("mimikatz", 142))],
  },
  {
    id: 14, kind: "tool", name: "certutil", attack: "S0160", source: A, total: 5, toolKind: "lolbin",
    desc: "Built-in Windows utility for certificate services, used to download and decode files.",
    repro: "Usable. Present on every Windows host; nothing to install.",
    aliases: [["certutil", A], ["certutil.exe", A]],
    reports: [linked(R.edge, mention("certutil.exe", 77))],
  },
  {
    id: 15, kind: "tool", name: "Cobalt Strike", attack: "S0154", source: A, total: 9, toolKind: "commercial",
    desc: "Commercial adversary simulation platform with a post-exploitation agent.",
    repro: "Not usable at present: we hold no licence. Substitute an agent we are licensed for and note the difference in the brief.",
    aliases: [["Cobalt Strike", A]],
    reports: [linked(R.supply, mention("Cobalt Strike", 118))],
  },
  {
    id: 21, kind: "malware", name: "SUNBURST", attack: "S0559", source: A, total: 2,
    desc: "Trojanized build component that acts as a backdoor after a dormancy period.",
    aliases: [["SUNBURST", A], ["Solorigate", A]],
    reports: [linked(R.supply, mention("Solorigate", 40))],
  },
  {
    id: 22, kind: "malware", name: "QakBot", attack: "S0650", source: A, total: 5,
    desc: "Modular banking trojan used as an initial access loader.",
    aliases: [["QakBot", A], ["Pinkslipbot", A], ["QBot", A], ["QuackBot", A]],
    reports: [linked(R.helpdesk, mention("Qbot", 88))],
  },
  {
    id: 23, kind: "malware", name: "BlackCat", attack: "S1068", source: A, total: 3,
    desc: "Ransomware written in Rust, offered as a service to affiliates.",
    aliases: [["BlackCat", A], ["ALPHV", A], ["Noberus", A]],
    reports: [linked(R.helpdesk, mention("ALPHV", 96))],
  },
  {
    id: 24, kind: "malware", name: "AmberLoader", attack: null, source: O, total: 1,
    desc: "Our name for the script loader described in the mail tenant reports. Not tracked publicly under one name.",
    aliases: [["AmberLoader", O]],
    reports: [linked(R.oauth, op("the loader script", 63))],
  },
];

/** The IDs of the sample's entities, by a short name. */
export const E = {
  apt29: 1, spider: 2, volt: 3, amber: 4, fin7: 5,
  evilginx: 11, screenconnect: 12, mimikatz: 13, certutil: 14, cobalt: 15,
  sunburst: 21, qakbot: 22, blackcat: 23, amberloader: 24,
} as const;

const fold = (text: string) => text.toLowerCase();
const copy = <T,>(value: T): T => structuredClone(value);

function byAlias(a: Alias, b: Alias): number {
  const left = fold(a.alias);
  const right = fold(b.alias);
  return left < right ? -1 : left > right ? 1 : a.id - b.id;
}

function detail(sample: Sample): EntityDetail {
  return {
    id: sample.id,
    kind: sample.kind,
    name: sample.name,
    attack_id: sample.attack,
    source: sample.source,
    reports: sample.total,
    description: sample.desc,
    tool_kind: sample.toolKind ?? null,
    reproducibility_notes: sample.repro ?? null,
    aliases: sample.aliases
      .map(([alias, source], index) => ({ id: sample.id * 100 + index, alias, source }))
      .sort(byAlias),
    linked_reports: copy(sample.reports),
    targets: [],
  };
}

/** An entity of the fixture's own making. */
export function entity(
  id: number,
  kind: EntityKind,
  name: string,
  more: Partial<EntityDetail> = {},
): EntityDetail {
  return {
    id,
    kind,
    name,
    attack_id: null,
    source: "operator",
    reports: 0,
    description: null,
    tool_kind: null,
    reproducibility_notes: null,
    aliases: [{ id: id * 100, alias: name, source: "operator" }],
    linked_reports: [],
    targets: [],
    ...more,
  };
}

/** The sample's entities as their details. */
export const ENTITIES: EntityDetail[] = SAMPLES.map(detail);

/** The names of a kind in the order the page lists them: by name. */
export function namesOf(kind: EntityKind, entities: EntityDetail[] = ENTITIES): string[] {
  return entities
    .filter((one) => one.kind === kind)
    .map((one) => one.name)
    .sort((a, b) => (fold(a) < fold(b) ? -1 : 1));
}

export class Service {
  entities = new Map<number, EntityDetail>();
  private next = 9000;

  constructor(given: EntityDetail[] = ENTITIES) {
    for (const one of given) this.entities.set(one.id, copy(one));
  }

  get(kind: string, id: number): EntityDetail | null {
    const one = this.entities.get(id);
    return one !== undefined && one.kind === kind ? one : null;
  }

  /** `GET /entities`: newest first, with the shortest alias that matches;
      with `source`, those of that source alone. */
  list(kind: string | null, q: string, limit: number, source: string | null = null): EntityListed[] {
    const rows: EntityListed[] = [];
    for (const one of [...this.entities.values()].sort((a, b) => b.id - a.id)) {
      if (kind !== null && one.kind !== kind) continue;
      if (source !== null && one.source !== source) continue;
      const matching = one.aliases
        .map((alias) => alias.alias)
        .filter((alias) => fold(alias).includes(fold(q)))
        .sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
      if (q !== "" && matching.length === 0 && !fold(one.name).includes(fold(q))) continue;
      rows.push({
        id: one.id,
        kind: one.kind,
        name: one.name,
        attack_id: one.attack_id,
        source: one.source,
        reports: one.reports,
        matched_alias: q === "" ? null : (matching[0] ?? null),
      });
    }
    return rows.slice(0, limit);
  }

  /** `POST /entities/{kind}/{id}/aliases`: null when another entity of
      the kind has the name. */
  addAlias(kind: string, id: number, alias: string): EntityDetail | null {
    const one = this.get(kind, id)!;
    for (const other of this.entities.values()) {
      if (other.id === one.id || other.kind !== one.kind) continue;
      if (
        fold(other.name) === fold(alias) ||
        other.aliases.some((held) => fold(held.alias) === fold(alias))
      ) {
        return null;
      }
    }
    const held = one.aliases.find((each) => fold(each.alias) === fold(alias));
    if (held !== undefined) held.source = "operator";
    else one.aliases = [...one.aliases, { id: this.next++, alias, source: "operator" as const }].sort(byAlias);
    return copy(one);
  }

  /** `DELETE /entities/{kind}/{id}`: the entity goes; the answer counts
      the names shown under its reports, and with `remember` its own names. */
  remove(kind: string, id: number, remember: boolean): Schemas["EntityDeleted"] {
    const one = this.get(kind, id)!;
    this.entities.delete(id);
    return {
      id,
      mentions: one.linked_reports.reduce((sum, report) => sum + report.mentions.length, 0),
      remembered: remember ? one.aliases.length : 0,
    };
  }

  /** `PATCH /entities/{kind}/{id}`: a field left out is not changed. */
  update(kind: string, id: number, body: EntityPatch): EntityDetail {
    const one = this.get(kind, id)!;
    if ("tool_kind" in body) one.tool_kind = body.tool_kind ?? null;
    if ("reproducibility_notes" in body) one.reproducibility_notes = body.reproducibility_notes ?? null;
    return copy(one);
  }
}

export const notFound = () => refuse(404, "not_found", "Entity not found.");

const numbered = (call: Call, name: string) => Number(call.params[name]);

/** Answers everything Entities reads and writes, from `service`. */
export function answerEntities(
  api: Api,
  service: Service = new Service(),
  given: { waiting?: number } = {},
): Service {
  api.answer("get", "/counts", { ...COUNTS, unresolved_mentions: given.waiting ?? WAITING });
  api.answer("get", "/entities", (call) =>
    service.list(
      call.query["kind"]?.[0] ?? null,
      call.query["q"]?.[0] ?? "",
      Number(call.query["limit"]?.[0] ?? 50),
      call.query["source"]?.[0] ?? null,
    ),
  );
  api.answer("delete", "/entities/{kind}/{entity_id}", (call) => {
    const id = numbered(call, "entity_id");
    if (service.get(call.params["kind"]!, id) === null) return notFound();
    return service.remove(call.params["kind"]!, id, call.query["remember"]?.[0] === "true");
  });
  api.answer("get", "/entities/{kind}/{entity_id}", (call) => {
    const one = service.get(call.params["kind"]!, numbered(call, "entity_id"));
    return one === null ? notFound() : copy(one);
  });
  api.answer("post", "/entities/{kind}/{entity_id}/aliases", (call) => {
    const id = numbered(call, "entity_id");
    if (service.get(call.params["kind"]!, id) === null) return notFound();
    const answer = service.addAlias(call.params["kind"]!, id, (call.body as { alias: string }).alias);
    return answer === null
      ? refuse(409, "conflict", ALIAS_TAKEN, [{ field: "body.alias", message: ALIAS_TAKEN }])
      : answer;
  });
  api.answer("patch", "/entities/{kind}/{entity_id}", (call) => {
    const id = numbered(call, "entity_id");
    if (service.get(call.params["kind"]!, id) === null) return notFound();
    return service.update(call.params["kind"]!, id, call.body as EntityPatch);
  });
  return service;
}
