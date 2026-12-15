// The history's model (S5.4; the design, 7.3; C3.2, C3.3, C3.4): hera's
// pages kept in memory, what left the stream joined with no read, the day's
// line, the search and its words, Recently Answered, the offline lines, the
// two writes, and the stillness of the rows a screen draws. Groups of tests,
// each named for where its cases come from: the plan's own, then this
// client's, then the search kept while a screen pushed from the History is
// in front (J53), then the rows'.
//
// The model takes its calls through a real answer flow over a real client on
// a scripted hera, as the session wires it, so that what a failed call means
// is read where the app reads it. The flow and the time log have a database,
// as each has; the model is handed none. Time is the test's clock, at T0,
// which is 14:20:05 on Saturday 7 November 2026 in Los Angeles.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it, vi } from "vitest";
import { HISTORY_PAGE, HISTORY_PAGES_AT_ONCE, HISTORY_REACH_MS, HISTORY_REREAD_MS, HistoryModel, historyPlaces } from "../../../src/core/history/model";
import type { HistoryView } from "../../../src/core/history/model";
import { HistoryWrites } from "../../../src/core/history/screen";
import { historyActions } from "../../../src/core/history/days";
import { decisionDays } from "../../../src/core/history/decisions";
import { AnswerFlow } from "../../../src/core/item/answerFlow";
import * as L from "../../../src/core/lines";
import { GatewayClient } from "../../../src/core/net/client";
import { STORES, openDb, requested } from "../../../src/core/store/db";
import { DraftStore } from "../../../src/core/store/drafts";
import { Outbox } from "../../../src/core/store/outbox";
import { TimingLog } from "../../../src/core/store/timing";
import { LIST_SETTLE_MS, REST_MS } from "../../../src/core/stream/stillness";
import { decodeHealth } from "../../../src/core/wire/health";
import type { Health } from "../../../src/core/wire/health";
import { decodeItem } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { formatWireTime } from "../../../src/core/wire/time";
import { TestClock, settle } from "../../support/clock";
import { GENERATOR_B64URL, T0, scalarOneKey } from "../../support/keys";
import { TestLocks } from "../../support/locks";
import { fixture } from "../../support/node";
import { refusal } from "../../support/pages";
import { A_WRITE_ID, ORIGIN, ScriptedFetch } from "../../support/scriptedFetch";
import type { Answer as Scripted, SentRequest } from "../../support/scriptedFetch";

const DEVICE = "7c1e2b9a40d3";
const LA = "America/Los_Angeles";
const HISTORY = "/v1/history";
const DAY_MS = 86_400_000, HOUR_MS = 3_600_000;

// The connection's line the fixture's model shows for a call that got no answer it could read.
const OFFLINE_LINE = "Offline \u00B7 last synced 14:20";
const UNREACHABLE = "Nothing to show while hera is unreachable";

// The three samples the pages serve, by their ids, newest first.
const ANSWERED = "qna:e1e2e3e4e5e6", DECISION = "stq:nix-steward:nix-3", READ = "page:8899aabbccddeeff0011223344556677";
// The chat of nix-steward's conductor session, which hera's hold of a `D-n undo` names (C3.4).
const NIX_CHAT = "chat:3c4d5e6f-1793950500";
const H = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", H2 = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d";

// A sample as hera's JSON spells it, and decoded.
const raw = (name: string): Record<string, unknown> => parseJson(fixture(name)) as Record<string, unknown>;
const sample = (name: string): Item => decodeItem(parseJson(fixture(name)));

// The sample `answered` as hera's JSON spells it, under the id `id`, out of
// the stream with the reason `code` since `atMs`; and decoded.
function rawLeft(id: string, code: string, atMs: number): Record<string, unknown> {
  return { ...raw("answered"), id, reason: { code, text: "Answered 2 \u00B7 9 s", at: formatWireTime(atMs) } };
}
const leftWith = (id: string, code: string, atMs: number): Item => decodeItem(parseJson(JSON.stringify(rawLeft(id, code, atMs))));

// `count` items John answered, the first under the id of the number `first`
// at `fromMs`, each after it a second earlier under the next number.
function answeredRun(first: number, count: number, fromMs: number): Record<string, unknown>[] {
  return Array.from({ length: count }, (_, i) => rawLeft("qna:" + (first + i).toString(16).padStart(12, "0"), "answered", fromMs - i * 1000));
}

// hera's answer of `GET /v1/history`: a page of `items`, the next one asked for with `next`.
function page(items: unknown[], next: string | null): Scripted {
  return { status: 200, json: { items, next_cursor: next, head: 1014 } };
}

// The three samples, as one last page.
const THREE = (): Scripted => page([raw("history-decision"), raw("answered"), raw("history-read")], null);

// hera's 202 for a held write of `op` on `target`: the hold `holdId`, due 3 s after T0, with no receipt.
function accepted(holdId: string, op: string, target: string): Scripted {
  return { status: 202, json: { hold_id: holdId, due_at: "2026-11-07T22:20:08.000Z", op, target, answer_id: null, message_id: null, replayed: false, receipt: null } };
}

// A model over a scripted hera, with what a case changes between its calls.
interface Bench {
  f: ScriptedFetch;
  clock: TestClock;
  db: IDBDatabase;
  flow: AnswerFlow;
  timing: TimingLog;
  model: HistoryModel;
  // What the model reads at each call: whether hera is heard, the health, and whether the page may show text; and
  // `unsent`, while which every call of the model's ends as one that was never sent, with nothing asked of hera.
  knobs: { offline: boolean; health: Health | null; mayRead: boolean; unsent: boolean };
  // What the model handed to `onFault`.
  faults: unknown[];
}

