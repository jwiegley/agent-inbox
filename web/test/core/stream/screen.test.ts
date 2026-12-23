// The stream's screen as one value (S5.1 to S5.3, S5.7; J91; the design,
// 7.4): the model's rows in the words the screen shows, an unreachable host's
// group open or shut, the outbox's review row, a row closed where it stands
// after its item left, what came since under its own head at the end, a
// Positron row's text from its copy alone, and the line of an empty stream.
// And what the screen's parts take of that value: what follows the heading's
// name, a run's header in its two parts, and the row a link's tag names.
//
// The tests are this plan's own, over a real StreamModel and StableStream on
// the wire samples. T0 is 2026-11-07T22:20:05Z, 14:20:05 in Los Angeles.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { describe, expect, it } from "vitest";
import { NO_MARKS } from "../../../src/core/stream/local";
import { StreamModel } from "../../../src/core/stream/model";
import { rowActions } from "../../../src/core/stream/rowActions";
import { headerParts, LinkArrival, returnStep, ReturnPlace, rowOfTag, standsAsSheet, stillWhere, streamScreen, titleRest } from "../../../src/core/stream/screen";
import type { ScreenRow } from "../../../src/core/stream/screen";
import { GATHER_MS, READY_WAIT_MS, StableStream } from "../../../src/core/stream/stable";
import { decodeHealth } from "../../../src/core/wire/health";
import { decodeItem } from "../../../src/core/wire/item";
import type { Item, ItemOption } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { formatWireTime } from "../../../src/core/wire/time";
import { T0 } from "../../support/keys";
import { fixture } from "../../support/node";
import { listable } from "../../support/session";

const LA = "America/Los_Angeles";

// The sample is taken as a row of the Inbox (support/session.ts's `listable`): three of stream-basic's samples are no
// rows as they are served, since J123 and J125 (John's words of 2026-12-03), and the cases here hold another rule.
// A decoded sample, with the keys of `overrides` in place of its own.
function item(name: string, overrides: Partial<Item> = {}): Item {
  return { ...listable(decodeItem(parseJson(fixture(name)))), ...overrides };
}

// The samples' ids and tags.
const POLL = "qna:2b3b5c56de32", POSITRON = "qna:7d0e4b1c9a2f", CLIO_MENU = "qna:c1c2c3c4c5c6";
const POLL_TAG = "2805c8d5d9dfcc11", CLIO_MENU_TAG = "fa0dd1e62b2a2eaa", CLIO_NOTICE_TAG = "9306ab0394cb5bd9";

// clio unreachable since 13:02 in Los Angeles, as a sync serves it.
const down = decodeHealth(parseJson('{"hosts":[{"host":"clio","reachable":false,"since":"2026-11-07T21:02:00.000Z","open_items":2,"blocking_items":1}]}'));
const counts = { unread: 11, blocking: 7, rest: 4, badge: 6, check: 0, unreachable: { clio: 2 }, questions: 7, chats: 2, notices: 2 };

// A model over `items` and the list a screen draws of it: a new one, which its first taking opens.
function listOf(items: Item[]): { model: StreamModel; list: StableStream } {
  const model = new StreamModel(() => T0);
  model.update(items, counts, null, NO_MARKS);
  return { model, list: new StableStream() };
}

// What a screen is drawn with where a test says nothing else.
const PLAIN = { local: NO_MARKS, rowCopies: new Map<string, Item>(), openGroups: new Set<string>(), synced: true, lastSyncedMs: T0, nowMs: T0, timeZone: LA };

