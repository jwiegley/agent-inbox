// The page's own face in a browser (the Agenda look's plan, stage 1): the
// gateway serves the bundled font as a file of the build under the policy,
// the page waits for it before its first drawing, and a load is drawn whole
// in that face or whole in its fallback, with nothing moved afterwards. No
// rule of the page names the face yet (the look's tokens come in a later
// stage), so each test applies the one rule that will: it sets `--font-ui`
// on the root to the sheet's own `--face-ui`, from before the page's first
// script, through the CSSOM, which the policy admits. Everything else is the
// page as it is built: the sheet's faces, the wait at the start, the root's
// mark, the gateway's answer.
//
// What is drawn is told by measuring: every digit of the bundled face is 0.6
// em wide, and no local face's is (Helvetica Neue's is 0.556 em), so a line
// of ten zeros is 6 em wide in the bundled face alone.
import type { BrowserContext, Page, Response } from "@playwright/test";
import { expect, paced, test } from "./fixtures";

// The family and the face's request, as styles/fonts.css and the build have them.
const FAMILY = "Inbox Sans";
const FONT_PATH = /^\/assets\/inbox-sans-[A-Za-z0-9_-]+\.woff2$/;
// Ten zeros in the bundled face, in em, and how near a measure must be to count as it.
const TEN_ZEROS_EM = 6;
const NEAR = 0.02;

interface Box { what: string; x: number; y: number; width: number; height: number }

// Before any script of the page: the test's one rule, on the root as soon as there is one.
async function withTheLooksRule(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const apply = (): boolean => {
      const root = document.documentElement;
      if (root === null) return false;
      root.style.setProperty("--font-ui", "var(--face-ui)");
      return true;
    };
    if (!apply()) {
      const seen = new MutationObserver(() => {
        if (apply()) seen.disconnect();
      });
      seen.observe(document, { childList: true });
    }
  });
}

// Where every element of the app that is drawn stands now, to a hundredth of a pixel.
function boxes(page: Page): Promise<Box[]> {
  return page.evaluate(() => {
    const round = (value: number): number => Math.round(value * 100) / 100;
    const out: { what: string; x: number; y: number; width: number; height: number }[] = [];
    for (const element of document.querySelectorAll("#app *")) {
      const box = element.getBoundingClientRect();
      if (box.width === 0 && box.height === 0) continue;
      out.push({ what: element.tagName.toLowerCase() + "." + String(element.getAttribute("class") ?? "") + "#" + String(element.getAttribute("data-testid") ?? ""),
        x: round(box.x), y: round(box.y), width: round(box.width), height: round(box.height) });
    }
    return out;
  });
}

// The width, in em, of ten zeros set as the page's own text: a new line of the app's root, measured and taken away.
function tenZeros(page: Page): Promise<number> {
  return page.evaluate(() => {
    const probe = document.createElement("span");
    probe.textContent = "0000000000";
    probe.setAttribute("aria-hidden", "true");
    (document.getElementById("app") ?? document.body).append(probe);
    const em = probe.getBoundingClientRect().width / parseFloat(getComputedStyle(probe).fontSize);
    probe.remove();
    return em;
  });
}

// The width, in em, of ten letters m set as the page's own text at each of three weights. The bundled file is one
// variable face, so a weight between two others is drawn between them; a family of separate faces has no 600, and
// draws it as its 700.
function tenLettersByWeight(page: Page): Promise<number[]> {
  return page.evaluate(() => [400, 600, 700].map((weight) => {
    const probe = document.createElement("span");
    probe.textContent = "mmmmmmmmmm";
    probe.setAttribute("aria-hidden", "true");
    probe.style.setProperty("font-weight", String(weight));
    (document.getElementById("app") ?? document.body).append(probe);
    const em = probe.getBoundingClientRect().width / parseFloat(getComputedStyle(probe).fontSize);
    probe.remove();
    return em;
  }));
}

