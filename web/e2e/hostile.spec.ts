// Hostile text end to end (the design's P1 and P3; the plan's Review Focus
// 5), against the fixture fleet, in both engines. What a session wrote is
// text wherever the page draws it: a context whose format is Markdown draws
// only the elements the parser names, a link only where the link rule lets
// its destination through, and markup, a script and an address that would run
// code as their characters; and markup in a question, an option's label, a
// session's title and a dialog's command is drawn as its characters too. In
// both, nothing ran, and the page asked no other origin for anything, a
// picture's address least of all.
//
// The text comes on hera's own answer to the read of one item, changed on its
// way to the page (`alter`): the context is no part of an item's digest, so an
// item with another context is the same version; any other change makes a
// version that hera does not hold, which arrives as a change of the item on
// screen (web/README.md, "The digest, judged by the gateway"), and an answer
// to it is refused by hera, which holds other words.
//
// The run has one fleet, which the four projects use one after another: each
// test asks for its questions first, and answers none of them.
import type { Page } from "@playwright/test";
import { expect, takeLines, test } from "./fixtures";
import { CONFLICT_LINE, digestOf, HEX64, objectOf, withItem } from "./support/digest";
import { readEnv } from "./support/env";
import { MENU_OPEN, openForm, paneText } from "./support/fleet";
import { resetBreaker } from "./support/gateway";
import { alter, backToTheStream, itemWrites, member, open, openStream, question, ROW_WAIT_MS, watch, WRITE_WAIT_MS } from "./support/page";

// Every read of one of the router's cards, whole: the path ends with the item's id, so no write to the item is named.
const CARD_READS = "**/v1/items/qna:*";
// Markup that would run code, were it ever read as markup.
const HOSTILE = "<img src=x onerror=\"window.pwned=1\">";
const SCRIPT = "<script>window.pwned=1</script>";
// What the fenced block of the context holds: an end of the block, as markup would write one, and a script after it.
const IN_THE_FENCE = "</code></pre>" + SCRIPT;
// The elements a Markdown text is drawn with, and no other (src/ui/markdown/Markdown.tsx).
const DRAWN: readonly string[] = ["P", "H3", "H4", "H5", "H6", "PRE", "CODE", "UL", "LI", "BLOCKQUOTE", "HR", "TABLE", "THEAD", "TBODY", "TR", "TH", "TD", "STRONG", "EM", "A", "SPAN"];
// What a link that leaves the page carries (src/core/markdown/links.ts).
const OUTWARD = { target: "_blank", rel: "noopener noreferrer" };
// The page's title while no Positron item is in front (the design, section 8).
const INBOX_TITLE = /^Inbox(?: \(\d+\))?$/;

// The hostile context, for a page whose own origin is `origin`: a heading;
// markup and a script; a link that would run code and one to the page's own
// origin, which would be asked as John; three addresses that may be links,
// written as a link, in angle brackets and as a picture; a table of two
// columns; and a fenced block.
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
  // The markup, the script and the two links that are refused are text; and the fenced block is its characters.
  const words = context.locator("p");
  for (const text of [HOSTILE, SCRIPT, "click me", "own origin"]) await expect(words).toContainText(text);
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
  await expect(page.getByTestId("strip-line")).toHaveText("Item changed: look again.");
  expect(paneText("dev-menu"), "nothing of the refused answer reached the pane, whose menu stands").toContain(MENU_OPEN);
  // hera's 409 is the test's own doing.
  await expect.poll(() => guard.console, "the browser's line for hera's 409").toContain(CONFLICT_LINE);
  expect(takeLines(guard, CONFLICT_LINE)).toBe(1);
});
