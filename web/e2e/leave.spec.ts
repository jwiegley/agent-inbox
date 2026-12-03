// A page on its way out (the design, 9.3; the fast path's report of
// 2026-12-03). A browser tells a page that is unloaded that it is hidden,
// and a hidden page looks at hera's build list (src/core/app/inboxApp.ts):
// a look begun on the way out is cut by the unload, and WebKit writes
// `Fetch API cannot load <address>/build.json due to access control checks`
// for a request so cut, as an error of the page, at every reload and every
// navigation (not for a request already on its way when the unload began:
// a look so cut wrote nothing in this suite's WebKit, cut or given up). So
// the page is told that it is leaving (`pagehide`), begins no look from
// then on, and gives up the look it had begun.
//
// The suite's pages read their visibility from the test (fixtures.ts), so
// an unload tells them nothing of it: here the page is told as a browser
// tells it, in the turn in which it is loaded again, `pagehide` and then
// hidden, which is the order of the HTML standard, and hidden and then
// `pagehide`, several times each way. Each request for the build's list is
// held at a route of the test's until the test's end, so that a look that
// was begun is on its way when the page goes, whatever the machine's pace.
//
// A page that is told it is hidden reports that it left the front, by a
// signed call that the load then cuts as well, and WebKit writes its line
// for that call: it is this staging's own, since a page that a browser
// unloads is gone before it has signed anything, and is taken out of what
// the guard holds. Nothing else is: a line that names the build's list
// fails the test.
//
// The file allows no worker: WebKit hands a request of a page that a worker
// controls to no route of a test. It types nothing and writes nothing but
// those reports of presence.
import type { Route } from "@playwright/test";
import { expect, paced, test, VISIBILITY } from "./fixtures";
import { live, openStream } from "./support/page";

// The build's list, and WebKit's line for a call of presence that a load cut.
const BUILD_LIST = "/build.json";
const PRESENCE_CUT = /^Fetch API cannot load .*\/v1\/presence due to access control checks\.$/;
// How often the page is sent away, each way.
const TIMES = 3;

test("aPageThatIsLeavingAsksNothingOfHerasBuildListAndGivesUpTheLookItBegan", async ({ page, guard }) => {
  test.setTimeout(240_000);
  await openStream(page);
  // Every request for the build's list from here on, with the order the page was told in when it came, and whether
  // the page had been told by then that it is leaving; none is answered.
  const asked: { order: string; leaving: boolean }[] = [];
  let leaving = false, order = "";
  const held: Route[] = [];
  const hold = (route: Route): void => {
    asked.push({ order, leaving });
    held.push(route);
  };
  // The page is told nothing by the test until it is loaded and its own first look, held here, has been begun.
  await page.route((url) => url.pathname === BUILD_LIST, hold);
  // The page that the load brings knows nothing of the leaving: its own first look is no leaving page's.
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) leaving = false;
  });
  await page.exposeFunction("inboxE2eLeaving", () => { leaving = true; });
  try {
    for (const first of [...Array<"pagehide">(TIMES).fill("pagehide"), ...Array<"hidden">(TIMES).fill("hidden")]) {
      await paced(page);
      order = first;
      const loaded = page.waitForEvent("load");
      await page.evaluate(async ({ name, order }) => {
        const tell: unknown = Reflect.get(window, "inboxE2eLeaving");
        const hide = (): void => {
          Reflect.set(window, name, "hidden");
          document.dispatchEvent(new Event("visibilitychange"));
        };
        const leave = (): void => { window.dispatchEvent(new Event("pagehide")); };
        // The test is told before the page is: a request for the build's list that it notes from here to the load is a leaving page's.
        if (typeof tell === "function") await tell();
        if (order === "hidden") hide();
        leave();
        if (order === "pagehide") hide();
        location.reload();
      }, { name: VISIBILITY, order: first }).catch(() => undefined);
      await loaded;
      await live(page);
    }
  } finally {
    await page.unroute((url) => url.pathname === BUILD_LIST, hold).catch(() => undefined);
    // What was held is let go its way to hera, where whoever asked is still there: the last page's own first look among it.
    for (const route of held) await route.continue().catch(() => undefined);
  }
  // Told either way, the page began no look on its way out: the look that a hiding owes is begun a moment after it,
  // and a page that was told meanwhile that it is leaving does not begin it.
  expect(asked.filter((one) => one.leaving), "the looks at hera's build list that a page began on its way out").toEqual([]);
  expect(asked.length, "the looks that the pages began at all, the first of each load").toBeGreaterThanOrEqual(2 * TIMES);
  // The reports of presence that the staging cut are its own; what is left is the guard's to hold, a line for the build's list among it.
  const cut = guard.errors.filter((line) => PRESENCE_CUT.test(line));
  guard.errors.splice(0, guard.errors.length, ...guard.errors.filter((line) => !PRESENCE_CUT.test(line)));
  expect(guard.errors.filter((line) => line.includes(BUILD_LIST)), "the errors that name the build's list, of " + String(cut.length) + " cut reports of presence taken out").toEqual([]);
});
