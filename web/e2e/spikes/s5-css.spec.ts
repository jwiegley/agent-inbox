// Spike S5: what Playwright's WebKit and Chromium take of the CSS the look
// layer rests on. Every page here is a document this file wrote and gave to
// page.setContent: a test page, not the client, with no gateway and no file of
// src. A failure is the spike's finding (the form of tokens.css turns on it),
// not a test to mend. scripts/engines.sh runs it.
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

const SHEET =
  ":root { color-scheme: light dark;" +
  " --bg: light-dark(rgb(245 241 232), rgb(10 11 14));" +
  " --line: light-dark(rgb(216 205 183), rgb(246 181 69 / 0.22));" +
  " --danger: light-dark(rgb(165 31 48), rgb(255 102 115));" +
  " --scrim: rgb(0 0 0 / 0.45) }" +
  ' :root[data-theme="light"] { color-scheme: light }' +
  ' :root[data-theme="dark"] { color-scheme: dark }' +
  " body { background-color: var(--bg) }" +
  " #mix { background-color: color-mix(in srgb, var(--danger) 12%, var(--bg)) }" +
  " #glow { text-shadow: 0 0 0.625rem light-dark(transparent, rgb(246 181 69)) }" +
  " #tall { height: 100dvh }" +
  " dialog::backdrop { background-color: var(--scrim) }";

const LIGHT_BG = "rgb(245, 241, 232)";
const DARK_BG = "rgb(10, 11, 14)";

// A test's page: the sheet, then the test's own rules, then its own elements.
async function open(page: Page, rules: string, body: string): Promise<void> {
  await page.setContent(
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>S5</title><style>' +
      SHEET + " " + rules + "</style></head><body>" + body + "</body></html>",
  );
}

async function computed(page: Page, selector: string, property: string): Promise<string> {
  return page.evaluate(
    ([sel, prop]) => {
      const element = document.querySelector(sel);
      if (element === null) throw new Error("no element " + sel);
      return getComputedStyle(element).getPropertyValue(prop);
    },
    [selector, property] as const,
  );
}

function bodyBackground(page: Page): Promise<string> {
  return computed(page, "body", "background-color");
}

async function setTheme(page: Page, theme: "light" | "dark" | null): Promise<void> {
  await page.evaluate((value) => {
    if (value === null) document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", value);
  }, theme);
}

// A computed colour in one of the three forms an engine writes. The channels
// are on the scale 0 to 255 whichever form held them.
type Colour = { form: "rgb" | "rgba" | "color(srgb)"; r: number; g: number; b: number; a: number };

const COLOUR = /rgba?\([^)]*\)|color\(srgb [^)]*\)/;

function parseColour(text: string): Colour {
  const numbers = (inner: string): number[] => inner.split(/[\s,/]+/).filter((part) => part !== "").map(Number);
  const legacy = /^(rgba?)\(([^)]*)\)$/.exec(text);
  const modern = /^color\(srgb ([^)]*)\)$/.exec(text);
  let colour: Colour | null = null;
  if (legacy !== null) {
    const [r, g, b, a] = numbers(legacy[2] ?? "");
    if (r !== undefined && g !== undefined && b !== undefined)
      colour = { form: legacy[1] === "rgba" ? "rgba" : "rgb", r, g, b, a: a ?? 1 };
  } else if (modern !== null) {
    const [r, g, b, a] = numbers(modern[1] ?? "");
    if (r !== undefined && g !== undefined && b !== undefined)
      colour = { form: "color(srgb)", r: r * 255, g: g * 255, b: b * 255, a: a ?? 1 };
  }
  if (colour === null || [colour.r, colour.g, colour.b, colour.a].some((n) => Number.isNaN(n)))
    throw new Error("not a colour this spike reads: " + text);
  return colour;
}

function rounded(colour: Colour): [number, number, number] {
  return [Math.round(colour.r), Math.round(colour.g), Math.round(colour.b)];
}

// The colour inside a computed text-shadow, wherever the engine put it.
function shadowColour(shadow: string): string {
  const found = COLOUR.exec(shadow);
  if (found === null) throw new Error("no colour in the shadow: " + shadow);
  return found[0];
}

