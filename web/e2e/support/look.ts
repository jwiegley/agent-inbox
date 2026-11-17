// The look's shared browser assertions (the look-and-feel addendum, 10.1 and
// 10.2): what only a browser can say of a page of the look, as helpers that a
// spec calls on the gallery and on the app's own screens. Each takes the page
// as it stands and reads it; none knows which page it is given. What a helper
// runs in the page is a plain function of this file given to page.evaluate,
// which has nothing of Node and nothing of src in it.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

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

// The floors (10.1): text against what it is drawn on, and a control's boundary against what lies outside it.
const TEXT_FLOOR = 4.5;
const BOUNDARY_FLOOR = 3;

// The hostile fixture: a session's text written as markup, a script, a frame
// and a link that runs code. It is the gallery's own (e2e/gallery/states.tsx),
// letter for letter, and wherever a page shows it, it is text.
export const HOSTILE = "<img src=x onerror=alert(1)><script>alert(2)</script><iframe src=//x></iframe> [x](javascript:alert(3))";

// What a link that leaves the origin must carry.
const OUTWARD_REL = "noopener noreferrer";
const OUTWARD_TARGET = "_blank";

export interface Contrast { measured: number; failures: { what: string; ratio: number; floor: number }[] }

// In the page: every text and every boundary of the page measured, in one
// pass with no await in it, since a redraw between two steps would leave a
// box that is no longer there.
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
// whose edge is its group's and is measured there. An element that draws
// neither a border nor a background (a quiet button, a row's control) has no
// boundary: the look gives it none, and nothing of it is measured.
//
// A background is an element's background colour and, over it, a background
// image that is a linear gradient of one colour. A colour is read in the
// three forms the engines write one: rgb(), rgba() and color(srgb).
function measure(p: { text: readonly string[]; boundary: readonly string[]; textFloor: number; boundaryFloor: number }): Contrast {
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

  const result: Contrast = { measured: 0, failures: [] };
  const note = (element: Element, measured: number, floor: number): void => {
    result.measured += 1;
    if (!(measured >= floor)) result.failures.push({ what: named(element), ratio: Math.round(measured * 100) / 100, floor });
  };

  for (const element of document.querySelectorAll(p.text.join(", "))) {
    if (!seen(element) || faded(element) || words(element) === "") continue;
    const stack = stackOf(element, true);
    note(element, ratio(over(parse(getComputedStyle(element).color), stack), stack), p.textFloor);
  }
  const bounded = new Set(document.querySelectorAll(p.boundary.join(", ")));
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
    note(element, ratio(laid(element, outside), outside), p.boundaryFloor);
  }
  return result;
}

// The contrast of the page as it stands (10.1): every text against 4.5 and
// every boundary against 3, by `measure` above. `measured` is how many
// elements were held to a floor; a failure names its element by its test id
// or its class and the first 40 characters of its text.
export async function contrast(page: Page): Promise<Contrast> {
  return page.evaluate(measure, { text: TEXT_SELECTORS, boundary: BOUNDARY_SELECTORS, textFloor: TEXT_FLOOR, boundaryFloor: BOUNDARY_FLOOR });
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
