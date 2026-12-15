// The look's shared browser assertions (the look-and-feel addendum, 10.1 and
// 10.2): what only a browser can say of a page of the look, as helpers that a
// spec calls on the gallery and on the app's own screens. Each takes the page
// as it stands and reads it; none knows which page it is given, but SCREENS,
// the table of the app's own screens, each of which a spec opens and then
// holds to the helpers. One helper measures nothing: `shoot` draws the page
// into pictures, for the eye. What a helper runs in the page is a plain
// function of this file given to page.evaluate, which has nothing of Node and
// nothing of src in it.
import { join, resolve } from "node:path";
import { expect } from "@playwright/test";
import type { Locator, Page, Request, Response } from "@playwright/test";
import { historyPaced, paced, WORKER_WAIT_MS } from "../fixtures";
import { openChat } from "./chat";
import { readEnv } from "./env";
import { openForm } from "./fleet";
import { conductorRow, openFleet, openSession, topicRow } from "./fleetPage";
import { ACT_WAIT_MS, HAND_MS, openItem, openStream } from "./page";

// The widths a screen is tried at: under the phone's, the phone's, and the first width of each wider layout, and the desktop's.
export const WIDTHS = [320, 390, 700, 1100, 1440] as const;

// Every text-bearing class of the look, and the elements that bear text with no class of their own.
export const TEXT_SELECTORS: readonly string[] = [
  ".btn", ".btn-label", ".chip", ".tag", ".badge", ".nav-label", ".nav-brand-name", ".root-title .display", ".root-title-rest", ".bar-title", ".label",
  ".freshness-seg", ".notice", ".strip-line", ".field", ".field-label", ".field-status", ".quote", ".card", ".row-name", ".row-host", ".row-age",
  ".row-line", ".row-mark", ".run-head", ".table th", ".table td", ".msg-name", ".msg-time", ".msg-text", ".msg-delivery", ".msg-divider", ".msg-live",
  ".pane pre", ".pane-as-of", ".panel-question", ".panel-command", ".panel-default", ".option-reason", ".sheet-title", ".empty", ".pair-code",
  "kbd", "time", "p", ".mono",
];

// Every class of the look that draws a control's boundary, and the key.
export const BOUNDARY_SELECTORS: readonly string[] = [".btn", ".field", ".chip", ".seg", ".table th button", ".pane", "kbd"];

// The floors (10.1): text against what it is drawn on, and a control's
// boundary against what lies outside it, which is a focus ring's floor too.
const TEXT_FLOOR = 4.5;
export const BOUNDARY_FLOOR = 3;

// The hostile fixture: a session's text written as markup, a script, a frame
// and a link that runs code. It is the gallery's own (e2e/gallery/states.tsx),
// letter for letter, and wherever a page shows it, it is text.
export const HOSTILE = "<img src=x onerror=alert(1)><script>alert(2)</script><iframe src=//x></iframe> [x](javascript:alert(3))";

// What a link that leaves the origin must carry.
const OUTWARD_REL = "noopener noreferrer";
const OUTWARD_TARGET = "_blank";

export interface Contrast { measured: number; failures: { what: string; ratio: number; floor: number }[] }

// A focus ring as an element draws it: whether the element shows one now,
// its outline's style and width, and the contrast of the outline's colour
// with what it is drawn on.
export interface Ring { visible: boolean; style: string; width: string; ratio: number }

// What `measure` is asked: the selectors of the page's texts and boundaries
// with their floors, the one element whose focus ring is read, the one
// element whose background's alpha is read, and two colours, each as text,
// whose ratio is asked. An empty list selects nothing, and null is no
// element and no pair.
interface Asked {
  text: readonly string[];
  boundary: readonly string[];
  textFloor: number;
  boundaryFloor: number;
  ringed: Element | null;
  filled: Element | null;
  pair: readonly [string, string] | null;
}

// What `measure` gives: the page's contrast, what it read of each of the two elements, and the ratio of the two colours; null where none was named.
interface Measured { contrast: Contrast; ring: Ring | null; alpha: number | null; pair: number | null }

