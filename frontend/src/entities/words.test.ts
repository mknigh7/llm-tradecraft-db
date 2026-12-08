// The words and rules of Entities. The closed sets it renders (an
// entity's kind and source, an alias's source, a tool's kind) are read
// from the API document, so that a member added to the service without
// words here fails this file.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  aliasHelp,
  aliasSource,
  alsoLine,
  attackLine,
  behaviorsLine,
  byName,
  checkAlias,
  DELETE_AGAIN,
  deletable,
  deletedWords,
  deleteIntro,
  deleteQuery,
  deleteReject,
  deleteTitle,
  emptyWords,
  entityAddress,
  formOf,
  isKind,
  isName,
  kindCount,
  kindPlural,
  KINDS,
  kindWord,
  anyByModel,
  linkedHelp,
  LIST_LIMIT,
  listAddress,
  listLabel,
  mentionLine,
  moreReports,
  notesHead,
  notesPatch,
  notesTitle,
  notesWords,
  readKind,
  readSearch,
  readSource,
  sourceLabel,
  sourceQuery,
  SOURCES,
  reportMeta,
  reportsCount,
  reportTitle,
  rowMark,
  sourceChip,
  sourceNote,
  TOOL_KIND,
  TOOL_KINDS,
  toolKindWord,
  typed,
  waiting,
  type LinkedMention,
} from "./words";

const spec = JSON.parse(
  readFileSync(join(import.meta.dirname, "..", "..", "openapi.json"), "utf8"),
) as { components: { schemas: Record<string, { enum?: string[] }> } };
const members = (name: string) => spec.components.schemas[name]!.enum!;

const mention = (more: Partial<LinkedMention> = {}): LinkedMention => ({
  id: 1,
  surface_text: "Blue Kitsune",
  start_line: 9,
  end_line: 9,
  figure_id: null,
  figure_ordinal: null,
  resolved_by: "alias",
  resolved_at: "2026-10-22T12:00:00Z",
  ...more,
});

describe("the closed sets of the API document", () => {
  test("every kind of entity is listed, in the artboard's order, and has its words", () => {
    expect([...KINDS].sort()).toEqual([...members("EntityKind")].sort());
    expect(KINDS).toEqual(["actor", "tool", "malware"]);
    expect(KINDS.map(kindWord)).toEqual(["actor", "tool", "malware family"]);
    expect(KINDS.map(kindPlural)).toEqual(["Actors", "Tools", "Malware"]);
  });

  test("every kind of tool has its words", () => {
    expect([...TOOL_KINDS].sort()).toEqual([...members("ToolKind")].sort());
    expect(TOOL_KINDS.map((kind) => TOOL_KIND[kind])).toEqual([
      "open source",
      "commercial",
      "custom",
      "LOLBin",
    ]);
    expect(toolKindWord(null)).toBe("not set");
    expect(toolKindWord("lolbin")).toBe("LOLBin");
  });

  test("the three sources are the document's", () => {
    expect([...members("EntitySource")].sort()).toEqual(["attack", "model", "operator"]);
    expect([...members("AliasSource")].sort()).toEqual(["attack", "model", "operator"]);
    expect(sourceChip("attack")).toBe("from ATT&CK");
    expect(sourceChip("operator")).toBe("operator-made");
    expect(sourceChip("model")).toBe("model-made");
    expect(aliasSource("attack")).toBe("ATT&CK");
    expect(aliasSource("operator")).toBe("operator");
    expect(aliasSource("model")).toBe("model");
    expect(sourceNote("attack")).toBe(
      "Name and description follow ATT&CK and are updated when a newer release is imported.",
    );
    expect(sourceNote("operator")).toBe(
      "Name and description are ours and are kept across ATT&CK imports.",
    );
    expect(sourceNote("model")).toBe(
      "A model's answer about a name made this entity. Name and description are ours and are kept across ATT&CK imports.",
    );
  });
});

