import { expect, test } from "vitest";
import type { Counts, EntityListed, MentionCandidate, QueuedMention } from "../api/client";
import {
  answerOf,
  choiceKey,
  choiceLabel,
  citedAt,
  confirmWords,
  countFor,
  createBody,
  differsBy,
  failedAgo,
  failedWords,
  foundMeta,
  hasIs,
  hintWords,
  kindPlural,
  kindsFor,
  pickLabel,
  pickWhat,
  leadWords,
  moreWords,
  nameRefusal,
  NEVER_BODY,
  neverWords,
  offerFor,
  oldestFirst,
  readShow,
  REJECT_BODY,
  reportMeta,
  resolveBody,
  resultWords,
  retryable,
  showLabel,
  shows,
  SHOWS,
  stateWords,
  suggestedChoice,
  toggleWords,
  waitWords,
  whereWords,
  writeShow,
} from "./queue";

const COUNTS: Counts = {
  reports: {
    ingesting: 3,
    awaiting_review: 4,
    capturing_figures: 1,
    awaiting_figure_selection: 2,
    enriching: 5,
    ready: 196,
    failed: 1,
  },
  unresolved_mentions: 11,
};

function mention(more: Partial<QueuedMention> = {}): QueuedMention {
  return {
    id: 1,
    surface_text: "Volt-Typhoon",
    entity_kind: "actor",
    status: "unresolved",
    entity: null,
    start_line: 14,
    end_line: 14,
    figure_id: null,
    figure_ordinal: null,
    report: { id: 211, title: "Edge device persistence in telecom networks" },
    resolved_at: null,
    decided_by: null,
    reopened_at: null,
    candidates: [],
    suggestion: null,
    ...more,
  };
}

const candidate = (more: Partial<MentionCandidate> = {}): MentionCandidate => ({
  entity_id: 46,
  kind: "actor",
  name: "Volt Typhoon",
  matched_alias: "Volt Typhoon",
  reason: "similar_name",
  ...more,
});

test("the filter is `show` in the address; anything else is all", () => {
  expect(readShow(new URLSearchParams(""))).toBe("all");
  for (const show of SHOWS) {
    const written = writeShow(show, new URLSearchParams("other=1"));
    expect(readShow(written)).toBe(show);
    expect(written.get("other")).toBe("1");
  }
  expect(writeShow("all", new URLSearchParams("show=failed")).toString()).toBe("");
  expect(writeShow("mentions", new URLSearchParams("")).toString()).toBe("show=mentions");
  expect(readShow(new URLSearchParams("show=all"))).toBe("all");
  expect(readShow(new URLSearchParams("show=everything"))).toBe("all");
  expect(readShow(new URLSearchParams("show=Failed"))).toBe("all");
  // The names a model decided: a filter of its own, with no number.
  expect(SHOWS).not.toContain("decided");
  expect(writeShow("decided", new URLSearchParams("")).toString()).toBe("show=decided");
  expect(readShow(new URLSearchParams("show=decided"))).toBe("decided");
  expect(showLabel("decided")).toBe("Decided by a model");
  expect(shows("all", "decided")).toBe(false);
  expect(shows("decided", "decided")).toBe(true);
  expect(shows("decided", "mentions")).toBe(false);
  expect(countFor("decided", COUNTS)).toBe(0);
});

test("a filter shows its own section, and all shows the four", () => {
  expect((["drafts", "figures", "mentions", "failed"] as const).map((one) => shows("all", one))).toEqual([
    true,
    true,
    true,
    true,
  ]);
  expect(shows("drafts", "drafts")).toBe(true);
  expect(shows("drafts", "figures")).toBe(false);
  expect(shows("failed", "mentions")).toBe(false);
  expect(SHOWS.map(showLabel)).toEqual([
    "All",
    "Text to confirm",
    "Figures to select",
    "Names to resolve",
    "Failed",
  ]);
});

test("the numbers are the service's counts, and all is their sum", () => {
  expect(SHOWS.map((show) => countFor(show, COUNTS))).toEqual([18, 4, 2, 11, 1]);
  expect(countFor("all", { reports: {}, unresolved_mentions: 0 })).toBe(0);
  expect(leadWords(18)).toBe(
    "18 items are waiting on you. Nothing here moves until you act. Oldest first.",
  );
  expect(leadWords(1)).toBe("1 item is waiting on you. Nothing here moves until you act. Oldest first.");
  expect(leadWords(0)).toBe("Nothing is waiting on you. Nothing here moves until you act. Oldest first.");
  expect(leadWords(2946)).toContain("2,946 items are waiting on you.");
});

