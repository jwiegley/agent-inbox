// The gallery in both engines (the look-and-feel addendum, 10.1 and 10.2; the
// look plan's Review Focus 1 to 3): every state of every component of the
// look, drawn by the app's own components and sheets, measured where only a
// browser can measure it. Text and boundaries meet their floors in both
// themes; a pressed button with no border is held by the ring inside its
// edge, and fails with a ring under the floor; no state is told by colour
// alone; every icon is inside its box; a label wraps and nothing is cut; two
// options side by side follow the window's width; every control is 44 by 44;
// the phone's keyboard hides the bar and keeps the field in view; a sheet
// rides the foot on a phone and is centred from 700; only a pane scrolls; a
// field keeps its focus through a redraw beside it; hostile text stays text;
// for a reader who asked for less motion nothing moves; and a row under a
// pointer that hovers takes no fill on its control, the fill being the
// selected row's.
//
// The gallery is a page of the tests' own, handed to the browser under the
// gateway's own origin and headers (e2e/support/gallery.ts). A test learns the
// states from the page's index and imports nothing of the gallery or of src;
// what it runs in the page is a plain function given to page.evaluate. Each
// test stands alone.
import type { Page } from "@playwright/test";
import { expect, takeViolations, test } from "./fixtures";
import type { Guard } from "./fixtures";
import { GALLERY_PATH, galleryStates, openGallery } from "./support/gallery";
import { BOUNDARY_FLOOR, contrast, focusKept, HOSTILE, leastTarget, literal, ratioOf, setTheme, SHOT_REFUSAL } from "./support/look";
import type { Contrast } from "./support/look";
import { readPng, rgbOf } from "./support/pixels";

const CLEAN: Guard = { violations: [], foreign: [], errors: [], console: [] };

const THEMES = ["light", "dark"] as const;

// The icons of the addendum's section 9, in its order.
const ICONS: readonly string[] = [
  "mark", "nav-inbox", "nav-history", "nav-fleet", "nav-health", "nav-settings",
  "kind-poll", "kind-yesno", "kind-chat", "kind-notice", "kind-survey",
  "reply", "chat", "pane", "undo", "copy", "filter", "search", "more", "back", "up", "down", "disclose", "send", "close", "add", "check",
  "clock", "offline", "update", "alarm", "sort", "inspector", "window", "key", "sidebar",
];
// The side of an icon in CSS pixels, by its class; half its stroke of 1.75; and the side of its grid.
const ICON_SIDES: Readonly<Record<string, number>> = { "icon": 20, "icon icon--tag": 16, "icon icon--nav": 24 };
const HALF_STROKE = 0.875;
const GRID = 24;

// What a test plants on the window before the page's own code runs, so that
// an alert of the hostile text, had one run, would be found there.
const MARK = "inboxGalleryMark";

function phone(project: string): boolean {
  return project.endsWith("phone");
}

// The selector of what `rest` selects inside the section of the state `id`.
function inState(id: string, rest: string): string {
  return '[data-state="' + id + '"] ' + rest;
}

// The computed value of `property` for the one element that `selector` selects.
async function computed(page: Page, selector: string, property: string): Promise<string> {
  const found = page.locator(selector);
  await expect(found, selector).toHaveCount(1);
  return found.evaluate((element, name) => getComputedStyle(element).getPropertyValue(name), property);
}

// The alpha of a computed colour, in any of the three forms an engine writes one.
function alpha(colour: string): number {
  const inner = /^(?:rgba?\(|color\(srgb )([^)]*)\)$/.exec(colour)?.[1];
  if (inner === undefined) throw new Error("not a colour this spec reads: " + colour);
  const parts = inner.split(/[\s,/]+/).filter((part) => part !== "").map(Number);
  if (parts.length < 3 || parts.length > 4 || parts.some((part) => Number.isNaN(part))) throw new Error("not a colour this spec reads: " + colour);
  return parts[3] ?? 1;
}

interface Box { top: number; bottom: number; left: number; right: number; width: number; height: number }

// In the page: the element's box.
function boxOf(element: Element): Box {
  const rect = element.getBoundingClientRect();
  return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
}

// In the page: where the document, the body and the window stand.
function pageScroll(): { document: number; body: number; scrolling: number; scrollHeight: number; innerHeight: number } {
  return {
    document: document.documentElement.scrollTop, body: document.body.scrollTop, scrolling: document.scrollingElement?.scrollTop ?? 0,
    scrollHeight: document.documentElement.scrollHeight, innerHeight: window.innerHeight,
  };
}

// In the page: how tall a button of one line is: its line with its own
// padding and border, and never under the least side of a control.
function oneLine(button: Element, least: number): number {
  const style = getComputedStyle(button);
  const px = (name: string): number => Number.parseFloat(style.getPropertyValue(name));
  return Math.max(least, px("line-height") + px("padding-top") + px("padding-bottom") + px("border-top-width") + px("border-bottom-width"));
}

