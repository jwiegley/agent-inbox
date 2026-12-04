// The chat's bottom under a resting pointer, in a browser (core/chat/ground.ts;
// the lead's word of 2026-12-04, on John's own: "If there is a button under
// my cursor, there should never, ever, be any way in which the content under
// that cursor can change without me explicitly changing it"), against the
// fixture fleet.
//
// What comes to a chat's bottom by hera's word, a question pinned over the
// composer, the chat's own chips, and Next in Done for now's place, came at
// once, under whatever rested there, and took no press for the settle time.
// It now comes, goes and changes only where no pointer rests on the ground
// that the change would take, cover or move; while one rests there the parts
// stand as they stood, and a part that is no longer what it shows is inert.
// A finger is no resting pointer.
//
// Staged in dev-prose's chat, which the fleet's own prose question makes a
// row, on a device of the test's own. hera's word is put into the answer of
// the page's own sync, kept back until the test gives it (the one seam the
// suite has for an item that changes while a screen shows it): the chat's own
// item, as hera served it, with other chips or out of the stream, and a poll
// of the chat's session, the wire's sample under an id of the test's own,
// open and then answered elsewhere. hera holds no such poll, so a press that
// reached her would be refused, and the page's guard would say so: no test
// here presses a control of it that is live.
//
// What is held, in the desktop projects, where the pointer is a mouse:
//
// - a question's panel does not come while the mouse rests on the strip of
//   the list that it would cover: the element under the mouse is the one
//   that was there, where it was, and the bottom is as tall as it was; it
//   comes when the mouse has left that ground, and at once where the mouse
//   rests high in the list, which it leaves as it is;
// - a question answered elsewhere keeps its options where they stood while
//   the mouse rests on one, a press on it writes nothing, and its resolved
//   line comes when the mouse has left;
// - the chat's chips come at once where the mouse rests far from them; other
//   words do not take the place of a chip the mouse rests on, a press on it
//   sends nothing, and they come when the mouse has left; and the control
//   under the composer, which the same word of hera's changed, changed
//   meanwhile, the mouse resting on none of its ground;
// - Next does not take Done for now's place under a mouse that rests on that
//   button, a press on it writes nothing and leaves nothing, and Next comes
//   when the mouse has left the button.
//
// And in the phone projects: after a finger's tap on the strip that the
// panel covers, and with a mouse told of there besides, as a test's click
// tells of one, the panel comes at once: a device that says nothing of it
// hovers has no pointer at rest.
//
// What his own answer brings is no such change, whenever hera brings it, and comes under a mouse left where it
// pressed: held by e2e/chat.spec.ts, where a menu of the fleet's own is answered in earnest (the case after row 10;
// row 10 itself; and the chip's case), since hera holds no poll of this file's.
//
// And the bottom's wait on a phone (J139): hera's chips take no tap for the
// rest time, 600 ms, where they took one from the settle time's end, 300 ms.
//
// The devices write nothing: no message is sent, nothing is typed into a
// pane, and no item is written to.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { SETTLE_MS } from "../src/core/settle";
import { REST_MS } from "../src/core/stream/stillness";
import { fixture } from "../test/support/node";
import { expect, LIVE_WAIT_MS, test } from "./fixtures";
import { PROSE, SYNCS } from "./support/appPage";
import { box, openChat, ownDevice } from "./support/chat";
import { digestOf, objectOf } from "./support/digest";
import { readEnv } from "./support/env";
import { ACT_WAIT_MS, alter, itemWrites, member, rowOf, setVisibility, stopClock } from "./support/page";
import type { Watched } from "./support/page";

