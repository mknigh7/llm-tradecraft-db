// What a report's page sends when it changes something, and what an
// answer changes in what the page shows.
import { describe, expect, test } from "vitest";
import type { components } from "../api/schema";
import {
  detailsOf,
  detailsPatch,
  procedureBody,
  scoreOf,
  tagBody,
  tagRefusal,
  unchanged,
  withBehavior,
  withCampaign,
  withCluster,
  withDetails,
  withJob,
  withMapping,
  withOverride,
  withoutTag,
  withTags,
} from "./changes";

type Schemas = components["schemas"];
type Report = Schemas["ReportDetail"];
type Evidence = Schemas["EvidenceOut"];
type Behavior = Schemas["BehaviorOut"];
type Mapping = Schemas["MappingOut"];

const REPORT: Report = {
  id: 7,
  state: "ready",
  title: "A title",
  publisher: "A publisher",
  published_on: "2026-10-22",
  source_url: null,
  final_url: null,
  filename: null,
  mime_type: "text/html",
  content_hash: null,
  draft_revision: 1,
  line_count: 10,
  cluster_id: 1,
  review_mode: "operator",
  confirmed_at: null,
  ingested_at: "2026-10-22T16:40:00Z",
  updated_at: "2026-10-23T10:02:00Z",
  latest_job: null,
  quality: 0.91,
  actors: [],
  active_extraction_id: 3,
  quality_score: 0.91,
  quality_breakdown: null,
  quality_override: null,
  summary: null,
  techniques: [],
  cluster: { id: 1, name: "A cluster" },
  tags: [
    { id: 12, key: "priority", value: "high" },
    { id: 11, key: "reviewed", value: null },
  ],
  campaigns: [{ id: 4, name: "October", status: "completed", behaviors: 2, superseded_behaviors: 0 }],
  duplicates: [],
  intake: null,
};

function mapping(id: number, more: Partial<Mapping> = {}): Mapping {
  return {
    id,
    attack_id: "T1078",
    name: "Valid Accounts",
    attack_version: "20.1",
    run: { id: 1, kind: "upgrade_remap", created_at: "2026-11-11T10:00:00Z" },
    classification: "supported",
    confidence: "high",
    rationale: null,
    needs_review: true,
    review_reason: "revoked",
    remapped_from: null,
    ...more,
  };
}

function behavior(id: number, more: Partial<Behavior> = {}): Behavior {
  return {
    id,
    ordinal: id,
    statement: "A statement.",
    classification: "report_supported",
    confidence: "high",
    uncertainties: [],
    verified: false,
    verified_at: null,
    sources: [],
    mappings: [],
    procedures: [],
    actors: [],
    tools: [],
    targets: [],
    ...more,
  };
}

const EVIDENCE: Evidence = {
  report_id: 7,
  extraction: {
    id: 3,
    active: true,
    created_at: "2026-10-23T09:00:00Z",
    model_alias: "extraction",
    model_id: "m",
    prompt_version: "p",
  },
  attribution: null,
  targeting: null,
  targets: [],
  notice: "",
  limitations: [],
  behaviors: [behavior(1, { mappings: [mapping(21), mapping(22)] }), behavior(2, { mappings: [mapping(23)] })],
  technical_details: [],
  mentions: [],
};

