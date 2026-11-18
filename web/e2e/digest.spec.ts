// The display digest, judged by the gateway (the design, 7.6; C5.1), against
// the fixture fleet, in both engines. hera computes its own digest of an item
// as it stands and refuses an answer that carries another, so its 202 says
// that the page hashed what hera holds, and its 409 `item_changed` that the
// page hashed what it showed: an answer accepted for each kind of question
// the fleet can show; a tap on a version hera does not hold, refused, after
// which the bar says that the item changed; and an item served with a digest
// that is not its own, whose answer carries the page's digest and never the
// one served.
//
// What a digest must be is said here by the client's own function, run in
// Node on the item as hera served it to the page (`watch`). A form's step has
// no fixture, and no test here answers one: what stands for it is
// `theQuestionIndexIsTheCurrentStepsAsItStands` of test/core/digest.test.ts
// (web/README.md, "The digest, judged by the gateway").
//
// The page shows the newer of the stream's snapshot and the item read whole,
// and keeps on screen the version John read while hera serves another digest
// (S6.8). So a read that a test changes arrives as a change of the item: the
// bar says so, and the test takes the new version, as John would, before it
// taps.
//
// The run has one fleet and one gateway, which the four projects use one
// after another: each test asks for its question first, and ends with its
// answer applied. And hera counts an answer refused for its digest toward its
// breaker, the third within 10 minutes tripping it for every write (the
// system's design, 13.9): the test that has one refused resets a tripped
// breaker at the terminal, as John would, before it writes again.
import type { Locator, Page } from "@playwright/test";
import { digestOfItem } from "../src/core/digest";
import { decodeItem } from "../src/core/wire/item";
import type { Item } from "../src/core/wire/item";
import { parseJson } from "../src/core/wire/json";
import { expect, takeLines, test } from "./fixtures";
import { readEnv } from "./support/env";
import { declare, MENU_OPEN, openForm, paneText, scan } from "./support/fleet";
import { resetBreaker } from "./support/gateway";
import { alter, member, open, openItem, openStream, question, RECORDED_WAIT_MS, ROW_WAIT_MS, watch, WRITE_WAIT_MS } from "./support/page";
import type { Watched } from "./support/page";

// A digest as an answer carries it: 64 lowercase hex digits (C5.1).
const HEX64 = /^[0-9a-f]{64}$/;
// A digest in form that is no item's.
const ZEROS = "0".repeat(64);
// The title of dev-menu's asker in the version that hera does not hold.
const EARLIER = "dev-menu (earlier)";
// How long the bar has to say that the item changed, once hera has refused an answer to it.
const CHANGED_WAIT_MS = 10_000;
// The browser's own line in the console for hera's 409, which an answer to a version it does not hold is refused with.
const CONFLICT_LINE = "Failed to load resource: the server responded with a status of 409 (Conflict)";
// Every read of one of the router's cards, whole: the path ends with the item's id, so no write to the item is named.
const CARD_READS = "**/v1/items/qna:*";

// A JSON object's members; what is no object is no answer of hera's that a test changes.
function objectOf(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("hera's answer holds no object where a test reads one");
  return Object.fromEntries(Object.entries(value));
}

// The item of an answer to a read of one item (C3.2), as the client decodes it.
function itemOf(answer: unknown): Item {
  return decodeItem(parseJson(JSON.stringify(objectOf(answer)["item"])));
}

// The client's digest of the item of such an answer.
async function digestOf(answer: unknown): Promise<string> {
  const digest = await digestOfItem(itemOf(answer));
  if (digest === null) throw new Error("the item that hera served has no digest: it is withheld, or has no options");
  return digest;
}

// An answer to a read of one item with `over` in place of those members of its item.
function withItem(answer: unknown, over: Record<string, unknown>): Record<string, unknown> {
  const whole = objectOf(answer);
  return { ...whole, item: { ...objectOf(whole["item"]), ...over } };
}

// The header's first line for a poll that `title` asks on hera, as far as its host.
function headerOf(title: string): RegExp {
  return new RegExp("^POLL \u00B7 " + title.replace(/[()]/g, "\\$&") + " \u00B7 hera \u00B7 ");
}

