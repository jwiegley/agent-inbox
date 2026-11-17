// The selected row of the stream and what a key does to it (the design,
// section 8): J and K move the selection, Return and O open the selected row,
// a digit, Y and N answer it where its row may be answered and open it
// otherwise, E marks it read, and Z undoes. The tests are this plan's own,
// over a real StreamModel on the wire samples: c17-poll (routine, blocking),
// d3-permission (risky, blocking) and notice-stall (the rest), in that order.
import { describe, expect, it } from "vitest";
import type { KeyAction } from "../../../src/core/app/keyMap";
import { NO_MARKS } from "../../../src/core/stream/local";
import { StreamModel } from "../../../src/core/stream/model";
import { StreamSelection } from "../../../src/core/stream/selection";
import { decodeHealth } from "../../../src/core/wire/health";
import { decodeItem } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { T0 } from "../../support/keys";
import { fixture, webSample } from "../../support/node";

// A decoded sample, with the keys of `overrides` in place of its own.
function item(name: string, overrides: Partial<Item> = {}): Item {
  return { ...decodeItem(parseJson(fixture(name))), ...overrides };
}

const POLL = "qna:2b3b5c56de32", PERMISSION = "qna:9f3c0d1e2a4b", NOTICE = "page:0123456789abcdef0123456789abcdef", CLIO_MENU = "qna:c1c2c3c4c5c6";
const CHAT = "chat:48d63b54-1793914207";

const counts = { unread: 3, blocking: 2, rest: 1, badge: 2, check: 0, unreachable: {} };
// clio unreachable, as a sync serves it.
const down = decodeHealth(parseJson('{"hosts":[{"host":"clio","reachable":false,"since":"2026-11-07T21:02:00.000Z","open_items":1,"blocking_items":1}]}'));

// A model that has taken one update of `items`, and the items by their ids.
function modelOf(items: Item[], health: ReturnType<typeof decodeHealth> | null = null): { model: StreamModel; byId: Map<string, Item> } {
  const model = new StreamModel(() => T0);
  model.update(items, counts, health, NO_MARKS);
  return { model, byId: new Map(items.map((one) => [one.id, one])) };
}

