// The Markdown export of a brief (markdown.ts): every rule of the layout
// in design 8.6, the escaping of every string from the API, "None.", the
// file name, and that two exports are the same bytes.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { afterEach, describe, expect, it } from "vitest";
import { briefFileName, briefMarkdown, one, prose, type Brief } from "./markdown";

type Reference = Brief["referenced_behaviors"][number];
type Behavior = NonNullable<Reference["behavior"]>;

function behavior(id: number, ordinal: number, statement: string, more: Partial<Behavior> = {}): Behavior {
  return {
    id,
    ordinal,
    statement,
    classification: "report_supported",
    confidence: "high",
    verified: false,
    verified_at: null,
    uncertainties: [],
    procedures: [],
    actors: [],
    tools: [],
    targets: [],
    mappings: [],
    sources: [{ start_line: 120, end_line: 134, figure_id: null, figure_ordinal: null }],
    ...more,
  };
}

function mapping(attackId: string): Behavior["mappings"][number] {
  return {
    id: 1,
    attack_id: attackId,
    attack_version: "20.1",
    name: "A technique",
    classification: "supported",
    confidence: "high",
    needs_review: false,
    rationale: null,
    remapped_from: null,
    review_reason: null,
    run: { id: 1, kind: "model", attack_version: "20.1", created_at: "2026-11-01T00:00:00Z" },
  } as Behavior["mappings"][number];
}

function reference(one: Behavior, reportId: number, more: Partial<Reference> = {}): Reference {
  return { behavior_id: one.id, report_id: reportId, deleted: false, superseded: false, behavior: one, ...more };
}

/** A brief with one of everything the layout names. */
function brief(more: Partial<Brief> = {}): Brief {
  return {
    id: 193,
    version: 3,
    created_at: "2026-11-09T23:30:00Z",
    prompt_version: "v2",
    model_alias: "brief",
    model_id: "sample-model-2026-10",
    job_id: 422,
    sources: 3,
    behaviors: 4,
    campaign: { id: 5, name: "November 2026 · Mail tenant takeover" },
    latest: true,
    notice: "A brief is a model's outline. Read the cited lines.",
    content: {
      objective: "Gain mailbox access without the password.",
      actors: ["Cluster Amber", "Storm-1567"],
      tools: ["Evilginx"],
      steps: [
        {
          title: "Capture the session cookie",
          behavior_ids: [11, 12],
          procedure: "Stand up the proxy.\nThe victim completes the sign-in.",
          actions: [{ external_id: "A-1890", name: "OAuth consent grant" }],
        },
        {
          title: "Read the mailboxes",
          behavior_ids: [13, 14],
          procedure: "Search for invoice and payment.",
          actions: [],
        },
      ],
      platforms: ["Identity Provider", "Windows"],
      uncertainties: ["The order of the two steps is not stated."],
      not_reproduced: [{ what: "The kit's configuration", why: "The report does not include it." }],
    },
    source_reports: [
      { report_id: 224, title: "Phishing kit targets sign-in pages", deleted: false },
      { report_id: 226, title: "OAuth application abuse", deleted: false },
      { report_id: 215, title: "Help-desk impersonation", deleted: true },
    ],
    referenced_behaviors: [
      reference(
        behavior(11, 2, "Relays the session and captures the cookie.", {
          verified: true,
          mappings: [mapping("T1557"), mapping("T1550.004"), mapping("T1557")],
          sources: [
            { start_line: 120, end_line: 134, figure_id: null, figure_ordinal: null },
            { start_line: null, end_line: null, figure_id: 9, figure_ordinal: 3 },
          ],
        }),
        224,
      ),
      reference(
        behavior(12, 3, "Replays the cookie.", {
          classification: "inferred",
          confidence: "medium",
          sources: [{ start_line: 58, end_line: 58, figure_id: null, figure_ordinal: null }],
        }),
        224,
      ),
      reference(
        behavior(13, 4, "Reads mailboxes through the mail API.", { mappings: [mapping("T1114.002")] }),
        226,
        { superseded: true },
      ),
      { behavior_id: 14, report_id: 215, deleted: true, superseded: false, behavior: null },
    ],
    tags: [],
    ...more,
  };
}