// In the page: every measurement of colour that this file makes, in the one
// function that holds its arithmetic: how a computed colour is read, how one
// is laid over another, and WCAG's ratio of two. It is one pass with no await
// in it, since a redraw between two steps would leave a box that is no longer
// there.
//
// A text is an element that matches a selector of `text`, is seen, holds a
// text node of its own that is not white space (a field: a value that is
// not), and neither is nor lies in a disabled control or an element whose
// opacity is under 1. Its computed colour, laid over the backgrounds from the
// root down to it, is held against those backgrounds.
//
// A boundary is an element that matches a selector of `boundary`, is seen,
// and is not disabled or faded as above. Each side of its border that is
// drawn, laid over the backgrounds outside it, is held against those
// backgrounds, and the lowest side counts. Where no side is drawn, its own
// background is held against them instead; unless it stands directly in a
// boundary whose border is drawn, a button joined into a segmented control,
// whose edge is its group's and is measured there; and unless it draws a
// ring inside its own edge, as a pressed button does (the addendum, 4.1: the
// soft fill and the inset ring), which is then its edge: a quiet button that
// is pressed has no border, and the ring, laid over its fill, is held
// against what lies outside it, as a border is. An element that draws
// neither a border nor a background (a quiet button, a row's control) has no
// boundary: the look gives it none, and nothing of it is measured.
//
// A background is an element's background colour and, over it, a background
// image that is a linear gradient of one colour. A colour is read in the
// three forms the engines write one: rgb(), rgba() and color(srgb).
//
// The focus ring of `ringed` is its outline. The look draws it inside the
// element's own edge, so what it is drawn on is the backgrounds from the root
// down to the element, its own among them; the outline's colour, laid over
// them, is held against them. The alpha of `filled` is that of its own
// background colour, as it is computed. The ratio of `pair` is that of its
// two colours as they are given, opaque, with nothing of the page read.
function measure(p: Asked): Measured {
  type Rgba = readonly [number, number, number, number];
  const COLOUR = /rgba?\([^)]*\)|color\(srgb [^)]*\)/g;

  const parse = (text: string): Rgba => {
    const numbers = (inner: string): number[] => inner.split(/[\s,/]+/).filter((part) => part !== "").map(Number);
    const legacy = /^rgba?\(([^)]*)\)$/.exec(text), modern = /^color\(srgb ([^)]*)\)$/.exec(text);
    const scale = legacy !== null ? 1 : 255;
    const [r, g, b, a] = numbers((legacy ?? modern)?.[1] ?? "");
    if ((legacy === null && modern === null) || r === undefined || g === undefined || b === undefined || [r, g, b, a ?? 1].some((n) => Number.isNaN(n)))
      throw new Error("not a colour this helper reads: " + text);
    return [r * scale, g * scale, b * scale, a ?? 1];
  };
  const over = (top: Rgba, under: Rgba): Rgba => {
    const alpha = top[3] + under[3] * (1 - top[3]);
    if (alpha === 0) return [0, 0, 0, 0];
    const channel = (i: 0 | 1 | 2): number => (top[i] * top[3] + under[i] * under[3] * (1 - top[3])) / alpha;
    return [channel(0), channel(1), channel(2), alpha];
  };
  // WCAG's relative luminance of an opaque colour, and the ratio of two.
  const luminance = (colour: Rgba): number => {
    const linear = (value: number): number => {
      const s = value / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * linear(colour[0]) + 0.7152 * linear(colour[1]) + 0.0722 * linear(colour[2]);
  };
  const ratio = (one: Rgba, other: Rgba): number => {
    const a = luminance(one), b = luminance(other);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  };

  // What `element` lays over `under`: its background colour, and over that a gradient of one colour.
  const laid = (element: Element, under: Rgba): Rgba => {
    const style = getComputedStyle(element);
    let stack = over(parse(style.backgroundColor), under);
    const image = style.backgroundImage;
    if (image !== "none") {
      const colours = image.startsWith("linear-gradient(") ? image.match(COLOUR) ?? [] : [];
      const [first] = colours;
      if (first === undefined || colours.some((colour) => colour !== first)) throw new Error("a background this helper does not read: " + image);
      stack = over(parse(first), stack);
    }
    return stack;
  };
  // The backgrounds from the root down to `element`, its own among them or not, over the white of a page with none.
  const stackOf = (element: Element, own: boolean): Rgba => {
    const line: Element[] = [];
    for (let at = own ? element : element.parentElement; at !== null; at = at.parentElement) line.unshift(at);
    let stack: Rgba = [255, 255, 255, 1];
    for (const at of line) stack = laid(at, stack);
    return stack;
  };
  // The colours of the sides of the element's border that are drawn.
  const edges = (element: Element): Rgba[] => {
    const style = getComputedStyle(element), drawn: Rgba[] = [];
    for (const side of ["top", "right", "bottom", "left"]) {
      const kind = style.getPropertyValue("border-" + side + "-style");
      const colour = parse(style.getPropertyValue("border-" + side + "-color"));
      if (parseFloat(style.getPropertyValue("border-" + side + "-width")) > 0 && kind !== "none" && kind !== "hidden" && colour[3] > 0) drawn.push(colour);
    }
    return drawn;
  };

  // The colour of the ring that the element draws inside its own edge: of a
  // shadow of its own that is inset, neither moved nor blurred, and spread by
  // a pixel or more, the first such. Null where it draws none. A computed
  // shadow is its colour, then its two offsets, its blur and its spread, and
  // `inset`; several are parted by commas outside any bracket.
  const ringInside = (element: Element): Rgba | null => {
    const shadows = getComputedStyle(element).boxShadow;
    if (shadows === "none" || shadows === "") return null;
    for (const shadow of shadows.split(/,(?![^(]*\))/)) {
      const colour = shadow.match(COLOUR)?.[0];
      const rest = shadow.replace(COLOUR, " ").trim().split(/\s+/);
      if (colour === undefined || !rest.includes("inset")) continue;
      const [x, y, blur, spread] = rest.filter((part) => part !== "inset").map((part) => parseFloat(part));
      if (x === 0 && y === 0 && blur === 0 && spread !== undefined && spread >= 1 && parse(colour)[3] > 0) return parse(colour);
    }
    return null;
  };

  // Drawn with a size, and not the look's hidden text or inside it.
  const seen = (element: Element): boolean => {
    const rect = element.getBoundingClientRect();
    return rect.width > 1 && rect.height > 1 && getComputedStyle(element).visibility === "visible" && element.closest(".vh") === null;
  };
  // Disabled, or in a disabled control, or faded with what holds it.
  const faded = (element: Element): boolean => {
    if (element.closest(":disabled") !== null) return true;
    for (let at: Element | null = element; at !== null; at = at.parentElement) if (Number(getComputedStyle(at).opacity) < 1) return true;
    return false;
  };
  // The element's own words: its text nodes, or what a field holds.
  const words = (element: Element): string => {
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) return element.value.trim();
    let text = "";
    for (const node of element.childNodes) if (node.nodeType === Node.TEXT_NODE) text += node.nodeValue ?? "";
    return text.trim();
  };
  const named = (element: Element): string => {
    const text = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ? element.value : element.textContent ?? "";
    return (element.getAttribute("data-testid") ?? element.getAttribute("class") ?? element.tagName.toLowerCase()) + ": " + text.trim().slice(0, 40);
  };

  // What the selectors select of the page; nothing where there is none of them.
  const all = (selectors: readonly string[]): Element[] => (selectors.length > 0 ? [...document.querySelectorAll(selectors.join(", "))] : []);

  const result: Contrast = { measured: 0, failures: [] };
  const note = (element: Element, measured: number, floor: number): void => {
    result.measured += 1;
    if (!(measured >= floor)) result.failures.push({ what: named(element), ratio: Math.round(measured * 100) / 100, floor });
  };

  for (const element of all(p.text)) {
    if (!seen(element) || faded(element) || words(element) === "") continue;
    const stack = stackOf(element, true);
    note(element, ratio(over(parse(getComputedStyle(element).color), stack), stack), p.textFloor);
  }
  const bounded = new Set(all(p.boundary));
  for (const element of bounded) {
    if (!seen(element) || faded(element)) continue;
    const outside = stackOf(element, false), drawn = edges(element);
    if (drawn.length > 0) {
      note(element, Math.min(...drawn.map((edge) => ratio(over(edge, outside), outside))), p.boundaryFloor);
      continue;
    }
    if (laid(element, [0, 0, 0, 0])[3] === 0) continue;
    const group = element.parentElement;
    if (group !== null && bounded.has(group) && edges(group).length > 0) continue;
    const filled = laid(element, outside), inside = ringInside(element);
    note(element, ratio(inside === null ? filled : over(inside, filled), outside), p.boundaryFloor);
  }

  const ringOf = (element: Element): Ring => {
    const style = getComputedStyle(element), behind = stackOf(element, true);
    return { visible: element.matches(":focus-visible"), style: style.outlineStyle, width: style.outlineWidth, ratio: ratio(over(parse(style.outlineColor), behind), behind) };
  };
  return {
    contrast: result,
    ring: p.ringed === null ? null : ringOf(p.ringed),
    alpha: p.filled === null ? null : parse(getComputedStyle(p.filled).backgroundColor)[3],
    pair: p.pair === null ? null : ratio(parse(p.pair[0]), parse(p.pair[1])),
  };
}

