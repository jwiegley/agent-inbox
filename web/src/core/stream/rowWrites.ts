// The writes a row of the stream starts without being opened (S5.6; the
// design, section 8): an answer by one of its buttons, by its menu, by a key
// or by a swipe, Mark read, Not a question, and a chat's Done for now by
// its button at the row's end (J253), its menu, a swipe or E. What each is
// made on, and whether it is made at all, is decided here, in plain code
// that a test drives with a flow of its own; the stream's screen draws,
// reads the page, and hands each press on (the screens' review, U4).
//
// What a press is made on (the design, 7.6 item 4): the version of the row as
// it is drawn, so that what is sent is the digest of the words John saw in
// the row, whatever the session holds by then. The screen's value gives each
// item's row the item it was drawn from (screen.ts), these rows are told of
// each drawing (drew), and a press is made on the item of the last one. The
// session's store is not asked: nothing here can reach it.
//
// The list draws each row from the newest version of its item, anew when
// that changed (stable.ts), so no version is kept from one press to the next:
// each press has copies of its own, which nothing keeps once the flow has
// the version. A screen that kept them would hold a Positron row's fetched
// title, ask and options through the cover and its purge (C1.6; the
// screens' review, U5 and U16). The items of the last drawing are held, as
// the drawing itself is, until the next: the purge empties the session's
// copies, the screen draws again, and the withheld forms take their place.
//
// A press on a form's option (J239) writes nothing to hera: the option is
// kept as the answer of the form's question, by the form as its row is
// drawn, where the press is taken as an answer's would be, and the screen
// then opens the form (choose). The row then reads the form's next question
// (J251). There is no review and no Submit (J255): a press on an option of
// the question whose answer sends the form (item/wholeForm.ts, `completes`)
// keeps it, and is at once the form's one write, of every answer he gave,
// made on the form as its row is drawn, as that answer on the form's screen
// makes it (send); nothing is opened.
//
// A chat's Done for now is made on the chat as its row is drawn too, and
// sends no digest: the chat's own item is no version John answers, and the
// flow is handed the item itself, by which it words the strip's line and
// withholds a Positron chat's title in it (C3.4; answerFlow.ts). And so is
// Flag, on any item, which is of its session and of no version (J272).
//
// Whether a press is taken: the list's stillness says (stillness.ts), asked
// at the press whatever the drawing shows; and a row whose write is under
// way starts no other.
import type { KeyAction } from "../app/keyMap";
import type { WriteOp } from "../item/answerFlow";
import { ItemCopies } from "../item/copies";
import type { Shown } from "../item/copies";
import type { AnswerPath } from "../net/endpoints";
import { Cell } from "../observe";
import { isChatId } from "../wire/item";
import type { Item } from "../wire/item";
import { offeredWrites, rowButtons } from "./rowActions";
import type { RowAction } from "./rowActions";
import type { ScreenRow, StreamScreenModel } from "./screen";
import type { StreamKeyEffect, StreamKeyParams, StreamSelection } from "./selection";
import { blocksOf, placesIn, placesOf, RowStillness } from "./stillness";
import type { RowPress } from "./stillness";

// The version of a row drawn from `item`, for one press: a copy of its own,
// made by copies that are not kept.
export function rowVersion(item: Item): Shown<Item> {
  return new ItemCopies().show(item);
}

// Where a row's writes go: the flow of the pairing in force, each on the
// version it is handed; a chat's Done for now is handed none, and carries
// the chat itself. An answer by a swipe is the session's own, which logs it
// for the rule that turns the full swipe off. And where a form's choice is
// kept (J239): the session's answers of its forms, by the form as its row is
// drawn; nothing of it goes to the flow. And where a form's write goes at his answer on the row that sends it (J255,
// J258): the session's one write of the form's answers, which reads them from what he answered at the
// press, by `path`, as that answer on the form's screen makes it.
export interface RowFlow {
  answer: (shown: Shown<Item>, key: string, path: AnswerPath) => Promise<unknown>;
  choose: (item: Item, question: number, key: string) => boolean;
  submit: (shown: Shown<Item>, path: "screen" | "keyboard") => Promise<unknown>;
  swipeAnswer: (shown: Shown<Item>, key: string, full: boolean) => Promise<unknown>;
  write: (op: WriteOp, shown: Shown<Item> | null) => Promise<unknown>;
}

