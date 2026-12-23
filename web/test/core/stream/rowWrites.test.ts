// What a row's press is made on, and where it goes (the design, 7.6 item 4;
// the screens' review, U4, U5, U13 and U16): the version of the row as it is
// drawn, made at the press by copies that are not kept, and handed to the
// flow only where the list's stillness takes the press. The tests are this
// plan's own: a real StreamModel, StableStream and streamScreen over the wire
// samples, drawn as the stream's screen draws them, and a flow that notes
// what it is handed and marks the item sending at once, as the session's does.
import { describe, expect, it } from "vitest";
import type { KeyAction } from "../../../src/core/app/keyMap";
import { digestOfItem } from "../../../src/core/digest";
import type { WriteOp } from "../../../src/core/item/answerFlow";
import { ItemCopies } from "../../../src/core/item/copies";
import type { Shown } from "../../../src/core/item/copies";
import type { AnswerPath } from "../../../src/core/net/endpoints";
import { StableStream } from "../../../src/core/stream/stable";
import { NO_MARKS } from "../../../src/core/stream/local";
import type { LocalState } from "../../../src/core/stream/local";
import { StreamModel } from "../../../src/core/stream/model";
import type { RowAction } from "../../../src/core/stream/rowActions";
import { RowWrites, rowVersion } from "../../../src/core/stream/rowWrites";
import { streamScreen } from "../../../src/core/stream/screen";
import type { ScreenRow } from "../../../src/core/stream/screen";
import { StreamSelection } from "../../../src/core/stream/selection";
import type { StreamKeyEffect } from "../../../src/core/stream/selection";
import { CHANGED_SETTLE_MS, LIST_SETTLE_MS, REST_MS } from "../../../src/core/stream/stillness";
import type { RowPress } from "../../../src/core/stream/stillness";
import { decodeHealth } from "../../../src/core/wire/health";
import type { Health } from "../../../src/core/wire/health";
import type { Form, Item, ItemOption } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { T0 } from "../../support/keys";
import { fixture } from "../../support/node";
import { formItem, fourQuestionForm } from "../../support/formVectors";
import { item } from "../../support/pages";
import { FormAnswers } from "../../../src/core/item/wholeForm";

const LA = "America/Los_Angeles";
const POLL = "qna:2b3b5c56de32", SECOND = "qna:aaaaaaaaaaaa", POSITRON = "qna:7d0e4b1c9a2f", CLIO_MENU = "qna:c1c2c3c4c5c6";
const counts = { unread: 3, blocking: 3, rest: 0, badge: 3, check: 0, unreachable: {} };
// clio unreachable, as a sync serves it.
const down = decodeHealth(parseJson('{"hosts":[{"host":"clio","reachable":false,"since":"2026-11-07T21:02:00.000Z","open_items":1,"blocking_items":1}]}'));

// Two routine polls one after the other, the second another session's, each with the same three options.
const first = item("c17-poll");
// Asked a minute before the first: the list stands newest first (J82, J94), so its row is the second.
const second = item("c17-poll", { id: SECOND, tag: "aaaaaaaaaaaaaaaa", since: "2026-11-07T22:07:10.000Z" });
// The first under a newer version: other words under the same keys, with the digest hera serves for them.
const newer: Item = { ...first, rev: first.rev + 1, ask: "Drop the staging tables too?", display_digest: "a".repeat(64) };

const CLICK: RowPress = { by: "button", clicks: 1 }, MENU: RowPress = { by: "menu", clicks: 1 }, KEY: RowPress = { by: "key" };

// What the flow was handed: the write, the item of the version it was made on, and the rest.
interface Call { op: string; id: string; item: Item; key?: string; path?: AnswerPath; full?: boolean; versioned?: boolean }

// The stream's screen without its component: the model, what is drawn of it,
// and the rows' writes, noted at each drawing. The flow marks an item sending
// as it is handed a write of it, in the same task, as the session's does;
// each write stays under way until the test ends it.
class Screen {
  readonly model = new StreamModel(() => T0);
  readonly list = new StableStream();
  readonly selection = new StreamSelection();
  readonly calls: Call[] = [];
  // The session's answers of its forms, where a form's choice is kept (J239), and each choice as the rows handed it over.
  readonly forms = new FormAnswers();
  readonly chosen: [id: string, question: number, key: string][] = [];
  readonly rows: RowWrites;
  items: Item[];
  // The device's marks, with the draft of the forms that a form's row reads, as the session hands them to the list (J251).
  local: LocalState = { ...NO_MARKS, forms: this.forms };
  rowCopies = new Map<string, Item>();
  open = new Set<string>();
  now = T0;
  // Ends each write under way.
  #ends: (() => void)[] = [];
  // Where the pointer was last put.
  #x = 0;

