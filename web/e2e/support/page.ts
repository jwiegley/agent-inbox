// What a test does to a page of the client, and reads of it, beyond what the
// fixtures give: the page told that it is hidden or shown; the page cut off
// from hera and let back; one answer of hera's lost on its way to the page;
// an answer of hera's changed on its way; items that hera does not hold
// joined to the page's syncs, and a long list made of them; the calls of a
// context as they were made and answered; the page brought to the stream,
// live; a row of the stream found and opened; the hold set, read and put
// back; the engine's own reports for the filter's selects taken out of the
// guard; everything the page keeps, as one text, and the records of its
// outbox read from it; an answer given long ago and offline, which waits
// for John's review (the one set-back routine of the run); and
// what several specs find and do on the item's screen and a row: an option
// by its key, a row's mark `queued` and the answers it offers, the way back
// to the stream, a pointer held down, and a row swiped by a finger. And the
// waits of the page that a test respects, by the client's own constants,
// with the page's clock stopped and let pass for the tests that act inside
// one. And, for the cases of `Copy id` (J62): a clipboard that stands in for
// the browser's, which takes a copy or refuses it, and what the page's
// notice has said.
//
// Every interception here rests on the fixtures' rule that a page of an
// ordinary spec is controlled by no service worker (fixtures.ts,
// `pageWorker`): WebKit hands the requests of a controlled page to no route.
// A request that a route cuts is written to the console by Chromium, as an
// error, which the guard holds: the test takes those lines out with
// takeCutLines, at its end, since a line reaches the guard a moment after
// the request was cut.
import { expect } from "@playwright/test";
import type { BrowserContext, Locator, Page, Request, Route } from "@playwright/test";
import { SETTLE_MS } from "../../src/core/settle";
import { OUTBOX_WINDOW_MS } from "../../src/core/store/outbox";
import { CHANGED_SETTLE_MS, LIST_SETTLE_MS } from "../../src/core/stream/stillness";
import { fixture } from "../../test/support/node";
import { LIVE_WAIT_MS, paced, takeViolations, VISIBILITY } from "../fixtures";
import type { Guard } from "../fixtures";
import { digestOf, objectOf } from "./digest";

// Every call of the client to hera, the sync and the stream among them.
const CALLS = "**/v1/**";
// The database of the client and the store and key of John's settings (src/core/store/settings.ts).
const DATABASE = "inbox";
const SETTINGS = "settings";
// How long one wait for `live` lasts before goOnline says `online` again.
const ONLINE_AGAIN_MS = 3_000;

// Chromium's own lines in the console for a request that a route of this
// file cut: goOffline's, as a device without a network has it, and
// loseAnswerOnce's, a connection that was reset. WebKit writes nothing for
// either (measured with Playwright 1.64.1's builds).
const CUT_LINES: readonly string[] = [
  "Failed to load resource: net::ERR_INTERNET_DISCONNECTED",
  "Failed to load resource: net::ERR_CONNECTION_RESET",
];

// Every line that the guard's `console` holds for a request that goOffline or
// loseAnswerOnce cut is taken out of it, and their number given back, which
// is 0 in WebKit. A line of anything else stays, and fails the test.
export function takeCutLines(guard: Guard): number {
  const kept = guard.console.filter((written) => !CUT_LINES.includes(written));
  const taken = guard.console.length - kept.length;
  guard.console.splice(0, guard.console.length, ...kept);
  return taken;
}

// The lines that Chromium wrote for the requests a test cut are taken out of the guard: at least one there, and none in WebKit, which writes none.
export function takeTheCut(guard: Guard, engine: string): void {
  const taken = takeCutLines(guard);
  if (engine === "chromium") expect(taken, "Chromium's lines for the requests that were cut").toBeGreaterThan(0);
  else expect(taken, "WebKit writes no line for a request that was cut").toBe(0);
}

// The page is told that it is hidden, or that it is shown again, as the
// system tells one that goes to the background and comes back: the value
// that the fixtures' contexts read `document.visibilityState` and
// `document.hidden` from is set, and `visibilitychange` is dispatched. A
// page that was loaded reads `visible` until it is told otherwise.
export async function setVisibility(page: Page, state: "hidden" | "visible"): Promise<void> {
  await page.evaluate(({ name, value }) => {
    Reflect.set(window, name, value);
    document.dispatchEvent(new Event("visibilitychange"));
  }, { name: VISIBILITY, value: state });
}

// How long after it was hidden a page has made its first look at hera's build list and has its answer: the look
// is begun 250 ms after the hiding (`HIDE_LOOK_MS` of src/core/app/inboxApp.ts), and hera's loopback answers in a few.
const HIDE_LOOK_OVER_MS = 750;

// The page is put away, as a phone lies in a pocket: told that it is hidden, awaited until its line says so, its
// stream ended, and until the look that it makes at hera's build list as it is hidden is over. What a test does
// to hera after this, another bundle served among it, the page hears of at its next look, 20 s on, or when it is
// shown again, and not by the look of its hiding, which would be a matter of the machine's pace.
export async function putAway(page: Page): Promise<void> {
  await setVisibility(page, "hidden");
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "hidden");
  await page.waitForTimeout(HIDE_LOOK_OVER_MS);
}

// The page is told that it is shown again with John at it: in the same turn
// as the showing, a pointer moves over it. A page that is shown again with
// no input of his may reload by itself for an update in the moment after
// (src/core/app/unseen.ts); under his pointer it stays the page it was,
// which is what a test that goes on to read that page needs of it.
export async function shownAtHisHand(page: Page): Promise<void> {
  await page.evaluate((name) => {
    Reflect.set(window, name, "visible");
    document.dispatchEvent(new Event("visibilitychange"));
    document.dispatchEvent(new Event("pointermove"));
  }, VISIBILITY);
}

// What every call to hera meets while the page's context is offline.
function cut(route: Route): Promise<void> {
  return route.abort("internetdisconnected");
}

// The page loses hera, as a phone in a tunnel does: from now on every call
// of the page's context to hera fails as it does without a network. A route
// reaches no request that is already open, so the page is made hidden and
// shown again, which ends its stream and has it sync anew; and it is awaited
// until that sync has failed and the line reads `Offline`. It is the whole
// context that is offline, every page of the profile with this one, until
// goOnline.
export async function goOffline(page: Page): Promise<void> {
  await page.context().route(CALLS, cut);
  await setVisibility(page, "hidden");
  await setVisibility(page, "visible");
  const line = page.getByTestId("freshness");
  await expect(line, "the page's sync, cut off, waits out a delay").toHaveAttribute("data-state", "backoff", { timeout: LIVE_WAIT_MS });
  await expect(line).toHaveText(/^Offline/);
}

// The page finds hera again: goOffline's route is gone, the window is told
// `online`, which has the page skip the rest of the delay it waits out, and
// the line is awaited until it is live. A page that was between two delays
// when it was told hears nothing of it, so it is told again every 3 s until
// it is live: told in any other state, the page does nothing (7.4).
export async function goOnline(page: Page): Promise<void> {
  await page.context().unroute(CALLS, cut);
  const line = page.getByTestId("freshness");
  await expect(async () => {
    await page.evaluate(() => { window.dispatchEvent(new Event("online")); });
    await expect(line).toHaveAttribute("data-state", "live", { timeout: ONLINE_AGAIN_MS });
  }, "the page goes live once hera can be reached again").toPass({ timeout: LIVE_WAIT_MS });
}

// A request's body as JSON, as its text where it is no JSON, and null where it has none.
function bodyOf(request: Request): unknown {
  const text = request.postData();
  if (text === null) return null;
  try {
    const read: unknown = JSON.parse(text);
    return read;
  } catch {
    return text;
  }
}

export function pathOf(url: string): string {
  return URL.canParse(url) ? new URL(url).pathname : url;
}

// The first request of the page whose path ends with `pathEnds` reaches
// hera, which takes it, and its answer is lost: the page hears a connection
// that was reset, and nothing of what hera said. Only that one request is
// touched. The promise resolves once the answer is lost, with the body that
// the page sent, null for a request without one: call it, have the page
// send, and then await it. An awaited call that nothing follows waits for
// a request that is never made.
export function loseAnswerOnce(page: Page, pathEnds: string): Promise<{ body: unknown }> {
  let lost: (sent: { body: unknown }) => void = () => undefined;
  let failed: (error: unknown) => void = () => undefined;
  const taken = new Promise<{ body: unknown }>((resolve, reject) => {
    lost = resolve;
    failed = reject;
  });
  const routed = page.route((url) => url.pathname.endsWith(pathEnds), async (route) => {
    try {
      const body = bodyOf(route.request());
      await route.fetch();
      await route.abort("connectionreset");
      lost({ body });
    } catch (error) {
      failed(error);
    }
  }, { times: 1 });
  return routed.then(() => taken);
}

