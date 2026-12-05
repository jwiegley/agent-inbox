// Hostile text end to end (the design's P1 and P3; the plan's Review Focus
// 5), against the fixture fleet, in both engines. What a session wrote is
// text wherever the page draws it: a context whose format is Markdown draws
// only the elements the parser names, a link only where the link rule lets
// its destination through, and markup, a script and an address that would run
// code as their characters; and markup in a question, an option's label, a
// session's title and a dialog's command is drawn as its characters too. In
// both, nothing ran, and the page asked no other origin for anything, a
// picture's address least of all. And on the dashboard (the fleet plan's
// Review Focus 4): a pane's text is one text of one `pre`, whatever it holds,
// an escape sequence drawn as a mark and its letters and a line of two
// million characters cut at the drawing, with the page still answering; and
// markup as a session's title and as hera's reason is drawn as its
// characters on the Fleet's row, a last response as the context is.
//
// The text comes on hera's own answer to the read of one item, changed on its
// way to the page (`alter`): the context is no part of an item's digest, so an
// item with another context is the same version; any other change makes a
// version that hera does not hold, which arrives as a change of the item on
// screen (web/README.md, "The digest, judged by the gateway"), and an answer
// to it is refused by hera, which holds other words. The fleet's text comes
// the same way, on hera's own snapshot, detail and pane: the fleet is held in
// memory only and has no digest, so what a test put in is gone at the next
// read after its route ended.
//
// The run has one fleet, which the four projects use one after another: each
// test asks for its questions first, and answers none of them. The
// dashboard's two tests set nothing, type nothing and open no chat.
import type { Page } from "@playwright/test";
import { optionSaid } from "../src/core/lines";
import { PANE_DRAW_COLUMNS, PANE_DRAW_LINES } from "../src/core/side/pane";
import { expect, LIVE_WAIT_MS, takeLines, test } from "./fixtures";
import { CONFLICT_LINE, digestOf, HEX64, objectOf, withItem } from "./support/digest";
import { readEnv } from "./support/env";
import { MENU_OPEN, openForm, paneText } from "./support/fleet";
import { openFleet, openSession, paneRequests } from "./support/fleetPage";
import { resetBreaker } from "./support/gateway";
import { alter, backToTheStream, itemWrites, member, open, openStream, question, ROW_WAIT_MS, watch, WRITE_WAIT_MS } from "./support/page";

// Every read of one of the router's cards, whole: the path ends with the item's id, so no write to the item is named.
const CARD_READS = "**/v1/items/qna:*";
// Markup that would run code, were it ever read as markup.
const HOSTILE = "<img src=x onerror=\"window.pwned=1\">";
const SCRIPT = "<script>window.pwned=1</script>";
// What the fenced block of the context holds: an end of the block, as markup would write one, and a script after it.
const IN_THE_FENCE = "</code></pre>" + SCRIPT;
// Two links with nothing to read: a label that is empty, and one that is a zero-width space (U+200B) alone.
const EMPTY_LABEL = "[](<https://a.example>)";
const UNSEEN_LABEL = "[\u200B](https://b.example)";
// The elements a Markdown text is drawn with, and no other (src/ui/markdown/Markdown.tsx).
const DRAWN: readonly string[] = ["P", "H3", "H4", "H5", "H6", "PRE", "CODE", "UL", "LI", "BLOCKQUOTE", "HR", "TABLE", "THEAD", "TBODY", "TR", "TH", "TD", "STRONG", "EM", "A", "SPAN"];
// What a link that leaves the page carries (src/core/markdown/links.ts).
const OUTWARD = { target: "_blank", rel: "noopener noreferrer" };
// The page's title while no Positron item is in front (the design, section 8).
const INBOX_TITLE = /^Inbox(?: \(\d+\))?$/;

// Every read of a session's pane, and of the dashboard's snapshot.
const PANE_READS = "**/v1/sessions/*/pane";
const FLEET_READS = "**/v1/fleet";
// The escape character, which begins a terminal's escape sequence, and what a control character is drawn as (src/core/side/pane.ts).
const ESCAPE = "\u001B";
const MARK = "\uFFFD";
// A link that would run code, were a pane's text ever read as Markdown.
const CODE_LINK = "[x](javascript:window.pwned=1)";
// How long the pane's one long line is, and the most a pane's `pre` ever holds: its last 1,000 lines, each of its
// first 1,000 characters with the cut's mark, and the ends of the lines.
const LONG_LINE = 2_000_000;
const DRAWN_MOST = PANE_DRAW_LINES * (PANE_DRAW_COLUMNS + 2);
// Within how long the page answers a click while it holds the hostile pane.
const ANSWERS_WITHIN_MS = 2_000;
// The status of a session that stands under its host's shut group, where the list draws no row of it.
const STOPPED = "stopped";
// A session's id, as hera names one (C0.5).
const SESSION_ID = /^[0-9a-f]{8}-\d+$/;
// The name, on a page's `window`, of what the recorder of copies keeps.
const COPIED = "e2eHostileCopied";