// In the page: every visible control that is under `least` by `least`, as its
// tag, its class and its size; and how many controls were measured.
function smallControls(least: number): { measured: number; small: string[] } {
  const small: string[] = [];
  let measured = 0;
  for (const control of document.querySelectorAll("button, a, input, textarea, select")) {
    const rect = control.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0 || getComputedStyle(control).visibility !== "visible") continue;
    measured += 1;
    if (rect.width < least || rect.height < least)
      small.push(control.tagName.toLowerCase() + "." + (control.getAttribute("class") ?? "") + " " + String(rect.width) + " by " + String(rect.height));
  }
  return { measured, small };
}

interface Sizes { height: number; scrollWidth: number; clientWidth: number; scrollHeight: number; clientHeight: number; text: string }

// In the page: how tall the element is, what it holds against what it shows, and its text.
function sizes(element: Element): Sizes {
  return {
    height: element.getBoundingClientRect().height, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth,
    scrollHeight: element.scrollHeight, clientHeight: element.clientHeight, text: element.textContent ?? "",
  };
}

// The pointer over the middle of what `selector` selects, and the wheel turned by `dy` there.
async function wheelOver(page: Page, selector: string, dy: number): Promise<void> {
  const box = await page.locator(selector).boundingBox();
  if (box === null) throw new Error("no box for " + selector);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, dy);
}

test("theGalleryIsServedUnderTheGatewaysOwnPolicy", async ({ page, guard }) => {
  const served = (await page.request.get("/")).headers()["content-security-policy"];
  expect(served).toContain("require-trusted-types-for 'script'");
  const document = page.waitForResponse((response) => new URL(response.url()).pathname === GALLERY_PATH);
  await openGallery(page);
  // The gallery's document came with the policy that the page itself has, letter for letter.
  expect((await document).headers()["content-security-policy"]).toBe(served);
  // One section for each state that is no page, in the index's order; a page is drawn alone.
  const states = await galleryStates(page);
  expect(new Set(states.map((state) => state.id)).size).toBe(states.length);
  expect(states.filter((state) => state.page).length).toBeGreaterThan(0);
  const sections = await page.locator("main > section").evaluateAll((all) => all.map((section) => [section.getAttribute("data-state"), section.getAttribute("data-component")]));
  expect(sections).toEqual(states.filter((state) => !state.page).map((state) => [state.id, state.component]));
  expect(sections.length).toBeGreaterThan(0);
  expect(guard).toEqual(CLEAN);
});

test("everyStateOfEveryComponentMeetsTheFloorsInBothThemes", async ({ page }, info) => {
  await openGallery(page);
  const states = await galleryStates(page);
  for (const theme of THEMES) {
    await setTheme(page, theme);
    const whole = await contrast(page);
    expect(whole.failures, theme + ": the gallery whole").toEqual([]);
    expect(whole.measured, theme + ": the gallery whole").toBeGreaterThanOrEqual(150);
  }
  // Under a pointer that hovers, a risky button deepens its tint under its own text (4.1): the pair is measured there too.
  if (!phone(info.project.name)) {
    const risky = inState("button-danger", "button");
    for (const theme of THEMES) {
      await setTheme(page, theme);
      await page.mouse.move(0, 0);
      const rest = await computed(page, risky, "background-color");
      await page.locator(risky).hover();
      expect(await computed(page, risky, "background-color"), theme + ": the tint under the pointer").not.toBe(rest);
      expect((await contrast(page)).failures, theme + ": a risky button under the pointer").toEqual([]);
    }
  }
  for (const state of states.filter((one) => one.page)) {
    await openGallery(page, { state: state.id });
    for (const theme of THEMES) {
      await setTheme(page, theme);
      const alone = await contrast(page);
      expect(alone.failures, theme + ": " + state.id).toEqual([]);
      expect(alone.measured, theme + ": " + state.id).toBeGreaterThan(0);
    }
  }
});