// What the page knows of the bundled face: the root's mark, the first family its text is asked in (an engine writes
// the name with quotes or without), and the face's own status.
function face(page: Page, family: string): Promise<{ mark: string | null; asked: string; status: string[]; checked: boolean }> {
  return page.evaluate((name) => ({
    mark: document.documentElement.getAttribute("data-faces"),
    asked: (getComputedStyle(document.getElementById("app") ?? document.body).fontFamily.split(",")[0] ?? "").replace(/["']/g, "").trim(),
    status: [...document.fonts].filter((one) => one.family.replace(/["']/g, "") === name).map((one) => one.status),
    checked: document.fonts.check('1rem "' + name + '"'),
  }), family);
}

// The layout shifts the engine itself reported since the page began, where it reports them (Chromium); null elsewhere.
function shifts(page: Page): Promise<number | null> {
  return page.evaluate(() => new Promise<number | null>((resolve) => {
    if (!(PerformanceObserver.supportedEntryTypes ?? []).includes("layout-shift")) {
      resolve(null);
      return;
    }
    let sum = 0;
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) sum += Number(Reflect.get(entry, "value") ?? 0);
    });
    observer.observe({ type: "layout-shift", buffered: true });
    // The buffered entries come in a task of their own.
    setTimeout(() => {
      observer.disconnect();
      resolve(sum);
    }, 100);
  }));
}

test("theBundledFaceIsServedUnderThePolicyAndThePageIsDrawnInItFromItsFirstFrame", async ({ fresh, browserName }) => {
  await withTheLooksRule(fresh);
  const page = await fresh.newPage();
  const fonts: Response[] = [];
  page.on("response", (response) => {
    if (FONT_PATH.test(new URL(response.url()).pathname)) fonts.push(response);
  });
  await paced(page);
  await page.goto("/");
  await expect(page.getByTestId("unpaired")).toBeVisible();
  const first = await boxes(page);

  // The file: one request, a file of the build, of the font's type, kept for good, under the policy that names fonts.
  expect(fonts).toHaveLength(1);
  const served = fonts[0];
  if (served === undefined) throw new Error("no font was asked for");
  const headers = served.headers();
  expect([served.status(), headers["content-type"], headers["cache-control"]]).toEqual([200, "font/woff2", "public, max-age=31536000, immutable"]);
  expect(headers["content-security-policy"]).toContain("font-src 'self'");
  const listed: unknown = await (await page.request.get("/build.json")).json();
  expect(Reflect.get(Object(listed), "files")).toContain(new URL(served.url()).pathname);
  expect((await served.body()).subarray(0, 4).toString("latin1")).toBe("wOF2");

  // The page: marked, its face loaded, and its text drawn in it.
  const known = await face(page, FAMILY);
  expect(known.mark).toBe("bundled");
  expect(known.asked).toBe(FAMILY);
  expect(known.status).toEqual(["loaded"]);
  expect(known.checked).toBe(true);
  expect(Math.abs(await tenZeros(page) - TEN_ZEROS_EM)).toBeLessThan(NEAR);
  // And the one file answers for every weight: 600 is drawn wider than 400 and narrower than 700.
  const [regular, semibold, bold] = await tenLettersByWeight(page);
  expect(semibold).toBeGreaterThan(Number(regular) + NEAR);
  expect(bold).toBeGreaterThan(Number(semibold) + NEAR);

  // Nothing moved after the first drawing: every box stands where it stood, and the engine reported no shift.
  await page.waitForTimeout(1_500);
  expect(await boxes(page)).toEqual(first);
  const reported = await shifts(page);
  if (browserName === "chromium") expect(reported).toBe(0);
});

test("aFaceThatComesLateIsNotDrawnOnThatLoadAndNothingMovesWhenItComes", async ({ fresh, browserName }) => {
  await withTheLooksRule(fresh);
  const page = await fresh.newPage();
  // The font is held back until the test has seen the page drawn without it.
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => { release = resolve; });
  let asked = 0;
  await page.route((url) => FONT_PATH.test(url.pathname), async (route) => {
    asked += 1;
    await held;
    await route.continue();
  });
  await paced(page);
  // The window's `load` waits for a font that is on its way, so the test goes on from the document's arrival.
  await page.goto("/", { waitUntil: "commit" });
  await expect(page.getByTestId("unpaired")).toBeVisible();
  expect(asked).toBe(1);                                                              // asked for at the start, and not waited on past the cap

  // Drawn whole in the fallback: no mark, the family not asked for, the digits not the bundled face's. The face
  // itself is still on its way; WebKit has by now given it up for this page, as it does an `optional` face that
  // has not come 100 ms after it was asked for, which is a shorter wait than the page's own.
  const before = await face(page, FAMILY);
  expect(before.mark).toBeNull();
  expect(before.asked).toBe(FAMILY + " Fallback");
  expect(before.status).toEqual([browserName === "webkit" ? "error" : "loading"]);
  const zeros = await tenZeros(page);
  expect(Math.abs(zeros - TEN_ZEROS_EM)).toBeGreaterThan(0.1);
  const [regular, semibold, bold] = await tenLettersByWeight(page);                    // the fallback's two local faces: 600 is its 700
  expect(semibold).toBeGreaterThan(Number(regular) + NEAR);
  expect(bold).toBe(semibold);
  const first = await boxes(page);

  // The face arrives. Chromium takes it, and it is loaded; WebKit gave it up before, and Firefox gives it up as
  // it comes, an `optional` face that came after the engine's own short wait (seen in Playwright's Firefox,
  // 2026-12-02). In each it is used by nothing: the mark is not set, the boxes stand, and a line set after it
  // came is the fallback's too.
  const arrived = page.waitForResponse((response) => FONT_PATH.test(new URL(response.url()).pathname));
  release();
  expect(await (await arrived).finished()).toBeNull();
  await page.waitForTimeout(1_000);
  const after = await face(page, FAMILY);
  expect(after.status).toEqual([browserName === "chromium" ? "loaded" : "error"]);
  expect(after.mark).toBeNull();
  expect(await boxes(page)).toEqual(first);
  expect(await tenZeros(page)).toBe(zeros);
  const reported = await shifts(page);
  if (browserName === "chromium") expect(reported).toBe(0);
});