// The contrast of the page as it stands (10.1): every text against 4.5 and
// every boundary against 3, by `measure` above. `measured` is how many
// elements were held to a floor; a failure names its element by its test id
// or its class and the first 40 characters of its text.
// What comes by a fade has come (J114): a sheet, its scrim and a menu are under their full strength for the cross-fade's
// time after they are opened, and the measure leaves out what is faded with what holds it. So every transition that
// runs in the page is awaited to its end before anything is measured; one that was cut short has ended too.
async function come(page: Page): Promise<void> {
  await page.evaluate(() => Promise.all(document.getAnimations().map((one) => one.finished.then(() => undefined, () => undefined))).then(() => undefined));
}

export async function contrast(page: Page): Promise<Contrast> {
  await come(page);
  const found = await page.evaluate(measure, {
    text: TEXT_SELECTORS, boundary: BOUNDARY_SELECTORS, textFloor: TEXT_FLOOR, boundaryFloor: BOUNDARY_FLOOR, ringed: null, filled: null, pair: null,
  });
  return found.contrast;
}

// `measure` asked of the one element `target` alone, for its ring or for its
// fill: no text and no boundary of the page is measured with it.
async function measuredOf(page: Page, target: Locator, what: "ring" | "fill"): Promise<Measured> {
  await come(page);
  const element = await target.elementHandle();
  try {
    return await page.evaluate(measure, {
      text: [], boundary: [], textFloor: TEXT_FLOOR, boundaryFloor: BOUNDARY_FLOOR,
      ringed: what === "ring" ? element : null, filled: what === "fill" ? element : null, pair: null,
    });
  } finally {
    await element.dispose();
  }
}

// The focus ring of `target` as the page draws it now (2.4; 10.1), by
// `measure` above: whether the element shows one, the outline's style and
// width, and the ratio of the outline's colour, laid over the backgrounds
// from the root down to the element, to those backgrounds. A caller holds
// the ratio to its floor.
export async function ring(page: Page, target: Locator): Promise<Ring> {
  const found = (await measuredOf(page, target, "ring")).ring;
  if (found === null) throw new Error("no ring was read");
  return found;
}

// The alpha of the computed background colour of `target`, by `measure`
// above: 1 where the element's own fill lets nothing through.
export async function backgroundAlpha(page: Page, target: Locator): Promise<number> {
  const found = (await measuredOf(page, target, "fill")).alpha;
  if (found === null) throw new Error("no background was read");
  return found;
}

// WCAG's ratio of two opaque colours, each given as text in a form `measure`
// reads (`rgb(122 74 5)`), by `measure` above, so that the arithmetic stays
// the one copy: for a colour that no computed style gives, as a pixel of a
// picture is (pixels.ts). No text and no boundary of the page is measured
// with it. A caller holds the ratio to its floor.
export async function ratioOf(page: Page, one: string, other: string): Promise<number> {
  const found = (await page.evaluate(measure, {
    text: [], boundary: [], textFloor: TEXT_FLOOR, boundaryFloor: BOUNDARY_FLOOR, ringed: null, filled: null, pair: [one, other] as const,
  })).pair;
  if (found === null) throw new Error("no ratio was read");
  return found;
}

// In the page: the computed colour of `text`, and the background it is drawn on: the nearest background colour up
// from it that is not clear. Both must be opaque and the backgrounds on the way plain colours, since the ratio is
// of two colours and of nothing laid between them. A spec hands it to a locator's `evaluate`.
export function coloursOf(text: Element): { colour: string; background: string } {
  const CLEAR = "rgba(0, 0, 0, 0)";
  const lets = (colour: string): boolean => colour.startsWith("rgba(") || colour.includes("/");
  const colour = getComputedStyle(text).color;
  if (lets(colour)) throw new Error("a text colour that lets what is under it through: " + colour);
  for (let at: Element | null = text; at !== null; at = at.parentElement) {
    const style = getComputedStyle(at);
    if (style.backgroundImage !== "none") throw new Error("a background that is no plain colour: " + style.backgroundImage);
    if (style.backgroundColor === CLEAR) continue;
    if (lets(style.backgroundColor)) throw new Error("a background that lets what is under it through: " + style.backgroundColor);
    return { colour, background: style.backgroundColor };
  }
  throw new Error("the text is drawn on no background");
}

// In the page: the computed value of the token `name` as a colour. A spec hands it to the page's `evaluate` with the name.
export function tokenColour(name: string): string {
  const probe = document.createElement("span");
  probe.style.color = "var(" + name + ")";
  document.body.append(probe);
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return colour;
}

// The theme, as the app sets it: the attribute on the root; null takes it away, and the page follows the system.
export async function setTheme(page: Page, theme: "light" | "dark" | null): Promise<void> {
  await page.evaluate((value) => {
    if (value === null) document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", value);
  }, theme);
}

interface Held { connected: boolean; focused: boolean; range: [number | null, number | null] | null }

// In the page: whether `element` is in the document and has the focus, and a field's selection range.
function held(element: Element | null): Held {
  let range: Held["range"] = null;
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    try {
      range = [element.selectionStart, element.selectionEnd];
    } catch {
      range = null;             // a kind of input that has no selection to read
    }
  }
  return { connected: element !== null && element.isConnected, focused: element !== null && element !== document.body && element === document.activeElement, range };
}

// The focus is kept through `act` (10.2): the element that has the focus
// before it is the same node afterwards, still in the document and still
// focused, and a field's selection range is the one it had.
export async function focusKept(page: Page, act: () => Promise<void>): Promise<void> {
  const focused = await page.evaluateHandle(() => document.activeElement);
  try {
    const before = await focused.evaluate(held);
    expect(before, "an element has the focus before the act").toMatchObject({ connected: true, focused: true });
    await act();
    expect(await focused.evaluate(held), "the same node, still in the document and focused, with its range").toEqual(before);
  } finally {
    await focused.dispose();
  }
}

