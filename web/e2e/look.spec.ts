// The look's shared assertions on the shell and on the pairing screen (the
// look-and-feel addendum, 10.2; the look plan's Review Focus 1, 3 and 4), in
// the four projects: what only a browser can say of the app's own screens.
// A page left alone asks for nothing but its stream; no width scrolls the
// page; the one navigation is laid out three ways and never moved; the
// current root is named, and the focus goes to its heading only when wide;
// the title, the badge and the counts agree, and a badge is read with its
// unit; the shell meets the floors of contrast in both themes; a stored theme
// is on the root before anything is drawn, and the metas follow the choice;
// the stores hold what the design lists; the policy admits the one write of
// the CSSOM; the cover is opaque and over everything; the focus survives the
// freshness line's tick; and the console holds nothing a test did not provoke.
//
// The screens are the table SCREENS of e2e/support/look.ts, to which a task
// that adds a screen adds its row (the addendum, 12.2, rule 11). Each test
// stands alone, on a new page of the worker's paired profile, or on the
// unpaired screen of a profile of its own (`fresh`). What a test runs in the
// page is a plain function given to page.evaluate, and nothing of src/.
import type { BrowserContext, Page } from "@playwright/test";
import { expect, LIVE_WAIT_MS, paced, test } from "./fixtures";
import { consoleIs, contrast, cssomAdmitted, fits, focusKept, idle, SCREENS, setTheme, stores } from "./support/look";
import type { Screen } from "./support/look";

// The five entries of the one navigation, in their order: each one's test id, the path it leads to and the label it shows.
const ENTRIES: readonly { testid: string; path: string; label: string }[] = [
  { testid: "nav-stream", path: "/stream", label: "Inbox" },
  { testid: "nav-history", path: "/history", label: "Read" },
  { testid: "nav-fleet", path: "/fleet", label: "Fleet" },
  { testid: "nav-health", path: "/health", label: "Health" },
  { testid: "nav-settings", path: "/settings", label: "Settings" },
];
// The two routes that are no root's, each path with the name the page gives it (`data-route`).
const OTHER_ROUTES: readonly (readonly [string, string])[] = [["/item/0000000000000000", "item"], ["/pair", "pair"]];

// How long a page is left alone, in seconds (10.2).
const IDLE_S = 30;

const THEMES = ["light", "dark"] as const;
// The page's background in each theme, as an engine computes it, and the two values the index gives the theme-color metas.
const BACKGROUND = { light: "rgb(245, 241, 232)", dark: "rgb(10, 11, 14)" } as const;
const SYSTEM_METAS = ["#f5f1e8", "#0a0b0e"];

// What the Inbox entry's badge counts, read out after its digits (C11.12).
const BADGE_UNIT = "blocking or time-sensitive";

// What a test plants on the window: a mark that a load of the page would lose, and the theme the root had at the mount.
const MARK = "inboxLookMark";
const AT_MOUNT = "inboxLookThemeAtMount";

// The floor of a boundary against what it is drawn on (10.1).
const BOUNDARY_FLOOR = 3;

// The sync and the stream, among the requests of a page.
const SYNC = (url: URL): boolean => url.pathname === "/v1/sync";
const STREAM = (url: URL): boolean => url.pathname === "/v1/stream";

function phone(project: string): boolean {
  return project.endsWith("phone");
}

// The row of SCREENS of that name.
function screen(name: string): Screen {
  const found = SCREENS.find((one) => one.name === name);
  if (found === undefined) throw new Error("no screen is named " + name);
  return found;
}

// The page's line reads live: its first sync is made and its stream is open.
async function live(page: Page): Promise<void> {
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
}

// The pairing screen: a new page of an unpaired profile, once it says that the browser is not paired.
async function pairingScreen(fresh: BrowserContext): Promise<Page> {
  const page = await fresh.newPage();
  await paced(page);
  await page.goto("/");
  await expect(page.getByTestId("unpaired")).toBeVisible();
  return page;
}

// The page's window at `width`, its height kept, once the app's root names `layout`.
async function widened(page: Page, width: number, layout: string): Promise<void> {
  const whole = page.viewportSize();
  if (whole === null) throw new Error("the project gives no viewport");
  await page.setViewportSize({ width, height: whole.height });
  await expect(page.getByTestId("app")).toHaveAttribute("data-layout", layout);
}