// From now on each call of the page that `urlGlob` names is answered with
// hera's own answer, its JSON changed by `change`: the request is the page's
// own, signed, and reaches hera as it stands. `change` gives the changed
// JSON, or a promise of it, where what it puts in must be computed first, as
// a digest is. An answer that is no success, or whose body is no JSON, is
// passed on as hera gave it. The glob is held against the whole URL, its
// query with it, so the sync's is `**/v1/sync*`; and it must name no stream
// (`/v1/stream`), whose answer never ends. The function that is given back
// ends the route.
export async function alter(page: Page, urlGlob: string, change: (json: unknown) => unknown): Promise<() => Promise<void>> {
  const answer = async (route: Route): Promise<void> => {
    const response = await route.fetch();
    let heras: unknown;
    try {
      heras = response.ok() ? await response.json() : undefined;
    } catch {
      heras = undefined;
    }
    if (heras === undefined) {
      await route.fulfill({ response });
      return;
    }
    // The body's length is the changed body's, and it is sent as it is written here.
    const headers = Object.fromEntries(Object.entries(response.headers())
      .filter(([name]) => !["content-length", "content-encoding"].includes(name.toLowerCase())));
    await route.fulfill({ status: response.status(), headers, body: JSON.stringify(await change(heras)) });
  };
  await page.route(urlGlob, answer);
  return () => page.unroute(urlGlob, answer);
}

// The read of the open items, among the requests of a page (`GET /v1/items?state=open`): what a page whose cache is
// fresh fills its list from before its first sync, as every newly paired device does, and what one far behind hera's
// head reads in the place of the log's past (src/core/net/sync.ts, "No replay of the past"; John's word of
// 2026-12-14). The rows on screen and the item of a tag are read at the same path, under other queries.
export function ofOpenItems(url: URL): boolean {
  return url.pathname === "/v1/items" && url.searchParams.get("state") === "open";
}

// From now on, for every page of `where`, a context or one page: hera's answer to the read of the open items is her
// own with each item given to `change` and what that makes of it in its place; an element that is no object, and an
// answer that is no success or holds no list, as hera gave it. A spec that changes the items a page takes of its
// syncs' events, so as to say which of hera's items are rows of a device's Inbox, changes them here in the same way:
// a newly paired device has its first rows of this read, and a sync from the head it gives brings no event of them.
export async function alterOpenItems(where: Page | BrowserContext, change: (item: Record<string, unknown>) => Record<string, unknown>): Promise<void> {
  await where.route(ofOpenItems, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    let heras: unknown;
    try {
      heras = response.ok() ? await response.json() : undefined;
    } catch {
      heras = undefined;
    }
    const items: unknown = typeof heras === "object" && heras !== null ? Reflect.get(heras, "items") : undefined;
    if (!Array.isArray(items)) return route.fulfill({ response });
    const made = items.map((one: unknown) => (typeof one === "object" && one !== null ? change(objectOf(one)) : one));
    const headers = Object.fromEntries(Object.entries(response.headers()).filter(([name]) => !["content-length", "content-encoding"].includes(name.toLowerCase())));
    return route.fulfill({ status: response.status(), headers, body: JSON.stringify({ ...objectOf(heras), items: made }) });
  });
}

// Every sync of a page, whatever its query; and where an item is read whole: its id follows.
const SYNCS = "**/v1/sync*";
const ITEM_PATH = "/v1/items/";

// A member of hera's answer that must be a list, or a number.
function listOf(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error("hera's answer holds no list where a test reads one");
  const list: unknown[] = value;
  return list;
}
function numberOf(value: unknown): number {
  if (typeof value !== "number") throw new Error("hera's answer holds no number where a test reads one");
  return value;
}

// A host that cannot be reached, and since when, as a wire time.
export interface Down { host: string; since: string }

// From now on `items` are joined to every sync of the page: each as an `item`
// event after hera's own, under a seq above the page's `next`, which is above
// the request's `after`, so that the page keeps it as it keeps any; in its
// snapshot form, without its context (C2.1); and counted in the page's
// `counts` in its run, a blocking one in the badge too, and, where hera's
// counts name the Inbox page's three sections (J82), in its section's, by
// its kind as hera counts it. With `down`, the
// items are those of a host that cannot be reached: the health names the
// host so, the counts give it the items, and the badge, which counts the
// blocking items of the hosts in reach alone (C2.6), stands as hera gave it.
// And hera, which holds none of them, is not asked for one whole: the read of
// each is answered here, with the item as it was given, its context with it,
// as hera answers a read (C3.2). The page keeps what it was given in its
// cache, so a test that joins items pairs a profile of its own. The function
// that is given back ends both routes. It is the one join of the run: the
// specs of the states that the fleet cannot reach (states.spec.ts) join
// their wire samples by it, and longStream its notices.
export async function join(page: Page, items: readonly Record<string, unknown>[], down?: Down): Promise<() => Promise<void>> {
  const inRun = (run: string): number => items.filter((item) => item["stream"] === run).length;
  // The section hera counts an item in (C2.6): the questions for a poll and a yes/no, the chats for a chat, the notices for every other kind.
  const sectionOf = (item: Record<string, unknown>): string => (item["kind"] === "poll" || item["kind"] === "yesno" ? "questions" : item["kind"] === "chat" ? "chats" : "notices");
  const inSection = (section: string): number => items.filter((item) => sectionOf(item) === section).length;
  const endSyncs = await alter(page, SYNCS, (answer) => {
    const sync = objectOf(answer), next = numberOf(sync["next"]), had = objectOf(sync["counts"]);
    const events = [
      ...listOf(sync["events"]),
      ...items.map((item, place) => ({ seq: next + 1 + place, at: sync["server_time"], type: "item", data: { ...item, seq: next + 1 + place, context: null } })),
    ];
    // The three sections' counts, where hera sent them: a gateway from before J82 sends none, and none is made up for it.
    const sections = Object.fromEntries(["questions", "chats", "notices"].filter((section) => typeof had[section] === "number")
      .map((section) => [section, numberOf(had[section]) + inSection(section)]));
    const counts = {
      ...had, unread: numberOf(had["unread"]) + items.length, blocking: numberOf(had["blocking"]) + inRun("blocking"), rest: numberOf(had["rest"]) + inRun("rest"), ...sections,
    };
    // The badge counts the blocking items of the hosts in reach alone (C2.6).
    if (down === undefined) return { ...sync, events, counts: { ...counts, badge: numberOf(had["badge"]) + inRun("blocking") } };
    const health = objectOf(sync["health"]);
    const host = { host: down.host, reachable: false, since: down.since, open_items: items.length, blocking_items: inRun("blocking") };
    return {
      ...sync, events, counts: { ...counts, unreachable: { ...objectOf(had["unreachable"]), [down.host]: items.length } },
      health: { ...health, hosts: [...listOf(health["hosts"]), host] },
    };
  });
  const byId = new Map(items.map((item) => [String(item["id"]), item]));
  const named = (url: URL): Record<string, unknown> | undefined => (url.pathname.startsWith(ITEM_PATH) ? byId.get(url.pathname.slice(ITEM_PATH.length)) : undefined);
  const joined = (url: URL): boolean => named(url) !== undefined;
  const whole = (route: Route): Promise<void> => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ item: named(new URL(route.request().url())) }),
  });
  await page.route(joined, whole);
  return async () => {
    await page.unroute(joined, whole);
    await endSyncs();
  };
}

