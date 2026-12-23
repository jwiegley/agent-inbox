// The selected row of the stream and what a key does to it (the design,
// section 8): J and K move the selection, Return and O open the selected row,
// a digit, Y and N answer it where its row may be answered and open it
// otherwise, E marks it read, and Z undoes. The tests are this plan's own,
// over a real StreamModel on the wire samples: c17-poll (routine, blocking),
// d3-permission (risky, blocking) and notice-stall (the rest), in that order.
import { describe, expect, it } from "vitest";
import type { KeyAction } from "../../../src/core/app/keyMap";
import { DrawnStream } from "../../support/movingList";
import { NO_MARKS } from "../../../src/core/stream/local";
import { rowId, StreamModel } from "../../../src/core/stream/model";
import type { StreamKey } from "../../../src/core/stream/model";
import { clearOfItsFoot, menuHangs, rowInView, selectedRow, StreamSelection } from "../../../src/core/stream/selection";
import { decodeHealth } from "../../../src/core/wire/health";
import { decodeItem } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { T0 } from "../../support/keys";
import { fixture, webSample } from "../../support/node";
import { listable } from "../../support/session";

// The sample is taken as a row of the Inbox (support/session.ts's `listable`): three of stream-basic's samples are no
// rows as they are served, since J123 and J125 (John's words of 2026-12-03), and the cases here hold another rule.
// A decoded sample, with the keys of `overrides` in place of its own.
function item(name: string, overrides: Partial<Item> = {}): Item {
  return { ...listable(decodeItem(parseJson(fixture(name)))), ...overrides };
}

const POLL = "qna:2b3b5c56de32", PERMISSION = "qna:9f3c0d1e2a4b", NOTICE = "page:0123456789abcdef0123456789abcdef", CLIO_MENU = "qna:c1c2c3c4c5c6";
const CHAT = "chat:48d63b54-1793914207";

const counts = { unread: 3, blocking: 2, rest: 1, badge: 2, check: 0, unreachable: {} };
// clio unreachable, as a sync serves it.
const down = decodeHealth(parseJson('{"hosts":[{"host":"clio","reachable":false,"since":"2026-11-07T21:02:00.000Z","open_items":1,"blocking_items":1}]}'));

// The model as the rows the keys move through, for the cases here: its own rows in their order, less those of an
// unreachable host's group that is not open, walked as the list on screen walks the rows it drew (stable.ts).
class KeyedModel extends StreamModel {
  keyedIds(openGroups: ReadonlySet<string>): string[] {
    const { questions, chats, notices } = this.view.get().sections;
    return [...questions, ...chats, ...notices].flatMap((row) => {
      if (row.type === "item") return [row.item.id];
      return row.type === "unreachable" && openGroups.has(rowId(row)) ? row.items.map((one) => one.id) : [];
    });
  }

  keyTarget(key: StreamKey, shown: string | null, openGroups: ReadonlySet<string>): string | null {
    const ids = this.keyedIds(openGroups);
    const place = shown === null ? -1 : ids.indexOf(shown);
    if (place < 0) return ids[0] ?? null;
    const step = key === "next" ? 1 : key === "previous" ? -1 : 0;
    return ids[place + step] ?? null;
  }
}

// A model that has taken one update of `items`, and the items by their ids.
function modelOf(items: Item[], health: ReturnType<typeof decodeHealth> | null = null): { model: KeyedModel; byId: Map<string, Item> } {
  const model = new KeyedModel(() => T0);
  model.update(items, counts, health, NO_MARKS);
  return { model, byId: new Map(items.map((one) => [one.id, one])) };
}

// Where a key finds the focus in the cases that are not about it: in the
// selected row of `sel`, whichever that is when the key is pressed, and that
// row on screen.
function onTheRow(sel: StreamSelection): { focused: () => string | null; inView: (id: string) => boolean; changed: (id: string) => boolean } {
  return { focused: () => sel.selected.get(), inView: () => true, changed: () => false };
}

// No row's version has moved, in the cases that are not about it.
const still = (): number => 0;

