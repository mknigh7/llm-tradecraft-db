// The seed, asked for by a test (deploy/e2e/stack.sh seeder). A write
// scenario of e2e/real starts from the seed: the database is emptied and
// seeded again before each one, and `keys.json` and `manifest.json` are
// written anew (real/stack.ts reads them when asked, never before).
// `scripts/e2e.sh real` starts the seeder and names it in LTDB_SEEDER.

/** True for a test file of e2e/real/writes. */
export function isWriteScenario(file: string): boolean {
  return /[\\/]e2e[\\/]real[\\/]writes[\\/]/.test(file);
}

/** Seeds the test database again, and returns when it is seeded. */
export async function seedAgain(): Promise<void> {
  const seeder = process.env.LTDB_SEEDER;
  if (!seeder) {
    throw new Error(
      "a write scenario starts from the seed, and no seeder is named (LTDB_SEEDER): run it with scripts/e2e.sh real",
    );
  }
  const response = await fetch(`${seeder}/seed`, { method: "POST" });
  if (response.status !== 200) {
    throw new Error(`the test database was not seeded: ${response.status} ${await response.text()}`);
  }
}