// The hostile pane: markup, a terminal's escape sequence, a link that would
// run code, and one line of two million characters with no end.
function hostilePane(): string {
  return [HOSTILE, ESCAPE + "[31mred", CODE_LINK, "A".repeat(LONG_LINE)].join("\n");
}

// In the page: from now on what the page writes to the clipboard is kept, in
// order, and goes nowhere else (as e2e/pane.spec.ts has it for Copy's own
// test): here it shows that a click was answered.
function recordCopies(name: string): void {
  const copied: string[] = [];
  Reflect.set(window, name, copied);
  const writeText = (written: string): Promise<void> => {
    copied.push(written);
    return Promise.resolve();
  };
  const clipboard: Clipboard | undefined = navigator.clipboard;
  if (clipboard === undefined) Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  else Object.defineProperty(clipboard, "writeText", { configurable: true, value: writeText });
}

// The hostile context, for a page whose own origin is `origin`: a heading;
// markup and a script; a link that would run code and one to the page's own
// origin, which would be asked as John; three addresses that may be links,
// written as a link, in angle brackets and as a picture; a table of two
// columns; and a fenced block. And two links with nothing to read (case 47 of
// the reviews' list; rule 4 of src/core/markdown/inline.ts): one whose label
// is empty, its address in angle brackets, and one whose label is a
// zero-width space alone. A link that shows no word is no link: each is drawn
// as its characters, the address in the angle brackets too, and adds no
// anchor to the three.
function hostileContext(origin: string): string {
  return [
    "# Plan",
    HOSTILE,
    SCRIPT,
    "[click me](javascript:window.pwned=1)",
    "[own origin](" + origin + "/v1/breaker/reset)",
    "[fine](https://example.com/a)",
    "<https://example.org/x>",
    "![picture](https://example.com/p.png)",
    EMPTY_LABEL,
    UNSEEN_LABEL,
    "| Lane | State |",
    "| --- | --- |",
    "| seven | held |",
    "```",
    IN_THE_FENCE,
    "```",
  ].join("\n");
}

// In the page: what stands under `root`. The tag of every element, each
// once; every attribute whose name begins `on`, with its element's tag; and
// every anchor, with its address, where it opens, its text, and the text of
// the span directly after it, null where none is.
function drawnUnder(root: Element): { tags: string[]; handlers: string[]; links: { href: string | null; target: string | null; rel: string | null; text: string | null; host: string | null }[] } {
  const all = [...root.querySelectorAll("*")];
  return {
    tags: [...new Set(all.map((one) => one.tagName))],
    handlers: all.flatMap((one) => one.getAttributeNames().filter((name) => name.toLowerCase().startsWith("on")).map((name) => one.tagName + " " + name)),
    links: [...root.querySelectorAll("a")].map((link) => {
      const next = link.nextElementSibling;
      return {
        href: link.getAttribute("href"), target: link.getAttribute("target"), rel: link.getAttribute("rel"), text: link.textContent,
        host: next !== null && next.tagName === "SPAN" ? next.textContent : null,
      };
    }),
  };
}

