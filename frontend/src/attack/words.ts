// The words and rules of the ATT&CK releases page (the canvas's
// AttackReleases artboard): a release's row, what is said of mappings on
// other releases, what the import form refuses itself and the body it
// sends, the notices of an import and of a remap, and the rule that says
// when a remap is over (design 8.6, "Following work"). Pure: no React.
import { countOf, formatCount, formatDate } from "../components/formats";
import type { Mode } from "../follow/schedule";
import { splitError, utcMinute } from "../jobs/words";
import type { components } from "../api/schema";

type Schemas = components["schemas"];
export type Release = Schemas["AttackVersionOut"];
export type Job = Schemas["JobOut"];
export type Summary = Schemas["ImportSummary"];
export type ImportBody = Schemas["ImportPayload"];
export type Remap = Schemas["RemapOut"];
export type ReportRow = Schemas["ReportSummary"];

/** As many reports with mappings to check as one request lists. */
export const CHECK_LIMIT = 50;

// Versions.

/** A release number as the service takes it: both parts, as `20.1`. */
const VERSION = /^[0-9]{1,4}\.[0-9]{1,4}$/;

/** A number that orders releases as the service does: by the parts of
    the version, never by import order or dates. */
export function versionKey(version: string): number {
  const [major, minor] = version.split(".");
  return Number(major) * 10_000 + Number(minor ?? 0);
}

/** From ATT&CK 18 on, detection text and data sources are separate
    objects, which are not imported. */
export function detectionLoaded(version: string): boolean {
  return parseInt(version, 10) < 18;
}

export const currentOf = (releases: readonly Release[]): Release | null =>
  releases.find((one) => one.is_current) ?? null;

// The list.

export function listLabel(count: number): string {
  return count > 0 ? `Imported releases · ${formatCount(count)}` : "Imported releases";
}

export type RowWords = {
  released: string;
  techniques: string;
  reports: string;
  imported: string;
  detection: string;
};

export function rowWords(release: Release): RowWords {
  return {
    released: release.released_on !== null ? formatDate(release.released_on) : "unknown",
    techniques: formatCount(release.techniques),
    reports: formatCount(release.reports),
    imported: utcMinute(release.imported_at),
    detection: detectionLoaded(release.version) ? "Loaded" : "Not loaded",
  };
}

/** What the page knows of a release's import job: the job, null when it
    is gone, undefined while it is not read. */
export type ImportJob = Job | null | undefined;

export type Warnings =
  /** A link to the import job. */
  | { link: true; text: string }
  | { link: false; text: string };

/** "Import warnings" on a release: the count from its import job's
    summary. */
export function warningsOf(release: Release, job: ImportJob): Warnings {
  if (release.import_job_id === null || job === null) {
    return { link: false, text: "not kept: no import job" };
  }
  if (job === undefined) return { link: false, text: "" };
  const sum = job.import_summary;
  if (sum === null) return { link: false, text: "not kept" };
  const seeded = sum.entities_seeded ? "" : " · entities not seeded";
  if (sum.warnings_total === 0) return { link: false, text: "none" };
  return { link: true, text: `${countOf(sum.warnings_total, "warning")}${seeded}` };
}

export const NO_DETECTION =
  "Not loaded: from ATT&CK 18 on, detection text and data sources are separate detection strategy objects, which are not imported. Technique lookups against those releases return neither.";

export const HOW: readonly string[] = [
  "A release is imported once. Its techniques are not changed afterwards.",
  "Actors, tools and malware on the Entities page are seeded from the newest release imported. An older release imported later adds techniques only.",
  "Only Enterprise ATT&CK is accepted. ICS and Mobile are refused.",
];

// Mappings on other releases.

const and = (parts: readonly string[]): string =>
  parts.length <= 1
    ? (parts[0] ?? "")
    : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;

export type Behind = {
  head: string;
  text: string;
  /** A remap to the current release is offered. */
  canRemap: boolean;
  /** The older releases that reports are still mapped against, newest first. */
  older: string[];
};