const EXPECTED = `# November 2026 · Mail tenant takeover: emulation brief, version 3

Brief 193, drafted 2026-11-09 by sample-model-2026-10, prompt v2.

> A brief is a model's outline. Read the cited lines.
> 1 source report was deleted after the brief was drafted.
> 1 behavior was superseded after the brief was drafted.

## Objective

Gain mailbox access without the password.

## Actors and tools in scope

- Actors: Cluster Amber, Storm-1567
- Tools: Evilginx

## Steps

### 1. Capture the session cookie

Stand up the proxy.  
The victim completes the sign-in.

Emulates:

- B2, report 224: Relays the session and captures the cookie. (report_supported, high; verified). T1557, T1550.004. Cited: L120-L134, F3.
- B3, report 224: Replays the cookie. (inferred, medium). Cited: L58.

Suggested actions:

- A-1890 OAuth consent grant

### 2. Read the mailboxes

Search for invoice and payment.

Emulates:

- B4, report 226: Reads mailboxes through the mail API. (report_supported, high). T1114.002. Cited: L120-L134. (superseded)
- behavior 14, report 215: deleted with its report.

## Platforms

- Identity Provider
- Windows

## Uncertainties

- The order of the two steps is not stated.

## Not reproduced

- The kit's configuration: The report does not include it.

## Sources

- Report 224: Phishing kit targets sign-in pages
- Report 226: OAuth application abuse
- Report 215: Help-desk impersonation (deleted)
`;

/** What a Markdown reader with GitHub's flavour makes of a text. */
const html = (markdown: string) =>
  renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkGfm] }, markdown));

/** The text of rendered HTML: the tags taken away, the entities read. */
function textOf(rendered: string): string {
  // Again until nothing is left of a tag: what one pass takes away can
  // leave the start of another behind.
  let bare = rendered;
  for (let before = ""; before !== bare; ) {
    before = bare;
    bare = bare.replace(/<[^>]*>/g, "");
  }
  return bare
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&");
}

const count = (text: string, part: string | RegExp) => text.split(part).length - 1;

// Strings that are markup when they are not escaped. Each is one line.
const NASTY = [
  "*emphasis* and **strong** and _under_ and __more__",
  "`code` and ``two`` and a lone ` tick",
  "[a link](https://evil.example/x) and ![an image](https://evil.example/i.png)",
  "[ref]: https://evil.example/ref and [ref] and [^note]",
  '<img src=x onerror=alert(1)> <script>alert(1)</script> <a href="javascript:alert(1)">x</a>',
  "<https://evil.example/auto> and <mailto:a@evil.example>",
  "a | b | c and ~~struck~~ and ~one~",
  "&lt;b&gt; &amp; &#35; &#x3C;",
  "# a heading",
  "###### six ######",
  "> a quote",
  "- a list item",
  "+ a list item",
  "* a list item",
  "1. a numbered item",
  "7) a numbered item",
  "--- ",
  "===",
  "***",
  "___",
  "| a | b |",
  ":--",
  "~~~ fence",
  "``` fence",
  "    four spaces of indent",
  "\ta tab of indent",
  "a trailing backslash \\",
  "C:\\Users\\*\\AppData and \\\\server\\share and %TEMP%\\_x_",
  "https://evil.example/path?a=1&b=2 and http://evil.example and ftp://evil.example/f",
  "www.evil.example and WWW.EVIL.EXAMPLE/x",
  "someone@evil.example and mailto:someone@evil.example and xmpp:a@evil.example",
  "nltest /dclist:<domain> and <C2_HOST>",
  "[x] a task and [ ] another",
  "a  double  space and trailing spaces   ",
  "\\[escaped\\] already and \\*this\\*",
  "$math$ and a_b_c and snake_case_name and 2*3*4",
  "line one\nline two\r\n# three\n\n- four",
];

/** What a nasty string should read as once rendered: its own characters. */
const flat = (text: string) => text.replace(/\s+/g, " ").trim();