// A poll that hera asks otherwise under the same id, brought to `page` by its syncs as `join` brings an item: no
// question of the fleet's changes so, since a session's own call stands under one id until it is answered. It is the
// wire sample of a poll, blocking, asked now; `changes` has the next sync say it one revision on
// with another question and one option less, and `end` ends the joining. The page is hidden and shown for each sync.
export async function aPollThatChanges(page: Page): Promise<{ id: string; changes: () => Promise<void>; end: () => Promise<void> }> {
  const sample = { ...objectOf(JSON.parse(fixture("c17-poll")) as unknown), since: new Date().toISOString() };
  const said = async (over: Record<string, unknown>): Promise<() => Promise<void>> => {
    const item = { ...sample, ...over };
    const end = await join(page, [{ ...item, display_digest: await digestOf({ item }) }]);
    await setVisibility(page, "hidden");
    await setVisibility(page, "visible");
    return end;
  };
  let end = await said({});
  return {
    id: String(objectOf(sample)["id"]),
    changes: async () => {
      await end();
      end = await said({ rev: 2, ask: "Archive the old index as well?", options: listOf(objectOf(sample)["options"]).slice(1) });
    },
    end: () => end(),
  };
}

// The wire sample that a long list's rows are made of: a notice, which offers no answer.
const NOTICE = "history-read";
// How far apart the rows' `since` stand, so that the list keeps them in the order they were made.
const BETWEEN_ROWS_MS = 1_000;
// The wire sample that a long list's questions are made of, a routine poll; and how far ahead of now the first of
// them is said to have been asked, so that each stands above whatever the fleet asks during a test: a section's
// newest row stands first (J82, J94).
const POLL = "c17-poll";
const AHEAD_MS = 3_600_000;

// From now on the page's syncs bring `rows` notices beside hera's own items
// (`join`), so that the stream's list is as long: each the wire sample
// `history-read` as an open notice in the run `rest`, where the sample
// itself is one that was marked read and stands in no run, with an id, a
// tag and a dedupe key of its own, numbered from 1, a `since` a second after
// the one before it, and the digest that is its own by the client's own
// function (C5.1). Each is said by its session alone: the sample's asker is
// a conductor's, and what a steward or a conductor says is no row of the
// Inbox since J125 (John's word of 2026-12-03), so a list made of the sample
// as it is would be no longer than before. They are items of the host `hera`, which a gateway
// without the fixture fleet reports as out of reach, their rows then
// gathered under its group and not drawn: a test of them needs the fleet.
// hera holds none of them, so a test sends no write for one. The function
// that is given back ends it; the page keeps the rows it was given, in its
// cache, so the test pairs a profile of its own.
//
// With `questions`, as many polls are joined besides, which stand above
// every question that the fleet asks (J82: the questions are the list's first
// section, and a section's newest row stands first): each the wire sample
// `c17-poll`, a routine poll of three options, with an id, a tag and a
// router row of its own and a `since` an hour and more ahead of now, the one
// asked last first. A test that needs a question of the fleet's own low on
// the screen, a row's height and more under the list's top, puts them above
// it. hera holds none of them either.
export async function longStream(page: Page, rows: number, questions: number = 0): Promise<() => Promise<void>> {
  const read: unknown = JSON.parse(fixture(NOTICE));
  const sample = objectOf(read), since = Date.parse(String(sample["since"]));
  const notices = await Promise.all(Array.from({ length: rows }, async (_, place) => {
    const number = (place + 1).toString(16);
    const item = {
      ...sample, id: "page:" + number.padStart(32, "0"), tag: number.padStart(16, "0"), since: new Date(since + place * BETWEEN_ROWS_MS).toISOString(),
      native: { ...objectOf(sample["native"]), dedupe_key: number.padStart(64, "0") }, state: "open", stream: "rest", reason: null,
      asker: { ...objectOf(sample["asker"]), conductor: null, steward: null },
    };
    return { ...item, display_digest: await digestOf({ item }) };
  }));
  const asked: unknown = JSON.parse(fixture(POLL));
  const poll = objectOf(asked), ahead = Date.now() + AHEAD_MS;
  const polls = await Promise.all(Array.from({ length: questions }, async (_, place) => {
    const number = (place + 1).toString(16), router = number.padStart(12, "f");
    const item = {
      ...poll, id: "qna:" + router, tag: number.padStart(16, "f"), since: new Date(ahead + place * BETWEEN_ROWS_MS).toISOString(),
      native: { ...objectOf(poll["native"]), router_id: router },
    };
    return { ...item, display_digest: await digestOf({ item }) };
  }));
  return join(page, [...notices, ...polls]);
}

export interface Watched {
  // The bodies of the requests made so far by `method` to a path that ends with `pathEnds`, in order; null for one without a body.
  bodies(method: string, pathEnds: string): unknown[];
  // What those requests were answered, in order: an answer joins once its body has been read, its `json` null where it is no JSON.
  responses(method: string, pathEnds: string): { status: number; json: unknown }[];
  // The path of every request made so far by `method`, in order.
  paths(method: string): string[];
}

// Every request of `context` from now on, and every answer to one, a request
// that a route answered or cut among them. A request is noted as it is made;
// an answer a moment after it arrived, so a test that expects one polls
// (`expect.poll`). A request that got no answer has none here.
export function watch(context: BrowserContext): Watched {
  const asked: { method: string; path: string; body: unknown }[] = [];
  const answered: { method: string; path: string; status: number; json: unknown }[] = [];
  context.on("request", (request) => {
    asked.push({ method: request.method(), path: pathOf(request.url()), body: bodyOf(request) });
  });
  context.on("response", (response) => {
    const request = response.request();
    const note = (json: unknown): void => {
      answered.push({ method: request.method(), path: pathOf(request.url()), status: response.status(), json });
    };
    // Only a JSON body is read: the stream's never ends.
    if ((response.headers()["content-type"] ?? "").startsWith("application/json")) void response.json().then(note, () => { note(null); });
    else note(null);
  });
  const named = <T extends { method: string; path: string }>(all: readonly T[], method: string, pathEnds: string): T[] =>
    all.filter((one) => one.method === method && one.path.endsWith(pathEnds));
  return {
    bodies: (method, pathEnds) => named(asked, method, pathEnds).map((one) => one.body),
    responses: (method, pathEnds) => named(answered, method, pathEnds).map((one) => ({ status: one.status, json: one.json })),
    paths: (method) => asked.filter((one) => one.method === method).map((one) => one.path),
  };
}

// The path of the answer call of the item `id`.
export function answerPath(id: string): string {
  return "/v1/items/" + id + "/answer";
}

// The rows' read of their text that names the item `id`, and the read of that item whole.
export function rowReadsOf(id: string): (url: URL) => boolean {
  return (url) => url.pathname === "/v1/items" && (url.searchParams.get("ids") ?? "").split(",").includes(id);
}
export function wholeReadsOf(id: string): (url: URL) => boolean {
  return (url) => url.pathname === "/v1/items/" + id;
}

// The writes to items among what `seen` noted: the path of every POST under
// `/v1/items/`, in order, an answer's, a Reply's, a Chat's, a Mark read's
// and a steward's More and Drop among them. A test that says nothing was
// written to any item holds this list, and not one verb's alone.
export function itemWrites(seen: Watched): string[] {
  return seen.paths("POST").filter((path) => path.startsWith("/v1/items/"));
}

// The form of the id that a signed write which is no answer and no message
// names (C3.1's `write_id`): a lowercase UUID v4 that the page makes anew
// for each such write, a mark, an undo, a steward's call, an approval, a
// change of the push subscription and a chat opened without a hold among
// them. A spec that reads such a body names the key by
// `expect.stringMatching(WRITE_ID)`.
export const WRITE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// The waits and the times that the specs of the stream and the item share.
// How long one action of a test's page may take: a control that never comes
// fails its own step, and not the whole test.
export const ACT_WAIT_MS = 20_000;
// How long a row has to come or to go after the fleet was asked: a pass by
// hand is made at once, and the fleet's loop scans every 60 s.
export const ROW_WAIT_MS = 90_000;
// How long hera has to say a question just asked or declared a second time
// (web/README.md, "The waits a spec respects", "hera says a question just
// declared twice"): its item comes at one revision and goes to the next
// within seconds, in the runs seen within some ten of the asking, and a
// Positron row whose text was read at the first is drawn withheld again at
// the second, until its text is read anew. A case that follows one
// question's row lets hera say all of it first, and takes the row that
// stands then.
export const SECOND_WORD_MS = 12_000;
// The hold of a test that undoes, in seconds; how long hera has to take a
// write; and how long an applied write has to be recorded and typed.
export const HOLD_S = 5;
export const WRITE_WAIT_MS = 15_000;
export const RECORDED_WAIT_MS = 20_000;