// The poll of the test's own: the wire's sample under this id, tag and router row.
const POLL = "qna:c0ffee51de00", POLL_TAG = "c0ffee51de000001", POLL_ROUTER = "c0ffee51de00";
// hera's line for a question that was answered, as the wire's sample of one has it.
const ANSWERED = "answered";
// How long a test looks at a thing that must not have changed: longer than the bottom's settle time and the list's rest.
const HELD_MS = 900;
// How far above the bottom's top the pointer rests on the list, in CSS pixels: inside the strip that a panel covers.
const INTO_THE_STRIP_PX = 12;
// How far from the list's top the pointer rests where it rests far from the bottom.
const FROM_THE_TOP_PX = 30;
const RESTS_TEST_MS = 240_000;

function pinnedOf(page: Page, id: string): Locator {
  return page.locator('[data-testid="pinned"][data-item="' + id + '"]');
}

// The chat `id` as hera last served it to the page: read whole where the page read it so, else as a sync listed it.
function served(seen: Watched, id: string): Record<string, unknown> {
  const whole = seen.responses("GET", "/v1/items/" + id).map((answer) => member(answer.json, "item")).filter((item) => typeof item === "object" && item !== null).at(-1);
  if (whole !== undefined) return objectOf(whole);
  const listed = seen.responses("GET", "/v1/sync").flatMap((answer) => {
    const events = member(answer.json, "events");
    return Array.isArray(events) ? events.map((event: unknown) => objectOf(event)) : [];
  }).filter((event) => event["type"] === "item" && objectOf(event["data"])["id"] === id).at(-1);
  if (listed === undefined) throw new Error("no answer of hera's that the page read holds the chat " + id);
  return objectOf(listed["data"]);
}

// The syncs of a page in the test's hands. `say` names the items that the
// next sync brings after hera's own events, each under its own digest and a
// seq above every one the page holds; that sync is asked for by `sync`, as a
// page that was hidden and is shown asks, and its answer is kept back until
// `give`. An item hera does not hold is read whole from what a sync last
// brought of it.
interface Staged { say(items: readonly Record<string, unknown>[]): void; sync(): Promise<void>; give(): void; end(): Promise<void> }
async function staged(page: Page): Promise<Staged> {
  let items: readonly Record<string, unknown>[] = [], asked = 0, above = 0;
  let give: () => void = () => undefined;
  let given = Promise.resolve();
  const digested = async (item: Record<string, unknown>): Promise<Record<string, unknown>> => ({ ...item, display_digest: await digestOf({ item }) });
  const whole = new Map<string, Record<string, unknown>>();
  const endSyncs = await alter(page, SYNCS, async (answer) => {
    asked += 1;
    await given;
    const sync = objectOf(answer), events = sync["events"], next = Number(sync["next"]);
    const said = await Promise.all(items.map(async (item) => {
      above = Math.max(above, next) + 1;
      // What hera would answer a read of the item whole is this version from now on, and not before: a page that is
      // shown again reads its pinned questions whole, and would else hold the version before its sync brought it.
      if (String(item["id"]) === POLL) whole.set(POLL, item);
      return { seq: above, at: sync["server_time"], type: "item", data: { ...(await digested(item)), seq: above, context: null } };
    }));
    items = [];
    return { ...sync, events: [...(Array.isArray(events) ? events : []), ...said] };
  });
  const named = (url: URL): Record<string, unknown> | undefined => (url.pathname.startsWith("/v1/items/") ? whole.get(decodeURIComponent(url.pathname.slice("/v1/items/".length))) : undefined);
  const joined = (url: URL): boolean => named(url) !== undefined;
  await page.route(joined, async (route) => {
    const item = named(new URL(route.request().url()));
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ item: item === undefined ? null : await digested(item) }) });
  });
  const line = page.getByTestId("freshness");
  return {
    say: (now) => {
      items = now;
      given = new Promise<void>((go) => {
        give = go;
      });
    },
    sync: async () => {
      const before = asked;
      await setVisibility(page, "hidden");
      await expect(line).toHaveAttribute("data-state", "hidden");
      await setVisibility(page, "visible");
      await expect.poll(() => asked, { message: "the page asked for its sync", timeout: LIVE_WAIT_MS }).toBeGreaterThan(before);
    },
    give: () => give(),
    end: async () => {
      give();
      await page.unroute(joined);
      await endSyncs();
    },
  };
}