describe("the stream's screen", () => {
  it("theScreenIsTheModelsRowsInTheirWords", () => {
    const model = new StreamModel(() => T0), list = new StableStream();
    model.update([item("c17-poll"), item("d3-permission"), item("clio-menu"), item("notice-stall"), item("clio-notice")], counts, down, { ...NO_MARKS, notSent: 1 });
    const p = { ...PLAIN, view: model.view.get(), list };
    const screen = streamScreen(p);
    // J82 and J91: the sections that have a row, in the page's order, each under the number of its own items, an unreachable host's among them, and the
    // title under the number of them all and, after it, of those on the host out of reach (J126, John's word of 2026-12-03; the gateway's counts until
    // then); the questions newest first (J94), headed by the review's one row.
    expect([p.view.title, screen.sections.map((r) => [r.section, r.header])]).toEqual(["Inbox 5 \u00B7 2 on clio", [["questions", "QUESTIONS 3"], ["notices", "NOTICES 2"]]]);
    expect(screen.sections[0]!.rows.map((r) => r.key)).toEqual(["not-sent", "qna:9f3c0d1e2a4b", "qna:2b3b5c56de32", "unreachable-questions-clio"]);
    expect(screen.sections[0]!.rows[3]).toEqual({ type: "group", key: "unreachable-questions-clio", host: "clio", line: "clio unreachable since 13:02 \u00B7 1 item", open: false,
      opens: "unreachable-questions-clio", stale: null, rows: [] });
    expect(screen.sections[0]!.rows[0]).toEqual({ type: "review", key: "not-sent", line: "Not sent (1) \u00B7 Review" });
    expect(screen.sections[1]!.rows.map((r) => r.key)).toEqual(["page:0123456789abcdef0123456789abcdef", "unreachable-notices-clio"]);
    // An item's row says the run hera puts its item in, by which a blocking one is told from the others of its section.
    expect([screen.sections[0]!.rows[1], screen.sections[1]!.rows[0]]).toMatchObject([{ type: "item", run: "blocking" }, { type: "item", run: "rest" }]);
    expect(streamScreen({ ...p, openGroups: new Set(["unreachable-notices-clio"]) }).sections[1]!.rows.at(-1)).toMatchObject({ open: true, rows: [{ type: "item", itemId: "page:00112233445566778899aabbccddeeff", run: "rest" }] });
    expect([screen.clear, screen.gathering]).toEqual([null, false]);
  });

  // An item's row whole: the row's words, the state a reader of the page hears after them, whether it is a Positron item's, and the actions it was drawn with.
  it("anItemsRowIsItsPresentationWithItsStateInWords", () => {
    const { model, list } = listOf([item("c17-poll"), item("notice-stall")]);
    const p = { ...PLAIN, view: model.view.get(), list };
    const [poll] = streamScreen(p).sections[0]!.rows;
    expect(poll).toMatchObject({ type: "item", key: POLL, itemId: POLL, state: "unopened", positron: false,
      row: { kindLabel: "POLL", bang: false, title: "ares-pipeline", host: "hera", age: "11m", line: "Write the migration for file (2) only, or both?", unopened: true } });
    expect(poll?.type === "item" && poll.actions).toEqual(rowActions(item("c17-poll"), NO_MARKS, true, false));
    // Once John has opened it the row has no state to say: its dot goes where the row stands, which changes nothing of its box.
    const opened = streamScreen({ ...p, local: { ...NO_MARKS, opened: new Set([POLL]) } }).sections[0]!.rows[0];
    expect(opened).toMatchObject({ type: "item", key: POLL, state: null, row: { unopened: false } });
    // The filter's bar is the model's own, and a section with no row is not there.
    expect([streamScreen(p).sections.map((r) => r.section), streamScreen(p).filterBar]).toEqual([["questions", "notices"], null]);
  });

  // A row that offers no answer and reads otherwise than when it came to stand says so (stable.ts's `held`), by which the screen holds it to the box it had.
  it("aRowThatReadsOtherwiseThanItStoodSaysThatItIsHeld", () => {
    const notice = item("notice-stall");
    const { model, list } = listOf([item("c17-poll"), notice]);
    const drawn = (): Extract<ScreenRow, { type: "item" }> | undefined => streamScreen({ ...PLAIN, view: model.view.get(), list }).sections.flatMap((one) => one.rows)
      .flatMap((row) => (row.type === "item" && row.itemId === notice.id ? [row] : []))[0];
    const first = drawn();
    expect([first?.held, first?.whole]).toEqual([false, true]);
    model.update([item("c17-poll"), { ...notice, rev: notice.rev + 1, ask: (notice.ask ?? "") + " And it says more now." }], counts, null, NO_MARKS);
    const later = drawn();
    expect([later?.held, later?.row.line === first?.row.line], "in other words, held to its box").toEqual([true, false]);
  });

  it("anEmptyStreamReadsClearOnlyAfterASync", () => {
    const model = new StreamModel(() => T0), list = new StableStream();
    const p = { ...PLAIN, view: model.view.get(), list, synced: false };
    expect(streamScreen(p).clear).toBeNull();
    expect(streamScreen({ ...p, synced: true }).clear).toBe("Nothing waiting \u00B7 synced 14:20:05");
    expect(streamScreen({ ...p, synced: true }).sections).toEqual([]);
    // A sync that ended at no time the page knows says nothing.
    expect(streamScreen({ ...p, synced: true, lastSyncedMs: null }).clear).toBeNull();
    // The same once an update has brought no item.
    model.update([], counts, null, NO_MARKS);
    expect(streamScreen({ ...p, view: model.view.get(), synced: true }).clear).toBe("Nothing waiting \u00B7 synced 14:20:05");
  });

  // Nothing is left only when nothing is: a list that has drawn nothing yet, and a filter that hides every row, are not a clear stream.
  it("aListThatGathersOrAFilterIsNotClear", () => {
    const { model, list } = listOf([]);
    // hera has not been heard since the page opened: the list waits, and says so.
    const gathering = streamScreen({ ...PLAIN, view: model.view.get(), list, settled: false });
    expect([gathering.sections, gathering.gathering, gathering.clear]).toEqual([[], true, null]);
    expect(streamScreen({ ...PLAIN, view: model.view.get(), list, settled: false, nowMs: T0 + GATHER_MS }).gathering).toBe(false);
    const filtered = listOf([item("c17-poll")]);
    filtered.model.setFilter({ kinds: ["notice"], host: null, group: null, riskyOnly: false });
    const screen = streamScreen({ ...PLAIN, view: filtered.model.view.get(), list: filtered.list });
    expect([screen.sections, screen.filterBar, screen.clear]).toEqual([[], "Filtered: NOTICE \u00B7 1 hidden (1 blocking) \u00B7 Clear", null]);
  });

  it("aPositronRowReadsItsTextOnlyFromItsCopyAtTheSnapshotsRev", () => {
    const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
    const withheld = item("c17-positron");
    const fetched: Item = { ...withheld, withheld: false, ask: text.ask, options: text.options, asker: { ...withheld.asker, title: text.title } };
    const bare = listOf([withheld]);
    expect(streamScreen({ ...PLAIN, view: bare.model.view.get(), list: bare.list }).sections[0]!.rows[0]).toMatchObject({ type: "item", itemId: POSITRON, positron: true, row: { title: "Positron item", line: null } });
    const whole = listOf([withheld]);
    const copied = streamScreen({ ...PLAIN, view: whole.model.view.get(), list: whole.list, rowCopies: new Map([[POSITRON, fetched]]) }).sections[0]!.rows[0];
    expect(copied).toMatchObject({ type: "item", itemId: POSITRON, positron: true, row: { title: "pos-train", line: "Retry the shard on gpu-7?" } });
    // The snapshot moved on to rev 2 and the copy is of rev 1: its text is of an item that is no longer this one.
    const later = listOf([{ ...withheld, rev: 2 }]);
    const stale = streamScreen({ ...PLAIN, view: later.model.view.get(), list: later.list, rowCopies: new Map([[POSITRON, fetched]]) }).sections[0]!.rows[0];
    expect(stale).toMatchObject({ type: "item", positron: true, row: { title: "Positron item", line: null } });
  });

  // The screens' review, U4 (ruling Q13): the item a row was drawn from is
  // derived once, as the list draws the row, and the stream's screen answers
  // on that. A row presents the copy mergeDisplay picks; a row inside an
  // unreachable host's group says so; a shut group draws no row, so none of
  // its items is there to answer; and a closed row carries none.
  it("anItemsRowCarriesTheItemItWasDrawnFrom", () => {
    const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
    const poll = item("c17-poll"), withheld = item("c17-positron");
    const fetched: Item = { ...withheld, withheld: false, ask: text.ask, options: text.options, asker: { ...withheld.asker, title: text.title } };
    const rowsOf = (screen: ReturnType<typeof streamScreen>) => screen.sections.flatMap((section) => section.rows);
    const of = (screen: ReturnType<typeof streamScreen>, id: string) => {
      const found = rowsOf(screen).find((row) => row.type === "item" && row.itemId === id);
      if (found?.type !== "item") throw new Error("no row of " + id);
      return found;
    };
    // The screen of `items` on a list of its own, with `rowCopies` in hand.
    const drawn = (items: Item[], rowCopies: Map<string, Item> = new Map()): ReturnType<typeof streamScreen> => {
      const { model, list } = listOf(items);
      return streamScreen({ ...PLAIN, view: model.view.get(), list, rowCopies });
    };
    // With no copy: the snapshot itself, and no row is grouped.
    const bare = drawn([poll, withheld]);
    expect([of(bare, POLL).item, of(bare, POLL).grouped, of(bare, POSITRON).item, of(bare, POSITRON).grouped]).toEqual([poll, false, withheld, false]);
    expect(of(bare, POLL).item).toBe(poll);
    // The Positron copy where its rev is at least the snapshot's: the row is drawn from the copy, with its text, and that is what an answer is made on.
    const copied = of(drawn([poll, withheld], new Map([[POSITRON, fetched]])), POSITRON);
    expect([copied.item, copied.row.title, copied.row.line]).toEqual([fetched, "pos-train", "Retry the shard on gpu-7?"]);
    const ahead = of(drawn([poll, withheld], new Map([[POSITRON, { ...fetched, rev: withheld.rev + 1 }]])), POSITRON);
    expect([ahead.item.rev, ahead.item.ask]).toEqual([withheld.rev + 1, "Retry the shard on gpu-7?"]);
    // The snapshot where it is the newer: the copy is of an item that is no longer this one, and the row is drawn from the snapshot.
    const moved = { ...withheld, rev: withheld.rev + 1 };
    const stale = of(drawn([poll, moved], new Map([[POSITRON, fetched]])), POSITRON);
    expect([stale.item, stale.row.title]).toEqual([moved, "Positron item"]);

    // A group that is shut draws no row of its items; open, each is drawn from its item and marked as grouped.
    const menu = item("clio-menu"), notice = item("notice-stall");
    const grouped = new StreamModel(() => T0), groupedList = new StableStream();
    grouped.update([poll, menu, notice], counts, down, NO_MARKS);
    const g = { ...PLAIN, view: grouped.view.get(), list: groupedList };
    const inner = (screen: ReturnType<typeof streamScreen>) => rowsOf(screen).flatMap((row) => (row.type === "group" ? row.rows : []));
    expect([inner(streamScreen(g)), rowsOf(streamScreen(g)).filter((row) => row.type === "item").map((row) => row.type === "item" && [row.itemId, row.grouped])]).toEqual([
      [], [[POLL, false], [notice.id, false]]]);
    const open = inner(streamScreen({ ...g, openGroups: new Set(["unreachable-questions-clio"]) }));
    expect(open.map((row) => row.type === "item" && [row.itemId, row.item, row.grouped])).toEqual([[CLIO_MENU, menu, true]]);

    // The host is reachable again (John's word of 2026-12-03: nothing under his pointer changes but by his own act). The group stands where it
    // stood, a group of what was: the line it had, a line that says what became of it, and as open or as shut as he had it, by the key it stood
    // under; open, the row inside it is a row of what was. The item it held is a row of its own at the list's end, and no row moved.
    const places = (screen: ReturnType<typeof streamScreen>): string[] => rowsOf(screen).map((row) => (row.type === "group" ? row.opens : row.key));
    const before = places(streamScreen(g));
    grouped.update([poll, menu, notice], counts, null, NO_MARKS);
    const back = { ...g, view: grouped.view.get() };
    const shut = rowsOf(streamScreen(back)), at = before.indexOf("unreachable-questions-clio");
    const was = shut[at];
    if (was?.type !== "group") throw new Error("no group stands where the group stood");
    expect([was.key === was.opens, was.opens, was.line, was.stale, was.open, was.rows]).toEqual([false, "unreachable-questions-clio", "clio unreachable since 13:02 \u00B7 1 item", "Changed: see the end", false, []]);
    expect([places(streamScreen(back)).slice(0, before.length), shut.at(-1)?.type === "item" && [shut.at(-1)?.key, (shut.at(-1) as { grouped?: boolean }).grouped]]).toEqual([before, [CLIO_MENU, false]]);
    const opened = rowsOf(streamScreen({ ...back, openGroups: new Set(["unreachable-questions-clio"]) }))[at];
    if (opened?.type !== "group") throw new Error("no group stands where the group stood");
    expect([opened.open, opened.rows.map((row) => row.type === "was" && [row.itemId, row.stale, row.line, row.item])]).toEqual([true, [[CLIO_MENU, "changed", "Changed: see the end", menu]]]);

    // And inside a group that still is one, while he has it open: the row of an item another hand took stands where it stood, a row of what was,
    // over the row that still waits, and the group's line counts the one that waits.
    const other = { ...poll, id: "qna:aaaaaaaaaaaa", tag: "aaaaaaaaaaaaaaaa", asker: { ...poll.asker, host: "clio" } };
    const two = new StreamModel(() => T0), twoList = new StableStream();
    two.update([other, menu, notice], counts, down, NO_MARKS);
    const t = { ...PLAIN, list: twoList, openGroups: new Set(["unreachable-questions-clio"]) };
    const groupOf = (screen: ReturnType<typeof streamScreen>) => {
      const found = rowsOf(screen).find((row) => row.type === "group" && row.key === "unreachable-questions-clio");
      if (found?.type !== "group") throw new Error("no group");
      return found;
    };
    const both = groupOf(streamScreen({ ...t, view: two.view.get() }));
    expect([both.line, both.rows.map((row) => row.type)]).toEqual(["clio unreachable since 13:02 \u00B7 2 items", ["item", "item"]]);
    const taken = both.rows[0]!.type === "item" ? both.rows[0]!.itemId : "";
    two.update([other, menu, notice].filter((one) => one.id !== taken), counts, down, NO_MARKS);
    const one = groupOf(streamScreen({ ...t, view: two.view.get() }));
    expect([one.line, one.stale, one.rows.map((row) => [row.type, row.type === "item" ? row.itemId : row.type === "was" ? row.itemId + " " + row.line : ""])])
      .toEqual(["clio unreachable since 13:02 \u00B7 1 item", null, [["was", taken + " No longer waiting"], ["item", both.rows[1]!.type === "item" ? both.rows[1]!.itemId : ""]]]);
  });

  // A row of what was says what is true of its item (the lead's word of 2026-12-04). hera's own switch marks every open question as one that is
  // answered at its terminal alone; such an item is no row of the Inbox (J123), but it is in the stream still and waits: its row of what was says
  // where it is answered, in the page's words for such an item, and `No longer waiting` only once hera has taken the item out of the stream.
  it("aRowOfWhatWasWhoseItemWaitsStillAtItsTerminalSaysSoAndNotThatItWaitsNoLonger", () => {
    const poll = item("c17-poll"), notice = item("notice-stall");
    const { model, list } = listOf([poll, notice]);
    const off: Item = { ...poll, marks: { ...poll.marks, needs_pane: "Answers are switched off on hera. Answer at the terminal: ares-pipeline on hera" } };
    let stored: Item = off;
    const p = { ...PLAIN, list, stored: (id: string): Item | null => (id === POLL ? stored : null) };
    const first = streamScreen({ ...p, view: model.view.get() }), drawn = first.sections[0]?.rows[0];
    model.update([off, notice], counts, null, NO_MARKS);
    const lineOf = (): unknown => {
      const was = streamScreen({ ...p, view: model.view.get() }).sections[0]?.rows[0];
      return was?.type === "was" && drawn?.type === "item" ? [was.itemId, was.stale, was.line, was.row === drawn.row, was.actions === drawn.actions] : null;
    };
    expect(lineOf()).toEqual([POLL, "gone", "Answer at the terminal", true, true]);
    // Answered there, hera takes it out of the stream: the same row says so.
    stored = { ...poll, stream: null, reason: { code: "answered_in_pane", text: "Answered at the terminal: 2", at: formatWireTime(T0) } };
    model.update([notice], counts, null, NO_MARKS);
    expect(lineOf()).toEqual([POLL, "gone", "No longer waiting", true, true]);
  });

  // A flag he set on the session in another window or on another device (J272) takes its rows here as hera stamps their items, which are in the
  // stream still: a row of what was says what took it. A stamp that a gateway without the flag has left on an item says nothing.
  it("aRowThatAFlagSetElsewhereTookSaysFlagged", () => {
    const poll = item("c17-poll"), notice = item("notice-stall");
    const has = decodeHealth(parseJson('{"session_flags":true}')), local = { ...NO_MARKS, flags: true } as const;
    const { model, list } = listOf([poll, notice]);
    const flagged: Item = { ...poll, asker: { ...poll.asker, flagged: true } };
    const p = { ...PLAIN, local, list, stored: (id: string): Item | null => (id === POLL ? flagged : null) };
    streamScreen({ ...p, view: model.view.get() });
    model.update([flagged, notice], counts, has, local);
    const screen = streamScreen({ ...p, view: model.view.get() }), was = screen.sections[0]?.rows[0];
    expect(was?.type === "was" ? [was.itemId, was.stale, was.line] : null).toEqual([POLL, "gone", "Flagged"]);
    // The row of an item answered at its terminal alone, under a gateway gone back to one without the flag: the stamp on it is no word of hers.
    const pane = { ...flagged, marks: { ...poll.marks, needs_pane: "Answer at the terminal: ares-pipeline on hera" } }, old = listOf([poll, notice]);
    const q = { ...PLAIN, list: old.list, stored: (id: string): Item | null => (id === POLL ? pane : null) };
    streamScreen({ ...q, view: old.model.view.get() });
    old.model.update([pane, notice], counts, null, NO_MARKS);
    const left = streamScreen({ ...q, view: old.model.view.get() }).sections[0]?.rows[0];
    expect(left?.type === "was" ? left.line : null).toBe("Answer at the terminal");
  });

  // John's word of 2026-12-03 (what he sees does not change under him): a row whose item hera took stands on as a row of what was,
  // drawn as it was with a line that says so, and is no item's, while a row he can still press stands after it. The rows of what
  // was at the list's end, and all of them once every row is one, leave by themselves (98875a4d: nothing would come up under his
  // pointer if they went, and a list whose last rows had all been taken read no `Nothing waiting`): the list is clear then.
  it("aRowWhoseItemHeraTookStandsAsARowOfWhatWasAndTheListReadsClearOnlyOnceItHasGone", () => {
    const poll = item("c17-poll"), notice = item("notice-stall");
    const { model, list } = listOf([poll, notice]);
    const left: Item = { ...poll, stream: null, reason: { code: "answered_in_pane", text: "Answered at the terminal: 2", at: formatWireTime(T0) } };
    const p = { ...PLAIN, list, stored: (id: string): Item | null => (id === POLL ? left : null) };
    const first = streamScreen({ ...p, view: model.view.get() });
    expect(first.sections.map((one) => [one.section, one.rows.map((row) => row.key)])).toEqual([["questions", [POLL]], ["notices", [notice.id]]]);
    const drawn = first.sections[0]?.rows[0];
    model.update([notice], counts, null, NO_MARKS);
    const screen = streamScreen({ ...p, view: model.view.get() });
    // The row stands in its section, as it was drawn: its words and its actions are the ones it had.
    const was = screen.sections[0]?.rows[0];
    expect([screen.sections.map((one) => [one.section, one.rows.map((row) => row.type)]), screen.clear]).toEqual([[["questions", ["was"]], ["notices", ["item"]]], null]);
    expect(was?.type === "was" && drawn?.type === "item" ? [was.itemId, was.stale, was.line, was.row, was.actions, was.key === POLL] : null)
      .toEqual([POLL, "gone", "No longer waiting", drawn?.type === "item" ? drawn.row : null, drawn?.type === "item" ? drawn.actions : null, false]);
    // The last row of an item goes too: no row is left that he could press, so neither row of what was is drawn, and the stream is clear.
    model.update([], counts, null, NO_MARKS);
    const none = streamScreen({ ...p, view: model.view.get() });
    expect([none.sections.flatMap((one) => one.rows.map((row) => row.type)), none.clear]).toEqual([[], "Nothing waiting \u00B7 synced 14:20:05"]);
    // A fresh open, as his Refresh makes: no row of what was is kept, and the stream is clear.
    list.reopen();
    const fresh = streamScreen({ ...p, view: model.view.get() });
    expect([fresh.sections, fresh.clear]).toEqual([[], "Nothing waiting \u00B7 synced 14:20:05"]);
  });

  // A row that offers answers and whose item asks otherwise, and one whose question hera reads again: each is a row of what was, with its line.
  it("aRowThatAsksOtherwiseAndARowReadAgainSayWhatBecameOfThem", () => {
    const poll = item("c17-poll"), notice = item("notice-stall");
    const { model, list } = listOf([poll, notice]);
    const p = { ...PLAIN, list };
    streamScreen({ ...p, view: model.view.get() });
    model.update([{ ...poll, rev: poll.rev + 1, marks: { ...poll.marks, rereading: true } }, notice], counts, null, NO_MARKS);
    const reading = streamScreen({ ...p, view: model.view.get() }).sections[0]?.rows[0];
    expect(reading?.type === "was" ? [reading.key, reading.itemId, reading.stale, reading.line] : null).toEqual([POLL, POLL, "reading", "Changed at the terminal: re-reading"]);
    model.update([{ ...poll, rev: poll.rev + 2, ask: "Another question altogether?", display_digest: "sha256:" + "ab".repeat(32) }, notice], counts, null, NO_MARKS);
    const asked = streamScreen({ ...p, view: model.view.get() });
    const stale = asked.sections[0]?.rows[0];
    expect(stale?.type === "was" ? [stale.itemId, stale.stale, stale.line, stale.row.line] : null).toEqual([POLL, "changed", "Changed: see the end", poll.ask]);
    // The item's own row is under NEW, at the end, with the new words.
    const last = asked.sections.at(-1);
    expect([last?.section, last?.rows.map((row) => (row.type === "item" ? [row.itemId, row.row.line] : null))]).toEqual(["new", [[POLL, "Another question altogether?"]]]);
  });

  // The row John's own write has taken, the mark of this device's alone, is not drawn either, and is back where it stood once the mark lifts.
  it("aRowThisDevicesWriteHasIsNotDrawnAndComesBackWhereItStood", () => {
    const poll = item("c17-poll"), other = item("d3-permission");
    const model = new StreamModel(() => T0), list = new StableStream();
    model.update([poll, other], counts, null, NO_MARKS);
    const keys = (local: typeof NO_MARKS): string[] => streamScreen({ ...PLAIN, local, view: model.view.get(), list }).sections.flatMap((one) => one.rows.map((row) => row.key));
    const before = keys(NO_MARKS);
    expect(before).toContain(POLL);
    const sending = { ...NO_MARKS, sending: new Set([POLL]) };
    model.update([poll, other], counts, null, sending);
    expect(keys(sending)).toEqual(before.filter((key) => key !== POLL));
    model.update([poll, other], counts, null, NO_MARKS);
    expect(keys(NO_MARKS)).toEqual(before);
  });

  // J91: what came while the list was shown stands after everything drawn, under a head of its own.
  it("whatCameSinceStandsUnderItsOwnHeadAtTheEnd", () => {
    const { model, list } = listOf([item("notice-stall")]);
    const first = streamScreen({ ...PLAIN, view: model.view.get(), list });
    expect(first.sections.map((one) => one.section)).toEqual(["notices"]);
    // A question arrives: it would sort above the notice, and stands under it.
    model.update([item("notice-stall"), item("c17-poll")], counts, null, NO_MARKS);
    const after = streamScreen({ ...PLAIN, view: model.view.get(), list });
    expect(after.sections.map((one) => [one.section, one.header, one.rows.map((row) => row.key)])).toEqual([
      ["notices", "NOTICES 1", first.sections[0]!.rows.map((row) => row.key)], ["new", "NEW", [POLL]]]);   // the head counts its own section's items (J126)
    // Drawn anew, it stands in its section.
    list.reopen();
    expect(streamScreen({ ...PLAIN, view: model.view.get(), list }).sections.map((one) => one.section)).toEqual(["questions", "notices"]);
  });
});