// hera's line for an answer that it recorded (C11): the outcome, as the strip reads it. The strip's own line stands
// from the hold's end until the outcome takes its place (core/item/strip.ts, AFTER_HOLD_MS), so that a line in the
// strip is no sign that the outcome has come: its words are.
export const RECORDED = "\u2713 Recorded";

// hera's word that the hold `hold` was cancelled, awaited: what it answered the page's Undo of it.
export async function cancelled(seen: Watched, hold: string): Promise<void> {
  await expect.poll(() => seen.responses("DELETE", "/v1/holds/" + hold), { message: "hera cancelled the hold " + hold, timeout: WRITE_WAIT_MS })
    .toEqual([{ status: 200, json: expect.objectContaining({ state: "cancelled" }) }]);
}
// A hand's time between an item's drawing and a key. The page takes a key for
// a screen once the frame that drew it is painted; and an item that took
// another's place keeps its controls waiting, its keys with them, for 300 ms
// that begin with that frame.
export const HAND_MS = 800;

// The waits of the page that a test respects (web/README.md, "The waits a
// spec respects"), each the client's own constant, so that a spec names the
// wait it means and holds no number of its own: for LIST_SETTLE_MS after a
// row came to its place in the list, or its writes grew where it stands, the
// row's controls that start a write take nothing (src/core/stream/stillness.ts);
// for CHANGED_SETTLE_MS after a row was drawn anew for a version with another
// digest, no way to a write of it takes anything, a key among them (the same
// file); and for SETTLE_MS after what can be answered on the item's screen
// changed, its first drawing among them, its controls and its keys take
// nothing (src/core/settle.ts, src/core/item/screenModel.ts).
export { CHANGED_SETTLE_MS, LIST_SETTLE_MS, SETTLE_MS };
// What a test that lets real time pass for one of those waits gives it
// beyond its length: the page draws once more when the wait has had its time.
export const PAST_A_WAIT_MS = 300;

// Real time passed until a wait of the page's of `ms` has had its time, for
// a test that acts only after it.
export async function waitedOut(page: Page, ms: number): Promise<void> {
  await page.waitForTimeout(ms + PAST_A_WAIT_MS);
}

// How far ahead of now the page's clock is stopped: Playwright's clock stops
// at a time that is not behind it. Now is the later of the test's clock and
// the page's own, which runs ahead of the test's once a test has let more of
// it pass than passed meanwhile, and is resumed from where it stood.
const STOPPED_AHEAD_MS = 1_000;

// The clock of a page whose context took Playwright's clock before its first
// page (`await fresh.clock.install()`), stopped: from now on the page's
// `Date.now()` stands and none of its timers runs, but as letPass moves
// them. So a test acts inside one of the page's waits for as long as it
// likes, whatever the machine's load, and ends the wait when it means to.
// What hera is asked meanwhile is signed by the stopped clock, and hera takes
// a signature made within 60 s of its own: a test stops the clock only once
// the fleet has drawn what it waits for, and for seconds.
export async function stopClock(page: Page): Promise<void> {
  const pages = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(Math.max(Date.now(), pages) + STOPPED_AHEAD_MS);
}

// The stopped clock of the page moved on by `ms`, its timers that fall due run; it stands again after.
//
// One thing of the page runs by no clock of the page's: the list closing up after a row that left by his own
// press (J114, src/ui/look/slide.ts), an animation the engine times itself, SLIDE_MS long, on whose way a row
// takes no pointer. Under a clock that runs it is over well inside the shortest wait a test lets pass here, the
// list's settle time; so it is waited out first, by the engine's time, and the time let pass holds it as it would.
export async function letPass(page: Page, ms: number): Promise<void> {
  await expect.poll(() => page.evaluate(() => (document.querySelector('[data-testid="stream"]')?.getAnimations({ subtree: true }) ?? []).filter((one) => one.constructor === Animation).length), { intervals: [25] }).toBe(0);
  await page.clock.runFor(ms);
}

// How much of a stopped clock a test lets pass for the page to finish what a
// drawing began. Under Playwright's clock the page's frames are timers of
// that clock too, and what a screen does once a drawing is painted waits for
// one: an item's screen makes its model there, so an item opened while the
// clock stands shows only once these have passed. It is well under the
// shortest of the page's waits, SETTLE_MS, which begins inside it.
export const FRAMES_MS = 100;

// A press of the mouse where it rests: down and up at the point it was last
// moved to, with no move before it, as a second click of a hand that has not
// moved; a click of its own, the first of its count.
export async function pressAtRest(page: Page): Promise<void> {
  await page.mouse.down();
  await page.mouse.up();
}

// The page's line, awaited until it is live.
export async function live(page: Page): Promise<void> {
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
}

// The page at the stream, once its line reads live, and nothing more done to it.
export async function openLive(page: Page): Promise<void> {
  await paced(page);
  await page.goto("/stream");
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
}

// The page at the stream, live, each of its actions given ACT_WAIT_MS from
// now on; with `hold`, the hold of its writes set to that many seconds first.
export async function openStream(page: Page, hold?: number): Promise<void> {
  page.setDefaultTimeout(ACT_WAIT_MS);
  await paced(page);
  await page.goto("/stream");
  await live(page);
  if (hold === undefined) return;
  await setHold(page, hold);
  await live(page);
}

// The kinds of row that ask a question (`data-kind`).
const QUESTION_KINDS: readonly string[] = ["poll", "yesno"];

// The last row of the stream whose title is exactly `title`; with `kinds`,
// the last of that title among the rows of those kinds. A session's chat has
// its session's title too, and stands below the session's question: after a
// Chat or a No, then chat, the last row of a title is the chat.
export function row(page: Page, title: string, kinds?: readonly string[]): Locator {
  const named = page.getByTestId("row-title").and(page.getByText(title, { exact: true }));
  const rows = kinds === undefined ? page.getByTestId("row")
    : page.locator('[data-testid="row"]:is(' + kinds.map((kind) => '[data-kind="' + kind + '"]').join(", ") + ")");
  return rows.filter({ has: named }).last();
}

// The row of the question that the session `title` asks now, among the polls
// and the yes/no rows of that title that are live. A list opened anew stands
// newest first (J82, J94), so the first of them among the questions is the
// one asked last; and what comes while the list is shown stands at its end,
// under NEW (J91), so the last of them there is asked later still: the last
// under NEW where one stands there, and the first among the questions where
// none does. An item John has dealt with has no row (J100).
// A session may have older question rows: a fleet started again as new (`restartFleet` of
// fleet.ts) leaves hera the cards of the old fleet's questions, whose router
// rows went with the old fleet's store, and each stands until it is answered,
// marked or withdrawn. Such a card is older than anything the new fleet asks,
// and an answer to it is refused, Not sent, with nothing typed into the pane.
const UNDER_NEW = '[data-testid="section-new"]';
export function question(page: Page, title: string): Locator {
  const named = page.getByTestId("row-title").and(page.getByText(title, { exact: true }));
  const kinds = ":is(" + QUESTION_KINDS.map((kind) => '[data-kind="' + kind + '"]').join(", ") + ")";
  // The list is one list, each section's head a row of it over its rows: a row under NEW is one after NEW's head, or in a group after it.
  // A row of what was (src/core/stream/stable.ts) is no item's row and carries no `data-item`: a session's question is asked by a row of its item.
  const row = '[data-testid="row"][data-item]' + kinds;
  const sorted = page.locator(row + ":not(" + UNDER_NEW + " ~ *, " + UNDER_NEW + " ~ * *)").filter({ has: named }).first();
  const came = page.locator(UNDER_NEW + " ~ " + row + ", " + UNDER_NEW + " ~ li " + row).filter({ has: named });
  // NEW stands after every section, so the last of the two together is the last under NEW where there is one.
  return sorted.or(came).last();
}

// The list's questions of the session `title` are the one of the id `id` alone: what the session asked before has left.
export async function asksAlone(page: Page, title: string, id: string): Promise<void> {
  const rows = page.locator('[data-testid="row"][data-item]:is([data-kind="poll"], [data-kind="yesno"])').filter({ has: page.getByTestId("row-title").and(page.getByText(title, { exact: true })) });
  await expect.poll(() => rows.evaluateAll((drawn) => drawn.map((row) => row.getAttribute("data-item"))), { message: "the questions of " + title + " in the list", timeout: ROW_WAIT_MS }).toEqual([id]);
}