test("lightDarkFollowsTheSystemScheme", async ({ page, browser, browserName }) => {
  test.info().annotations.push({ type: "engine", description: browserName + " " + browser.version() });
  await open(page, "", "");
  expect(await page.evaluate(() => CSS.supports("color", "light-dark(red, blue)"))).toBe(true);
  await page.emulateMedia({ colorScheme: "dark" });
  expect(await bodyBackground(page)).toBe(DARK_BG);
  await page.emulateMedia({ colorScheme: "light" });
  expect(await bodyBackground(page)).toBe(LIGHT_BG);
});

test("theAttributeOverridesTheSystem", async ({ page }) => {
  await open(page, "", "");
  await page.emulateMedia({ colorScheme: "dark" });
  await setTheme(page, "light");
  expect(await bodyBackground(page)).toBe(LIGHT_BG);
  await setTheme(page, null);
  expect(await bodyBackground(page)).toBe(DARK_BG);
  await page.emulateMedia({ colorScheme: "light" });
  await setTheme(page, "dark");
  expect(await bodyBackground(page)).toBe(DARK_BG);
  await setTheme(page, null);
  expect(await bodyBackground(page)).toBe(LIGHT_BG);
});

test("aTranslucentColourAndAMixCompute", async ({ page }) => {
  await open(page, "#edge { border: 1px solid var(--line) }", '<div id="edge"></div><div id="mix"></div>');
  await page.emulateMedia({ colorScheme: "dark" });
  const edge = parseColour(await computed(page, "#edge", "border-top-color"));
  expect(rounded(edge)).toEqual([246, 181, 69]);
  expect(edge.a).toBeCloseTo(0.22, 5);
  const written = await computed(page, "#mix", "background-color");
  const mix = parseColour(written);
  test.info().annotations.push({ type: "mixed colour", description: mix.form + ": " + written });
  expect(mix.a).toBe(1);
  expect(rounded(mix)).not.toEqual([255, 102, 115]);
  expect(rounded(mix)).not.toEqual([10, 11, 14]);
});

test("theGlowIsNothingInLight", async ({ page }) => {
  await open(page, "", '<p id="glow">S5</p>');
  await page.emulateMedia({ colorScheme: "light" });
  expect(parseColour(shadowColour(await computed(page, "#glow", "text-shadow"))).a).toBe(0);
  await page.emulateMedia({ colorScheme: "dark" });
  expect(shadowColour(await computed(page, "#glow", "text-shadow"))).toBe("rgb(246, 181, 69)");
});

test("aCustomPropertyIsNotResolvedButABackgroundIs", async ({ page }) => {
  await open(page, ":root { background-color: var(--bg) }", "");
  expect(await computed(page, ":root", "--bg")).toContain("light-dark(");
  expect(await computed(page, ":root", "background-color")).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
});

test("aModalDialogsBackdropReadsTheRootsToken", async ({ page }) => {
  await open(page, "", '<dialog id="sheet"><p>S5</p></dialog>');
  const backdrop = await page.evaluate(() => {
    const dialog = document.querySelector("dialog");
    if (dialog === null) throw new Error("no dialog");
    dialog.showModal();
    return getComputedStyle(dialog, "::backdrop").backgroundColor;
  });
  expect(backdrop).toBe("rgba(0, 0, 0, 0.45)");
});

test("theDynamicViewportUnitIsTaken", async ({ page }) => {
  await open(page, "", '<div id="tall"></div>');
  const sizes = await page.evaluate(() => {
    const tall = document.querySelector("#tall");
    if (tall === null) throw new Error("no element #tall");
    return { height: tall.getBoundingClientRect().height, inner: window.innerHeight };
  });
  expect(sizes.height).toBe(sizes.inner);
  expect(await page.evaluate(() => CSS.supports("padding-bottom", "env(safe-area-inset-bottom)"))).toBe(true);
  expect(await page.evaluate(() => CSS.supports("overscroll-behavior", "contain"))).toBe(true);
});
