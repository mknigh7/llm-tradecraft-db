// Writes src/api/schema.d.ts from openapi.json, or with --check fails when
// the stored file is not what the document generates now (design 8.6).
//
// openapi.json is written by the service:
//   uv run python -m llm_tradecraft_db.api.openapi_spec > frontend/openapi.json
// and pytest fails when that file is stale, so this half needs no Python.
import { readFile, writeFile } from "node:fs/promises";
import openapiTS, { astToString } from "openapi-typescript";

const source = new URL("../openapi.json", import.meta.url);
const target = new URL("../src/api/schema.d.ts", import.meta.url);

const HEADER =
  "// Generated from openapi.json by `npm run generate:api`. Do not edit.\n\n";
const generated = HEADER + astToString(await openapiTS(source));

if (process.argv.includes("--check")) {
  const stored = await readFile(target, "utf8").catch(() => "");
  if (stored !== generated) {
    console.error("src/api/schema.d.ts is stale: run `npm run generate:api`.");
    process.exit(1);
  }
} else {
  await writeFile(target, generated);
}
