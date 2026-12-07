// Makes the reference pictures of the design canvas (docs/design-canvas/):
// one PNG of each "D" artboard at 1440 wide, in each state its settings
// and controls reach.
//
// The source is the user's export, `docs/Tradecraft DB frontend.html`: one
// file that packs every artboard as a page complete in itself. This script
// unpacks the pages, checks each against the artboard's source in
// `docs/design-canvas/v49/`, and photographs it in Chromium. It is run by
// `scripts/reference.sh`, inside Playwright's container with the network
// off. The export is data: nothing in it runs anywhere else.
//
//   node make.mjs <export.html> <design-canvas/v49 dir> <out dir> [Artboard ...]
//
// Naming artboards limits the pictures to them. The out directory is
// ignored by git; only this script and states.json are committed.
/* global document, DOMParser, XMLSerializer */
import { chromium } from "@playwright/test";
import { Buffer } from "node:buffer";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";

const [exportPath, canvasDir, outDir, ...only] = process.argv.slice(2);
if (!exportPath || !canvasDir || !outDir) {
  console.error("usage: make.mjs <export.html> <canvas dir> <out dir> [Artboard ...]");
  process.exit(2);
}

// Not built: earlier directions, and design aids.
const NOT_BUILT = new Set(["Main", "SearchConsole", "PipelineBoard"]);
const DESIGN_AIDS = new Set(["accent", "stepsLayout", "$preview"]);

const here = dirname(fileURLToPath(import.meta.url));
/** States a control reaches: [{ artboard, name, props?, steps: [...] }]. */
const EXTRA = JSON.parse(readFileSync(join(here, "states.json"), "utf8"));

function block(html, type) {
  const open = `<script type="__bundler/${type}">`;
  const start = html.indexOf(open);
  if (start < 0) throw new Error(`no ${type} block`);
  const end = html.indexOf("</script>", start);
  return JSON.parse(html.slice(start + open.length, end));
}

function setBlock(html, type, value) {
  const open = `<script type="__bundler/${type}">`;
  const start = html.indexOf(open);
  const end = html.indexOf("</script>", start);
  // As the export writes it: no "</" inside a script element.
  const text = JSON.stringify(value).replace(/<\//g, "<\\u002F");
  return `${html.slice(0, start + open.length)}\n${text}\n  ${html.slice(end)}`;
}

function unescapeAttribute(text) {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function escapeAttribute(text) {
  return text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const PROPS = /data-props="([^"]*)"/;

function readProps(template) {
  const found = PROPS.exec(template);
  return found ? JSON.parse(unescapeAttribute(found[1])) : {};
}

/** The page with other defaults for its settings. The canvas's runtime
    reads the settings once, as the page opens. */
function withDefaults(page, defaults) {
  const template = block(page, "template");
  const props = readProps(template);
  for (const [name, value] of Object.entries(defaults)) {
    if (!(name in props)) throw new Error(`no setting ${name}`);
    props[name].default = value;
  }
  const changed = template.replace(PROPS, () => `data-props="${escapeAttribute(JSON.stringify(props))}"`);
  return setBlock(page, "template", changed);
}

function options(setting) {
  if (Array.isArray(setting.options)) return setting.options;
  if (typeof setting.default === "boolean") return [true, false];
  return [setting.default];
}

const slug = (value) =>
  String(value)
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, "-")
    .replace(/^-|-$/g, "");

// 1. Unpack.
const bundle = readFileSync(exportPath, "utf8");
const pages = block(bundle, "manifest");
const outer = block(bundle, "template");
const boards = JSON.parse(readFileSync(join(canvasDir, "canvas.json"), "utf8")).boards;
const byTitle = new Map(Object.entries(boards).map(([file, board]) => [board.title, { file, ...board }]));

const artboards = [];
for (const frame of outer.matchAll(/<iframe src="about:blank#([0-9a-f-]+)" title="([^"]*)"/g)) {
  const board = byTitle.get(unescapeAttribute(frame[2]));
  if (!board) throw new Error(`the export has a page the canvas does not: ${frame[2]}`);
  const name = board.file.replace(/\.dc\.html$/, "");
  if (NOT_BUILT.has(name)) continue;
  const entry = pages[frame[1]];
  const raw = Buffer.from(entry.data, "base64");
  artboards.push({
    name,
    file: board.file,
    height: board.h,
    page: (entry.compressed ? gunzipSync(raw) : raw).toString("utf8"),
  });
}

const pagesDir = resolve(outDir, "pages");
const picturesDir = resolve(outDir, "pictures");
mkdirSync(pagesDir, { recursive: true });

// 2. The list of pictures.
const shots = [];
for (const artboard of artboards) {
  const props = readProps(block(artboard.page, "template"));
  artboard.settings = Object.fromEntries(
    Object.entries(props)
      .filter(([name]) => !DESIGN_AIDS.has(name))
      .map(([name, setting]) => [name, { default: setting.default, options: options(setting) }]),
  );
  shots.push({ artboard, name: "default", defaults: {}, steps: [] });
  for (const [setting, { default: initial, options: all }] of Object.entries(artboard.settings)) {
    for (const option of all) {
      if (option === initial) continue;
      shots.push({ artboard, name: `${setting}=${slug(option)}`, defaults: { [setting]: option }, steps: [] });
    }
  }
  for (const extra of EXTRA.filter((state) => state.artboard === artboard.name)) {
    shots.push({ artboard, name: slug(extra.name), defaults: extra.props ?? {}, steps: extra.steps ?? [] });
  }
}