test("reports are listed by how long they have waited, the longest first", () => {
  const rows = [
    { id: 5, updated_at: "2026-11-13T04:00:00Z" },
    { id: 2, updated_at: "2026-11-09T10:00:00Z" },
    { id: 9, updated_at: "2026-11-12T10:00:00Z" },
    { id: 3, updated_at: "2026-11-09T10:00:00Z" },
  ];
  expect(oldestFirst(rows).map((row) => row.id)).toEqual([2, 3, 9, 5]);
  // The list given is left as it was.
  expect(rows.map((row) => row.id)).toEqual([5, 2, 9, 3]);
});

test("a waiting report's line: the publisher and the kind of source, and how long", () => {
  expect(reportMeta({ publisher: "Sample Publisher One", mime_type: "application/pdf" })).toBe(
    "Sample Publisher One · PDF",
  );
  expect(reportMeta({ publisher: "Sample Publisher Three", mime_type: "text/html" })).toBe(
    "Sample Publisher Three · web page",
  );
  expect(reportMeta({ publisher: null, mime_type: "text/markdown" })).toBe("Markdown");
  expect(reportMeta({ publisher: "P", mime_type: "text/plain; charset=utf-8" })).toBe("P · plain text");
  expect(reportMeta({ publisher: "P", mime_type: null })).toBe("P");
  expect(reportMeta({ publisher: "P", mime_type: "application/zip" })).toBe("P");
  expect(reportMeta({ publisher: null, mime_type: null })).toBe("");
  const now = Date.parse("2026-11-13T10:00:00Z");
  expect(waitWords({ updated_at: "2026-11-09T09:00:00Z" }, now)).toBe("waiting 4 d");
  expect(waitWords({ updated_at: "2026-11-13T04:00:00Z" }, now)).toBe("waiting 6 h");
  expect(waitWords({ updated_at: "2026-11-13T11:00:00Z" }, now)).toBe("waiting");
  expect(failedAgo({ updated_at: "2026-11-13T05:00:00Z" }, now)).toBe("failed 5 h ago");
  expect(failedAgo({ updated_at: "2026-11-13T11:00:00Z" }, now)).toBe("failed");
});

test("a failed report's row says which stage stopped, in the service's words, and what a retry does", () => {
  expect(
    failedWords({
      id: 880,
      kind: "technique_mapping",
      state: "failed",
      error: "the model's answer did not match the schema after 3 attempts.",
    }),
  ).toEqual({
    said: "Technique mapping stopped: the model's answer did not match the schema after 3 attempts.",
    note: "Text and figures are intact. A retry reruns only this stage.",
  });
  expect(failedWords({ id: 1, kind: "ingest", state: "failed", error: null })).toEqual({
    said: "Ingestion stopped.",
    note: "A retry reruns only this stage.",
  });
  expect(failedWords({ id: 1, kind: "figure_capture", state: "failed", error: "" })).toEqual({
    said: "Figure capture stopped.",
    note: "The text is intact. A retry reruns only this stage.",
  });
  expect(failedWords({ id: 1, kind: "extraction", state: "cancelled", error: null }).said).toBe(
    "Extraction was cancelled.",
  );
  expect(failedWords(null)).toEqual({
    said: "The report failed.",
    note: "No job is recorded for it.",
  });
  expect(retryable({ id: 1, kind: "ingest", state: "failed", error: null })).toBe(true);
  expect(retryable({ id: 1, kind: "ingest", state: "cancelled", error: null })).toBe(true);
  expect(retryable({ id: 1, kind: "ingest", state: "queued", error: null })).toBe(false);
  expect(retryable({ id: 1, kind: "ingest", state: "running", error: null })).toBe(false);
  expect(retryable({ id: 1, kind: "ingest", state: "succeeded", error: null })).toBe(false);
  expect(retryable(null)).toBe(false);
});