// The answers of the page to the item `id`, each as its status and the
// digest its request carried: a test sends one answer at a time, so the
// requests and their answers stand in one order.
function answersTo(seen: Watched, id: string): { status: number; digest: unknown }[] {
  const path = "/v1/items/" + id + "/answer", bodies = seen.bodies("POST", path);
  return seen.responses("POST", path).map((answer, at) => ({ status: answer.status, digest: member(bodies[at], "display_digest") }));
}

// A tap on the option `key` of the item `id`, which the screen shows: hera
// takes the answer (202), and the digest it carried is 64 hex and the
// client's digest of the item as hera last served it whole to the page.
async function tapIsAccepted(page: Page, seen: Watched, id: string, key: string): Promise<void> {
  const reads = (): { status: number; json: unknown }[] => seen.responses("GET", "/v1/items/" + id);
  await expect.poll(() => reads().length, "the item of " + id + " was read whole").toBeGreaterThan(0);
  const served = reads().at(-1)?.json;
  await page.getByTestId("option").and(page.locator('[data-key="' + key + '"]')).click();
  await expect.poll(() => answersTo(seen, id).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  const digest = answersTo(seen, id)[0]?.digest;
  expect(digest, "the digest of the answer to " + id).toEqual(expect.stringMatching(HEX64));
  expect(digest, "the digest of the item as hera served it").toBe(await digestOf(served));
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("anAnswerIsAcceptedForEachKindTheFleetCanShow", async ({ page, profile, guard }) => {
  const seen = watch(profile.context);
  const recorded = (): Promise<void> => expect(page.getByTestId("strip-line")).toHaveText("\u2713 Recorded", { timeout: RECORDED_WAIT_MS });
  // The row of a declared question, which carries its declaration's id.
  const declared = (id: string): Locator => page.locator('[data-testid="row"][data-item="ask:' + id + '"]');

  await test.step("the menu's poll", async () => {
    openForm("dev-menu");
    await openStream(page);
    await tapIsAccepted(page, seen, await openItem(page, "dev-menu"), "1");
    await recorded();
  });

  await test.step("the permission dialog, the fleet's one yes/no", async () => {
    openForm("dev-permission");
    await openStream(page);
    await tapIsAccepted(page, seen, await openItem(page, "dev-permission"), "1");
    await recorded();
  });

  await test.step("a declared poll, routine", async () => {
    const id = declare("dev-prose", ["--ask", "Ship the fixture build now?", "--option", "A|Ship", "--option", "B|Hold|nothing changes", "--recommended", "A", "--blocking"]);
    scan();
    await openStream(page);
    await tapIsAccepted(page, seen, await open(page, declared(id)), "B");
    await recorded();
  });

  await test.step("a declared poll on the Positron session", async () => {
    const id = declare("dev-positron", ["--ask", "Retry the fixture shard?", "--option", "A|Retry", "--option", "B|Skip"]);
    scan();
    await openStream(page);
    // The row is `Positron item` until its text has come.
    await expect(declared(id).getByTestId("row-title")).toHaveText("dev-positron", { timeout: ROW_WAIT_MS });
    await tapIsAccepted(page, seen, await open(page, declared(id)), "A");
    await recorded();
  });

  // The development assertion held for every version shown.
  expect(guard.violations).toEqual([]);
});

test("aTapOnAVersionHeraNoLongerHoldsIsRefusedAndTheBarThenReadsChanged", async ({ page, profile, guard }) => {
  openForm("dev-menu");
  const seen = watch(profile.context);
  await openStream(page);
  const menu = question(page, "dev-menu"), item = page.getByTestId("item"), header = page.getByTestId("item-header");
  const changed = page.getByTestId("bar-changed"), option = page.getByTestId("option").and(page.locator('[data-key="1"]'));
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await menu.getAttribute("data-item")) ?? "";

  // The item read whole is answered with hera's item under another title, and with the digest that is that version's own.
  let heras = "", shown = "";
  const end = await alter(page, CARD_READS, async (answer) => {
    if (member(member(answer, "item"), "id") !== id) return answer;
    heras = await digestOf(answer);
    const earlier = withItem(answer, { asker: { ...objectOf(objectOf(objectOf(answer)["item"])["asker"]), title: EARLIER } });
    shown = await digestOf(earlier);
    return withItem(earlier, { display_digest: shown });
  });
  // It comes as a change of the item on screen, which John takes: the page then shows a version that hera does not hold.
  await open(page, menu, "changed");
  await expect(header).toHaveText(headerOf("dev-menu"));
  await changed.click();
  await expect(item).toHaveAttribute("data-bar", "options");
  await expect(header).toHaveText(headerOf(EARLIER));
  await end();

  // A tap on it carries the digest of what was shown, and hera refuses it.
  await option.click();
  await expect.poll(() => seen.responses("POST", "/v1/items/" + id + "/answer"), { timeout: WRITE_WAIT_MS })
    .toEqual([{ status: 409, json: expect.objectContaining({ error: expect.objectContaining({ code: "item_changed" }) }) }]);
  // hera counts the refusal toward its breaker, and the run's third within 10 minutes trips it: it is reset before the next write.
  resetBreaker();
  expect(shown).toMatch(HEX64);
  expect(answersTo(seen, id)[0]?.digest, "the digest of the version shown").toBe(shown);
  expect(shown, "the digest of hera's own item").not.toBe(heras);
  await expect(page.getByTestId("strip-line")).toHaveText("Item changed: look again.");
  // The page reads the item again, and keeps the version John read on screen under the bar that says it changed.
  await expect(item).toHaveAttribute("data-bar", "changed", { timeout: CHANGED_WAIT_MS });
  await expect(changed).toHaveText("Changed \u00B7 Show new version");
  await expect(page.getByTestId("option").and(page.locator(":enabled"))).toHaveCount(0);
  await expect(header).toHaveText(headerOf(EARLIER));
  expect(paneText("dev-menu"), "nothing of the refused answer reached the pane, whose menu stands").toContain(MENU_OPEN);

  // The new version is hera's, and an answer to it is taken.
  await changed.click();
  await expect(header).toHaveText(headerOf("dev-menu"));
  await option.click();
  await expect.poll(() => answersTo(seen, id), { timeout: WRITE_WAIT_MS }).toEqual([{ status: 409, digest: shown }, { status: 202, digest: heras }]);
  await expect(page.getByTestId("strip-line")).toHaveText("\u2713 Recorded", { timeout: RECORDED_WAIT_MS });
  await expect.poll(() => paneText("dev-menu"), { message: "dev-menu's pane has moved on", timeout: RECORDED_WAIT_MS })
    .toContain("Using Strict (Recommended) for the evaluation.");
  // hera's 409 is the test's own doing.
  await expect.poll(() => guard.console, "the browser's line for hera's 409").toContain(CONFLICT_LINE);
  expect(takeLines(guard, CONFLICT_LINE)).toBe(1);
});

test("theDigestIsNeverTheServedValueSentBack", async ({ page, profile, guard }) => {
  openForm("dev-menu");
  const seen = watch(profile.context);
  await openStream(page);
  const menu = question(page, "dev-menu"), item = page.getByTestId("item");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await menu.getAttribute("data-item")) ?? "";
  const differs = "C5.1: display digest differs: " + id;

  // The item read whole is hera's own, served with a digest that is not its own.
  const end = await alter(page, CARD_READS, (answer) => (member(member(answer, "item"), "id") === id ? withItem(answer, { display_digest: ZEROS }) : answer));
  await open(page, menu, "changed");
  // The development assertion says so (C5.1).
  await expect.poll(() => guard.violations, "the page's line for a served digest that is not its own").toContain(differs);
  await page.getByTestId("bar-changed").click();
  await expect(item).toHaveAttribute("data-bar", "options");

  // An answer to it carries the digest the page computed, which hera takes, and never the one served.
  await tapIsAccepted(page, seen, id, "1");
  expect(answersTo(seen, id)[0]?.digest).not.toBe(ZEROS);
  await expect(page.getByTestId("strip-line")).toHaveText("\u2713 Recorded", { timeout: RECORDED_WAIT_MS });
  await end();
  // The line is the test's own doing, once for each read of the item that it changed.
  guard.violations.splice(0, guard.violations.length, ...guard.violations.filter((line) => line !== differs));
  expect(takeLines(guard, differs)).toBeGreaterThan(0);
});