// 3. Open, compare, photograph.
const browser = await chromium.launch();
const context = await browser.newContext({ offline: true, viewport: { width: 1440, height: 900 } });
const report = { made: new Date().toISOString(), artboards: {}, failed: [] };

const compare = ([exported, source]) => {
  const parse = (html) => new DOMParser().parseFromString(html, "text/html");
  const parts = (doc) => {
    const root = doc.querySelector("x-dc");
    const script = doc.querySelector("script[data-dc-script]");
    const helmet = root?.querySelector("helmet");
    const styles = [...(helmet?.querySelectorAll("style") ?? [])]
      .map((style) => style.textContent.replace(/\/\*[^*]*\*\/\s*@font-face\s*\{[^}]*\}\s*/g, "").trim())
      .filter(Boolean)
      .join("\n");
    helmet?.remove();
    return {
      // Spellings of the export, undone here: an attribute the source
      // writes in camel case (onClick, viewBox) is sc-camel-on-click.
      markup: root
        ? new XMLSerializer()
            .serializeToString(root)
            .replace(/ sc-camel-([a-z-]+)=/g, (_, name) => ` ${name.replace(/-/g, "")}=`)
            .replace(/ viewBox=/g, " viewbox=")
        : null,
      script: script?.textContent.trim() ?? null,
      props: script?.getAttribute("data-props") ?? null,
      styles,
    };
  };
  // And a table or a select is sc-raw-table, so that the parser leaves the
  // sc-for inside it where it is. The source is given the same spelling.
  const raw = source.replace(/<(\/?)(table|thead|tbody|tr|td|th|select)(?=[\s>])/g, "<$1sc-raw-$2");
  const [a, b] = [parts(parse(exported)), parts(parse(raw))];
  return Object.keys(a)
    .filter((key) => a[key] !== b[key])
    .map((key) => {
      const [x, y] = [a[key] ?? "", b[key] ?? ""];
      let at = 0;
      while (at < x.length && x[at] === y[at]) at += 1;
      return `${key} at ${at}: export ${JSON.stringify(x.slice(at, at + 60))}, source ${JSON.stringify(y.slice(at, at + 60))}`;
    });
};

for (const artboard of artboards) {
  if (only.length && !only.includes(artboard.name)) continue;
  const page = await context.newPage();
  await page.goto("about:blank");
  const source = readFileSync(join(canvasDir, artboard.file), "utf8");
  const differs = await page.evaluate(compare, [block(artboard.page, "template"), source]);
  await page.close();
  report.artboards[artboard.name] = { differsFromSource: differs, settings: artboard.settings, pictures: [] };
  console.log(`${artboard.name}: ${differs.length ? `DIFFERS from canvas-v49 in ${differs.join(", ")}` : "same as canvas-v49"}`);
}

for (const shot of shots) {
  const { artboard } = shot;
  if (only.length && !only.includes(artboard.name)) continue;
  const label = `${artboard.name}/${shot.name}`;
  const file = join(pagesDir, `${artboard.name}--${shot.name}.html`);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    writeFileSync(file, withDefaults(artboard.page, shot.defaults));
    await page.setViewportSize({ width: 1440, height: artboard.height });
    await page.goto(pathToFileURL(file).href);
    // The runtime draws the artboard into #dc-root.
    await page.waitForFunction(() => document.querySelector("#dc-root .sc-host > *") !== null, null, {
      timeout: 30_000,
    });
    for (const step of shot.steps) {
      const target = step.role
        ? page.getByRole(step.role, { name: step.name, exact: step.exact ?? true })
        : step.text
          ? page.getByText(step.text, { exact: step.exact ?? true })
          : page.locator(step.selector);
      const one = step.nth === undefined ? target.first() : target.nth(step.nth);
      if (step.fill !== undefined) await one.fill(step.fill);
      else if (step.press) await one.press(step.press);
      else if (step.hover) await one.hover();
      else await one.click();
    }
    await page.evaluate(() => document.fonts.ready);
    const fonts = await page.evaluate(() => ({
      inter: document.fonts.check('400 14px "Inter"') && document.fonts.check('600 14px "Inter"'),
      mono: document.fonts.check('400 14px "JetBrains Mono"'),
      loaded: [...document.fonts].filter((face) => face.status === "loaded").length,
    }));
    if (!fonts.inter || !fonts.mono || fonts.loaded === 0) throw new Error(`fonts not loaded: ${JSON.stringify(fonts)}`);
    await page.waitForTimeout(150);
    const picture = join(picturesDir, artboard.name, `${shot.name}.png`);
    mkdirSync(dirname(picture), { recursive: true });
    await page.screenshot({ path: picture, fullPage: true, animations: "disabled" });
    if (errors.length) throw new Error(`page errors: ${errors.join("; ")}`);
    report.artboards[artboard.name].pictures.push(shot.name);
    console.log(`ok   ${label}`);
  } catch (error) {
    report.failed.push({ picture: label, error: String(error.message).split("\n")[0] });
    console.log(`FAIL ${label}: ${String(error.message).split("\n")[0]}`);
  }
  await page.close();
}

await browser.close();
writeFileSync(join(outDir, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
const made = Object.values(report.artboards).reduce((sum, artboard) => sum + artboard.pictures.length, 0);
console.log(`${made} pictures, ${report.failed.length} failed. See ${join(outDir, "report.json")}`);