// With the hostile fixture on screen (10.2): every element that `holders`
// selects has the fixture's text in its text content, letter for letter; the
// page's body holds no image, no frame and no script; no link leaves the
// origin without `rel="noopener noreferrer"` and `target="_blank"`; and a
// real click on each link that leaves opens a page that cannot reach this one,
// while this page stays where it is.
export async function literal(page: Page, holders: string): Promise<void> {
  const texts = await page.locator(holders).evaluateAll((all) => all.map((holder) => holder.textContent ?? ""));
  expect(texts.length, "what holds the hostile text: " + holders).toBeGreaterThan(0);
  for (const text of texts) expect(text).toContain(HOSTILE);
  expect(await page.evaluate(() => ["img", "iframe", "script"].map((tag) => document.body.querySelectorAll(tag).length)), "an img, an iframe or a script in the body").toEqual([0, 0, 0]);

  const links = page.locator("body a");
  const outward = await links.evaluateAll((all) => all.flatMap((link, index) => {
    if (!(link instanceof HTMLAnchorElement) || !link.hasAttribute("href")) return [];
    const origin = URL.canParse(link.href) ? new URL(link.href).origin : "null";
    return origin === location.origin ? [] : [{ index, href: link.getAttribute("href"), rel: link.getAttribute("rel"), target: link.getAttribute("target") }];
  }));
  for (const link of outward) expect([link.rel, link.target], "the link to " + String(link.href)).toEqual([OUTWARD_REL, OUTWARD_TARGET]);
  for (const link of outward) {
    const here = page.url();
    const [opened] = await Promise.all([page.context().waitForEvent("page"), links.nth(link.index).click()]);
    try {
      expect(await opened.evaluate(() => window.opener === null), "the page opened by " + String(link.href) + " has no opener").toBe(true);
    } finally {
      await opened.close();
    }
    expect(page.url()).toBe(here);
  }
}

// A screen of the app, as a spec reaches it: its name, how a page is brought
// to it, ready to be read, and whether it is quiet. A quiet screen, left
// alone, asks hera for nothing but its stream; a screen that polls says
// `quiet: false`, and its own test names its reads to `idle`. A screen that
// only a wide window shows says `desktopOnly`: a phone project has no row of
// it. And a screen of a session of the fixture fleet says `fleet`: a run
// without the fleet (INBOX_E2E_NO_FLEET=1) has no row of it (screensFor).
export interface Screen { name: string; open(page: Page): Promise<void>; quiet: boolean; desktopOnly?: true; fleet?: true }

// A root of the app: opened by its path, one load of the many a spec makes in
// a row, and ready once the root's heading names it and, where its row says
// what more its screen draws, once `body` has seen that. The heading is
// found by its id and read by its name alone: the stream's has a test id of
// its own, and carries the stream's counts after its name. A root is quiet
// unless its row says otherwise. Where its row names something to wait for
// before its load, `before`, that comes first.
function root(name: string, path: string, label: string, quiet = true, body?: (page: Page) => Promise<void>, before?: (page: Page) => Promise<void>): Screen {
  return {
    name,
    quiet,
    open: async (page) => {
      await before?.(page);
      await paced(page);
      await page.goto(path);
      await expect(page.locator("#root-title .display")).toHaveText(label);
      await body?.(page);
    },
  };
}

// How long a screen has to end the one read it makes as it is shown: the History's first page, the review's copy.
const SCREEN_READ_MS = 30_000;

// The History reads its first page once it is shown, and says so while it does: it is ready once that read is over.
async function historyBody(page: Page): Promise<void> {
  await expect(page.getByTestId("history")).toBeVisible();
  await expect(page.getByTestId("history-progress")).toHaveCount(0, { timeout: SCREEN_READ_MS });
}

const HEALTH = root("health", "/health", "Health", true, (page) => expect(page.getByTestId("health")).toBeVisible());

// Whether `response` is hera's answer to the review's one read, `GET /v1/router`.
function isReviewRead(response: Response): boolean {
  return response.request().method() === "GET" && URL.canParse(response.url()) && new URL(response.url()).pathname === "/v1/router";
}

// Whether hera's answer to the review's read gives the screen neither a file
// nor a line to draw: a review with nothing to compare, 200 with no file,
// which is what hera answers before the first approval of a router copy, and
// so in every run without the fixture fleet, whose setup approves none. Only
// the number of the files is read, and no name among them.
async function nothingToCompare(answer: Response): Promise<boolean> {
  if (answer.status() !== 200) return false;
  const body: unknown = await answer.json();
  return typeof body === "object" && body !== null && "files" in body && Array.isArray(body.files) && body.files.length === 0;
}

// The router review is no root and has no path of its own: it is a state of
// Health's entry of the history, pushed over Health by Health's own button
// (the design, section 8). It reads the router copy's review once, as it is
// shown, and is ready once hera has answered that read and the screen has
// drawn what the answer gives it to draw: the copy's files, or hera's line
// for a read that failed, or, for a review with nothing to compare, neither.
// The answer is awaited from before the press that begins the read. What
// the screen then shows is the conductor repository's own commits and diffs
// as they stand on the day, so nothing here, and no row of a spec, reads a
// commit, a file's name or a diff's text.
const REVIEW: Screen = {
  name: "review",
  quiet: true,
  open: async (page) => {
    await HEALTH.open(page);
    const [answer] = await Promise.all([
      page.waitForResponse(isReviewRead, { timeout: SCREEN_READ_MS }),
      (async () => {
        await page.getByTestId("review-open").click();
        await expect(page.getByTestId("review")).toBeVisible();
      })(),
    ]);
    if (await nothingToCompare(answer)) return;
    await expect(page.getByTestId("review-file").or(page.getByTestId("review-line")).first()).toBeVisible({ timeout: SCREEN_READ_MS });
  },
};

// The fixture fleet's own names (gateway/README.md, "The web mode in
// development"): the session that asks by its menu, the session whose chat
// the stream always holds, the steward, and the steward's topic.
const MENU = "dev-menu", PROSE = "dev-prose", STEWARD = "dev-steward", TOPIC = "dev-fleet";

// The screens that are no root's and have no path a page could be loaded at
// whole: an item's and a chat's are reached from their rows of the stream,
// a side screen is a state of the Fleet's entry of the history, the
// inspector a switch of the tab's, and the two sheets a record of the root's
// (the design, section 8). So each is opened as John opens it, from a paced
// load of the stream. Each row says what its screen reads while it stands.