describe("the stream's selection and its keys (section 8)", () => {
  it("theKeysOfTheStream", () => {
    const { model, byId } = modelOf([item("c17-poll"), item("d3-permission"), item("notice-stall")]);
    const sel = new StreamSelection(), p = { model, openGroups: new Set<string>(), item: (id: string) => byId.get(id) ?? null, local: NO_MARKS, unreachable: () => false, ...onTheRow(sel) };
    expect(sel.effect({ type: "next" }, p)).toEqual({ type: "select", id: "qna:9f3c0d1e2a4b" });           // the first row: the question asked last (J82)
    sel.selected.set("qna:2b3b5c56de32");
    expect(sel.effect({ type: "choose", index: 1 }, p)).toEqual({ type: "answer", id: "qna:2b3b5c56de32", key: "2" });
    expect(sel.effect({ type: "yes" }, p)).toEqual({ type: "open", id: "qna:2b3b5c56de32" });              // a poll has no yes: the key opens it
    sel.selected.set("qna:9f3c0d1e2a4b");
    for (const action of [{ type: "choose", index: 0 }, { type: "yes" }, { type: "no" }] as const)
      expect(sel.effect(action, p), action.type).toEqual({ type: "open", id: "qna:9f3c0d1e2a4b" });        // a risky row is opened, never answered
    expect(sel.effect({ type: "markReadOrDone" }, p)).toEqual({ type: "read", id: "qna:9f3c0d1e2a4b" });
    expect(sel.effect({ type: "open" }, p)).toEqual({ type: "open", id: "qna:9f3c0d1e2a4b" });
    expect(sel.effect({ type: "reply" }, p)).toBeNull();
    sel.selected.set(null);
    expect(sel.effect({ type: "choose", index: 0 }, p)).toBeNull();                                          // nothing selected: a digit does nothing
  });

  // J189, CC-166: R on the selected row is the row's Reply, where the row offers one (rowActions' `typesAnswer`): a
  // question that only his words answer. It asks for the item's screen with the field ready; on every other row, and
  // on such a row whose buttons may not act, R is no key.
  it("rOnTheRowOfAQuestionThatOnlyHisWordsAnswerIsItsReply", () => {
    const of = item("c17-poll");
    const words: Item = { ...of, options: [], escapes: { ...of.escapes, reply: { enabled: true, via: "native-text", reason: null },
      chat: { enabled: false, via: null, reason: "A typed answer: answer at the terminal" } } };
    const { model, byId } = modelOf([words, item("d3-permission"), item("notice-stall")]);
    const sel = new StreamSelection();
    const p = { model, openGroups: new Set<string>(), item: (id: string) => byId.get(id) ?? null, local: NO_MARKS, unreachable: () => false, ...onTheRow(sel) };
    sel.selected.set(POLL);
    expect(sel.effect({ type: "reply" }, p)).toEqual({ type: "reply", id: POLL });
    // Digits, Y and N are what they are on a row with no option: the key opens it.
    for (const action of [{ type: "choose", index: 0 }, { type: "yes" }, { type: "no" }] as const) expect(sel.effect(action, p), action.type).toEqual({ type: "open", id: POLL });
    expect(sel.effect({ type: "open" }, p)).toEqual({ type: "open", id: POLL });
    expect(sel.effect({ type: "markReadOrDone" }, p)).toEqual({ type: "read", id: POLL });
    // Not where its buttons may not act: an answer of his queued, or its host out of reach.
    expect(sel.effect({ type: "reply" }, { ...p, local: { ...NO_MARKS, queued: new Set([POLL]) } })).toBeNull();
    expect(sel.effect({ type: "reply" }, { ...p, unreachable: () => true })).toBeNull();
    // And on no other row, and with none selected.
    for (const id of [PERMISSION, NOTICE]) {
      sel.selected.set(id);
      expect(sel.effect({ type: "reply" }, p), id).toBeNull();
    }
    sel.selected.set(null);
    expect(sel.effect({ type: "reply" }, p)).toBeNull();
  });

  it("theSelectionFollowsItsRow", () => {
    const poll = item("c17-poll"), permission = item("d3-permission"), notice = item("notice-stall");
    const { model } = modelOf([poll, permission, notice]);
    const sel = new StreamSelection(), none = new Set<string>();
    expect(sel.selected.get()).toBeNull();
    sel.follow(model, none, still);
    expect(sel.selected.get()).toBeNull();
    // A row that still takes keys keeps the selection, through an update that keeps it.
    sel.selected.set(PERMISSION);
    sel.follow(model, none, still);
    expect(sel.selected.get()).toBe(PERMISSION);
    model.update([poll, { ...permission, rev: permission.rev + 1 }, notice], counts, null, NO_MARKS);
    sel.follow(model, none, still);
    expect(sel.selected.get()).toBe(PERMISSION);
    // An update without it: the selection is cleared.
    model.update([poll, notice], counts, null, NO_MARKS);
    sel.follow(model, none, still);
    expect(sel.selected.get()).toBeNull();

    // An item of an unreachable host's group is selected only while its group is open.
    const grouped = modelOf([poll, item("clio-menu"), notice], down).model;
    const open = new Set(["unreachable-questions-clio"]);
    sel.selected.set(CLIO_MENU);
    sel.follow(grouped, open, still);
    expect(sel.selected.get()).toBe(CLIO_MENU);
    sel.follow(grouped, none, still);
    expect(sel.selected.get()).toBeNull();
  });

  // J and K walk the rows the keys move through and stop at either end: a
  // press past an end does nothing, and the selection stays where it was.
  it("theSelectionMovesThroughTheRowsAndStopsAtEitherEnd", () => {
    const { model, byId } = modelOf([item("c17-poll"), item("d3-permission"), item("notice-stall")]);
    const sel = new StreamSelection(), p = { model, openGroups: new Set<string>(), item: (id: string) => byId.get(id) ?? null, local: NO_MARKS, unreachable: () => false, ...onTheRow(sel) };
    expect(sel.effect({ type: "previous" }, p)).toEqual({ type: "select", id: PERMISSION });                // with none selected, the first
    const walked: (string | null)[] = [];
    for (const type of ["next", "next", "next", "next", "previous", "previous", "previous"] as const) {
      const effect = sel.effect({ type }, p);
      walked.push(effect === null ? null : effect.type === "select" ? effect.id : effect.type);
      if (effect?.type === "select") sel.selected.set(effect.id);
    }
    expect(walked).toEqual([PERMISSION, POLL, NOTICE, null, POLL, PERMISSION, null]);
    expect(sel.selected.get()).toBe(PERMISSION);
    // The effect sets nothing itself: the screen that takes it does.
    sel.selected.set(null);
    sel.effect({ type: "next" }, p);
    expect(sel.selected.get()).toBeNull();
  });

  it("returnSelectsTheFirstRowWhenNoneIsSelectedOrTheSelectedOneTakesNoKey", () => {
    const { model, byId } = modelOf([item("c17-poll"), item("clio-menu"), item("notice-stall")], down);
    const sel = new StreamSelection(), none = new Set<string>();
    const p = { model, openGroups: none, item: (id: string) => byId.get(id) ?? null, local: NO_MARKS, unreachable: (id: string) => id === CLIO_MENU, ...onTheRow(sel) };
    expect(sel.effect({ type: "open" }, p)).toEqual({ type: "select", id: POLL });
    // The selected row stands in a group that is shut: no key acts on it, and Return selects the first.
    sel.selected.set(CLIO_MENU);
    expect(sel.effect({ type: "open" }, p)).toEqual({ type: "select", id: POLL });
    for (const action of [{ type: "choose", index: 0 }, { type: "yes" }, { type: "markReadOrDone" }] as const) expect(sel.effect(action, p), action.type).toBeNull();
    // Its group open, the row takes keys; hera would refuse an answer to it, so a digit opens it.
    const open = { ...p, openGroups: new Set(["unreachable-questions-clio"]) };
    expect(sel.effect({ type: "open" }, open)).toEqual({ type: "open", id: CLIO_MENU });
    expect(sel.effect({ type: "choose", index: 0 }, open)).toEqual({ type: "open", id: CLIO_MENU });
    expect(sel.effect({ type: "choose", index: 0 }, { ...open, unreachable: () => false })).toEqual({ type: "answer", id: CLIO_MENU, key: "1" });
    // An empty stream has no row to select.
    const empty = modelOf([]);
    expect(new StreamSelection().effect({ type: "open" }, { ...p, model: empty.model })).toBeNull();
    expect(new StreamSelection().effect({ type: "next" }, { ...p, model: empty.model })).toBeNull();
  });

  it("aDigitAnswersOnlyWhatTheRowMayAnswer", () => {
    const poll = item("c17-poll"), permission = item("d3-permission");
    const { model, byId } = modelOf([poll, permission, item("notice-stall")]);
    const sel = new StreamSelection();
    const p = { model, openGroups: new Set<string>(), item: (id: string) => byId.get(id) ?? null, local: NO_MARKS, unreachable: () => false, ...onTheRow(sel) };
    sel.selected.set(POLL);
    expect(sel.effect({ type: "choose", index: 0 }, p)).toEqual({ type: "answer", id: POLL, key: "1" });
    expect(sel.effect({ type: "choose", index: 8 }, p)).toEqual({ type: "open", id: POLL });               // no ninth option: the key opens it
    // An answer already queued for the row: a second is not offered, and the key opens it.
    expect(sel.effect({ type: "choose", index: 0 }, { ...p, local: { ...NO_MARKS, queued: new Set([POLL]) } })).toEqual({ type: "open", id: POLL });
    // A notice has nothing to answer: the key opens it.
    sel.selected.set(NOTICE);
    expect(sel.effect({ type: "choose", index: 0 }, p)).toEqual({ type: "open", id: NOTICE });
    // A row the page holds no snapshot of takes no key but the ones that move.
    sel.selected.set(PERMISSION);
    const unknown = { ...p, item: () => null };
    for (const action of [{ type: "choose", index: 0 }, { type: "no" }, { type: "markReadOrDone" }] as const) expect(sel.effect(action, unknown), action.type).toBeNull();
    expect(sel.effect({ type: "next" }, unknown)).toEqual({ type: "select", id: POLL });
  });

  // The fix wave's ruling R1 (the review's S2): on the selected row of Pi's
  // goal draft, a routine yes/no keyed 1 and 3, the digit 2 answers nothing
  // (the pane's row 2 is `Continue chatting`, no option of the item) and
  // opens the item, where its labels are; 3 answers the option numbered 3.
  it("aDigitOnTheSelectedRowAnswersTheOptionOfThatNumberAndOpensItAtAGap", () => {
    const draft = decodeItem(parseJson(webSample("pi-goal-draft")));
    const { model, byId } = modelOf([draft, item("notice-stall")]);
    const sel = new StreamSelection();
    const p = { model, openGroups: new Set<string>(), item: (id: string) => byId.get(id) ?? null, local: NO_MARKS, unreachable: () => false, ...onTheRow(sel) };
    sel.selected.set(draft.id);
    expect(sel.effect({ type: "choose", index: 0 }, p)).toEqual({ type: "answer", id: draft.id, key: "1" });
    expect(sel.effect({ type: "choose", index: 1 }, p)).toEqual({ type: "open", id: draft.id });
    expect(sel.effect({ type: "choose", index: 2 }, p)).toEqual({ type: "answer", id: draft.id, key: "3" });
  });

  it("eMarksANoticeOrAQuestionReadAndIsDoneForNowOnAChat", () => {
    const chat = item("c17-poll", { id: CHAT, kind: "chat", stream: "rest", options: null });
    const { model, byId } = modelOf([item("c17-poll"), item("notice-stall"), chat]);
    const sel = new StreamSelection();
    const p = { model, openGroups: new Set<string>(), item: (id: string) => byId.get(id) ?? null, local: NO_MARKS, unreachable: () => false, ...onTheRow(sel) };
    expect(sel.effect({ type: "markReadOrDone" }, p)).toBeNull();                                           // nothing selected
    sel.selected.set(POLL);
    expect(sel.effect({ type: "markReadOrDone" }, p)).toEqual({ type: "read", id: POLL });
    sel.selected.set(NOTICE);
    expect(sel.effect({ type: "markReadOrDone" }, p)).toEqual({ type: "read", id: NOTICE });
    sel.selected.set(CHAT);
    expect(sel.effect({ type: "markReadOrDone" }, p)).toEqual({ type: "done", id: CHAT });                  // hera refuses every read of a chat: it leaves with Done for now
  });

  // J272: S flags the session of the selected row, under E's rule; on a row that offers no Flag it is no key of the list's.
  it("sFlagsTheSelectedRowsSessionWhereTheRowOffersIt", () => {
    const stall = item("notice-stall"), nobodys = item("clio-notice", { asker: { ...item("clio-notice").asker, session_id: null } });
    const { model, byId } = modelOf([item("c17-poll"), nobodys]);
    const sel = new StreamSelection(), s: KeyAction = { type: "flag" };
    const p = { model, openGroups: new Set<string>(), item: (id: string) => byId.get(id) ?? null, local: { ...NO_MARKS, flags: true as const }, unreachable: () => false, ...onTheRow(sel) };
    expect(stall.asker.conductor !== null || stall.asker.session_id !== null).toBe(true);
    expect(sel.effect(s, p), "nothing selected").toBeNull();
    sel.selected.set(POLL);
    expect(sel.effect(s, p)).toEqual({ type: "flag", id: POLL });
    expect(sel.effect(s, { ...p, focused: () => null })).toEqual({ type: "select", id: POLL });
    expect(sel.effect(s, { ...p, inView: () => false })).toEqual({ type: "select", id: POLL });
    expect(sel.effect(s, { ...p, changed: () => true })).toEqual({ type: "select", id: POLL });
    expect(sel.effect(s, { ...p, local: NO_MARKS }), "an earlier gateway").toBeNull();
    sel.selected.set(nobodys.id);
    expect(sel.effect(s, p), "an item no session asks").toBeNull();
  });

  // The chat plan's Task 17 (row X6; the pre-flight's D16): E on a selected
  // chat's row is Done for now, a write as Mark read is, and so held to the
  // same rule: only with the focus inside the selected row, that row on
  // screen, and not just drawn anew; otherwise the key selects the row.
  it("eOnASelectedChatIsDoneForNow", () => {
    const chat = item("prose-chat"), notice = item("notice-stall");
    const { model, byId } = modelOf([chat, notice]);
    const sel = new StreamSelection();
    const at = (focused: string | null, inView: boolean, changed: boolean = false) => ({ model, openGroups: new Set<string>(), item: (id: string) => byId.get(id) ?? null,
      local: NO_MARKS, unreachable: () => false, changed: () => changed, focused: () => focused, inView: () => inView });
    const e: KeyAction = { type: "markReadOrDone" };
    sel.selected.set(chat.id);
    expect(sel.effect(e, at(chat.id, true))).toEqual({ type: "done", id: "chat:0a1b2c3d-1794000000" });
    // The focus on another row or nowhere, the row scrolled out of the scroller's box, or the row just drawn anew: the key selects the row and writes nothing.
    for (const focused of [notice.id, null]) expect(sel.effect(e, at(focused, true)), String(focused)).toEqual({ type: "select", id: chat.id });
    expect(sel.effect(e, at(chat.id, false))).toEqual({ type: "select", id: chat.id });
    expect(sel.effect(e, at(chat.id, true, true))).toEqual({ type: "select", id: chat.id });
    // A chat by its kind that is no chat by its id is marked read, as hera takes it.
    const page = item("prose-chat", { id: "page:fedcba9876543210fedcba9876543210" });
    const paged = modelOf([page, notice]);
    const other = new StreamSelection();
    other.selected.set(page.id);
    expect(other.effect(e, { ...at(page.id, true), model: paged.model, item: (id: string) => paged.byId.get(id) ?? null })).toEqual({ type: "read", id: page.id });
    // With the notice selected it is still Mark read.
    sel.selected.set(notice.id);
    expect(sel.effect(e, at(notice.id, true))).toEqual({ type: "read", id: NOTICE });
    // With no row selected E does nothing.
    sel.selected.set(null);
    expect(sel.effect(e, at(chat.id, true))).toBeNull();
  });

  // The screens' review, U14 (ruling Q4): a key that writes, an answer's or
  // Mark read's, acts only while the focus is inside the selected row and that
  // row is within the scroller's box. Tab moves the focus alone and a wheel
  // scrolls the selected row away; a digit pressed then, on the `1` of the
  // row under the focus or the pointer, would answer a question John is not
  // looking at. Such a key selects the row instead, which brings it into view
  // with the focus, and writes nothing: the next press answers.
  it("aKeyThatWritesActsOnlyWhileTheFocusIsInTheSelectedRowAndTheRowIsOnScreen", () => {
    const draft = decodeItem(parseJson(webSample("pi-goal-draft")));
    const { model, byId } = modelOf([item("c17-poll"), draft, item("d3-permission"), item("notice-stall")]);
    const sel = new StreamSelection();
    const asked: string[] = [];
    const at = (focused: string | null, seen: boolean) => ({ model, openGroups: new Set<string>(), item: (id: string) => byId.get(id) ?? null, local: NO_MARKS,
      unreachable: () => false, changed: () => false, focused: () => focused, inView: (id: string) => {
        asked.push(id);
        return seen;
      } });
    const digit: KeyAction = { type: "choose", index: 0 }, read: KeyAction = { type: "markReadOrDone" };
    sel.selected.set(POLL);
    // The focus in the selected row, and the row on screen: the key writes.
    expect(sel.effect(digit, at(POLL, true))).toEqual({ type: "answer", id: POLL, key: "1" });
    expect(sel.effect(read, at(POLL, true))).toEqual({ type: "read", id: POLL });
    // The focus on another row, on a control outside the list, or nowhere: the key selects the row and writes nothing.
    for (const focused of [draft.id, PERMISSION, NOTICE, null])
      for (const action of [digit, { type: "choose", index: 1 }, read] as const) expect(sel.effect(action, at(focused, true)), String(focused) + action.type).toEqual({ type: "select", id: POLL });
    // The selected row scrolled out of the scroller's box, the focus still inside it: the same.
    for (const action of [digit, read]) expect(sel.effect(action, at(POLL, false)), action.type).toEqual({ type: "select", id: POLL });
    expect(sel.effect(digit, at(null, false))).toEqual({ type: "select", id: POLL });
    // Y and N on a routine yes/no are held to the same rule.
    sel.selected.set(draft.id);
    expect([sel.effect({ type: "yes" }, at(draft.id, true)), sel.effect({ type: "no" }, at(draft.id, true))]).toEqual([
      { type: "answer", id: draft.id, key: "1" }, { type: "answer", id: draft.id, key: "3" }]);
    for (const action of [{ type: "yes" }, { type: "no" }] as const) {
      expect(sel.effect(action, at(POLL, true)), action.type).toEqual({ type: "select", id: draft.id });
      expect(sel.effect(action, at(draft.id, false)), action.type).toEqual({ type: "select", id: draft.id });
    }
    // Only the selected row's place is asked for.
    expect([...new Set(asked)].sort()).toEqual([POLL, draft.id].sort());
    // A key that writes nothing is not held: one that opens the item opens it, and J, K, Return and Z are as they were.
    sel.selected.set(PERMISSION);
    expect(sel.effect(digit, at(null, false))).toEqual({ type: "open", id: PERMISSION });
    expect(sel.effect({ type: "open" }, at(null, false))).toEqual({ type: "open", id: PERMISSION });
    expect(sel.effect({ type: "next" }, at(null, false))).toEqual({ type: "select", id: model.keyTarget("next", PERMISSION, new Set<string>()) });
    expect(sel.effect({ type: "previous" }, at(null, false))).toEqual({ type: "select", id: model.keyTarget("previous", PERMISSION, new Set<string>()) });
    expect(sel.effect({ type: "undo" }, at(null, false))).toEqual({ type: "undo" });
    // With nothing selected a key that writes still does nothing, wherever the focus is.
    sel.selected.set(null);
    expect([sel.effect(digit, at(POLL, true)), sel.effect(read, at(POLL, true))]).toEqual([null, null]);
    // The effect sets nothing itself.
    sel.selected.set(POLL);
    sel.effect(digit, at(NOTICE, true));
    expect(sel.selected.get()).toBe(POLL);
  });

  // A row that takes the focus takes the selection (N3; ruling Q4), so that
  // Tab, a press and J and K move one cursor: where the row takes keys.
  it("aRowThatTakesTheFocusTakesTheSelection", () => {
    const poll = item("c17-poll"), notice = item("notice-stall");
    const { model } = modelOf([poll, item("d3-permission"), notice]);
    const sel = new StreamSelection(), none = new Set<string>();
    sel.focused(PERMISSION, model, none);
    expect(sel.selected.get()).toBe(PERMISSION);
    sel.focused(NOTICE, model, none);
    expect(sel.selected.get()).toBe(NOTICE);
    // The row that is selected already: nothing is set anew.
    let sets = 0;
    const end = sel.selected.subscribe(() => {
      sets += 1;
    });
    sel.focused(NOTICE, model, none);
    expect(sets).toBe(0);
    end();
    // A row that takes no key, as one kept after its item left, leaves the selection where it was.
    sel.focused("qna:000000000000", model, none);
    expect(sel.selected.get()).toBe(NOTICE);
    // An item of an unreachable host's group takes it only while its group is open.
    const grouped = modelOf([poll, item("clio-menu"), notice], down).model;
    sel.selected.set(POLL);
    sel.focused(CLIO_MENU, grouped, none);
    expect(sel.selected.get()).toBe(POLL);
    sel.focused(CLIO_MENU, grouped, new Set(["unreachable-questions-clio"]));
    expect(sel.selected.get()).toBe(CLIO_MENU);
  });

  // The screens' review, U2 and U17 (ruling Q10): a row is drawn anew from a
  // newer version of its item, and a digit pressed within John's reaction
  // time would answer words he has not read, with their own digest. The
  // selection is dropped when its row's version moves, so that a digit does
  // nothing until J or K; and for the settle time after the change the keys
  // that write only select, whatever selected the row again.
  it("aChangedDigestThenADigitGivesNoAnswerAndNoSelection", () => {
    const v1 = item("c17-poll"), notice = item("notice-stall");
    const v2: Item = { ...v1, rev: v1.rev + 1, ask: "Drop the staging tables too?", display_digest: "a".repeat(64) };
    const model = new KeyedModel(() => T0), drawn = new DrawnStream(), sel = new StreamSelection(), none = new Set<string>();
    const moves = (id: string): number => drawn.digestMovesOf(id);
    const take = (items: Item[]): void => {
      model.update(items, counts, null, NO_MARKS);
      drawn.update(model, false, () => null);
      sel.follow(model, none, moves);
    };
    let asDrawn = v1;
    const p = (changed: boolean) => ({ model, openGroups: none, item: (id: string) => (id === POLL ? asDrawn : id === NOTICE ? notice : null), local: NO_MARKS, unreachable: () => false,
      changed: (id: string) => changed && id === POLL, focused: () => sel.selected.get(), inView: () => true });
    take([v1, notice]);
    sel.selected.set(POLL);
    sel.follow(model, none, moves);
    expect(sel.effect({ type: "choose", index: 0 }, p(false))).toEqual({ type: "answer", id: POLL, key: "1" });
    // A change that leaves the digest as it is, and one of another row, leave the selection.
    take([{ ...v1, rev: v1.rev + 1 }, { ...notice, rev: notice.rev + 1, display_digest: "c".repeat(64) }]);
    expect(sel.selected.get()).toBe(POLL);
    // The newer version comes: the selection is dropped, and a digit, Y, N and E do nothing.
    asDrawn = v2;
    take([v2, notice]);
    expect(sel.selected.get()).toBeNull();
    for (const action of [{ type: "choose", index: 0 }, { type: "yes" }, { type: "no" }, { type: "markReadOrDone" }] as const) expect(sel.effect(action, p(true)), action.type).toBeNull();
    // J selects the row again, within the settle time: the keys that write still write nothing, and only select.
    expect(sel.effect({ type: "next" }, p(true))).toEqual({ type: "select", id: POLL });
    sel.selected.set(POLL);
    sel.follow(model, none, moves);
    expect(sel.selected.get()).toBe(POLL);
    for (const action of [{ type: "choose", index: 0 }, { type: "choose", index: 8 }, { type: "yes" }, { type: "markReadOrDone" }] as const)
      expect(sel.effect(action, p(true)), action.type).toEqual({ type: "select", id: POLL });
    // Return opens it all the same, and the row beside it is answered and read as ever.
    expect(sel.effect({ type: "open" }, p(true))).toEqual({ type: "open", id: POLL });
    sel.selected.set(NOTICE);
    expect(sel.effect({ type: "markReadOrDone" }, p(true))).toEqual({ type: "read", id: NOTICE });
    // The time passed, the row is answered on the words it shows.
    sel.selected.set(POLL);
    sel.follow(model, none, moves);
    expect(sel.effect({ type: "choose", index: 0 }, p(false))).toEqual({ type: "answer", id: POLL, key: "1" });
    // A second change drops the selection again.
    take([{ ...v2, rev: v2.rev + 1, display_digest: "b".repeat(64) }, notice]);
    expect(sel.selected.get()).toBeNull();
  });

  // The room the list's scroller keeps at its foot, over which the undo strip
  // is laid under 700 (the ruling Q25), is no part of what John sees of the
  // list: a row that stands in it may stand under the strip, so a key that
  // would write to it only selects it, which brings it clear.
  it("aRowInTheRoomAtTheScrollersFootIsNotInView", () => {
    const box = { top: 100, bottom: 700 }, room = 66;
    expect(clearOfItsFoot(box, room)).toEqual({ top: 100, bottom: 634 });
    // Whole above the room: in view. Reaching into it, or wholly in it: not.
    expect(rowInView({ top: 500, bottom: 634 }, clearOfItsFoot(box, room))).toBe(true);
    expect(rowInView({ top: 600, bottom: 664 }, box)).toBe(true);
    expect(rowInView({ top: 600, bottom: 664 }, clearOfItsFoot(box, room))).toBe(false);
    expect(rowInView({ top: 636, bottom: 700 }, clearOfItsFoot(box, room))).toBe(false);
    // A scroller that keeps no room, as the list's beside a detail, is its whole box; and so is one whose room is no measure.
    for (const none of [0, -4, Number.NaN]) expect(clearOfItsFoot(box, none), String(none)).toEqual(box);
    // A room that leaves nothing of the box leaves no row in view.
    expect(rowInView({ top: 100, bottom: 164 }, clearOfItsFoot(box, 600))).toBe(false);
  });

  // Whether a row is within the scroller's box, by the two boxes' tops and
  // bottoms: the whole of it, within a pixel; of a row taller than the box,
  // as much as the box holds.
  it("aRowIsInViewWhenTheScrollersBoxShowsItWhole", () => {
    const box = { top: 100, bottom: 700 };
    for (const row of [{ top: 100, bottom: 164 }, { top: 300, bottom: 364 }, { top: 636, bottom: 700 }, { top: 99.5, bottom: 163.5 }, { top: 636.6, bottom: 700.6 }])
      expect(rowInView(row, box), JSON.stringify(row)).toBe(true);
    // Scrolled away above or below, cut by either edge, or wholly out.
    for (const row of [{ top: 60, bottom: 124 }, { top: 98, bottom: 162 }, { top: 680, bottom: 744 }, { top: 638, bottom: 702 }, { top: -200, bottom: -136 }, { top: 700, bottom: 764 },
      { top: 900, bottom: 964 }]) expect(rowInView(row, box), JSON.stringify(row)).toBe(false);
    // A row taller than the box is in view while it fills the box.
    expect(rowInView({ top: 50, bottom: 900 }, box)).toBe(true);
    expect(rowInView({ top: 100, bottom: 900 }, box)).toBe(true);
    expect(rowInView({ top: -400, bottom: 700 }, box)).toBe(true);
    expect(rowInView({ top: 400, bottom: 1200 }, box)).toBe(false);
    expect(rowInView({ top: -400, bottom: 500 }, box)).toBe(false);
    // A row or a box with no height shows nothing, and neither does a measure that is no number.
    for (const [row, room] of [[{ top: 300, bottom: 300 }, box], [{ top: 300, bottom: 364 }, { top: 300, bottom: 300 }], [{ top: 364, bottom: 300 }, box],
      [{ top: Number.NaN, bottom: 364 }, box], [{ top: 300, bottom: 364 }, { top: Number.NaN, bottom: 700 }]] as const) expect(rowInView(row, room), JSON.stringify([row, room])).toBe(false);
  });

  // Where a row's menu hangs (the polish wave's audit 2, row 1): under its
  // row's buttons, where it has room there; above them, where it has none
  // under and stands whole above; and under them, where it is cut either
  // way, since the list can be scrolled down to a menu that hangs under, and
  // never up past its own top. Its box above is asked for only when the box
  // under is cut, since reading it costs the page a layout.
  it("aMenuWithNoRoomUnderItsRowHangsAboveWhereItStandsWholeThere", () => {
    const box = { top: 100, bottom: 700 };
    let asked = 0;
    const above = (span: { top: number; bottom: number }) => () => {
      asked += 1;
      return span;
    };
    // Room under: whole in the box, and to within a pixel of its foot.
    expect(menuHangs({ top: 300, bottom: 480 }, above({ top: 60, bottom: 240 }), box)).toBe("below");
    expect(menuHangs({ top: 520, bottom: 700 }, above({ top: 280, bottom: 460 }), box)).toBe("below");
    expect(menuHangs({ top: 520.6, bottom: 700.6 }, above({ top: 280, bottom: 460 }), box)).toBe("below");
    expect(asked, "the box above is not asked for while the menu has room under").toBe(0);
    // Cut at the foot, and whole above: above.
    expect(menuHangs({ top: 640, bottom: 820 }, above({ top: 416, bottom: 596 }), box)).toBe("above");
    expect(menuHangs({ top: 522, bottom: 702 }, above({ top: 99.5, bottom: 279.5 }), box)).toBe("above");
    expect(asked).toBe(2);
    // Cut at the foot and cut above too, as on a row near the list's top in a short window: under, which can be scrolled to.
    expect(menuHangs({ top: 640, bottom: 820 }, above({ top: 60, bottom: 240 }), box)).toBe("below");
    expect(menuHangs({ top: 640, bottom: 820 }, above({ top: 98, bottom: 278 }), box)).toBe("below");
    // The foot is the scroller's less the room it keeps there.
    expect(menuHangs({ top: 500, bottom: 680 }, above({ top: 260, bottom: 440 }), clearOfItsFoot(box, 66))).toBe("above");
    // A measure that is no number moves nothing.
    expect(menuHangs({ top: 640, bottom: Number.NaN }, above({ top: 416, bottom: 596 }), box)).toBe("below");
    expect(menuHangs({ top: 640, bottom: 820 }, above({ top: Number.NaN, bottom: 596 }), box)).toBe("below");
    expect(menuHangs({ top: 640, bottom: 820 }, above({ top: 416, bottom: 596 }), { top: Number.NaN, bottom: 700 })).toBe("below");
  });

  // One row reads as selected (N3): the row of the item the detail shows,
  // while it shows one; otherwise the keys' row.
  it("oneRowReadsAsSelected", () => {
    expect(selectedRow(null, null)).toBeNull();
    expect(selectedRow(null, POLL)).toBe(POLL);
    expect(selectedRow(NOTICE, null)).toBe(NOTICE);
    expect(selectedRow(NOTICE, POLL)).toBe(NOTICE);
    expect(selectedRow(POLL, POLL)).toBe(POLL);
  });

  it("zUndoesAndEveryOtherActionIsNoneOfTheStreams", () => {
    const { model, byId } = modelOf([item("c17-poll")]);
    const sel = new StreamSelection();
    const p = { model, openGroups: new Set<string>(), item: (id: string) => byId.get(id) ?? null, local: NO_MARKS, unreachable: () => false, ...onTheRow(sel) };
    expect(sel.effect({ type: "undo" }, p)).toEqual({ type: "undo" });
    sel.selected.set(POLL);
    expect(sel.effect({ type: "undo" }, p)).toEqual({ type: "undo" });
    const others: KeyAction[] = [{ type: "confirm" }, { type: "reply" }, { type: "chat" }, { type: "pane" }, { type: "pageDown" }, { type: "pageUp" }, { type: "send" }, { type: "escape" }];
    for (const action of others) expect(sel.effect(action, p), action.type).toBeNull();
  });
});