/** What "Mappings on other releases" says, from the reports each
    release counts; null when no release is current. */
export function behind(releases: readonly Release[]): Behind | null {
  const current = currentOf(releases);
  if (current === null) return null;
  const here = versionKey(current.version);
  const others = releases
    .filter((one) => !one.is_current && one.reports > 0)
    .sort((a, b) => versionKey(b.version) - versionKey(a.version));
  if (others.length === 0) {
    return {
      head:
        current.reports === 0
          ? "No report has technique mappings yet."
          : current.reports === 1
            ? `The 1 mapped report is on ATT&CK ${current.version}.`
            : `All ${formatCount(current.reports)} mapped reports are on ATT&CK ${current.version}.`,
      text: "Nothing to remap. After another release is made current, the reports still mapped against this one are listed here.",
      canRemap: false,
      older: [],
    };
  }
  const older = others.filter((one) => versionKey(one.version) < here);
  const newer = others.filter((one) => versionKey(one.version) > here);
  const [first, ...rest] = others;
  const head =
    `${countOf(first!.reports, "report")} ${first!.reports === 1 ? "has" : "have"} mappings made against ATT&CK ${first!.version}` +
    (rest.length > 0
      ? `, ${and(rest.map((one) => `${formatCount(one.reports)} against ATT&CK ${one.version}`))}`
      : "") +
    ".";
  const forward = `A remap carries them over to ${current.version} without a model: unchanged techniques stay, revoked ones are replaced by their successor, and anything unclear is marked for a check.`;
  const backward =
    newer.length === 0
      ? ""
      : `ATT&CK ${and(newer.map((one) => one.version))} ${newer.length === 1 ? "is" : "are"} newer than the current release, and a remap only goes forward. To map a report against ${current.version}, re-run technique mapping on that report.`;
  return {
    head,
    text: [older.length > 0 ? forward : "", backward].filter((part) => part !== "").join(" "),
    canRemap: older.length > 0,
    older: older.map((one) => one.version),
  };
}

/** The seven lines of the remap dialog, for the current release and the
    older ones that reports are mapped against. */
export function remapLines(current: string, older: readonly string[]): string[] {
  const kept = older.length === 1 ? `its ${older[0]} mapping` : "the mapping it has";
  return [
    `A technique that is in use in ${current} is carried over as it is.`,
    "A revoked technique is replaced by the technique ATT&CK names as its replacement.",
    "A deprecated technique, or a revoked one with no usable replacement, is carried over under its own ID and marked for a check.",
    `A technique that is not in ${current} at all keeps ${kept}, marked for a check.`,
    "Two mappings of one behavior that end at the same technique become one, marked for a check.",
    "The replaced mappings are kept for the record. Behaviors, verified marks and campaign links are not touched.",
    "One job is queued for each report. A report that has a queued or running job is left out; queue the remap again later to pick it up. Reports already remapped are not queued twice.",
  ];
}

export function remapLead(current: string, older: readonly string[]): string {
  const from = older.length > 0 ? and([...older]) : "older releases";
  return `Carries the mappings made against ${from} over to ${current}, following the changes ATT&CK itself records between releases. No model is used.`;
}

/** What the page holds of the remap it queued. */
export type Queued = {
  version: string;
  /** The jobs queued, over every request of the page. */
  queued: number;
  /** The reports the latest request left out as busy. */
  busy: number;
  /** "Asked again: …", after a request that queued nothing new. */
  again: string;
};

/** The page's remap after an answer of `POST /attack/remaps`. `before`
    is what it held, or null for the first request. */
export function afterRemap(before: Queued | null, answer: Remap): Queued {
  const queued = answer.queued.length;
  const busy = answer.busy.length;
  if (before === null || before.version !== answer.attack_version) {
    return { version: answer.attack_version, queued, busy, again: "" };
  }
  return {
    version: before.version,
    queued: before.queued + queued,
    busy,
    again:
      queued > 0
        ? ""
        : busy > 0
          ? `Asked again: no new jobs. The ${countOf(busy, "report")} ${busy === 1 ? "is" : "are"} still busy.`
          : "Asked again: no new jobs. No report is left out.",
  };
}

