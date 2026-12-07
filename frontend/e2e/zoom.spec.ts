// Zoom: every page and its main states (support/states.ts) at 200%, with
// nothing cut off and no control out of reach (support/reach.ts says what
// counts as either).
//
// A window 1440 CSS pixels wide zoomed to 200% lays the page out in a
// viewport 720 CSS pixels wide and draws each with two device pixels.
// Playwright cannot press a browser's zoom, so the tests set exactly
// that: 1440 by 900 at 200% is 720 by 450 with a device scale of 2. The
// page gets the same layout, media queries and `devicePixelRatio` as
// under the browser's own zoom.
import { expect, test } from "./fixtures";
import { unreachable, type Allowance } from "./support/reach";
import { STATES } from "./support/states";

test.use({ viewport: { width: 720, height: 450 }, deviceScaleFactor: 2 });

// What is allowed, each one element on the states named.
const ALLOWED: { states: string[]; allowance: Allowance }[] = [];

for (const state of STATES) {
  test(`${state.name}: nothing cut off or out of reach at 200%`, async ({ page, api }) => {
    await state.open(page, api);
    expect(await page.evaluate(() => [window.innerWidth, window.devicePixelRatio])).toEqual([720, 2]);
    const allow = ALLOWED.filter((one) => one.states.includes(state.name)).map((one) => one.allowance);
    expect(await unreachable(page, allow), `what "${state.name}" cuts off or keeps out of reach`).toEqual(
      [],
    );
  });
}
