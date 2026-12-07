// Fails when an installed package is under a licence the project does not
// take: AGPL, or anything not on the list below. Reads the lock file, so it
// covers exactly what `npm ci` installs.
import { readFile } from "node:fs/promises";
import { accepted, isFontPackage } from "./licences.mjs";

const lock = JSON.parse(await readFile(new URL("../package-lock.json", import.meta.url), "utf8"));

const refused = [];
for (const [path, entry] of Object.entries(lock.packages)) {
  if (path === "") continue;
  const licence = typeof entry.license === "string" ? entry.license : "";
  if (!accepted(licence, { fonts: isFontPackage(path) })) refused.push(`${path}: ${licence || "no licence stated"}`);
}
if (refused.length > 0) {
  console.error("Packages under a licence that is not on the list:\n" + refused.join("\n"));
  process.exit(1);
}
