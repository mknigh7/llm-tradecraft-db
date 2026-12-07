// The five places an error is shown (the canvas's Errors sheet; design
// 8.6, "Which error text is shown") and a page's reads ("Following
// work"), on the trial page /app/_trial/errors. The page's clock is the
// test's, so the waits are run and not waited for.
import type { Page } from "@playwright/test";
import { job } from "./data/jobs";
import { OPERATOR, READER } from "./data/keys";
import {
  expect,
  held,
  keyDialog,
  keyInUse,
  noAnswer,
  noKey,
  refuse,
  setVisible,
  signIn,
  storedKey,
  test,
} from "./fixtures";
import type { Api } from "./support/api";

const START = new Date("2026-11-13T10:00:00Z");
const down = () => refuse(503, "unavailable", "The service is temporarily unavailable.");
const RUNNING = [job(7, "running"), job(6, "succeeded")];
const DONE = [job(7, "succeeded"), job(6, "succeeded")];

/** Opens the page with the clock stopped; the test moves it. */
async function open(page: Page, api: Api, address = "/app/_trial/errors") {
  await page.clock.install({ time: START });
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
  await signIn(page, api, OPERATOR);
  await page.goto(address);
}

const lists = (api: Api) => api.calls("get", "/jobs").length;
const rows = (page: Page) => page.getByTestId("jobs").getByRole("listitem");
/** Waits until the list's request under way, if any, has been answered. */
const answered = (page: Page) =>
  expect(page.getByRole("region", { name: "A list that is followed" })).toHaveAttribute(
    "aria-busy",
    "false",
  );
const notice = (page: Page) => page.getByRole("main").getByRole("status").first();

test("a first load that fails is the whole page, and is tried again after 5, 10, 20, 40, then 60 seconds", async ({
  page,
  api,
}) => {
  let answer: "down" | "up" = "down";
  api.answer("get", "/jobs", () => (answer === "down" ? down() : DONE));
  await open(page, api);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "The page could not be loaded" })).toBeVisible();
  const text = main.getByText(/^The service is not available\./);
  await expect(text).toHaveText(
    "The service is not available. Nothing was changed. The page tries again in 5 seconds.",
  );
  await expect(main.getByRole("button", { name: "Try again now" })).toBeVisible();
  // The navigation stays.
  await expect(page.getByRole("navigation").getByRole("link")).toHaveCount(8);
  expect(lists(api)).toBe(1);

  let made = 1;
  for (const wait of [5, 10, 20, 40, 60, 60]) {
    await expect(text).toContainText(`The page tries again in ${wait} seconds.`);
    // The count is live.
    await page.clock.runFor(2000);
    await expect(text).toContainText(`The page tries again in ${wait - 2} seconds.`);
    await page.clock.runFor(wait * 1000 - 2001);
    expect(lists(api), `just before ${wait} seconds`).toBe(made);
    await page.clock.runFor(1);
    await expect.poll(() => lists(api), { message: `after ${wait} seconds` }).toBe(++made);
  }
  // One success: the page is there.
  answer = "up";
  await expect(text).toContainText("The page tries again in 60 seconds.");
  await page.clock.runFor(60_000);
  await expect(rows(page)).toHaveCount(2);
  await expect(main.getByRole("heading", { name: "The page could not be loaded" })).toHaveCount(0);
});

test("'Try again now' on the whole page tries at once", async ({ page, api }) => {
  let answer: "down" | "up" = "down";
  const slow = held();
  api.answer("get", "/jobs", async () => {
    if (answer === "down") return down();
    await slow.promise;
    return DONE;
  });
  await open(page, api);
  const again = page.getByRole("main").getByRole("button", { name: "Try again now" });
  await expect(again).toBeVisible();
  answer = "up";
  await again.click();
  // While it tries, it says so and cannot be pressed twice.
  await expect(page.getByRole("main").getByText(/Trying again now\.$/)).toBeVisible();
  await expect(page.getByRole("main").getByRole("button", { name: "Trying" })).toBeDisabled();
  expect(lists(api)).toBe(2);
  slow.release();
  await expect(rows(page)).toHaveCount(2);
});