// A boundary that draws no border is held by its fill; one that draws a ring
// inside its own edge is held by that ring, laid over its fill (look.ts,
// `measure`): of the look's controls the quiet button that is pressed, which
// is the inspector's own while the inspector is shown. That the ring as the
// look draws it meets the floor is held above, with every state. Here the
// reading is shown to be the ring's, and to fail where the ring is under the
// floor. The one button is drawn alone and read four times: as the look draws
// it; with its ring in the faint line's colour, which no control ends at;
// with its ring in the soft fill's own colour, the fill it is laid over;
// and as the look draws it again. The second and the third are under a
// boundary's floor, each by a ratio of its own, since it is the ring that is
// read (measured on 2026-11-24, the same in both engines: 1.4 and 1.2 light,
// where a ring of the fill's colour is the fill alone, and 2.09 and 1.72
// dark); the first and the last meet it. The ring's colour is changed by the
// test's own write of the ring's token on that one element, by the CSSOM,
// which the policy admits and the guard holds to: the app makes no such write.
test("aPressedButtonWithNoBorderIsHeldByItsRingAndARingUnderTheFloorFails", async ({ page }) => {
  await openGallery(page, { state: "button-pressed-quiet" });
  const button = inState("button-pressed-quiet", "button");
  // The ring's token on the button alone: another token's value, or the sheet's own again.
  const ringIn = (token: string | null): Promise<void> => page.locator(button).evaluate((element, value) => {
    if (!(element instanceof HTMLElement)) throw new Error("the button has no style of its own");
    if (value === null) element.style.removeProperty("--line-strong");
    else element.style.setProperty("--line-strong", "var(" + value + ")");
  }, token);
  // The one failure of a reading that has one, which is the button's.
  const failed = (read: Contrast, what: string): number => {
    expect(read.measured, what).toBe(1);
    expect(read.failures, what).toEqual([{ what: "btn btn--icon btn--quiet: ", ratio: expect.any(Number), floor: BOUNDARY_FLOOR }]);
    const ratio = read.failures[0]?.ratio ?? Number.NaN;
    expect(ratio, what).toBeLessThan(BOUNDARY_FLOOR);
    return ratio;
  };
  for (const theme of THEMES) {
    await setTheme(page, theme);
    // What makes the button this case: no border is drawn, and it has a fill and a ring inside its edge.
    expect(alpha(await computed(page, button, "border-top-color")), theme + ": no border is drawn").toBe(0);
    expect(alpha(await computed(page, button, "background-color")), theme + ": it has a fill").toBeGreaterThan(0);
    expect(await computed(page, button, "box-shadow"), theme + ": and a ring inside its edge").toContain("inset");
    const drawn = await computed(page, button, "box-shadow");
    expect(await contrast(page), theme + ": as the look draws it").toEqual({ measured: 1, failures: [] });
    await ringIn("--line");
    expect(await computed(page, button, "box-shadow"), theme + ": the ring is the faint line's").not.toBe(drawn);
    const faint = failed(await contrast(page), theme + ": a ring in the faint line's colour");
    await ringIn("--accent-soft");
    const soft = failed(await contrast(page), theme + ": a ring in the soft fill's colour");
    expect(faint, theme + ": the two rings are read apart").not.toBe(soft);
    await ringIn(null);
    expect(await computed(page, button, "box-shadow"), theme + ": the ring is the look's again").toBe(drawn);
    expect(await contrast(page), theme + ": as the look draws it, again").toEqual({ measured: 1, failures: [] });
  }
});

test("noStateIsColourAlone", async ({ page }) => {
  await openGallery(page);
  const differs = async (property: string, one: string, other: string): Promise<void> => {
    expect(await computed(page, one, property), property + " of " + one).not.toBe(await computed(page, other, property));
  };
  await differs("box-shadow", inState("button-pressed", "button"), inState("button-rest", "button"));
  await differs("font-weight", inState("seg-three", '[data-testid="theme-dark"][aria-pressed="true"]'), inState("seg-three", '[data-testid="theme-light"][aria-pressed="false"]'));
  expect(alpha(await computed(page, inState("tag-dots", '[data-dot="idle"] .tag-dot'), "background-color")))
    .not.toBe(alpha(await computed(page, inState("tag-dots", '[data-dot="running"] .tag-dot'), "background-color")));
  expect(alpha(await computed(page, inState("freshness-offline", ".freshness-dot"), "background-color")))
    .not.toBe(alpha(await computed(page, inState("freshness-live", ".freshness-dot"), "background-color")));
  // A blocking row's bar is drawn inside its edge since J91 (base.css, `.row[data-run="blocking"]`): a shadow that takes no room, where it was a border.
  await differs("box-shadow", inState("row-blocking", ".row"), inState("row-rest", ".row"));
  await differs("opacity", inState("table-sorted", 'th[aria-sort="ascending"] .icon'), inState("table-sorted", 'th[aria-sort="none"]:nth-of-type(3) .icon'));

  // A disabled button says so by its property, and its reason stands under it in words.
  const disabled = page.locator(inState("button-disabled-with-reason", "button"));
  await expect(disabled).toBeDisabled();
  expect(await disabled.evaluate((button) => button instanceof HTMLButtonElement && button.disabled)).toBe(true);
  const reason = page.locator("#" + String(await disabled.getAttribute("aria-describedby")));
  expect(((await reason.textContent()) ?? "").trim().length).toBeGreaterThan(0);
  await expect(reason).toBeVisible();
  expect((await reason.evaluate(boxOf)).top).toBeGreaterThanOrEqual((await disabled.evaluate(boxOf)).bottom);

  // The selected row, against a row at rest: the bar at its start, besides its ground.
  await differs("box-shadow", inState("row-selected", ".row"), inState("row-rest", ".row"));

  // The current entry of the navigation, against its neighbour: its sign besides the fill is its weight (the Agenda look has no ring on it).
  await openGallery(page, { state: "nav-current-stream" });
  await differs("font-weight", '[data-testid="nav-stream"][aria-current="page"]', '[data-testid="nav-history"]:not([aria-current])');
});