/** The notice of the remap the page queued. */
export function remapWords(remap: Queued): string {
  const { version, queued, busy } = remap;
  const first =
    queued === 0
      ? busy > 0
        ? `No remap job was queued for ATT&CK ${version}.`
        : `Nothing was queued: no report has mappings to carry over to ATT&CK ${version}.`
      : queued === 1
        ? `Remap to ATT&CK ${version} is queued: one remap job for 1 report. The report moves to ${version} when its job succeeds.`
        : `Remap to ATT&CK ${version} is queued: one remap job for each of ${formatCount(queued)} reports. Each report moves to ${version} when its job succeeds.`;
  const left =
    busy === 0
      ? ""
      : busy === 1
        ? "1 report was left out because it had a job queued or running. Queue the remap again when that job has finished."
        : `${formatCount(busy)} reports were left out because they had a job queued or running. Queue the remap again when those jobs have finished.`;
  return [first, left].filter((part) => part !== "").join(" ");
}

export const REMAP_UNDER_WAY =
  "A remap is under way: remap jobs are queued or running. Each report moves to the current release when its job succeeds.";
export const REMAP_OVER = "The remap is over: no remap job is queued or running.";

// Is the remap over (design 8.6).

/** How a remap stands, as the page follows it: none seen; under way; no
    job found once (`settling`); over. */
export type Follow = "none" | "under" | "settling" | "over";

/** After one round of the two requests (a queued remap job, a running
    one). A remap is under way while either has a job. It is over when
    one was under way and both were empty in two rounds one after
    another: a job moves between the two states, so one round can miss
    it whichever request is answered first. */
export function followRemap(before: Follow, round: { queued: boolean; running: boolean }): Follow {
  if (round.queued || round.running) return "under";
  if (before === "under") return "settling";
  if (before === "settling") return "over";
  return before;
}

/** The page asks again every 5 seconds while a remap is under way. */
export function followMode(follow: Follow): Mode {
  return follow === "under" || follow === "settling" ? "active" : "off";
}

export const underWay = (follow: Follow) => follow === "under" || follow === "settling";

// The import.

/** What the form refuses itself, before anything is sent; else the
    version to import. `queued` are the versions of the imports this
    page queued that have not ended. */
export function checkVersion(
  typed: string,
  releases: readonly Release[],
  queued: readonly string[],
): { version: string } | { refusal: string } {
  const version = typed.trim();
  if (version === "") return { refusal: "Enter a version number." };
  if (!VERSION.test(version)) {
    return { refusal: "Use a release number with both parts, such as 20.1." };
  }
  if (releases.some((one) => one.version === version)) {
    return { refusal: "That ATT&CK release is already imported." };
  }
  if (queued.includes(version)) {
    return { refusal: "An import of that ATT&CK release is already queued." };
  }
  return { version };
}

/** The body of `POST /attack/imports`. An unticked box sends nothing, so
    that the first release still becomes current. */
export function importBody(version: string, makeCurrent: boolean): ImportBody {
  return makeCurrent ? { version, make_current: true } : { version };
}

export function currentHint(current: string | null): string {
  return current !== null
    ? `Left unticked, ATT&CK ${current} stays current.`
    : "No release is current yet, so this one becomes current either way.";
}

/** An import the page queued. */
export type Followed = {
  /** The job's ID. */
  id: number;
  version: string;
  /** It becomes the current release when it succeeds. */
  current: boolean;
  /** The job as the page last read it. */
  job: Job;
};

/** Whether an import will make its release current: the box was ticked,
    or no release is current and no import under way will be. */
export function willBeCurrent(
  ticked: boolean,
  current: string | null,
  followed: readonly Followed[],
): boolean {
  if (ticked) return true;
  if (current !== null) return false;
  return !followed.some(
    (one) => one.current && (one.job.state === "queued" || one.job.state === "running"),
  );
}