test("a later read that fails shows the notice over what was loaded, and recovers", async ({
  page,
  api,
}) => {
  let answer: "up" | "down" = "up";
  api.answer("get", "/jobs", () => (answer === "down" ? down() : RUNNING));
  await open(page, api);
  await expect(rows(page)).toHaveText(["#7 extraction running", "#6 extraction succeeded"]);
  await expect(notice(page)).toHaveCount(0);

  answer = "down";
  await page.clock.runFor(5000);
  await expect(notice(page)).toHaveText(
    "The service is not available. Nothing was changed. What you see was loaded earlier. The page tries again in 5 seconds.Try again now",
  );
  // What was loaded is still there.
  await expect(rows(page)).toHaveCount(2);
  await page.clock.runFor(3000);
  await expect(notice(page)).toContainText("The page tries again in 2 seconds.");
  // The notice is announced when it comes; the sentence that counts is a
  // part of its own that is not announced each second.
  await expect(notice(page)).toHaveAttribute("role", "status");
  await expect(notice(page).locator('[aria-live="off"]')).toHaveText(
    "The page tries again in 2 seconds.",
  );
  await page.clock.runFor(2000);
  await expect(notice(page)).toContainText("The page tries again in 10 seconds.");
  expect(lists(api)).toBe(3);

  // "Try again now", and one success: the notice goes.
  answer = "up";
  await notice(page).getByRole("button", { name: "Try again now" }).click();
  await expect(notice(page)).toHaveCount(0);
  expect(lists(api)).toBe(4);
  // And the page is back to its rate: 5 seconds while a job is running.
  await page.clock.runFor(4999);
  expect(lists(api)).toBe(4);
  await page.clock.runFor(1);
  await expect.poll(() => lists(api)).toBe(5);
});

test("after a 429 the page waits as Retry-After says", async ({ page, api }) => {
  let limited = false;
  api.answer("get", "/jobs", () =>
    limited
      ? refuse(429, "rate_limited", "Too many requests. Try again later.", undefined, {
          "Retry-After": "20",
        })
      : RUNNING,
  );
  await open(page, api);
  await expect(rows(page)).toHaveCount(2);
  limited = true;
  await page.clock.runFor(5000);
  await expect(notice(page)).toHaveText(
    "Too many requests. This key has reached its request limit. The page tries again in 20 seconds. What you see may be out of date.Try again now",
  );
  expect(lists(api)).toBe(2);
  await page.clock.runFor(19_999);
  await expect(notice(page)).toContainText("The page tries again in 1 second.");
  expect(lists(api)).toBe(2);
  limited = false;
  await page.clock.runFor(1);
  await expect(notice(page)).toHaveCount(0);
  expect(lists(api)).toBe(3);
});

test("no answer at all, and a fault of the service, each have their words", async ({
  page,
  api,
}) => {
  let answer: "up" | "silent" | "fault" = "up";
  api.answer("get", "/jobs", () =>
    answer === "silent"
      ? noAnswer()
      : answer === "fault"
        ? refuse(500, "internal", "Internal error.")
        : RUNNING,
  );
  await open(page, api);
  await expect(rows(page)).toHaveCount(2);
  answer = "silent";
  await page.clock.runFor(5000);
  await expect(notice(page)).toHaveText(
    "No connection to the service. Nothing was changed. What you see was loaded earlier. The page tries again in 5 seconds.Try again now",
  );
  answer = "fault";
  await page.clock.runFor(5000);
  await expect(notice(page)).toHaveText(
    "The service could not answer. This is a fault in the service, not in what you did. If it happens again, tell whoever runs it and give the time. The page tries again in 10 seconds.Try again now",
  );
});

test("a list is asked again every 5 seconds while a job is under way, every 30 otherwise", async ({
  page,
  api,
}) => {
  let answer = RUNNING;
  api.answer("get", "/jobs", () => answer);
  await open(page, api);
  await expect(rows(page)).toHaveCount(2);
  await page.clock.runFor(4999);
  expect(lists(api)).toBe(1);
  await page.clock.runFor(1);
  await expect.poll(() => lists(api)).toBe(2);
  await answered(page);
  // The job ends: the page shows it and slows down.
  answer = DONE;
  await page.clock.runFor(5000);
  await expect(rows(page).first()).toHaveText("#7 extraction succeeded");
  expect(lists(api)).toBe(3);
  await page.clock.runFor(29_999);
  expect(lists(api)).toBe(3);
  await page.clock.runFor(1);
  await expect.poll(() => lists(api)).toBe(4);
  // One list request for each interval, and nothing else.
  expect(api.log().filter((line) => line !== "GET /jobs")).toEqual(["GET /keys/current"]);
});