  constructor(items: Item[], readonly health: Health | null = null) {
    this.items = items;
    const took = (call: Call): Promise<void> => {
      this.calls.push(call);
      this.local = { ...this.local, sending: new Set([...this.local.sending, call.id]) };
      this.model.update(this.items, counts, this.health, this.local);
      return new Promise((resolve) => this.#ends.push(resolve));
    };
    this.rows = new RowWrites({
      answer: (shown: Shown<Item>, key: string, path: AnswerPath) => took({ op: "answer", id: shown.item.id, item: shown.item, key, path }),
      swipeAnswer: (shown: Shown<Item>, key: string, full: boolean) => took({ op: "swipe", id: shown.item.id, item: shown.item, key, full }),
      choose: (of: Item, question: number, key: string) => {
        this.chosen.push([of.id, question, key]);
        return this.forms.choose(of, question, key);
      },
      // A form's one write (J255), at a press on its last question without an answer: what he answered, made on the version drawn.
      submit: (shown: Shown<Item>, path: AnswerPath) => took({ op: "submit", id: shown.item.id, item: shown.item, path }),
      // A chat's Done for now is handed no version: it carries the chat itself.
      write: (op: WriteOp, shown: Shown<Item> | null) => {
        const of = op.type === "done" ? op.chat : op.type === "flag" ? op.item : shown?.item;
        if (of === undefined) throw new Error("a write of " + op.type + " was handed no version");
        return took({ op: op.type, id: of.id, item: of, versioned: shown !== null });
      },
    }, () => this.now);
    this.take(items);
  }

  // The model takes `items`, and the screen draws them.
  take(items: Item[]): void {
    this.items = items;
    this.model.update(items, counts, this.health, this.local);
    this.draw();
  }

  // One drawing, as the screen makes one after each change: the list is taken, and the rows' writes are told of what it drew.
  draw(): void {
    this.rows.drew(streamScreen({ view: this.model.view.get(), list: this.list, local: this.local, rowCopies: this.rowCopies, openGroups: this.open, synced: true, lastSyncedMs: T0,
      nowMs: this.now, timeZone: LA }), (id) => this.list.nthOf(id));
  }

  // Time passes, and the screen is drawn again.
  pass(ms: number): void {
    this.now += ms;
    this.draw();
  }

  // The pointer really moves over the row of the item `id`, from beside the list.
  hover(id: string): void {
    if (this.#x === 0) this.rows.still.pointer(null, 0, 300);
    this.#x += 1;
    this.rows.still.pointer(id, this.#x, 300);
  }

  // Every write under way ends, and its row's controls with it.
  async end(): Promise<void> {
    for (const end of this.#ends.splice(0)) end();
    await new Promise((resolve) => setImmediate(resolve));
  }

  // A key on the stream, as the screen hands it on, the focus in the selected row and that row on screen.
  key(action: KeyAction): StreamKeyEffect {
    return this.rows.key(action, this.selection, { model: this.list, openGroups: this.open, local: this.local, focused: () => this.selection.selected.get(), inView: () => true });
  }
}

// A screen of `items`, every wait over, the pointer having passed over each row.
function settled(items: Item[], health: Health | null = null): Screen {
  const screen = new Screen(items, health);
  screen.pass(5_000);
  for (const one of items) screen.hover(one.id);
  return screen;
}

const ANSWER_1: RowAction = { type: "answer", key: "1", title: "1", label: "File (2) only", recommended: true };

describe("the version a row's press is made on (U5, U16)", () => {
  // The stream's screen kept one ItemCopies for as long as it stood, and let
  // a version go only at the next press: a Positron row's fetched title, ask
  // and options stayed in the page through the cover and the idle purge.
  // Each press now has its own copies, which nothing keeps.
  it("aRowsVersionIsMadeAnewAtEachPressAndFrozenOnNoneBeforeIt", async () => {
    const v1 = item("c17-poll");
    const v2: Item = { ...v1, rev: v1.rev + 1, ask: "Drop the staging tables too?", display_digest: "a".repeat(64) };
    const first = rowVersion(v1);
    // It is the item as drawn: a copy of its own, whose digest is the words' own.
    expect(first.item).toEqual(v1);
    expect(first.item).not.toBe(v1);
    expect(await digestOfItem(first.item)).toBe(v1.display_digest);
    // The row was drawn anew from a newer version: the press is made on that, never on the one an earlier press was made on,
    // which copies that are kept would hold to (the item screen's rule, S6.8).
    expect(rowVersion(v2).item.ask).toBe("Drop the staging tables too?");
    const kept = new ItemCopies();
    kept.show(v1);
    expect(kept.show(v2).item.ask).toBe(v1.ask);
    // And each press has its own.
    expect(rowVersion(v1)).not.toBe(first);
  });

  it("aPositronRowsVersionCarriesItsTextToTheFlowAndIsKeptByNothingHere", () => {
    const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
    const withheld = item("c17-positron");
    const fetched: Item = { ...withheld, withheld: false, ask: text.ask, options: text.options, asker: { ...withheld.asker, title: text.title } };
    const shown = rowVersion(fetched);
    expect([shown.item.ask, shown.item.asker.title]).toEqual(["Retry the shard on gpu-7?", "pos-train"]);
    // The module holds no copies between two presses: the version of the withheld form, asked for next, is that form's own.
    expect(rowVersion(withheld).item.ask).toBeNull();
  });
});

// The screens' review, U4 (ruling Q13): the version a row's answer is made
// on was derived a second time in the component and held by no test, so that
// an answer made from the session's newest snapshot passed the suite. The
// dispatch is plain code now, and these cases hold it.
describe("a row's writes are made on the row as it is drawn (U4)", () => {
  // Review Focus 1 on the stream: the model already holds the newer snapshot
  // when the press is handled, and the screen has not drawn it. Each way to a
  // write hands the flow the version of the row as drawn, whose digest is
  // that of the words John saw.
  it("everyWayToAWriteHandsTheFlowTheVersionDrawnWhileTheModelHoldsANewer", async () => {
    const ways: [string, (screen: Screen) => void, Partial<Call>][] = [
      ["a button", (screen) => screen.rows.act(POLL, ANSWER_1, CLICK), { op: "answer", key: "1", path: "screen" }],
      ["the menu", (screen) => screen.rows.act(POLL, ANSWER_1, MENU), { op: "answer", key: "1", path: "screen" }],
      ["a key", (screen) => {
        screen.selection.selected.set(POLL);
        screen.key({ type: "choose", index: 1 });
      }, { op: "answer", key: "2", path: "keyboard" }],
      ["a full swipe", (screen) => screen.rows.swipeAnswer(POLL, "1", true, 0), { op: "swipe", key: "1", full: true }],
      ["a swipe's button", (screen) => screen.rows.swipeAnswer(POLL, "3", false, 1), { op: "swipe", key: "3", full: false }],
      ["Mark read", (screen) => screen.rows.act(POLL, { type: "read" }, CLICK), { op: "read" }],
      ["Mark read by E", (screen) => {
        screen.selection.selected.set(POLL);
        screen.key({ type: "markReadOrDone" });
      }, { op: "read" }],
      ["Not a question", (screen) => screen.rows.act(POLL, { type: "notAQuestion" }, MENU), { op: "noise" }],
    ];
    for (const [way, press, expected] of ways) {
      const screen = settled([first, second]);
      // hera's newer version reaches the model; the screen has yet to draw it.
      screen.model.update([newer, second], counts, null, NO_MARKS);
      press(screen);
      expect(screen.calls, way).toHaveLength(1);
      const [call] = screen.calls as [Call];
      expect({ op: call.op, key: call.key, path: call.path, full: call.full }, way).toEqual({ op: expected.op, key: expected.key, path: expected.path, full: expected.full });
      expect([call.item, call.item.ask, await digestOfItem(call.item)], way).toEqual([first, first.ask, first.display_digest]);
      expect(call.item, way).not.toBe(first);
    }
  });

  it("aPositronRowIsAnsweredOnTheCopyItWasDrawnFrom", () => {
    const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
    const withheld = item("c17-positron", { risk: { ...item("c17-positron").risk, level: "routine" } });
    const fetched: Item = { ...withheld, withheld: false, ask: text.ask, options: text.options, asker: { ...withheld.asker, title: text.title } };
    const screen = new Screen([withheld, second]);
    screen.rowCopies = new Map([[POSITRON, fetched]]);
    screen.pass(5_000);
    expect(screen.rows.item(POSITRON)).toEqual(fetched);
    // The text came with that drawing: the row drawn without it is closed where it stands, and the whole row is another, at the end of the list (J91),
    // whose writes wait as those of a row drawn for another version do (the residual round's D1).
    expect(screen.list.nthOf(POSITRON)).toBe(2);
    screen.pass(CHANGED_SETTLE_MS);
    screen.rows.act(POSITRON, { type: "read" }, MENU);
    expect(screen.calls.map((call) => [call.op, call.item.ask, call.item.asker.title])).toEqual([["read", "Retry the shard on gpu-7?", "pos-train"]]);
    // The purge empties the session's copies and the list is drawn anew: the rows' writes hold the withheld form from then on.
    screen.rowCopies = new Map();
    screen.local = NO_MARKS;
    screen.list.reopen();
    screen.take([withheld, second]);
    expect([screen.rows.item(POSITRON)?.ask, screen.rows.item(POSITRON)?.withheld]).toEqual([null, true]);
  });

  // The screens' fix wave, slice T's finding (the residual round's D1), under
  // J100. A routine Positron row is drawn withheld, with Open where its
  // answers would stand, and a digit on it opens the item. Its text arrives,
  // and comes into the row where it stands: the row reads otherwise, and is
  // taller by its line and its options. For its settle time the row's
  // controls that start a write wait, and no button, no item of its menu, no
  // swipe and no key writes anything: a digit only selects the row, since
  // the words it would answer came that instant. The row under it stands
  // lower by what came, and waits as a row that has just come to its place.
  it("theAnswersOfARowWhoseTextHasJustComeAreHeldFromEveryWayToAWrite", () => {
    const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
    const withheld = item("c17-positron", { risk: { ...item("c17-positron").risk, level: "routine" } });
    const fetched: Item = { ...withheld, withheld: false, ask: text.ask, options: text.options, asker: { ...withheld.asker, title: text.title } };
    const retry: RowAction = { type: "answer", key: "1", title: "1", label: "Retry", recommended: true };
    const screen = settled([withheld, second]);
    screen.selection.selected.set(POSITRON);
    expect([screen.rows.waits(POSITRON), screen.key({ type: "choose", index: 0 })]).toEqual([false, { type: "open", id: POSITRON }]);
    // The text arrives, and the screen draws the row with its answers.
    screen.rowCopies = new Map([[POSITRON, fetched]]);
    screen.draw();
    expect([screen.list.nthOf(POSITRON), screen.rows.item(POSITRON)?.withheld, screen.rows.waits(POSITRON), screen.rows.waits(SECOND)]).toEqual([2, false, true, true]);
    screen.hover(POSITRON);
    screen.rows.act(POSITRON, retry, CLICK);
    screen.rows.act(POSITRON, retry, MENU);
    screen.rows.act(POSITRON, { type: "read" }, MENU);
    screen.rows.swipeAnswer(POSITRON, "1", true, 0);
    screen.rows.answer(POSITRON, "1", KEY);
    expect([screen.key({ type: "choose", index: 0 }), screen.key({ type: "markReadOrDone" })]).toEqual([{ type: "select", id: POSITRON }, { type: "select", id: POSITRON }]);
    screen.pass(CHANGED_SETTLE_MS - 1);
    screen.rows.act(POSITRON, retry, MENU);
    expect([screen.key({ type: "choose", index: 0 }), screen.rows.waits(POSITRON), screen.calls]).toEqual([{ type: "select", id: POSITRON }, true, []]);
    // Once the time has passed the row answers, on the copy it is drawn from.
    screen.pass(1);
    expect([screen.rows.waits(POSITRON), screen.key({ type: "choose", index: 0 })]).toEqual([false, { type: "answer", id: POSITRON, key: "1" }]);
    expect(screen.calls.map((call) => [call.op, call.key, call.path, call.item.ask])).toEqual([["answer", "1", "keyboard", "Retry the shard on gpu-7?"]]);
  });

  // A row in an unreachable host's group, open: hera would refuse an answer
  // to it, so a key opens it and answers nothing, and a row that is not
  // drawn, in a group that is shut, takes nothing at all.
  it("aKeyOnARowInAnOpenUnreachableGroupOpensItAndAnswersNothing", () => {
    const menu = item("clio-menu");
    const screen = settled([first, menu], down);
    expect([screen.rows.item(CLIO_MENU), screen.rows.grouped(CLIO_MENU)]).toEqual([null, false]);
    screen.rows.act(CLIO_MENU, ANSWER_1, MENU);
    screen.rows.swipeAnswer(CLIO_MENU, "1", true, 0);
    expect(screen.calls).toEqual([]);
    screen.open = new Set(["unreachable-questions-clio"]);
    screen.pass(5_000);
    expect([screen.rows.item(CLIO_MENU), screen.rows.grouped(CLIO_MENU), screen.rows.grouped(POLL)]).toEqual([menu, true, false]);
    screen.selection.selected.set(CLIO_MENU);
    for (const action of [{ type: "choose", index: 0 }, { type: "choose", index: 1 }] as const) expect(screen.key(action), String(action.index)).toEqual({ type: "open", id: CLIO_MENU });
    expect(screen.calls).toEqual([]);
    // The same item on a host that is reached is answered by the same key.
    const reached = settled([first, menu]);
    reached.selection.selected.set(CLIO_MENU);
    expect(reached.key({ type: "choose", index: 0 })).toEqual({ type: "answer", id: CLIO_MENU, key: "1" });
    expect(reached.calls.map((call) => [call.op, call.id, call.key, call.path])).toEqual([["answer", CLIO_MENU, "1", "keyboard"]]);
  });

  it("theKeysEffectIsHandedBackAndOnlyAWriteIsDoneHere", () => {
    const screen = settled([first, second]);
    expect(screen.key({ type: "next" })).toEqual({ type: "select", id: POLL });
    expect(screen.selection.selected.get()).toBeNull();                      // the screen sets the selection, and gives the row the focus
    screen.selection.selected.set(POLL);
    expect([screen.key({ type: "open" }), screen.key({ type: "undo" }), screen.key({ type: "reply" })]).toEqual([{ type: "open", id: POLL }, { type: "undo" }, null]);
    expect(screen.calls).toEqual([]);
    // A key whose focus is elsewhere only selects, and writes nothing.
    const away = screen.rows.key({ type: "choose", index: 0 }, screen.selection, { model: screen.list, openGroups: screen.open, local: screen.local, focused: () => SECOND, inView: () => true });
    expect([away, screen.calls]).toEqual([{ type: "select", id: POLL }, []]);
  });

  // The second review of slice P: the rows' key hands the screen's `inView`
  // on to the selection. The selected row has the focus and lies outside the
  // scroller's box, where John cannot read it (the screens' review, U14): a
  // digit and E only select it, which brings it into view, and nothing is
  // written; the row asked about is the selected one. In view, the same digit
  // is one answer by the keyboard's path.
  it("aKeyOnTheSelectedRowOutOfViewOnlySelectsItAndInViewAnswersOnce", () => {
    const screen = settled([first, second]);
    screen.selection.selected.set(POLL);
    const asked: string[] = [];
    const key = (action: KeyAction, inView: boolean): StreamKeyEffect => screen.rows.key(action, screen.selection, { model: screen.list, openGroups: screen.open, local: screen.local,
      focused: () => POLL, inView: (id) => {
        asked.push(id);
        return inView;
      } });
    expect([key({ type: "choose", index: 0 }, false), key({ type: "markReadOrDone" }, false), screen.calls]).toEqual([{ type: "select", id: POLL }, { type: "select", id: POLL }, []]);
    expect(asked).toEqual([POLL, POLL]);
    expect(key({ type: "choose", index: 0 }, true)).toEqual({ type: "answer", id: POLL, key: "1" });
    expect(screen.calls.map((call) => [call.op, call.id, call.key, call.path])).toEqual([["answer", POLL, "1", "keyboard"]]);
  });

  // The second review of slice T: the rows' writes hold the items of the
  // last drawing and of no drawing before it. A Positron row was drawn with
  // its fetched text and marked read; its row left, and the next drawing,
  // made while the session's copies still hold the text, keeps nothing of it
  // here: the text of a row that is gone does not stay in the page through
  // the purges that follow (C1.6; the screens' review, U5 and U16), and a
  // late press at it is made on nothing.
  it("theRowsWritesLetGoOfARowThatIsNoLongerDrawn", async () => {
    const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
    const withheld = item("c17-positron", { risk: { ...item("c17-positron").risk, level: "routine" } });
    const fetched: Item = { ...withheld, withheld: false, ask: text.ask, options: text.options, asker: { ...withheld.asker, title: text.title } };
    const screen = new Screen([withheld, second]);
    screen.rowCopies = new Map([[POSITRON, fetched]]);
    screen.pass(5_000);
    screen.pass(CHANGED_SETTLE_MS);
    expect(screen.rows.item(POSITRON)?.ask).toBe("Retry the shard on gpu-7?");
    screen.rows.act(POSITRON, { type: "read" }, MENU);
    expect(screen.calls.map((call) => [call.op, call.id])).toEqual([["read", POSITRON]]);
    // The item is sending and its row leaves: the drawing that follows, the session's copies unchanged, holds the row no more.
    screen.draw();
    expect([screen.model.orderedIds, screen.rowCopies.get(POSITRON)?.ask, screen.rows.item(POSITRON), screen.rows.grouped(POSITRON)]).toEqual([[SECOND], "Retry the shard on gpu-7?", null, false]);
    await screen.end();
    screen.pass(5_000);
    screen.rows.act(POSITRON, { type: "read" }, MENU);
    screen.rows.answer(POSITRON, "1", KEY);
    expect(screen.calls).toHaveLength(1);
  });

  it("anActionThatStartsNoWriteIsTheScreensOwn", () => {
    const screen = settled([first, second]);
    for (const action of [{ type: "open" }, { type: "more" }, { type: "chat" }, { type: "openPane" }, { type: "copyId" }] as const)
      expect(screen.rows.act(POLL, action, CLICK), action.type).toBe(false);
    expect(screen.calls).toEqual([]);
    expect([screen.rows.act(POLL, ANSWER_1, CLICK), screen.rows.act(SECOND, { type: "read" }, CLICK), screen.rows.act(SECOND, { type: "notAQuestion" }, CLICK)]).toEqual([true, true, true]);
    // A swipe's answer is the session's swipe answer, never the screen's: one that came as an action is not sent as a tap's.
    const swiped = settled([first, second]);
    expect(swiped.rows.act(POLL, ANSWER_1, { by: "swipe", clicks: 1 })).toBe(true);
    expect(swiped.calls).toEqual([]);
  });
});

// The chat plan's Task 17 (row X6; the pre-flight's D14 and D16): Done for
// now on a chat's row, by its menu, by the trailing swipe or by E, is a
// write of the row's as Mark read is: made on the chat as its row is drawn,
// only where the list's stillness takes the press, and one at a time. It is
// the flow's op `done`, which carries the chat and is handed no version.
describe("a chat's Done for now from its row (X6)", () => {
  const CHAT = "chat:0a1b2c3d-1794000000";
  const chat = item("prose-chat"), DONE: RowAction = { type: "doneForNow" };

  it("doneForNowLeavesTheChatAsItsRowIsDrawnAndIsHandedNoVersion", async () => {
    for (const press of [CLICK, MENU, { by: "swipe", clicks: 1 }, { by: "swipe", clicks: 0 }] as const) {
      const screen = settled([first, chat]);
      expect(screen.rows.act(CHAT, DONE, press), press.by).toBe(true);
      expect(screen.calls.map((call) => [call.op, call.id, call.versioned]), press.by).toEqual([["done", CHAT, false]]);
      // The chat handed over is the one the row was drawn from, a copy of the press's own.
      expect(screen.calls[0]!.item, press.by).toEqual(screen.rows.item(CHAT));
      // The row's writes wait from the press, and a second press starts no second write.
      expect(screen.rows.busy.get().has(CHAT), press.by).toBe(true);
      screen.rows.act(CHAT, DONE, press);
      expect(screen.calls, press.by).toHaveLength(1);
      await screen.end();
      expect(screen.rows.busy.get().has(CHAT), press.by).toBe(false);
    }
  });

  it("eOnTheSelectedChatsRowIsDoneForNowAndElsewhereOnlySelects", () => {
    const screen = settled([first, chat]);
    screen.selection.selected.set(CHAT);
    // The focus outside the selected row: the key selects, and nothing is written.
    const away = screen.rows.key({ type: "markReadOrDone" }, screen.selection, { model: screen.list, openGroups: screen.open, local: screen.local, focused: () => null, inView: () => true });
    expect([away, screen.calls]).toEqual([{ type: "select", id: CHAT }, []]);
    expect(screen.key({ type: "markReadOrDone" })).toEqual({ type: "done", id: CHAT });
    expect(screen.calls.map((call) => [call.op, call.id, call.versioned])).toEqual([["done", CHAT, false]]);
  });

  // A chat's row that has just come to its place takes no Done for now: a
  // list drawn a moment ago, as at each fresh open, and a row that came at
  // the end of the list while it was shown (J91).
  it("aRowThatJustCameToItsPlaceTakesNoDoneForNow", () => {
    const screen = new Screen([first]);
    screen.pass(5_000);
    screen.hover(POLL);
    // The chat arrives: its row is put after the first, which stays where it is and does not wait.
    screen.take([first, chat]);
    expect([screen.rows.waits(CHAT), screen.rows.waits(POLL)]).toEqual([true, false]);
    screen.rows.act(CHAT, DONE, MENU);
    screen.rows.act(CHAT, DONE, { by: "swipe", clicks: 0 });
    expect(screen.calls).toEqual([]);
    screen.pass(LIST_SETTLE_MS);
    screen.hover(CHAT);
    screen.rows.act(CHAT, DONE, MENU);
    expect(screen.calls.map((call) => call.op)).toEqual(["done"]);
  });

  // J253: the first button at a row's end is the item's leave action, Done for now on a chat and Mark read on a
  // question or a notice, in the place Open had. Its press makes the very write of the menu's entry: the same op, on
  // the same item, a chat handed no version and a question the version drawn, and it is held to the same rule, the
  // press taken where the list's stillness takes a press on the row's buttons, refused on a row that has just come to
  // its place as Mark read's is, and one write at a time.
  it("theLeaveButtonAtARowsEndMakesTheWriteOfItsMenusEntry", async () => {
    const READ: RowAction = { type: "read" };
    for (const [id, leave] of [[CHAT, DONE], [POLL, READ]] as const) {
      const made: unknown[] = [];
      for (const press of [CLICK, MENU]) {
        const screen = settled([first, chat]);
        expect(screen.rows.act(id, leave, press), leave.type + " by " + press.by).toBe(true);
        made.push(screen.calls.map((call) => [call.op, call.id, call.versioned, call.item]));
        expect(screen.rows.busy.get().has(id)).toBe(true);
        screen.rows.act(id, leave, press);
        expect(screen.calls, leave.type + " by " + press.by + ", pressed twice").toHaveLength(1);
        await screen.end();
      }
      expect(made[0], leave.type).toEqual(made[1]);
      expect(made[0], leave.type).toEqual([[leave.type === "read" ? "read" : "done", id, leave.type === "read", leave.type === "read" ? first : chat]]);
      // A row that has just come to its place, at the list's end while it was shown (J91), takes neither press.
      const arriving = leave.type === "read" ? second : chat;
      const came = new Screen([first]);
      came.pass(5_000);
      came.take([first, arriving]);
      expect(came.rows.waits(arriving.id), leave.type).toBe(true);
      for (const press of [CLICK, MENU]) expect(came.rows.act(arriving.id, leave, press), leave.type + " by " + press.by + " on a row just come").toBe(true);
      expect(came.calls, leave.type).toEqual([]);
    }
  });

  // John's J272: Flag at the row's end, in its menu, by the phone's swipe and by S: one write, the flow's op `flag`, which carries the item as its row is
  // drawn and is handed no version, and is held to the rule of the other two.
  it("flagIsMadeOnTheItemAsItsRowIsDrawnByEachPressThatTheListTakes", async () => {
    const FLAG: RowAction = { type: "flag" };
    for (const [id, one] of [[CHAT, chat], [POLL, first]] as const) {
      for (const press of [CLICK, MENU, { by: "swipe", clicks: 1 }] as const) {
        const screen = settled([first, chat]);
        expect(screen.rows.act(id, FLAG, press), id + press.by).toBe(true);
        expect(screen.calls.map((call) => [call.op, call.id, call.versioned, call.item]), id + press.by).toEqual([["flag", id, false, one]]);
        expect(screen.rows.busy.get().has(id), id + press.by).toBe(true);
        screen.rows.act(id, FLAG, press);
        expect(screen.calls, id + press.by).toHaveLength(1);
        await screen.end();
      }
      // S on the selected row, the focus in it; elsewhere the key only selects.
      const screen = settled([first, chat]);
      screen.local = { ...screen.local, flags: true };
      screen.selection.selected.set(id);
      const away = screen.rows.key({ type: "flag" }, screen.selection, { model: screen.list, openGroups: screen.open, local: screen.local, focused: () => null, inView: () => true });
      expect([away, screen.calls], id).toEqual([{ type: "select", id }, []]);
      expect(screen.key({ type: "flag" }), id).toEqual({ type: "flag", id });
      expect(screen.calls.map((call) => [call.op, call.id, call.versioned]), id).toEqual([["flag", id, false]]);
    }
    // A row that has just come to its place takes none.
    const came = new Screen([first]);
    came.pass(5_000);
    came.take([first, second]);
    for (const press of [CLICK, MENU]) came.rows.act(SECOND, FLAG, press);
    expect(came.calls).toEqual([]);
  });

  it("anItemThatIsNoChatByItsIdTakesNoDoneForNow", () => {
    const screen = settled([first, second]);
    expect(screen.rows.act(POLL, DONE, MENU)).toBe(true);
    screen.rows.done(SECOND, MENU);
    expect(screen.calls).toEqual([]);
    expect(screen.rows.busy.get().size).toBe(0);
  });
});

// The review's probe of U13 (row-leaves-394), as the test, under J100: the
// first row's `1` is pressed, its item is marked sending in the same task,
// the row is gone in the drawing that follows, and the second row stands
// where the first did. A second press there is aimed at the row that left.
describe("a second press where a row stood (U13)", () => {
  it("aSecondPressAtTheFirstRowsPlaceAnswersNoOtherItem", () => {
    for (const action of [ANSWER_1, { type: "read" }] as const) {
      const screen = settled([first, second]);
      screen.rows.act(POLL, action, CLICK);
      // The drawing made by the click's own microtask: the first row is gone, and the second stands where it did, and waits.
      screen.draw();
      expect([screen.calls.map((call) => call.id), screen.rows.item(POLL), screen.list.nthOf(POLL), screen.rows.waits(SECOND)]).toEqual([[POLL], null, 0, true]);
      // The second click of a double click, the bounce of a switch, a click because the list looks unchanged: nothing, by any way.
      screen.rows.act(SECOND, action, { by: "button", clicks: 2 });
      screen.rows.act(SECOND, action, CLICK);
      screen.rows.act(SECOND, action, MENU);
      screen.rows.swipeAnswer(SECOND, "1", false, 1);
      screen.pass(LIST_SETTLE_MS - 1);
      screen.hover(SECOND);
      screen.rows.act(SECOND, action, CLICK);
      // Nor does anything aimed at the row that left: it is no row any more.
      screen.rows.act(POLL, action, CLICK);
      screen.rows.act(POLL, action, MENU);
      expect(screen.calls.map((call) => call.id), action.type).toEqual([POLL]);
      // Once the row has stood its time, under a pointer that moved over it, it is answered as any row.
      screen.pass(1);
      expect(screen.rows.waits(SECOND)).toBe(false);
      screen.rows.act(SECOND, action, CLICK);
      expect(screen.calls.map((call) => [call.op, call.id]), action.type).toEqual([[action.type === "read" ? "read" : "answer", POLL], [action.type === "read" ? "read" : "answer", SECOND]]);
    }
  });

  // The coordinator's ruling Q8b, through the rows' writes: the last row
  // leaves at John's own press, the row above it keeps its place in the list,
  // and where the list was scrolled to its end stands under the pointer. It
  // waits as a row that has just come to its place, and a pointer at rest
  // answers nothing on it.
  it("aSecondPressOnTheRowAboveTheOneThatLeftAnswersNoOtherItem", () => {
    for (const action of [ANSWER_1, { type: "read" }] as const) {
      const screen = settled([first, second]);
      screen.rows.act(SECOND, action, CLICK);
      screen.draw();
      expect([screen.calls.map((call) => call.id), screen.rows.item(SECOND), screen.list.nthOf(SECOND), screen.rows.waits(POLL)]).toEqual([[SECOND], null, 0, true]);
      screen.rows.act(POLL, action, { by: "button", clicks: 2 });
      screen.rows.act(POLL, action, CLICK);
      screen.rows.act(POLL, action, MENU);
      screen.rows.swipeAnswer(POLL, "1", false, 1);
      expect(screen.calls.map((call) => call.id), action.type).toEqual([SECOND]);
      // Once the row has stood its time it waits no more, and still takes no click from a pointer that has not moved over it since.
      screen.pass(LIST_SETTLE_MS);
      expect(screen.rows.waits(POLL)).toBe(false);
      screen.rows.act(POLL, action, CLICK);
      expect(screen.calls.map((call) => call.id), action.type).toEqual([SECOND]);
      screen.hover(POLL);
      screen.rows.act(POLL, action, CLICK);
      expect(screen.calls.map((call) => call.id), action.type).toEqual([SECOND, POLL]);
    }
  });

  // J100: a row whose item left by another hand is gone at once too. The row
  // above it is held as every row that stays is when one leaves; and the row
  // that left is no row of its item's to the rows' writes, which make
  // nothing on it.
  it("aRowThatLeavesByAnotherHandHoldsTheRowsThatStayAndTakesNothingItself", () => {
    const screen = settled([first, second]);
    // hera resolves the last item.
    screen.take([first]);
    expect([screen.rows.waits(POLL), screen.rows.item(SECOND), screen.list.nthOf(SECOND)]).toEqual([true, null, 0]);
    screen.rows.act(SECOND, ANSWER_1, MENU);
    screen.rows.swipeAnswer(SECOND, "1", true, 0);
    screen.rows.act(POLL, ANSWER_1, MENU);
    expect(screen.calls).toEqual([]);
    screen.pass(LIST_SETTLE_MS);
    screen.hover(POLL);
    screen.rows.act(POLL, ANSWER_1, CLICK);
    expect(screen.calls.map((call) => call.id)).toEqual([POLL]);
  });

  // A row whose write is under way waits, and starts no other, by any way;
  // once the write has its answer the row's controls are its own again.
  it("aRowWhoseWriteIsUnderWayWaitsAndStartsNoOther", async () => {
    const screen = settled([first, second]);
    expect([screen.rows.waits(POLL), [...screen.rows.busy.get()]]).toEqual([false, []]);
    screen.rows.act(POLL, { type: "notAQuestion" }, MENU);
    expect([screen.rows.waits(POLL), [...screen.rows.busy.get()], screen.rows.waits(SECOND)]).toEqual([true, [POLL], false]);
    // hera refuses, the sending mark is lifted and the row stands where it stood: it still waits, for its write.
    screen.local = NO_MARKS;
    screen.take([first, second]);
    screen.pass(5_000);
    screen.hover(POLL);
    expect(screen.rows.waits(POLL)).toBe(true);
    screen.rows.act(POLL, ANSWER_1, CLICK);
    screen.rows.act(POLL, { type: "read" }, MENU);
    screen.rows.swipeAnswer(POLL, "1", true, 0);
    screen.selection.selected.set(POLL);
    expect(screen.key({ type: "choose", index: 0 })).toEqual({ type: "answer", id: POLL, key: "1" });
    let ran = 0;
    screen.rows.run(POLL, MENU, async () => {
      ran += 1;
    });
    expect([screen.calls.map((call) => call.op), ran]).toEqual([["noise"], 0]);
    // The write has its answer.
    await screen.end();
    screen.local = NO_MARKS;
    screen.take([first, second]);
    expect([screen.rows.waits(POLL), [...screen.rows.busy.get()]]).toEqual([false, []]);
    screen.rows.act(POLL, ANSWER_1, CLICK);
    expect(screen.calls.map((call) => call.op)).toEqual(["noise", "answer"]);
  });

  // Any other write a row starts, as Chat's opening of a chat, is held to the same rule.
  it("anyOtherWriteOfARowIsHeldToTheSameRule", async () => {
    const screen = settled([first, second]);
    let ran = 0;
    const chat = async (): Promise<void> => {
      ran += 1;
    };
    screen.rows.run(POLL, { by: "button", clicks: 2 }, chat);
    expect([ran, screen.rows.waits(POLL)]).toEqual([0, false]);
    screen.rows.run(POLL, CLICK, chat);
    expect([ran, screen.rows.waits(POLL), [...screen.rows.busy.get()]]).toEqual([1, true, [POLL]]);
    await screen.end();
    await new Promise((resolve) => setImmediate(resolve));
    expect([...screen.rows.busy.get()]).toEqual([]);
    // A row whose own write took it is gone, and starts none; the row that came up waits its settle time (J100).
    screen.rows.act(POLL, ANSWER_1, CLICK);
    screen.draw();
    screen.rows.run(POLL, MENU, chat);
    expect([ran, screen.rows.waits(SECOND)]).toEqual([1, true]);
  });
});

// U2 and U17 through the dispatch: the newer version drawn, every way to a
// write of the row is withheld for its settle time, and then made on the new
// words, which John has had the time to see.
describe("a row drawn anew for a changed version, through its writes (U2, U17)", () => {
  it("aChangedDigestThenAPressOrADigitGivesNoAnswer", () => {
    const screen = settled([first, second]);
    screen.selection.selected.set(POLL);
    screen.selection.follow(screen.list, screen.open, (id) => screen.list.nthOf(id));
    screen.take([newer, second]);
    screen.selection.follow(screen.list, screen.open, (id) => screen.list.nthOf(id));
    expect([screen.rows.waits(POLL), screen.selection.selected.get(), screen.rows.item(POLL)?.ask]).toEqual([true, null, "Drop the staging tables too?"]);
    expect(screen.key({ type: "choose", index: 0 })).toBeNull();
    // J selects it again, and the pointer is over it: within the time, nothing.
    screen.selection.selected.set(POLL);
    screen.hover(POLL);
    for (const ms of [0, CHANGED_SETTLE_MS - 1]) {
      screen.pass(ms);
      expect(screen.key({ type: "choose", index: 0 }), String(ms)).toEqual({ type: "select", id: POLL });
      expect(screen.key({ type: "markReadOrDone" }), String(ms)).toEqual({ type: "select", id: POLL });
      screen.rows.act(POLL, ANSWER_1, CLICK);
      screen.rows.act(POLL, { type: "notAQuestion" }, MENU);
      screen.rows.swipeAnswer(POLL, "1", false, 1);
      screen.rows.answer(POLL, "1", KEY);
      screen.rows.write(POLL, { type: "read" }, KEY);
    }
    expect(screen.calls).toEqual([]);
    screen.pass(1);
    expect(screen.rows.waits(POLL)).toBe(false);
    expect(screen.key({ type: "choose", index: 0 })).toEqual({ type: "answer", id: POLL, key: "1" });
    expect(screen.calls.map((call) => [call.id, call.item.ask, call.path])).toEqual([[POLL, "Drop the staging tables too?", "keyboard"]]);
  });
});

// J239 (John, 2026-12-17: "The option names become buttons. A tap opens the form's screen with that option already
// chosen for its first question; you answer the rest and Submit there"): a press on a form's option keeps the choice
// where the form's screen keeps its answers and asks the screen to open the form. Nothing is handed to the flow.
describe("a press on an option of a form answered whole (J239)", () => {
  // The gateway's own form, from its vector file, as the list's top row over a poll.
  const form = (): Item => formItem("claude", "event", { since: "2026-11-07T22:19:00.000Z" });
  const button = (screen: Screen, id: string, key: string): RowAction => {
    const found = screen.rows.item(id) === null ? undefined : drawnActions(screen, id).find((action) => action.type === "answer" && action.key === key);
    if (found === undefined) throw new Error("the row of " + id + " has no button for " + key);
    return found;
  };

  it("keepsTheChoiceAsksToOpenTheFormAndSendsNothing", () => {
    const one = form(), screen = settled([one, second]);
    const barn = button(screen, one.id, "2");
    expect(barn).toMatchObject({ type: "answer", key: "2", title: "Barn red", question: 1 });
    // The rows' own dispatch does nothing with it: it is no answer, and never goes the way of one.
    expect([screen.rows.act(one.id, barn, CLICK), screen.calls, screen.chosen]).toEqual([false, [], []]);
    // The press, taken: the choice is kept by the form as its row is drawn, and the screen is told to open it.
    expect(screen.rows.choose(one.id, 1, "2", CLICK)).toBe(true);
    expect([screen.chosen, screen.calls, [...screen.rows.busy.get()], [...screen.local.sending]]).toEqual([[[one.id, 1, "2"]], [], [], []]);
    expect(screen.forms.stand(one)).toEqual({ question: 2, answers: new Map([[1, { choice: "2" }]]) });
    // The row reads the form's next question (J251): the second, which takes several, and so has no button, its options listed in words.
    screen.draw();
    expect([drawnActions(screen, one.id), drawnRow(screen, one.id).actions.step, drawnRow(screen, one.id).row.line]).toEqual([[], 2, "Which tools go in the crate?"]);
    // A press made for the first question again, as one on its row as drawn before, chooses in its place: the form opens with the last.
    screen.pass(5_000);
    expect(screen.rows.choose(one.id, 1, "3", CLICK)).toBe(true);
    expect([screen.forms.stand(one)?.answers.get(1), screen.calls]).toEqual([{ choice: "3" }, []]);
  });

  it("isTakenOnlyWhereAnAnswersPressWouldBe", () => {
    const one = form(), screen = new Screen([one, second]);
    // A row that has only just come to its place takes no press, a button's or a key's: nothing is kept, and the form is not opened.
    expect([screen.rows.waits(one.id), screen.rows.choose(one.id, 1, "2", CLICK), screen.chosen]).toEqual([true, false, []]);
    screen.pass(LIST_SETTLE_MS);
    screen.hover(one.id);
    // The later click of a double click is none of his, and a swipe never chooses.
    expect([screen.rows.choose(one.id, 1, "2", { by: "button", clicks: 2 }), screen.rows.choose(one.id, 1, "2", { by: "swipe", clicks: 1 }), screen.chosen]).toEqual([false, false, []]);
    // Nor a row that is not drawn.
    expect([screen.rows.choose("qna:000000000000", 1, "2", CLICK), screen.chosen]).toEqual([false, []]);
    expect([screen.rows.choose(one.id, 1, "2", CLICK), screen.chosen.length]).toEqual([true, 1]);
  });

  it("aKeyOnTheSelectedRowChoosesAsItsButtonDoesAndOnlySelectsWhereItIsNotTaken", () => {
    const one = form(), held = settled([one, second]);
    held.selection.selected.set(one.id);
    // While a write of the row's is under way, as Chat's opening of a chat, the key selects, and keeps nothing.
    held.rows.run(one.id, CLICK, () => new Promise(() => undefined));
    expect([[...held.rows.busy.get()], held.key({ type: "choose", index: 1 }), held.chosen]).toEqual([[one.id], { type: "select", id: one.id }, []]);
    // And on a row just drawn anew for another version of its form, until its settle time has passed.
    const changed = settled([one, second]);
    changed.selection.selected.set(one.id);
    changed.take([{ ...one, rev: one.rev + 1, asker: { ...one.asker, title: "another-title" }, display_digest: "b".repeat(64) }, second]);
    expect([changed.key({ type: "choose", index: 1 }), changed.chosen]).toEqual([{ type: "select", id: one.id }, []]);
    const screen = settled([one, second]);
    screen.selection.selected.set(one.id);
    expect(screen.key({ type: "choose", index: 1 })).toEqual({ type: "choose", id: one.id, question: 1, key: "2" });
    expect([screen.chosen, screen.calls, screen.forms.stand(one)?.question]).toEqual([[[one.id, 1, "2"]], [], 2]);
    // A digit that names no option of the question opens the form, with nothing kept; Y and N are no keys of a poll.
    expect([screen.key({ type: "choose", index: 7 }), screen.key({ type: "yes" }), screen.chosen.length]).toEqual([{ type: "open", id: one.id }, { type: "open", id: one.id }, 1]);
    // On a row whose focus is elsewhere the key selects the row, as an answer's does.
    const away = settled([one, second]);
    away.selection.selected.set(one.id);
    expect([away.rows.key({ type: "choose", index: 0 }, away.selection, { model: away.list, openGroups: away.open, local: away.local, focused: () => null, inView: () => true }), away.chosen])
      .toEqual([{ type: "select", id: one.id }, []]);
  });
});

// J251 (John, 2026-12-21: "Once I click to select something for question one, the inbox item should actually update to
// show question two of four with the buttons for those questions"): the row reads the page's draft, and moves to the
// next question where it stands at his answer, on the row or on the form's screen. Its new buttons take no press for
// the list's rest time, whatever made the move, so that the second click of a double click answers nothing of the
// question that came; and a press on the last question without an answer is the form's one write (J255: "Click Send
// should send"), which that hold keeps from the second click of a double click on the question before.
describe("the row of a form answered whole follows the form (J251)", () => {
  // The four-question form, as the list's top row over a poll.
  const form = (): Item => fourQuestionForm("event", { since: "2026-11-07T22:19:00.000Z" });
  const titles = (screen: Screen, id: string): unknown[] => drawnActions(screen, id).map((action) => (action.type === "answer" ? [action.title, action.question, ...(action.whole === true ? ["whole"] : [])] : action.type));

  it("aPressMovesTheRowToTheNextQuestionWhoseButtonsTakeNoPressForTheRestTime", () => {
    const one = form(), screen = settled([one, second]);
    expect(titles(screen, one.id)).toEqual([["Moss green", 1], ["Barn red", 1], ["Slate grey", 1]]);
    expect(screen.rows.choose(one.id, 1, "2", CLICK)).toBe(true);
    // The drawing his press brings: the row stands where it stood, at the second question, with that question's buttons, and no row of what was.
    // It is held to no box of the question before: it takes the height of what it reads now.
    screen.draw();
    expect([titles(screen, one.id), drawnRow(screen, one.id).row.marks[0], drawnKeys(screen), drawnRow(screen, one.id).held])
      .toEqual([[["Shelf 1", 2], ["Shelf 2", 2], ["Shelf 3", 2], ["Shelf 4", 2], "more"], { kind: "step", text: "Question 2 of 4" }, [one.id, SECOND], false]);
    const refused = screen.rows.still.refused.get();
    // The second click of a double click, inside the settle time: its buttons are drawn waiting, and it keeps nothing.
    expect([screen.rows.waits(one.id), screen.rows.choose(one.id, 2, "1", { by: "button", clicks: 2 })]).toEqual([true, false]);
    // Past the settle time, inside the rest time, though the pointer has moved over the row: refused as the list's moving, each press.
    screen.pass(LIST_SETTLE_MS);
    screen.hover(one.id);
    expect([screen.rows.waits(one.id), screen.rows.choose(one.id, 2, "1", CLICK), screen.rows.choose(one.id, 2, "1", CLICK)]).toEqual([false, false, false]);
    expect(screen.rows.still.refused.get() - refused).toBe(2);
    // A key on the selected row only selects it meanwhile.
    screen.selection.selected.set(one.id);
    expect(screen.key({ type: "choose", index: 0 })).toEqual({ type: "select", id: one.id });
    screen.pass(REST_MS - LIST_SETTLE_MS - 1);
    expect(screen.rows.choose(one.id, 2, "1", CLICK)).toBe(false);
    expect([screen.forms.stand(one)?.answers.size, screen.chosen.length, screen.calls]).toEqual([1, 1, []]);
    // Once the rest time has passed, a press is taken.
    screen.pass(1);
    expect(screen.rows.choose(one.id, 2, "1", CLICK)).toBe(true);
    expect(screen.forms.next(one)).toBe(3);
  });

  it("anAnswerGivenOnTheFormsScreenMovesTheRowTheSameWayAndHoldsItsButtonsAlike", () => {
    const one = form(), screen = settled([one, second]);
    screen.forms.choose(one, 1, "1");
    screen.draw();
    screen.pass(REST_MS);
    // The form's screen beside the list keeps his answers to the second and third questions (FormAnswers.answer, as its model does).
    expect(screen.forms.answer(one, 2, { choice: "4" })).toBe(true);
    screen.draw();
    expect([titles(screen, one.id), drawnRow(screen, one.id).actions.step]).toEqual([[], 3]);
    expect(screen.forms.answer(one, 3, { choices: ["2"] })).toBe(true);
    screen.draw();
    // The last without an answer: its buttons send the form (J255).
    expect(titles(screen, one.id)).toEqual([["Moss green", 4, "whole"], ["Barn red", 4, "whole"], ["Slate grey", 4, "whole"]]);
    // The new buttons take no press for the rest time, though no press on the row moved it.
    const [, barn] = drawnActions(screen, one.id);
    if (barn === undefined) throw new Error("no second option");
    screen.pass(LIST_SETTLE_MS);
    screen.hover(one.id);
    expect([screen.rows.act(one.id, barn, CLICK), screen.calls]).toEqual([true, []]);
    screen.pass(REST_MS - LIST_SETTLE_MS);
    expect([screen.rows.act(one.id, barn, CLICK), screen.calls.map((call) => [call.op, call.path])]).toEqual([true, [["submit", "screen"]]]);
  });

  // The form as hera serves it once its first question was answered at the terminal: at its second step, under another digest.
  const atHerSecondStep = (one: Item): Item => {
    const was = one.form as Form, questions = (was.questions ?? []).map((question, at) => ({ ...question, done: at === 0 }));
    return { ...one, rev: one.rev + 1, ask: "Which shelf takes the jars?", options: questions[1]?.options ?? [], display_digest: "c".repeat(64), form: { ...was, step: 2, questions } };
  };

  it("aStepThatHeraMovedStartsTheRowFromHerStepAsANewRowAtTheListsEndWhereItReadsOtherwise", () => {
    const one = form(), screen = settled([one, second]);
    // He answered the first two questions on the page: the row reads the third.
    expect([screen.rows.choose(one.id, 1, "2", CLICK), screen.forms.answer(one, 2, { choice: "1" })]).toEqual([true, true]);
    screen.draw();
    expect(drawnRow(screen, one.id).actions.step).toBe(3);
    // He answered the first question at the terminal too. What he answered on the page went with the form it was of, and the row would read
    // hera's step, the second question, which is not what it read: its row of what was stands where it stood, and the form's new row, from her
    // step, is at the list's end.
    const moved = atHerSecondStep(one);
    screen.take([moved, second]);
    expect(drawnKeys(screen)).toEqual([expect.stringMatching(/^was:/), SECOND, one.id]);
    expect([drawnRow(screen, one.id).actions.step, drawnRow(screen, one.id).row.marks[0], screen.forms.stand(moved)?.answers.size]).toEqual([2, { kind: "step", text: "Question 2 of 4" }, 0]);
  });

  it("aStepThatHeraMovedToTheQuestionTheRowReadsLeavesTheRowWhereItStands", () => {
    const one = form(), screen = settled([one, second]);
    expect(screen.rows.choose(one.id, 1, "2", CLICK)).toBe(true);
    screen.draw();
    // hera's step is the question the row read: it reads and offers what it did, and stands where it stood, no row of what was beside it.
    const moved = atHerSecondStep(one);
    screen.take([moved, second]);
    expect([drawnKeys(screen), drawnRow(screen, one.id).actions.step, drawnRow(screen, one.id).item.rev, screen.forms.stand(moved)?.answers.size]).toEqual([[one.id, SECOND], 2, moved.rev, 0]);
  });

  // The coordinator's ruling of 2026-12-21 on the review of CC-225 (P1), on inbox-ext's probe: only an answer of his own, on the row or on the
  // form's screen in this page, moves the row where it stands. A draft that the page lets go of, with the form hera changed, is her change.
  it("aDraftThePageLetsGoWithTheFormHeraChangedLeavesTheRowInertWhereItStoodAndTheNewRowLast", () => {
    const one = form(), screen = settled([one, second]);
    expect(screen.rows.choose(one.id, 1, "2", CLICK)).toBe(true);
    screen.draw();
    screen.pass(REST_MS);
    expect([drawnKeys(screen), drawnRow(screen, one.id).actions.step, titles(screen, one.id).length]).toEqual([[one.id, SECOND], 2, 5]);
    // hera serves the item anew, at a later revision under another digest, the words of its third question changed: the form he answered is
    // no more, and the page lets his answer go with it.
    const was = one.form as Form, questions = (was.questions ?? []).map((question, at) => (at === 2 ? { ...question, ask: "Which shelf takes the jam?" } : question));
    const changed: Item = { ...one, rev: one.rev + 1, display_digest: "d".repeat(64), form: { ...was, questions } };
    screen.take([changed, second]);
    // The row stands where it stood, inert, as it was: the second question and its five controls. The form's row is at the list's end, from
    // its first question, and nothing of his answer is kept.
    const keys = drawnKeys(screen), old = drawnRows(screen)[0];
    expect(keys).toEqual([expect.stringMatching(/^was:/), SECOND, one.id]);
    expect(old?.type === "was" ? [old.stale, old.itemId, old.row.marks[0], old.actions.options.length] : old?.type).toEqual(["changed", one.id, { kind: "step", text: "Question 2 of 4" }, 5]);
    expect([drawnRow(screen, one.id).actions.step, titles(screen, one.id), screen.forms.stand(changed)?.answers.size]).toEqual([1, [["Moss green", 1], ["Barn red", 1], ["Slate grey", 1]], 0]);
  });

  // And an answer of his that comes with a change of hera's to the item, both between two drawings: the change is hers, and the row stands as it was.
  it("anAnswerOfHisThatComesWithHerasChangeOfTheItemLeavesTheRowAsItWasAndTheNewRowLast", () => {
    const one = form(), screen = settled([one, second]);
    expect(screen.rows.choose(one.id, 1, "2", CLICK)).toBe(true);
    screen.take([{ ...one, rev: one.rev + 1, marks: { ...one.marks, still_open: true } }, second]);
    const old = drawnRows(screen)[0];
    expect([drawnKeys(screen), old?.type === "was" ? old.row.marks[0] : old?.type]).toEqual([[expect.stringMatching(/^was:/), SECOND, one.id], { kind: "step", text: "Question 1 of 4" }]);
    expect(drawnRow(screen, one.id).actions.step).toBe(2);
  });

  // The coordinator's ruling of 2026-12-21 on the review of CC-225 (P2), on inbox-ext's probe: the hold of a step stands through the row's
  // absence from a drawing, and its coming back moves it no later. His filter of the notices alone takes the row out, and clearing it brings
  // the row back, each a fresh open of the list (J91), as the stream's screen makes it.
  const notices = { kinds: ["notice"], host: null, group: null, riskyOnly: false };
  const filtered = (screen: Screen, filter: typeof notices | null): void => {
    screen.rows.still.pressed(screen.now);
    screen.model.setFilter(filter);
    screen.list.reopen();
    screen.draw();
  };

  it("theHoldOfAStepStandsThroughTheRowsAbsenceFromADrawingAndItsComingBackMovesItNoLater", () => {
    const one = form(), screen = settled([one, second]);
    expect(screen.rows.choose(one.id, 1, "2", CLICK)).toBe(true);
    screen.draw();
    screen.pass(150);
    filtered(screen, notices);
    expect(drawnKeys(screen)).toEqual([]);
    screen.pass(100);
    filtered(screen, null);
    expect(drawnKeys(screen)).toEqual([one.id, SECOND]);
    // 560 ms after the step, the row past its settle time and the pointer moved over it: the hold stands, and the press is refused.
    screen.pass(310);
    screen.hover(one.id);
    expect([screen.rows.still.stepped(one.id, screen.now), screen.rows.waits(one.id), screen.rows.choose(one.id, 2, "1", CLICK)]).toEqual([true, false, false]);
    // 600 ms after it the hold has had its time, the row's coming back at 250 ms having moved it no later: the press is taken.
    screen.pass(REST_MS - 560);
    expect([screen.rows.still.stepped(one.id, screen.now), screen.rows.choose(one.id, 2, "1", CLICK)]).toEqual([false, true]);
  });

  it("theHoldOfAStepThatHasHadItsTimeWhileTheRowWasAwayHoldsNothingWhenItComesBack", () => {
    const one = form(), screen = settled([one, second]);
    expect(screen.rows.choose(one.id, 1, "2", CLICK)).toBe(true);
    screen.draw();
    screen.pass(150);
    filtered(screen, notices);
    screen.pass(REST_MS);
    expect(screen.rows.still.stepped(one.id, screen.now)).toBe(false);
    filtered(screen, null);
    // Back at 750 ms, the row waits its settle time, as one his own press brought, and then takes a press: no hold of the step is begun anew.
    expect([screen.rows.waits(one.id), screen.rows.still.stepped(one.id, screen.now)]).toEqual([true, false]);
    screen.pass(LIST_SETTLE_MS);
    screen.hover(one.id);
    expect(screen.rows.choose(one.id, 2, "1", CLICK)).toBe(true);
  });

  it("aDoubleClickOnTheQuestionBeforeTheLastSendsNothingAndTheLastsPressIsTheFormsOneWriteAndNeverASwipes", async () => {
    const one = form(), screen = settled([one, second]);
    // He has answered the first and the third questions on the form's screen: the row reads the second, the last but one without an answer.
    for (const [number, answer] of [[1, { choice: "2" }], [3, { choices: ["1", "3"] }]] as const) screen.forms.answer(one, number, answer);
    screen.draw();
    screen.pass(REST_MS);
    screen.hover(one.id);
    expect([drawnRow(screen, one.id).actions.step, titles(screen, one.id).slice(0, 2)]).toEqual([2, [["Shelf 1", 2], ["Shelf 2", 2]]]);
    // A double click on its second shelf. The first press keeps it, and the row reads the last question where the shelves stood, whose
    // buttons send the form (J255); the second press lands on one of them, and sends nothing.
    expect(screen.rows.choose(one.id, 2, "2", CLICK)).toBe(true);
    screen.draw();
    const [, barn] = drawnActions(screen, one.id);
    expect([barn, drawnRow(screen, one.id).row.marks[0]]).toEqual([
      { type: "answer", key: "2", title: "Barn red", label: "Barn red", recommended: false, question: 4, whole: true }, { kind: "step", text: "Question 4 of 4" }]);
    if (barn === undefined) throw new Error("no second option");
    expect([screen.rows.act(one.id, barn, { by: "button", clicks: 2 }), screen.calls, screen.forms.stand(one)?.answers.size]).toEqual([true, [], 3]);
    // Past the settle time, inside the rest time, the pointer moved over it: refused as the list's moving, and a key only selects the row.
    screen.pass(LIST_SETTLE_MS);
    screen.hover(one.id);
    const refused = screen.rows.still.refused.get();
    expect([screen.rows.act(one.id, barn, CLICK), screen.calls, screen.rows.still.refused.get() - refused]).toEqual([true, [], 1]);
    screen.selection.selected.set(one.id);
    expect([screen.key({ type: "choose", index: 1 }), screen.calls]).toEqual([{ type: "select", id: one.id }, []]);
    screen.pass(REST_MS - LIST_SETTLE_MS);
    // A swipe never sends it.
    expect([screen.rows.act(one.id, barn, { by: "swipe", clicks: 0 }), screen.calls]).toEqual([true, []]);
    // A press, once the rest time has passed: his choice is kept, and the form's one write is made at once on the version drawn, by the
    // screen's path, the row's controls waiting until it has its answer. Nothing is opened: the rows made it all (`act` is true).
    expect(screen.rows.act(one.id, barn, CLICK)).toBe(true);
    expect([screen.calls.map((call) => [call.op, call.id, call.path, call.item.form?.step]), [...screen.rows.busy.get()], screen.forms.stand(one)?.answers.get(4), screen.chosen.length])
      .toEqual([[["submit", one.id, "screen", 1]], [one.id], { choice: "2" }, 2]);
    // A second press while it is under way is no second write.
    expect([screen.rows.act(one.id, barn, CLICK), screen.calls.length]).toEqual([true, 1]);
    await screen.end();
    expect([...screen.rows.busy.get()]).toEqual([]);
  });

  it("aKeyOnTheLastQuestionSendsARoutineFormByTheKeyboardsPathAndOpensNothing", () => {
    const one = form(), screen = settled([one, second]);
    for (const [number, answer] of [[1, { choice: "2" }], [2, { choice: "3" }], [3, { choices: ["1", "3"] }]] as const) screen.forms.answer(one, number, answer);
    screen.draw();
    screen.pass(REST_MS);
    screen.selection.selected.set(one.id);
    // The key's choice is sent at once, and handed back as an answer made, which the screen opens nothing for.
    expect(screen.key({ type: "choose", index: 2 })).toEqual({ type: "answer", id: one.id, key: "3" });
    expect([screen.calls.map((call) => [call.op, call.path]), screen.forms.stand(one)?.answers.get(4), screen.chosen]).toEqual([[["submit", "keyboard"]], { choice: "3" },
      [[one.id, 4, "3"]]]);
  });
});

// The option buttons of the row of the item `id`, as the screen last drew it.
function drawnActions(screen: Screen, id: string): RowAction[] {
  return drawnRow(screen, id).actions.options;
}

// The rows the screen draws now, in order, at the list's own level.
function drawnRows(screen: Screen): ScreenRow[] {
  const drawn = streamScreen({ view: screen.model.view.get(), list: screen.list, local: screen.local, rowCopies: screen.rowCopies, openGroups: screen.open, synced: true, lastSyncedMs: T0,
    nowMs: screen.now, timeZone: LA });
  return drawn.sections.flatMap((section) => section.rows);
}

// The keys of the rows the screen draws now, in order: an item's row by its item's id, a row of what was by its own key.
function drawnKeys(screen: Screen): string[] {
  return drawnRows(screen).map((row) => (row.type === "item" ? row.itemId : row.key));
}

// The row of the item `id`, as the screen last drew it.
function drawnRow(screen: Screen, id: string): Extract<ScreenRow, { type: "item" }> {
  for (const row of drawnRows(screen)) if (row.type === "item" && row.itemId === id) return row;
  throw new Error("no row of " + id);
}
