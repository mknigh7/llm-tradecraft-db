// The words of the search filters (the canvas's SearchLedger and
// SearchResults artboards): what a chip says when its filter is set, what
// a value is called in its picker, and the lines of a picker. Pure.
import { formatQuality } from "../components/formats";
import { MAX_VALUES, writeTag, type Filters, type TagFilter } from "./address";

/** The ten filters, in the order their chips are drawn. */
export const KINDS = [
  "platform",
  "technique",
  "published",
  "actor",
  "tool",
  "publisher",
  "tag",
  "cluster",
  "quality",
  "verified",
] as const;
export type Kind = (typeof KINDS)[number];

const and = (list: readonly string[]) => list.join(" and ");

export const VERIFIED = {
  with: "With a verified behavior",
  without: "Without a verified behavior",
} as const;

/** The quality steps a picker offers (a design choice of the canvas; the
    filter takes any number from 0 to 1). */
export const QUALITY_STEPS: readonly number[] = [0, 0.3, 0.5, 0.7, 0.9];

/** A quality step as its button names it. */
export function qualityLabel(value: number): string {
  if (value === 0) return "0 · every report";
  if (value === 0.3) return "0.30 · the default";
  return formatQuality(value);
}

/** A quality on its chip: `0` as drawn, anything else with two places. */
function qualityValue(value: number): string {
  return value === 0 ? "0" : formatQuality(value);
}

/** Whether a chip's filter is set. */
export function isSet(kind: Kind, filters: Filters): boolean {
  switch (kind) {
    case "platform":
      return filters.platforms.length > 0;
    case "technique":
      return filters.techniques.length > 0;
    case "published":
      return filters.from !== "" || filters.to !== "";
    case "actor":
      return filters.actors.length > 0;
    case "tool":
      return filters.tools.length > 0;
    case "publisher":
      return filters.publisher !== "";
    case "tag":
      return filters.tags.length > 0;
    case "cluster":
      return filters.cluster !== null;
    case "quality":
      return filters.quality !== null;
    case "verified":
      return filters.verified !== null;
  }
}

/** What a chip says. `clusterName` is the chosen cluster's name when the
    page knows it; its number stands for it until then. */
export function chipLabel(kind: Kind, filters: Filters, clusterName: string | null = null): string {
  switch (kind) {
    case "platform":
      return filters.platforms.length ? `Platform: ${and(filters.platforms)}` : "Platform";
    case "technique":
      if (filters.techniques.length === 1) {
        return `Technique: ${filters.techniques[0]} and sub-techniques`;
      }
      return filters.techniques.length
        ? `Technique: ${and(filters.techniques)}, with sub-techniques`
        : "Technique";
    case "published":
      if (filters.from !== "" && filters.to !== "") {
        return `Published: ${filters.from} to ${filters.to}`;
      }
      if (filters.from !== "") return `Published: from ${filters.from}`;
      return filters.to !== "" ? `Published: until ${filters.to}` : "Published";
    case "actor":
      return filters.actors.length ? `Actor: ${and(filters.actors)}` : "Actor";
    case "tool":
      return filters.tools.length ? `Tool: ${and(filters.tools)}` : "Tool";
    case "publisher":
      return filters.publisher !== "" ? `Publisher: ${filters.publisher}` : "Publisher";
    case "tag":
      return filters.tags.length ? `Tag: ${and(filters.tags.map(writeTag))}` : "Tag";
    case "cluster":
      if (filters.cluster === null) return "Cluster";
      return `Cluster: ${clusterName ?? filters.cluster}`;
    case "quality":
      return filters.quality !== null ? `Quality ≥ ${qualityValue(filters.quality)}` : "Quality ≥";
    case "verified":
      if (filters.verified === null) return "Verified";
      return `Verified: ${(filters.verified ? VERIFIED.with : VERIFIED.without).toLowerCase()}`;
  }
}

/** The filters with one chip's filter taken off. */
export function without(kind: Kind, filters: Filters): Filters {
  switch (kind) {
    case "platform":
      return { ...filters, platforms: [] };
    case "technique":
      return { ...filters, techniques: [] };
    case "published":
      return { ...filters, from: "", to: "" };
    case "actor":
      return { ...filters, actors: [] };
    case "tool":
      return { ...filters, tools: [] };
    case "publisher":
      return { ...filters, publisher: "" };
    case "tag":
      return { ...filters, tags: [] };
    case "cluster":
      return { ...filters, cluster: null };
    case "quality":
      return { ...filters, quality: null };
    case "verified":
      return { ...filters, verified: null };
  }
}