test("everyIconIsDrawnInsideItsBox", async ({ page }) => {
  await openGallery(page, { state: "icon-all" });
  const drawn = await page.locator(inState("icon-all", "svg")).evaluateAll((all) => all.map((svg) => {
    // The box of what the icon draws, on its grid: every shape's own box, none of them moved.
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const shape of svg.children) {
      if (!(shape instanceof SVGGraphicsElement)) throw new Error("an icon holds what is no shape");
      const box = shape.getBBox();
      left = Math.min(left, box.x);
      top = Math.min(top, box.y);
      right = Math.max(right, box.x + box.width);
      bottom = Math.max(bottom, box.y + box.height);
    }
    const style = getComputedStyle(svg);
    const rect = svg.getBoundingClientRect();
    return {
      name: svg.getAttribute("data-icon") ?? "", classes: svg.getAttribute("class") ?? "", viewBox: svg.getAttribute("viewBox"),
      left, top, right, bottom, stroke: style.stroke,
      holder: svg.parentElement === null ? "" : getComputedStyle(svg.parentElement).color, width: rect.width, height: rect.height,
    };
  }));
  // The 36 names are all there, each at its three sizes.
  expect([...new Set(drawn.map((icon) => icon.name))]).toEqual(ICONS);
  expect(ICONS).toHaveLength(36);
  expect(drawn.map((icon) => icon.name + " " + icon.classes)).toEqual(ICONS.flatMap((name) => [name + " icon icon--tag", name + " icon", name + " icon icon--nav"]));
  for (const icon of drawn) {
    const which = icon.name + " (" + icon.classes + ")";
    expect(icon.viewBox, which).toBe("0 0 24 24");
    // What it draws, widened by half its stroke on each side, lies within its grid.
    expect(icon.left - HALF_STROKE, which + " left").toBeGreaterThanOrEqual(0);
    expect(icon.top - HALF_STROKE, which + " top").toBeGreaterThanOrEqual(0);
    expect(icon.right + HALF_STROKE, which + " right").toBeLessThanOrEqual(GRID);
    expect(icon.bottom + HALF_STROKE, which + " bottom").toBeLessThanOrEqual(GRID);
    // It is stroked in the colour of what holds it.
    expect(icon.stroke, which + " stroke").toBe(icon.holder);
    expect([icon.width, icon.height], which + " size").toEqual([ICON_SIDES[icon.classes], ICON_SIDES[icon.classes]]);
  }
});

test("aLabelWrapsAndNothingIsCut", async ({ page }) => {
  await openGallery(page);
  const TARGET = await leastTarget(page);
  // A label of 160 characters in a place 16rem wide: the button grows, and nothing of it is off its side.
  const long = await page.locator(inState("button-long-label", "button")).evaluate(sizes);
  expect(long.text).toHaveLength(160);
  expect(long.height).toBeGreaterThan(TARGET);
  expect(long.scrollWidth).toBeLessThanOrEqual(long.clientWidth);
  // The command of a risky item: both its ends, and no part of it scrolled out of its box.
  const command = await page.locator(inState("panel-risky", ".panel-command")).evaluate(sizes);
  expect(command.text.startsWith("[first]")).toBe(true);
  expect(command.text.endsWith("[last]")).toBe(true);
  expect(command.text).toHaveLength(400);
  expect(command.scrollHeight).toBe(command.clientHeight);
  expect(command.scrollWidth).toBeLessThanOrEqual(command.clientWidth);
  // The quick reply of the whole 40 characters shows them all.
  const chips: Sizes[] = [];
  for (const chip of await page.locator(inState("replies-row", ".chip")).all()) chips.push(await chip.evaluate(sizes));
  expect(chips).toHaveLength(8);
  const whole = chips.filter((chip) => chip.text.length === 40);
  expect(whole).toHaveLength(1);
  for (const chip of whole) expect(chip.scrollWidth).toBeLessThanOrEqual(chip.clientWidth);
  // It wraps, and is taller for it; each short reply beside it keeps a chip's own height, a button of one line's, and is not drawn as tall as it.
  const single = await page.locator(inState("replies-row", ".chip")).first().evaluate(oneLine, TARGET);
  for (const chip of whole) expect(chip.height).toBeGreaterThan(single + 1);
  const short = chips.filter((chip) => chip.text.length !== 40).map((chip) => chip.height);
  expect(short).toHaveLength(7);
  for (const height of short) { expect(height).toBeCloseTo(single, 1); expect(height).toBeGreaterThanOrEqual(TARGET); }
});