describe("the body of PATCH /reports/{id} from the form", () => {
  const before = detailsOf(REPORT);

  test("the form starts from the report, with nothing for what it lacks", () => {
    expect(before).toEqual({ title: "A title", publisher: "A publisher", published_on: "2026-10-22" });
    expect(detailsOf({ title: null, publisher: null, published_on: null })).toEqual({
      title: "",
      publisher: "",
      published_on: "",
    });
  });

  test("nothing changed sends nothing", () => {
    expect(detailsPatch(before, before)).toEqual({});
    expect(unchanged(detailsPatch(before, before))).toBe(true);
    // Spaces around a text are not a change.
    expect(detailsPatch(before, { ...before, title: "  A title " })).toEqual({});
  });

  test("only what changed is sent, without the spaces around it", () => {
    expect(detailsPatch(before, { ...before, title: " Another title " })).toEqual({
      title: "Another title",
    });
    expect(detailsPatch(before, { ...before, published_on: "2026-10-23" })).toEqual({
      published_on: "2026-10-23",
    });
    expect(
      detailsPatch(before, { title: "T", publisher: "P", published_on: "2026-01-01" }),
    ).toEqual({ title: "T", publisher: "P", published_on: "2026-01-01" });
    expect(unchanged({ title: "T" })).toBe(false);
  });

  test("a field that was emptied is sent as null, which clears it", () => {
    expect(detailsPatch(before, { ...before, publisher: "", published_on: "" })).toEqual({
      publisher: null,
      published_on: null,
    });
    expect(detailsPatch(before, { ...before, title: "   " })).toEqual({ title: null });
    // A field that was empty and still is, is left out.
    const bare = detailsOf({ title: null, publisher: null, published_on: null });
    expect(detailsPatch(bare, { ...bare, title: "Now with a title" })).toEqual({
      title: "Now with a title",
    });
  });
});

describe("the score of the override form", () => {
  test("a number from 0 to 1 is taken", () => {
    expect(scoreOf("0.6")).toBe(0.6);
    expect(scoreOf(" 0.60 ")).toBe(0.6);
    expect(scoreOf("0")).toBe(0);
    expect(scoreOf("1")).toBe(1);
    expect(scoreOf(".5")).toBe(0.5);
    expect(scoreOf("1.")).toBe(1);
  });

  test("anything else is not", () => {
    for (const text of ["", " ", "abc", "1.01", "-0.1", "2", "1e-1", "0,5", "Infinity", "NaN", "0.5.1"]) {
      expect(scoreOf(text), text).toBeNull();
    }
  });
});

describe("the tag form", () => {
  test("the key is sent in lower case, the value as typed without the spaces around it", () => {
    expect(tagBody("Sector", " Finance ")).toEqual({ key: "sector", value: "Finance" });
    expect(tagBody(" reviewed ", "")).toEqual({ key: "reviewed", value: null });
    expect(tagBody("reviewed", "   ")).toEqual({ key: "reviewed", value: null });
  });

  test("the form refuses what the artboard refuses, in its words", () => {
    expect(tagRefusal("", "x", [])).toBe("Enter a key.");
    expect(tagRefusal("  ", "", [])).toBe("Enter a key.");
    expect(tagRefusal("Campaign", "x", [])).toBe(
      'The key "campaign" is reserved. Use "Link to campaign" above.',
    );
    for (const key of ["-a", "_a", "a b", "a:b", "é", "a.b"]) {
      expect(tagRefusal(key, "", []), key).toBe(
        "A key has lower-case letters, digits, hyphens and underscores only, and starts with a letter or a digit.",
      );
    }
    expect(tagRefusal("priority", "high", REPORT.tags)).toBe("This report already has that tag.");
    expect(tagRefusal("Reviewed", " ", REPORT.tags)).toBe("This report already has that tag.");
  });

  test("a tag the report does not have is sent", () => {
    expect(tagRefusal("priority", "low", REPORT.tags)).toBeNull();
    expect(tagRefusal("priority", "", REPORT.tags)).toBeNull();
    expect(tagRefusal("reviewed", "twice", REPORT.tags)).toBeNull();
    // Values differ by their capitals (design 8.5).
    expect(tagRefusal("priority", "High", REPORT.tags)).toBeNull();
    expect(tagRefusal("9-lives_x", "", [])).toBeNull();
  });
});

test("a new procedure names its technique, and its platform only when one is typed", () => {
  expect(procedureBody(" Hijack a thread ", "T1055.003", " Windows ")).toEqual({
    name: "Hijack a thread",
    technique_attack_id: "T1055.003",
    platform: "Windows",
  });
  expect(procedureBody("Hijack a thread", "T1055.003", "  ")).toEqual({
    name: "Hijack a thread",
    technique_attack_id: "T1055.003",
  });
});