test("a hidden tab asks nothing, and asks at once when it is seen again", async ({ page, api }) => {
  api.answer("get", "/jobs", RUNNING);
  await open(page, api);
  await expect(rows(page)).toHaveCount(2);
  await setVisible(page, false);
  await page.clock.runFor(120_000);
  expect(lists(api)).toBe(1);
  await setVisible(page, true);
  await expect.poll(() => lists(api)).toBe(2);
  // And on from there at its rate.
  await answered(page);
  await page.clock.runFor(5000);
  await expect.poll(() => lists(api)).toBe(3);
});

test("the page never has two of its own requests under way", async ({ page, api }) => {
  const slow = held();
  let count = 0;
  api.answer("get", "/jobs", async () => {
    if (++count === 2) await slow.promise;
    return RUNNING;
  });
  await open(page, api);
  await expect(rows(page)).toHaveCount(2);
  await page.clock.runFor(5000);
  await expect.poll(() => lists(api)).toBe(2);
  // The second is slow. However long it takes, no third is made.
  await page.clock.runFor(120_000);
  await setVisible(page, false);
  await setVisible(page, true);
  expect(lists(api)).toBe(2);
  slow.release();
  await answered(page);
  await page.clock.runFor(5000);
  await expect.poll(() => lists(api)).toBe(3);
});

test("reading again gives up the request under way, and its answer is never shown", async ({
  page,
  api,
}) => {
  const slow = held();
  let count = 0;
  api.answer("get", "/jobs", async () => {
    if (++count === 2) {
      await slow.promise;
      return [job(99, "failed")];
    }
    return count === 1 ? RUNNING : DONE;
  });
  await open(page, api);
  await expect(rows(page)).toHaveCount(2);
  await page.clock.runFor(5000);
  await expect.poll(() => lists(api)).toBe(2);
  // The poll is under way when the page reads again, as after a write.
  await page.getByRole("button", { name: "Read again" }).click();
  await expect(rows(page).first()).toHaveText("#7 extraction succeeded");
  const calls = api.calls("get", "/jobs");
  expect(calls).toHaveLength(3);
  expect(calls[1]!.aborted).toBe(true);
  slow.release();
  await page.clock.runFor(1000);
  await expect(rows(page).first()).toHaveText("#7 extraction succeeded");
  await expect(page.getByText("#99")).toHaveCount(0);
});

test("leaving the page cancels what is under way, and nothing more is asked", async ({
  page,
  api,
}) => {
  const slow = held();
  api.answer("get", "/jobs", async () => {
    await slow.promise;
    return RUNNING;
  });
  await open(page, api);
  await expect(page.getByRole("main").getByRole("status").first()).toHaveText("Loading…");
  // Campaigns reads its list.
  api.answer("get", "/campaigns", []);
  await page.getByRole("navigation").getByRole("link", { name: "Campaigns" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Campaigns" })).toBeVisible();
  await expect.poll(() => api.calls("get", "/jobs")[0]!.aborted).toBe(true);
  slow.release();
  await page.clock.runFor(120_000);
  expect(lists(api)).toBe(1);
});

test("a 401 stops the polling and opens the key dialog; a new key reads the page again", async ({
  page,
  api,
}) => {
  let answer: "up" | "refused" = "up";
  api.answer("get", "/jobs", () =>
    answer === "refused"
      ? refuse(401, "unauthenticated", "A valid API key is required.")
      : RUNNING,
  );
  await open(page, api);
  await expect(rows(page)).toHaveCount(2);
  answer = "refused";
  await page.clock.runFor(5000);
  const dialog = keyDialog(page);
  await expect(dialog).toBeVisible();
  expect(await storedKey(page)).toBeNull();
  expect(lists(api)).toBe(2);
  // Everything stops: no request with no key, however long it is open.
  await page.clock.runFor(300_000);
  await setVisible(page, false);
  await setVisible(page, true);
  expect(lists(api)).toBe(2);
  // What was loaded is still under the dialog, and the page has no error
  // of its own to show.
  await expect(page.getByTestId("jobs").locator("li")).toHaveCount(2);
  await expect(page.getByText("The page could not be loaded")).toHaveCount(0);

  // A reader's key is accepted. This page is for operators, and it was
  // open: it stays, so that what is on it can still be read (design 8.6),
  // with the reader's navigation around it.
  answer = "up";
  api.answer("get", "/keys/current", READER);
  await dialog.getByRole("textbox", { name: "API key" }).fill("ltdb_reader");
  await page.keyboard.press("Enter");
  await expect(keyInUse(page, READER)).toBeVisible();
  // The clock is the test's: the dialog's leaving needs it moved.
  await page.clock.runFor(1000);
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("navigation").getByRole("link")).toHaveCount(5);
  await expect(page.getByRole("heading", { level: 1, name: "Errors" })).toBeVisible();
  // The page read its state again, with the new key, once.
  await expect.poll(() => lists(api)).toBe(3);
  expect(api.calls("get", "/jobs")[2]!.key).toBe("ltdb_reader");
  await expect(rows(page)).toHaveCount(2);
  // And follows it again.
  await answered(page);
  await page.clock.runFor(5000);
  await expect.poll(() => lists(api)).toBe(4);

  // Opened afresh by that key, the page is closed to it. Campaigns
  // reads its list.
  api.answer("get", "/campaigns", []);
  await page.getByRole("navigation").getByRole("link", { name: "Campaigns" }).click();
  // Once the other page is drawn: going back before it is leaves the
  // first page as it was, which is not what is tested here.
  await expect(page).toHaveURL(/\/app\/campaigns$/);
  await expect(page.getByRole("heading", { level: 1, name: "Errors" })).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "This key cannot open the trial of errors",
  );
});