interface Box { top: number; bottom: number; left: number; right: number; width: number; height: number }

interface Laid {
  window: [number, number];
  nav: Box;
  entries: { box: Box; icon: Box; label: Box }[];
  // Whether the brand, its mark and its name are each displayed.
  brand: boolean;
  mark: boolean;
  name: boolean;
  sidebar: Box | null;
  // How many nav elements the document holds, and whether `noted` is the first child of the app's root.
  navs: number;
  first: boolean;
}

// In the page: how the navigation `noted` is laid out now.
function laidOut(noted: Element): Laid {
  const box = (element: Element): Box => {
    const rect = element.getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
  };
  // An element that is not displayed, by itself or by what holds it, has no box at all.
  const displayed = (selector: string): boolean => (noted.querySelector(selector)?.getClientRects().length ?? 0) > 0;
  const inside = (entry: Element, selector: string): Box => {
    const found = entry.querySelector(selector);
    if (found === null) throw new Error("an entry of the navigation holds no " + selector);
    return box(found);
  };
  const sidebar = document.querySelector('[data-testid="sidebar"]');
  return {
    window: [window.innerWidth, window.innerHeight],
    nav: box(noted),
    entries: [...noted.querySelectorAll(".nav-entry")].map((entry) => ({ box: box(entry), icon: inside(entry, ".icon"), label: inside(entry, ".nav-label") })),
    brand: displayed('[data-testid="brand"]'),
    mark: displayed('[data-testid="brand"] .icon'),
    name: displayed(".nav-brand-name"),
    sidebar: sidebar === null ? null : box(sidebar),
    navs: document.querySelectorAll("nav").length,
    first: document.querySelector('[data-testid="app"]')?.firstElementChild === noted,
  };
}

// In the page: where the document, the body and every scroller of a pane stand, down and across.
function scrolled(): number[] {
  const at = [document.documentElement, document.body, ...document.querySelectorAll(".scroll")];
  return at.flatMap((element) => [element.scrollTop, element.scrollLeft]);
}

// In the page: two frames drawn, so that an effect of the last drawing has run.
function drawn(): Promise<void> {
  return new Promise((done) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => { done(); });
    });
  });
}

// In the page: the record under `p.key` of the store `p.store` of the
// database `inbox`, as it is kept now; null where there is none. The database
// is opened as it stands: an opening that would make or change it is given up.
async function keptRecord(p: { store: string; key: string }): Promise<unknown> {
  const db = await new Promise<IDBDatabase>((opened, failed) => {
    const request = indexedDB.open("inbox");
    request.onupgradeneeded = () => { request.transaction?.abort(); };
    request.onsuccess = () => { opened(request.result); };
    request.onerror = () => { failed(request.error ?? new Error("the database could not be opened")); };
  });
  try {
    return await new Promise<unknown>((done, failed) => {
      const request: IDBRequest<unknown> = db.transaction(p.store).objectStore(p.store).get(p.key);
      request.onsuccess = () => { done(request.result ?? null); };
      request.onerror = () => { failed(request.error ?? new Error("the store could not be read")); };
    });
  } finally {
    db.close();
  }
}

// A member of a record that was read from a store; nothing where the record is none.
function member(record: unknown, key: string): unknown {
  return typeof record === "object" && record !== null ? Reflect.get(record, key) : undefined;
}

// The theme that the store's settings hold now; nothing where no settings are kept.
async function keptTheme(page: Page): Promise<unknown> {
  return member(await page.evaluate(keptRecord, { store: "settings", key: "settings" }), "theme");
}

// The `unread` and the `badge` of the counts that the store's cache holds now: those of the page's last sync.
async function keptCounts(page: Page): Promise<{ unread: unknown; badge: unknown }> {
  const counts = await page.evaluate(keptRecord, { store: "cache", key: "counts" });
  return { unread: member(counts, "unread"), badge: member(counts, "badge") };
}

// On Settings: the choice `theme` pressed, and awaited until its button says so and the store's record holds it.
async function choose(page: Page, theme: "system" | "light" | "dark"): Promise<void> {
  const button = page.getByTestId("theme-" + theme);
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => keptTheme(page), "the theme that the store's record holds").toBe(theme);
}