describe("the layout of design 8.6", () => {
  it("is the layout, line for line, for a brief with one of everything", () => {
    expect(briefMarkdown(brief())).toBe(EXPECTED);
  });

  it("names the brief in the line under the header, with the day of its drafting in UTC", () => {
    const text = briefMarkdown(brief({ id: 7, created_at: "2026-01-02T00:00:00+02:00", model_id: "m-1", prompt_version: "p9" }));
    expect(text.split("\n")[2]).toBe("Brief 7, drafted 2026-01-01 by m-1, prompt p9.");
    // An instant with no zone is not read by the machine's.
    expect(briefMarkdown(brief({ created_at: "2026-03-04T23:59:59" })).split("\n")[2]).toContain(
      "drafted 2026-03-04 by",
    );
    expect(briefMarkdown(brief({ created_at: "2026-03-04T23:59:59.123456+00:00" }))).toContain(
      "drafted 2026-03-04 by",
    );
  });

  it("writes 'verified' only for a verified behavior", () => {
    const text = briefMarkdown(brief());
    expect(count(text, "; verified")).toBe(1);
    expect(text).toContain("(report_supported, high; verified). T1557");
    expect(text).toContain("(inferred, medium). Cited");
  });

  it("writes a behavior's ATT&CK IDs once each, and leaves the sentence out when it has none", () => {
    const text = briefMarkdown(brief());
    expect(text).toContain(" T1557, T1550.004. Cited: L120-L134, F3.");
    expect(text).toContain("- B3, report 224: Replays the cookie. (inferred, medium). Cited: L58.\n");
  });

  it("writes a range as L120-L134, one line as L58, a figure as F3, and no 'Cited' without a citation", () => {
    const bare = behavior(11, 2, "No citation.", { sources: [] });
    const text = briefMarkdown(
      brief({
        referenced_behaviors: [
          reference(bare, 224),
          reference(
            behavior(12, 3, "Open range.", {
              sources: [{ start_line: 9, end_line: null, figure_id: null, figure_ordinal: null }],
            }),
            224,
          ),
        ],
      }),
    );
    expect(text).toContain("- B2, report 224: No citation. (report_supported, high).\n");
    expect(text).toContain("- B3, report 224: Open range. (report_supported, high). Cited: L9.\n");
  });

  it("leaves 'Suggested actions' out of a step that has none", () => {
    const text = briefMarkdown(brief());
    expect(count(text, "Suggested actions:")).toBe(1);
    const second = text.slice(text.indexOf("### 2."), text.indexOf("## Platforms"));
    expect(second).not.toContain("Suggested actions");
  });

  it("ends a superseded behavior's line with '(superseded)' and writes a deleted one as the design does", () => {
    const text = briefMarkdown(brief());
    expect(text).toContain("Cited: L120-L134. (superseded)\n");
    expect(text).toContain("- behavior 14, report 215: deleted with its report.\n");
  });

  it("has one quoted caveat for the deleted sources and one for the superseded behaviors, each with its count", () => {
    const none = briefMarkdown(
      brief({
        source_reports: [{ report_id: 224, title: "One", deleted: false }],
        referenced_behaviors: [reference(behavior(11, 2, "One."), 224)],
      }),
    );
    expect(count(none, /^> /m)).toBe(1);

    const several = brief();
    several.source_reports = several.source_reports.map((source) => ({ ...source, deleted: true }));
    several.referenced_behaviors = several.referenced_behaviors.map((each) =>
      each.behavior === null ? each : { ...each, superseded: true },
    );
    const text = briefMarkdown(several);
    expect(text).toContain(
      "> A brief is a model's outline. Read the cited lines.\n> 3 source reports were deleted after the brief was drafted.\n> 3 behaviors were superseded after the brief was drafted.\n\n## Objective",
    );
  });

  it("marks a deleted source, and says so when a source has no title", () => {
    const text = briefMarkdown(
      brief({
        source_reports: [
          { report_id: 3, title: null, deleted: true },
          { report_id: 4, title: "  ", deleted: false },
        ],
      }),
    );
    expect(text).toContain("- Report 3: no title recorded (deleted)\n- Report 4: no title recorded\n");
  });

  it("says of a behavior the brief has no reference for that it has none", () => {
    const text = briefMarkdown(brief({ referenced_behaviors: [] }));
    expect(text).toContain("- behavior 11: not among the brief's references.\n");
  });
});