describe("what the screen's parts take of it", () => {
  // The root heading draws the name in its own treatment, and what follows the name after it (the look-and-feel addendum, section 11).
  // audit-53, Q4(a) (J126): what the numbers say and what the list shows agree in every drawing that is painted. A Positron item's row is kept
  // off the list until its text is in hand, 3 s at the most (stable.ts), and until 2026-12-18 the title and the section's header counted the item
  // from hera's word of it: `Inbox 2` and `QUESTIONS 2` over one row. The screen tells the model which rows its drawing keeps off as that drawing
  // is committed, and is drawn again of the model's numbers before any paint (StreamScreen.tsx): `painted` is that second drawing.
  it("theNumbersAreThoseOfTheRowsDrawnWhileARowWaitsForItsText", () => {
    const withheld = item("c17-positron");
    const { model, list } = listOf([item("c17-poll"), withheld]);
    let coming = true, nowMs = T0;
    const painted = (): { title: string; heads: string[]; rows: string[]; gathering: boolean } => {
      const draw = (): ReturnType<typeof streamScreen> => streamScreen({ ...PLAIN, view: model.view.get(), list, nowMs, ready: (one) => !(coming && one.id === POSITRON) });
      draw();
      model.keepsOff(list.keptOff);
      const screen = draw();
      return { title: model.view.get().title, heads: screen.sections.map((one) => one.header), rows: screen.sections.flatMap((one) => one.rows.map((row) => row.key)), gathering: screen.gathering };
    };
    // The list gathers: no row is drawn, and no section's header; the title is the model's.
    expect(painted()).toEqual({ title: "Inbox 2", heads: [], rows: [], gathering: true });
    // Drawn without the row that waits: one row, and one in the title and in its header.
    nowMs += GATHER_MS;
    expect(painted()).toEqual({ title: "Inbox 1", heads: ["QUESTIONS 1"], rows: [POLL], gathering: false });
    expect(model.view.get().showing, "the pane beside the list is cleared by the items the list is to show, the one on its way among them").toBe(2);
    // The text is in hand: the row comes at the end, and the numbers with it, in one drawing.
    coming = false;
    expect(painted()).toEqual({ title: "Inbox 2", heads: ["QUESTIONS 2", "NEW"], rows: [POLL, POSITRON], gathering: false });

    // The same for an item that comes to a list that stands, and whose text never comes: counted from the drawing that draws it as it is.
    const stands = listOf([item("c17-poll")]);
    const shown = (at: number, ready: boolean): [string, string[]] => {
      const draw = (): ReturnType<typeof streamScreen> => streamScreen({ ...PLAIN, view: stands.model.view.get(), list: stands.list, nowMs: at, ready: (one) => ready || one.id !== POSITRON });
      draw();
      stands.model.keepsOff(stands.list.keptOff);
      return [stands.model.view.get().title, draw().sections.flatMap((one) => one.rows.map((row) => row.key))];
    };
    expect(shown(T0, false)).toEqual(["Inbox 1", [POLL]]);
    stands.model.update([item("c17-poll"), withheld], counts, null, NO_MARKS);
    expect(shown(T0 + 1, false)).toEqual(["Inbox 1", [POLL]]);
    expect(shown(T0 + READY_WAIT_MS, false)).toEqual(["Inbox 1", [POLL]]);
    expect(shown(T0 + 1 + READY_WAIT_MS, false)).toEqual(["Inbox 2", [POLL, POSITRON]]);

    // And a list whose one item is kept off draws no row and reads clear meanwhile, as it did; the title has no number over it now, where it
    // read `Inbox 1` over `Nothing waiting` (J126's own picture). That the line says so of an item that waits is an open point of CC-217.
    const alone = listOf([withheld]);
    const lone = (at: number): [string, string | null, number] => {
      const draw = (): ReturnType<typeof streamScreen> => streamScreen({ ...PLAIN, view: alone.model.view.get(), list: alone.list, nowMs: at, ready: () => false });
      draw();
      alone.model.keepsOff(alone.list.keptOff);
      const screen = draw();
      return [alone.model.view.get().title, screen.clear, screen.sections.length];
    };
    lone(T0);
    expect(lone(T0 + GATHER_MS)).toEqual(["Inbox", "Nothing waiting \u00B7 synced 14:20:05", 0]);
    expect(lone(T0 + GATHER_MS + READY_WAIT_MS)).toEqual(["Inbox 1", null, 1]);
  });

  // An open point of CC-217 (audit-60, F3), held here as it stands so that a change of it is seen. A list opened anew while a row waits for its
  // text, at his filter, set or cleared, gathers again: it draws no row and keeps none off, so the title is the model's whole number again for the
  // gathering's time; and the row's wait begins anew with the list (`reopen` lets go of every wait, as a purge does), so the title is one lower for
  // another READY_WAIT_MS from the list's first drawing. In each drawing the number is that of the rows drawn, or the list draws none; what is
  // open is that the number goes up and down once more than the rows' text asks for. Keeping the waits through `reopen` was weighed and left, by
  // a reading of `waitsFor` and not by a run: a gathering asks no row whether it may be drawn, so a wait that has had its time would stand through
  // it, and `waitsFor` would give the screen a timer of a millisecond for as long; and the number would still go up while the list gathers.
  it("aListOpenedAnewWhileARowWaitsGathersUnderTheModelsNumberAndWaitsForTheRowAnew", () => {
    const { model, list } = listOf([item("c17-poll"), item("c17-positron")]);
    const painted = (nowMs: number): string => {
      const draw = (): ReturnType<typeof streamScreen> => streamScreen({ ...PLAIN, view: model.view.get(), list, nowMs, ready: (one) => one.id !== POSITRON });
      draw();
      model.keepsOff(list.keptOff);
      const screen = draw();
      return model.view.get().title + " over " + String(screen.sections.flatMap((one) => one.rows).length) + (screen.gathering ? ", gathering" : "");
    };
    expect([T0, T0 + GATHER_MS, T0 + GATHER_MS + 1_000].map(painted)).toEqual(["Inbox 2 over 0, gathering", "Inbox 1 over 1", "Inbox 1 over 1"]);
    list.reopen();
    const anew = T0 + GATHER_MS + 1_100;
    expect([anew, anew + GATHER_MS, anew + GATHER_MS + READY_WAIT_MS - 1, anew + GATHER_MS + READY_WAIT_MS].map(painted))
      .toEqual(["Inbox 2 over 0, gathering", "Inbox 1 over 1", "Inbox 1 over 1", "Inbox 2 over 2"]);
  });

  it("theHeadingsRestIsWhatFollowsTheName", () => {
    expect(titleRest("Inbox 44 \u00B7 11 on clio")).toBe("44 \u00B7 11 on clio");
    expect(titleRest("Inbox 0")).toBe("0");
    expect(titleRest("Inbox")).toBeNull();
  });

  // A section's count stands in an element of its own (4.3), and the two
  // parts read one after the other are the header. One with no count, as
  // before the first sync and for a gateway that sends the sections no
  // number (J82), is its words alone.
  it("aSectionsHeaderIsItsWordsAndItsCount", () => {
    expect(headerParts("QUESTIONS 12")).toEqual({ words: "QUESTIONS", count: " 12" });
    expect(headerParts("NOTICES 32")).toEqual({ words: "NOTICES", count: " 32" });
    expect(headerParts("CHATS")).toEqual({ words: "CHATS", count: null });
    for (const header of ["QUESTIONS 12", "CHATS 0", "NOTICES", "THE REST 4"]) {
      const parts = headerParts(header);
      expect(parts.words + (parts.count ?? ""), header).toBe(header);
    }
  });

  // The row a link arrived at (the addendum, section 6): the item of that tag among the rows shown, and the group to open first when it is in one.
  it("theRowOfATagIsItsItemAndTheGroupThatHoldsIt", () => {
    const model = new StreamModel(() => T0);
    model.update([item("c17-poll"), item("clio-menu"), item("clio-notice")], counts, down, NO_MARKS);
    const view = model.view.get();
    expect(rowOfTag(view, POLL_TAG)).toEqual({ itemId: POLL, group: null });
    expect(rowOfTag(view, CLIO_MENU_TAG)).toEqual({ itemId: CLIO_MENU, group: "unreachable-questions-clio" });
    expect(rowOfTag(view, CLIO_NOTICE_TAG)).toEqual({ itemId: "page:00112233445566778899aabbccddeeff", group: "unreachable-notices-clio" });
    expect(rowOfTag(view, "0000000000000000")).toBeNull();
  });

  // The arrival a link is owed is the page's, and is made once (the addendum,
  // section 6). The list's screen is drawn anew at each return to the Inbox;
  // the one drawn after the arrival was made is owed nothing, though the page
  // shows the same item beside it.
  it("aLinksArrivalIsOwedUntilItIsMadeAndToNoScreenAfter", () => {
    const link = new LinkArrival(POLL_TAG);
    expect(link.tag).toBe(POLL_TAG);
    // Beside its list, on the item it was opened at: owed for as long as the row has yet to be shown.
    link.shows(false, POLL_TAG);
    link.shows(false, POLL_TAG);
    expect(link.tag).toBe(POLL_TAG);
    link.made();
    expect(link.tag).toBeNull();
    // Fleet and back, a row opened and this one opened again: nothing brings it back.
    link.shows(false, null);
    link.shows(false, POLL_TAG);
    expect(link.tag).toBeNull();
    link.made();
    expect(link.tag).toBeNull();
  });

  // Under 700 the item's own screen is the arrival, so a window widened later
  // owes the row nothing; and a page that went on to another item, or to
  // none, before the row was shown has left the link.
  it("aLinksArrivalLapsesInOneColumnAndOnceThePageShowsAnotherItemOrNone", () => {
    const narrow = new LinkArrival(POLL_TAG);
    narrow.shows(true, POLL_TAG);
    expect(narrow.tag).toBeNull();
    narrow.shows(false, POLL_TAG);                                        // widened to two columns, the item still shown
    expect(narrow.tag).toBeNull();

    const another = new LinkArrival(POLL_TAG);
    another.shows(false, CLIO_MENU_TAG);
    expect(another.tag).toBeNull();
    another.shows(false, POLL_TAG);                                       // and back to the first
    expect(another.tag).toBeNull();

    const none = new LinkArrival(POLL_TAG);
    none.shows(false, null);                                              // Fleet, Health, Settings, Read, or the Inbox with no item open
    expect(none.tag).toBeNull();
    none.shows(false, POLL_TAG);
    expect(none.tag).toBeNull();

    // A page opened at no item owes no row anything, whatever it shows.
    const plain = new LinkArrival(null);
    plain.shows(false, null);
    expect(plain.tag).toBeNull();
    plain.shows(false, POLL_TAG);
    expect(plain.tag).toBeNull();
  });

  // The screens' review, N5 (ruling Q23): Chat from a row asks hera to open
  // the chat, and for its tag, which may each take seconds; the chat's screen
  // is pushed only if the page still stands where the act began: the stream's
  // screen still drawn, and the detail showing the item it showed then, or
  // none as then.
  it("anActOfTheStreamsEndsOnlyWhereThePageStillStandsWhereItBegan", () => {
    expect([stillWhere(null, { tag: null }), stillWhere(POLL_TAG, { tag: POLL_TAG })]).toEqual([true, true]);
    // John opened an item meanwhile, or another one, or closed the one that was open.
    expect([stillWhere(null, { tag: POLL_TAG }), stillWhere(POLL_TAG, { tag: CLIO_MENU_TAG }), stillWhere(POLL_TAG, { tag: null })]).toEqual([false, false, false]);
    // The stream's screen has gone: he is on an item in one column, or on another root.
    expect([stillWhere(null, null), stillWhere(POLL_TAG, null)]).toEqual([false, false]);
  });

  // The screens' review, N9 (ruling Q21): a sheet is a modal dialog, which the
  // browser draws above everything the page draws, the cover among it; so a
  // sheet is closed when the root is covered. Of what stands over the list,
  // the review of the answers not sent is always one, and the filter is one in
  // one column; beside a detail the filter is a panel of the list's own, which
  // the cover covers, and it stays.
  it("theReviewIsASheetAndTheFilterIsOneInOneColumn", () => {
    expect((["one", "two", "three"] as const).map((layout) => [standsAsSheet("review", layout), standsAsSheet("filter", layout)])).toEqual([[true, true], [true, false], [true, false]]);
  });

  // The screens' review, U6 (ruling Q19). Under 700 the item's screen stands
  // in the stream's place, so each open of a row takes the list off the
  // page, and Back draws a new one at its top. The page keeps the tag of the
  // item last in front there, and the next screen of the stream takes it,
  // once: no screen drawn after that one is owed it.
  it("thePlaceJohnComesBackToIsOwedOnceToTheNextScreenOfTheStream", () => {
    const place = new ReturnPlace();
    expect(place.take()).toBeNull();
    // The latest item in front is the place, as the pass moves on from the row John opened; and it stays the place once the pass has ended.
    place.inFront(true, POLL_TAG);
    place.inFront(true, CLIO_MENU_TAG);
    place.inFront(true, null);
    expect(place.take()).toBe(CLIO_MENU_TAG);
    expect(place.take()).toBeNull();
    // An open after the return is a place again.
    place.inFront(true, POLL_TAG);
    expect(place.take()).toBe(POLL_TAG);
    expect(place.take()).toBeNull();
  });

  // An item's screen that gave way to the list by itself, by no press of his at that moment, is owed to the next screen of the stream too, once (the stillness's `cameUnasked`).
  it("aScreenThatGaveWayByItselfIsOwedOnceToTheNextScreenOfTheStream", () => {
    const place = new ReturnPlace();
    expect(place.unasked()).toBe(false);
    place.inFront(true, POLL_TAG);
    place.inFront(true, null);
    place.gaveWay();
    // The pass's end, said again with no item in front, keeps it.
    place.inFront(true, null);
    expect([place.take(), place.unasked(), place.unasked()]).toEqual([POLL_TAG, true, false]);
    // His own way back owes none; and an item in front again, or a list beside the item, ends what was owed.
    place.inFront(true, POLL_TAG);
    expect(place.unasked()).toBe(false);
    place.gaveWay();
    place.inFront(true, CLIO_MENU_TAG);
    expect(place.unasked()).toBe(false);
    place.gaveWay();
    place.inFront(false, null);
    expect(place.unasked()).toBe(false);
  });

  // From 700 the list stands beside the item and never left the page: it is owed no place, and a window widened over an item owes none either.
  it("besideAnItemTheListIsOwedNoPlace", () => {
    const place = new ReturnPlace();
    place.inFront(false, POLL_TAG);
    expect(place.take()).toBeNull();
    place.inFront(true, POLL_TAG);
    place.inFront(false, POLL_TAG);
    expect(place.take()).toBeNull();
    place.inFront(false, null);
    expect(place.take()).toBeNull();
  });

  // What the stream's screen does with the place it took: the group that holds the row is opened first, then the row is arrived at; a tag no row shown is of is owed nothing more.
  it("thePlaceIsARowToArriveAtOnceItsGroupIsOpen", () => {
    const model = new StreamModel(() => T0);
    model.update([item("c17-poll"), item("clio-menu"), item("clio-notice")], counts, down, NO_MARKS);
    const view = model.view.get(), shut = new Set<string>();
    expect(returnStep(view, POLL_TAG, shut)).toEqual({ type: "arrive", itemId: POLL });
    expect(returnStep(view, CLIO_MENU_TAG, shut)).toEqual({ type: "openGroup", group: "unreachable-questions-clio" });
    expect(returnStep(view, CLIO_MENU_TAG, new Set(["unreachable-notices-clio"]))).toEqual({ type: "openGroup", group: "unreachable-questions-clio" });
    expect(returnStep(view, CLIO_MENU_TAG, new Set(["unreachable-questions-clio"]))).toEqual({ type: "arrive", itemId: CLIO_MENU });
    // The item was answered meanwhile, or a filter hides it: nothing.
    expect(returnStep(view, "0000000000000000", shut)).toEqual({ type: "none" });
    model.setFilter({ kinds: ["notice"], host: null, group: null, riskyOnly: false });
    expect(returnStep(model.view.get(), POLL_TAG, shut)).toEqual({ type: "none" });
  });
});