interface Themed { attribute: string | null; pressed: (string | null)[]; metas: string[]; background: string }

// In the page: the root's theme, the choices that say they are pressed, the two metas' contents and the root's own background.
function themed(): Themed {
  return {
    attribute: document.documentElement.getAttribute("data-theme"),
    pressed: [...document.querySelectorAll('[data-testid="theme-setting"] [aria-pressed="true"]')].map((button) => button.getAttribute("data-testid")),
    metas: [...document.querySelectorAll('meta[name="theme-color"]')].map((meta) => meta.getAttribute("content") ?? ""),
    background: getComputedStyle(document.documentElement).backgroundColor,
  };
}

// From now on every opening of the page's stream waits, unanswered. The
// stream's first frame is hera's own counts, which would take the place of a
// sync's: while the stream waits, the page's counts are those of its last sync.
async function holdStream(page: Page): Promise<void> {
  await page.route(STREAM, () => undefined);
}

// The page loaded again with no service worker over it, so that the routes
// of the test stand over its requests: WebKit passes the requests of a page
// that a worker controls by a test's routes, though the worker listens for
// none. The worker's registration is removed first, and the page that loads
// then is controlled by none; its own start registers the worker anew, for
// the load after it, so this is done before each load that a route is to answer.
async function loadedAnew(page: Page): Promise<void> {
  await page.evaluate(async () => {
    if (!("serviceWorker" in navigator)) return;
    for (const registration of await navigator.serviceWorker.getRegistrations()) await registration.unregister();
  });
  await paced(page);
  await page.reload();
}

// From now on every answer to a sync of the page is hera's own, with its
// counts' `unread` and `badge` replaced. An answer that is no sync's page, a refusal, is passed on as it is.
async function replaceCounts(page: Page, counts: { unread: number; badge: number }): Promise<void> {
  await page.unroute(SYNC);
  await page.route(SYNC, async (route) => {
    const response = await route.fetch();
    const body: unknown = response.status() === 200 ? await response.json() : null;
    if (typeof body !== "object" || body === null) {
      await route.fulfill({ response });
      return;
    }
    const had: unknown = Reflect.get(body, "counts");
    await route.fulfill({ response, json: { ...body, counts: { ...(typeof had === "object" ? had : null), ...counts } } });
  });
}

// The page loaded again, and awaited until its sync is made and kept with those counts.
async function syncedWith(page: Page, counts: { unread: number; badge: number }): Promise<void> {
  await loadedAnew(page);
  await expect.poll(() => keptCounts(page), "the counts of the page's last sync, as the store keeps them").toEqual(counts);
}

// The page as hera would have it: nothing of it is answered by the test any
// more, and it is loaded again, so that its sync keeps hera's own counts.
async function unheld(page: Page): Promise<void> {
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await paced(page);
  await page.reload();
  await live(page);
}

// The alpha of a computed colour, in any of the three forms an engine writes one.
function alpha(colour: string): number {
  const inner = /^(?:rgba?\(|color\(srgb )([^)]*)\)$/.exec(colour)?.[1];
  if (inner === undefined) throw new Error("not a colour this spec reads: " + colour);
  const parts = inner.split(/[\s,/]+/).filter((part) => part !== "").map(Number);
  if (parts.length < 3 || parts.length > 4 || parts.some((part) => Number.isNaN(part))) throw new Error("not a colour this spec reads: " + colour);
  return parts[3] ?? 1;
}

interface Ring { visible: boolean; style: string; width: string; ratio: number }