test("where a name is cited: its lines or its figure, after the report's title", () => {
  expect(citedAt({ start_line: 14, end_line: 14, figure_ordinal: null })).toBe("L14");
  expect(citedAt({ start_line: 14, end_line: null, figure_ordinal: null })).toBe("L14");
  expect(citedAt({ start_line: 14, end_line: 16, figure_ordinal: null })).toBe("L14–16");
  expect(citedAt({ start_line: null, end_line: null, figure_ordinal: 3 })).toBe("F3");
  expect(citedAt({ start_line: null, end_line: null, figure_ordinal: null })).toBe("");
  expect(whereWords(mention())).toBe("Edge device persistence in telecom networks · L14");
  expect(whereWords(mention({ report: { id: 7, title: null }, start_line: null }))).toBe("Report 7");
});

test("how two written forms of a name differ", () => {
  expect(differsBy("CobaltStrike", "Cobalt Strike")).toBe("spacing");
  expect(differsBy("Volt-Typhoon", "Volt Typhoon")).toBe("punctuation");
  expect(differsBy("Cobalt-Strike", "CobaltStrike")).toBe("spacing and punctuation");
  expect(differsBy("volt typhoon", "Volt Typhoon")).toBe("spacing");
  expect(differsBy("APT-29", "APT29")).toBe("spacing and punctuation");
  expect(differsBy("Volt Typhoon", "Salt Typhoon")).toBe("");
});

test("the hint names each candidate and why it is one", () => {
  expect(hintWords(mention())).toBe("No candidates.");
  expect(hintWords(mention({ candidates: [candidate()] }))).toBe(
    "Candidate: Volt Typhoon, the same name but for punctuation.",
  );
  expect(
    hintWords(
      mention({
        surface_text: "CobaltStrike",
        entity_kind: "tool",
        candidates: [candidate({ entity_id: 35, kind: "tool", name: "Cobalt Strike", matched_alias: "Cobalt Strike" })],
      }),
    ),
  ).toBe("Candidate: Cobalt Strike, the same name but for spacing.");
  // The alias that matched, when it is not the entity's name.
  expect(
    hintWords(
      mention({
        surface_text: "Octo-Tempest",
        candidates: [candidate({ entity_id: 45, name: "Scattered Spider", matched_alias: "Octo Tempest" })],
      }),
    ),
  ).toBe('Candidate: Scattered Spider (alias "Octo Tempest"), the same name but for punctuation.');
  // The same name under another kind, and two candidates.
  expect(
    hintWords(
      mention({
        surface_text: "Mimikatz",
        entity_kind: "malware",
        candidates: [
          candidate({ entity_id: 36, kind: "tool", name: "Mimikatz", matched_alias: "Mimikatz", reason: "other_kind" }),
          candidate({ entity_id: 41, kind: "actor", name: "Mimikatz Crew", matched_alias: "mimikatz", reason: "other_kind" }),
        ],
      }),
    ),
  ).toBe(
    'Candidates: Mimikatz, a tool with the same name; Mimikatz Crew (alias "mimikatz"), an actor with the same name.',
  );
  // A similar name under another kind: the kind, and how the name differs.
  const tool = candidate({ entity_id: 35, kind: "tool", name: "Cobalt Strike", matched_alias: "Cobalt Strike" });
  const written = mention({ surface_text: "CobaltStrike", entity_kind: "malware", candidates: [tool] });
  expect(hintWords(written)).toBe("Candidate: Cobalt Strike, a tool with the same name but for spacing.");
  expect(
    hintWords(
      mention({
        surface_text: "Cobalt-Strike",
        entity_kind: "malware",
        candidates: [
          candidate({ entity_id: 41, name: "Beacon Crew", matched_alias: "CobaltStrike" }),
          { ...tool, reason: "other_kind", matched_alias: "cobalt-strike" },
        ],
      }),
    ),
  ).toBe(
    'Candidates: Beacon Crew (alias "CobaltStrike"), an actor with the same name but for spacing and punctuation; Cobalt Strike (alias "cobalt-strike"), a tool with the same name.',
  );
  // One the page cannot tell the difference of.
  expect(hintWords({ ...written, surface_text: "Cobalt Striké" })).toBe(
    "Candidate: Cobalt Strike, a tool with a similar name.",
  );
  // A tool can be what a name taken as malware is: "Is …" is offered,
  // on the row itself where no model answered.
  expect(offerFor(written)).toEqual({
    main: { kind: "is", entityId: 35, name: "Cobalt Strike", entityKind: "tool" },
    entity: [{ kind: "new" }, { kind: "pick" }],
    not: [{ kind: "reject" }, { kind: "never" }],
  });
  // An actor cannot: it is only named.
  const crew = candidate({ entity_id: 41, kind: "actor", name: "Cobalt Crew", matched_alias: "CobaltStrike" });
  expect(offerFor({ ...written, candidates: [crew] })).toEqual({
    main: null,
    entity: [{ kind: "new" }, { kind: "pick" }],
    not: [{ kind: "reject" }, { kind: "never" }],
  });
  // A reopened name that an entity of its kind has exactly, by an alias.
  expect(
    hintWords(
      mention({
        surface_text: "Octo Tempest",
        candidates: [
          candidate({ name: "Scattered Spider", matched_alias: "Octo Tempest", reason: "same_name" }),
        ],
      }),
    ),
  ).toBe('Candidate: Scattered Spider (alias "Octo Tempest"), the same name.');
  // A reason the page cannot put into words.
  expect(
    hintWords(mention({ surface_text: "Volt", candidates: [candidate({ reason: "something new" })] })),
  ).toBe("Candidate: Volt Typhoon, a similar name.");
});