describe("the address", () => {
  const read = (text: string) => new URLSearchParams(text);

  test("the kind of the list: `kind`, actors when it is left out or is no kind", () => {
    expect(readKind(read(""))).toBe("actor");
    expect(readKind(read("kind=tool"))).toBe("tool");
    expect(readKind(read("kind=malware"))).toBe("malware");
    expect(readKind(read("kind=campaign"))).toBe("actor");
    expect(isKind("tool")).toBe(true);
    expect(isKind("Tool")).toBe(false);
    expect(isKind(undefined)).toBe(false);
  });

  test("the search: `q` without the spaces around it, cut to what the service takes", () => {
    expect(readSearch(read(""))).toBe("");
    expect(readSearch(read("q=+cozy+bear+"))).toBe("cozy bear");
    expect(readSearch(read("q=+++"))).toBe("");
    expect(readSearch(read(`q=${"x".repeat(250)}`))).toHaveLength(200);
  });

  test("a list's address and an entity's; what is written is read back the same", () => {
    expect(listAddress("actor")).toBe("/entities");
    expect(listAddress("tool")).toBe("/entities?kind=tool");
    expect(listAddress("malware", " qak ")).toBe("/entities?kind=malware&q=qak");
    expect(listAddress("actor", "a&b=c")).toBe("/entities?q=a%26b%3Dc");
    expect(entityAddress("tool", 14)).toBe("/entities/tool/14");
    expect(entityAddress("actor", 1, "bear")).toBe("/entities/actor/1?q=bear");
    // What a list's address says is read back the same.
    for (const kind of KINDS) {
      for (const q of ["", "bear", "a&b=c #x"]) {
        const written = read(listAddress(kind, q).split("?")[1] ?? "");
        expect(readKind(written)).toBe(kind);
        expect(readSearch(written)).toBe(q);
        expect(readSearch(read(entityAddress(kind, 7, q).split("?")[1] ?? ""))).toBe(q);
      }
    }
  });
});

describe("the notice, the kinds and the list", () => {
  test("the names that wait: none, one, many", () => {
    expect(waiting(0)).toBeNull();
    expect(waiting(1)?.head).toBe("1 name is waiting to be resolved.");
    expect(waiting(11)?.head).toBe("11 names are waiting to be resolved.");
    expect(waiting(2946)?.head).toBe("2,946 names are waiting to be resolved.");
    expect(waiting(11)?.text).toBe(
      "A name that is not an exact alias match stays unlinked until you resolve it to an entity, create a new entity from it, or reject it.",
    );
  });

  test("a kind's number: what its list has, '200+' when the list is full", () => {
    expect(kindCount(0)).toBe("0");
    expect(kindCount(5)).toBe("5");
    expect(kindCount(LIST_LIMIT - 1)).toBe("199");
    expect(kindCount(LIST_LIMIT)).toBe("200+");
  });

  test("the list's label, with and without a search", () => {
    expect(listLabel("actor", "")).toBe("Actors, by name");
    expect(listLabel("malware", "")).toBe("Malware, by name");
    expect(listLabel("tool", "evil")).toBe('Tools with a name matching "evil"');
  });

  test("the rows are ordered by name, ignoring case, the newest first of two alike", () => {
    const rows = [
      { id: 1, name: "certutil" },
      { id: 2, name: "Cobalt Strike" },
      { id: 3, name: "APT29" },
      { id: 4, name: "apt29" },
      { id: 5, name: "Évil" },
    ];
    expect(byName(rows).map((row) => row.id)).toEqual([4, 3, 1, 2, 5]);
    // The list given is not changed.
    expect(rows[0]!.id).toBe(1);
  });

  test("the line under a name: the alias a search matched, when it is not the name", () => {
    expect(alsoLine({ name: "APT29", matched_alias: null })).toBe("");
    expect(alsoLine({ name: "APT29", matched_alias: "apt29" })).toBe("");
    expect(alsoLine({ name: "APT29", matched_alias: "Cozy Bear" })).toBe("also Cozy Bear");
  });

  test("a row's mark and its count of reports", () => {
    expect(rowMark({ attack_id: "G0016", source: "attack" })).toBe("G0016");
    expect(rowMark({ attack_id: null, source: "operator" })).toBe("operator-made");
    expect(rowMark({ attack_id: null, source: "model" })).toBe("model-made");
    // ATT&CK listed it since: the ID says more than who made it.
    expect(rowMark({ attack_id: "G1015", source: "model" })).toBe("G1015");
    expect(rowMark({ attack_id: "", source: "attack" })).toBe("no ATT&CK ID");
    expect(reportsCount(0)).toBe("0 reports");
    expect(reportsCount(1)).toBe("1 report");
    expect(reportsCount(7)).toBe("7 reports");
  });

  test("an empty list, with and without a search", () => {
    expect(emptyWords("actor", "")).toBe("No actor is stored yet.");
    expect(emptyWords("malware", "x")).toBe(
      "No malware family has a name matching that. If a report uses it, it will be waiting in the review queue.",
    );
  });
});