// A bench of its own: a real client for the device 7c1e2b9a40d3, a flow with
// a hold of 3 s, a time log on the same database, the clock at T0 in Los
// Angeles, hera heard and no health. The model's sleep is the clock's.
async function bench(): Promise<Bench> {
  const f = new ScriptedFetch(), clock = new TestClock(T0), db = await openDb(new IDBFactory());
  const knobs: Bench["knobs"] = { offline: false, health: null, mayRead: true, unsent: false }, faults: unknown[] = [];
  const identity = { deviceId: DEVICE, privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
  const client = new GatewayClient({ fetch: f.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout });
  const flow = new AnswerFlow({ client, outbox: new Outbox(db, DEVICE), drafts: new DraftStore(db), locks: new TestLocks().port(), holdMs: () => 3000,
    offline: () => knobs.offline, now: clock.now, timeZone: LA, deviceId: DEVICE });
  await flow.start();
  const timing = new TimingLog(db, clock.now);
  const model = new HistoryModel({ call: (endpoint, signal) => (knobs.unsent ? Promise.resolve({ type: "unsent" }) : flow.call(endpoint, signal)), flow, timing, corrected: async (itemId) => { await timing.corrected(itemId); },
    health: () => knobs.health, offline: () => knobs.offline, mayRead: () => knobs.mayRead, offlineLine: () => OFFLINE_LINE, now: clock.now, sleep: clock.sleep,
    timeZone: LA,
    onFault: (error) => { faults.push(error); } });
  return { f, clock, db, flow, timing, model, knobs, faults };
}

// A bench whose hera serves the three samples as one last page, shown.
async function shown(): Promise<Bench> {
  const b = await bench();
  b.f.on("GET", HISTORY, THREE());
  await b.model.show();
  return b;
}

// The query of a read of the pages made at `atMs`, the tests' T0 unless given: `since`, the three days before that
// moment as the wire spells it, which every such read names first, and then `rest`. A search names no `since`.
const q = (rest: string, atMs: number = T0): string => "since=" + formatWireTime(atMs - HISTORY_REACH_MS) + "&" + rest;

// Scripts `GET /v1/history` by its query, less the `since` a read of the pages names first: each query's answer, and
// a 500 of no body for a query the case did not name.
function script(f: ScriptedFetch, answers: Record<string, Scripted>): void {
  f.on("GET", HISTORY, (request) => answers[request.query.replace(/^since=[^&]*&/, "")] ?? { status: 500, text: "the case scripts no answer for " + request.query });
}

// The requests hera was sent for the history, and the query of each; and those of them that search.
const reads = (b: Bench): SentRequest[] => b.f.requests.filter((request) => request.method === "GET" && request.path === HISTORY);
const queries = (b: Bench): string[] => reads(b).map((request) => request.query);
const searches = (b: Bench): string[] => queries(b).filter((query) => query.includes("q="));
// Of each search hera was sent, in the order sent, whether its request was aborted on the wire: the signal fetch was handed.
const aborted = (b: Bench): boolean[] => reads(b).filter((request) => request.query.includes("q=")).map((request) => request.init.signal?.aborted === true);

// The POSTs hera was sent to `path`, and the body of the last as its JSON spells it.
const posts = (b: Bench, path: string): SentRequest[] => b.f.requests.filter((request) => request.method === "POST" && request.path === path);
const lastBody = (b: Bench, path: string): unknown => JSON.parse(new TextDecoder().decode(posts(b, path).at(-1)!.body));

// What the model shows: its view, the ids of its rows day by day, and each day's title with its ids.
const view = (b: Bench): HistoryView => b.model.view.get();
const ids = (b: Bench): string[] => view(b).days.flatMap((day) => day.items.map((item) => item.id));
const days = (b: Bench): [string, string[]][] => view(b).days.map((day) => [day.title, day.items.map((item) => item.id)]);

// Holds every read of the history until `open` is called, then answers each with `answer`.
function gate(f: ScriptedFetch, answer: Scripted | ((request: SentRequest) => Scripted)): { open: () => void } {
  let open: () => void = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  f.on("GET", HISTORY, (request) => opened.then(() => (typeof answer === "function" ? answer(request) : answer)));
  return { open: () => open() };
}

// Every record of every store of `db`, as one text.
async function everythingStored(db: IDBDatabase): Promise<string> {
  const stored: unknown[] = [];
  for (const name of STORES) {
    const store = db.transaction(name).objectStore(name);
    stored.push(await requested(store.getAllKeys()), await requested(store.getAll()));
  }
  return JSON.stringify(stored);
}

describe("the history's model, the plan's cases (S5.4, 7.3, C3.2)", () => {
  it("thePagesAreReadFromHeraAndKeptInMemoryOnly", async () => {
    const b = await bench();
    b.f.on("GET", HISTORY, THREE());
    await b.model.show();
    expect(queries(b)).toEqual(["since=2026-11-04T22:20:05.000Z&limit=100"]);
    expect(b.model.view.get().days.map((d) => [d.title, d.items.map((i) => i.id)])).toEqual([["Today",
      ["qna:e1e2e3e4e5e6", "stq:nix-steward:nix-3", "page:8899aabbccddeeff0011223344556677"]]]);
    expect(b.model.view.get().today).toBe("Today: 3 handled \u00B7 2 answered \u00B7 0 elsewhere \u00B7 1 read");
    expect(HistoryModel.length).toBe(1);                                   // one argument, and HistoryDeps has no db
    expect([view(b).line, view(b).loading, view(b).hasMore, view(b).search, view(b).unreadable]).toEqual([null, false, false, null, 0]);
    // Nothing of it is in any store: the history is memory only.
    const stored = await everythingStored(b.db);
    for (const word of ["mail-dev", "nix-steward", "ledger-sync", ANSWERED, DECISION, READ]) expect(stored, word).not.toContain(word);
    expect([HISTORY_PAGE, HISTORY_REREAD_MS, HISTORY_PAGES_AT_ONCE, HISTORY_REACH_MS]).toEqual([100, 60_000, 5, 72 * 3_600_000]);
  });

  it("theDaysLineWaitsUntilThePagesReachPastTodaysStart", async () => {
    // Five pages of 100 items, all of today, each with a page after it.
    const busy = await bench(), all: Record<string, Scripted> = {};
    for (let n = 0; n < 5; n += 1) all[n === 0 ? "limit=100" : "limit=100&cursor=c" + n] = page(answeredRun(1 + n * 100, 100, T0 - 1000 - n * 100_000), "c" + (n + 1));
    script(busy.f, all);
    await busy.model.show();
    expect(queries(busy)).toEqual([q("limit=100"), q("limit=100&cursor=c1"), q("limit=100&cursor=c2"), q("limit=100&cursor=c3"), q("limit=100&cursor=c4")]);
    expect([view(busy).today, view(busy).hasMore, ids(busy).length]).toEqual([null, true, 500]);

    // The second page ends with an item of yesterday: the reading stops there, and the day's count is whole.
    const b = await bench();
    script(b.f, { "limit=100": page(answeredRun(1, 100, T0 - 1000), "c1"),
      "limit=100&cursor=c1": page([...answeredRun(101, 99, T0 - 200_000), rawLeft("qna:0000000000c8", "answered", T0 - DAY_MS)], "c2"),
      "limit=100&cursor=c2": page(answeredRun(201, 3, T0 - 2 * DAY_MS), null) });
    await b.model.show();
    expect(queries(b)).toEqual([q("limit=100"), q("limit=100&cursor=c1")]);
    expect([view(b).today, view(b).hasMore]).toEqual(["Today: 199 handled \u00B7 199 answered \u00B7 0 elsewhere \u00B7 0 read", true]);
    expect(view(b).days.map((day) => [day.title, day.items.length])).toEqual([["Today", 199], ["Yesterday", 1]]);
    // `more()` reads the page after, and that one only.
    await b.model.more();
    expect(queries(b).at(-1)).toBe(q("limit=100&cursor=c2"));
    expect([ids(b).length, view(b).hasMore]).toEqual([203, false]);
    await b.model.more();
    expect(reads(b)).toHaveLength(3);
  });

  // InboxAppContractTests.eachChangeTheStoreTakesIsAnUpdateTheHistoryReadsAgainOn
  it("anItemThatLeavesTheStreamJoinsWithoutARead", async () => {
    const b = await shown();
    const before = b.f.requests.length;
    b.model.departed([leftWith("qna:00000000000f", "answered_in_pane", T0 - 1000)]);
    expect(b.model.view.get().days[0]!.items[0]!.id).toBe("qna:00000000000f");
    expect(view(b).today).toBe("Today: 4 handled \u00B7 2 answered \u00B7 1 elsewhere \u00B7 1 read");
    b.model.departed([{ ...sample("history-read"), stream: "rest", reason: null }]);      // marked unread: back in its run
    expect(ids(b)).not.toContain("page:8899aabbccddeeff0011223344556677");
    expect(ids(b)).toEqual(["qna:00000000000f", ANSWERED, DECISION]);
    expect(b.f.requests.length).toBe(before);
  });

  // The decision log (J172; history/decisions.ts) is made of the model's view and reads nothing by itself: it lists the answered items of the
  // pages held, of a search's results while one is on, of Recently Answered's, and of the pages again once the search has ended; and it
  // follows the view as Read's rows do, an item that rejoins the stream leaving it.
  it("theDecisionLogListsWhatTheViewHoldsOfThePagesAndOfASearchsResults", async () => {
    const b = await shown();
    const logged = (): string[] => decisionDays(view(b), T0, LA).flatMap((day) => day.lines.map((line) => line.id));
    expect([ids(b), logged()]).toEqual([[ANSWERED, DECISION, READ], [ANSWERED, DECISION]]);
    const before = b.f.requests.length;
    expect([logged(), b.f.requests.length - before], "the log asks hera for nothing").toEqual([[ANSWERED, DECISION], 0]);
    // A search: its results are the view's, and the log's lines are those of them that left by an answer.
    b.f.on("GET", HISTORY, page([raw("history-read"), raw("history-decision")], null));
    b.model.typed("director");
    expect(logged(), "while the search is asked for the view holds no day").toEqual([]);
    await b.clock.advance(400);
    expect([view(b).search?.type, ids(b), logged()]).toEqual(["found", [DECISION, READ], [DECISION]]);
    // The search ended: the pages' again. Recently Answered: his own answers, which the log lists the same.
    b.model.typed("");
    expect(logged()).toEqual([ANSWERED, DECISION]);
    b.model.setRecent(true);
    expect([ids(b), logged()]).toEqual([[ANSWERED, DECISION], [ANSWERED, DECISION]]);
    b.model.setRecent(false);
    // An item that rejoins the stream leaves the view, and the log with it.
    b.model.departed([{ ...sample("answered"), stream: "run", state: "open", reason: null, answer: null }]);
    expect([ids(b), logged()]).toEqual([[DECISION, READ], [DECISION]]);
  });

  // The fix wave's X10 (m5): Mark unread's snapshot puts the item back in
  // its run, and a search that listed it follows, as the pages do: the row
  // goes, and with it the Mark unread that a second press would have sent.
  it("aSearchsRowLeavesWhenItsItemRejoinsTheStream", async () => {
    const b = await shown();
    b.f.on("GET", HISTORY, page([raw("history-read"), raw("history-decision")], null));
    b.model.typed("director");
    await b.clock.advance(400);
    // Each row with whether it offers Mark unread.
    const offers = (): [string, boolean][] => view(b).days.flatMap((day) => day.items.map((item): [string, boolean] => [item.id,
      historyActions(item).some((action) => action.type === "markUnread")]));
    expect(offers()).toEqual([[DECISION, false], [READ, true]]);
    const before = b.f.requests.length;
    b.model.departed([{ ...sample("history-read"), stream: "rest", state: "open", reason: null }]);
    expect([offers(), view(b).search?.type, b.f.requests.length - before]).toEqual([[[DECISION, false]], "found", 0]);
    // The pages follow as they did: with the search ended the item is not listed either.
    b.model.typed("");
    expect(ids(b)).toEqual([ANSWERED, DECISION]);
    // A snapshot that changes no result of the search and no held item publishes nothing.
    b.model.typed("director");
    await b.clock.advance(400);
    const drawn = view(b);
    b.model.departed([{ ...sample("history-noise"), stream: "rest", state: "open", reason: null }, { ...sample("history-decision"), rev: 1 }]);
    expect(view(b)).toBe(drawn);
  });

  // The residual round's E4: the case above uses an item the pages hold
  // too, so the pages' own change publishes it. Here the search's result is
  // one the pages do not hold, and the search's change alone must publish:
  // no row, a new view, and nothing asked of hera.
  it("aSearchsChangeAloneIsPublished", async () => {
    const b = await shown();
    const noise = sample("history-noise");
    expect(ids(b)).not.toContain(noise.id);
    b.f.on("GET", HISTORY, page([raw("history-noise")], null));
    b.model.typed("noise");
    await b.clock.advance(400);
    expect(ids(b)).toEqual([noise.id]);
    const before = b.f.requests.length, drawn = view(b);
    b.model.departed([{ ...noise, stream: "rest", state: "open", reason: null }]);
    expect([ids(b), view(b) === drawn, view(b).search?.type, b.f.requests.length - before]).toEqual([[], false, "found", 0]);
  });

  // The fix wave's X10 (m8): a search whose call was never sent, as for a
  // query that the request's target refuses, used to stand `asking` for
  // ever. It ends with the search's own line, `Search failed.`
  it("aSearchThatWasNeverSentEndsWithItsLine", async () => {
    const b = await shown();
    // Half of a surrogate pair has no UTF-8: the request is not built, and nothing is sent.
    b.model.typed("ze\uD83D");
    await b.clock.advance(400);
    expect([view(b).search, view(b).loading, searches(b)]).toEqual([{ type: "failed", line: L.searchFailed }, false, []]);
    expect(L.searchFailed).toBe("Search failed.");
    // A later page that was never sent: the pages before it stay, under the line in the page's place, and nothing is on its way.
    b.f.on("GET", HISTORY, page([raw("history-decision")], "s1"));
    b.model.typed("zeb");
    await b.clock.advance(400);
    b.knobs.unsent = true;
    await b.model.more();
    const failed = view(b).search;
    expect(failed?.type === "found" && [failed.results.pageLine, failed.results.paging, failed.results.next]).toEqual([L.searchFailed, false, "s1"]);
    expect([view(b).loading, view(b).hasMore, ids(b), searches(b)]).toEqual([false, true, [DECISION], ["q=zeb&limit=200"]]);
    // A further `more()` asks for that page again.
    b.knobs.unsent = false;
    b.f.on("GET", HISTORY, page([raw("history-noise")], null));
    await b.model.more();
    const came = view(b).search;
    expect(came?.type === "found" && [came.results.pageLine, came.results.paging]).toEqual([null, false]);
    expect([searches(b), view(b).loading, view(b).hasMore]).toEqual([["q=zeb&limit=200", "q=zeb&limit=200&cursor=s1"], false, false]);
  });

  // The fix wave's X10 (m10, m46): C1.6 on each of the three ways an item
  // enters the model. hera serves withheld snapshots in a page of the
  // history and of a search; one that came with a Positron item's text all
  // the same is kept in its withheld form, as what leaves the stream is.
  it("aPositronItemOfAPageOrOfASearchIsKeptInItsWithheldForm", async () => {
    const withText = (id: string): Record<string, unknown> => ({ ...rawLeft(id, "answered", T0 - 1000), positron: true, withheld: false });
    const b = await bench();
    script(b.f, { "limit=100": page([withText("qna:00000000000a"), raw("history-read")], null),
      "q=zeb&limit=200": page([withText("qna:00000000000b")], "s1"),
      "q=zeb&limit=200&cursor=s1": page([withText("qna:00000000000c")], null) });
    await b.model.show();
    const shape = (): unknown[] => view(b).days.flatMap((day) => day.items.map((item) => [item.id, item.withheld, item.asker.title, item.ask, item.options]));
    expect(shape()).toEqual([["qna:00000000000a", true, null, null, null], [READ, false, "director", sample("history-read").ask, []]]);
    b.model.typed("zeb");
    await b.clock.advance(400);
    await b.model.more();
    // Two items of one moment, the greater id first.
    expect(shape()).toEqual([["qna:00000000000c", true, null, null, null], ["qna:00000000000b", true, null, null, null]]);
  });

  it("aSearchWaitsFourHundredMillisecondsAndAsksOnlyTheLastText", async () => {
    const b = await shown();
    b.f.on("GET", HISTORY, page([raw("history-noise")], null));
    b.model.typed("ze"); await b.clock.advance(399); b.model.typed("zeb"); await b.clock.advance(399);
    expect(searches(b)).toEqual([]);
    expect(b.model.view.get().search).toEqual({ type: "asking" });
    await b.clock.advance(1);
    expect(reads(b).at(-1)!.query).toBe("q=zeb&limit=200");
    expect(searches(b)).toHaveLength(1);
    expect([view(b).search?.type, view(b).typed, ids(b)]).toEqual(["found", "zeb", ["page:ccddeeff00112233445566778899aabb"]]);
  });

  it("theWordsOfASearchAreKeptNowhereButTheModelAndTheRequest", async () => {
    const b = await shown();
    b.model.typed("zebra crossing");
    await b.clock.advance(400);
    expect(searches(b).map((query) => new URLSearchParams(query).get("q"))).toEqual(["zebra crossing"]);
    expect([view(b).search?.type, view(b).typed]).toEqual(["found", "zebra crossing"]);
    expect(await everythingStored(b.db)).not.toContain("zebra");
    b.model.hide();
    expect([view(b).search, view(b).typed]).toEqual([null, ""]);
    expect(ids(b), "the pages stay").toEqual([ANSWERED, DECISION, READ]);
    await b.clock.advance(HISTORY_REREAD_MS);
    await b.model.show();
    expect([reads(b).length, searches(b).length, reads(b).at(-1)!.query]).toEqual([3, 1, q("limit=100", b.clock.now())]);
  });

  // Until 2026-12-14 this case was `offlineWithNothingHeldSaysSoAndAsksNothing`: no page was asked for while the
  // engine was not live. John's word of that day replaces the rule: a showing asks hera at once, whatever the sync
  // engine is doing, and says that there is nothing to show only once its own read has got no answer.
  it("aShowingAsksAtOnceWhateverTheEngineHearsAndSaysNothingToShowOnlyWhenNoAnswerCame", async () => {
    const b = await bench(), held = gate(b.f, { fail: true });
    b.knobs.offline = true;
    const showing = b.model.show();
    await settle();
    // The page is on its way: nothing says that hera is unreachable while she is being asked.
    expect([queries(b), view(b).line, view(b).loading, view(b).days]).toEqual([[q("limit=100")], null, true, []]);
    held.open();
    await showing;
    expect([reads(b).length, view(b).line, view(b).loading, view(b).days, view(b).today]).toEqual([1, UNREACHABLE, false, [], null]);
    // The engine still syncing, as in a device's first moments, and hera answers: the newest rows are drawn, under the connection's line.
    const syncing = await bench();
    syncing.f.on("GET", HISTORY, THREE());
    syncing.knobs.offline = true;
    await syncing.model.show();
    expect([ids(syncing), view(syncing).line, reads(syncing).length]).toEqual([[ANSWERED, DECISION, READ], OFFLINE_LINE, 1]);
    syncing.knobs.offline = false;
    syncing.model.connectionChanged();
    expect([ids(syncing), view(syncing).line, reads(syncing).length]).toEqual([[ANSWERED, DECISION, READ], null, 1]);
    // A page hera answered with nothing in it is no unreachable hera: the connection's line stands alone.
    const none = await bench();
    none.f.on("GET", HISTORY, page([], null));
    none.knobs.offline = true;
    await none.model.show();
    expect([view(none).line, view(none).days, reads(none).length]).toEqual([OFFLINE_LINE, [], 1]);
  });

  it("offlineKeepsTheRowsItHolds", async () => {
    const b = await shown();
    b.knobs.offline = true;
    b.model.refresh();
    expect([ids(b), view(b).line]).toEqual([[ANSWERED, DECISION, READ], "Offline \u00B7 last synced 14:20"]);
    // A showing a minute on asks hera all the same (the case above); no answer comes, and the rows stay under the line.
    b.f.on("GET", HISTORY, { fail: true });
    await b.clock.advance(HISTORY_REREAD_MS);
    await b.model.show();
    expect([ids(b), view(b).line, reads(b).length]).toEqual([[ANSWERED, DECISION, READ], OFFLINE_LINE, 2]);
    // The last page is held: `more()` has nothing to ask for.
    await b.model.more();
    expect(reads(b)).toHaveLength(2);
  });

  // `more()` is John's own act: it asks for the page after whatever the engine hears (until 2026-12-14 it asked nothing while the engine was not live).
  it("moreAsksForThePageAfterWhateverTheEngineHears", async () => {
    const b = await bench();
    script(b.f, { "limit=100": page([rawLeft("qna:000000000001", "answered", T0 - DAY_MS)], "c1"), "limit=100&cursor=c1": page([rawLeft("qna:000000000002", "answered", T0 - 2 * DAY_MS)], null) });
    await b.model.show();
    b.knobs.offline = true;
    await b.model.more();
    expect([queries(b), ids(b), view(b).hasMore, view(b).line]).toEqual([[q("limit=100"), q("limit=100&cursor=c1")], ["qna:000000000001", "qna:000000000002"], false, OFFLINE_LINE]);
  });

  // The fix wave's X11 (m47): a row's wait ends at hera's 202, and the row
  // then stays with a live Mark unread until the hold falls due. A second
  // press on it sends nothing: the flow refuses it with the first one's line.
  it("aSecondMarkUnreadOfOneRowSendsNothingWhileTheFirstIsOut", async () => {
    const b = await shown(), path = "/v1/items/" + READ + "/read";
    b.f.on("POST", path, accepted(H, "unread", READ));
    expect(await b.model.markUnread(sample("history-read"))).toEqual({ type: "held", holdId: H });
    expect(await b.model.markUnread(sample("history-read"))).toEqual({ type: "refused", line: "Marked unread \u00B7 director \u00B7 Undo" });
    expect([posts(b, path).length, b.flow.strip.get()?.text, b.flow.strip.get()?.holdId]).toEqual([1, "Marked unread \u00B7 director \u00B7 Undo", H]);
    // And two confirmed undos of one decision send one.
    b.f.on("POST", "/v1/decisions/nix-steward/D-3/undo", accepted(H2, "undo-decision", NIX_CHAT));
    expect(await b.model.undoDecision(sample("history-decision"))).toEqual({ type: "held", holdId: H2 });
    expect(await b.model.undoDecision(sample("history-decision"))).toEqual({ type: "refused", line: "D-3 undo \u00B7 nix-steward \u00B7 Undo" });
    expect(posts(b, "/v1/decisions/nix-steward/D-3/undo")).toHaveLength(1);
  });

  // The fix wave's X9 (S5): the line follows the connection at the moment
  // it changes, by a path that publishes and reads nothing, neither a page
  // nor the day's times. W5's Task 22 pinned that going live reads nothing
  // at all; W7's Task 27 re-rules it: the read a showing owed is made as the
  // engine turns live, by `wentLive()`, which the session calls then, after
  // this path, and which reads nothing where nothing is owed.
  it("connectionChangedPublishesAndReadsNothing", async () => {
    const b = await shown();
    const times = vi.spyOn(b.timing, "todayAnswerDurationsMs");
    b.knobs.offline = true;
    expect(view(b).line).toBeNull();
    b.model.connectionChanged();
    expect([ids(b), view(b).line, reads(b).length, times.mock.calls.length]).toEqual([[ANSWERED, DECISION, READ], OFFLINE_LINE, 1, 0]);
    b.knobs.offline = false;
    b.model.connectionChanged();
    b.model.wentLive();
    await settle();
    // Nothing was owed: turning live reads nothing either.
    expect([ids(b), view(b).line, reads(b).length, times.mock.calls.length]).toEqual([[ANSWERED, DECISION, READ], null, 1, 0]);
    // With nothing held it says so, and the read a showing owes is not made by the publishing path: `wentLive()` makes it.
    // (The showing is one of a page that may show no text, which is what leaves a read owed since 2026-12-14: until then
    // a showing made while the engine was not live owed its read too, and `wentLive()` did not make it while hera was unheard.)
    const empty = await bench();
    empty.f.on("GET", HISTORY, THREE());
    empty.knobs.offline = true;
    empty.knobs.mayRead = false;
    await empty.model.show();
    expect([view(empty).line, reads(empty)]).toEqual([UNREACHABLE, []]);
    empty.knobs.offline = false;
    empty.model.connectionChanged();
    await settle();
    expect([view(empty).line, view(empty).days, reads(empty)]).toEqual([null, [], []]);
    // Nor by `wentLive()` while the page may show no text, which leaves the read owed.
    empty.model.wentLive();
    await settle();
    expect(reads(empty)).toEqual([]);
    empty.knobs.mayRead = true;
    const at = empty.clock.now();
    empty.model.wentLive();
    await settle();
    // Made at once, with no health and no minute waited for; and once: it is owed no longer.
    expect([ids(empty), queries(empty), empty.clock.now() - at]).toEqual([[ANSWERED, DECISION, READ], [q("limit=100")], 0]);
    empty.model.wentLive();
    await settle();
    expect(reads(empty)).toHaveLength(1);
    // A screen that has gone is owed nothing it could show.
    const gone = await bench();
    gone.f.on("GET", HISTORY, THREE());
    gone.knobs.mayRead = false;
    await gone.model.show();
    gone.model.hide();
    gone.knobs.mayRead = true;
    gone.knobs.offline = false;
    gone.model.wentLive();
    await settle();
    expect(reads(gone)).toEqual([]);
  });

  // The fix wave's X9 (m41): while the page may show no text, hidden or
  // idle past its purge, the History asks hera for nothing: the read is
  // owed, and is made at the first `refresh()` once it may.
  it("aModelThatMayNotReadLeavesTheReadOwed", async () => {
    const b = await bench();
    b.f.on("GET", HISTORY, THREE());
    b.knobs.mayRead = false;
    await b.model.show();
    b.model.refresh();
    await settle();
    // No line either: hera is heard, and it is the page that may not read.
    expect([reads(b), view(b).days, view(b).line, view(b).loading]).toEqual([[], [], null, false]);
    b.knobs.mayRead = true;
    b.model.refresh();
    await settle();
    expect([ids(b), reads(b).length]).toEqual([[ANSWERED, DECISION, READ], 1]);
    // A purge with the screen still shown: the read is owed again, and waits in the same way.
    b.knobs.mayRead = false;
    b.model.forget();
    b.model.refresh();
    await b.clock.advance(HISTORY_REREAD_MS);
    await b.model.show();
    expect([view(b).days, reads(b).length]).toEqual([[], 1]);
    b.knobs.mayRead = true;
    b.model.refresh();
    await settle();
    expect([ids(b), reads(b).length]).toEqual([[ANSWERED, DECISION, READ], 2]);
  });

  it("markUnreadAndTheDecisionsUndoGoThroughTheFlow", async () => {
    const b = await shown();
    b.f.on("POST", "/v1/items/" + READ + "/read", accepted(H, "unread", READ));
    b.f.on("POST", "/v1/decisions/nix-steward/D-3/undo", accepted(H2, "undo-decision", NIX_CHAT));
    expect(await b.model.markUnread(sample("history-read"))).toEqual({ type: "held", holdId: H });
    expect(lastBody(b, "/v1/items/" + READ + "/read")).toEqual({ read: false, reason: null, hold_ms: 3000, write_id: A_WRITE_ID });
    expect(b.flow.strip.get()!.text).toBe("Marked unread \u00B7 director \u00B7 Undo");
    expect(await b.model.undoDecision(sample("history-decision"))).toEqual({ type: "held", holdId: H2 });
    expect(posts(b, "/v1/decisions/nix-steward/D-3/undo")).toHaveLength(1);
    expect(lastBody(b, "/v1/decisions/nix-steward/D-3/undo")).toEqual({ confirmed: true, hold_ms: 3000, write_id: A_WRITE_ID });
    expect(b.flow.strip.get()!.text).toBe("D-3 undo \u00B7 nix-steward \u00B7 Undo");
  });

  // InboxAppContractTests.chatOpenedAndADecisionUndoneCorrectAFullSwipeWithinTenMinutes, its decision half.
  it("aDecisionUndoneCorrectsAFullSwipeWithinTenMinutes", async () => {
    const b = await shown(), decision = sample("history-decision");
    await b.timing.swipeAnswered(decision, "A", true);
    b.f.on("POST", "/v1/decisions/nix-steward/D-3/undo", accepted(H, "undo-decision", NIX_CHAT));
    expect((await b.model.undoDecision(decision)).type).toBe("held");
    expect((await b.timing.records(0)).map((record) => [record.item_id, record.full_swipe, record.corrected])).toEqual([[DECISION, true, true]]);

    // An undo hera refuses corrects nothing, and shows her line.
    const r = await shown();
    await r.timing.swipeAnswered(decision, "A", true);
    r.f.on("POST", "/v1/decisions/nix-steward/D-3/undo", { status: 404, json: refusal("not_found", "No such decision.") });
    expect(await r.model.undoDecision(decision)).toEqual({ type: "refused", line: "No such decision." });
    expect((await r.timing.records(0)).map((record) => record.corrected)).toEqual([false]);
    expect([r.flow.strip.get()!.text, r.flow.strip.get()!.undoable]).toEqual(["No such decision.", false]);
  });

  it("forgetEmptiesEverything", async () => {
    const b = await shown();
    b.model.typed("zeb");
    b.model.forget();
    expect([view(b).days, view(b).today, view(b).search, view(b).typed, view(b).line, view(b).hasMore, view(b).loading, view(b).unreadable])
      .toEqual([[], null, null, "", null, false, false, 0]);
    // The search that waited is asked for nothing.
    await b.clock.advance(400);
    expect(searches(b)).toEqual([]);
  });
});

describe("the history's model, this client's own cases", () => {
  // The pages

  it("a showing reads again only once 60 s have passed since the last read began", async () => {
    const b = await shown();
    await b.clock.advance(HISTORY_REREAD_MS - 1);
    await b.model.show();
    expect(reads(b)).toHaveLength(1);
    await b.clock.advance(1);
    await b.model.show();
    expect(queries(b)).toEqual([q("limit=100"), q("limit=100", T0 + HISTORY_REREAD_MS)]);
    // A clock set back behind the last read waits for nothing.
    await b.clock.advance(-600_000);
    await b.model.show();
    expect(reads(b)).toHaveLength(3);
  });

  it("there is one read of the pages at a time, and a showing that meets one waits for it", async () => {
    const b = await bench(), held = gate(b.f, THREE());
    const first = b.model.show(), second = b.model.show();
    await settle();
    expect([reads(b).length, view(b).loading]).toEqual([1, true]);
    held.open();
    await Promise.all([first, second]);
    expect([reads(b).length, view(b).loading, ids(b).length]).toEqual([1, false, 3]);
  });

  it("with nothing held every showing reads", async () => {
    const b = await bench();
    b.f.on("GET", HISTORY, page([], null));
    await b.model.show();
    await b.model.show();
    expect(reads(b)).toHaveLength(2);
    expect([view(b).days, view(b).today]).toEqual([[], "Today: 0 handled \u00B7 0 answered \u00B7 0 elsewhere \u00B7 0 read"]);
  });

  // W7's Task 27 (parked by W5's fix wave as `a showing's re-read keeps the
  // furthest cursor, reach and unreadable count`). A showing reads the first
  // page again a minute on; as built, that page set the cursor, the reach
  // and the count anew, so that `More` asked again for pages already held,
  // the day's line went while the re-read's pages were all of today, and
  // elements counted on the later pages were counted no longer.
  it("aShowingsReReadKeepsTheFurthestCursorReachAndCount", async () => {
    const b = await bench();
    const n1 = "qna:0000000000d0", a1 = "qna:000000000001", a2 = "qna:000000000002", y1 = "qna:0000000000c8";
    // The first page ends yesterday, so a showing reads it alone; `More`, twice, reads two pages after it, each with one element that cannot be read.
    script(b.f, { "limit=100": page([...answeredRun(1, 2, T0 - 1000), rawLeft(y1, "answered", T0 - DAY_MS)], "c1"),
      "limit=100&cursor=c1": page([...answeredRun(101, 2, T0 - 2 * DAY_MS), 7], "c2"),
      "limit=100&cursor=c2": page([...answeredRun(201, 2, T0 - 2 * DAY_MS - HOUR_MS), { id: "qna:not an item" }], "c3") });
    await b.model.show();
    await b.model.more();
    await b.model.more();
    expect(queries(b)).toEqual([q("limit=100"), q("limit=100&cursor=c1"), q("limit=100&cursor=c2")]);
    expect([ids(b).length, view(b).hasMore, view(b).unreadable, view(b).today])
      .toEqual([7, true, 2, "Today: 2 handled \u00B7 2 answered \u00B7 0 elsewhere \u00B7 0 read"]);

    // A minute on the screen is shown again. One item has left the stream since, with an element that cannot be read beside it, and
    // every page the showing reads now ends today: it reads its five, and comes nowhere near the pages held.
    const again: Record<string, Scripted> = { "limit=100": page([rawLeft(n1, "answered", T0 + 30_000), 7, ...answeredRun(1, 2, T0 - 1000)], "e1") };
    for (let n = 1; n < HISTORY_PAGES_AT_ONCE; n += 1) again["limit=100&cursor=e" + n] = page(answeredRun(2, 1, T0 - 2000), "e" + (n + 1));
    script(b.f, { ...again, "limit=100&cursor=c3": page(answeredRun(301, 1, T0 - 2 * DAY_MS - 2 * HOUR_MS), null) });
    await b.clock.advance(HISTORY_REREAD_MS);
    await b.model.show();
    const later = T0 + HISTORY_REREAD_MS;
    expect(queries(b).slice(3)).toEqual([q("limit=100", later), q("limit=100&cursor=e1", later), q("limit=100&cursor=e2", later), q("limit=100&cursor=e3", later), q("limit=100&cursor=e4", later)]);
    // The reach is still the furthest page's, two days and an hour back, so the day's line stands, with the new item counted; the count is
    // still that of the pages held, of which the re-read's one is no more than they had; and there is still a page after them.
    expect([ids(b).length, ids(b)[0], view(b).hasMore, view(b).unreadable, view(b).today])
      .toEqual([8, n1, true, 2, "Today: 3 handled \u00B7 3 answered \u00B7 0 elsewhere \u00B7 0 read"]);
    // `More` goes on from the furthest page held, not from where the re-read stopped.
    await b.model.more();
    expect(queries(b).at(-1)).toBe(q("limit=100&cursor=c3", later));
    expect([ids(b).length, view(b).hasMore, view(b).unreadable]).toEqual([9, false, 2]);

    // The last page is held: a re-read that stops at its first page, which ends yesterday, leaves no page to ask for.
    script(b.f, { "limit=100": page([rawLeft(n1, "answered", T0 + 30_000), ...answeredRun(1, 2, T0 - 1000), rawLeft(y1, "answered", T0 - DAY_MS)], "f1") });
    await b.clock.advance(HISTORY_REREAD_MS);
    await b.model.show();
    expect([reads(b).length, ids(b).length, ids(b).slice(0, 4), view(b).hasMore, view(b).unreadable]).toEqual([10, 9, [n1, a1, a2, y1], false, 2]);
    await b.model.more();
    expect(reads(b)).toHaveLength(10);
    // A re-read that counts more elements than the pages held had says so: the count is never less than what the pages just read hold.
    script(b.f, { "limit=100": page([7, 7, 7, rawLeft(n1, "answered", T0 + 30_000), rawLeft(y1, "answered", T0 - DAY_MS)], "f1") });
    await b.clock.advance(HISTORY_REREAD_MS);
    await b.model.show();
    expect([view(b).hasMore, view(b).unreadable]).toEqual([false, 3]);
    // And one that comes as far as the pages held, here to the last page, is the count anew: of the pages as last read.
    script(b.f, { "limit=100": page([rawLeft(n1, "answered", T0 + 30_000), { id: "qna:not an item" }], null) });
    await b.clock.advance(HISTORY_REREAD_MS);
    await b.model.show();
    expect([view(b).hasMore, view(b).unreadable, ids(b).length]).toEqual([false, 1, 9]);
  });

  it("of two snapshots of one item the greater rev stays, and an element that cannot be read is counted and not shown", async () => {
    const b = await bench();
    const newer = { ...raw("history-read"), rev: 9, reason: { code: "noise", text: "Noise", at: "2026-11-07T21:05:00.000Z" } };
    b.f.on("GET", HISTORY, page([raw("answered"), { id: "qna:not an item" }, newer, 7], null));
    await b.model.show();
    expect([ids(b), view(b).unreadable]).toEqual([[ANSWERED, READ], 2]);
    // An older snapshot of the item, from a later read, changes nothing; the count is of the pages as last read.
    await b.clock.advance(HISTORY_REREAD_MS);
    b.f.on("GET", HISTORY, page([raw("answered"), raw("history-read")], null));
    await b.model.show();
    const read = view(b).days[0]!.items.find((item) => item.id === READ)!;
    expect([read.rev, read.reason?.text, view(b).unreadable]).toEqual([9, "Noise", 0]);
    // Nor does an older snapshot that a change brings, whether it would join or leave.
    b.model.departed([{ ...sample("history-read"), rev: 8, stream: "rest", reason: null }]);
    expect(ids(b)).toEqual([ANSWERED, READ]);
  });

  it("an item that went back to the stream while a page was on its way is not brought back by that page", async () => {
    const b = await shown();
    await b.clock.advance(HISTORY_REREAD_MS);
    const held = gate(b.f, THREE());
    const showing = b.model.show();
    await settle();
    b.model.departed([{ ...sample("history-read"), rev: 3, stream: "rest", reason: null }]);
    expect(ids(b)).toEqual([ANSWERED, DECISION]);
    held.open();
    await showing;
    expect(ids(b)).toEqual([ANSWERED, DECISION]);
    // A later page that serves a newer version of it out of the stream has it join again.
    await b.clock.advance(HISTORY_REREAD_MS);
    b.f.on("GET", HISTORY, page([{ ...raw("history-read"), rev: 4 }], null));
    await b.model.show();
    expect(ids(b)).toEqual([ANSWERED, DECISION, READ]);
  });

  it("a snapshot out of the stream with no reason is no item of the history", async () => {
    const b = await shown();
    b.model.departed([{ ...sample("answered"), id: "qna:00000000000f", state: "held", reason: null }]);
    expect(ids(b)).toEqual([ANSWERED, DECISION, READ]);
    b.model.departed([{ ...sample("answered"), rev: 2, state: "held", reason: null }]);
    expect(ids(b)).toEqual([DECISION, READ]);
  });

  it("a Positron item that leaves the stream with its text is kept in its withheld form", async () => {
    const b = await bench();
    const fetched: Item = { ...leftWith("qna:00000000000f", "answered", T0 - 1000), positron: true, withheld: false };
    b.model.departed([fetched]);
    b.f.on("GET", HISTORY, page([], null));
    await b.model.show();
    const kept = view(b).days[0]!.items[0]!;
    expect([kept.id, kept.withheld, kept.asker.title, kept.ask, kept.options]).toEqual(["qna:00000000000f", true, null, null, null]);
    expect(fetched.asker.title, "the snapshot handed in is left as it was").toBe("mail-dev");
  });

  // The day's line and the footer

  it("the day's line has the median of what today's answers took, read from the device's log", async () => {
    const b = await shown(), poll = sample("answered");
    b.timing.opened(poll);
    await b.clock.advance(9_800);
    await b.timing.closed(poll.id, "answered", "2", "screen");
    b.model.refresh();
    await settle();
    expect(view(b).today).toBe("Today: 3 handled \u00B7 2 answered (median 9.8 s) \u00B7 0 elsewhere \u00B7 1 read");
  });

  it("the days are titled anew as the clock moves, and the day's line counts the new day", async () => {
    const b = await shown();
    await b.clock.advance(DAY_MS);
    b.model.refresh();
    expect([days(b), view(b).today]).toEqual([[["Yesterday", [ANSWERED, DECISION, READ]]], "Today: 0 handled \u00B7 0 answered \u00B7 0 elsewhere \u00B7 0 read"]);
  });

  it("the footer is the day's reconciliation of the health, and none without one", async () => {
    const b = await shown();
    expect(view(b).footer).toBeNull();
    b.knobs.health = decodeHealth(parseJson(JSON.stringify((parseJson(fixture("stream-basic")) as { health: unknown }).health)));
    const told = b.knobs.health.reconciliation!;
    b.model.refresh();
    expect(view(b).footer).toBe("Discord pages today: " + told.discord_pages + " \u00B7 in the app: " + told.app_items + " \u00B7 menus not read by the scanner: " + told.missed_menus);
    b.knobs.health = { ...b.knobs.health, reconciliation: null };
    b.model.refresh();
    expect(view(b).footer).toBeNull();
  });

  // The search

  // W7's Task 27 (parked by W5 as `a search that is cancelled on the wire
  // once John has typed past it`). As built a call was given no signal: the
  // ask for words typed past was let end, and hera did its work for an
  // answer the model dropped. hera counts the read as it arrives, so the
  // abort saves the answer's work and not the read's place in the minute.
  it("aSearchTypedPastIsAbortedOnTheWire", async () => {
    const b = await shown(), replies: ((answer: Scripted) => void)[] = [];
    b.f.on("GET", HISTORY, () => new Promise<Scripted>((resolve) => {
      replies.push(resolve);
    }));
    b.model.typed("ze");
    await b.clock.advance(400);
    expect([searches(b), aborted(b)]).toEqual([["q=ze&limit=200"], [false]]);
    // John types on: the ask is aborted at the keystroke, before the pause of the new words has had its time.
    b.model.typed("zeb");
    await settle();
    expect([searches(b), aborted(b)]).toEqual([["q=ze&limit=200"], [true]]);
    // An aborted call ends as one that got no answer, and that is read of nothing: no line, and the words in the field are being asked for.
    expect([view(b).search, view(b).line, view(b).loading]).toEqual([{ type: "asking" }, null, false]);
    await b.clock.advance(400);
    expect([searches(b), aborted(b)]).toEqual([["q=ze&limit=200", "q=zeb&limit=200"], [true, false]]);
    // hera's answer to the first, were it on its way already, changes nothing.
    replies[0]!(page([raw("history-noise")], null));
    await settle();
    expect([view(b).search, ids(b)]).toEqual([{ type: "asking" }, []]);
    replies[1]!(page([raw("history-decision")], "s1"));
    await settle();
    expect([view(b).search?.type, ids(b), aborted(b)]).toEqual(["found", [DECISION], [true, false]]);

    // A later page is an ask of its search too: words typed past it abort it.
    const more = b.model.more();
    await settle();
    expect([searches(b).at(-1), aborted(b).at(-1), view(b).loading]).toEqual(["q=zeb&limit=200&cursor=s1", false, true]);
    b.model.typed("zebr");
    await more;
    expect([aborted(b), view(b).search, view(b).loading]).toEqual([[true, false, true], { type: "asking" }, false]);

    // The same words typed again, with other blanks, are not typed past: their ask may still answer while the pause runs, and is
    // aborted only as the later ask for them goes out, whose answer is the one read from then on.
    await b.clock.advance(400);
    b.model.typed("zebr ");
    await b.clock.advance(399);
    expect([searches(b).slice(3), aborted(b).slice(3)]).toEqual([["q=zebr&limit=200"], [false]]);
    await b.clock.advance(1);
    expect([searches(b).slice(3), aborted(b).slice(3)]).toEqual([["q=zebr&limit=200", "q=zebr&limit=200"], [true, false]]);

    // Words typed past and typed again at once: the aborted ask, which ends as one that got no answer, ends nothing of the new
    // search of the same words, which is still being asked for.
    b.model.typed("");
    expect(view(b).search).toBeNull();
    b.model.typed("zebr");
    await settle();
    expect([aborted(b).slice(3), view(b).search]).toEqual([[true, true], { type: "asking" }]);
    expect(searches(b)).toEqual(["q=ze&limit=200", "q=zeb&limit=200", "q=zeb&limit=200&cursor=s1", "q=zebr&limit=200", "q=zebr&limit=200"]);
    // The screen that goes, and a purge, abort the ask that is out as they end its search.
    await b.clock.advance(400);
    expect(aborted(b).slice(5)).toEqual([false]);
    b.model.hide();
    await settle();
    expect([aborted(b).slice(5), view(b).search]).toEqual([[true], null]);
    await b.model.show();
    b.model.typed("zebra");
    await b.clock.advance(400);
    b.model.forget();
    await settle();
    expect([aborted(b).slice(5), view(b).search, view(b).days]).toEqual([[true, true], null, []]);
    // An ask that was answered is never aborted afterwards.
    b.f.on("GET", HISTORY, page([raw("history-decision")], null));
    b.model.typed("zeb");
    await b.clock.advance(400);
    b.model.typed("zebr");
    await settle();
    expect([searches(b).slice(7), aborted(b).slice(7)]).toEqual([["q=zeb&limit=200"], [false]]);
  });

  it("a stale answer is never shown", async () => {
    const b = await shown();
    const opens: Record<string, () => void> = {};
    b.f.on("GET", HISTORY, (request) => new Promise<Scripted>((resolve) => {
      const q = new URLSearchParams(request.query).get("q") ?? "";
      opens[q] = () => resolve(page([raw(q === "ze" ? "history-noise" : "history-decision")], null));
    }));
    b.model.typed("ze");
    await b.clock.advance(400);
    b.model.typed("zeb");
    await b.clock.advance(400);
    expect(searches(b)).toEqual(["q=ze&limit=200", "q=zeb&limit=200"]);
    // The first query's answer comes after John typed on: the text in the field is still being asked for.
    opens.ze!();
    await settle();
    expect([view(b).search, ids(b)]).toEqual([{ type: "asking" }, []]);
    opens.zeb!();
    await settle();
    expect([view(b).search?.type, ids(b)]).toEqual(["found", [DECISION]]);
  });

  it("while a search is on, the days are its results, and none while it is asked for or failed; the day's line stays the pages'", async () => {
    const b = await shown(), today = view(b).today;
    b.f.on("GET", HISTORY, { status: 403, json: refusal("forbidden", "Not allowed.") });
    b.model.typed(" zeb ");
    expect([view(b).search, ids(b), view(b).today, view(b).typed]).toEqual([{ type: "asking" }, [], today, " zeb "]);
    await b.clock.advance(400);
    expect(searches(b)).toEqual(["q=zeb&limit=200"]);
    expect([view(b).search, ids(b), view(b).today]).toEqual([{ type: "failed", line: "Not allowed." }, [], today]);
    // A call that got no answer shows the connection's line.
    b.f.on("GET", HISTORY, { fail: true });
    b.model.typed("zebr");
    await b.clock.advance(400);
    expect(view(b).search).toEqual({ type: "failed", line: OFFLINE_LINE });
    // The same words typed again, with other blanks around them, are asked for again: what the search came to stands until hera answers.
    b.f.on("GET", HISTORY, page([raw("history-decision")], null));
    b.model.typed("zebr ");
    expect([view(b).search, view(b).typed, searches(b).length]).toEqual([{ type: "failed", line: OFFLINE_LINE }, "zebr ", 2]);
    await b.clock.advance(400);
    expect([searches(b), view(b).search?.type, ids(b)]).toEqual([["q=zeb&limit=200", "q=zebr&limit=200", "q=zebr&limit=200"], "found", [DECISION]]);
    // A blank text ends the search, and the pages show again.
    b.model.typed("  ");
    expect([view(b).search, ids(b)]).toEqual([null, [ANSWERED, DECISION, READ]]);
  });

  it("more() on a search asks for its next page, and each item shows once", async () => {
    const b = await shown();
    script(b.f, { "q=zeb&limit=200": page([raw("history-decision"), null], "s1"),
      "q=zeb&limit=200&cursor=s1": page([raw("history-decision"), raw("history-noise")], null) });
    b.model.typed("zeb");
    await b.clock.advance(400);
    expect([ids(b), view(b).hasMore]).toEqual([[DECISION], true]);
    const search = view(b).search;
    expect(search?.type === "found" && search.results.unreadable).toBe(1);
    await b.model.more();
    expect(searches(b)).toEqual(["q=zeb&limit=200", "q=zeb&limit=200&cursor=s1"]);
    expect([days(b), view(b).hasMore]).toEqual([[["Today", [DECISION]], ["Yesterday", ["page:ccddeeff00112233445566778899aabb"]]], false]);
    await b.model.more();
    expect(searches(b)).toHaveLength(2);
    // The pages' own next page is not asked for while a search is on.
    expect(queries(b).filter((query) => !query.includes("q="))).toEqual([q("limit=100")]);
  });

  it("a search's later page is on its way until it comes", async () => {
    const b = await shown();
    b.f.on("GET", HISTORY, page([raw("history-decision")], "s1"));
    b.model.typed("zeb");
    await b.clock.advance(400);
    const held = gate(b.f, page([raw("history-noise")], null));
    const more = b.model.more();
    await settle();
    expect(view(b).loading).toBe(true);
    held.open();
    await more;
    expect([view(b).loading, ids(b).length]).toEqual([false, 2]);
  });

  it("every text typed begins the pause anew, one that changes only blanks too, and what was found stands while its words are asked again", async () => {
    const b = await shown();
    b.f.on("GET", HISTORY, page([raw("history-decision")], null));
    b.model.typed("zeb");
    await b.clock.advance(400);
    expect([searches(b).length, ids(b)]).toEqual([1, [DECISION]]);
    b.f.on("GET", HISTORY, page([raw("history-noise")], null));
    b.model.typed("zeb "); await b.clock.advance(399); b.model.typed(" zeb "); await b.clock.advance(399);
    expect([searches(b).length, view(b).search?.type, ids(b), view(b).typed]).toEqual([1, "found", [DECISION], " zeb "]);
    await b.clock.advance(1);
    expect([searches(b), view(b).search?.type, ids(b)]).toEqual([["q=zeb&limit=200", "q=zeb&limit=200"], "found", ["page:ccddeeff00112233445566778899aabb"]]);
  });

  it("of two asks for the same words, the reply of the earlier one changes nothing once the later one is out", async () => {
    const b = await shown(), replies: ((answer: Scripted) => void)[] = [];
    b.f.on("GET", HISTORY, () => new Promise<Scripted>((resolve) => {
      replies.push(resolve);
    }));
    b.model.typed("zeb");
    await b.clock.advance(400);
    b.model.typed("zeb ");
    await b.clock.advance(400);
    expect(searches(b)).toEqual(["q=zeb&limit=200", "q=zeb&limit=200"]);
    replies[1]!(page([raw("history-decision")], null));
    await settle();
    expect([view(b).search?.type, ids(b)]).toEqual(["found", [DECISION]]);
    // The first ask is lost only now: what the second found is not taken away for it.
    replies[0]!({ fail: true });
    await settle();
    expect([view(b).search?.type, ids(b)]).toEqual(["found", [DECISION]]);
  });

  it("a search's later page that did not come is asked for again by more(), one ask at a time, and the page that comes ends its line", async () => {
    const b = await shown();
    const pageLine = (): string | null | undefined => {
      const search = view(b).search;
      return search?.type === "found" ? search.results.pageLine : undefined;
    };
    script(b.f, { "q=zeb&limit=200": page([raw("history-decision")], "s1"), "q=zeb&limit=200&cursor=s1": { fail: true } });
    b.model.typed("zeb");
    await b.clock.advance(400);
    await b.model.more();
    expect([pageLine(), view(b).hasMore, view(b).loading, ids(b)]).toEqual([OFFLINE_LINE, true, false, [DECISION]]);
    // Asked again, hera refuses it: her line stands in the other's place, and the page can still be asked for.
    script(b.f, { "q=zeb&limit=200&cursor=s1": { status: 403, json: refusal("forbidden", "Not allowed.") } });
    await b.model.more();
    expect([pageLine(), view(b).hasMore, view(b).loading, ids(b)]).toEqual(["Not allowed.", true, false, [DECISION]]);
    expect(searches(b)).toEqual(["q=zeb&limit=200", "q=zeb&limit=200&cursor=s1", "q=zeb&limit=200&cursor=s1"]);
    // While the page is on its way again, it is not asked for a second time.
    const held = gate(b.f, page([raw("history-noise")], null));
    const again = b.model.more();
    await settle();
    expect([view(b).loading, view(b).hasMore, pageLine(), searches(b).length]).toEqual([true, true, "Not allowed.", 4]);
    await b.model.more();
    expect(searches(b)).toHaveLength(4);
    held.open();
    await again;
    expect([pageLine(), view(b).hasMore, view(b).loading, ids(b)]).toEqual([null, false, false, [DECISION, "page:ccddeeff00112233445566778899aabb"]]);
    expect(searches(b).at(-1)).toBe("q=zeb&limit=200&cursor=s1");
  });

  it("a later page asked for again is on its way no longer once the search ends, the words change or a purge comes", async () => {
    const lostPage = async (): Promise<{ b: Bench; open: () => void; again: Promise<void> }> => {
      const b = await shown();
      script(b.f, { "q=zeb&limit=200": page([raw("history-decision")], "s1"), "q=zeb&limit=200&cursor=s1": { fail: true } });
      b.model.typed("zeb");
      await b.clock.advance(400);
      await b.model.more();
      const held = gate(b.f, page([raw("history-noise")], null)), again = b.model.more();
      await settle();
      expect(view(b).loading).toBe(true);
      return { b, open: held.open, again };
    };
    // A blank text ends the search: the page that comes after it is kept of nothing.
    const ended = await lostPage();
    ended.b.model.typed("");
    expect([view(ended.b).loading, view(ended.b).search]).toEqual([false, null]);
    ended.open();
    await ended.again;
    expect([view(ended.b).loading, view(ended.b).search, ids(ended.b)]).toEqual([false, null, [ANSWERED, DECISION, READ]]);
    // Other words: theirs is the search now, and the old page is no page of it.
    const changed = await lostPage();
    changed.b.model.typed("zebr");
    expect([view(changed.b).loading, view(changed.b).search]).toEqual([false, { type: "asking" }]);
    changed.open();
    await changed.again;
    expect([view(changed.b).loading, view(changed.b).search, ids(changed.b)]).toEqual([false, { type: "asking" }, []]);
    // A purge: nothing is on its way, and nothing is kept.
    const purged = await lostPage();
    purged.b.model.forget();
    expect([view(purged.b).loading, view(purged.b).search]).toEqual([false, null]);
    purged.open();
    await purged.again;
    expect([view(purged.b).loading, view(purged.b).search, view(purged.b).days]).toEqual([false, null, []]);
  });

  it("the screen that goes takes the search that waited with it", async () => {
    const b = await shown();
    b.model.typed("zeb");
    b.model.hide();
    await b.clock.advance(400);
    expect([searches(b), view(b).search, b.clock.pending]).toEqual([[], null, 0]);
  });

  // Recently Answered

  it("Recently Answered shows John's own answers of what the list shows", async () => {
    const b = await shown();
    b.model.departed([leftWith("qna:00000000000f", "answered_in_pane", T0 - 1000)]);
    b.model.setRecent(true);
    expect([view(b).recent, ids(b)]).toEqual([true, [ANSWERED, DECISION]]);
    expect(view(b).today, "the day's line is of the pages, whatever is shown").toBe("Today: 4 handled \u00B7 2 answered \u00B7 1 elsewhere \u00B7 1 read");
    // Of a search's results too.
    b.f.on("GET", HISTORY, page([raw("history-read"), raw("answered")], null));
    b.model.typed("zeb");
    await b.clock.advance(400);
    expect(ids(b)).toEqual([ANSWERED]);
    b.model.setRecent(false);
    expect([view(b).recent, ids(b)]).toEqual([false, [ANSWERED, READ]]);
  });

  // What a read that did not come shows

  it("a refusal's line is hera's reason, any other failure's the connection's, and a page that comes takes it away", async () => {
    const b = await shown();
    await b.clock.advance(HISTORY_REREAD_MS);
    b.f.on("GET", HISTORY, { status: 403, json: refusal("forbidden", "Not allowed.") });
    await b.model.show();
    expect([view(b).line, ids(b).length, view(b).loading]).toEqual(["Not allowed.", 3, false]);
    await b.clock.advance(HISTORY_REREAD_MS);
    b.f.on("GET", HISTORY, { status: 502, text: "<html>502 Bad Gateway</html>" });
    await b.model.show();
    expect(view(b).line).toBe(OFFLINE_LINE);
    await b.clock.advance(HISTORY_REREAD_MS);
    b.f.on("GET", HISTORY, { status: 200, json: { items: "none" } });
    await b.model.show();
    expect(view(b).line).toBe(OFFLINE_LINE);
    await b.clock.advance(HISTORY_REREAD_MS);
    b.f.on("GET", HISTORY, THREE());
    await b.model.show();
    expect([view(b).line, reads(b).length]).toEqual([null, 5]);
  });

  it("a 429 is asked again once, when the wait hera names is over, while the screen is shown", async () => {
    const paced = (waitS: number | null): Scripted => ({ status: 429, json: { error: { code: "rate_limited", reason: "Too many requests: wait 7 s.", args: {}, retry_after_s: waitS } } });
    const b = await bench();
    b.f.on("GET", HISTORY, paced(7));
    await b.model.show();
    expect([reads(b).length, view(b).line]).toEqual([1, "Too many requests: wait 7 s."]);
    await b.clock.advance(6_999);
    expect(reads(b)).toHaveLength(1);
    b.f.on("GET", HISTORY, THREE());
    await b.clock.advance(1);
    expect([queries(b), view(b).line, ids(b).length]).toEqual([[q("limit=100"), q("limit=100", T0 + 7_000)], null, 3]);

    // A second 429 is not waited for.
    const twice = await bench();
    twice.f.on("GET", HISTORY, paced(7));
    await twice.model.show();
    await twice.clock.advance(7_000);
    expect([reads(twice).length, view(twice).line, twice.clock.pending]).toEqual([2, "Too many requests: wait 7 s.", 0]);
    await twice.clock.advance(60_000);
    expect(reads(twice)).toHaveLength(2);

    // The screen that goes takes the wait with it; and a 429 that names no wait has none.
    const gone = await bench();
    gone.f.on("GET", HISTORY, paced(7));
    await gone.model.show();
    gone.model.hide();
    await gone.clock.advance(7_000);
    expect([reads(gone).length, gone.clock.pending]).toEqual([1, 0]);
    const unnamed = await bench();
    unnamed.f.on("GET", HISTORY, paced(null));
    await unnamed.model.show();
    expect([reads(unnamed).length, view(unnamed).line, unnamed.clock.pending]).toEqual([1, "Too many requests: wait 7 s.", 0]);
  });

  // Until 2026-12-14: `the read a showing owed is made once hera is heard again`, of a showing made while the engine
  // was not live. Such a showing reads at once now; what leaves a read owed is a page that may show no text, and a read
  // that got no answer, which is asked again at the next `refresh()` whatever the engine hears.
  it("the read a showing owed is made once the page may show text again", async () => {
    const b = await bench();
    b.knobs.mayRead = false;
    await b.model.show();
    b.model.refresh();
    expect(reads(b)).toHaveLength(0);
    b.knobs.mayRead = true;
    b.knobs.offline = true;
    b.f.on("GET", HISTORY, THREE());
    b.model.refresh();
    await settle();
    b.knobs.offline = false;
    b.model.connectionChanged();
    expect([reads(b).length, view(b).line, ids(b).length]).toEqual([1, null, 3]);
    b.model.refresh();
    await settle();
    expect(reads(b), "a read that came is owed no more").toHaveLength(1);

    // A read that got no answer is owed too, and one that hera refused is not.
    await b.clock.advance(HISTORY_REREAD_MS);
    b.f.on("GET", HISTORY, { fail: true });
    await b.model.show();
    expect(view(b).line).toBe(OFFLINE_LINE);
    b.f.on("GET", HISTORY, { status: 403, json: refusal("forbidden", "Not allowed.") });
    b.model.refresh();
    await settle();
    expect([reads(b).length, view(b).line]).toEqual([3, "Not allowed."]);
    b.model.refresh();
    await settle();
    expect(reads(b)).toHaveLength(3);
    // Nothing is read for a screen that has gone.
    const gone = await bench();
    gone.knobs.mayRead = false;
    await gone.model.show();
    gone.model.hide();
    gone.knobs.mayRead = true;
    gone.model.refresh();
    await settle();
    expect(reads(gone)).toHaveLength(0);
  });

  // The purge

  it("a reply that comes after a purge is kept of nothing", async () => {
    const b = await bench(), held = gate(b.f, THREE());
    const showing = b.model.show();
    await settle();
    b.model.forget();
    expect(view(b).loading).toBe(false);
    held.open();
    await showing;
    expect([view(b).days, view(b).today, view(b).loading, view(b).hasMore]).toEqual([[], null, false, false]);

    // A search's reply too, and the words typed are gone with it.
    const s = await shown(), answer = gate(s.f, page([raw("history-noise")], null));
    s.model.typed("zeb");
    await s.clock.advance(400);
    s.model.forget();
    expect([view(s).search, view(s).typed, view(s).days]).toEqual([null, "", []]);
    // The same words typed anew are a new search, of which the old call's reply is no answer.
    s.model.typed("zeb");
    answer.open();
    await settle();
    expect([view(s).search, ids(s), searches(s).length]).toEqual([{ type: "asking" }, [], 1]);
    await s.clock.advance(400);
    expect([view(s).search?.type, ids(s), searches(s).length]).toEqual(["found", ["page:ccddeeff00112233445566778899aabb"], 2]);
  });

  it("after a purge the screen that is still shown is read again at the next refresh", async () => {
    const b = await shown();
    b.model.setRecent(true);
    b.model.forget();
    expect([view(b).days, view(b).recent]).toEqual([[], true]);
    b.model.refresh();
    await settle();
    expect([reads(b).length, ids(b)]).toEqual([2, [ANSWERED, DECISION]]);
  });

  it("a listener that throws stops no purge, and is handed on", async () => {
    const b = await shown(), thrown = new Error("a listener's own");
    b.model.view.subscribe(() => {
      throw thrown;
    });
    b.model.forget();
    expect([view(b).days, b.faults]).toEqual([[], [thrown]]);
    b.model.departed([leftWith("qna:00000000000f", "answered", T0 - 1000)]);
    expect([ids(b), b.faults.length]).toEqual([["qna:00000000000f"], 2]);
  });

  // The writes

  it("an item that offers neither action sends nothing", async () => {
    const b = await shown();
    const none = { type: "refused", line: "" };
    expect(await b.model.markUnread(sample("answered"))).toEqual(none);
    expect(await b.model.undoDecision(sample("answered"))).toEqual(none);
    expect(await b.model.undoDecision(sample("history-read"))).toEqual(none);
    expect(await b.model.markUnread({ ...sample("history-read"), state: "cleared" })).toEqual(none);
    expect([b.f.requests.length, b.flow.strip.get()]).toEqual([1, null]);
  });

  it("a withheld item is marked unread under a line that names no title", async () => {
    const b = await shown(), id = "qna:00000000000f";
    const withheld: Item = { ...leftWith(id, "marked_read", T0 - 1000), state: "marked_read", positron: true, withheld: true };
    withheld.asker = { ...withheld.asker, title: null };
    b.f.on("POST", "/v1/items/" + id + "/read", accepted(H, "unread", id));
    expect((await b.model.markUnread(withheld)).type).toBe("held");
    expect(b.flow.strip.get()!.text).toBe("Marked unread \u00B7 Undo");
  });
});

// John's decision J53, "Keep the search" (W7's Task 48; the plan's decision
// 22): a screen that goes because a screen it pushed itself came in front
// says where it stood (`hide` with a place), and the model keeps the search,
// its results and the words typed beside that place, in memory alone, until
// the History is shown again, a purge comes, or the screen goes with nothing
// pushed. Nothing is asked of hera for the search at the return.
// John's word of 2026-12-14: "It should always show me today first and then go into the past in that order, so I see
// the most recent entry immediately, no matter whether I've run the app before or not. It should also age items out of
// this list once they're more than three days past."
describe("the history's model: three days, newest first", () => {
  const A = "qna:00000000000a", B = "qna:00000000000b", C = "qna:00000000000c", OLD = "qna:0000000000f0";

  it("everyReadOfThePagesNamesTheThreeDaysToHera, and a search names none", async () => {
    const b = await bench();
    script(b.f, { "limit=100": page([rawLeft(A, "answered", T0 - 1000), rawLeft(B, "answered", T0 - DAY_MS)], "c1"),
      "limit=100&cursor=c1": page([rawLeft(C, "answered", T0 - 2 * DAY_MS)], null), "q=zebra&limit=200": page([], null) });
    await b.model.show();
    // 72 hours before the device's clock, to the millisecond, as the wire spells a time.
    expect([HISTORY_REACH_MS, queries(b)]).toEqual([72 * 3_600_000, ["since=2026-11-04T22:20:05.000Z&limit=100"]]);
    // A page after is asked with the bound of its own moment.
    await b.clock.advance(1_500);
    await b.model.more();
    expect(queries(b).at(-1)).toBe("since=2026-11-04T22:20:06.500Z&limit=100&cursor=c1");
    // The pages end where hera says no item follows within the bound: `more()` has nothing to ask for.
    expect([ids(b), view(b).hasMore]).toEqual([[A, B, C], false]);
    await b.model.more();
    expect(reads(b)).toHaveLength(2);
    // The search is over all hera keeps.
    b.model.typed("zebra");
    await b.clock.advance(400);
    expect(searches(b)).toEqual(["q=zebra&limit=200"]);
  });

  it("theNewestIsFirstAndOlderOnesComeAfterItInThatOrder, however the pages and the stream bring them", async () => {
    const b = await bench();
    // hera's page in an order of its own, and items that left the stream since, handed in the order a catch-up brings them: oldest first.
    b.f.on("GET", HISTORY, page([rawLeft(C, "answered", T0 - 2 * DAY_MS), rawLeft(A, "answered", T0 - 1000), rawLeft(B, "answered", T0 - DAY_MS)], null));
    b.model.departed([leftWith("qna:0000000000d2", "answered", T0 - 2 * DAY_MS - 5000), leftWith("qna:0000000000d1", "answered", T0 - DAY_MS - 5000), leftWith("qna:0000000000d0", "answered", T0 - 500)]);
    await b.model.show();
    expect(days(b)).toEqual([["Today", ["qna:0000000000d0", A]], ["Yesterday", [B, "qna:0000000000d1"]], ["Thursday 5 November", [C, "qna:0000000000d2"]]]);
  });

  it("anItemThatLeftBeforeTheThreeDaysIsNeverHeldOrDrawn, whether a page or the stream brings it", async () => {
    const b = await bench();
    // hera serves one all the same, a millisecond before the bound, beside one at the bound itself.
    b.f.on("GET", HISTORY, page([rawLeft(A, "answered", T0 - 1000), rawLeft(B, "answered", T0 - HISTORY_REACH_MS), rawLeft(OLD, "answered", T0 - HISTORY_REACH_MS - 1)], null));
    await b.model.show();
    expect(ids(b)).toEqual([A, B]);
    // The stream brings the log's past, as the engine's catch-up may: fifteen days back, four, and just before the bound. None joins,
    // and none has the view drawn anew or the day's times read: a walk of the past costs the screen nothing.
    const drawn = view(b), times = vi.spyOn(b.timing, "todayAnswerDurationsMs");
    b.model.departed([leftWith("qna:0000000000e0", "answered", T0 - 15 * DAY_MS), leftWith("qna:0000000000e1", "marked_read", T0 - 4 * DAY_MS),
      leftWith("qna:0000000000e2", "answered_in_pane", T0 - HISTORY_REACH_MS - 1)]);
    expect([ids(b), view(b) === drawn, times.mock.calls.length]).toEqual([[A, B], true, 0]);
    // One that left within them joins, as it always did.
    b.model.departed([leftWith(C, "answered", T0 - HISTORY_REACH_MS + 1)]);
    expect(ids(b)).toEqual([A, C, B]);
    // A later version of a held item that says it left before the bound takes it out of the list.
    b.model.departed([{ ...leftWith(A, "answered", T0 - 5 * DAY_MS), rev: 99 }]);
    expect(ids(b)).toEqual([C, B]);
    // With nothing held, on a model that was never shown: the stream's past alone draws nothing.
    const fresh = await bench();
    fresh.model.departed(Array.from({ length: 50 }, (_, n) => leftWith("qna:" + (0xa000 + n).toString(16).padStart(12, "0"), "answered", T0 - 15 * DAY_MS + n * 3_600_000)));
    expect([view(fresh).days, ids(fresh)]).toEqual([[], []]);
  });

  it("anItemIsDroppedAsItPassesTheThreeDays: at the minute's refresh, and at a showing", async () => {
    const b = await bench();
    // Three items: one of now, one that passes the bound in 30 s, one in 90 s.
    b.f.on("GET", HISTORY, page([rawLeft(A, "answered", T0 - 1000), rawLeft(B, "answered", T0 - HISTORY_REACH_MS + 90_000), rawLeft(C, "answered", T0 - HISTORY_REACH_MS + 30_000)], null));
    await b.model.show();
    expect(ids(b)).toEqual([A, B, C]);
    // hera would serve them no more; what is held is aged by the clock alone, with nothing asked.
    b.f.on("GET", HISTORY, page([rawLeft(A, "answered", T0 - 1000)], null));
    await b.clock.advance(30_000);
    b.model.refresh();
    expect([ids(b), reads(b).length]).toEqual([[A, B, C], 1]);
    await b.clock.advance(1);
    b.model.refresh();
    expect([ids(b), reads(b).length]).toEqual([[A, B], 1]);
    // And at a showing, before its re-read's answer comes.
    b.model.hide();
    await b.clock.advance(60_000);
    const held = gate(b.f, page([rawLeft(A, "answered", T0 - 1000)], null));
    const showing = b.model.show();
    await settle();
    expect([ids(b), view(b).loading]).toEqual([[A], true]);
    held.open();
    await showing;
    expect(ids(b)).toEqual([A]);
  });

  it("theDaysLineAndRecentlyAnsweredKeepTheirRulesWithinTheThreeDays", async () => {
    const b = await bench();
    b.f.on("GET", HISTORY, page([rawLeft(A, "answered", T0 - 1000), rawLeft(B, "marked_read", T0 - 2000), rawLeft(C, "answered", T0 - 2 * DAY_MS)], null));
    await b.model.show();
    expect(view(b).today).toBe("Today: 2 handled \u00B7 1 answered \u00B7 0 elsewhere \u00B7 1 read");
    b.model.setRecent(true);
    expect(ids(b)).toEqual([A, C]);
  });

  it("aSearchsResultsAreNotBoundedByTheThreeDays", async () => {
    const b = await bench();
    script(b.f, { "limit=100": page([rawLeft(A, "answered", T0 - 1000)], null), "q=zebra&limit=200": page([rawLeft(OLD, "answered", T0 - 12 * DAY_MS), rawLeft(A, "answered", T0 - 1000)], null) });
    await b.model.show();
    b.model.typed("zebra");
    await b.clock.advance(400);
    expect(ids(b)).toEqual([A, OLD]);
    // The search ended, the list is the pages' again: three days.
    b.model.typed("");
    expect(ids(b)).toEqual([A]);
  });
});

describe("the history's model: a search kept while a screen pushed from the History is in front (J53)", () => {
  // The two items a search of `zebra` finds, as hera's one page of it: the decision, which is the newer, and the read notice.
  const TWO = (): Scripted => page([raw("history-read"), raw("history-decision")], null);
  // The ids of the items a search has found, in hera's order; null while it has found none.
  const found = (b: Bench): string[] | null => {
    const search = view(b).search;
    return search?.type === "found" ? search.results.items.map((item) => item.id) : null;
  };

  // A bench that is shown, with `zebra` typed and found: the two items.
  async function searched(): Promise<Bench> {
    const b = await shown();
    b.f.on("GET", HISTORY, TWO());
    b.model.typed("zebra");
    await b.clock.advance(400);
    expect([view(b).search?.type, view(b).typed, ids(b), searches(b)]).toEqual(["found", "zebra", [DECISION, READ], ["q=zebra&limit=200"]]);
    return b;
  }

  it("aSearchIsKeptWhileAScreenPushedFromTheHistoryIsInFront", async () => {
    const b = await searched(), before = view(b).search, asked = reads(b).length;
    b.model.hide({ selected: READ, offset: 640 });
    // While the pushed screen is in front the model holds what it held.
    expect([view(b).typed, view(b).search]).toEqual(["zebra", before]);
    await b.model.show();
    expect(view(b).typed).toBe("zebra");
    expect(view(b).search).toEqual(before);
    expect([view(b).search?.type, found(b), ids(b)]).toEqual(["found", [READ, DECISION], [DECISION, READ]]);
    // Nothing was asked of hera since the hide: no search, and no page, the pages being a moment old.
    expect([searches(b), reads(b).length - asked, b.clock.pending]).toEqual([["q=zebra&limit=200"], 0, 0]);
    // The place is given once, and then forgotten.
    expect(b.model.takePlace()).toEqual({ selected: READ, offset: 640 });
    expect(b.model.takePlace()).toBeNull();
    // The search given back is the field's search as before: a blank text ends it, and the pages show.
    b.model.typed("");
    expect([view(b).search, ids(b)]).toEqual([null, [ANSWERED, DECISION, READ]]);
  });

  it("aKeptSearchFollowsTheStreamWhileItsScreenIsAway", async () => {
    const b = await searched(), asked = reads(b).length;
    b.model.hide({ selected: READ, offset: 640 });
    // The first item is back in its run while the pushed screen is in front.
    b.model.departed([{ ...sample("history-decision"), stream: "rest", state: "open", reason: null }]);
    await b.model.show();
    expect([view(b).typed, view(b).search?.type, found(b), ids(b)]).toEqual(["zebra", "found", [READ], [READ]]);
    expect([searches(b), reads(b).length - asked]).toEqual([["q=zebra&limit=200"], 0]);
    expect(b.model.takePlace()).toEqual({ selected: READ, offset: 640 });
  });

  it("aSearchsAnswerThatComesWhileItsScreenIsAwayIsKept", async () => {
    // The ask is out when the screen goes: it is not aborted, and its page is the search's.
    const out = await shown(), held = gate(out.f, TWO());
    out.model.typed("zebra");
    await out.clock.advance(400);
    expect([searches(out), view(out).search]).toEqual([["q=zebra&limit=200"], { type: "asking" }]);
    out.model.hide({ selected: null, offset: 0 });
    await settle();
    expect([aborted(out), view(out).search, view(out).typed]).toEqual([[false], { type: "asking" }, "zebra"]);
    held.open();
    await settle();
    await out.model.show();
    expect([view(out).typed, view(out).search?.type, found(out), searches(out)]).toEqual(["zebra", "found", [READ, DECISION], ["q=zebra&limit=200"]]);

    // The pause before the ask still runs when the screen goes: it is kept running, and hera is asked once at its end.
    const paused = await shown();
    paused.f.on("GET", HISTORY, TWO());
    paused.model.typed("zebra");
    await paused.clock.advance(399);
    paused.model.hide({ selected: null, offset: 0 });
    expect([searches(paused), paused.clock.pending]).toEqual([[], 1]);
    await paused.clock.advance(1);
    await paused.model.show();
    expect([view(paused).typed, view(paused).search?.type, found(paused), searches(paused)]).toEqual(["zebra", "found", [READ, DECISION], ["q=zebra&limit=200"]]);
  });

  it("aKeptSearchGoesAtAPurge", async () => {
    const b = await searched();
    b.model.hide({ selected: READ, offset: 640 });
    b.model.forget();
    expect([view(b).typed, view(b).search, view(b).days]).toEqual(["", null, []]);
    b.f.on("GET", HISTORY, THREE());
    await b.model.show();
    expect([view(b).typed, view(b).search, ids(b)]).toEqual(["", null, [ANSWERED, DECISION, READ]]);
    expect(b.model.takePlace()).toBeNull();
    // Nothing of the search is asked after the purge: the one search, and the pages read anew.
    expect([searches(b), reads(b).at(-1)!.query]).toEqual([["q=zebra&limit=200"], q("limit=100", b.clock.now())]);
  });

  // The plan's decision 22: the memory is one, and J53's "place" covers a History with no search on.
  it("aPlaceIsKeptWithNoSearchOn", async () => {
    const b = await shown();
    b.model.hide({ selected: ANSWERED, offset: 640 });
    await b.model.show();
    expect([view(b).typed, view(b).search, ids(b)]).toEqual(["", null, [ANSWERED, DECISION, READ]]);
    expect(b.model.takePlace()).toEqual({ selected: ANSWERED, offset: 640 });
    expect(b.model.takePlace()).toBeNull();
    // A purge in the show's stead takes the place at once.
    b.model.hide({ selected: ANSWERED, offset: 640 });
    b.model.forget();
    expect(b.model.takePlace()).toBeNull();
    // And a screen that goes with nothing pushed leaves no place of an earlier going behind.
    b.model.hide({ selected: ANSWERED, offset: 640 });
    b.model.hide();
    expect(b.model.takePlace()).toBeNull();
  });

  // `theWordsOfASearchAreKeptNowhereButTheModelAndTheRequest`, run across a hide with a place and a show: the same expectations.
  it("theWordsOfAKeptSearchAreStillKeptNowhereButTheModelAndTheRequest", async () => {
    const b = await shown();
    b.model.typed("zebra crossing");
    await b.clock.advance(400);
    expect(searches(b).map((query) => new URLSearchParams(query).get("q"))).toEqual(["zebra crossing"]);
    expect([view(b).search?.type, view(b).typed]).toEqual(["found", "zebra crossing"]);
    expect(await everythingStored(b.db)).not.toContain("zebra");
    b.model.hide({ selected: ANSWERED, offset: 640 });
    // Kept, the words are the model's still, and in no store.
    expect([view(b).search?.type, view(b).typed]).toEqual(["found", "zebra crossing"]);
    expect(await everythingStored(b.db)).not.toContain("zebra");
    await b.clock.advance(HISTORY_REREAD_MS);
    await b.model.show();
    expect([view(b).search?.type, view(b).typed]).toEqual(["found", "zebra crossing"]);
    // The showing reads the pages, a minute on, and asks for no search: the one request that carried the words is the only one.
    expect([reads(b).length, searches(b).length, reads(b).at(-1)!.query]).toEqual([3, 1, q("limit=100", b.clock.now())]);
    expect(await everythingStored(b.db)).not.toContain("zebra");
    // The place holds an item's id and a number, and none of the words.
    const place = b.model.takePlace();
    expect(place).toEqual({ selected: ANSWERED, offset: 640 });
    expect(JSON.stringify(place)).not.toContain("zebra");
    // The screen that then goes with nothing pushed takes the search and its words, as built.
    b.model.hide();
    expect([view(b).search, view(b).typed]).toEqual([null, ""]);
    expect(ids(b), "the pages stay").toEqual([ANSWERED, DECISION, READ]);
    expect(await everythingStored(b.db)).not.toContain("zebra");
  });
});

describe("the stillness of the history's rows (the pre-flight's F12)", () => {
  const BUTTON = { by: "button", clicks: 1 } as const;

  it("each row holds one place, counted down the list as it is drawn, with the writes it offers", async () => {
    const b = await shown();
    b.model.departed([leftWith("qna:00000000000f", "answered", T0 - DAY_MS)]);
    expect(historyPlaces(view(b))).toEqual({ places: 7, rows: [
      { id: ANSWERED, place: 2, moves: 1, writes: [] },
      { id: DECISION, place: 3, moves: 3, writes: ["chat", "undoDecision:D-3"] },
      { id: READ, place: 4, moves: 2, writes: ["markUnread"] },
      { id: "qna:00000000000f", place: 6, moves: 1, writes: [] },
    ] });
    // A line above the rows holds a place of its own: the list's line, and what a search says before its rows.
    b.knobs.offline = true;
    b.model.refresh();
    expect(historyPlaces(view(b)).rows.map((row) => row.place)).toEqual([3, 4, 5, 7]);
    b.knobs.offline = false;
    b.f.on("GET", HISTORY, page([raw("history-read"), null], null));
    b.model.typed("zeb");
    expect(historyPlaces(view(b))).toEqual({ places: 2, rows: [] });
    await b.clock.advance(400);
    expect(historyPlaces(view(b))).toEqual({ places: 4, rows: [{ id: READ, place: 3, moves: 2, writes: ["markUnread"] }] });
    b.f.on("GET", HISTORY, page([], null));
    b.model.typed("zebr");
    await b.clock.advance(400);
    expect(historyPlaces(view(b))).toEqual({ places: 2, rows: [] });
    b.f.on("GET", HISTORY, { fail: true });
    b.model.typed("zebra");
    await b.clock.advance(400);
    expect(historyPlaces(view(b))).toEqual({ places: 2, rows: [] });
  });

  it("a row that comes up under the pointer takes no press until it has stood, and none of a pointer at rest until its rest time has passed", async () => {
    const b = await shown(), rows = new HistoryWrites(b.clock.now);
    rows.drew(view(b));
    expect([rows.waits(READ), rows.taken(READ, BUTTON)]).toEqual([true, null]);
    await b.clock.advance(LIST_SETTLE_MS);
    expect([rows.waits(READ), rows.still.waitsFor(b.clock.now())]).toEqual([false, null]);
    rows.still.pointer(READ, 10, 300);
    rows.still.pointer(READ, 11, 300);
    expect(rows.taken(READ, BUTTON)?.id).toBe(READ);
    // The second click of a double click is refused, and counted; the press after it is taken, whatever its count (stream/stillness.ts).
    expect([rows.taken(READ, { by: "button", clicks: 2 }), rows.still.refused.get()]).toEqual([null, 1]);
    expect(rows.taken(READ, { by: "button", clicks: 3 })?.id).toBe(READ);

    // The row above leaves: the row comes up to its place, under a pointer at rest.
    b.model.departed([{ ...sample("history-decision"), rev: 4, stream: "rest", reason: null }]);
    rows.drew(view(b));
    rows.still.pointer(READ, 11, 300);
    expect([rows.waits(READ), rows.taken(READ, BUTTON), rows.taken(READ, { by: "menu", clicks: 1 })]).toEqual([true, null, null]);
    expect([rows.still.waitsFor(b.clock.now()), rows.still.refused.get()]).toEqual([LIST_SETTLE_MS, 1]);
    // Its settle time over, the click of the pointer at rest is refused and counted; the one after it is taken.
    await b.clock.advance(LIST_SETTLE_MS);
    expect([rows.waits(READ), rows.taken(READ, BUTTON), rows.still.refused.get()]).toEqual([false, null, 2]);
    expect(rows.taken(READ, BUTTON)?.id).toBe(READ);
    // A row that was not pressed: refused until the rest time has passed, taken then with no move, and at once where the pointer moves over it.
    await b.clock.advance(REST_MS - LIST_SETTLE_MS - 1);
    expect(rows.taken(ANSWERED, BUTTON)).toBeNull();
    await b.clock.advance(1);
    expect(rows.taken(READ, BUTTON)?.id).toBe(READ);
    // A key on the row is held by no place.
    expect(rows.taken(ANSWERED, { by: "key" })?.id).toBe(ANSWERED);
  });

  it("a press is made on the item of the last drawing, and on none that is drawn no more", async () => {
    const b = await shown(), rows = new HistoryWrites(b.clock.now);
    expect([rows.item(READ), rows.waits(READ), rows.taken(READ, { by: "key" })]).toEqual([null, true, null]);
    rows.drew(view(b));
    expect(rows.item(READ)).toBe(view(b).days[0]!.items[2]);
    // A row drawn anew for another version of its item waits, whatever reaches for it.
    await b.clock.advance(LIST_SETTLE_MS);
    b.model.departed([{ ...sample("history-read"), rev: 3, reason: { code: "noise", text: "Noise", at: "2026-11-07T21:00:00.000Z" } }]);
    rows.drew(view(b));
    expect([rows.item(READ)?.rev, rows.waits(READ), rows.taken(READ, { by: "key" })]).toEqual([3, true, null]);
    // The purge empties the drawing, and the rows with it.
    b.model.forget();
    rows.drew(view(b));
    expect([rows.item(READ), rows.taken(READ, { by: "key" })]).toEqual([null, null]);
  });
});