describe("what an answer changes in the report shown", () => {
  test("the details as the service stored them", () => {
    const next = withDetails(REPORT, {
      ...REPORT,
      title: "Another",
      publisher: null,
      published_on: "2026-10-23",
      updated_at: "2026-11-13T10:00:00Z",
    });
    expect(next).toMatchObject({
      title: "Another",
      publisher: null,
      published_on: "2026-10-23",
      updated_at: "2026-11-13T10:00:00Z",
    });
    // Nothing else of the report changes, and the report given is not changed.
    expect(next.tags).toBe(REPORT.tags);
    expect(REPORT.title).toBe("A title");
  });

  test("an override is the score in use; without it the computed one is", () => {
    expect(withOverride(REPORT, 0.6)).toMatchObject({ quality_override: 0.6, quality: 0.6 });
    expect(withOverride(withOverride(REPORT, 0.6), null)).toMatchObject({
      quality_override: null,
      quality: 0.91,
    });
    expect(withOverride({ ...REPORT, quality_score: null, quality: null }, null).quality).toBeNull();
    expect(withOverride(REPORT, 0)).toMatchObject({ quality_override: 0, quality: 0 });
  });

  test("tags, as the service lists them after one is added, and without one removed", () => {
    const tags = [...REPORT.tags, { id: 13, key: "sector", value: "finance" }];
    expect(withTags(REPORT, tags).tags).toBe(tags);
    expect(withoutTag(REPORT, 12).tags).toEqual([{ id: 11, key: "reviewed", value: null }]);
    expect(withoutTag(REPORT, 99).tags).toEqual(REPORT.tags);
  });

  test("the cluster, and none", () => {
    expect(withCluster(REPORT, { id: 3, name: "Another" })).toMatchObject({
      cluster: { id: 3, name: "Another" },
      cluster_id: 3,
    });
    expect(withCluster(REPORT, null)).toMatchObject({ cluster: null, cluster_id: null });
  });

  test("a campaign linked has no behavior yet and stands where the service lists it; unlinked, it is gone", () => {
    const linked = withCampaign(REPORT, { id: 6, name: "December", status: "planned" }, true);
    expect(linked.campaigns).toEqual([
      { id: 6, name: "December", status: "planned", behaviors: 0, superseded_behaviors: 0 },
      REPORT.campaigns[0],
    ]);
    const older = withCampaign(REPORT, { id: 2, name: "August", status: "cancelled" }, true);
    expect(older.campaigns.map((one) => one.id)).toEqual([4, 2]);
    // Linking what is linked changes nothing: its behaviors stay counted.
    expect(withCampaign(REPORT, { id: 4, name: "October", status: "completed" }, true)).toBe(REPORT);
    expect(withCampaign(REPORT, { id: 4, name: "October", status: "completed" }, false).campaigns).toEqual([]);
    expect(withCampaign(REPORT, { id: 9, name: "None", status: "active" }, false).campaigns).toEqual(
      REPORT.campaigns,
    );
  });

  test("the job a re-run queued is the report's newest", () => {
    expect(
      withJob(REPORT, { id: 433, kind: "technique_mapping", state: "queued", error: null }).latest_job,
    ).toEqual({ id: 433, kind: "technique_mapping", state: "queued", error: null });
  });
});

describe("what an answer changes in the evidence shown", () => {
  test("a behavior takes the place of the one with its ID", () => {
    const answer = behavior(2, { verified: true, verified_at: "2026-11-13T10:00:00Z" });
    const next = withBehavior(EVIDENCE, answer);
    expect(next.behaviors[1]).toBe(answer);
    expect(next.behaviors[0]).toBe(EVIDENCE.behaviors[0]);
    expect(EVIDENCE.behaviors[1]!.verified).toBe(false);
    // One the evidence does not have changes nothing.
    expect(withBehavior(EVIDENCE, behavior(9)).behaviors).toEqual(EVIDENCE.behaviors);
  });

  test("a mapping takes the place of the one with its ID, in its behavior", () => {
    const answer = mapping(22, { needs_review: false, review_reason: null });
    const next = withMapping(EVIDENCE, answer);
    expect(next.behaviors[0]!.mappings).toEqual([EVIDENCE.behaviors[0]!.mappings[0], answer]);
    expect(next.behaviors[1]).toBe(EVIDENCE.behaviors[1]);
    expect(withMapping(EVIDENCE, mapping(99)).behaviors).toEqual(EVIDENCE.behaviors);
  });
});