describe('"None."', () => {
  const empty = brief({
    content: {
      objective: " \n ",
      actors: [],
      tools: [],
      steps: [],
      platforms: [],
      uncertainties: [],
      not_reproduced: [],
    },
    source_reports: [],
    referenced_behaviors: [],
  });

  it("stands for every list and section with nothing in it", () => {
    expect(briefMarkdown(empty)).toBe(`# November 2026 · Mail tenant takeover: emulation brief, version 3

Brief 193, drafted 2026-11-09 by sample-model-2026-10, prompt v2.

> A brief is a model's outline. Read the cited lines.

## Objective

None.

## Actors and tools in scope

- Actors: None.
- Tools: None.

## Steps

None.

## Platforms

None.

## Uncertainties

None.

## Not reproduced

None.

## Sources

None.
`);
  });

  it("stands for a step's empty procedure and for a step that names no behavior, and never for its actions", () => {
    const text = briefMarkdown(
      brief({
        content: {
          ...brief().content,
          steps: [{ title: "A step", behavior_ids: [], procedure: "", actions: [] }],
        },
      }),
    );
    expect(text).toContain("### 1. A step\n\nNone.\n\nEmulates:\n\nNone.\n\n## Platforms");
  });
});

describe("the file name", () => {
  it("is brief-{campaign.id}-v{version}.md", () => {
    expect(briefFileName(brief())).toBe("brief-5-v3.md");
    expect(briefFileName({ campaign: { id: 12, name: "../../etc <x>.md" }, version: 40 })).toBe(
      "brief-12-v40.md",
    );
  });
});

describe("the same bytes", () => {
  const zone = process.env.TZ;
  afterEach(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });

  it("two exports of one brief are the same, and the export does not change its brief", () => {
    const given = brief();
    const before = JSON.stringify(given);
    const first = new TextEncoder().encode(briefMarkdown(given));
    const second = new TextEncoder().encode(briefMarkdown(JSON.parse(before) as Brief));
    expect(Buffer.from(first).equals(Buffer.from(second))).toBe(true);
    expect(JSON.stringify(given)).toBe(before);
  });

  it("is the same in another time zone and whatever the machine's locale", () => {
    const given = brief({ created_at: "2026-11-09T23:30:00Z" });
    process.env.TZ = "Pacific/Kiritimati";
    // The test's own check: the zones do give different local days.
    expect(new Date(given.created_at).getDate()).toBe(10);
    const east = briefMarkdown(given);
    process.env.TZ = "America/Los_Angeles";
    expect(new Date(given.created_at).getDate()).toBe(9);
    const west = briefMarkdown(given);

    const locale = Date.prototype.toLocaleDateString;
    const number = Number.prototype.toLocaleString;
    Date.prototype.toLocaleDateString = () => "09.11.2026";
    Number.prototype.toLocaleString = () => "1.234,5";
    try {
      expect(briefMarkdown(given)).toBe(east);
    } finally {
      Date.prototype.toLocaleDateString = locale;
      Number.prototype.toLocaleString = number;
    }
    expect(west).toBe(east);
    expect(east).toContain("drafted 2026-11-09 by");
  });

  it("ends its lines with a line feed alone and the file with exactly one", () => {
    const text = briefMarkdown(
      brief({
        content: { ...brief().content, objective: "one\r\ntwo\rthree\u2028four\n\n\n\nfive\n\n" },
      }),
    );
    expect(text).not.toMatch(/\r|\u2028|\u2029/);
    expect(text.endsWith("\n")).toBe(true);
    expect(text.endsWith("\n\n")).toBe(false);
    expect(text).not.toMatch(/\n\n\n/);
    expect(text).toContain("## Objective\n\none  \ntwo  \nthree  \nfour\n\nfive\n\n## Actors");
  });
});