// The section a row of the list stands in: `questions`, `chats`, `notices`,
// or `new` for one that came while the list was shown (J91).
export function sectionOf(found: Locator): Promise<string | null> {
  return found.evaluate((one) => {
    // The list is one list, each section's head a row of it: a row's section is that of the last head before it.
    let at = one.closest(".stream-list > li");
    while (at !== null && !at.classList.contains("run-head")) at = at.previousElementSibling;
    return at?.getAttribute("data-section") ?? null;
  });
}

// The list opened anew, by a load of the page at the stream: sorted into its
// sections, newest first, with nothing under NEW (J91), at its top. Since
// J147 there is no Refresh, and nothing waits on a fresh open to go or to be
// shown: a case that needs the sorted list, as one whose rows must stand in
// an order it knows, loads the page as he does when he comes to it. What a
// test put on the page's window is gone with the page it was put on.
export async function openListAnew(page: Page): Promise<void> {
  await paced(page);
  await page.goto("/stream");
  await live(page);
  await expect(page.getByTestId("stream")).toBeVisible();
  await expect(page.getByTestId("section-new")).toHaveCount(0);
}

// The mouse leaves the list, for a point of the page that is over nothing of it: over the list's head where the page
// has room there, and beside the list where it has not.
export async function leaveTheList(page: Page): Promise<void> {
  const at = await page.getByTestId("stream").evaluate((root) => {
    const box = root.getBoundingClientRect();
    const points = [{ x: box.left + 40, y: box.top - 12 }, { x: box.right + 40, y: box.top + 40 }, { x: box.left + 40, y: 4 }];
    return points.find((point) => {
      const hit = point.x > 0 && point.y > 0 && point.x < window.innerWidth && point.y < window.innerHeight ? document.elementFromPoint(point.x, point.y) : null;
      return hit !== null && !root.contains(hit);
    }) ?? null;
  });
  if (at === null) throw new Error("the page has no point that is over nothing of the list");
  await page.mouse.move(at.x, at.y);
}

// Where a row's own control is pressed: at its start. Under a pointer that
// hovers, the row's own buttons lie over its far end, and a press at its
// middle can land on one of them: on the steward's row on A, which answers
// the question that the fleet asks once.
export const ROW_START = { x: 20, y: 20 };

// The row `found` of an item that arrives while the list is on screen, once
// it is in the list.
export async function arrived(found: Locator): Promise<void> {
  await expect(found).toBeVisible({ timeout: ROW_WAIT_MS });
}

// The row `found` opened by its own control, once it is there, and awaited
// until the item's screen shows its item under the bar `bar`, an open
// question's unless another is named. The item's id is given back.
export async function open(page: Page, found: Locator, bar: string = "options"): Promise<string> {
  await expect(found).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await found.getAttribute("data-item")) ?? "";
  await found.getByTestId("row-open").click({ position: ROW_START });
  await expect(page.getByTestId("item")).toHaveAttribute("data-item", id);
  await expect(page.getByTestId("item"), "the bar of the item of " + id).toHaveAttribute("data-bar", bar);
  return id;
}

// The options of the item on screen stand, and none of them takes a press: the bar John saw, kept in its place
// and inert once the item offers it no longer by no press of his there, answered at its terminal, read again or
// changed (src/ui/item/Panel.tsx, `kept.seen`; his word of 2026-12-03, that what he sees does not change under him).
export async function optionsStandInert(page: Page): Promise<void> {
  const options = page.getByTestId("item").getByTestId("option");
  await expect(options.first(), "the first option of the bar that is kept").toBeDisabled();
  expect(await options.evaluateAll((all) => all.map((one) => one instanceof HTMLButtonElement && one.disabled)), "each option of the bar that is kept is disabled").not.toContain(false);
}

// The question that the session `title` asks, opened from its row as `open`
// opens a row: its item's id.
export function openItem(page: Page, title: string): Promise<string> {
  return open(page, question(page, title));
}

// An item the Inbox lists no row of, opened by the link to its tag, as a notification's link or a Fleet panel's
// Open opens it, and awaited as `open` awaits a row's: a steward's or a conductor's item (J125, John's word of
// 2026-12-03: "Just omit all conductor and steward messages altogether") and one that needs its terminal (J123).
// The tag is read off the page's own store, which keeps every item hera has given it, a row or not, awaited until
// it holds the item: so it serves a profile that synced long before the test began. The page is loaded anew by
// the link, and is awaited until it is live again. The item's id is given back.
export async function openByLink(page: Page, id: string, bar: string = "options"): Promise<string> {
  const tagIn = (value: unknown): string | null => {
    if (typeof value !== "object" || value === null) return null;
    if (!Array.isArray(value) && member(value, "id") === id && typeof member(value, "tag") === "string") return String(member(value, "tag"));
    for (const inner of Object.values(value)) {
      const found = tagIn(inner);
      if (found !== null) return found;
    }
    return null;
  };
  const tagOf = async (): Promise<string | null> => tagIn(JSON.parse(await dump(page)));
  await expect.poll(tagOf, { message: "the page's store holds the item " + id, timeout: ROW_WAIT_MS }).not.toBeNull();
  await page.goto("/item/" + String(await tagOf()));
  await expect(page.getByTestId("item")).toHaveAttribute("data-item", id, { timeout: ROW_WAIT_MS });
  await expect(page.getByTestId("item"), "the bar of the item of " + id).toHaveAttribute("data-bar", bar);
  // The page was loaded anew: it hears hera again before the test writes anything, as after `openStream`.
  await live(page);
  return id;
}

// The option of the key `key` on the item's screen.
export function option(page: Page, key: string): Locator {
  return page.getByTestId("option").and(page.locator('[data-key="' + key + '"]'));
}

// The keys of the options that `options` finds, in their order.
export function keysOf(options: Locator): Promise<(string | null)[]> {
  return options.evaluateAll((all) => all.map((one) => one.getAttribute("data-key")));
}

// The ids of the items whose rows the list shows now, top to bottom.
export function listedIds(page: Page): Promise<string[]> {
  return page.getByTestId("row").evaluateAll((rows) => rows.map((one) => one.getAttribute("data-item") ?? ""));
}

// The item an item's screen goes on to once John has closed the item `id`
// on it (J223, his word of 2026-12-14: "the top item in the inbox should
// always be made visible the moment a question is answered on the right
// side"): the one whose row is the first of `rows`, the list as it was shown
// at his press, that is not that item's own; null where the list has no
// other row, when the pass ends. From J104 until J223 it was the row under
// the item's own, and after the last the first.
export function nextOf(rows: readonly string[], id: string): string | null {
  return rows.find((one) => one !== "" && one !== id) ?? null;
}

// The name, on the page's window, of what `timeTheAdvance` keeps there.
const ADVANCE_MARK = "inboxE2eAdvance";
// How long the item's screen may take, from a press on an option to the next item standing in its place (J223: "It
// should always instantly show me the next question"): no call to hera is waited for, so it is the time of a drawing.
export const AT_ONCE_MS = 300;

// The time the item's screen takes to go on from the item `id` at a press on one of its options, measured in the
// page by its own clock (`performance.now`): from the click as the document first hears it, before any handler of
// the page's, to the change of the screen's `data-item` to another item, as a MutationObserver hears it, which is
// before the browser paints it. The screen is the item's own or, where the pass comes to a chat, the chat's, which
// is drawn in its place. An `expect` that polls for seconds says nothing of "at once"; this does. It is armed
// before the press, and the function given back reads the time once the screen has gone on: null while no option
// was pressed or the screen shows no other item.
export async function timeTheAdvance(page: Page, id: string): Promise<() => Promise<number | null>> {
  await page.evaluate(({ name, from }) => {
    const marks: { pressed: number | null; went: number | null } = { pressed: null, went: null };
    Reflect.set(window, name, marks);
    document.addEventListener("click", (event) => {
      if (marks.pressed === null && event.target instanceof Element && event.target.closest('[data-testid="option"]') !== null) marks.pressed = performance.now();
    }, { capture: true });
    const seen = new MutationObserver(() => {
      const shown = document.querySelector('[data-testid="item"], [data-testid="chat"]')?.getAttribute("data-item") ?? null;
      if (marks.pressed === null || marks.went !== null || shown === null || shown === from) return;
      marks.went = performance.now();
      seen.disconnect();
    });
    seen.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-item"] });
  }, { name: ADVANCE_MARK, from: id });
  return () => page.evaluate((name): number | null => {
    const marks: unknown = Reflect.get(window, name);
    const pressed: unknown = typeof marks === "object" && marks !== null ? Reflect.get(marks, "pressed") : null;
    const went: unknown = typeof marks === "object" && marks !== null ? Reflect.get(marks, "went") : null;
    return typeof pressed === "number" && typeof went === "number" ? went - pressed : null;
  }, ADVANCE_MARK);
}