const all = (offer: ReturnType<typeof offerFor>) => [
  ...(offer.main === null ? [] : [offer.main]),
  ...offer.entity,
  ...offer.not,
];

test("a name's choices: 'Is …' for each candidate it can be, then new, pick, reject and never", () => {
  const plain = mention();
  expect(offerFor(plain).main).toBeNull();
  expect(all(offerFor(plain)).map((choice) => choiceLabel(choice, "actor"))).toEqual([
    "New actor",
    "Pick existing…",
    "Reject",
    "Never an actor",
  ]);
  expect(toggleWords(false, offerFor(plain))).toBe("Choose…");
  expect(toggleWords(true, offerFor(plain))).toBe("Close");
  expect(hasIs(offerFor(plain))).toBe(false);
  const withCandidates = mention({
    candidates: [
      candidate(),
      // Software is never what an actor's name is.
      candidate({ entity_id: 36, kind: "tool", name: "Volt Typhoon", reason: "other_kind" }),
      candidate({ entity_id: 37, kind: "malware", name: "Volt Typhoon", reason: "other_kind" }),
      candidate({ entity_id: 47, name: "Volt Typhoon II", matched_alias: "VoltTyphoon" }),
      // The same entity twice is one choice.
      candidate({ matched_alias: "VOLT TYPHOON" }),
    ],
  });
  // With no answer of a model, the first candidate is on the row.
  const offer = offerFor(withCandidates);
  expect(offer).toEqual({
    main: { kind: "is", entityId: 46, name: "Volt Typhoon" },
    entity: [{ kind: "is", entityId: 47, name: "Volt Typhoon II" }, { kind: "new" }, { kind: "pick" }],
    not: [{ kind: "reject" }, { kind: "never" }],
  });
  expect(toggleWords(false, offer)).toBe("Other…");
  expect(hasIs(offer)).toBe(true);
  expect(all(offer).map(choiceKey)).toEqual(["is-46", "is-47", "new-own", "pick", "reject", "never"]);
  expect(choiceLabel({ kind: "is", entityId: 46, name: "Volt Typhoon" }, "actor")).toBe("Is Volt Typhoon");
  expect(choiceLabel({ kind: "new" }, "malware")).toBe("New malware");
  expect(choiceLabel({ kind: "new", entityKind: "malware" }, "tool")).toBe("New malware");
  expect(choiceKey({ kind: "new", entityKind: "malware" })).toBe("new-malware");
  expect(choiceLabel({ kind: "never" }, "actor")).toBe("Never an actor");
  expect(choiceLabel({ kind: "never" }, "tool")).toBe("Never a tool");
  expect(choiceLabel({ kind: "never" }, "malware")).toBe("Never malware");
  expect(neverWords("tool", offer)).toBe(
    'Reject settles this name in this report only. "Never a tool" rejects the name here, where it waits in other reports, and in later ones.',
  );
});