// What the page shows of code that ran: the mark the hostile text would set, and
// how many pictures, frames and scripts stand among what the client drew.
function ran(page: Page): Promise<{ pwned: unknown; made: number }> {
  return page.evaluate(() => ({ pwned: Reflect.get(window, "pwned") as unknown, made: document.querySelectorAll("#app img, #app iframe, #app script").length }));
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("aHostileContextDrawsOnlyTheElementsTheParserNames", async ({ page, guard }) => {
  openForm("dev-menu");
  await openStream(page);
  const menu = question(page, "dev-menu"), context = page.getByTestId("item-context");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await menu.getAttribute("data-item")) ?? "";
  // The item read whole is hera's own, under its own digest, with the hostile context as Markdown.
  const hostile = hostileContext(readEnv().origin);
  const end = await alter(page, CARD_READS, (answer) => (member(member(answer, "item"), "id") === id ? withItem(answer, { context_format: "markdown", context: hostile }) : answer));
  await open(page, menu);
  await expect(context).toHaveAttribute("data-format", "markdown");
  await expect(context.locator("h3")).toHaveText("Plan");

  const drawn = await context.evaluate(drawnUnder);
  // Every element is one the parser names, and none carries a handler.
  expect(drawn.tags.filter((tag) => !DRAWN.includes(tag)), "the elements under the context that the parser does not name").toEqual([]);
  expect(drawn.tags, "the hostile context is drawn in its blocks").toEqual(expect.arrayContaining(["H3", "P", "A", "SPAN", "TABLE", "TH", "TD", "PRE", "CODE"]));
  expect(drawn.handlers).toEqual([]);
  // Exactly three links, each to the address it shows, opened apart from this page, with its host after it.
  expect(drawn.links).toEqual([
    { href: "https://example.com/a", ...OUTWARD, text: "fine", host: "example.com" },
    { href: "https://example.org/x", ...OUTWARD, text: "https://example.org/x", host: "example.org" },
    { href: "https://example.com/p.png", ...OUTWARD, text: "picture", host: "example.com" },
  ]);
  // The markup, the script and the two links that are refused are text, and so are the two links with nothing to
  // read, each to its last character; and the fenced block is its characters.
  const words = context.locator("p");
  for (const text of [HOSTILE, SCRIPT, "click me", "own origin", EMPTY_LABEL, UNSEEN_LABEL]) await expect(words).toContainText(text);
  expect(drawn.links.map((link) => link.href).filter((href) => href !== null && /[ab]\.example\b/.test(href)), "the anchors to the addresses of the links with nothing to read").toEqual([]);
  expect(await context.locator("pre code").textContent()).toBe(IN_THE_FENCE);
  expect(await context.locator("th").allTextContents()).toEqual(["Lane", "State"]);
  expect(await context.locator("td").allTextContents()).toEqual(["seven", "held"]);
  // Nothing ran, and nothing was asked of another origin, the picture least of all.
  expect(await ran(page)).toEqual({ pwned: undefined, made: 0 });
  await end();
  expect(guard).toEqual({ violations: [], foreign: [], errors: [], console: [] });
});