// The pointer taken off the control that a row's opening pressed, to the
// window's corner, where none stands. A screen is read at rest: under a
// pointer that hovers a button takes the soft fill (the addendum, 4.1),
// which is a state of the pointer's, measured where it is meant (the
// gallery's spec), and no boundary of the screen's. Left where it pressed,
// the pointer would stand on the row that opened the screen, which beside a
// list is drawn on as the selected one.
async function pointerAway(page: Page): Promise<void> {
  await page.mouse.move(0, 0);
}

// An item's screen: dev-menu's question, opened from its row. The fleet is
// asked for the menu first, as every spec that opens it asks, and where the
// menu stands the fleet's refusal says so (openForm). It reads its item
// whole once, as it is shown, and nothing after.
const ITEM: Screen = {
  name: "item", quiet: true, fleet: true,
  open: async (page) => {
    openForm(MENU);
    await openStream(page);
    await openItem(page, MENU);
    await pointerAway(page);
  },
};

// A chat's screen: dev-prose's chat, which the fleet's stream always holds,
// opened from its row and ready once a page of its messages has come. It
// reads that page, and the questions pinned over it whole, once, as it is
// shown, and nothing after: what a session says later comes by the stream.
const CHAT: Screen = {
  name: "chat", quiet: true, fleet: true,
  open: async (page) => {
    await openStream(page);
    await openChat(page, PROSE);
    await pointerAway(page);
  },
};

// A session's detail: dev-menu's, opened from its row of the Fleet, ready
// once its head stands and its own read has brought its last response, or
// the line for a session with none. While it stands it reads its detail
// every 30 s (GET /v1/sessions/{id}), and under it the Fleet reads its
// snapshot and, beside a list, the lines of the rows on screen, as the
// Fleet's own row does.
const SESSION: Screen = {
  name: "session", quiet: false, fleet: true,
  open: async (page) => {
    await openFleet(page);
    await openSession(page, MENU);
    await pointerAway(page);
    const detail = page.getByTestId("session-detail");
    await expect(detail.getByTestId("detail-head")).toBeVisible({ timeout: ACT_WAIT_MS });
    await expect(detail.getByTestId("last-response-heading").or(detail.getByTestId("last-response-none"))).toBeVisible({ timeout: ACT_WAIT_MS });
  },
};

// A steward's detail: the fixture steward's, opened from its row under
// Stewards and conductors, ready once its status stands and its two digests
// are offered, which they are once the fleet has listed it. It reads as a
// session's detail does: its own detail every 30 s
// (GET /v1/stewards/{name}), over the Fleet's reads. Its DIGEST.md is read
// only when John asks for it, and no row asks.
const STEWARD_DETAIL: Screen = {
  name: "steward", quiet: false, fleet: true,
  open: async (page) => {
    await openFleet(page);
    await conductorRow(page, STEWARD).getByTestId("row-open").click();
    await pointerAway(page);
    const detail = page.locator('[data-testid="steward-detail"][data-steward="' + STEWARD + '"]');
    await expect(detail.getByTestId("steward-status")).toBeVisible({ timeout: ACT_WAIT_MS });
    await expect(detail.getByTestId("steward-digest")).toBeVisible({ timeout: ACT_WAIT_MS });
  },
};

// A topic: the steward's own, opened from its row under Topics, ready once
// its purpose stands. It is drawn of the Fleet's snapshot and has no read of
// its own: while it stands the Fleet's reads go on under it.
const TOPIC_SCREEN: Screen = {
  name: "topic", quiet: false, fleet: true,
  open: async (page) => {
    await openFleet(page);
    await topicRow(page, TOPIC).getByTestId("row-open").click();
    await pointerAway(page);
    await expect(page.locator('[data-testid="topic-screen"][data-topic="' + TOPIC + '"]').getByTestId("topic-purpose")).toBeVisible({ timeout: ACT_WAIT_MS });
  },
};

// A session's pane: dev-menu's, opened by Pane on its detail, ready once
// this view reads it and its text is drawn. While it stands it reads the
// pane every 2 s (GET /v1/sessions/{id}/pane), its poll, and the fleet's
// snapshot, by which the page knows whether its session is a Positron one;
// a spec that leaves it by a load cuts a read that is on its way, which the
// guard knows for a read (cutByLoads of the fixtures).
const PANE: Screen = {
  name: "pane", quiet: false, fleet: true,
  open: async (page) => {
    await openFleet(page);
    const id = await openSession(page, MENU);
    await page.getByTestId("detail-pane").click();
    await pointerAway(page);
    const pane = page.getByTestId("pane");
    await expect(pane).toHaveAttribute("data-session", id);
    await expect(pane).toHaveAttribute("data-turn", "reading", { timeout: ACT_WAIT_MS });
    await expect(pane.getByTestId("pane-text")).not.toBeEmpty({ timeout: ACT_WAIT_MS });
  },
};

// The inspector: the fourth pane, beside dev-menu's item, shown by its key
// and ready once it has rested on the item's session and drawn that
// session's word and its pane. It is offered only where the window has room
// for it beside the detail, from 1,376 CSS pixels (INSPECTOR_FROM_EM of
// src/core/side/inspector.ts): the desktop projects' window is 1,440 wide,
// sixty-four over, and a phone's never shows it. While it stands it reads the
// fleet's snapshot, its session's detail every 30 s and that session's pane
// every 2 s, over the one whole read of the item's own screen.
const INSPECTOR: Screen = {
  name: "inspector", quiet: false, fleet: true, desktopOnly: true,
  open: async (page) => {
    openForm(MENU);
    await openStream(page);
    await page.waitForTimeout(HAND_MS);
    await page.keyboard.press("i");
    const inspector = page.getByTestId("inspector");
    await expect(inspector).toBeVisible();
    await openItem(page, MENU);
    await pointerAway(page);
    await expect(inspector.getByTestId("inspector-word")).toBeVisible({ timeout: ACT_WAIT_MS });
    await expect(inspector.getByTestId("inspector-pane").getByTestId("pane-text")).not.toBeEmpty({ timeout: ACT_WAIT_MS });
  },
};