export type ImportNotice = {
  look: "work" | "done" | "failed" | "ended";
  text: string;
  /** The job's own failure, shown as text after the sentence. */
  error: string | null;
};

/** The notice of an import the page queued, as its job stands. `gone`
    is true when the service no longer has the job. */
export function importNotice(one: Followed, gone = false): ImportNotice {
  const { id, version, current, job } = one;
  if (gone) {
    return {
      look: "ended",
      text: `Job #${id}, the import of ATT&CK ${version}, was not found.`,
      error: null,
    };
  }
  const after = current
    ? "It appears below, as the current release, when the job succeeds."
    : "It appears below when the job succeeds.";
  const failed = job.error !== null && job.error !== "";
  switch (job.state) {
    case "queued":
      return {
        look: "work",
        text: `Import of ATT&CK ${version} ${failed ? "is waiting to be tried again" : "is queued"} as job #${id}. ${after}`,
        error: failed ? splitError(job.error!).text : null,
      };
    case "running":
      return {
        look: "work",
        text: `Import of ATT&CK ${version} is running as job #${id}. ${after}`,
        error: null,
      };
    case "succeeded": {
      const sum = job.import_summary;
      if (sum === null) {
        return { look: "done", text: `ATT&CK ${version} is imported, by job #${id}.`, error: null };
      }
      const stored = `${countOf(sum.techniques, "technique")} stored${sum.entities_seeded ? "" : ", entities not seeded"}`;
      const warned =
        sum.warnings_total > 0
          ? `The import succeeded with ${countOf(sum.warnings_total, "warning")}.`
          : "No warnings.";
      return {
        look: "done",
        text: `ATT&CK ${version} is imported, by job #${id}: ${stored}. ${warned}`,
        error: null,
      };
    }
    case "failed":
      return {
        look: "failed",
        text: `Import of ATT&CK ${version} failed as job #${id}.`,
        error: failed ? splitError(job.error!).text : null,
      };
    case "cancelled":
      return {
        look: "ended",
        text: `Import of ATT&CK ${version} was cancelled as job #${id}.`,
        error: null,
      };
  }
}

// Making a release current.

export function makeCurrentText(target: string, current: string | null): string {
  return `New technique mappings will be made against ${target}, and technique filters in search will be read against it.${current !== null ? ` ATT&CK ${current} stays imported.` : ""}`;
}

export function makeCurrentNote(target: string): string {
  return `Mappings already made are not changed by this. Afterwards you can remap them to ${target} from this page, or re-run technique mapping on a single report. You can switch back at any time.`;
}

/** The list after "Make current" answered: the release is the current
    one, and no other is. */
export function withCurrent(list: readonly Release[], answer: Release): Release[] {
  return list.map((one) =>
    one.version === answer.version ? { ...answer } : { ...one, is_current: false },
  );
}

// Reports with mappings to check.

export function checkHead(count: number): string {
  return `Reports with mappings to check · ${count >= CHECK_LIMIT ? `${CHECK_LIMIT}+` : formatCount(count)}`;
}

export const CHECK_TEXT =
  "The remap could not carry these mappings over cleanly, so it marked them. A report leaves this list when its marked mappings are marked as checked on the report page, or when technique mapping is re-run on it.";

export function checkFoot(count: number): string {
  return count >= CHECK_LIMIT
    ? `Showing the newest ${CHECK_LIMIT} reports`
    : `Showing ${formatCount(count)} of ${countOf(count, "report")}`;
}

export function checkTitle(report: Pick<ReportRow, "id" | "title">): string {
  return report.title !== null && report.title !== "" ? report.title : `Report ${report.id}`;
}

export function checkMeta(report: Pick<ReportRow, "publisher" | "published_on">): string {
  const parts = [
    report.publisher !== null && report.publisher !== "" ? report.publisher : "",
    report.published_on !== null ? `published ${formatDate(report.published_on)}` : "",
  ];
  return parts.filter((part) => part !== "").join(" · ");
}