describe("the stream's selection and its keys (section 8)", () => {
  it("theKeysOfTheStream", () => {
    const { model, byId } = modelOf([item("c17-poll"), item("d3-permission"), item("notice-stall")]);
    const sel = new StreamSelection(), p = { model, openGroups: new Set<string>(), item: (id: string) => byId.get(id) ?? null, local: NO_MARKS, unreachable: () => false };
    expect(sel.effect({ type: "next" }, p)).toEqual({ type: "select", id: "qna:2b3b5c56de32" });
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

  it("theSelectionFollowsItsRow", () => {
    const poll = item("c17-poll"), permission = item("d3-permission"), notice = item("notice-stall");
    const { model } = modelOf([poll, permission, notice]);
    const sel = new StreamSelection(), none = new Set<string>();
    expect(sel.selected.get()).toBeNull();
    sel.follow(model, none);
    expect(sel.selected.get()).toBeNull();
    // A row that still takes keys keeps the selection, through an update that keeps it.
    sel.selected.set(PERMISSION);
    sel.follow(model, none);
    expect(sel.selected.get()).toBe(PERMISSION);
    model.update([poll, { ...permission, rev: permission.rev + 1 }, notice], counts, null, NO_MARKS);
    sel.follow(model, none);
    expect(sel.selected.get()).toBe(PERMISSION);
    // An update without it: the selection is cleared.
    model.update([poll, notice], counts, null, NO_MARKS);
    sel.follow(model, none);
    expect(sel.selected.get()).toBeNull();

    // An item of an unreachable host's group is selected only while its group is open.
    const grouped = modelOf([poll, item("clio-menu"), notice], down).model;
    const open = new Set(["unreachable-blocking-clio"]);
    sel.selected.set(CLIO_MENU);
    sel.follow(grouped, open);
    expect(sel.selected.get()).toBe(CLIO_MENU);
    sel.follow(grouped, none);
    expect(sel.selected.get()).toBeNull();
  });

  // J and K walk the rows the keys move through and stop at either end: a
  // press past an end does nothing, and the selection stays where it was.
  it("theSelectionMovesThroughTheRowsAndStopsAtEitherEnd", () => {
    const { model, byId } = modelOf([item("c17-poll"), item("d3-permission"), item("notice-stall")]);
    const sel = new StreamSelection(), p = { model, openGroups: new Set<string>(), item: (id: string) => byId.get(id) ?? null, local: NO_MARKS, unreachable: () => false };
    expect(sel.effect({ type: "previous" }, p)).toEqual({ type: "select", id: POLL });                      // with none selected, the first
    const walked: (string | null)[] = [];
    for (const type of ["next", "next", "next", "next", "previous", "previous", "previous"] as const) {
      const effect = sel.effect({ type }, p);
      walked.push(effect === null ? null : effect.type === "select" ? effect.id : effect.type);
      if (effect?.type === "select") sel.selected.set(effect.id);
    }
    expect(walked).toEqual([POLL, PERMISSION, NOTICE, null, PERMISSION, POLL, null]);
    expect(sel.selected.get()).toBe(POLL);
    // The effect sets nothing itself: the screen that takes it does.
    sel.selected.set(null);
    sel.effect({ type: "next" }, p);
    expect(sel.selected.get()).toBeNull();
  });

  it("returnSelectsTheFirstRowWhenNoneIsSelectedOrTheSelectedOneTakesNoKey", () => {
    const { model, byId } = modelOf([item("c17-poll"), item("clio-menu"), item("notice-stall")], down);
    const sel = new StreamSelection(), none = new Set<string>();
    const p = { model, openGroups: none, item: (id: string) => byId.get(id) ?? null, local: NO_MARKS, unreachable: (id: string) => id === CLIO_MENU };
    expect(sel.effect({ type: "open" }, p)).toEqual({ type: "select", id: POLL });
    // The selected row stands in a group that is shut: no key acts on it, and Return selects the first.
    sel.selected.set(CLIO_MENU);
    expect(sel.effect({ type: "open" }, p)).toEqual({ type: "select", id: POLL });
    for (const action of [{ type: "choose", index: 0 }, { type: "yes" }, { type: "markReadOrDone" }] as const) expect(sel.effect(action, p), action.type).toBeNull();
    // Its group open, the row takes keys; hera would refuse an answer to it, so a digit opens it.
    const open = { ...p, openGroups: new Set(["unreachable-blocking-clio"]) };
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
    const p = { model, openGroups: new Set<string>(), item: (id: string) => byId.get(id) ?? null, local: NO_MARKS, unreachable: () => false };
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
    expect(sel.effect({ type: "next" }, unknown)).toEqual({ type: "select", id: NOTICE });
  });

  // The fix wave's ruling R1 (the review's S2): on the selected row of Pi's
  // goal draft, a routine yes/no keyed 1 and 3, the digit 2 answers nothing
  // (the pane's row 2 is `Continue chatting`, no option of the item) and
  // opens the item, where its labels are; 3 answers the option numbered 3.
  it("aDigitOnTheSelectedRowAnswersTheOptionOfThatNumberAndOpensItAtAGap", () => {
    const draft = decodeItem(parseJson(webSample("pi-goal-draft")));
    const { model, byId } = modelOf([draft, item("notice-stall")]);
    const sel = new StreamSelection();
    const p = { model, openGroups: new Set<string>(), item: (id: string) => byId.get(id) ?? null, local: NO_MARKS, unreachable: () => false };
    sel.selected.set(draft.id);
    expect(sel.effect({ type: "choose", index: 0 }, p)).toEqual({ type: "answer", id: draft.id, key: "1" });
    expect(sel.effect({ type: "choose", index: 1 }, p)).toEqual({ type: "open", id: draft.id });
    expect(sel.effect({ type: "choose", index: 2 }, p)).toEqual({ type: "answer", id: draft.id, key: "3" });
  });

  it("eMarksANoticeOrAQuestionReadAndDoesNothingOnAChat", () => {
    const chat = item("c17-poll", { id: CHAT, kind: "chat", stream: "rest", options: null });
    const { model, byId } = modelOf([item("c17-poll"), item("notice-stall"), chat]);
    const sel = new StreamSelection();
    const p = { model, openGroups: new Set<string>(), item: (id: string) => byId.get(id) ?? null, local: NO_MARKS, unreachable: () => false };
    expect(sel.effect({ type: "markReadOrDone" }, p)).toBeNull();                                           // nothing selected
    sel.selected.set(POLL);
    expect(sel.effect({ type: "markReadOrDone" }, p)).toEqual({ type: "read", id: POLL });
    sel.selected.set(NOTICE);
    expect(sel.effect({ type: "markReadOrDone" }, p)).toEqual({ type: "read", id: NOTICE });
    sel.selected.set(CHAT);
    expect(sel.effect({ type: "markReadOrDone" }, p)).toBeNull();                                           // a chat's Done for now is the chat's own
  });

  it("zUndoesAndEveryOtherActionIsNoneOfTheStreams", () => {
    const { model, byId } = modelOf([item("c17-poll")]);
    const sel = new StreamSelection();
    const p = { model, openGroups: new Set<string>(), item: (id: string) => byId.get(id) ?? null, local: NO_MARKS, unreachable: () => false };
    expect(sel.effect({ type: "undo" }, p)).toEqual({ type: "undo" });
    sel.selected.set(POLL);
    expect(sel.effect({ type: "undo" }, p)).toEqual({ type: "undo" });
    const others: KeyAction[] = [{ type: "confirm" }, { type: "reply" }, { type: "chat" }, { type: "pane" }, { type: "pageDown" }, { type: "pageUp" }, { type: "send" }, { type: "escape" }];
    for (const action of others) expect(sel.effect(action, p), action.type).toBeNull();
  });
});