type Suggestion = NonNullable<QueuedMention["suggestion"]>;

const suggestion = (more: Partial<Suggestion> = {}): Suggestion => ({
  decision: "existing",
  entity: { id: 46, name: "Volt Typhoon" },
  kind: "actor",
  confidence: "high",
  reason: "The same name, written with a hyphen.",
  error: null,
  applied: false,
  held: null,
  current: true,
  policy_id: 3,
  prompt_version: "names-1",
  model_id: "sample-model",
  job_id: 77,
  ...more,
});

test("a model's answer is the choice on the row, when it can be taken as it is", () => {
  // An entity that is also the candidate: one choice, not two.
  const known = mention({ candidates: [candidate()], suggestion: suggestion() });
  expect(offerFor(known)).toEqual({
    main: { kind: "is", entityId: 46, name: "Volt Typhoon" },
    entity: [{ kind: "new" }, { kind: "pick" }],
    not: [{ kind: "reject" }, { kind: "never" }],
  });
  expect(answerOf(known)).toEqual({
    said: "Model: is Volt Typhoon",
    sure: "sure",
    warn: false,
    why: null,
    reason: '"The same name, written with a hyphen."',
  });
  // An entity the queue does not list as a candidate: the model is offered more.
  const unlisted = mention({
    surface_text: "PsExec.exe",
    entity_kind: "tool",
    suggestion: suggestion({ entity: { id: 70, name: "PsExec" }, kind: "tool" }),
  });
  expect(suggestedChoice(unlisted)).toEqual({ kind: "is", entityId: 70, name: "PsExec" });
  // No candidate says what such an entity is. Where the model takes the
  // name for a kind the name cannot be, the entity is not offered: the
  // service would refuse it.
  expect(
    suggestedChoice({
      ...unlisted,
      suggestion: suggestion({ entity: { id: 41, name: "Lazarus Group" }, kind: "actor", confidence: "low" }),
    }),
  ).toBeNull();
  // The other software kind is one it can be.
  expect(
    suggestedChoice({ ...unlisted, suggestion: suggestion({ entity: { id: 70, name: "PsExec" }, kind: "malware" }) }),
  ).toEqual({ kind: "is", entityId: 70, name: "PsExec" });
  // A candidate of the other software kind says what the entity is.
  const family = candidate({ entity_id: 60, kind: "malware", name: "Cobalt Strike" });
  expect(
    suggestedChoice(
      mention({
        entity_kind: "tool",
        candidates: [family],
        suggestion: suggestion({ entity: { id: 60, name: "Cobalt Strike" } }),
      }),
    ),
  ).toEqual({ kind: "is", entityId: 60, name: "Cobalt Strike", entityKind: "malware" });
  // A candidate the name cannot be is not offered, whatever the answer.
  const crew = candidate({ entity_id: 41, kind: "actor", name: "Cobalt Crew" });
  expect(
    suggestedChoice(
      mention({
        entity_kind: "tool",
        candidates: [crew],
        suggestion: suggestion({ entity: { id: 41, name: "Cobalt Crew" } }),
      }),
    ),
  ).toBeNull();

  // A new entity of the other software kind: its kind is on the button
  // and in the request, and the name's own kind stays a choice.
  const loader = mention({
    surface_text: "Ratel Loader",
    entity_kind: "tool",
    suggestion: suggestion({ decision: "new", entity: null, kind: "malware", confidence: "low" }),
  });
  expect(offerFor(loader)).toEqual({
    main: { kind: "new", entityKind: "malware" },
    entity: [{ kind: "new" }, { kind: "pick" }],
    not: [{ kind: "reject" }, { kind: "never" }],
  });
  expect(choiceLabel(offerFor(loader).main!, "tool")).toBe("New malware");
  expect(answerOf(loader)).toMatchObject({
    said: "Model: a new malware family",
    sure: "not sure",
    warn: true,
  });
  // Of the name's own kind: the one "New …".
  expect(
    offerFor(mention({ suggestion: suggestion({ decision: "new", entity: null }) })),
  ).toMatchObject({ main: { kind: "new" }, entity: [{ kind: "pick" }] });
  // An actor is never software: no choice on the row.
  expect(
    suggestedChoice(mention({ suggestion: suggestion({ decision: "new", entity: null, kind: "tool" }) })),
  ).toBeNull();

  // Not an entity: "Reject" is on the row, and "Never …" stays with the others.
  const role = mention({
    surface_text: "the affiliate",
    suggestion: suggestion({ decision: "not_an_entity", entity: null }),
  });
  expect(offerFor(role)).toEqual({
    main: { kind: "reject" },
    entity: [{ kind: "new" }, { kind: "pick" }],
    not: [{ kind: "never" }],
  });
  expect(answerOf(role)?.said).toBe("Model: not an entity");
  expect(neverWords("actor", offerFor(role))).toBe(
    '"Never an actor" rejects the name here, where it waits in other reports, and in later ones.',
  );
});