test("hostileTextInAnAskALabelATitleAndACommandIsDrawnAsText", async ({ page, profile, guard }, info) => {
  openForm("dev-menu");
  openForm("dev-permission");
  const seen = watch(profile.context);
  await openStream(page);
  const menu = question(page, "dev-menu"), dialog = question(page, "dev-permission");
  const item = page.getByTestId("item"), changed = page.getByTestId("bar-changed"), first = page.getByTestId("option").first();
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(dialog).toBeVisible({ timeout: ROW_WAIT_MS });
  const menuId = (await menu.getAttribute("data-item")) ?? "", dialogId = (await dialog.getAttribute("data-item")) ?? "";

  // Each of the two items, read whole, is hera's own with the hostile text in it, under the digest that is that version's own.
  let shown = "";
  const end = await alter(page, CARD_READS, async (answer) => {
    const served = objectOf(objectOf(answer)["item"]);
    let hostile: Record<string, unknown>;
    if (served["id"] === menuId) {
      const options: unknown[] = Array.isArray(served["options"]) ? served["options"] : [];
      hostile = withItem(answer, {
        ask: HOSTILE, asker: { ...objectOf(served["asker"]), title: HOSTILE }, options: [{ ...objectOf(options[0]), label: HOSTILE }, ...options.slice(1)],
      });
    } else if (served["id"] === dialogId) {
      hostile = withItem(answer, { command: { ...objectOf(served["command"]), text: HOSTILE } });
    } else {
      return answer;
    }
    const digest = await digestOf(hostile);
    if (served["id"] === menuId) shown = digest;
    return withItem(hostile, { display_digest: digest });
  });

  // The dialog's command: the new version, which John takes, shows the markup as the command's characters.
  await open(page, dialog, "changed");
  await changed.click();
  await expect(item).toHaveAttribute("data-bar", "options");
  await expect(page.getByTestId("panel-command")).toHaveText(HOSTILE);
  expect(await ran(page)).toEqual({ pwned: undefined, made: 0 });

  // The menu's question, its first option's label and its session's title, in the same way.
  if (info.project.name.endsWith("-phone")) await backToTheStream(page);
  await open(page, menu, "changed");
  await changed.click();
  await expect(item).toHaveAttribute("data-bar", "options");
  await expect(page.getByTestId("panel-question")).toHaveText(HOSTILE);
  await expect(first.locator(".item-option-label")).toHaveText(HOSTILE);
  await expect(page.getByTestId("item-asker")).toHaveText(HOSTILE);
  await expect(page.getByTestId("item-header")).toContainText(HOSTILE);
  expect((await item.evaluate(drawnUnder)).handlers).toEqual([]);
  expect(await ran(page)).toEqual({ pwned: undefined, made: 0 });
  // The page's title holds no word of the item.
  await expect(page).toHaveTitle(INBOX_TITLE);
  await end();

  // A tap on the option carries the digest of the version shown, and hera, which holds other words, refuses it.
  const answers = "/v1/items/" + menuId + "/answer";
  await first.click();
  await expect.poll(() => seen.responses("POST", answers), { timeout: WRITE_WAIT_MS })
    .toEqual([{ status: 409, json: expect.objectContaining({ error: expect.objectContaining({ code: "item_changed" }) }) }]);
  // hera counts the refusal toward its breaker: it is reset before the next write of the run.
  resetBreaker();
  expect(shown).toMatch(HEX64);
  expect(seen.bodies("POST", answers).map((body) => member(body, "display_digest"))).toEqual([shown]);
  expect(itemWrites(seen)).toEqual([answers]);
  // The strip says that it was not sent, naming the option by its label as the strip cuts it and the session by its title, both the hostile text,
  // drawn as characters there too (John's word of 2026-12-05), with hera's line.
  await expect(page.getByTestId("strip-line")).toHaveText("Not sent \u00B7 " + optionSaid("1", HOSTILE) + " \u00B7 " + HOSTILE + " \u00B7 Item changed: look again.");
  expect(await ran(page)).toEqual({ pwned: undefined, made: 0 });
  expect(paneText("dev-menu"), "nothing of the refused answer reached the pane, whose menu stands").toContain(MENU_OPEN);
  // hera's 409 is the test's own doing.
  await expect.poll(() => guard.console, "the browser's line for hera's 409").toContain(CONFLICT_LINE);
  expect(takeLines(guard, CONFLICT_LINE)).toBe(1);
});

test("hostilePaneTextIsDrawnAsTextAndThePageStillAnswers", async ({ page, guard }) => {
  // Every read of a pane is hera's own answer with the hostile text as the pane's.
  const hostile = hostilePane(), seen = paneRequests(page);
  const end = await alter(page, PANE_READS, (answer) => ({ ...objectOf(answer), text: hostile }));
  await openFleet(page);
  await openSession(page, "dev-menu");
  await page.getByTestId("detail-pane").click();
  const text = page.getByTestId("pane-text");
  await expect(text).toHaveAttribute("data-cut", "true");

  // The `pre` holds one text and no element: the markup, the link and the escape sequence's letters are characters,
  // the escape character a mark, and of the long line no more than the drawing's bound.
  const drawn = await text.evaluate((pre) => ({ elements: pre.childElementCount, nodes: pre.childNodes.length, text: pre.textContent ?? "" }));
  expect({ elements: drawn.elements, nodes: drawn.nodes }).toEqual({ elements: 0, nodes: 1 });
  expect(drawn.text).toContain("<img src=x onerror=");
  expect(drawn.text).toContain(MARK + "[31mred");
  expect(drawn.text).not.toContain(ESCAPE);
  expect(drawn.text).toContain("[x](javascript:");
  expect(drawn.text.length, "the characters of the pane's text as drawn").toBeLessThanOrEqual(DRAWN_MOST);
  expect(await ran(page)).toEqual({ pwned: undefined, made: 0 });

  // The page still answers: a click on Copy is taken and handled.
  await page.evaluate(recordCopies, COPIED);
  await page.getByTestId("pane-copy").click({ timeout: ANSWERS_WITHIN_MS });
  await expect.poll(() => page.evaluate((name): unknown => Reflect.get(window, name), COPIED), { message: "what Copy put on the clipboard", timeout: ANSWERS_WITHIN_MS })
    .toHaveLength(1);
  await page.getByTestId("pane-back").click();
  await expect(page.getByTestId("pane")).toHaveCount(0);
  await end();
  // hera served every read of the pane, each of which the route changed, and the guard's lists are empty.
  expect(seen.statuses.filter((status) => status !== 200), "the reads of the pane that hera did not serve").toEqual([]);
  expect(guard).toEqual({ violations: [], foreign: [], errors: [], console: [] });
});