// Two options stand one under another, each a ruled line as wide as the
// panel (the Agenda look's stage 5; they stood side by side before it, and
// core still says `sideBySide` of them), so a label that has one line in a
// wide window has more in a narrow one, and the button with it. A window's
// width changes under a page that stays: a phone is turned, a window is
// dragged. The options are laid out for the width they have now, each time,
// and never keep the height of the width they were first drawn at.
test("aPairOfOptionsFollowsTheWindowsWidth", async ({ page }) => {
  const whole = page.viewportSize();
  if (whole === null) throw new Error("the project gives no viewport");
  await openGallery(page);
  const TARGET = await leastTarget(page);
  const options = page.locator('.panel-options[data-style="sideBySide"]');
  // A button of one line there: a control's least height where the pointer is a finger's, and its line with its own padding where it is fine.
  const single = await options.first().locator(".btn").first().evaluate(oneLine, TARGET);
  const laid = (): Promise<{ rows: number[]; buttons: number[]; spilt: number[] }> => options.evaluateAll((all) => {
    const buttons = all.flatMap((one) => [...one.querySelectorAll(".btn")]);
    return {
      rows: all.map((one) => one.getBoundingClientRect().height), buttons: buttons.map((button) => button.getBoundingClientRect().height),
      // How much more a button holds than it shows, down: none where its label is inside it.
      spilt: buttons.map((button) => button.scrollHeight - button.clientHeight),
    };
  });
  try {
    // The narrow window is narrower than a phone: an option has the panel's whole width now, and the gallery's longer label has one line at 390.
    for (const width of [1440, 200, 1440, 200]) {
      const at = "at " + String(width) + " wide";
      await page.setViewportSize({ width, height: whole.height });
      await expect.poll(() => page.evaluate(() => window.innerWidth), at).toBe(width);
      const found = await laid();
      expect(found.buttons, at).toHaveLength(4);
      expect(found.spilt, at + ": no label is outside its button").toEqual([0, 0, 0, 0]);
      // Wide, each label is one line and each button as tall as a button of one line, never under a control's least height; narrow, the longer
      // label of each pair, its second, wraps and its button grows, and none is under a line.
      if (width === 1440) for (const height of found.buttons) { expect(height, at).toBeCloseTo(single, 1); expect(height, at).toBeGreaterThanOrEqual(TARGET); }
      else {
        for (const height of found.buttons) expect(height, at).toBeGreaterThanOrEqual(single - 0.05);
        for (const longer of [found.buttons[1], found.buttons[3]]) expect(longer, at + ": the longer label's button, of " + JSON.stringify(found.buttons)).toBeGreaterThan(single + 1);
      }
      // The two of a pair stand one under another with no gap: their box is as tall as the two and the rule over the first.
      const sums = [found.buttons.slice(0, 2), found.buttons.slice(2)].map((pair) => pair.reduce((sum, height) => sum + height, 0) + 1);
      expect(found.rows.map((row, index) => Math.abs(row - (sums[index] ?? 0)) < 0.05), at + ": " + JSON.stringify(found)).toEqual([true, true]);
    }
  } finally {
    await page.setViewportSize(whole);
  }
});

// The least side follows the pointer (--control-min): 44 where it is a finger's, 28 where it is fine.
test("everyControlIsAtLeastTheLeastSideForItsPointer", async ({ page }, info) => {
  await openGallery(page);
  const TARGET = await leastTarget(page);
  expect(TARGET, info.project.name).toBe(phone(info.project.name) ? 44 : 28);
  const states = await galleryStates(page);
  const whole = await page.evaluate(smallControls, TARGET);
  expect(whole.small, "the gallery whole").toEqual([]);
  expect(whole.measured).toBeGreaterThan(50);
  for (const state of states.filter((one) => one.page)) {
    await openGallery(page, { state: state.id });
    expect((await page.evaluate(smallControls, TARGET)).small, state.id).toEqual([]);
  }
});

test("aShrunkViewportWithAFieldFocusedHidesTheBarAndKeepsTheFieldInView", async ({ page }, info) => {
  test.skip(!phone(info.project.name), "a keyboard takes nothing of a rail: the rule is the phone's");
  const whole = page.viewportSize();
  if (whole === null) throw new Error("the project gives no viewport");
  expect(whole).toEqual({ width: 390, height: 844 });
  await openGallery(page, { state: "frame-with-field" });
  const root = page.locator("html");
  const nav = page.getByTestId("nav");
  const field = page.locator(".panel .field");
  const height = (): Promise<string> => root.evaluate((element) => getComputedStyle(element).getPropertyValue("--vvh").trim());

  // A field focused and nothing lost: a hardware keyboard, which hides nothing.
  await field.focus();
  await expect(field).toBeFocused();
  await page.waitForTimeout(900);          // past the last of the rule's own measurements, 800 ms after the focus
  await expect(root).not.toHaveAttribute("data-keyboard");
  await expect(nav).toBeVisible();
  expect(await height()).toBe("844px");

  // The viewport shrunk under the focused field, as a phone's keyboard shrinks it.
  await page.setViewportSize({ width: 390, height: 500 });
  await expect(root).toHaveAttribute("data-keyboard", "open");
  await expect.poll(height).toBe("500px");
  await expect(nav).toBeHidden();
  const box = await field.evaluate(boxOf);
  expect(box.top).toBeGreaterThanOrEqual(0);
  expect(box.bottom).toBeLessThanOrEqual(500);
  expect(box.height).toBeGreaterThanOrEqual(await leastTarget(page));
  expect((await page.evaluate(pageScroll)).scrolling).toBe(0);
  await expect(field).toBeFocused();

  // The focus taken away and the viewport set back: the root is whole again, and the bar is drawn.
  await field.blur();
  await page.setViewportSize(whole);
  await expect(root).not.toHaveAttribute("data-keyboard");
  await expect.poll(height).toBe("844px");
  await expect(nav).toBeVisible();
});

