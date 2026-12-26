// What a resync leaves of an item it did not bring (C1.6; CC-195; the review
// of 2026-12-14), against the fixture fleet, in every engine: a personal
// chat's draft is in the page's store, and a message John sent it without a
// network waits in the outbox; hera answers the page's cursor 410, so
// the page replaces its cache from the open items, which do not name the
// chat; the page then asks hera of the chat by its id (`GET /v1/items?ids=`),
// and keeps the draft and the message only where hera names the chat as one
// that is not Positron's. Where she names it as a Positron chat, no store
// holds a word of either when the page is live again.
//
// The fleet has no session that turns Positron in a run (as
// e2e/notify-here.spec.ts says of its own case), and its gateway keeps every
// event, so it answers no cursor 410. Both are the test's own doing, in
// hera's answers on their way to the page: the first sync of a load is
// answered 410 `resync` (C2.5), in the body's form of C0.6; the open items
// are hera's own without the chat, as if it had left the stream; and of the
// read by ids the first is hera's own, the chat a personal one, and the
// second is hera's own with the chat made a Positron chat out of the stream.
// Every request is the page's own, signed, and reaches hera as it stands,
// but the sends of a message (POST of a chat's `/messages`), which stay cut
// off for the whole case, as without a network: the message waits in the
// outbox throughout, and hera is sent nothing of it.
//
// The page is loaded at the stream each time, away from the chat's own
// screen, so that nothing but the resync and its settling reads the chat:
// the chat's screen would ask hera for the chat whole, and hera would answer
// with the personal chat it still is.
//
// What the page keeps is read from the page itself (`dump`, `kept`): every
// record of its database. The case types nothing into a session: it opens
// dev-menu's chat by `Chat with the session`, which has hera open the chat,
// or make it, and types nothing (C3.4), as chat.spec.ts's
// `aPersonalChatsDraftSurvivesAReload` does, and hera takes no message of
// it. It leaves dev-menu with a question declared, and nothing held and nothing
// waiting.
import type { Page, Route } from "@playwright/test";
import { cutByALoad, expect, LIVE_WAIT_MS, paced, takeLines, test } from "./fixtures";
import { answered, listedChat, openSessionChat, ownDevice } from "./support/chat";
import { readEnv } from "./support/env";
import { declareAtADialog } from "./support/fleet";
import { asksAlone, dump, goOffline, goOnline, kept, live, member, outbox, takeTheCut } from "./support/page";

const MENU = "dev-menu";
// What John leaves half written in the chat's composer.
const DRAFT = "half a thought, before the turn";
// What he sent the chat while hera could not be reached, which waits in the outbox.
const QUEUED = "A message that waits, written before the turn.";
// The line a browser writes for an answer of 410, which the guard holds until the test that brought it about takes it.
const GONE_LINE = "Failed to load resource: the server responded with a status of 410 (Gone)";
// C2.5's refusal of a cursor too far behind, as C0.6 spells it.
const RESYNC = { error: { code: "resync", reason: "Too far behind: reloading.", args: { oldest: 1, head: 1 }, retry_after_s: null } };
// How long the page has, once it is live, to have asked hera of the chat and settled it.
const SETTLED_WAIT_MS = 15_000;
// The case pairs a device, opens a chat and loads the page twice more.
const SWEEP_TEST_MS = 240_000;

// What the test makes of hera's answers, and what it notes of the page's requests.
interface Away {
  // How many syncs are still to be answered 410: the next that many.
  gone: number;
  // Whether hera's answer by ids names the chat as a Positron chat out of the stream.
  turned: boolean;
  // How many reads of the open items the page has made.
  opens: number;
  // The ids of each read by ids that names the chat.
  asked: string[][];
}

// hera's answer with `change` made of its JSON, as `alter` of support/page.ts passes one on.
async function changed(route: Route, change: (json: Record<string, unknown>) => unknown): Promise<void> {
  const response = await route.fetch();
  let heras: unknown;
  try {
    heras = response.ok() ? await response.json() : undefined;
  } catch {
    heras = undefined;
  }
  if (typeof heras !== "object" || heras === null || Array.isArray(heras)) return route.fulfill({ response });
  const headers = Object.fromEntries(Object.entries(response.headers()).filter(([name]) => !["content-length", "content-encoding"].includes(name.toLowerCase())));
  return route.fulfill({ status: response.status(), headers, body: JSON.stringify(change(heras as Record<string, unknown>)) });
}

// The items of an answer, each an object or left as it is.
function itemsOf(answer: Record<string, unknown>): unknown[] {
  const items: unknown = answer["items"];
  if (!Array.isArray(items)) throw new Error("hera's answer holds no list of items");
  const list: unknown[] = items;
  return list;
}

// From now on, for `page`: the syncs, the open items and the reads by ids are answered as the head of this file says, by what `away` holds.
async function whileAway(page: Page, chatId: string): Promise<Away> {
  const away: Away = { gone: 0, turned: false, opens: 0, asked: [] };
  await page.route("**/v1/sync*", (route) => {
    if (route.request().method() !== "GET" || away.gone === 0) return route.continue();
    away.gone -= 1;
    return route.fulfill({ status: 410, contentType: "application/json", body: JSON.stringify(RESYNC) });
  });
  await page.route((url) => url.pathname === "/v1/items", (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (route.request().method() !== "GET") return route.continue();
    if (query.get("state") === "open") {
      away.opens += 1;
      return changed(route, (answer) => ({ ...answer, items: itemsOf(answer).filter((one) => member(one, "id") !== chatId) }));
    }
    const ids = (query.get("ids") ?? "").split(",");
    if (!ids.includes(chatId)) return route.continue();
    away.asked.push(ids);
    if (!away.turned) return route.continue();
    return changed(route, (answer) => ({
      ...answer,
      items: itemsOf(answer).map((one) => (typeof one === "object" && one !== null && member(one, "id") === chatId
        ? { ...one, positron: true, stream: null, state: "resolved_elsewhere" } : one)),
    }));
  });
  return away;
}