// In the page: the focus ring of `element`: whether the element shows one,
// the outline's style and width, and the contrast of the outline's colour
// with what it is drawn on. The ring is inside the element's edge, so that is
// the backgrounds from the root down to the element, its own among them,
// over the white of a page with none. The ratio is WCAG's, of the outline
// laid over those backgrounds against them.
function ring(element: Element): Ring {
  type Rgba = readonly [number, number, number, number];
  const parse = (text: string): Rgba => {
    const legacy = /^rgba?\(([^)]*)\)$/.exec(text), modern = /^color\(srgb ([^)]*)\)$/.exec(text);
    const scale = legacy !== null ? 1 : 255;
    const [r, g, b, a] = ((legacy ?? modern)?.[1] ?? "").split(/[\s,/]+/).filter((part) => part !== "").map(Number);
    if (r === undefined || g === undefined || b === undefined || [r, g, b, a ?? 1].some((n) => Number.isNaN(n))) throw new Error("not a colour this spec reads: " + text);
    return [r * scale, g * scale, b * scale, a ?? 1];
  };
  const over = (top: Rgba, under: Rgba): Rgba => {
    const whole = top[3] + under[3] * (1 - top[3]);
    if (whole === 0) return [0, 0, 0, 0];
    const channel = (i: 0 | 1 | 2): number => (top[i] * top[3] + under[i] * under[3] * (1 - top[3])) / whole;
    return [channel(0), channel(1), channel(2), whole];
  };
  const luminance = (colour: Rgba): number => {
    const linear = (value: number): number => {
      const s = value / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * linear(colour[0]) + 0.7152 * linear(colour[1]) + 0.0722 * linear(colour[2]);
  };
  const line: Element[] = [];
  for (let at: Element | null = element; at !== null; at = at.parentElement) line.unshift(at);
  let behind: Rgba = [255, 255, 255, 1];
  for (const at of line) behind = over(parse(getComputedStyle(at).backgroundColor), behind);
  const style = getComputedStyle(element);
  const one = luminance(over(parse(style.outlineColor), behind)), other = luminance(behind);
  return {
    visible: element.matches(":focus-visible"), style: style.outlineStyle, width: style.outlineWidth,
    ratio: (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05),
  };
}

// The focus moved by the keyboard until `testid` has it. Tab moves it; where
// an engine passes a link over on Tab, as WebKit does on a Mac, it reaches one
// with the Option key held.
async function tabTo(page: Page, testid: string): Promise<void> {
  const focused = (): Promise<string | null> => page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? null);
  for (const key of ["Tab", "Alt+Tab"]) {
    for (let presses = 0; presses < 2 * ENTRIES.length; presses += 1) {
      if (await focused() === testid) return;
      await page.keyboard.press(key);
    }
  }
  expect(await focused(), "what the keyboard brought the focus to").toBe(testid);
}

test("anIdlePageAsksOnlyForItsStream", async ({ page }) => {
  // Each screen is left alone for its 30 s, after a load that is paced and awaited until it is live.
  test.setTimeout(SCREENS.length * (IDLE_S * 1_000 + LIVE_WAIT_MS) + 60_000);
  const left: string[] = [];
  for (const one of SCREENS) {
    // A screen that polls is no quiet one: its own test names its reads to idle.
    if (!one.quiet) continue;
    await one.open(page);
    await live(page);
    await idle(page, IDLE_S);
    left.push(one.name);
  }
  // The five roots are quiet, each of them.
  expect(left).toEqual(expect.arrayContaining(["stream", "history", "fleet", "health", "settings"]));
});

test("noWidthScrollsThePage", async ({ page, fresh }) => {
  for (const one of SCREENS) {
    await one.open(page);
    await fits(page);
  }
  await fits(await pairingScreen(fresh));
});

test("theOneNavigationIsLaidOutThreeWaysAndNeverMoved", async ({ page }) => {
  await screen("stream").open(page);
  const noted = await page.getByTestId("nav").elementHandle();
  if (noted === null) throw new Error("the page has no navigation");
  try {
    // Under 700: a bar across the foot, with no brand.
    await widened(page, 390, "one");
    const bar = await page.evaluate(laidOut, noted);
    expect([bar.nav.left, bar.nav.width, bar.nav.bottom]).toEqual([0, bar.window[0], bar.window[1]]);
    expect(bar.entries).toHaveLength(5);
    for (const entry of bar.entries) expect(entry.box.height).toBeGreaterThanOrEqual(52);
    expect(bar.brand).toBe(false);
    expect([bar.navs, bar.first]).toEqual([1, true]);

    // From 700: a rail at the left, the mark over its entries and no name.
    await widened(page, 800, "two");
    const rail = await page.evaluate(laidOut, noted);
    expect([rail.nav.left, rail.nav.top, rail.nav.width, rail.nav.height]).toEqual([0, 0, 76, rail.window[1]]);
    expect(rail.entries).toHaveLength(5);
    for (const entry of rail.entries) expect(entry.box.height).toBeGreaterThanOrEqual(56);
    expect([rail.mark, rail.name]).toEqual([true, false]);
    expect([rail.navs, rail.first]).toEqual([1, true]);

    // From 1,100: the head of the sidebar, with the pane sidebar under it, each entry one line, and the brand's name.
    await widened(page, 1200, "three");
    const head = await page.evaluate(laidOut, noted);
    expect([head.nav.left, head.nav.top, head.nav.width]).toEqual([0, 0, 220]);
    expect(head.sidebar).not.toBeNull();
    expect([head.sidebar?.left, head.sidebar?.top, head.sidebar?.width, head.sidebar?.bottom]).toEqual([0, head.nav.bottom, 220, head.window[1]]);
    expect(head.entries).toHaveLength(5);
    for (const entry of head.entries) {
      expect(entry.box.height).toBe(44);
      // The icon, and after it the label, the two on one line.
      expect(entry.label.left).toBeGreaterThanOrEqual(entry.icon.right);
      expect(entry.label.top).toBeLessThan(entry.icon.bottom);
      expect(entry.icon.top).toBeLessThan(entry.label.bottom);
    }
    expect([head.mark, head.name]).toEqual([true, true]);
    expect([head.navs, head.first]).toEqual([1, true]);
  } finally {
    await noted.dispose();
  }
});