test("aSheetRidesTheFootOnAPhoneAndIsCentredFromSevenHundred", async ({ page }, info) => {
  await openGallery(page, { state: "sheet-foot" });
  const dialog = page.getByTestId("sheet");
  await expect(dialog).toBeVisible();
  const sheet = await dialog.evaluate((element) => {
    const rect = element.getBoundingClientRect(), style = getComputedStyle(element);
    return {
      top: rect.top, bottom: rect.bottom, left: rect.left, width: rect.width, height: rect.height,
      corners: [style.borderTopLeftRadius, style.borderTopRightRadius], backdrop: getComputedStyle(element, "::backdrop").backgroundColor,
      modal: element.matches(":modal"), innerWidth: window.innerWidth, innerHeight: window.innerHeight,
    };
  });
  expect(sheet.modal).toBe(true);
  expect(sheet.backdrop).toBe("rgba(0, 0, 0, 0.45)");
  if (phone(info.project.name)) {
    expect([sheet.innerWidth, sheet.innerHeight]).toEqual([390, 844]);
    // WebKit moves the sheet up by its height snapped to a whole pixel, so its foot is within half a pixel of the viewport's.
    expect(Math.abs(sheet.bottom - sheet.innerHeight)).toBeLessThanOrEqual(0.5);
    expect(sheet.height).toBeLessThanOrEqual(0.85 * sheet.innerHeight);
    expect([sheet.left, sheet.width]).toEqual([0, sheet.innerWidth]);
    // The top corners of a sheet at the foot: --r-4, which is 0.375rem in the Agenda look.
    expect(sheet.corners).toEqual(["6px", "6px"]);
  } else {
    expect([sheet.innerWidth, sheet.innerHeight]).toEqual([1440, 900]);
    expect(sheet.width).toBe(Math.min(560, 0.92 * sheet.innerWidth));
    expect(sheet.left + sheet.width / 2).toBe(sheet.innerWidth / 2);
    expect(sheet.top).toBe(0.12 * sheet.innerHeight);
  }

  // A sheet of sixty lines scrolls in itself, and the document under it does not.
  await openGallery(page, { state: "sheet-long" });
  await expect(dialog).toBeVisible();
  const before = await dialog.evaluate((element) => ({ scrollHeight: element.scrollHeight, clientHeight: element.clientHeight, scrollTop: element.scrollTop }));
  expect(before.scrollHeight).toBeGreaterThan(before.clientHeight);
  expect(before.scrollTop).toBe(0);
  await wheelOver(page, '[data-testid="sheet"]', 300);
  await expect.poll(() => dialog.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  expect(await page.evaluate(pageScroll)).toMatchObject({ document: 0, body: 0, scrolling: 0 });
});

test("onlyThePaneScrolls", async ({ page }) => {
  await openGallery(page, { state: "frame-one-pane" });
  const scroller = page.locator(".col .scroll");
  expect(await scroller.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  const still = await page.evaluate(pageScroll);
  expect(still.scrollHeight).toBe(still.innerHeight);
  await wheelOver(page, ".col .scroll", 300);
  await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  const after = await page.evaluate(pageScroll);
  expect(after).toEqual({ document: 0, body: 0, scrolling: 0, scrollHeight: after.innerHeight, innerHeight: still.innerHeight });

  // The pane's box scrolls both ways in itself, and hands neither scroll to the page.
  await openGallery(page, { state: "pane-at-foot" });
  const box = page.getByTestId("pane-scroll");
  const room = await box.evaluate((element) => ({ down: element.scrollHeight - element.clientHeight, across: element.scrollWidth - element.clientWidth }));
  expect(room.down).toBeGreaterThan(100);
  expect(room.across).toBeGreaterThan(100);
  expect(await box.evaluate((element) => {
    element.scrollTo(100, 100);
    return [element.scrollLeft, element.scrollTop];
  })).toEqual([100, 100]);
  expect(await page.evaluate(pageScroll)).toMatchObject({ document: 0, body: 0, scrolling: 0 });
  expect(await page.evaluate(() => [document.documentElement.scrollLeft, document.body.scrollLeft])).toEqual([0, 0]);
});

test("focusSurvivesAnUnrelatedRedraw", async ({ page }) => {
  await openGallery(page, { state: "focus-kept" });
  const field = page.locator(inState("focus-kept", "input.field"));
  const count = page.getByTestId("focus-kept-count");
  await field.focus();
  await page.keyboard.type("abcdef");
  await expect(field).toHaveValue("abcdef");
  await field.evaluate((element) => {
    if (!(element instanceof HTMLInputElement)) throw new Error("the field is no input");
    element.setSelectionRange(2, 4);
  });
  await focusKept(page, async () => {
    // The sibling's number changes twice: two redraws of what stands beside the field.
    const first = await count.textContent();
    await expect(count).not.toHaveText(first ?? "");
    const second = await count.textContent();
    await expect(count).not.toHaveText(second ?? "");
  });
  await expect(field).toHaveValue("abcdef");
});

test("hostileTextStaysText", async ({ page }) => {
  // Had the text's markup run, its scripts would have called alert: here an alert leaves a mark on the window.
  await page.addInitScript((name) => {
    window.alert = (message) => {
      Reflect.set(window, name, String(message));
    };
  }, MARK);
  await openGallery(page, { state: "hostile-text" });
  const holders = "[data-state='hostile-text'] [data-hostile]";
  await expect(page.locator(holders)).toHaveCount(7);
  expect(HOSTILE).toBe("<img src=x onerror=alert(1)><script>alert(2)</script><iframe src=//x></iframe> [x](javascript:alert(3))");
  await literal(page, holders);
  // Nothing set the mark, and the page's own alert is the one this test planted.
  expect(await page.evaluate((name) => [Reflect.has(window, name), Reflect.get(window, name) ?? null], MARK)).toEqual([false, null]);
  await page.evaluate(() => { window.alert("planted by this test"); });
  expect(await page.evaluate((name) => Reflect.get(window, name), MARK)).toBe("planted by this test");
});

test("reducedMotionDrawsNoCountdownBarAndMovesNothing", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await openGallery(page);
  const bar = inState("strip-undoable", "progress"), dot = inState("msg-live", ".working-dot");
  const undo = page.locator(inState("strip-undoable", "button"));
  // As it stands the bar of the hold is drawn; the working dot is a still mark at every preference (audit 1, row 7).
  expect(await computed(page, bar, "display")).not.toBe("none");
  expect(await computed(page, dot, "animation-name")).toBe("none");
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await computed(page, bar, "display")).toBe("none");
  await expect(page.locator(bar)).toBeHidden();
  await expect(undo).toBeVisible();
  await expect(undo).toHaveText("Undo");
  expect(await computed(page, dot, "animation-name")).toBe("none");
});