// The key map's sheet, which `?` opens over whatever is in front: here over
// the stream, a hand's time after its load, since a screen takes a key once
// the frame that drew it is painted (HAND_MS). It is drawn of the key map
// alone and reads nothing.
const KEYS: Screen = {
  name: "keys", quiet: true,
  open: async (page) => {
    await openStream(page);
    await page.waitForTimeout(HAND_MS);
    await page.keyboard.press("?");
    await expect(page.locator('[data-testid="sheet"][data-sheet="keys"]').getByTestId("key-map")).toBeVisible();
  },
};

// Whether `response` is hera's answer to a read of the fleet's snapshot, `GET /v1/fleet`.
function isFleetRead(response: Response): boolean {
  return response.request().method() === "GET" && URL.canParse(response.url()) && new URL(response.url()).pathname === "/v1/fleet";
}

// The command palette, which its key opens over whatever is in front: here
// over the stream. As it opens it asks the fleet for its snapshot once
// (GET /v1/fleet), shown or not, and it is ready once hera has answered that
// read, awaited from before the press, with the focus in its field. It reads
// nothing after: the palette lists what the snapshot and the stream hold.
const PALETTE: Screen = {
  name: "palette", quiet: true,
  open: async (page) => {
    await openStream(page);
    await page.waitForTimeout(HAND_MS);
    await Promise.all([
      page.waitForResponse(isFleetRead, { timeout: SCREEN_READ_MS }),
      (async () => {
        await page.keyboard.press("Meta+k");
        await expect(page.locator('[data-testid="sheet"][data-sheet="palette"]').getByTestId("palette")).toBeVisible();
      })(),
    ]);
    await expect(page.getByTestId("palette-field")).toBeFocused();
  },
};

// The screens of the app, which the spec of the look (e2e/look.spec.ts) holds
// to the helpers of this file. A task that adds a screen to the app adds its
// row here, in the same task (the addendum, 12.2, rule 11), before the row
// `settings`, which stays the last: two tests of that spec open every row in
// order and then read Settings as the screen in front, and count the
// engine's reports for Settings' one select, which no other row draws.
export const SCREENS: Screen[] = [
  root("stream", "/stream", "Inbox"),
  // The History reads pages of hera's history as it is shown, of which hera gives a device ten a minute: a spec
  // that sweeps the screens shows it again and again on one device, so each showing waits its turn (`historyPaced`).
  root("history", "/history", "Read", true, historyBody, historyPaced),
  // The Fleet reads its snapshot while it is shown, and the lines of the rows on screen: its own spec names those reads.
  root("fleet", "/fleet", "Fleet", false),
  HEALTH,
  REVIEW,
  ITEM,
  CHAT,
  SESSION,
  STEWARD_DETAIL,
  TOPIC_SCREEN,
  PANE,
  INSPECTOR,
  KEYS,
  PALETTE,
  root("settings", "/settings", "Settings", true, (page) => expect(page.getByTestId("settings")).toBeVisible()),
];

// Whether `project` is one of the two with a phone's window, whose name ends `phone`.
export function phone(project: string): boolean {
  return project.endsWith("phone");
}

// The row of SCREENS of that name.
export function screen(name: string): Screen {
  const found = SCREENS.find((one) => one.name === name);
  if (found === undefined) throw new Error("no screen is named " + name);
  return found;
}

// The rows that a project of this run can show, in the table's order: every
// row but one that only a wide window shows, in a phone project, whose name
// ends `phone`; and but the rows of the fixture fleet's sessions, in a run
// without the fleet.
export function screensFor(project: string): Screen[] {
  const phone = project.endsWith("phone"), fleet = readEnv().fleet;
  return SCREENS.filter((one) => !(phone && one.desktopOnly === true) && !(one.fleet === true && !fleet));
}

// With no input for `seconds` the page began no request whose path no
// expression of `allowed` matches: none at all as it stands, since the stream
// is open already and its keepalives are bytes of that one answer, and no
// requests. A screen that polls names its reads in `allowed`.
//
// The requests are counted in the browser alone. The development gateway's
// log (gateway.log in the state directory) holds no line for a request it
// answers, so there is nothing of them to count there.
export async function idle(page: Page, seconds: number, allowed: RegExp[] = []): Promise<void> {
  const began: string[] = [];
  const note = (request: Request): void => {
    const path = URL.canParse(request.url()) ? new URL(request.url()).pathname : request.url();
    if (!allowed.some((one) => one.test(path))) began.push(request.method() + " " + path);
  };
  page.on("request", note);
  try {
    await page.waitForTimeout(seconds * 1_000);
  } finally {
    page.off("request", note);
  }
  expect(began, "the requests the page began in " + String(seconds) + " s with no input").toEqual([]);
}

// The page's tick, `TICK_MS` of src/main.tsx, which the entry keeps to itself; for how long a screen of a sweep
// must have begun no request before it counts as at rest, a tick and a half; and how long it has to come to that.
const PAGE_TICK_MS = 1_000;
const AT_REST_MS = PAGE_TICK_MS + PAGE_TICK_MS / 2;
const AT_REST_WITHIN_MS = 20_000;

// The screen `name`, which a sweep of SCREENS has just opened in `page`, at rest: the page has begun no request for
// a tick and a half. A screen begins the reads it makes as it is shown at the session's next tick, a detail's own
// read, the Fleet's of its rows on screen and the stream's of its rows' Positron text among them, and a sweep that
// left it sooner would leave by a load that falls on the first of them: WebKit then refuses the read and writes a
// line for it, which the guard takes for the load's own only where it has seen a read of that URL's form before
// (fixtures.ts, `cutByLoads`), and so not where the sweep is the first test of its worker. At rest the screen has
// also drawn what those reads bring, which is what a survey of it is to read. Every sweep that opens one row of
// SCREENS after another and stays on none for a tick calls it before it leaves a row: the two of parity.spec.ts and
// the four of look.spec.ts.
export async function atRest(page: Page, name: string): Promise<void> {
  let last = Date.now();
  const began = (): void => { last = Date.now(); };
  page.on("request", began);
  try {
    await expect.poll(() => Date.now() - last, { message: "how long the screen `" + name + "` has begun no request, in ms", timeout: AT_REST_WITHIN_MS })
      .toBeGreaterThanOrEqual(AT_REST_MS);
  } finally {
    page.off("request", began);
  }
}

// The layout that the app's root names at each of WIDTHS (the design, section 8).
const LAYOUTS: Readonly<Record<(typeof WIDTHS)[number], string>> = { 320: "one", 390: "one", 700: "two", 1100: "three", 1440: "three" };