const ALL = " With several chosen, a report must have all of them.";

/** A picker's heading. */
export const TITLES: Record<Kind, string> = {
  platform: "Platform",
  technique: "Technique",
  published: "Published",
  actor: "Actor",
  tool: "Tool",
  publisher: "Publisher",
  tag: "Tag",
  cluster: "Cluster",
  quality: "Quality",
  verified: "Verified",
};

/** The paragraph under a picker's heading. `release` is the current
    ATT&CK release when the page knows it. */
export function note(kind: Kind, release: string | null = null): string {
  switch (kind) {
    case "platform":
      return `The platforms named in the technical details of the reports that are searched, as the reports write them. A filter matches every platform with its words in it, ignoring case: Linux also finds Linux/ESXi.${ALL}`;
    case "technique":
      return `Techniques of the current ATT&CK release${release === null ? "" : `, ${release}`}. A search matches a part of the ID or of the name, and lists a technique with its sub-techniques. A chosen technique includes its sub-techniques, so choosing both changes nothing.${ALL}`;
    case "published":
      return "By publish date, or by the date the report was added when it has no publish date. Either end can be left empty.";
    case "actor":
      return `Actors from the entity list. A report matches when a name in it was linked to the actor, under any of its aliases.${ALL}`;
    case "tool":
      return `Tools and malware from the entity list. A report matches when a name in it was linked to the entity, under any of its aliases.${ALL}`;
    case "publisher":
      return "The publishers of the reports that are searched. A filter matches every publisher with its words in the name, ignoring case. One publisher at a time.";
    case "tag":
      return `The tags in use on reports. A key by itself matches any value, and a report with the key and no value.${ALL}`;
    case "cluster":
      return "Reports in one cluster.";
    case "quality":
      return "The lowest quality score to return. With none chosen the service uses its default, 0.30, and says how many reports fell below it.";
    case "verified":
      return "A report with at least one behavior an operator has verified, or a report with none.";
  }
}

/** The line about the limit of values, and whether it is the warning. */
export function limitLine(chosen: number): { text: string; full: boolean } {
  return chosen >= MAX_VALUES
    ? {
        text: `This filter has ${MAX_VALUES} values, the most it takes. Remove one to add another.`,
        full: true,
      }
    : { text: `Up to ${MAX_VALUES} values.`, full: false };
}

/** What a picker says when a value is chosen at the limit. */
export const FULL = `A filter takes at most ${MAX_VALUES} values. Remove one to add another.`;

export const END_BEFORE_START = "The end date is before the start date.";

/** A technique as its picker lists it: the ID, the name, what it is
    under, and what the release says of it. */
export function techniqueLabel(
  technique: {
    attack_id: string;
    name: string;
    parent: { name: string } | null;
    deprecated: boolean;
    revoked: boolean;
  },
  release: string | null = null,
): string {
  const where = release === null ? "" : ` in ${release}`;
  // Revoked is said before deprecated, as the service tests it first.
  const mark = technique.revoked ? "revoked" : technique.deprecated ? "deprecated" : "";
  return (
    `${technique.attack_id} ${technique.name}` +
    (technique.parent ? ` · under ${technique.parent.name}` : "") +
    (mark === "" ? "" : ` · ${mark}${where}`)
  );
}

/** An entity as its picker lists it: the name, and the alias that was
    found when it was not the name. */
export function entityLabel(entity: { name: string; matched_alias: string | null }): string {
  const alias = entity.matched_alias;
  return alias !== null && alias.toLowerCase() !== entity.name.toLowerCase()
    ? `${entity.name} · alias ${alias}`
    : entity.name;
}

/** A tag filter as its picker lists it: a key by itself is "any value". */
export function tagLabel(tag: { key: string; value: string | null }): string {
  return tag.value === null ? `${tag.key} · any value` : `${tag.key}:${tag.value}`;
}

/** The tag filters a list of tags offers: each key by itself (any value),
    then each tag with a value, by key and value. Only tags in use on
    reports: the filter is on reports. */
export function tagOptions(
  tags: readonly { key: string; value: string | null; reports: number }[],
): TagFilter[] {
  const options = new Map<string, TagFilter>();
  for (const tag of tags) {
    if (tag.reports < 1) continue;
    options.set(tag.key, { key: tag.key, value: null });
    if (tag.value !== null) options.set(writeTag(tag), { key: tag.key, value: tag.value });
  }
  return [...options.values()].sort(
    (a, b) =>
      a.key.localeCompare(b.key) ||
      (a.value === null ? -1 : b.value === null ? 1 : a.value.localeCompare(b.value)),
  );
}