test("an answer that cannot be taken is said, and no choice is on the row for it", () => {
  // Held by a rule: why, in the page's words; the candidate is not put forward either.
  const held = mention({
    candidates: [candidate()],
    suggestion: suggestion({ entity: null, held: "entity_gone" }),
  });
  expect(offerFor(held).main).toBeNull();
  expect(offerFor(held).entity[0]).toEqual({ kind: "is", entityId: 46, name: "Volt Typhoon" });
  expect(answerOf(held)).toEqual({
    said: "Model: an entity that has been deleted since",
    sure: "sure, not applied",
    warn: true,
    why: "The entity it chose has been deleted since.",
    reason: '"The same name, written with a hyphen."',
  });
  expect(answerOf(mention({ suggestion: suggestion({ held: "name_taken" }) }))?.why).toBe(
    "An entity has this name already.",
  );
  // A code the page has no words for.
  expect(answerOf(mention({ suggestion: suggestion({ held: "something new" }) }))).toMatchObject({
    sure: "sure, not applied",
    why: null,
  });
  // The entity of the answer is gone, with nothing held: said, and not offered.
  const gone = mention({ suggestion: suggestion({ entity: null }) });
  expect(suggestedChoice(gone)).toBeNull();
  expect(answerOf(gone)?.said).toBe("Model: an entity that has been deleted since");

  // No answer, no decision, or an answer of a policy that is not the
  // active one: nothing is said, and the first candidate is on the row.
  for (const none of [
    null,
    suggestion({ decision: null, entity: null, error: "refused" }),
    suggestion({ current: false }),
  ]) {
    const waiting = mention({ candidates: [candidate({ entity_id: 47, name: "Volt Typhoon II" })], suggestion: none });
    expect(answerOf(waiting)).toBeNull();
    expect(offerFor(waiting).main).toEqual({ kind: "is", entityId: 47, name: "Volt Typhoon II" });
  }

  // Applied, and the name reopened since: what was decided, and no
  // choice from it, since the same press would be refused.
  const reopened = mention({
    reopened_at: "2026-11-21T10:00:00Z",
    candidates: [candidate({ reason: "same_name" })],
    suggestion: suggestion({ decision: "new", entity: null, applied: true, current: false }),
  });
  expect(answerOf(reopened)).toMatchObject({ said: "A model had decided: a new actor", sure: "sure" });
  expect(offerFor(reopened).main).toBeNull();
  expect(toggleWords(false, offerFor(reopened))).toBe("Choose…");
  expect(stateWords(reopened)).toBe("reopened 2026-11-21");
  expect(stateWords(mention())).toBe("");
  // An answer an operator took, making the entity, and the name reopened:
  // the answer was not applied by the service, and the entity has the
  // name. "New …" is not put forward again; the entity is among the choices.
  const made = mention({
    surface_text: "Ratel Loader",
    entity_kind: "tool",
    reopened_at: "2026-11-21T10:00:00Z",
    candidates: [candidate({ entity_id: 66, kind: "tool", name: "Ratel Loader", reason: "same_name" })],
    suggestion: suggestion({ decision: "new", entity: null, kind: "tool" }),
  });
  expect(suggestedChoice(made)).toBeNull();
  // Nor are the two other requests the service would refuse while the
  // entity has the name: another entity of it, and the name on the list.
  expect(offerFor(made)).toEqual({
    main: null,
    entity: [{ kind: "is", entityId: 66, name: "Ratel Loader" }, { kind: "pick" }],
    not: [{ kind: "reject" }],
  });
  expect(neverWords("tool", offerFor(made))).toBe(
    "Reject settles this name in this report only. A tool has this name: it cannot be made again, or rejected for every report.",
  );
  // The same for an entity of the other software kind that the answer proposed.
  expect(
    suggestedChoice({
      ...made,
      candidates: [candidate({ entity_id: 66, kind: "malware", name: "Ratel Loader", reason: "other_kind" })],
      suggestion: suggestion({ decision: "new", entity: null, kind: "malware" }),
    }),
  ).toBeNull();
  // A name that is only similar does not stand in the way.
  expect(
    suggestedChoice({
      ...made,
      candidates: [candidate({ entity_id: 67, kind: "tool", name: "RatelLoader", reason: "similar_name" })],
    }),
  ).toEqual({ kind: "new" });
  // A reason of nothing is not quoted.
  expect(answerOf(mention({ suggestion: suggestion({ reason: "" }) }))?.reason).toBeNull();
});