// The least side of a control, in CSS pixels, which is the look's
// --control-min and follows the pointer (the Agenda look): 2.75rem where the
// pointer is coarse, a finger's, and 1.75rem where it is fine. A test asks
// the page which pointer it has and holds the page to that pointer's floor.
export const TARGET_COARSE = 44, TARGET_FINE = 28;

export async function leastTarget(page: Page): Promise<number> {
  return await page.evaluate(() => matchMedia("(pointer: coarse)").matches) ? TARGET_COARSE : TARGET_FINE;
}

interface Fit { window: [number, number]; document: [number, number]; body: [number, number]; cut: string[]; small: string[] }

// In the page: the window's width and height, what the document and the body
// hold of each, every label of the navigation that holds more than it shows,
// and every visible control that is under `least` by `least`. A checkbox is
// measured by the label that holds it: the box is the look's own small one
// (base.css, `.check`), and what a press on it lands on is its label.
function fit(least: number): Fit {
  const cut: string[] = [], small: string[] = [];
  for (const label of document.querySelectorAll(".nav-label"))
    if (label.scrollWidth > label.clientWidth) cut.push((label.textContent ?? "") + " " + String(label.scrollWidth) + " in " + String(label.clientWidth));
  for (const control of document.querySelectorAll("button, a, input, textarea, select")) {
    const pressed = control instanceof HTMLInputElement && control.type === "checkbox" ? control.closest("label") ?? control : control;
    const rect = pressed.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0 || getComputedStyle(control).visibility !== "visible") continue;
    if (rect.width < least || rect.height < least)
      small.push((control.getAttribute("data-testid") ?? control.tagName.toLowerCase() + "." + (control.getAttribute("class") ?? "")) + " " + String(rect.width) + " by " + String(rect.height));
  }
  return {
    window: [window.innerWidth, window.innerHeight],
    document: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
    body: [document.body.scrollWidth, document.body.scrollHeight],
    cut,
    small,
  };
}

// The page fits its window at each of WIDTHS, the window's height kept (10.2):
// the app's root names the layout of that width; neither the document nor the
// body holds more than the window shows, across or down; every label of the
// navigation fits its entry; and no visible control is under the least side
// of a control for the page's pointer. The window is given back the size it had.
export async function fits(page: Page): Promise<void> {
  const whole = page.viewportSize();
  if (whole === null) throw new Error("the page has no viewport of its own to change");
  const least = await leastTarget(page);
  try {
    for (const width of WIDTHS) {
      const at = "at " + String(width) + " wide";
      await page.setViewportSize({ width, height: whole.height });
      await expect(page.getByTestId("app"), at).toHaveAttribute("data-layout", LAYOUTS[width]);
      const found = await page.evaluate(fit, least);
      expect(found.window, at).toEqual([width, whole.height]);
      for (const [what, [across, down]] of [["the document", found.document], ["the body", found.body]] as const) {
        expect(across, at + ": " + what + " across").toBeLessThanOrEqual(width);
        expect(down, at + ": " + what + " down").toBeLessThanOrEqual(whole.height);
      }
      expect(found.cut, at + ": the labels of the navigation that are cut").toEqual([]);
      expect(found.small, at + ": the controls under " + String(least) + " by " + String(least)).toEqual([]);
    }
  } finally {
    await page.setViewportSize(whole);
  }
}

// The one database, its nine stores (the design, 7.3) in the order of their
// names, the one key of its store `settings`, and the ten keys that record
// may hold (store/settings.ts; the tenth, `notify_here`, since J224).
const DATABASE = "inbox";
const STORES: readonly string[] = ["audit", "cache", "drafts", "journal", "key", "marks", "outbox", "settings", "timing"];
const SETTINGS = "settings";
const SETTINGS_KEYS: readonly string[] = [
  "hold_seconds", "full_swipe", "double_hold", "full_swipe_tripped_at", "full_swipe_trip_corrected", "full_swipe_trip_answers", "theme", "quick_replies", "why_question",
  "notify_here",
];

interface Kept { local: number; session: number; cookie: string; databases: string[]; caches: string[] }

// In the page: everything a script of the origin can find kept, by its name,
// once the worker is active, whose install opens the bundle's cache, or
// `within` ms have passed.
async function kept(within: number): Promise<Kept> {
  if ("serviceWorker" in navigator)
    await Promise.race([navigator.serviceWorker.ready, new Promise((lapsed) => { setTimeout(lapsed, within); })]);
  return {
    local: localStorage.length, session: sessionStorage.length, cookie: document.cookie,
    databases: (await indexedDB.databases()).map((database) => database.name ?? ""), caches: await caches.keys(),
  };
}

interface Stored { stores: string[]; keys: string[]; fields: string[] }

// In the page: the stores of the database `p.database`, which is there
// already, in the order of their names; the keys of its store `p.settings`;
// and the keys of the record under the key of that same name. The database
// is opened as it stands: an opening that would make or change it is given up.
async function stored(p: { database: string; settings: string }): Promise<Stored> {
  const db = await new Promise<IDBDatabase>((opened, failed) => {
    const request = indexedDB.open(p.database);
    request.onupgradeneeded = () => { request.transaction?.abort(); };
    request.onsuccess = () => { opened(request.result); };
    request.onerror = () => { failed(request.error ?? new Error("the database could not be opened")); };
  });
  try {
    const stores = [...db.objectStoreNames].sort();
    if (!stores.includes(p.settings)) return { stores, keys: [], fields: [] };
    const store = db.transaction(p.settings).objectStore(p.settings);
    const read = <T>(request: IDBRequest<T>): Promise<T> => new Promise((done, failed) => {
      request.onsuccess = () => { done(request.result); };
      request.onerror = () => { failed(request.error ?? new Error("the store could not be read")); };
    });
    const [keys, record] = await Promise.all([read(store.getAllKeys()), read<unknown>(store.get(p.settings))]);
    return { stores, keys: keys.map(String), fields: typeof record === "object" && record !== null ? Object.keys(record) : [] };
  } finally {
    db.close();
  }
}