// From now on every send of a message stays cut off for `page`, as handover.spec.ts keeps its sends: a route of the page's own.
async function keepSendsCutOff(page: Page): Promise<void> {
  await page.route((url) => url.pathname.endsWith("/messages"), (route) => (route.request().method() === "POST" ? route.abort("internetdisconnected") : route.fallback()));
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// The page loaded anew at the stream, its first sync answered 410, and live after the resync.
async function loadedFarBehind(page: Page, away: Away): Promise<void> {
  const opens = away.opens;
  away.gone = 1;
  await paced(page);
  await page.goto("/stream");
  await live(page);
  expect(away.gone, "the load's first sync was answered 410").toBe(0);
  expect(away.opens, "the page read the open items once, for its resync").toBe(opens + 1);
}

test("aResyncKeepsAPersonalChatsWordsAndLeavesNoWordOfOneThatTurnedPositron", async ({ fresh, guard, browserName }) => {
  test.setTimeout(SWEEP_TEST_MS);
  const declared = await declareAtADialog();
  const { page, seen } = await ownDevice(fresh, 0);
  await asksAlone(page, MENU, declared);
  await openSessionChat(page, MENU);
  const id = (await page.getByTestId("chat").getAttribute("data-item")) ?? "";
  expect(id).toMatch(/^chat:/);
  const draft = (): Promise<unknown> => kept(page, "drafts", "draft:" + id);
  const owed = (): Promise<unknown> => kept(page, "cache", "owed");
  // Without a network he sends the chat a message, which the outbox keeps, and leaves another half written, which is the chat's draft.
  await keepSendsCutOff(page);
  await goOffline(page);
  await page.getByTestId("composer").fill(QUEUED);
  await page.getByTestId("send").click();
  await expect.poll(() => outbox(page), "the outbox keeps the message").toMatchObject([{ kind: "message", target: id, text: QUEUED }]);
  await page.getByTestId("composer").fill(DRAFT);
  await expect.poll(draft, "the draft is stored").toBe(DRAFT);
  await goOnline(page);
  const away = await whileAway(page, id);

  // The chat as hera holds it, a personal one: the page asks of it once, and its words stay.
  await loadedFarBehind(page, away);
  await expect.poll(() => away.asked, { message: "the page asked hera of the chat", timeout: SETTLED_WAIT_MS }).toEqual([[id]]);
  await expect.poll(owed, { message: "nothing is owed once hera has answered", timeout: SETTLED_WAIT_MS }).toBeUndefined();
  expect(await draft(), "a personal chat's draft outlives the resync").toBe(DRAFT);
  expect(await outbox(page), "and so does the message that waits for it").toMatchObject([{ kind: "message", target: id, text: QUEUED }]);
  expect(await page.getByTestId("freshness").getAttribute("data-state")).toBe("live");

  // The chat turned Positron and left the stream while the page was away: no store holds a word of the draft or of the message.
  away.turned = true;
  await loadedFarBehind(page, away);
  await expect.poll(() => away.asked, { message: "the page asked hera of the chat again", timeout: SETTLED_WAIT_MS }).toEqual([[id], [id]]);
  await expect.poll(() => outbox(page), { message: "the message of the chat that turned Positron waits no more", timeout: SETTLED_WAIT_MS }).toEqual([]);
  await expect.poll(draft, { message: "the draft of the chat that turned Positron is gone", timeout: SETTLED_WAIT_MS }).toBeUndefined();
  await expect.poll(owed, { message: "nothing is owed once hera has answered", timeout: SETTLED_WAIT_MS }).toBeUndefined();
  const all = await dump(page);
  for (const words of [DRAFT, QUEUED]) expect(all, "nothing the page keeps holds " + words).not.toContain(words);
  expect(await page.getByTestId("freshness").getAttribute("data-state")).toBe("live");
  // A third load, by the cursor the resync left, asks nothing of the chat: it is settled.
  await paced(page);
  await page.reload();
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
  expect([away.asked.length, await draft(), await owed(), await outbox(page)]).toEqual([2, undefined, undefined, []]);
  await expect(listedChat(page)).toHaveCount(0);
  // hera was sent no message; the two 410s and the cut requests are the test's own doing.
  expect(answered(seen), "the sends stayed cut off, and hera answered none").toEqual([]);
  expect(takeLines(guard, GONE_LINE), "the lines of the two 410s (" + browserName + ")").toBe(2);
  takeTheCut(guard, browserName);
  // WebKit refuses a request that a page begins while a load of that page is under way, sends nothing, and writes a line that the guard
  // keeps where the request is a write (fixtures.ts, CUT_BY_A_LOAD): a page that one of this case's loads leaves may begin one more send
  // of the message that waits, which the case keeps cut off in any event. Those lines are taken, however many, and no other error is.
  const others = guard.errors.filter((error) => cutByALoad(error)?.pathname.endsWith("/messages") !== true);
  guard.errors.splice(0, guard.errors.length, ...others);
});
