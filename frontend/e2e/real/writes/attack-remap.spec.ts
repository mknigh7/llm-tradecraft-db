// An operator queues the remap to the current release, against the
// service itself. No worker runs on the test stack: the remap jobs the
// service queues stay queued, so the page follows a remap that does not end
// here; its end is tested with answered requests (e2e/attack.spec.ts,
// attack.writes.spec.ts). The service's refusal of a remap ("No ATT&CK
// release is current.") cannot be produced on the seed, which has a current
// release that cannot be unset; it is tested with answered requests too.
import { afterRemap, remapWords } from "../../../src/attack/words";
import { expect, test } from "../../fixtures";
import {
  againButton,
  button,
  dialog,
  remapButton,
  remapNotice,
} from "../../support/attackPage";
import { jobsOf, openAttack, releasesOf, remapJobsOf, reportOf, seeded, tell, writesOf, type Remap } from "../admin";

test("an operator queues the remap: one job for each eligible report, which the service lists as queued; the page says what was queued and follows it; asking again queues nothing twice", async ({
  page,
}) => {
  const { attack, reports } = seeded();
  expect(await remapJobsOf(page)).toEqual([]);
  const before = await releasesOf(page);

  const start = new Date();
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 1000));
  const sent = writesOf(page);
  const rounds: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/jobs" && url.searchParams.get("kind") === "attack_remap") {
      rounds.push(`${url.searchParams.get("state")}:${url.searchParams.get("limit")}`);
    }
  });
  await openAttack(page, "operator");
  // On opening the page asks whether a remap is under way: none is.
  await expect.poll(() => [...rounds].sort()).toEqual(["queued:1", "running:1"]);
  await expect(remapNotice(page)).toHaveCount(0);

  await remapButton(page).click();
  await page.clock.runFor(500);
  const asking = dialog(page, `Remap reports to ATT&CK ${attack.current}?`);
  await expect(asking.locator("li")).toHaveCount(7);
  await button(asking, "Queue remap").click();
  await expect(remapNotice(page)).toHaveCount(1);
  expect(sent).toEqual([{ method: "POST", path: "/attack/remaps", body: null }]);

  // The service: remap jobs, queued, each for a ready report, to the current release.
  const queued = await jobsOf(page, "kind=attack_remap&state=queued");
  expect(queued.length).toBeGreaterThan(0);
  for (const job of queued) {
    expect(job).toMatchObject({ attack_version: attack.current, attempts: 0 });
    expect((await reportOf(page, job.report_id!)).state).toBe("ready");
  }
  // The report whose mappings are all on the older release is among them.
  expect(queued.map((job) => job.report_id)).toContain(reports["ransomware"]!.id);

  // Asked again, as another client would: nothing is queued twice. What it
  // leaves out as busy is what the page's own request left out, with the
  // reports that now have a remap job.
  const again = await tell(page, "operator", "POST", "/attack/remaps");
  expect(again.status).toBe(202);
  const second = again.json as Remap;
  expect(second.queued).toEqual([]);
  expect(await jobsOf(page, "kind=attack_remap&state=queued")).toHaveLength(queued.length);
  const leftOut = second.busy.filter((id) => !queued.some((job) => job.report_id === id)).length;

  // The page says what its own request queued and left out.
  const words = remapWords(
    afterRemap(null, {
      attack_version: attack.current,
      queued: queued.map((job) => ({ report_id: job.report_id!, job_id: job.id })),
      busy: Array.from({ length: leftOut }, (_, index) => index),
    }),
  );
  await expect(remapNotice(page).locator("span").first()).toHaveText(words);
  await expect(remapNotice(page).getByRole("link", { name: "Open Jobs" })).toHaveAttribute("href", "/app/jobs");
  await expect(againButton(page)).toHaveCount(leftOut > 0 ? 1 : 0);
  // The remap is not offered again while it is under way.
  await expect(remapButton(page)).toHaveCount(0);

  // It is followed: both requests, every 5 seconds. No worker runs: it does not end.
  const first = rounds.length;
  await expect(async () => {
    await page.clock.runFor(5000);
    expect(rounds.length).toBeGreaterThanOrEqual(first + 4);
  }).toPass({ intervals: [20] });
  expect(new Set(rounds)).toEqual(new Set(["queued:1", "running:1"]));
  await expect(remapNotice(page).locator("span").first()).toHaveText(words);
  // Nothing has moved: the releases are as they were.
  expect(await releasesOf(page)).toEqual(before);
  expect(sent).toHaveLength(1);

  // A page opened now learns from the service that a remap is under way.
  await page.reload();
  await expect(remapNotice(page)).toHaveText(
    "A remap is under way: remap jobs are queued or running. Each report moves to the current release when its job succeeds.Open Jobs",
  );
  await expect(remapButton(page)).toHaveCount(0);
});