describe("an entity", () => {
  test("its header", () => {
    expect(attackLine({ attack_id: "G0016" })).toBe("ATT&CK G0016");
    expect(attackLine({ attack_id: null })).toBe("No ATT&CK ID");
    expect(isName({ name: "APT29" }, "APT29")).toBe(true);
    expect(isName({ name: "APT29" }, "apt29")).toBe(false);
  });

  test("the help of the aliases and of the linked reports name the kind", () => {
    expect(aliasHelp("malware")).toBe(
      "A name can belong to only one malware family, ignoring case. Names in reports that match an alias exactly are linked without review.",
    );
    expect(linkedHelp("tool")).toBe(
      "Under each report: the names in it that were linked to this tool, and whether a name matched an alias exactly or an operator chose. Up to 20 names for a report.",
    );
    // A model is named only where a name shown was decided by one.
    expect(linkedHelp("actor", true)).toBe(
      "Under each report: the names in it that were linked to this actor, and whether a name matched an alias exactly, an operator chose, or a model decided. Up to 20 names for a report.",
    );
    // How many of a report's behaviors are the entity's, once a model has said.
    const named = [mention()];
    expect(behaviorsLine({ behaviors: null, mentions: named }, "actor")).toBe("");
    expect(behaviorsLine({ behaviors: 0, mentions: named }, "actor")).toBe(
      "Named only: no behavior of the report is linked to it.",
    );
    // An operator's link: the report does not name the entity.
    expect(behaviorsLine({ behaviors: 0, mentions: [] }, "actor")).toBe("");
    expect(behaviorsLine({ behaviors: 1, mentions: named }, "actor")).toBe("1 behavior attributed to it");
    expect(behaviorsLine({ behaviors: 12, mentions: [] }, "malware")).toBe("12 behaviors done with it");
    expect(anyByModel([])).toBe(false);
    expect(anyByModel([{ mentions: [] }, { mentions: [mention(), mention({ resolved_by: "operator" })] }])).toBe(false);
    expect(anyByModel([{ mentions: [mention()] }, { mentions: [mention({ resolved_by: "model" })] }])).toBe(true);
  });

  test("the notes: their heading, and what stands for none", () => {
    expect(notesHead("tool")).toBe("Can we use it");
    expect(notesHead("actor")).toBe("Notes");
    expect(notesHead("malware")).toBe("Notes");
    expect(notesWords({ reproducibility_notes: null })).toBe("None written yet.");
    expect(notesWords({ reproducibility_notes: "  " })).toBe("None written yet.");
    expect(notesWords({ reproducibility_notes: "Usable." })).toBe("Usable.");
    expect(notesTitle("tool")).toBe("Edit tool kind and notes");
    expect(notesTitle("actor")).toBe("Edit notes");
  });

  test("a linked report's title and line", () => {
    expect(reportTitle({ id: 7, title: "A title" })).toBe("A title");
    expect(reportTitle({ id: 7, title: null })).toBe("Report 7");
    expect(reportTitle({ id: 7, title: " " })).toBe("Report 7");
    expect(reportMeta({ publisher: "Sample Publisher One", published_on: "2026-10-21" })).toBe(
      "Sample Publisher One · published 2026-10-21",
    );
    expect(reportMeta({ publisher: null, published_on: "2026-10-21" })).toBe("published 2026-10-21");
    expect(reportMeta({ publisher: "P", published_on: null })).toBe("P");
    expect(reportMeta({ publisher: null, published_on: null })).toBe("");
  });

  test("how a name was linked: the name as written, where, and by what", () => {
    expect(mentionLine(mention())).toBe('written as "Blue Kitsune" · line 9 · exact alias match');
    expect(mentionLine(mention({ end_line: 12 }))).toBe(
      'written as "Blue Kitsune" · lines 9–12 · exact alias match',
    );
    expect(mentionLine(mention({ end_line: null }))).toBe(
      'written as "Blue Kitsune" · line 9 · exact alias match',
    );
    expect(mentionLine(mention({ resolved_by: "operator" }))).toBe(
      'written as "Blue Kitsune" · line 9 · chosen by an operator on 2026-10-22',
    );
    expect(mentionLine(mention({ resolved_by: "operator", resolved_at: null }))).toBe(
      'written as "Blue Kitsune" · line 9 · chosen by an operator',
    );
    expect(mentionLine(mention({ resolved_by: "model" }))).toBe(
      'written as "Blue Kitsune" · line 9 · decided by a model on 2026-10-22',
    );
    expect(mentionLine(mention({ resolved_by: "model", resolved_at: null }))).toBe(
      'written as "Blue Kitsune" · line 9 · decided by a model',
    );
    expect(
      mentionLine(mention({ start_line: null, end_line: null, figure_id: 4, figure_ordinal: 3 })),
    ).toBe('written as "Blue Kitsune" · figure F3 · exact alias match');
    expect(mentionLine(mention({ start_line: null, end_line: null }))).toBe(
      'written as "Blue Kitsune" · exact alias match',
    );
  });

  test("more reports than are listed", () => {
    expect(moreReports(2, 2)).toBe("");
    expect(moreReports(0, 0)).toBe("");
    expect(moreReports(2, 7)).toBe("Showing 2 of 7 linked reports.");
    expect(moreReports(50, 1234)).toBe("Showing 50 of 1,234 linked reports.");
  });
});