// dev-prose's chat on a device of the test's own, its composer empty, with the syncs in the test's hands: the chat
// as hera served it, and versions of it and of the test's poll to say, each a `rev` above the one before.
interface Stage {
  page: Page; seen: Watched; stage: Staged; id: string;
  chatWith(over: Record<string, unknown>, quickReplies?: readonly string[]): Record<string, unknown>;
  poll(answered: boolean): Record<string, unknown>;
}
async function inTheChat(fresh: BrowserContext): Promise<Stage> {
  const { page, seen } = await ownDevice(fresh, 0);
  await openChat(page, PROSE);
  const chat = page.getByTestId("chat");
  const id = (await chat.getAttribute("data-item")) ?? "";
  await expect(page.getByTestId("composer")).toHaveValue("");
  await expect(chat, "the chat is in the stream, its composer empty").toHaveAttribute("data-bottom", "doneForNow", { timeout: ACT_WAIT_MS });
  const heras = served(seen, id), first = Number(heras["rev"]);
  const sample = objectOf(JSON.parse(fixture("c17-poll")) as unknown), resolved = objectOf(JSON.parse(fixture("answered")) as unknown);
  let turn = 0;
  return {
    page, seen, id, stage: await staged(page),
    chatWith: (over, quickReplies) => {
      turn += 1;
      const part = objectOf(heras["chat"]);
      return { ...heras, rev: first + turn, chat: quickReplies === undefined ? part : { ...part, quick_replies: quickReplies }, ...over };
    },
    poll: (answered) => {
      turn += 1;
      const open = {
        ...sample, id: POLL, tag: POLL_TAG, rev: turn, since: new Date().toISOString(), asker: objectOf(heras["asker"]),
        native: { ...objectOf(sample["native"]), router_id: POLL_ROUTER },
      };
      if (!answered) return open;
      return { ...open, state: resolved["state"], stream: null, reason: resolved["reason"], answer: resolved["answer"], native: { ...objectOf(open["native"]), router_status: ANSWERED } };
    },
  };
}

// What stands under the point `at` of the window: the element there, by its test id, its tag and its words, and its box.
function under(page: Page, at: { x: number; y: number }): Promise<unknown> {
  return page.evaluate(({ x, y }) => {
    const found = document.elementFromPoint(x, y);
    if (found === null) return null;
    const box = found.getBoundingClientRect();
    return [found.getAttribute("data-testid"), found.tagName, found.textContent, box.left, box.top, box.width, box.height];
  }, at);
}

// The mouse rests at `at`, and the page hears so. The staging asks for a sync by telling the page that it was hidden
// and is shown, and a hidden page lays its cover over everything: an engine may tell that as the pointer's leaving
// the chat, some frames later, and tells its coming back with no move. A hand that rests leaves nothing. So after
// each such sync, and before hera's word is given, the mouse is moved a pixel and back, inside the ground it rests on.
async function rests(page: Page, at: { x: number; y: number }): Promise<void> {
  await page.mouse.move(at.x + 1, at.y);
  await page.mouse.move(at.x, at.y);
}