// The bar of the hold (4.11) is a native progress, whose two parts are the
// engine's own: left to the engine, Chromium's dark theme drew the value and
// the track in one grey, and no value was seen. The sheet draws both itself,
// the track in the line colour and the value in the accent, and what an
// engine then draws is read off a picture of the bar, since no computed style
// gives the parts' colours in both engines: on the bar's middle line, a point
// well inside the value, which is the first 0.4 of the bar in this state, and
// one well inside what is left of the track. In each theme the two differ by
// the floor of a boundary.
test("theHoldsBarShowsItsValueOnItsTrackInBothThemes", async ({ page, guard, browserName }, info) => {
  test.skip(phone(info.project.name), "the bar is the same element at every width: it is read in the two desktop projects");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await openGallery(page);
  const bar = page.locator(inState("strip-undoable", "progress"));
  await expect(bar).toHaveCount(1);
  expect(await bar.evaluate((element) => element instanceof HTMLProgressElement ? [element.value, element.max] : null)).toEqual([0.4, 1]);
  for (const theme of THEMES) {
    await setTheme(page, theme);
    const picture = readPng(await bar.screenshot({ animations: "disabled" }));
    expect(picture.height, theme).toBeGreaterThanOrEqual(4);
    const value = picture.at(0.2, 0.5), track = picture.at(0.8, 0.5);
    expect(await ratioOf(page, rgbOf(value), rgbOf(track)), theme + ": the value " + rgbOf(value) + " on the track " + rgbOf(track)).toBeGreaterThanOrEqual(BOUNDARY_FLOOR);
    // The value is one colour along its length, and so is the track: no gradient or gloss of an engine's own.
    expect(picture.at(0.3, 0.5), theme).toEqual(value);
    expect(picture.at(0.6, 0.5), theme).toEqual(track);
  }
  // What the two pictures left in the guard, in WebKit alone (SHOT_REFUSAL).
  if (browserName === "webkit") {
    const lines = await takeViolations(guard, THEMES.map(() => SHOT_REFUSAL.report));
    expect(lines).toEqual(THEMES.map(() => SHOT_REFUSAL.line));
  }
});