describe("the writes", () => {
  test("'Add alias' sends the name without the spaces around it, and refuses none", () => {
    expect(checkAlias("  Blue Kitsune ")).toEqual({ alias: "Blue Kitsune" });
    expect(checkAlias("")).toEqual({ refusal: "Type a name first." });
    expect(checkAlias("   ")).toEqual({ refusal: "Type a name first." });
  });

  test("the notes' form is the entity's, and says when it was changed", () => {
    const tool = formOf({ tool_kind: "commercial", reproducibility_notes: "Licence." });
    expect(tool).toEqual({ toolKind: "commercial", notes: "Licence." });
    expect(formOf({ tool_kind: null, reproducibility_notes: null })).toEqual({ toolKind: "", notes: "" });
    expect(typed(tool, { ...tool })).toBe(false);
    expect(typed(tool, { ...tool, notes: "Licence" })).toBe(true);
    expect(typed(tool, { ...tool, toolKind: "" })).toBe(true);
  });

  test("the body: a tool is sent its kind and the notes, another entity the notes alone; null clears", () => {
    expect(notesPatch("tool", { toolKind: "lolbin", notes: "Built in.\nNothing to install." })).toEqual({
      tool_kind: "lolbin",
      reproducibility_notes: "Built in.\nNothing to install.",
    });
    expect(notesPatch("tool", { toolKind: "", notes: "  " })).toEqual({
      tool_kind: null,
      reproducibility_notes: null,
    });
    // Never a kind for an actor or malware: the service refuses one.
    expect(notesPatch("actor", { toolKind: "custom", notes: "Ours." })).toEqual({
      reproducibility_notes: "Ours.",
    });
    expect("tool_kind" in notesPatch("malware", { toolKind: "", notes: "" })).toBe(false);
    expect(notesPatch("malware", { toolKind: "", notes: "" })).toEqual({ reproducibility_notes: null });
    // The text is sent as typed, with the spaces around it.
    expect(notesPatch("actor", { toolKind: "", notes: " Ours. " })).toEqual({
      reproducibility_notes: " Ours. ",
    });
  });
});