// The middle of `locator`'s box.
async function middle(locator: Locator): Promise<{ x: number; y: number }> {
  const at = await box(locator);
  return { x: at.x + at.width / 2, y: at.y + at.height / 2 };
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("aPinnedQuestionComesAndChangesOnlyWhereNoPointerRestsOnItsGround", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a mouse");
  test.setTimeout(RESTS_TEST_MS);
  const { page, seen, stage, poll } = await inTheChat(fresh);
  const bottom = page.getByTestId("chat-bottom"), list = page.getByTestId("chat-list"), panel = pinnedOf(page, POLL);
  try {
    // The mouse rests on the list, just over the bottom: on the strip that a panel would cover.
    const was = await box(bottom), lists = await box(list);
    const strip = { x: was.x + was.width / 2, y: was.y - INTO_THE_STRIP_PX }, high = { x: strip.x, y: lists.y + FROM_THE_TOP_PX };
    await page.mouse.move(strip.x, strip.y);
    const stood = await under(page, strip);
    stage.say([poll(false)]);
    await stage.sync();
    await rests(page, strip);
    stage.give();
    // The question is the page's: its row is in the list beside the chat. And nothing came to the bottom.
    await expect(rowOf(page, POLL), "the poll's row, beside the chat").toBeVisible({ timeout: ACT_WAIT_MS });
    await page.waitForTimeout(HELD_MS);
    await expect(panel, "no panel came under the resting mouse").toHaveCount(0);
    expect(await under(page, strip), "what stands under the mouse").toEqual(stood);
    expect(await box(bottom), "the bottom's box").toEqual(was);
    // The mouse moves within that ground: nothing comes. It leaves the ground, for the list's head: the panel comes.
    await page.mouse.move(strip.x + 40, strip.y - 2);
    await page.waitForTimeout(HELD_MS);
    await expect(panel).toHaveCount(0);
    await page.mouse.move(high.x, high.y);
    await expect(panel, "the panel, once the mouse has left its ground").toBeVisible({ timeout: ACT_WAIT_MS });
    await expect(panel).toHaveAttribute("data-bar", "options");
    const taller = await box(bottom);
    expect(taller.y, "the bottom's top, with the panel").toBeLessThan(was.y - INTO_THE_STRIP_PX);

    // Answered elsewhere while the mouse rests on its first option: the options stand, and take nothing.
    const option = panel.getByTestId("option").first();
    const on = await middle(option);
    await page.mouse.move(on.x, on.y);
    const options = await panel.getByTestId("option").count(), optionStood = await under(page, on), written = itemWrites(seen).length;
    stage.say([poll(true)]);
    await stage.sync();
    await rests(page, on);
    stage.give();
    await expect(rowOf(page, POLL), "the answered poll has left the list beside the chat").toHaveCount(0, { timeout: ACT_WAIT_MS });
    await page.waitForTimeout(HELD_MS);
    await expect(panel, "the panel as it stood, under the resting mouse").toHaveAttribute("data-bar", "options");
    await expect(panel.getByTestId("option")).toHaveCount(options);
    expect(await under(page, on), "what stands under the mouse").toEqual(optionStood);
    expect(await box(bottom), "the bottom's box").toEqual(taller);
    await page.mouse.click(on.x, on.y);
    await page.waitForTimeout(HELD_MS);
    expect(itemWrites(seen).slice(written), "a press on the option that is no longer one wrote nothing").toEqual([]);
    await expect(panel).toHaveAttribute("data-bar", "options");
    // The mouse leaves: the panel says that the question is resolved.
    await page.mouse.move(high.x, high.y);
    await expect(panel, "the panel, once the mouse has left").toHaveAttribute("data-bar", "resolved", { timeout: ACT_WAIT_MS });
    await expect(panel.getByTestId("option")).toHaveCount(0);
    expect(itemWrites(seen).slice(written), "nothing was written to any item").toEqual([]);
  } finally {
    await stage.end();
  }
});

test("aPanelComesAtOnceWhereTheMouseRestsFarFromItsGround", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a mouse");
  test.setTimeout(RESTS_TEST_MS);
  const { page, stage, poll } = await inTheChat(fresh);
  try {
    const lists = await box(page.getByTestId("chat-list"));
    const high = { x: lists.x + lists.width / 2, y: lists.y + FROM_THE_TOP_PX };
    await page.mouse.move(high.x, high.y);
    const stood = await under(page, high);
    stage.say([poll(false)]);
    await stage.sync();
    await rests(page, high);
    stage.give();
    await expect(pinnedOf(page, POLL), "the panel, with the mouse at rest far over it").toBeVisible({ timeout: ACT_WAIT_MS });
    expect(await under(page, high), "what stands under the mouse, which a chat away from its end keeps where it is").toEqual(stood);
  } finally {
    await stage.end();
  }
});