test("a 404 for the thing followed stops and says that it is gone", async ({ page, api }) => {
  api.answer("get", "/jobs", DONE);
  let gone = false;
  api.answer("get", "/jobs/{job_id}", () =>
    gone ? refuse(404, "not_found", "Job not found.") : job(0, "running"),
  );
  await open(page, api);
  await page.getByRole("button", { name: "Follow job 0" }).click();
  await expect(page.getByTestId("job")).toHaveText("#0 extraction running");
  // The page does not poll it, but reads it again after a visit.
  gone = true;
  await setVisible(page, false);
  await setVisible(page, true);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Job 0 was not found" })).toBeVisible();
  // The service's own message, and the way out.
  await expect(main.getByText("Job not found.")).toBeVisible();
  await expect(main.getByRole("link", { name: "All reports" })).toHaveAttribute(
    "href",
    "/app/reports",
  );
  await expect(page.getByTestId("job")).toHaveCount(0);
  const asked = api.calls("get", "/jobs/{job_id}").length;
  expect(api.calls("get", "/jobs/{job_id}")[0]!.params).toEqual({ job_id: "0" });
  // It is not asked for again.
  await page.clock.runFor(300_000);
  await setVisible(page, false);
  await setVisible(page, true);
  await page.clock.runFor(1000);
  expect(api.calls("get", "/jobs/{job_id}")).toHaveLength(asked);
});

test("a first load the service refuses is the whole page, in its words, and is not tried again", async ({
  page,
  api,
}) => {
  const said = 'The filter <img src=x onerror="document.title=1"> is not valid.';
  api.answer("get", "/jobs", () => refuse(422, "invalid_request", said));
  await open(page, api);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "The page could not be loaded" })).toBeVisible();
  // The service's message, as text.
  await expect(main.getByText(said)).toBeVisible();
  await expect(main.locator("img")).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Try again now" })).toHaveCount(0);
  await page.clock.runFor(300_000);
  expect(lists(api)).toBe(1);
  await expect(page).toHaveTitle("llm-tradecraft-db");
});

test("a read the key may not make is the whole page, with the way to another key", async ({
  page,
  api,
}) => {
  api.answer("get", "/jobs", () =>
    refuse(403, "forbidden", "This API key's role does not allow the request."),
  );
  await open(page, api);
  const main = page.getByRole("main");
  await expect(
    main.getByRole("heading", { name: "This key cannot open the trial of errors" }),
  ).toBeVisible();
  await expect(main.getByRole("link", { name: "Use a different key" })).toHaveAttribute(
    "href",
    "/app/key",
  );
  // A matter of permission: no key dialog, the key stays, nothing is tried again.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await storedKey(page)).not.toBeNull();
  await page.clock.runFor(300_000);
  expect(lists(api)).toBe(1);
});