// The stream filtered to its questions, each a poll, its filter's bar
// standing: a pass then walks no chat, whose screen is its own, and no
// notice, so that the item it goes on to is a question's row: the list's top
// row (J223; until then the row under the one shown).
export async function onlyQuestions(page: Page): Promise<void> {
  await page.getByTestId("filter-open").click();
  await page.locator('[data-testid="filter-kind"][data-kind="poll"]').check();
  await page.getByTestId("filter-done").click();
  await expect(page.getByTestId("filter-bar")).toBeVisible();
}

// What the strip names an answered option by (the owner's word of
// 2026-12-02: its label, `Answered Birch`, where it named its number), read
// off the control that answers with it: an option's button on an item's
// screen, in a sheet or on a pinned panel, by its label; a row's own answer
// button by its words. The labels of the fixture fleet are short, and the
// strip says them whole.
export async function saidBy(control: Locator): Promise<string> {
  const label = control.locator(".item-option-label");
  return ((await label.count()) > 0 ? await label.first().innerText() : await control.innerText()).trim();
}

// The row of the item `id`, whatever its title reads.
export function rowOf(page: Page, id: string): Locator {
  return page.locator('[data-testid="row"][data-item="' + id + '"]');
}

// What the Inbox of `page` lists of each of the sessions titled as `titles` names, in their order: how many
// declared polls of the session are rows (`ask:` items, the contracts' C8.12), and the line of its chat's row,
// null where its chat is no row. A row of what was is no item's row and is not read.
export interface ProseListed { title: string; polls: number; chat: string | null }
export function proseListed(page: Page, titles: readonly string[]): Promise<ProseListed[]> {
  return page.locator('[data-testid="stream"] [data-testid="row"][data-item]').evaluateAll((rows, named) => named.map((title) => {
    const own = rows.filter((row) => row.querySelector('[data-testid="row-title"]')?.textContent === title);
    const chat = own.find((row) => row.getAttribute("data-kind") === "chat");
    return {
      title, polls: own.filter((row) => (row.getAttribute("data-item") ?? "").startsWith("ask:")).length,
      chat: chat === undefined ? null : chat.querySelector('[data-testid="row-line"]')?.textContent ?? "",
    };
  }), [...titles]);
}

// The Inbox of `page`, which stands at the stream, awaited until it lists the fleet's prose sessions as a fleet
// just started has them, `began` being what `prosePutBack` gave (support/fleet.ts): no declared poll of
// either; the chat of a session that asks as the fleet begins, as a row that reads what it asks; and no chat
// row of a session that asks nothing then. hera comes to that within a tick or two of the fleet's pass, and
// within some 10 s where a declared poll was left standing, whose session she reads again at most that often
// (C8.12). What the list read at the last is in the failure's own lines.
export async function listsProseAsItBegan(page: Page, began: readonly { title: string; asks: string | null }[], within: number): Promise<void> {
  await expect.poll(() => proseListed(page, began.map((one) => one.title)), { message: "what the Inbox lists of the fleet's prose sessions, put back as the fleet began them", timeout: within })
    .toEqual(began.map((one) => ({ title: one.title, polls: 0, chat: one.asks })));
}

// One of a row's own buttons, by what `data-action` says of it: `answer:1`, `read`, `open`.
export function rowButton(row: Locator, action: string): Locator {
  return row.locator('[data-testid="row-action"][data-action="' + action + '"]');
}

// What a row's own buttons do, in their order, by what `data-action` says of each.
export function actionsOf(row: Locator): Promise<(string | null)[]> {
  return row.getByTestId("row-action").evaluateAll((all) => all.map((one) => one.getAttribute("data-action")));
}

// The middle of `control`, a point of the window.
export async function middleOf(control: Locator): Promise<{ x: number; y: number }> {
  const box = await control.boundingBox();
  if (box === null) throw new Error("the control whose middle is asked for is not drawn");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

// Which of the row's own buttons stands at `point` of the window, by its
// box, whatever the pointer's state: what `data-action` says of it, whether
// it is disabled, and what `aria-busy` says, null for no word. Null where
// none of the row's buttons stands there.
export function buttonAt(row: Locator, point: { x: number; y: number }): Promise<{ action: string | null; disabled: boolean; busy: string | null } | null> {
  return row.evaluate((element, at) => {
    for (const button of element.querySelectorAll('[data-testid="row-action"]')) {
      const box = button.getBoundingClientRect();
      if (at.x < box.left || at.x > box.right || at.y < box.top || at.y > box.bottom) continue;
      return { action: button.getAttribute("data-action"), disabled: button instanceof HTMLButtonElement && button.disabled, busy: button.getAttribute("aria-busy") };
    }
    return null;
  }, point);
}

// The mark `queued` of a row, and the answers that the row itself offers.
export function queuedMark(row: Locator): Locator {
  return row.getByTestId("row-mark").filter({ hasText: /^queued$/ });
}
export function answersOf(row: Locator): Locator {
  return row.locator('[data-testid="row-action"][data-action^="answer:"]');
}

// The answer to the item `id` waits in the outbox (S9.5), and the list
// draws no row of the item (J100): John has answered it, and what he sees is
// what is outstanding. Until J100 the row stayed, marked `queued` or closed
// under the line `Queued: sends when hera answers`. The answer is told by
// the strip at the tap, by the item's own bar, and, once it is too old to go
// by itself, by the review's row at the head of the questions.
export async function answerWaits(page: Page, id: string): Promise<void> {
  await expect.poll(async () => (await outbox(page)).some((one) => member(one, "kind") === "answer" && member(one, "target") === id), "the outbox keeps the answer to " + id)
    .toBe(true);
  await expect(page.locator('[data-testid="row"][data-item="' + id + '"]'), "no row is drawn of " + id + ", whose answer waits").toHaveCount(0);
}

// Back to the stream by the screen's own way back, from whichever of the
// two screens a pass stands on: an item's (`item`, `item-back`), or a
// chat's, which has a screen of its own with its own way back since W3
// (`chat`, `chat-back`), where the pass came to a chat. Neither stands after
// it. A pane or a session's detail pushed over an item is no screen of the
// pass: its own way back (`pane-back`, `detail-back`) returns to the item
// under it, and a test goes that way first.
export async function backToTheStream(page: Page): Promise<void> {
  await page.getByTestId("item-back").or(page.getByTestId("chat-back")).click();
  await expect(page.getByTestId("item").or(page.getByTestId("chat"))).toHaveCount(0);
  await expect(page.getByTestId("stream")).toBeVisible();
}

// The pointer id of the finger that holdPointer holds down.
const HELD_FINGER = 31;

// A pointer down at the middle of `on` and held there: the mouse in the
// desktop projects, and a touch, as dispatched pointer events, in the phone
// projects. The function given back lifts it, away from any control, so that
// the lift presses nothing.
export async function holdPointer(page: Page, on: Locator, touch: boolean): Promise<() => Promise<void>> {
  const box = await on.boundingBox();
  if (box === null) throw new Error("what the pointer comes down on is not drawn");
  const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
  if (touch) {
    const finger = { pointerId: HELD_FINGER, pointerType: "touch", isPrimary: true, ...at };
    await on.dispatchEvent("pointerdown", finger);
    return () => page.getByTestId("stream").dispatchEvent("pointerup", finger);
  }
  await page.mouse.move(at.clientX, at.clientY);
  await page.mouse.down();
  return async () => {
    await page.mouse.move(2, 2);
    await page.mouse.up();
  };
}

// The pointer id of the finger that swipes.
export const SWIPE_FINGER = 32;

// A swipe on `row`, a row of the stream, by one finger, as dispatched
// pointer events of the type `touch`: down at `fromX`, across by `by` CSS
// pixels in two moves, the first of which takes the direction, and held
// there; to the right for a number above 0, from the row's leading edge, and
// to the left for one below, from its trailing edge. The function given back
// lifts the finger where it is.
export async function swipe(row: Locator, fromX: number, by: number): Promise<() => Promise<void>> {
  const box = await row.boundingBox();
  if (box === null) throw new Error("the row to swipe is not drawn");
  const finger = { pointerId: SWIPE_FINGER, pointerType: "touch", isPrimary: true, clientY: box.y + box.height / 2 };
  const control = row.getByTestId("row-open");
  await control.dispatchEvent("pointerdown", { ...finger, clientX: fromX });
  await control.dispatchEvent("pointermove", { ...finger, clientX: fromX + 30 * Math.sign(by) });
  await control.dispatchEvent("pointermove", { ...finger, clientX: fromX + by });
  return () => row.dispatchEvent("pointerup", { ...finger, clientX: fromX + by });
}

// The screen of a permission dialog's item offers no Reply, no Chat and no
// More: the dialog has no row for his words, and a control he cannot use is
// not drawn (5b163848, John's word of 2026-12-03, of a several-questions box:
// "The "Reply" and "Chat" buttons under the green numbered buttons are not
// doing anything").
export async function noEscapes(page: Page): Promise<void> {
  await expect(page.getByTestId("option").first()).toBeVisible();
  await expect(page.getByTestId("escape-chat")).toHaveCount(0);
  await expect(page.getByTestId("escape-reason")).toHaveCount(0);
  await expect(page.locator('[data-testid^="escape-"]')).toHaveCount(0);
}

// WebKit reports each select it draws as an inline style of its own making
// (`style-src-attr`), though no source of the client writes a style: the
// engine's doing, as Playwright's build of it has it, and a finding against
// the filter's form. Chromium reports none.
//
// The form draws a select for each of its four parts that the list holds
// something of, and none for a part with nothing to choose (2026-12-04;
// src/core/stream/tools.ts). Over the fixture fleet's list that is two, the
// hosts' and the groups': no row of it is a steward's or a topic's, since
// what a steward says is no row of the Inbox (J125). Until that day the form
// drew all four, two of them disabled.
export const SELECT_REPORT = "style-src-attr inline";
const FILTER_SELECTS = 2;

// The engine's reports for the filter's selects, the filter drawn `drawings`
// times, taken out of the guard: in WebKit (`engine`, a test's `browserName`)
// exactly those, each with the engine's own line in the console, and in
// Chromium none. Any other report stays, and fails the test. A screen that
// draws another number of selects than the filter's two over the fixture
// fleet's list names it (`selects`).
export async function takeSelectReports(guard: Guard, engine: string, drawings: number, selects: number = FILTER_SELECTS): Promise<void> {
  const reports = engine === "webkit" ? Array.from({ length: selects * drawings }, () => SELECT_REPORT) : [];
  expect(await takeViolations(guard, reports), "the engine's own line for each report").toHaveLength(reports.length);
}

// A member of a JSON object, as a test reads a body or an answer: undefined where `value` is no object.
export function member(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
}

// Every string that `value` holds, at any depth, a key of an object not among them.
export function stringsOf(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value !== "object" || value === null) return [];
  return Object.values(value).flatMap(stringsOf);
}