test("a name a model decided says what became of it", () => {
  const resolved = mention({
    status: "resolved",
    decided_by: "model",
    resolved_at: "2026-11-21T09:00:00Z",
    entity: { id: 46, name: "Volt Typhoon", kind: "actor" },
    suggestion: suggestion({ applied: true }),
  });
  expect(answerOf(resolved)).toEqual({
    said: "Model: resolved to Volt Typhoon",
    sure: "sure",
    warn: false,
    why: null,
    reason: '"The same name, written with a hyphen."',
  });
  expect(stateWords(resolved)).toBe("decided 2026-11-21");
  expect(
    answerOf({
      ...resolved,
      entity: { id: 52, name: "Ratel Loader", kind: "malware" },
      suggestion: suggestion({ decision: "new", entity: null, kind: "malware", applied: true }),
    })?.said,
  ).toBe("Model: new malware created, Ratel Loader");
  expect(
    answerOf({
      ...resolved,
      status: "rejected",
      entity: null,
      suggestion: suggestion({ decision: "not_an_entity", entity: null, applied: true }),
    })?.said,
  ).toBe("Model: rejected");
  // The stored answer is gone: what became of it is still said.
  expect(answerOf({ ...resolved, suggestion: null })).toMatchObject({
    said: "Model: resolved to Volt Typhoon",
    sure: null,
    reason: null,
  });
  // A name an operator decided is not a model's.
  expect(answerOf({ ...resolved, decided_by: "operator" })).toBeNull();
});

test("the body of each decision, with nothing in it that the service refuses", () => {
  expect(resolveBody(46)).toEqual({ action: "resolve", entity_id: 46 });
  expect(resolveBody(46, true)).toEqual({ action: "resolve", entity_id: 46, remember: true });
  expect(REJECT_BODY).toEqual({ action: "reject" });
  expect(NEVER_BODY).toEqual({ action: "reject", remember: true });
  // The kind is sent only for a new entity that is not of the name's kind.
  expect(createBody("Ratel Loader", "Ratel Loader", "malware")).toEqual({ action: "create", kind: "malware" });
  expect(createBody("Ratel Loader", "Ratel", "malware")).toEqual({
    action: "create",
    name: "Ratel",
    kind: "malware",
  });
  // The written form is the name unless another is typed.
  expect(createBody("Cluster Amber", "Cluster Amber")).toEqual({ action: "create" });
  expect(createBody("Cluster Amber", "  Cluster Amber ")).toEqual({ action: "create" });
  expect(createBody("Cluster Amber", " Amber Cluster ")).toEqual({
    action: "create",
    name: "Amber Cluster",
  });
  expect(createBody("Cluster Amber", "cluster amber")).toEqual({ action: "create", name: "cluster amber" });
  expect(nameRefusal("", "actor")).toBe("Give the new actor a name.");
  expect(nameRefusal("   ", "tool")).toBe("Give the new tool a name.");
  expect(nameRefusal("x", "tool")).toBeNull();
});