test("theChatsChipsComeAndChangeOnlyWhereNoPointerRestsOnTheirGround", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a mouse");
  test.setTimeout(RESTS_TEST_MS);
  const { page, seen, stage, chatWith } = await inTheChat(fresh);
  const chat = page.getByTestId("chat"), chips = page.getByTestId("chip");
  try {
    // The mouse rests far from the bottom: hera's chips come at once.
    const lists = await box(page.getByTestId("chat-list"));
    const high = { x: lists.x + lists.width / 2, y: lists.y + FROM_THE_TOP_PX };
    await page.mouse.move(high.x, high.y);
    stage.say([chatWith({}, ["Yes", "No"])]);
    await stage.sync();
    await rests(page, high);
    stage.give();
    await expect(chips, "hera's chips").toHaveText(["Yes", "No"], { timeout: ACT_WAIT_MS });

    // The mouse rests on the first chip. hera's next word has other chips, and the chat out of the stream.
    const on = await middle(chips.first());
    await page.mouse.move(on.x, on.y);
    const stood = await under(page, on), posted = seen.paths("POST").length;
    stage.say([chatWith({ stream: null }, ["Keep", "Drop"])]);
    await stage.sync();
    await rests(page, on);
    stage.give();
    // That word is the page's: the control under the composer, which stands on other ground, is Next now.
    await expect(chat, "the chat is out of the stream").toHaveAttribute("data-bottom", "next", { timeout: ACT_WAIT_MS });
    await expect(page.getByTestId("chat-next"), "Next, whose ground the mouse does not rest on").toBeVisible();
    await page.waitForTimeout(HELD_MS);
    await expect(chips, "the chips as they stood, under the resting mouse").toHaveText(["Yes", "No"]);
    expect(await under(page, on), "what stands under the mouse").toEqual(stood);
    await page.mouse.click(on.x, on.y);
    await page.waitForTimeout(HELD_MS);
    expect(seen.paths("POST").slice(posted).filter((path) => !path.endsWith("/presence")), "a press on the chip that is no longer one sent nothing").toEqual([]);
    await expect(chips).toHaveText(["Yes", "No"]);
    // The mouse leaves: the chips are hera's newest.
    await page.mouse.move(high.x, high.y);
    await expect(chips, "the chips, once the mouse has left").toHaveText(["Keep", "Drop"], { timeout: ACT_WAIT_MS });
  } finally {
    await stage.end();
  }
});

test("nextDoesNotTakeDoneForNowsPlaceUnderAMouseThatRestsOnIt", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a mouse");
  test.setTimeout(RESTS_TEST_MS);
  const { page, seen, stage, id, chatWith } = await inTheChat(fresh);
  const chat = page.getByTestId("chat"), done = page.getByTestId("done-for-now"), next = page.getByTestId("chat-next");
  try {
    const on = await middle(done);
    await page.mouse.move(on.x, on.y);
    const stood = await under(page, on), posted = seen.paths("POST").length;
    stage.say([chatWith({ stream: null })]);
    await stage.sync();
    await rests(page, on);
    stage.give();
    await expect(chat, "the chat is out of the stream").toHaveAttribute("data-bottom", "next", { timeout: ACT_WAIT_MS });
    await page.waitForTimeout(HELD_MS);
    await expect(done, "Done for now as it stood, under the resting mouse").toBeVisible();
    await expect(next).toHaveCount(0);
    expect(await under(page, on), "what stands under the mouse").toEqual(stood);
    await page.mouse.click(on.x, on.y);
    await page.waitForTimeout(HELD_MS);
    expect(seen.paths("POST").slice(posted).filter((path) => !path.endsWith("/presence")), "a press on the button that is no longer Done for now wrote nothing").toEqual([]);
    await expect(chat, "and left nothing").toHaveAttribute("data-item", id);
    // The mouse leaves the button: Next stands there.
    const lists = await box(page.getByTestId("chat-list"));
    await page.mouse.move(lists.x + lists.width / 2, lists.y + FROM_THE_TOP_PX);
    await expect(next, "Next, once the mouse has left the button").toBeVisible({ timeout: ACT_WAIT_MS });
    await expect(done).toHaveCount(0);
  } finally {
    await stage.end();
  }
});