test("theCurrentRootIsNamedAndFocusGoesToTheHeadingOnlyWhenWide", async ({ page }, info) => {
  // From Settings, the last of the five, each entry in its order is a change of root.
  await screen("settings").open(page);
  await page.evaluate((name) => { Reflect.set(window, name, true); }, MARK);
  const title = page.locator("#root-title");
  for (const entry of ENTRIES) {
    await page.getByTestId(entry.testid).click();
    await expect(title).toHaveText(entry.label);
    // It alone is the current one, the URL is its path, and nothing was loaded: the mark is still on the window.
    const current = await page.locator("nav [aria-current]").evaluateAll((all) => all.map((one) => [one.getAttribute("data-testid"), one.getAttribute("aria-current")]));
    expect(current, entry.testid).toEqual([[entry.testid, "page"]]);
    expect(new URL(page.url()).pathname).toBe(entry.path);
    expect(await page.evaluate((name) => Reflect.get(window, name) === true, MARK), entry.testid + ": the page was not loaded anew").toBe(true);
    if (phone(info.project.name)) {
      // In one column the focus is not moved to the heading.
      await page.evaluate(drawn);
      expect(await page.evaluate(() => document.activeElement?.id ?? ""), entry.testid).not.toBe("root-title");
    } else {
      // At 700 or wider the focus goes to the heading, and nothing is scrolled to bring it there.
      await expect(title, entry.testid).toBeFocused();
      const at = await page.evaluate(scrolled);
      expect(at.length, entry.testid).toBeGreaterThan(4);
      expect(at.every((offset) => offset === 0), entry.testid + ": no scroller moved").toBe(true);
    }
  }
});

test("theTitleTheBadgeAndTheCountsAgree", async ({ page }) => {
  const badge = page.getByTestId("nav-badge-stream");
  await screen("stream").open(page);
  await holdStream(page);
  try {
    // The badge's count, and not the unread one, is the title's and the entry's.
    await replaceCounts(page, { unread: 44, badge: 9 });
    await syncedWith(page, { unread: 44, badge: 9 });
    await expect(page).toHaveTitle("Inbox (9)");
    await expect(badge).toHaveText(/^9 /);

    // With nothing to count the title is the word alone, and no badge is drawn.
    await replaceCounts(page, { unread: 44, badge: 0 });
    await syncedWith(page, { unread: 44, badge: 0 });
    await expect(page).toHaveTitle("Inbox");
    await expect(badge).toHaveCount(0);
  } finally {
    await unheld(page);
  }
});