// The hold that the profile of `page` keeps, written and nothing loaded: the
// record `settings` of the store `settings` is written with `seconds`
// through the page's own IndexedDB, John's other settings kept; with null it
// is written with no hold of its own, and taken away where it then holds
// nothing, so that the default stands, as in a profile whose hold was never
// set (src/core/store/settings.ts). A page that is open reads the record at
// its next load and no sooner. It is how a test that set a hold on the
// worker's profile, which outlives it, puts back what keptHold found there.
export async function writeHold(page: Page, seconds: number | null): Promise<void> {
  await page.evaluate(async ({ database, settings, hold }) => {
    const asked = <T>(request: IDBRequest<T>): Promise<T> => new Promise((found, failed) => {
      request.addEventListener("success", () => { found(request.result); });
      request.addEventListener("error", () => { failed(request.error ?? new Error("the database could not be read")); });
    });
    const db = await asked(indexedDB.open(database));
    try {
      const tx = db.transaction(settings, "readwrite"), store = tx.objectStore(settings);
      const done = new Promise<void>((committed, failed) => {
        tx.addEventListener("complete", () => { committed(); });
        tx.addEventListener("abort", () => { failed(tx.error ?? new Error("the settings could not be written")); });
      });
      const kept: unknown = await asked<unknown>(store.get(settings));
      const others = Object.fromEntries(Object.entries(typeof kept === "object" && kept !== null ? kept : {}).filter(([key]) => key !== "hold_seconds"));
      if (hold !== null) store.put({ ...others, hold_seconds: hold }, settings);
      else if (Object.keys(others).length > 0) store.put(others, settings);
      else store.delete(settings);
      await done;
    } finally {
      db.close();
    }
  }, { database: DATABASE, settings: SETTINGS, hold: seconds });
}

// The hold of every write set to `seconds`, 0 to 5, as Settings' control
// will set it: the settings' record is written with it (writeHold), and the
// page is loaded again, paced, so that it reads the record. What the test
// awaits of the loaded page is the test's. The record outlives the test with
// its profile: on the worker's profile a test puts back what it found
// (keptHold, writeHold), and on a profile of its own it need not.
export async function setHold(page: Page, seconds: number): Promise<void> {
  await writeHold(page, seconds);
  await paced(page);
  await page.reload();
}

// In the page: every record of every store of the database `database`, each
// with its key; the names of the cache storage's caches, each with the URLs
// it holds; and the title, the URL and the state of the history's entry.
// All of it is plain JSON: a CryptoKey is named by its type alone, bytes are
// written in hex, and a date as its ISO text. It throws where the page keeps
// no database of that name.
async function everythingKept(database: string): Promise<string> {
  const asked = <T>(request: IDBRequest<T>): Promise<T> => new Promise((found, failed) => {
    request.addEventListener("success", () => { found(request.result); });
    request.addEventListener("error", () => { failed(request.error ?? new Error("the database could not be read")); });
  });
  const hex = (bytes: Uint8Array): string => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  const plain = (value: unknown): unknown => {
    if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
    if (typeof value === "bigint") return String(value);
    if (typeof value !== "object") return typeof value;
    if (value instanceof CryptoKey) return "CryptoKey " + value.type;
    if (value instanceof Date) return value.toISOString();
    if (value instanceof ArrayBuffer) return { bytes: hex(new Uint8Array(value)) };
    if (ArrayBuffer.isView(value)) return { bytes: hex(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)) };
    if (value instanceof Map) return { map: Array.from(value, ([key, held]) => [plain(key), plain(held)]) };
    if (value instanceof Set) return { set: Array.from(value, plain) };
    if (Array.isArray(value)) return value.map(plain);
    return Object.fromEntries(Object.entries(value).map(([key, held]) => [key, plain(held)]));
  };
  // A database is opened only where the page has one: opening another would
  // make an empty one under the client's name. And where it has none, nothing
  // is given back: a text with no store in it would hold nothing that a test
  // looks for, and pass every search for what must be absent.
  if (!(await indexedDB.databases()).some((one) => one.name === database)) {
    throw new Error("the page at " + location.origin + location.pathname + " keeps no database " + database + ": nothing of it was read");
  }
  const stores: Record<string, { key: unknown; value: unknown }[]> = {};
  const db = await asked(indexedDB.open(database));
  try {
    for (const name of Array.from(db.objectStoreNames).sort()) {
      const store = db.transaction(name).objectStore(name);
      const [keys, values] = await Promise.all([asked(store.getAllKeys()), asked<unknown[]>(store.getAll())]);
      stores[name] = keys.map((key, at) => ({ key: plain(key), value: plain(values[at]) }));
    }
  } finally {
    db.close();
  }
  const kept: { name: string; keys: string[] }[] = [];
  for (const name of await caches.keys()) kept.push({ name, keys: (await (await caches.open(name)).keys()).map((request) => request.url) });
  const state: unknown = history.state;
  return JSON.stringify({ stores, caches: kept, title: document.title, href: location.href, state: plain(state) });
}