// What the page keeps is what the design lists, and no more (7.3; 10.2):
// IndexedDB holds the one database `inbox`, with exactly the nine stores; its
// store `settings` holds at most the one key `settings`, and that record's
// keys are among the eight; localStorage and sessionStorage are empty, and no
// cookie is set; and the cache storage holds the bundle's one cache.
export async function stores(page: Page): Promise<void> {
  const found = await page.evaluate(kept, WORKER_WAIT_MS);
  expect(found, "what the origin keeps, by name").toEqual({ local: 0, session: 0, cookie: "", databases: [DATABASE], caches: ["inbox-" + readEnv().bundle] });
  const inside = await page.evaluate(stored, { database: DATABASE, settings: SETTINGS });
  expect(inside.stores, "the stores of the database").toEqual(STORES);
  expect(inside.keys.filter((key) => key !== SETTINGS), "the keys of the store `settings` beyond its one").toEqual([]);
  expect(inside.fields.filter((field) => !SETTINGS_KEYS.includes(field)), "the keys of the settings beyond the ten").toEqual([]);
}

// The console is what the test provoked (10.2): the guard holds no violation
// of the policy and no error thrown in the page, and the console's error
// lines are exactly `expected`, in their order. The three lists are then
// emptied, so that the lines the test named do not fail it at its end.
export function consoleIs(guard: { console: string[]; violations: string[]; errors: string[] }, expected: string[]): void {
  expect(guard.violations, "the violations of the policy").toEqual([]);
  expect(guard.errors, "the errors thrown in the page").toEqual([]);
  expect(guard.console, "the console's error lines").toEqual(expected);
  guard.violations.length = 0;
  guard.errors.length = 0;
  guard.console.length = 0;
}

// The policy admits the one write of the CSSOM (10.2; 3.3): with `field`
// focused, the root's --vvh, which the viewport's module writes there, reads a
// whole number of pixels, and the guard holds no violation. A violation's
// report is a task of the page's, and reaches the guard in its order: the
// guard is read once a task queued after the write has run.
export async function cssomAdmitted(page: Page, guard: { violations: string[] }, field: Locator): Promise<void> {
  await field.focus();
  await expect(field).toBeFocused();
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--vvh").trim()), "--vvh on the root").toMatch(/^\d+px$/);
  await page.evaluate(() => new Promise<void>((ran) => { setTimeout(ran, 0); }));
  expect(guard.violations, "the violations of the policy").toEqual([]);
}

// In the page: two frames drawn, so that an effect of the last drawing has run.
export function drawn(): Promise<void> {
  return new Promise((done) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => { done(); });
    });
  });
}

// Whether this run makes the screenshots: only where INBOX_SHOTS is 1.
export function shooting(): boolean {
  return process.env.INBOX_SHOTS === "1";
}

// Where the screenshots are written: beside the table that names them and
// says what each must show (e2e/screenshots/README.md). Git ignores them.
export const SHOTS_DIR: string = resolve(import.meta.dirname, "../screenshots");
// The two windows a shot is taken in, which are the projects' own
// (playwright.config.ts), the phone's and the desktop's; and the two themes.
export const SHOT_WINDOWS = [{ width: 390, height: 844 }, { width: 1440, height: 900 }] as const;
export const SHOT_THEMES = ["light", "dark"] as const;

// The name of a shot: small letters, digits and hyphens, so that its files are files of SHOTS_DIR and of no other place.
const SHOT_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// The file of the shot `name` at `width` under `theme`, in SHOTS_DIR.
export function shotFile(name: string, width: number, theme: string): string {
  return name + "-" + String(width) + "-" + theme + ".png";
}

// The screenshots of the page as it stands (10.2), for the eye: they are
// never compared by pixel, and a page that is shot holds fixture text only.
// It does nothing unless INBOX_SHOTS is 1. Else, in each window of
// SHOT_WINDOWS and under each theme of SHOT_THEMES, the window as it is drawn
// is written to `<name>-<width>-<theme>.png` in SHOTS_DIR: four files, over
// whatever stood under those names. A motion of the page is drawn at its end,
// so that a picture never holds the middle of one. The window the page
// stands in is drawn first, where it is one of the two: a screen may hold
// what another window takes from it and gives back only after a wait of its
// own, as the inspector is gone from a narrow window and rests a second
// before it reads again, so its own window's pictures are made before the
// window is changed.
//
// A page of the app does not scroll, and a shot is the window. `whole` names
// the one box whose content the shot must hold entire, where a page has one,
// as the gallery's own box of every state is: the window is then made as much
// taller as that box holds more than it shows.
//
// The page is given back the window and the theme that it had.
//
// In WebKit a picture leaves a mark in the guard, and the test that shoots
// takes it out (SHOT_REFUSAL, below). In Chromium it leaves none.
export async function shoot(page: Page, name: string, whole?: Locator): Promise<void> {
  if (!shooting()) return;
  if (!SHOT_NAME.test(name)) throw new Error("not a shot's name: " + name);
  const had = page.viewportSize();
  if (had === null) throw new Error("the page has no viewport of its own to change");
  const theme = await page.evaluate(() => document.documentElement.getAttribute("data-theme"));
  const own = (size: { width: number; height: number }): number => (size.width === had.width && size.height === had.height ? 0 : 1);
  try {
    for (const size of [...SHOT_WINDOWS].sort((one, other) => own(one) - own(other))) {
      await page.setViewportSize(size);
      await page.evaluate(drawn);
      const more = whole === undefined ? 0 : await whole.evaluate((box) => box.scrollHeight - box.clientHeight);
      if (more > 0) await page.setViewportSize({ width: size.width, height: size.height + more });
      for (const one of SHOT_THEMES) {
        await setTheme(page, one);
        await page.evaluate(drawn);
        await page.screenshot({ path: join(SHOTS_DIR, shotFile(name, size.width, one)), animations: "disabled" });
      }
    }
  } finally {
    await setTheme(page, theme === "light" || theme === "dark" ? theme : null);
    await page.setViewportSize(had);
  }
}

// What one picture leaves in the guard of a test in WebKit, and in WebKit
// alone. Before it draws a page there, Playwright adds a style element of its
// own to the page and takes it away again, to bring the page's animations
// into step (its screenshotter, for every picture, whatever is asked of it).
// The policy refuses that element, as it refuses any: the page reports the
// refusal once, as `report`, and the engine writes `line` to the console
// once. Nothing of the page is changed by it. A test that shoots asks the
// guard for exactly these, one of each for each picture, with takeViolations
// of the fixtures.
export const SHOT_REFUSAL = {
  report: "style-src-elem inline",
  line: "Refused to apply a stylesheet because its hash, its nonce, or 'unsafe-inline' does not appear in the style-src directive of the Content Security Policy.",
} as const;