test("aBadgeIsSpokenWithItsUnit", async ({ page }) => {
  const badge = page.getByTestId("nav-badge-stream"), entry = page.getByTestId("nav-stream");
  await screen("stream").open(page);
  await holdStream(page);
  try {
    // As hera counts now: the page's counts are its last sync's, which the store keeps.
    const synced = page.waitForResponse((response) => SYNC(new URL(response.url())) && response.status() === 200);
    await loadedAnew(page);
    await synced;
    // The page takes a sync's counts a moment after the store has them, so the two are read until they agree.
    const seen = async (): Promise<{ kept: unknown; shown: string | null }> => {
      const kept = (await keptCounts(page)).badge;
      return { kept, shown: await badge.count() === 0 ? null : await badge.textContent() };
    };
    const agree = (one: { kept: unknown; shown: string | null }): boolean =>
      typeof one.kept === "number" && (one.kept === 0 ? one.shown === null : one.shown === String(one.kept) + " " + BADGE_UNIT);
    await expect.poll(async () => agree(await seen()), "the badge is the count of the page's last sync, with its unit").toBe(true);
    if ((await seen()).kept === 0) {
      await expect(badge).toHaveCount(0);
      await expect(entry).not.toHaveAttribute("aria-describedby");
    } else {
      await expect(badge).toHaveText(/^\d+ blocking or time-sensitive$/);
      await expect(badge).toHaveAttribute("id", "nav-badge-stream");
      await expect(entry).toHaveAttribute("aria-describedby", "nav-badge-stream");
    }

    // A count of three digits: read whole, within its entry on a phone, and nothing is pushed off the page.
    await replaceCounts(page, { unread: 128, badge: 128 });
    await syncedWith(page, { unread: 128, badge: 128 });
    await expect(badge).toHaveText("128 " + BADGE_UNIT);
    await expect(entry).toHaveAttribute("aria-describedby", "nav-badge-stream");
    const whole = page.viewportSize();
    if (whole === null) throw new Error("the project gives no viewport");
    await widened(page, 390, "one");
    const [count, holder] = [await badge.boundingBox(), await entry.boundingBox()];
    if (count === null || holder === null) throw new Error("the badge or its entry has no box");
    expect(count.x, "the badge's left").toBeGreaterThanOrEqual(holder.x);
    expect(count.x + count.width, "the badge's right").toBeLessThanOrEqual(holder.x + holder.width);
    expect(count.y, "the badge's top").toBeGreaterThanOrEqual(holder.y);
    expect(count.y + count.height, "the badge's foot").toBeLessThanOrEqual(holder.y + holder.height);
    await page.setViewportSize(whole);
    await fits(page);
  } finally {
    await unheld(page);
  }
});

test("theShellMeetsTheFloors", async ({ page, fresh }) => {
  const held = async (shown: Page, what: string): Promise<void> => {
    for (const theme of THEMES) {
      await setTheme(shown, theme);
      const found = await contrast(shown);
      expect(found.failures, theme + ": " + what).toEqual([]);
      expect(found.measured, theme + ": " + what).toBeGreaterThan(0);
    }
  };
  for (const one of SCREENS) {
    await one.open(page);
    await live(page);
    await held(page, one.name);
  }
  await held(await pairingScreen(fresh), "the pairing screen");
});

test("aStoredThemeIsOnTheRootBeforeAnythingIsDrawn", async ({ page }) => {
  await screen("settings").open(page);
  try {
    await choose(page, "dark");
    // From the next load on: once the app's place first holds anything, the root's theme is noted.
    await page.addInitScript((name) => {
      const watch = new MutationObserver(() => {
        if ((document.getElementById("app")?.childNodes.length ?? 0) === 0) return;
        watch.disconnect();
        Reflect.set(window, name, document.documentElement.getAttribute("data-theme") ?? "none");
      });
      watch.observe(document, { childList: true, subtree: true });
    }, AT_MOUNT);
    await page.emulateMedia({ colorScheme: "light" });
    await paced(page);
    await page.reload();
    await expect(page.getByTestId("root-title")).toHaveText("Settings");
    expect(await page.evaluate((name) => Reflect.get(window, name) ?? null, AT_MOUNT), "the root's theme when the app was first drawn").toBe("dark");
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(BACKGROUND.dark);
  } finally {
    await choose(page, "system");
  }
});