// On a row the soft fill says that it is the selected one, the row the keys
// act on (4.3), and the soft fill is also what any button takes under a
// pointer that hovers (4.1): so a row's own control is the one button that
// takes none there (base.css, `.row > .btn--row:hover`), and a row under the
// pointer is told from the selected one. Case 8 of the cases the reviews'
// fixes owe (web/README.md). Under the pointer the control of a row that is
// not selected has the computed background of its row, which is none; the
// selected row's is another; and a row button that stands in no row, under
// the same pointer, takes the fill the selected row has, which is why the
// exception is the row's.
test("aHoveredRowThatIsNotSelectedHasNoFillOnItsControl", async ({ page }, info) => {
  test.skip(phone(info.project.name), "a pointer that hovers is the desktop projects': a phone's finger does not");
  await openGallery(page);
  expect(await page.evaluate(() => matchMedia("(hover: hover)").matches), "a desktop's pointer hovers").toBe(true);
  const row = inState("row-rest", ".row"), control = inState("row-rest", ".row > .btn--row");
  const selected = inState("row-selected", ".row"), outside = inState("button-row", "button"), pressed = inState("button-pressed", "button");
  for (const theme of THEMES) {
    await setTheme(page, theme);
    // The fill of the selected row, with the pointer away from every row.
    await page.mouse.move(0, 0);
    const fill = await computed(page, selected, "background-color");
    expect(alpha(fill), theme + ": the selected row has a fill").toBeGreaterThan(0);
    // The pointer over the row that is not selected: on its control, which says so.
    await page.locator(control).hover();
    expect(await page.locator(control).evaluate((element) => element.matches(":hover")), theme + ": the pointer is over the row's control").toBe(true);
    const own = await computed(page, row, "background-color"), under = await computed(page, control, "background-color");
    expect(under, theme + ": the control's background is its row's own").toBe(own);
    expect(alpha(under), theme + ": and that is no fill").toBe(0);
    expect(fill, theme + ": the selected row's differs").not.toBe(under);
    // A row button in no row takes the hover's fill, the soft fill that a pressed button has. The selected row's was the same fill until the
    // Agenda look, in which it is the surface with a bar at its start.
    const soft = await computed(page, pressed, "background-color");
    expect(alpha(soft), theme + ": a pressed button has a fill").toBeGreaterThan(0);
    await page.locator(outside).hover();
    expect(await computed(page, outside, "background-color"), theme + ": a row button outside a row, under the pointer").toBe(soft);
  }
});

// A row's own buttons stand at its end, over its age, and are not shown until
// the focus is in the row or a pointer hovers over it. A tap there is the
// row's: no button that is not seen takes it.
//
// What the tap's click lands on differs by engine, and both are the row's. In
// WebKit it is the row's control, which opens the row. In Chromium the press
// gives the control the focus, the focus shows the buttons, and the release
// then finds one of them under the finger: a press on one element and a
// release on another is a click on what holds both, the row itself. So the
// control is held to in WebKit, the engine of John's phone, and in Chromium
// the test holds that the click is the row's and no hidden button's.
test("aTapOnTheEndOfARowIsTheRowsAndNotAHiddenButtons", async ({ page, browserName }, info) => {
  test.skip(!phone(info.project.name), "a tap is a phone's: under a pointer that hovers the row shows its buttons");
  await openGallery(page, { state: "row-with-actions" });
  const TARGET = await leastTarget(page);
  expect(await page.evaluate(() => matchMedia("(hover: hover)").matches), "a phone's pointer does not hover").toBe(false);
  const actions = page.locator(inState("row-with-actions", ".row-actions"));
  const hidden = actions.locator("button");
  await expect(hidden).toHaveCount(2);
  // The row's own buttons stand at its end, and are not shown.
  expect(await actions.evaluate((element) => getComputedStyle(element).opacity)).toBe("0");
  const row = await page.locator(inState("row-with-actions", ".row")).evaluate(boxOf);
  const last = await hidden.last().evaluate(boxOf);
  expect(last.right).toBeGreaterThan(row.right - TARGET);
  expect([last.width, last.height]).toEqual([TARGET, TARGET]);
  // The tap, on the middle of the last of them: what it lands on is marked.
  await page.evaluate(() => {
    document.addEventListener("click", (event) => {
      if (event.target instanceof Element) event.target.setAttribute("data-tapped", "true");
    }, { capture: true, once: true });
  });
  await page.touchscreen.tap(last.left + last.width / 2, last.top + last.height / 2);
  const tapped = page.locator("[data-tapped]");
  await expect(tapped).toHaveCount(1);
  const landed = await tapped.evaluate((element) => ({
    onAHiddenButton: element.closest(".row-actions") !== null, inTheRow: element.closest(".row") !== null, inTheControl: element.closest(".row > .btn--row") !== null,
  }));
  info.annotations.push({ type: "measured", description: "the tap's click landed " + (landed.inTheControl ? "in the row's control" : "on the row, outside its control") });
  expect([landed.onAHiddenButton, landed.inTheRow]).toEqual([false, true]);
  if (browserName === "webkit") expect(landed.inTheControl).toBe(true);
});