// An item's row as last drawn: the item it was drawn from, and whether it stands in its unreachable host's group.
interface DrawnRow { item: Item; grouped: boolean }

export class RowWrites {
  // Since when each row has stood at its place and shown its version, by which its writes wait.
  readonly still = new RowStillness();
  // The ids of the items a write of whose row is under way.
  readonly busy = new Cell<ReadonlySet<string>>(new Set<string>());
  readonly #flow: RowFlow;
  readonly #now: () => number;
  // The rows of the last drawing, by their items' ids.
  #rows: ReadonlyMap<string, DrawnRow> = new Map<string, DrawnRow>();

  // `now` is the page's clock, in milliseconds since 1970.
  constructor(flow: RowFlow, now: () => number) {
    this.#flow = flow;
    this.#now = now;
  }

  // The screen drew `screen`: the item each row was drawn from is kept for
  // the presses that follow, and the list's stillness is told which place
  // each row stands at, how many places the list has in all, by `movesOf`
  // (the stable list's nthOf) how many shapes the row has been drawn in,
  // which writes it offers, and which blocks it is drawn of, its option
  // buttons among them: the actions the list drew the row with (the row's
  // `actions`), by which the screen makes the row's controls too (the row's
  // `rowControls`). The screen calls it in the drawing itself, so that no
  // drawing has a live control on a row these have not judged.
  drew(screen: StreamScreenModel, movesOf: (id: string) => number): void {
    const rows = new Map<string, DrawnRow>();
    const walk = (drawn: readonly ScreenRow[]): void => {
      for (const row of drawn) {
        if (row.type === "item") rows.set(row.itemId, { item: row.item, grouped: row.grouped });
        else if (row.type === "group") walk(row.rows);
      }
    };
    for (const section of screen.sections) walk(section.rows);
    this.#rows = rows;
    this.still.note(placesOf(screen, movesOf, (row) => offeredWrites(row.actions), (row) => blocksOf(row, rowButtons(row.actions).options)), this.#now(), placesIn(screen));
  }

  // The item the row of `id` was last drawn from; null for an item with no
  // row in the last drawing, as one in a group that is shut, and one whose
  // row is kept after it left.
  item(id: string): Item | null {
    return this.#rows.get(id)?.item ?? null;
  }

  // Whether the row of the item `id` was last drawn in its unreachable host's group.
  grouped(id: string): boolean {
    return this.#rows.get(id)?.grouped === true;
  }

  // Whether the controls of the row of the item `id` that start a write
  // wait, and are drawn so: a write of the row's is under way, the row has
  // just come to its place, its writes have just grown where it stands, or
  // it was just drawn anew for a changed version.
  waits(id: string): boolean {
    return this.busy.get().has(id) || this.still.waiting(id, this.#now());
  }

  // Whether those controls wait for the list's settle time alone, with no
  // write of the row under way: they take no press, and are drawn as ready,
  // so that a row which came to its place dims nothing (John's word of
  // 2026-12-02; ui/look/Button.tsx).
  settles(id: string): boolean {
    return !this.busy.get().has(id) && this.still.waiting(id, this.#now());
  }

  // An action of the row of the item `id`, by one of its buttons, by its
  // menu, by a button a swipe left or by a full swipe's release: an answer,
  // Mark read, Not a question and a chat's Done for now are done here,
  // where `press` is taken. False for any other action, which starts no
  // such write and is the screen's own to do. An answer is never sent as a
  // tap's when it came from a swipe: that is the session's swipe answer
  // (swipeAnswer). Nor is a form's option sent (J239): it is no answer,
  // nothing is done with it here, and the screen hands its press to `choose`;
  // but one of the question whose answer sends the form sends it whole
  // (J255; `send`), here, and opens nothing.
  act(id: string, action: RowAction, press: RowPress): boolean {
    switch (action.type) {
      case "answer":
        if (action.question !== undefined) {
          if (action.whole !== true) return false;
          this.send(id, action.question, action.key, press);
          return true;
        }
        if (press.by !== "swipe") this.answer(id, action.key, press);
        return true;
      case "read":
        this.write(id, { type: "read" }, press);
        return true;
      case "notAQuestion":
        this.write(id, { type: "noise" }, press);
        return true;
      case "doneForNow":
        this.done(id, press);
        return true;
      case "flag":
        this.flag(id, press);
        return true;
      default:
        return false;
    }
  }

  // An answer of the option `key` from the row of the item `id`, on the
  // version drawn: by the keyboard's path for a key, and by the screen's for
  // a button or the menu.
  answer(id: string, key: string, press: RowPress): void {
    const shown = this.#taken(id, press);
    if (shown !== null) this.#during(id, () => this.#flow.answer(shown, key, press.by === "key" ? "keyboard" : "screen"));
  }

  // A press on the button of the option `key` of a form's row (J239), the
  // form being the item `id` and `question` the number of its question that
  // the row reads; or the option's key on the selected row. Where `press` is
  // taken, as an answer's is, the option is kept as that question's answer,
  // by the form as its row is drawn, and nothing is sent: true, and the
  // screen then opens the form, which asks its next question. It is true
  // too where the form kept nothing of it, as one that hera serves otherwise
  // by now: he pressed to open the form, and its screen says what it asks.
  // False where the press is not taken, by a swipe among them, and nothing
  // is done.
  choose(id: string, question: number, key: string, press: RowPress): boolean {
    const shown = press.by === "swipe" ? null : this.#taken(id, press);
    if (shown === null) return false;
    this.#flow.choose(shown.item, question, key);
    return true;
  }

  // A press on the button of the option `key` of a form's row whose question, `question`, is the one whose answer sends
  // the form (J255, J258; `FormAnswers.completes`), the form being the item `id`; or the option's key on the selected
  // row. Where `press` is taken, as an answer's is, the option is kept as that question's answer, by the form as its row is drawn,
  // and the form's one write is made at once, of every answer he gave, on the version drawn, by the keyboard's path for
  // a key and the screen's for a button or the menu, its row's controls waiting until it has its answer: true, and
  // nothing is opened. Where the form kept nothing of it, as one that hera serves otherwise by now, nothing is sent.
  // False where the press is not taken, by a swipe among them, which never sends a form, and nothing is done.
  send(id: string, question: number, key: string, press: RowPress): boolean {
    const shown = press.by === "swipe" ? null : this.#taken(id, press);
    if (shown === null) return false;
    if (this.#flow.choose(shown.item, question, key)) this.#during(id, () => this.#flow.submit(shown, press.by === "key" ? "keyboard" : "screen"));
    return true;
  }

  // An answer by a swipe on the row (S5.6), on the version drawn: by a full
  // swipe, whose release is no click, or by a tap on a button a swipe left,
  // whose click's count is `clicks`.
  swipeAnswer(id: string, key: string, full: boolean, clicks: number): void {
    const shown = this.#taken(id, { by: "swipe", clicks });
    if (shown !== null) this.#during(id, () => this.#flow.swipeAnswer(shown, key, full));
  }

  // Mark read, and Not a question, on the version drawn.
  write(id: string, op: { type: "read" } | { type: "noise" }, press: RowPress): void {
    const shown = this.#taken(id, press);
    if (shown !== null) this.#during(id, () => this.#flow.write(op, shown));
  }

  // Done for now on the row of the chat `id` (C3.4): the chat is left as its
  // row is drawn, under the hold. Nothing for a row whose item is no chat
  // by its id, of which hera takes no Done for now.
  done(id: string, press: RowPress): void {
    const shown = this.#taken(id, press);
    if (shown !== null && isChatId(shown.item.id)) this.#during(id, () => this.#flow.write({ type: "done", chat: shown.item }, null));
  }

  // Flag on the row of the item `id` (J272): the session that asks it is
  // flagged, under the hold, on the item as its row is drawn.
  flag(id: string, press: RowPress): void {
    const shown = this.#taken(id, press);
    if (shown !== null) this.#during(id, () => this.#flow.write({ type: "flag", item: shown.item }, null));
  }

  // Any other write the row of the item `id` starts, as Chat's opening of a
  // chat: `write` is run where `press` is taken, and the row's controls wait
  // until it has ended.
  run(id: string, press: RowPress, write: () => Promise<unknown>): void {
    if (this.#taken(id, press) !== null) this.#during(id, write);
  }

  // What `action` of the key map comes to on the stream (selection.ts), with
  // the rows as last drawn: an answer, a Mark read, a chat's Done for now and
  // a Flag are done here, on the version drawn, and every effect is handed back, since selecting a row,
  // opening an item and the undo are the screen's. `p` is what the screen
  // reads for the key: the model, the groups that are open, the device's
  // marks, and where the focus and the selected row are on the page. A row
  // whose writes have just grown where it stands is to a key as one just
  // drawn anew for a changed version: the key only selects it. So is every
  // row while the list that came by no press of his holds (the stillness's `holds`),
  // and the row of a form that has just come to another of its steps (`stepped`; J251).
  // A form's choice (J239) is kept here, where the key is taken, and handed
  // back for the screen to open the form; where it is not taken, the key
  // only selects the row. A choice that sends the form (J255; the effect's
  // `sends`) is sent here, and handed back as an answer made, which opens
  // nothing.
  key(action: KeyAction, selection: StreamSelection, p: Omit<StreamKeyParams, "item" | "unreachable" | "changed">): StreamKeyEffect {
    const now = this.#now();
    const effect = selection.effect(action, {
      model: p.model, openGroups: p.openGroups, local: p.local, focused: p.focused, inView: p.inView,
      item: (id) => this.item(id), unreachable: (id) => this.grouped(id),
      changed: (id) => this.still.changed(id, now) || this.still.grew(id, now) || this.still.holds(now) || this.still.stepped(id, now),
    });
    if (effect?.type === "answer") this.answer(effect.id, effect.key, { by: "key" });
    else if (effect?.type === "choose" && effect.sends === true)
      return this.send(effect.id, effect.question, effect.key, { by: "key" }) ? { type: "answer", id: effect.id, key: effect.key } : { type: "select", id: effect.id };
    else if (effect?.type === "choose") return this.choose(effect.id, effect.question, effect.key, { by: "key" }) ? effect : { type: "select", id: effect.id };
    else if (effect?.type === "read") this.write(effect.id, { type: "read" }, { by: "key" });
    else if (effect?.type === "done") this.done(effect.id, { by: "key" });
    else if (effect?.type === "flag") this.flag(effect.id, { by: "key" });
    return effect;
  }

  // The version a write of the row of the item `id` is made on, where
  // `press` may start one now: the row is drawn, no write of it is under
  // way, and the list's stillness takes the press. null otherwise.
  #taken(id: string, press: RowPress): Shown<Item> | null {
    const row = this.#rows.get(id);
    if (row === undefined || this.busy.get().has(id) || !this.still.takes(id, press, this.#now())) return null;
    return rowVersion(row.item);
  }

  // A write the row of `id` starts: the row's controls wait from the press,
  // before anything is asked of the flow, until the write has its answer.
  #during(id: string, write: () => Promise<unknown>): void {
    this.busy.set(new Set([...this.busy.get(), id]));
    const ended = (): void => this.busy.set(new Set([...this.busy.get()].filter((one) => one !== id)));
    void (async () => {
      try {
        await write();
      } finally {
        ended();
      }
    })();
  }
}