test("aFingerIsNoRestingPointerAndAPanelComesUnderWhereItTapped", async ({ fresh }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: a finger");
  test.setTimeout(RESTS_TEST_MS);
  const { page, stage, poll } = await inTheChat(fresh);
  try {
    const was = await box(page.getByTestId("chat-bottom"));
    const strip = { x: was.x + was.width / 2, y: was.y - INTO_THE_STRIP_PX };
    await page.touchscreen.tap(strip.x, strip.y);
    // And a mouse told of on such a device, as a test's click is made of one, is no pointer at rest either: the
    // device says that nothing of it hovers and its one pointer is coarse.
    expect(await page.evaluate(() => matchMedia("(hover: none) and (pointer: coarse)").matches), "the phone project's device").toBe(true);
    stage.say([poll(false)]);
    await stage.sync();
    await rests(page, strip);
    stage.give();
    await expect(pinnedOf(page, POLL), "the panel, over the strip that the finger tapped").toBeVisible({ timeout: ACT_WAIT_MS });
    expect((await box(page.getByTestId("chat-bottom"))).y, "the bottom's top, with the panel").toBeLessThan(was.y - INTO_THE_STRIP_PX);
  } finally {
    await stage.end();
  }
});

// J139 for a chat's bottom on a phone (the lead's word of 2026-12-04): a finger is no resting pointer, and what
// guards a tap there is the bottom's wait. What hera's word moved waits the rest time, 600 ms, as a row that another
// hand brought under a finger does in the list, and no longer the settle time, 300 ms, which is his own act's. hera's
// chips, staged in the answer of the page's own sync, come under a clock that stands: they are drawn waiting; at the
// settle time's end they wait still, and a finger's tap on one sends nothing; a millisecond short of the rest time
// they wait; and at its end they take a tap. None is given them then: the case writes nothing.
test("onAPhoneHerasChipsTakeNoTapForTheRestTimeAndNotTheSettleTimeAlone", async ({ fresh }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: a finger");
  test.setTimeout(RESTS_TEST_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  const { page, seen, stage, chatWith } = await inTheChat(fresh);
  const chips = page.getByTestId("chip");
  try {
    expect([SETTLE_MS, REST_MS]).toEqual([300, 600]);
    stage.say([chatWith({}, ["Yes", "No"])]);
    await stage.sync();
    await stopClock(page);
    stage.give();
    await expect(chips, "hera's chips").toHaveText(["Yes", "No"], { timeout: ACT_WAIT_MS });
    await expect(chips.first(), "drawn waiting as they come").toBeDisabled();
    const posted = seen.paths("POST").length;
    // The settle time has passed: his own act's time, and not the time of what came by hera's word.
    await page.clock.runFor(SETTLE_MS);
    await expect(chips.first(), "waiting still at the settle time's end").toBeDisabled();
    const on = await middle(chips.first());
    await page.touchscreen.tap(on.x, on.y);
    await page.clock.runFor(REST_MS - SETTLE_MS - 1);
    await expect(chips.first(), "waiting a millisecond short of the rest time").toBeDisabled();
    expect(seen.paths("POST").slice(posted).filter((path) => !path.endsWith("/presence")), "the tap inside the rest time sent nothing").toEqual([]);
    await page.clock.runFor(1);
    await expect(chips.first(), "at the rest time's end the chip takes a tap").toBeEnabled();
    await expect(chips.last()).toBeEnabled();
    expect(seen.paths("POST").slice(posted).filter((path) => !path.endsWith("/presence")), "and nothing was sent in all").toEqual([]);
  } finally {
    await page.clock.resume();
    await stage.end();
  }
});