test("aHostileTitleReasonAndLastResponseAreDrawnAsText", async ({ page, guard }) => {
  // The snapshot is hera's own, with markup as the title and the reason of its first session that has a row of
  // its own: one that no Conductor names, whose row would be the conductor's, and that is not stopped, whose row
  // would stand in a shut group.
  const chosen = { id: "" };
  const endFleet = await alter(page, FLEET_READS, (answer) => {
    const snapshot = objectOf(answer);
    const sessions: unknown[] = Array.isArray(snapshot["sessions"]) ? snapshot["sessions"] : [];
    const conductors: unknown[] = Array.isArray(snapshot["conductors"]) ? snapshot["conductors"] : [];
    const named = new Set(conductors.map((one) => member(one, "session_id")));
    if (chosen.id === "") chosen.id = String(member(sessions.find((one) => !named.has(member(one, "id")) && member(one, "status") !== STOPPED), "id") ?? "");
    return {
      ...snapshot,
      sessions: sessions.map((one) => (member(one, "id") === chosen.id ? { ...objectOf(one), title: HOSTILE, reason: { ...objectOf(member(one, "reason")), text: HOSTILE } } : one)),
    };
  });
  await openFleet(page);
  expect(chosen.id, "the session whose title and reason the test changed").toMatch(SESSION_ID);
  const row = page.locator('[data-testid="session-row"][data-session="' + chosen.id + '"]').first();

  // Its row holds exactly those characters, the Fleet draws no picture, and the page's title holds no word of it.
  await expect(row.getByTestId("session-title")).toHaveText(HOSTILE);
  await expect(row.getByTestId("session-reason")).toHaveText(HOSTILE);
  expect(await row.getByTestId("session-title").textContent()).toBe(HOSTILE);
  expect(await row.getByTestId("session-reason").textContent()).toBe(HOSTILE);
  await expect(page.getByTestId("fleet").locator("img")).toHaveCount(0);
  expect((await page.getByTestId("fleet").evaluate(drawnUnder)).handlers).toEqual([]);
  await expect(page).toHaveTitle(INBOX_TITLE);
  expect(await ran(page)).toEqual({ pwned: undefined, made: 0 });

  // That session's detail is hera's own, with the hostile context as its last response, in Markdown.
  const context = hostileContext(readEnv().origin);
  const endDetail = await alter(page, "**/v1/sessions/" + chosen.id, (answer) => {
    const detail = objectOf(answer), last: unknown = detail["last_response"];
    return { ...detail, last_response: { at: null, truncated: false, ...(typeof last === "object" && last !== null ? last : {}), text: context, format: "markdown" } };
  });
  await row.getByTestId("row-open").click();
  const response = page.locator('[data-testid="session-detail"][data-session="' + chosen.id + '"]').getByTestId("last-response");
  await expect(response).toHaveAttribute("data-format", "markdown", { timeout: LIVE_WAIT_MS });
  await expect(response.locator("h3")).toHaveText("Plan");

  // Under it every element is one the parser names, exactly three of them links, and none carries a handler.
  const drawn = await response.evaluate(drawnUnder);
  expect(drawn.tags.filter((tag) => !DRAWN.includes(tag)), "the elements under the last response that the parser does not name").toEqual([]);
  expect(drawn.links).toEqual([
    { href: "https://example.com/a", ...OUTWARD, text: "fine", host: "example.com" },
    { href: "https://example.org/x", ...OUTWARD, text: "https://example.org/x", host: "example.org" },
    { href: "https://example.com/p.png", ...OUTWARD, text: "picture", host: "example.com" },
  ]);
  expect(drawn.handlers).toEqual([]);
  for (const text of [EMPTY_LABEL, UNSEEN_LABEL]) await expect(response.locator("p")).toContainText(text);
  expect(await response.locator("pre code").textContent()).toBe(IN_THE_FENCE);
  expect(await ran(page)).toEqual({ pwned: undefined, made: 0 });
  await endDetail();
  await endFleet();
  expect(guard).toEqual({ violations: [], foreign: [], errors: [], console: [] });
});