describe("the source filter, and deleting an entity", () => {
  test("the source is `source` in the address, and stays with an entity's address", () => {
    expect(SOURCES).toEqual(["all", "attack", "operator", "model"]);
    expect(SOURCES.map(sourceLabel)).toEqual(["All", "ATT&CK", "Operator", "Model"]);
    expect(readSource(new URLSearchParams(""))).toBe("all");
    expect(readSource(new URLSearchParams("source=model"))).toBe("model");
    expect(readSource(new URLSearchParams("source=all"))).toBe("all");
    expect(readSource(new URLSearchParams("source=Model"))).toBe("all");
    expect(listAddress("actor", "", "all")).toBe("/entities");
    expect(listAddress("tool", "", "model")).toBe("/entities?kind=tool&source=model");
    expect(listAddress("malware", "ratel", "operator")).toBe(
      "/entities?kind=malware&source=operator&q=ratel",
    );
    expect(entityAddress("tool", 14, "", "attack")).toBe("/entities/tool/14?source=attack");
    expect(entityAddress("tool", 14, "ps", "model")).toBe("/entities/tool/14?source=model&q=ps");
    for (const source of SOURCES) {
      const written = new URLSearchParams(listAddress("tool", "x", source).split("?")[1] ?? "");
      expect(readSource(written)).toBe(source);
    }
    // What the service is asked: nothing for all.
    expect(sourceQuery("all")).toEqual({});
    expect(sourceQuery("model")).toEqual({ source: "model" });
  });

  test("an empty list says whose entities it has none of", () => {
    expect(emptyWords("tool", "")).toBe("No tool is stored yet.");
    expect(emptyWords("tool", "", "model")).toBe("No tool made by a model is stored.");
    expect(emptyWords("actor", "", "attack")).toBe("No actor from ATT&CK is stored.");
    expect(emptyWords("malware", "", "operator")).toBe("No malware family made by an operator is stored.");
    expect(emptyWords("tool", "rat")).toBe(
      "No tool has a name matching that. If a report uses it, it will be waiting in the review queue.",
    );
    // Under a source, an entity of another source may have the name: the
    // operator is not sent to the queue.
    expect(emptyWords("tool", "rat", "model")).toBe("No tool made by a model has a name matching that.");
  });

  test("only an entity made here can be deleted", () => {
    expect(deletable({ source: "model", attack_id: null })).toBe(true);
    expect(deletable({ source: "operator", attack_id: null })).toBe(true);
    expect(deletable({ source: "operator", attack_id: "" })).toBe(true);
    expect(deletable({ source: "attack", attack_id: "S0154" })).toBe(false);
    expect(deletable({ source: "attack", attack_id: null })).toBe(false);
    // One of ours that ATT&CK came to list: the service refuses it.
    expect(deletable({ source: "operator", attack_id: "S0154" })).toBe(false);
  });

  test("the dialog's words, and what each choice asks the service for", () => {
    expect(deleteTitle("malware")).toBe("Delete this malware family?");
    expect(deleteTitle("actor")).toBe("Delete this actor?");
    expect(deleteIntro({ name: "Ratel Loader", reports: 3 })).toBe(
      '"Ratel Loader" is removed with its aliases and its links to 3 reports. This cannot be undone.',
    );
    expect(deleteIntro({ name: "TA-Jade", reports: 1 })).toContain("its links to 1 report.");
    expect(DELETE_AGAIN.label).toBe("Decide its names again");
    expect(deleteReject("tool").label).toBe("It is not a tool: reject its names");
    expect(deleteReject("actor").label).toBe("It is not an actor: reject its names");
    expect(deleteReject("malware").label).toBe("It is not a malware family: reject its names");
    expect(deleteQuery("again")).toEqual({ mentions: "reopen" });
    expect(deleteQuery("reject")).toEqual({ mentions: "reject", remember: true });
  });

  test("what is said after a deletion is what the service answered", () => {
    expect(deletedWords("Ratel Loader", "again", { mentions: 3, remembered: 0 })).toBe(
      'Deleted "Ratel Loader". The 3 names that were resolved to it are decided again; what nothing settles waits in the review queue.',
    );
    expect(deletedWords("Ratel Loader", "again", { mentions: 1, remembered: 0 })).toBe(
      'Deleted "Ratel Loader". The 1 name that was resolved to it is decided again; what nothing settles waits in the review queue.',
    );
    expect(deletedWords("Ratel Loader", "again", { mentions: 0, remembered: 0 })).toBe(
      'Deleted "Ratel Loader". No name was resolved to it.',
    );
    expect(deletedWords("curl", "reject", { mentions: 3, remembered: 2 })).toBe(
      'Deleted "curl". The 3 names that were resolved to it are rejected, and 2 names are remembered as never an entity.',
    );
    expect(deletedWords("curl", "reject", { mentions: 1, remembered: 1 })).toBe(
      'Deleted "curl". The 1 name that was resolved to it is rejected, and 1 name is remembered as never an entity.',
    );
    expect(deletedWords("curl", "reject", { mentions: 0, remembered: 1 })).toBe(
      'Deleted "curl". No name was resolved to it, and 1 name is remembered as never an entity.',
    );
  });
});