test("the words of a decision", () => {
  expect(confirmWords("Volt-Typhoon", "actor")).toBe(
    'Create a new actor? Whatever name you give it, "Volt-Typhoon" is kept as an alias.',
  );
  expect(resultWords("reject", "tool", null, 0, true)).toBe("rejected, and remembered");
  expect(resultWords("reject", "tool", null, 2, true)).toBe("rejected, and 2 more of the same name");
  expect(resultWords("reject", "tool", null, 2)).toBe("rejected");
  expect(resultWords("resolve", "actor", "Volt Typhoon")).toBe("resolved to Volt Typhoon");
  expect(resultWords("resolve", "actor", null)).toBe("resolved");
  expect(resultWords("create", "tool", "Cobalt Strike")).toBe("new tool created");
  expect(resultWords("reject", "actor", null)).toBe("rejected");
  expect(resultWords("resolve", "actor", "Volt Typhoon", 2)).toBe(
    "resolved to Volt Typhoon, and 2 more of the same name",
  );
  expect(resultWords("create", "tool", null, 1)).toBe("new tool created, and 1 more of the same name");
});

test("a found entity's line, and what the picker's list is of", () => {
  const entity = (more: Partial<EntityListed>): EntityListed => ({
    id: 45,
    kind: "actor",
    name: "Scattered Spider",
    attack_id: "G1015",
    source: "attack",
    reports: 3,
    matched_alias: null,
    ...more,
  });
  expect(foundMeta(entity({ matched_alias: "Octo Tempest" }))).toBe('actor · G1015 · alias "Octo Tempest"');
  expect(foundMeta(entity({ matched_alias: "scattered spider" }))).toBe("actor · G1015");
  expect(foundMeta(entity({ name: "Storm-0501", attack_id: null, source: "operator" }))).toBe(
    "actor · operator entity",
  );
  expect(foundMeta(entity({ name: "EggStreme", kind: "malware", attack_id: null, source: "model" }))).toBe(
    "malware · model entity",
  );
  expect(foundMeta(entity({ kind: "tool", attack_id: null }))).toBe("tool");
  expect(kindPlural("actor")).toBe("actors");
  expect(kindPlural("tool")).toBe("tools");
  expect(kindPlural("malware")).toBe("malware");
});

test("a name can be an entity of its own kind, and a tool can be malware and the reverse", () => {
  expect(kindsFor("actor")).toEqual(["actor"]);
  expect(kindsFor("tool")).toEqual(["tool", "malware"]);
  expect(kindsFor("malware")).toEqual(["malware", "tool"]);
  expect(pickLabel("actor")).toBe("Find an existing actor by name or alias");
  expect(pickLabel("tool")).toBe("Find an existing tool or malware by name or alias");
  expect(pickLabel("malware")).toBe("Find an existing tool or malware by name or alias");
  expect(pickWhat("actor")).toBe("actors");
  expect(pickWhat("tool")).toBe("tools and malware");
  expect(pickWhat("malware")).toBe("tools and malware");
  // A tool candidate of a malware name, and a malware candidate of a tool name.
  const tool = candidate({ entity_id: 36, kind: "tool", name: "Mimikatz", reason: "other_kind" });
  const family = candidate({ entity_id: 60, kind: "malware", name: "Cobalt Strike" });
  const asTool = offerFor(mention({ entity_kind: "malware", candidates: [tool] })).main!;
  expect(asTool).toEqual({ kind: "is", entityId: 36, name: "Mimikatz", entityKind: "tool" });
  expect(choiceLabel(asTool, "malware")).toBe("Is Mimikatz, a tool");
  const asMalware = offerFor(mention({ entity_kind: "tool", candidates: [family] })).main!;
  expect(asMalware).toEqual({ kind: "is", entityId: 60, name: "Cobalt Strike", entityKind: "malware" });
  expect(choiceLabel(asMalware, "tool")).toBe("Is Cobalt Strike, a malware");
  // Of the name's own kind: the name alone.
  expect(choiceLabel(offerFor(mention({ entity_kind: "tool", candidates: [tool] })).main!, "tool")).toBe(
    "Is Mimikatz",
  );
});

test("'Show more' names how many more it shows, when the service's count says", () => {
  expect(moreWords(7)).toBe("Show 7 more names");
  expect(moreWords(1)).toBe("Show 1 more name");
  expect(moreWords(10)).toBe("Show 10 more names");
  expect(moreWords(43)).toBe("Show 10 more names");
  expect(moreWords(0)).toBe("Show more names");
  expect(moreWords(-2)).toBe("Show more names");
});