// Everything the page keeps and shows of itself outside its screen, as one
// JSON text: every record of every store of the database `inbox`, the names
// and keys of the cache storage, `document.title`, `location.href` and
// `history.state`. A test searches it for a text that must be in none of
// them, so a page that keeps no database `inbox` (one that never ran the
// client, or whose database was deleted) gets no dump: the promise is
// rejected, with the page's address in what it says.
export function dump(page: Page): Promise<string> {
  return page.evaluate(everythingKept, DATABASE);
}

// The records of the store `store` of the page's database, each with its key, as the page keeps them now.
async function recordsOf(page: Page, store: string): Promise<unknown[]> {
  const kept: unknown = JSON.parse(await dump(page));
  const records: unknown = member(member(kept, "stores"), store);
  if (!Array.isArray(records)) throw new Error("the dump names no store " + store);
  const list: unknown[] = records;
  return list;
}

// The record of the store `store` of the page's database under `key`, as the page keeps it now; undefined for none.
export async function kept(page: Page, store: string, key: string): Promise<unknown> {
  const records: unknown = member(member(JSON.parse(await dump(page)), "stores"), store);
  if (!Array.isArray(records)) throw new Error("the dump names no store " + store);
  return member(records.find((record: unknown) => member(record, "key") === key), "value");
}

// The records of the store `outbox` of the page's database, each as the page kept it.
export async function outbox(page: Page): Promise<unknown[]> {
  return (await recordsOf(page, "outbox")).map((record) => member(record, "value"));
}

// The hold that the settings' record of the page's profile names, in
// seconds: null where the record names none, or the profile keeps no such
// record, and the default then stands.
export async function keptHold(page: Page): Promise<number | null> {
  const record = (await recordsOf(page, SETTINGS)).find((one) => member(one, "key") === SETTINGS);
  const hold = member(member(record, "value"), "hold_seconds");
  return typeof hold === "number" ? hold : null;
}

// How far a test's clock is set back before a tap whose answer is to wait
// for John's review, and how far harness.spec.ts sets a clock back to show
// that it is the test's own: more than the 600 s within which an answer of
// the outbox goes by itself (OUTBOX_WINDOW_MS; the design, 7.5).
export const SET_BACK_MS = 700_000;
// How far the page's clock and the test's may read apart: both are the machine's.
const CLOCK_SLACK_MS = 2_000;

// On the item's screen, hera in reach: the page goes offline, its clock is
// set back by more than ten minutes, the option `key` is tapped and kept,
// beside whatever the outbox held, and the clock is set to now again, so
// that the answer was given more than ten minutes ago by the time the page
// signs anything, and waits for John's review once hera is in reach again.
// The answer as the outbox keeps it. The page's context took Playwright's
// clock before its first page (`clock.install`). It is the one set-back
// routine of the run: outbox.spec.ts, stream.spec.ts and whichever spec
// next needs an answer that waits for the review call it.
//
// The item's wait (SETTLE_MS) begins anew when the clock reads earlier than
// its last change, and a tap inside it is refused with nothing said. So,
// once the clock is set back, the page is told that it is hidden and shown,
// which draws the item again under the clock as it now reads: its options
// are drawn waiting until that wait is over, and the click, which waits for
// an enabled option, lands after it. The page is offline throughout, so it
// signs nothing that reaches hera under the clock that is 700 s back. The
// clock is put right again before the routine ends, the page hidden
// meanwhile (below).
export async function answeredLongAgo(page: Page, key: string): Promise<unknown> {
  await goOffline(page);
  const held = (await outbox(page)).map((kept) => member(kept, "id"));
  const back = Date.now() - SET_BACK_MS;
  await page.clock.setSystemTime(back);
  await setVisibility(page, "hidden");
  await setVisibility(page, "visible");
  await option(page, key).click();
  await expect.poll(() => outbox(page), "the outbox keeps the answer").toHaveLength(held.length + 1);
  const entry = (await outbox(page)).find((kept) => !held.includes(member(kept, "id")));
  // The clock is put right while the page is hidden, as this helper has done since ten idle minutes by the page's
  // clock were a purge (until J208: the time it is stood ten minutes and more after the tap, his last input, and a
  // tick that fell before the test's next press would have purged). No time without input purges a page on screen
  // any more; the cases that use this helper were written with the page hidden and shown here, and are left so.
  await setVisibility(page, "hidden");
  await page.clock.setSystemTime(Date.now());
  await setVisibility(page, "visible");
  // A wire time as milliseconds; NaN for what is none, which is neither at least nor less than anything.
  const given = Date.parse(String(member(entry, "given_at")));
  expect(given, "the tap's time, by the clock that was set back").toBeGreaterThanOrEqual(back - CLOCK_SLACK_MS);
  expect(given, "the tap's time is more than ten minutes ago").toBeLessThan(Date.now() - OUTBOX_WINDOW_MS);
  return entry;
}

// How many stand-ins and recorders this file has installed, so that each keeps what it keeps under a name of its own.
let installed = 0;

// In the page: from now on what the page writes to the clipboard is kept
// under `window[name]`, in order, and goes nowhere else: the clipboard's own
// `writeText` is replaced, and where the browser gives the page no clipboard
// one that keeps is given. A spec hands it to page.evaluate with the name.
export function recordCopies(name: string): void {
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

// In the page: from now on what the page writes to the clipboard is kept
// under `window[p.name]`, in order, and goes nowhere else: the clipboard's
// own `writeText` is replaced, and where the browser gives the page no
// clipboard one is given, as recordCopies does. Where
// `p.takes`, the write resolves; where not, it is rejected as a browser
// refuses a write.
function standIn(p: { name: string; takes: boolean }): void {
  const written: string[] = [];
  Reflect.set(window, p.name, written);
  const writeText = (text: string): Promise<void> => {
    written.push(text);
    return p.takes ? Promise.resolve() : Promise.reject(new DOMException("Write permission denied.", "NotAllowedError"));
  };
  const clipboard: Clipboard | undefined = navigator.clipboard;
  if (clipboard === undefined) Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  else Object.defineProperty(clipboard, "writeText", { configurable: true, value: writeText });
}

// A clipboard of the test's own on the page as it stands, in the browser's
// place, which takes every copy where `takes` and refuses every one where
// not; what the function returned reads is what the page has handed it
// since, in order. A later stand-in takes the place of an earlier one, and
// keeps its own.
export async function standInClipboard(page: Page, takes: boolean): Promise<() => Promise<string[]>> {
  installed += 1;
  const name = "__e2eClipboard" + String(installed);
  await page.evaluate(standIn, { name, takes });
  return async () => {
    const kept: unknown = await page.evaluate((key): unknown => Reflect.get(window, key), name);
    return Array.isArray(kept) ? kept.map(String) : [];
  };
}

// In the page: from now on each [text, tone] that the page's notice shows
// is kept under `window[name]`, in order, the one it shows now first: by a
// MutationObserver on the element's text and on its attribute `data-tone`,
// so that a word that stands for 2 s is read whatever the machine's load,
// and not looked for inside its time.
function recordNotice(name: string): void {
  const notice = document.querySelector('[data-testid="stream-line"]');
  if (notice === null) throw new Error("the page draws no notice");
  const now = (): [string, string] => [(notice.textContent ?? "").trim(), notice.getAttribute("data-tone") ?? ""];
  const said: [string, string][] = [now()];
  Reflect.set(window, name, said);
  new MutationObserver(() => {
    const next = now(), last = said.at(-1);
    if (last === undefined || next[0] !== last[0] || next[1] !== last[1]) said.push(next);
  }).observe(notice, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["data-tone"] });
}

// What the page's notice (`stream-line`) says from now on, on the page as
// it stands: what the function returned reads is each [text, data-tone] the
// one element has shown since, in order, the one it showed at the call
// first. The frame draws the notice once, in the pane that has what is
// pinned, so the record is of the screen that stood at the call.
export async function noticeSaid(page: Page): Promise<() => Promise<[string, string][]>> {
  installed += 1;
  const name = "__e2eNotice" + String(installed);
  await page.evaluate(recordNotice, name);
  return async () => {
    const kept: unknown = await page.evaluate((key): unknown => Reflect.get(window, key), name);
    if (!Array.isArray(kept)) return [];
    return kept.map((one: unknown): [string, string] => (Array.isArray(one) ? [String(one[0]), String(one[1])] : ["", ""]));
  };
}