test("a control's write that is refused says so beside the control", async ({ page, api }) => {
  api.answer("get", "/jobs", DONE);
  const said = "Job #431 is the newer job for this report. <b>Only</b> the newest job can be retried.";
  let answer: "conflict" | "forbidden" | "gone" | "ok" = "conflict";
  api.answer("post", "/jobs/{job_id}/retry", () =>
    answer === "conflict"
      ? refuse(409, "conflict", said)
      : answer === "forbidden"
        ? refuse(403, "forbidden", "This API key's role does not allow the request.")
        : answer === "gone"
          ? refuse(404, "not_found", "Job not found.")
          : job(0, "queued"),
  );
  await open(page, api);
  await expect(rows(page)).toHaveCount(2);
  const button = page.getByRole("button", { name: "Retry job 0" });
  await button.click();
  // 409: the service's message as sent, as text, next to the button.
  const beside = page.getByRole("alert");
  await expect(beside).toHaveText(said);
  await expect(beside.locator("b")).toHaveCount(0);
  await expect(beside).toHaveCSS("color", "rgb(255, 154, 143)");
  const where = (await beside.boundingBox())!;
  const pressed = (await button.boundingBox())!;
  expect(where.x).toBeGreaterThan(pressed.x + pressed.width);
  expect(Math.abs(where.y + where.height / 2 - (pressed.y + pressed.height / 2))).toBeLessThan(2);
  const sent = api.calls("post", "/jobs/{job_id}/retry");
  expect(sent).toHaveLength(1);
  expect(sent[0]!.params).toEqual({ job_id: "0" });
  expect(sent[0]!.body).toBeNull();
  // The rest of the page stays usable, and nothing was read again.
  await expect(rows(page)).toHaveCount(2);
  expect(lists(api)).toBe(1);

  // 403: the frontend's own words.
  answer = "forbidden";
  await button.click();
  await expect(beside).toHaveText("This key is not allowed to do that. An operator key is needed.");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // 404: the service's.
  answer = "gone";
  await button.click();
  await expect(beside).toHaveText("Job not found.");

  // A write that succeeds clears it, and the page reads again.
  answer = "ok";
  await button.click();
  await expect(page.getByTestId("done")).toHaveText("Job 0 was queued again.");
  await expect(beside).toHaveCount(0);
  await expect.poll(() => lists(api)).toBe(2);
  expect(api.calls("post", "/jobs/{job_id}/retry")).toHaveLength(4);
});

test("a write that fails for a passing reason is the notice, and is not sent again", async ({
  page,
  api,
}) => {
  api.answer("get", "/jobs", DONE);
  api.answer("post", "/jobs/{job_id}/retry", down);
  await open(page, api);
  await page.getByRole("button", { name: "Retry job 0" }).click();
  await expect(notice(page)).toHaveText(
    "The service is not available. Nothing was changed. Try again in a while.",
  );
  await expect(notice(page).getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.clock.runFor(300_000);
  expect(api.calls("post", "/jobs/{job_id}/retry")).toHaveLength(1);
});

test("a form the service refuses shows each named field's message under its field", async ({
  page,
  api,
}) => {
  api.answer("get", "/jobs", DONE);
  let fields: { field: string; message: string }[] | undefined = [
    { field: "body.name", message: "Another campaign has that name." },
    { field: "body.period_end", message: "The period end is before the period start." },
  ];
  let message = "The request is not valid.";
  api.answer("patch", "/campaigns/{campaign_id}", () =>
    refuse(422, "invalid_request", message, fields),
  );
  await open(page, api);
  const name = page.getByRole("textbox", { name: "Name" });
  const end = page.getByRole("textbox", { name: "Period end" });
  await name.fill("November 2026 · Mail tenant takeover");
  await end.fill("2026-10-27");
  await page.keyboard.press("Enter");

  await expect(page.getByRole("alert")).toHaveText([
    "Another campaign has that name.",
    "The period end is before the period start.",
  ]);
  // Each under its own field, which is marked and described by it.
  for (const [input, text] of [
    [name, "Another campaign has that name."],
    [end, "The period end is before the period start."],
  ] as const) {
    await expect(input).toHaveAttribute("aria-invalid", "true");
    await expect(input).toHaveCSS("border-color", "rgb(255, 154, 143)");
    const error = page.getByRole("alert").filter({ hasText: text });
    const under = (await error.boundingBox())!;
    const box = (await input.boundingBox())!;
    expect(under.y).toBeGreaterThanOrEqual(box.y + box.height);
    expect(under.x).toBe(box.x);
    const described = (await input.getAttribute("aria-describedby"))!.split(" ");
    expect(described).toContain(await error.getAttribute("id"));
  }
  const sent = api.calls("patch", "/campaigns/{campaign_id}");
  expect(sent).toHaveLength(1);
  expect(sent[0]!.params).toEqual({ campaign_id: "0" });
  expect(sent[0]!.body).toEqual({
    name: "November 2026 · Mail tenant takeover",
    period_end: "2026-10-27",
  });

  // A refusal that names no field goes beside the button of the form.
  fields = undefined;
  message = "The text holds a line the service does not accept.";
  await page.getByRole("button", { name: "Rename campaign 0" }).click();
  await expect(page.getByRole("alert")).toHaveText([message]);
  await expect(name).not.toHaveAttribute("aria-invalid", "true");
  const beside = (await page.getByRole("alert").boundingBox())!;
  const button = (await page.getByRole("button", { name: "Rename campaign 0" }).boundingBox())!;
  expect(Math.abs(beside.y + beside.height / 2 - (button.y + button.height / 2))).toBeLessThan(2);

  // A field the form does not have goes there as well; the named one under its field.
  fields = [
    { field: "body.name", message: "The name is empty." },
    { field: "body.status", message: "The status is not one of the four." },
  ];
  await page.getByRole("button", { name: "Rename campaign 0" }).click();
  await expect(page.getByRole("alert")).toHaveText([
    "The name is empty.",
    "The status is not one of the four.",
  ]);
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(end).not.toHaveAttribute("aria-invalid", "true");
});

test("while the service cannot say whose key it is, the shell says so and tries again", async ({
  page,
  api,
}) => {
  await page.clock.install({ time: START });
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
  await page.addInitScript(() => sessionStorage.setItem("ltdb.key", "a-key"));
  let answer: "down" | "up" = "down";
  api.answer("get", "/keys/current", () => (answer === "down" ? down() : OPERATOR));
  // Campaigns reads its list once the key is known.
  api.answer("get", "/campaigns", []);
  await page.goto("/app/campaigns");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "The page could not be loaded" })).toBeVisible();
  await expect(main.getByText(/The page tries again in 5 seconds\.$/)).toBeVisible();
  await expect(page.getByRole("navigation").getByRole("link")).toHaveCount(0);
  // The key is not dropped for it.
  expect(await storedKey(page)).toBe("a-key");
  answer = "up";
  await page.clock.runFor(5000);
  await expect(page.getByRole("heading", { level: 1, name: "Campaigns" })).toBeVisible();
  await expect(keyInUse(page, OPERATOR)).toBeVisible();
  expect(api.calls("get", "/keys/current")).toHaveLength(2);
});