// The screens' review, U6 (ruling Q19): the row John comes back to from an
// item, in one column, reads as the selected one, which shows him his place
// and is where J, K and Return go on from. It is a mark of the place and not
// of a choice: the next press on the list lets it go, unless the selection
// has moved since.
describe("the row John comes back to", () => {
  it("theRowComeBackToIsSelectedUntilTheNextPressOnTheList", () => {
    const { model } = modelOf([item("c17-poll"), item("d3-permission"), item("notice-stall")]);
    const sel = new StreamSelection(), none = new Set<string>();
    expect(sel.returnedTo(PERMISSION, model, none)).toBe(true);
    expect(sel.selected.get()).toBe(PERMISSION);
    // The drawings that follow keep it, as they keep any selection.
    sel.follow(model, none, still);
    expect(sel.selected.get()).toBe(PERMISSION);
    sel.pressed();
    expect(sel.selected.get()).toBeNull();
    sel.pressed();
    expect(sel.selected.get()).toBeNull();
  });

  it("aSelectionMadeSinceIsNoMarkOfThePlaceAndStaysThroughAPress", () => {
    const { model } = modelOf([item("c17-poll"), item("d3-permission"), item("notice-stall")]);
    const sel = new StreamSelection(), none = new Set<string>();
    sel.returnedTo(PERMISSION, model, none);
    sel.selected.set(NOTICE);                                             // J
    sel.pressed();
    expect(sel.selected.get()).toBe(NOTICE);
    // Back on the row by a key: it is the keys' row now, and a press leaves it.
    sel.returnedTo(PERMISSION, model, none);
    sel.selected.set(NOTICE);
    sel.selected.set(PERMISSION);                                         // K
    sel.pressed();
    expect(sel.selected.get()).toBe(PERMISSION);
    // And one never come back to is never let go by a press.
    const plain = new StreamSelection();
    plain.selected.set(POLL);
    plain.pressed();
    expect(plain.selected.get()).toBe(POLL);
  });

  // A row that takes no key, as one in a group that is shut, is not selected by a return.
  it("aRowThatTakesNoKeyIsNotComeBackTo", () => {
    const { model } = modelOf([item("c17-poll"), item("clio-menu")], down);
    const sel = new StreamSelection();
    expect([sel.returnedTo(CLIO_MENU, model, new Set<string>()), sel.selected.get()]).toEqual([false, null]);
    expect([sel.returnedTo("qna:000000000000", model, new Set<string>()), sel.selected.get()]).toEqual([false, null]);
    expect([sel.returnedTo(CLIO_MENU, model, new Set(["unreachable-questions-clio"])), sel.selected.get()]).toEqual([true, CLIO_MENU]);
  });
});