describe("escaping", () => {
  it("writes a string that stands on one line on one line", () => {
    expect(one("  a\n\nb\tc \r\n d  ")).toBe("a b c d");
    expect(one("# x")).toBe("\\# x");
    expect(one("- x")).toBe("\\- x");
    expect(one("1. x")).toBe("1\\. x");
    expect(one("12) x")).toBe("12\\) x");
    expect(one("see https://evil.example/a_b now")).toBe("see `https://evil.example/a_b` now");
    expect(one("a `` b@c `")).toBe("a \\`\\` b@c \\`".replace("b@c", "`b@c`"));
    expect(one("x`@`")).toBe("`` x`@` ``");
  });

  it("keeps the lines of prose, each a line of its own to a Markdown reader", () => {
    expect(prose("whoami /all\nnet group \"Domain Admins\" /domain\n\n  nltest /dclist:<domain>  ")).toBe(
      'whoami /all  \nnet group "Domain Admins" /domain\n\nnltest /dclist:\\<domain\\>',
    );
    expect(textOf(html(prose("a\nb")))).toBe("a\nb");
    expect(html(prose("a\nb"))).toContain("<br/>");
  });

  for (const nasty of NASTY) {
    it(`a one-line string reads as its own characters: ${JSON.stringify(nasty)}`, () => {
      const rendered = html(`${one(nasty)}\n`);
      expect(textOf(rendered).trim()).toBe(flat(nasty));
      // One paragraph of text and code, and nothing else.
      expect(rendered.replace(/<\/?code>/g, "")).toMatch(/^<p>[^<]*<\/p>$/);
    });

    it(`prose reads as its own characters: ${JSON.stringify(nasty)}`, () => {
      const rendered = html(`${prose(nasty)}\n`);
      expect(flat(textOf(rendered))).toBe(flat(nasty));
      expect(rendered.replace(/<\/?code>|<br\/>|<\/?p>/g, "")).not.toMatch(/</);
    });
  }

  // Every string of the answer, each in turn, holds every nasty string.
  const FIELDS: [string, (given: Brief, text: string) => void][] = [
    ["campaign.name", (given, text) => (given.campaign.name = text)],
    ["model_id", (given, text) => (given.model_id = text)],
    ["prompt_version", (given, text) => (given.prompt_version = text)],
    ["notice", (given, text) => (given.notice = text)],
    ["content.objective", (given, text) => (given.content.objective = text)],
    ["content.actors", (given, text) => (given.content.actors = [text, text])],
    ["content.tools", (given, text) => (given.content.tools = [text])],
    ["step.title", (given, text) => (given.content.steps[0]!.title = text)],
    ["step.procedure", (given, text) => (given.content.steps[0]!.procedure = text)],
    ["action.external_id", (given, text) => (given.content.steps[0]!.actions[0]!.external_id = text)],
    ["action.name", (given, text) => (given.content.steps[0]!.actions[0]!.name = text)],
    ["content.platforms", (given, text) => (given.content.platforms = [text, "Windows"])],
    ["content.uncertainties", (given, text) => (given.content.uncertainties = [text])],
    ["not_reproduced.what", (given, text) => (given.content.not_reproduced[0]!.what = text)],
    ["not_reproduced.why", (given, text) => (given.content.not_reproduced[0]!.why = text)],
    ["source.title", (given, text) => (given.source_reports[0]!.title = text)],
    ["behavior.statement", (given, text) => (given.referenced_behaviors[0]!.behavior!.statement = text)],
    [
      "behavior.classification",
      (given, text) => (given.referenced_behaviors[0]!.behavior!.classification = text as Behavior["classification"]),
    ],
    [
      "behavior.confidence",
      (given, text) => (given.referenced_behaviors[0]!.behavior!.confidence = text as Behavior["confidence"]),
    ],
    ["mapping.attack_id", (given, text) => (given.referenced_behaviors[0]!.behavior!.mappings[0]!.attack_id = text)],
    ["created_at", (given, text) => (given.created_at = text)],
  ];

  const plain = html(briefMarkdown(brief()));
  const shape = (rendered: string) => ({
    h1: count(rendered, "<h1>"),
    h2: count(rendered, "<h2>"),
    h3: count(rendered, "<h3>"),
    h456: count(rendered, /<h[456]>/),
    li: count(rendered, "<li>"),
    ul: count(rendered, "<ul>"),
    ol: count(rendered, "<ol"),
    quote: count(rendered, "<blockquote>"),
    link: count(rendered, "<a "),
    image: count(rendered, "<img"),
    emphasis: count(rendered, /<(em|strong|del)>/),
    table: count(rendered, "<table>"),
    rule: count(rendered, "<hr"),
    pre: count(rendered, "<pre>"),
    box: count(rendered, "<input"),
  });

  it("the plain fixture renders as the layout's own headings, lists and quote", () => {
    expect(shape(plain)).toEqual({
      h1: 1, h2: 7, h3: 2, h456: 0, li: 14, ul: 8, ol: 0, quote: 1,
      link: 0, image: 0, emphasis: 0, table: 0, rule: 0, pre: 0, box: 0,
    });
  });

  for (const [name, put] of FIELDS) {
    it(`${name} cannot add markup to the file`, () => {
      for (const nasty of NASTY) {
        const given = brief();
        put(given, nasty);
        const text = briefMarkdown(given);
        const rendered = html(text);
        const twice = name === "content.actors" ? 1 : 0;
        // The same headings, lists and quote as without it: nothing was
        // added, nothing was swallowed.
        expect(shape(rendered), `${name}: ${nasty}`).toEqual(shape(plain));
        // And the string is there, as its own characters.
        expect(count(flat(textOf(rendered)), flat(nasty)), `${name}: ${nasty}`).toBeGreaterThanOrEqual(1 + twice);
        expect(text).not.toMatch(/\r/);
        expect(text.endsWith("\n") && !text.endsWith("\n\n")).toBe(true);
      }
    });
  }

  it("a number from the API is written as a number", () => {
    const text = briefMarkdown(brief({ id: 1234567, version: 1000 }));
    expect(text).toContain("version 1000\n");
    expect(text).toContain("Brief 1234567, drafted");
  });

  it("says what each step quotes of its behaviors, and what of its procedure no behavior holds", () => {
    const one = behavior(7, 2, "A task runs at logon.");
    const two = behavior(8, 3, "The loader is copied.");
    const text = briefMarkdown(
      brief({
        referenced_behaviors: [reference(one, 10), reference(two, 10)],
        content: {
          ...brief().content,
          steps: [
            {
              title: "A step",
              behavior_ids: [7, 8],
              procedure: "Run `schtasks /create`.",
              actions: [],
              cites: [
                { behavior_id: 7, found_in: "lines", start_line: 121, end_line: 122 },
                { behavior_id: 7, found_in: "lines", start_line: 121, end_line: 122 },
                { behavior_id: 7, found_in: "lines", start_line: 130, end_line: 130 },
                { behavior_id: 7, found_in: "detail", start_line: null, end_line: null },
              ],
              unsourced: ["schtasks /create", "a`b  [x](y)"],
            },
            {
              title: "Another",
              behavior_ids: [8],
              procedure: "Run `x.exe  /y` again.",
              actions: [],
              cites: [],
              unsourced: [],
              elsewhere: [{ code: "x.exe  /y", behavior_ids: [7] }],
            },
          ],
        },
      }),
    );
    expect(text).toContain(
      "Not found in the behaviors of this step: `schtasks /create`, ``a`b  [x](y)``\n\nEmulates:",
    );
    expect(text).toContain(
      "Carried over from another step, not in the behaviors of this step: `x.exe  /y` (step 1)\n\nEmulates:",
    );
    expect(text).toContain("Cited: L120-L134. Step quotes: L121-L122, L130, a technical detail.\n");
    expect(text).toContain("Cited: L120-L134. Step quotes nothing of it.\n");
  });

  it("says nothing of quotes for a brief drafted before steps had them", () => {
    const one = behavior(7, 2, "A task runs at logon.");
    const text = briefMarkdown(
      brief({
        referenced_behaviors: [reference(one, 10)],
        content: {
          ...brief().content,
          steps: [{ title: "A step", behavior_ids: [7], procedure: "Do it.", actions: [], cites: null }],
        },
      }),
    );
    expect(text).not.toContain("Step quotes");
    expect(text).not.toContain("Not found");
  });
});