test("once the key is lost or lesser, the controls that write are hidden and nothing is written", async ({
  page,
  api,
}) => {
  let answer: "up" | "refused" = "up";
  api.answer("get", "/jobs", () =>
    answer === "refused"
      ? refuse(401, "unauthenticated", "A valid API key is required.")
      : RUNNING,
  );
  await open(page, api);
  await expect(page.getByRole("button", { name: "Retry job 0" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Rename campaign 0" })).toBeVisible();

  // The service refuses the key; the dialog is closed to reach the page.
  answer = "refused";
  await page.clock.runFor(5000);
  const dialog = keyDialog(page);
  // The clock is moved until the next read has been made and refused: the
  // read before it may have been answered a moment after the clock was set.
  await expect(async () => {
    await page.clock.runFor(1000);
    await expect(dialog).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.keyboard.press("Escape");
  await page.clock.runFor(1000);
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Retry job 0" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Rename campaign 0" })).toHaveCount(0);
  await expect(
    page.getByText("No key is in use, so nothing can be changed here."),
  ).toHaveCount(2);
  // Enter in a field of the form sends nothing either.
  await page.getByRole("textbox", { name: "Name" }).fill("A name");
  await page.keyboard.press("Enter");
  // A read that is asked for by hand is not sent either.
  const before = api.log().length;
  await page.getByRole("button", { name: "Read again" }).click();
  await page.clock.runFor(1000);
  expect(api.log().length).toBe(before);
  await noKey(page).click();
  await expect(dialog).toBeVisible();

  // A reader's key is accepted: the page stays, and still cannot write.
  answer = "up";
  api.answer("get", "/keys/current", READER);
  await dialog.getByRole("textbox", { name: "API key" }).fill("ltdb_reader");
  await page.keyboard.press("Enter");
  await expect(keyInUse(page, READER)).toBeVisible();
  await page.clock.runFor(1000);
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Retry job 0" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Rename campaign 0" })).toHaveCount(0);
  await expect(
    page.getByText("This key cannot change anything here: an operator key is needed."),
  ).toHaveCount(2);
  await page.getByRole("textbox", { name: "Name" }).fill("Another name");
  await page.keyboard.press("Enter");
  await page.clock.runFor(1000);
  expect(api.log().filter((line) => !line.startsWith("GET "))).toEqual([]);
});