test("theMetasFollowTheChoiceAndComeBack", async ({ page, profile }) => {
  const second = await profile.context.newPage();
  try {
    await screen("settings").open(second);
    await screen("settings").open(page);
    try {
      for (const theme of ["dark", "light"] as const) {
        await choose(page, theme);
        // The attribute, the one choice pressed, and both metas at the root's own background.
        expect(await page.evaluate(themed), theme).toEqual({
          attribute: theme, pressed: ["theme-" + theme], metas: [BACKGROUND[theme], BACKGROUND[theme]], background: BACKGROUND[theme],
        });
        expect(await keptTheme(page), theme).toBe(theme);
        if (theme !== "dark") continue;
        // Another page of the browser, loaded again, shows the choice that this one made.
        await paced(second);
        await second.reload();
        await expect(second.getByTestId("theme-dark")).toHaveAttribute("aria-pressed", "true");
        expect(await second.evaluate(themed), "the second page").toEqual({
          attribute: "dark", pressed: ["theme-dark"], metas: [BACKGROUND.dark, BACKGROUND.dark], background: BACKGROUND.dark,
        });
      }
      await choose(page, "system");
      expect(await page.evaluate(themed), "system").toMatchObject({ attribute: null, pressed: ["theme-system"], metas: SYSTEM_METAS });
      expect(await keptTheme(page), "system").toBe("system");
    } finally {
      await choose(page, "system");
    }
  } finally {
    await second.close();
  }
});

test("theStoresHoldExactlyWhatTheSpecLists", async ({ page }) => {
  // Every route, the roots last, and of them Settings last, where a theme is chosen and put back.
  for (const [path, route] of OTHER_ROUTES) {
    await paced(page);
    await page.goto(path);
    await expect(page.getByTestId("app"), path).toHaveAttribute("data-route", route);
  }
  for (const one of SCREENS) await one.open(page);
  await expect(page.getByTestId("app")).toHaveAttribute("data-route", "settings");
  try {
    await choose(page, "dark");
  } finally {
    await choose(page, "system");
  }
  await stores(page);
});

test("theOneCssomWriteIsAdmitted", async ({ fresh, guard }) => {
  const page = await pairingScreen(fresh);
  await cssomAdmitted(page, guard, page.getByTestId("pair-paste"));
});

test("theCoverIsOpaqueAndOverEverything", async ({ page }) => {
  await screen("stream").open(page);
  await live(page);
  const cover = page.getByTestId("cover"), line = page.getByTestId("freshness");
  await expect(cover).toBeHidden();

  // The page is told that it is hidden, as the system tells one that goes to the background.
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(cover).toBeVisible();
  await expect(line).toHaveAttribute("data-state", "hidden");
  const over = await cover.evaluate((element) => {
    const rect = element.getBoundingClientRect(), centre = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
    return {
      box: [rect.left, rect.top, rect.width, rect.height], window: [0, 0, window.innerWidth, window.innerHeight],
      background: getComputedStyle(element).backgroundColor, holdsTheCentre: centre !== null && element.contains(centre),
    };
  });
  expect(over.box).toEqual(over.window);
  expect(alpha(over.background)).toBe(1);
  expect(over.holdsTheCentre).toBe(true);

  // Told that it is visible again, it draws no cover and goes live again.
  await page.evaluate(() => {
    Reflect.deleteProperty(document, "visibilityState");
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(await page.evaluate(() => document.visibilityState)).toBe("visible");
  await expect(cover).toBeHidden();
  expect(await cover.evaluate((element) => getComputedStyle(element).display)).toBe("none");
  await live(page);
});

test("focusSurvivesTheFreshnessLinesTick", async ({ page }) => {
  await screen("stream").open(page);
  await live(page);
  const entry = page.getByTestId("nav-settings"), line = page.getByTestId("freshness");
  await tabTo(page, "nav-settings");
  await focusKept(page, async () => {
    // The line counts its seconds: its text changes, and with it the line is drawn again.
    const before = (await line.textContent()) ?? "";
    await expect(line).not.toHaveText(before);
  });
  // The ring that the keyboard's focus draws, against the bar behind it.
  const drawnRing = await entry.evaluate(ring);
  expect([drawnRing.visible, drawnRing.style, drawnRing.width]).toEqual([true, "solid", "2px"]);
  expect(drawnRing.ratio).toBeGreaterThanOrEqual(BOUNDARY_FLOOR);
});

test("theConsoleIsWhatTheTestProvoked", async ({ page, guard }) => {
  for (const one of SCREENS) {
    await one.open(page);
    await live(page);
  }
  await paced(page);
  await page.reload();
  await live(page);
  consoleIs(guard, []);
});
