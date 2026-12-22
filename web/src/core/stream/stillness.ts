// The stillness of the stream's list (S5.7, read for the pointer the design
// adds in section 8; the screens' review, U13): a control of a row that
// starts a write takes nothing for a settle time after the row came to the
// place it stands at, so that a second press, aimed at the row that stood
// there a moment before, answers no other question.
//
// A row leaves the list at John's own tap (the `sending` mark), and at once
// when it is resolved elsewhere with no finger down; the rows below come up,
// and the next row's buttons stand where the pressed one's did. The screen
// tells this record, in each drawing, which place each item's row holds
// (placesOf); the record keeps since when; and for LIST_SETTLE_MS from then
// the row's controls that start a write are drawn waiting (waiting) and a
// press on one is not taken (takes). Opening a row, its menu and Copy id
// start no write and are never held.
//
// One of the row's own buttons stands at the same spot on every row, and
// shows under a pointer that hovers (the screens' review, U1). So a click by
// a pointer on one acts at once only if, besides, the pointer has really
// moved over that row since the row came to its place (pointer): a row that
// slid under a pointer at rest takes no click for REST_MS from its coming,
// and after that takes one with no move (John's word of 2026-12-02, for what
// a measurement found: such a click was refused for ever, and said nothing).
//
// That is the rule for a row another hand brought there: hera's word that
// an item was answered elsewhere or superseded, an arrival that moves rows,
// a host lost, and the list's first drawing. A row that came to its place
// because John's own press took a row out of the list, his answer, his Mark
// read or his Drop, in the list or on the item's screen beside it, is held
// by its settle time alone (the coordinator's ruling of the same day): he
// works down the list answering row after row with a still hand, some 400
// to 500 ms apart, and expects the list to close up under his pointer. Such
// a row takes his click from the settle time's end, with no move, and
// whatever the click's count: a browser counts presses at one place inside
// its double-click interval as one run of clicks, so his second answer, and
// every one after it, comes as a later click. The hurried second click of a
// real double click falls inside the settle time, which holds it. The screen
// says which rows a write of his holds (`marked`), and a drawing in which
// every row that left is one of those, and nothing else moved, is his.
//
// A press on a row's own button that is refused by the pointer's rest, or
// as a later click of a double click, on a row that has stood its settle
// time, is counted (`refused`), for the screen to say that the list moved,
// and the row takes the next press on it whenever that comes and whatever
// its count: it is his answer to what the screen said. A press by the
// keyboard on the button that has the focus needs no move, nor does the
// row's menu, which John opened on that row, nor a swipe. Nor does a tap: a
// finger that comes down on a row is a pointer moved onto it (touched), and
// only the row's wait holds it.
//
// And a row can come under a pointer at rest while its place in the list is
// what it was (the coordinator's ruling Q8b, for what the closing end-to-end
// pass of W2 found). Where the list is longer than its scroller and scrolled
// to its end, a row that leaves takes its height out of the list, the browser
// brings the scroller back by it, and the rows above stand lower by a row:
// the row above the one John answered, its own button where the pressed one
// stood. So whenever a row of the drawing before is gone from a drawing,
// whatever took it, John's own write, hera's word, the filter, a group shut
// or a kept row's end, every row that stays is held as one that has just come
// to its place: its controls that start a write wait for LIST_SETTLE_MS, and
// a button takes the click of a pointer at rest only once REST_MS have
// passed, or the pointer has moved over the row again. A row that comes
// holds only the rows whose places it moves.
//
// A swipe is judged twice (the coordinator's ruling Q26): at its release, as
// every press is (takes), and by when it began, since a finger's aim is
// fixed as it comes down. A touch that came down while the row's writes
// waited commits nothing however long it is then held (swipeSession.ts).
//
// A key on the selected row is not held by a row's place: the selection is
// its item's, wherever the row stands, and is cleared when the row leaves
// (selection.ts).
//
// And a row is drawn from the newest version of its item, anew when hera
// served it with another digest (stable.ts): a form's next step comes under
// the same id and the same keys (the screens' review, U2 and U17). For
// CHANGED_SETTLE_MS after such a change every way to a write of that row is
// withheld, a key among them, by time alone: no move of the pointer and no
// new selection releases it, since either may be under way when the words
// change. The row draws the new words and its controls waiting, in their
// places, so that nothing moves under the pointer when the wait ends. Its
// open menu is shut (menuStands) and the key selection dropped
// (selection.ts). A change with the same digest, and a change of place
// alone, hold nothing under this rule.
//
// And a row's writes can grow where it stands, under the same digest: a
// routine Positron item's row is drawn withheld, with Open and no answer,
// and when its text arrives its answers come, under its lines since J82 (the
// screens' fix wave, slice T). The screen tells this record which writes
// each row offers (placesOf), and a row that offers one it did not offer at
// the drawing before is held as a row that has just come to its place: its
// controls that start a write wait, and take nothing by a button, the menu
// or a swipe, for LIST_SETTLE_MS, and a button then, from a pointer at rest,
// only once REST_MS have passed or the pointer has moved over the row as it
// now is. A key on the selected row is held for
// the same time in this case, since the words it would answer are new. A row
// whose writes shrink, or stay as they were, holds nothing under this rule.
//
// And a row can move while every row keeps its place and none leaves (J82;
// the integration pass of the Inbox page's three sections). A question's
// options stand in the list's flow, as buttons under the row's lines, and a
// row is as tall as the blocks it is drawn of: its line, its marks and its
// options. A Positron row is drawn withheld, of its first line alone, and
// when its text arrives its line and its options come under it; an answer
// queued with no network takes a row's options away; a mark comes or goes.
// Each makes the row taller or shorter where it stands, and every row under
// it stands lower or higher by as much, under a pointer at rest, an option
// button of its own where another row's control stood a moment before; and
// where the list is scrolled to its end, a row that grew shorter lets the
// rows above it down, as a row that left does. The screen tells this record
// which blocks each row is drawn of (blocksOf), and whenever a row that
// stays is drawn of other blocks than in the drawing before, every row that
// stays is held as one that has just come to its place, that row among
// them: its controls that start a write wait for LIST_SETTLE_MS, and a
// button takes the click of a pointer at rest only once REST_MS have passed
// or the pointer has moved over the row again. A row whose words alone
// change is drawn of the same blocks,
// and holds nothing under this rule.
//
// And the whole list can come under a finger by no press of his (the browser
// run of 2026-12-03, and the lead's ruling of that day). In one column an
// item's screen stands in the list's place, and gives way to it by itself
// where hera's word, or a write made elsewhere on the page, ended the pass
// (until J223 also where a form's steps ended, 15 s after his last answer):
// the list is drawn where the item's options stood,
// with a row's answer where he last pressed, and a tap is a pointer moved
// onto its row (touched), which the settle time alone held. Measured on a
// phone: a tap 384 ms after the list's first frame answered a row he had
// not seen come. The screen says so of such a list (cameUnasked), and from
// the first drawing that has a row every row of it waits REST_MS, the time
// of a row that another hand brought under a pointer at rest, for a tap, a
// click, a swipe, the menu and a key alike; its controls are drawn waiting
// meanwhile, as they stand. A list that his own press brought, his Back, his
// answer to the last item of a pass, his Escape, keeps its settle time (J139).
// So is the list held that a sheet over it uncovers by hera's word: the
// review of the answers not sent closes itself once she has answered the
// Send of its last answer, and the rows stand where that Send was pressed.
// The hold then runs from the close, the rows being drawn already.
//
// And a finger's tap is held as a mouse at rest is, on a row that another
// hand has just moved (the lead's ruling of 2026-12-04, for what the rule's
// browser case read on a phone that night: a row came up 91 px under no
// finger as a row of what was left by itself above it, and took a tap from
// the settle time's end). A row that was drawn and that another hand
// brought to another place, or held by the going of a row above it, or
// whose answers came into it, takes no tap for REST_MS from then, as it
// takes no click of a pointer at rest: the tap is refused, the screen says
// that the list moved, and, unlike a mouse's, no tap is taken for that
// until the time has passed, since a second tap follows the first too soon
// to be an answer to what the screen said. A row his own press brought up
// keeps its settle time for a tap, whatever the press was (J139, and the
// lead's ruling of 2026-12-04: he chose 300 ms after his own act, and 600
// is for what moves by itself): his answer, his filter, set or cleared, a
// group he shuts or opens. The screen says so of a filter and of a group as
// he presses (pressed), since no write of his marks them; and so does a
// list he opens. A pointer at rest keeps what it had after a filter or a
// group: the rest time, or a move over the row.
//
// And the rows of what was leave by themselves (the screen's sweep; John's
// word of 2026-12-04, that the list keeps itself with no Refresh). Where a
// pointer rests on the list the screen lets go only of those wholly under
// it, so the row the pointer is on, and every row above the first that
// went, stands where it stood: the list keeps its extent meanwhile
// (ui/look/extent.ts), so not even a list scrolled to its end lets them
// down. Held like every row that stays when a row leaves, such a row took
// no press for its settle time: a mouse that moved onto a row and pressed
// at once let go of a row under it by that move, and the press, on a
// button that had not moved, answered nothing and said nothing (the
// browser run of 2026-12-04). The screen says that the drawing it asks for
// is such a sweep (swept), and in it a row that keeps its place keeps its
// time and the pointer's move over it; the rows that came up are held as
// ever, by another hand.
//
// And the row of a form answered whole follows the form, a question at a
// time (J251): at his answer, on the row or on the form's screen beside the
// list, it reads the next question he has not answered, where it stands, the
// new buttons where the old ones were. So the second click of a double
// click, or a tap that follows the first too soon, would answer the question
// that came, and on the form's last question without an answer that would
// send the form (J255). The screen
// tells this record which step each such row reads (placesOf, `step`), and a
// row whose step is another than at the drawing before takes no press for
// REST_MS from that drawing, whatever made the move, his own press among
// them, by a button, its menu, a swipe or a key: its controls are drawn
// waiting for the settle time, as a row that came to its place, and a press
// on one of its buttons after that, within the rest time, is refused as the
// list's moving, the screen saying so, each one (`stepped`). The hold is the
// item's, and stands through the row's absence from a drawing, a filter's, a
// group's that is shut, a scroll's or a sort's: the row that comes back takes
// no press until the time it would have, and its coming back moves that time
// no later. A hold that has had its time is let go, the row drawn or not.
//
// Time is the page's clock, handed in. Nothing here is drawn or timed: the
// screen draws again once a wait has had its time (waitsFor).
import { Cell } from "../observe";
import type { RowAction } from "./rowActions";
import type { ScreenRow, StreamScreenModel } from "./screen";

// How long a row's controls that start a write wait once the row has come to
// its place in the list: long enough that a second press, aimed at the row
// that stood there a moment before, finds no live control on the row that
// moved up, and short enough that John, who answers row after row from the
// list (J100, J101), is not kept waiting by it. A later click of a double
// click is refused by its count besides, whatever the system's interval, and
// a pointer at rest by its own rule and for its own time (pointer, REST_MS).
export const LIST_SETTLE_MS = 300;

// How long a row that another hand brought to its place takes no click from
// a pointer that has not moved over it since: the pointer at rest that the
// row slid under. Longer than the settle time, since the press it is for is
// not the second of a hurried pair but one aimed at a row that John did not
// see leave; past the usual interval of a double click, and about the time
// a hand takes to stop once the eye has seen the list move. The first
// drawing of the list is such a coming too: a page loaded under a pointer
// takes its first click once this has passed. A row that John's own press
// brought there waits its settle time and no longer.
export const REST_MS = 600;

// How long every way to a write of a row waits once the row was drawn anew
// for a version of its item with another digest: time for John to see that
// the words changed.
export const CHANGED_SETTLE_MS = 300;

// How a press that would start a write reached a row (S5.6; section 8).
//
// - button: one of the row's own buttons;
// - menu: an item of the row's menu;
// - swipe: a full swipe's release, or a tap on a button a swipe left;
// - key: a digit, Y, N or E on the selected row.
//
// `clicks` is the click's own count as the browser gives it (the event's
// `detail`): 0 for a press by the keyboard on the control that has the focus
// and for a swipe's release, 1 for a pointer's press, and more for the later
// clicks of a double click.
export type RowPress = { by: "button" | "menu" | "swipe"; clicks: number } | { by: "key" };

// An item's row, the place it is drawn at, how many times its version has
// moved, as the stable list counts the shapes its row has been drawn in
// (StableStream's nthOf), and the writes the row offers as it is
// drawn, each by its word (rowActions.ts, offeredWrites). And, where the
// list's rows are not all of one make, the blocks the row is drawn of
// (blocksOf); a list that names none, as History's, has rows of one height
// each, and holds nothing by them. And, for the row of a form answered whole,
// the step of the form that it reads (J251; rowActions.ts, `step`): where it
// moves, the row takes no press for REST_MS (`stepped`).
export interface PlacedRow { id: string; place: number; moves: number; writes: readonly string[]; blocks?: string; step?: number }

// The blocks a row of the stream is drawn of under its first line, as one
// word (Row.tsx): whether it has its line, whether it has the line of its
// marks, where the reason it is dimmed for stands too, and its option
// buttons, each by what it shows, `options` being what the row's actions
// offer as buttons (rowActions.ts, rowButtons). Two drawings of a row under
// one word are of one height, but for a line that wraps; under two words the
// row is taller or shorter by a block, and the rows under it have moved.
export function blocksOf(row: Extract<ScreenRow, { type: "item" }>, options: readonly RowAction[]): string {
  const shown = options.map((action) => (action.type === "answer" ? action.title : action.type));
  return JSON.stringify([row.row.line !== null, row.row.marks.length > 0 || row.row.dimmed !== null, shown]);
}

// A row's menu that stands open: its item's id, and how many times the row's
// version had moved when the menu was opened.
export interface OpenMenu { id: string; moves: number }

// Whether the menu `menu` still stands, given how many times its row's
// version has moved by now (RowStillness's movesOf), null for a row that is
// not drawn: not once the row is drawn for another version than the one the
// menu was opened on, whose entries would be the new version's under John's
// pointer; and not once its row is no longer drawn. A menu that stands no
// more is shut for good: were it only hidden, it would open again by itself,
// and take the focus, when the row came back.
export function menuStands(menu: OpenMenu, moves: number | null): boolean {
  return moves === menu.moves;
}

// The place of each item's row in `screen`, counted down the list as it is
// drawn: the filter's bar where there is one, then each section's rows, a group's
// row and, while it is open, each row inside it. A row kept after its item
// left and the outbox's row hold a place and are no item's. `movesOf` gives
// how many times an item's version has moved, `writesOf` the writes an
// item's row offers as it is drawn, and `drawnOf`, where it is given, the
// blocks the row is drawn of (blocksOf).
export function placesOf(
  screen: StreamScreenModel, movesOf: (id: string) => number, writesOf: (row: Extract<ScreenRow, { type: "item" }>) => readonly string[],
  drawnOf?: (row: Extract<ScreenRow, { type: "item" }>) => string,
): PlacedRow[] {
  const placed: PlacedRow[] = [];
  let place = screen.filterBar === null ? 0 : 1;
  const walk = (rows: readonly ScreenRow[]): void => {
    for (const row of rows) {
      if (row.type === "item") placed.push({ id: row.itemId, place, moves: movesOf(row.itemId), writes: writesOf(row), ...(drawnOf === undefined ? {} : { blocks: drawnOf(row) }),
        ...(row.actions.step === undefined ? {} : { step: row.actions.step }) });
      place += 1;
      if (row.type === "group") walk(row.rows);
    }
  };
  for (const section of screen.sections) walk(section.rows);
  return placed;
}

// How many places `screen` draws in all, counted as placesOf counts them: the
// filter's bar, every item's row, and every row that is no item's, a row kept
// after its item left, a group's and the outbox's. By it the stillness knows
// that the list has lost a row that was no item's, as when a kept row has
// faded and gone.
export function placesIn(screen: StreamScreenModel): number {
  let places = screen.filterBar === null ? 0 : 1;
  const walk = (rows: readonly ScreenRow[]): void => {
    for (const row of rows) {
      places += 1;
      if (row.type === "group") walk(row.rows);
    }
  };
  for (const section of screen.sections) walk(section.rows);
  return places;
}

// A row as last noted: its place, since when it holds it, whether it came
// there because a press of John's own took a row out of the list and nothing
// else moved (`his`), whether a pointer has moved over it since, whether a
// press on one of its buttons was refused since (`asked`), how many times its
// version has moved, and when it last
// did, null for a row whose version has not moved while it was drawn; the
// writes it offered, and when they last grew where it stood, null for a row
// whose writes have not grown while it was drawn; and the blocks it was
// drawn of, where the list names them.
//
// And `byOther`: the row stood in the drawing before, and came to stand as
// it does, at another place, held by another row's going or growing, or with
// more to press, by no press of John's, neither his answer nor a filter or a
// group of his (pressed): a finger's tap is held for the rest time on such a
// row, as a pointer at rest is.
//
// And, of the row of a form answered whole, the step it reads (`step`; J251).
interface Still { place: number; since: number; his: boolean; byOther: boolean; moved: boolean; asked: boolean; moves: number; changedAt: number | null; writes: ReadonlySet<string>; grewAt: number | null; blocks: string | undefined;
  step: number | undefined }

export class RowStillness {
  // Counts the presses on a row's own button that were refused though the
  // row had stood its settle time: by a pointer at rest on a row that had
  // just come under it, and as a later click of a double click. The screen
  // says so at each, since such a press is one John meant.
  readonly refused = new Cell<number>(0);
  // Each item's row as last noted, by the item's id.
  #rows: ReadonlyMap<string, Still> = new Map<string, Still>();
  // When the row of each item last came to another step of its form (J251), by the item's id, while that hold runs:
  // kept through the row's absence from a drawing, so that its coming back moves the hold no later and lets none of it
  // go; let go once the hold has had its time, so that it keeps no item for longer (the coordinator's ruling of
  // 2026-12-21 on the review of CC-225, P2).
  readonly #stepped = new Map<string, number>();
  // Where a pointer was last seen over the list; null before the first.
  #pointer: { x: number; y: number } | null = null;
  // How many places the list had at the last drawing that said so; null before the first.
  #places: number | null = null;
  // The items a write of John's own holds, as the screen last said (`marked`).
  #marked: ReadonlySet<string> = new Set<string>();
  // Whether the pointer last seen on the list was a finger or a pen (touched), and no mouse (pointer).
  #finger = false;
  // Whether the next drawing is the screen's sweep of rows of what was (swept).
  #swept = false;
  // When John last pressed what moves the list's rows without a write of his (pressed), until the next drawing; null otherwise.
  #pressedAt: number | null = null;
  // Since when the list that came by no press of his holds every row (cameUnasked): from its coming, and anew from the first drawing that has a row; null for a list that his own press brought, and once the hold has had its time.
  #unasked: number | null = null;

  // The list came to the front at `nowMs` by no press of John's on the
  // screen it stands in the place of: the item's screen gave way to it by
  // itself, said before the list's first drawing is noted; or a sheet over
  // the list closed itself by hera's word. Every row then waits REST_MS from
  // the first drawing that has one, and from `nowMs` where rows are drawn
  // already (holds).
  cameUnasked(nowMs: number): void {
    this.#unasked = nowMs;
  }

  // John pressed, at `nowMs`, what moves the list's rows with no write of
  // his: his filter, set or cleared, or a group's line, to shut it or to
  // open it. The rows that the next drawing brings to another place came by
  // his own press, and a tap on one is held for the settle time alone, as
  // on a row his answer brought up. Spent by that drawing, whatever it
  // holds, and worth nothing to a drawing that comes more than the settle
  // time after the press: such a press changed nothing, and that drawing is
  // another hand's.
  pressed(nowMs: number): void {
    this.#pressedAt = nowMs;
  }

  // The screen has let go of rows of what was, and asks for the drawing
  // that takes them out: in it a row that keeps its place has not moved, and
  // keeps its time and what a pointer did over it. Spent by that drawing, and
  // only where nothing else happened in it: no item's row left, none came,
  // and none was drawn of other blocks.
  swept(): void {
    this.#swept = true;
  }

  // Whether the list still holds every row at `nowMs` because it came by no
  // press of his: REST_MS from its first drawing with a row. A clock that
  // went back starts the time again, so that the hold never outlasts its length.
  holds(nowMs: number): boolean {
    if (this.#unasked === null) return false;
    if (nowMs < this.#unasked) this.#unasked = nowMs;
    if (nowMs - this.#unasked >= REST_MS) this.#unasked = null;
    return this.#unasked !== null;
  }

  // The items a write of this device's holds now, on its way or waiting in
  // the outbox (the device's marks, local.ts: `sending` and `queued`), whose
  // rows the list lets go of at John's press. The screen says so before it
  // notes a drawing, which is then known for his where it is.
  marked(ids: ReadonlySet<string>): void {
    this.#marked = ids;
  }

  // Notes the rows of a drawing made at `nowMs`. A row at the place it held
  // in the drawing before keeps its time; any other, one drawn for the first
  // time among them, holds its place from now, with no pointer yet moved
  // over it; so does a row that stands where it stood and offers a write it
  // did not offer in the drawing before, whose writes grew now; and a row
  // whose version has moved since the drawing before changed now. And where
  // the list has lost a row since the drawing before, every row that stays
  // holds its place from now, whatever place it kept: an item's row that is
  // drawn no more, or, by `places`, the count of the list's places
  // (placesIn), a row that was no item's, as a kept row that has gone. So
  // does it where a row that stays is drawn of other blocks than in the
  // drawing before, taller or shorter where it stands (blocksOf). A
  // clock that went back starts the times of a row that stays again, so that
  // no wait outlasts its length.
  //
  // And a row that holds its place from now is noted as brought there by
  // John's own press (`his`) where that is all the drawing did: every row
  // that left it is one a write of his holds (`marked`), the list lost no
  // other place, no row came, none was drawn of other blocks, and the row's
  // own writes did not grow. Anything else is another hand's.
  note(rows: readonly PlacedRow[], nowMs: number, places: number | null = null): void {
    // The first drawing with a row of a list that came by no press of his: its hold runs from now.
    if (this.#unasked !== null && this.#rows.size === 0 && rows.length > 0) this.#unasked = nowMs;
    const drawn = new Set(rows.map((row) => row.id));
    const gone = [...this.#rows.keys()].filter((id) => !drawn.has(id));
    const fewer = places !== null && this.#places !== null ? this.#places - places : null;
    const left = gone.length > 0 || (fewer !== null && fewer > 0);
    // A row drawn of other blocks where it stood.
    const resized = rows.some((row) => {
      const before = this.#rows.get(row.id);
      return before !== undefined && before.blocks !== row.blocks;
    });
    const came = rows.some((row) => !this.#rows.has(row.id));
    const johns = gone.length > 0 && gone.every((id) => this.#marked.has(id)) && (fewer === null || fewer === gone.length) && !came && !resized;
    // The screen's own sweep, and nothing besides: the rows over the first that went have not moved.
    const sweptOnly = this.#swept && gone.length === 0 && !came && !resized;
    this.#swept = false;
    // The drawing his own press of a filter or a group asked for (pressed).
    const own = this.#pressedAt !== null && nowMs >= this.#pressedAt && nowMs - this.#pressedAt <= LIST_SETTLE_MS;
    this.#pressedAt = null;
    this.#places = places;
    const next = new Map<string, Still>();
    for (const { id, place, moves, writes, blocks, step } of rows) {
      const before = this.#rows.get(id);
      const grew = before !== undefined && writes.some((write) => !before.writes.has(write));
      // The row of a form that came to another of its steps (J251), whatever made the move: it holds its place from now, and takes no press for REST_MS.
      const stepped = before !== undefined && before.step !== undefined && step !== undefined && before.step !== step;
      if (stepped) this.#stepped.set(id, nowMs);
      const stays = before !== undefined && before.place === place && !grew && (!left || sweptOnly) && !resized && !stepped;
      let changedAt = before?.changedAt ?? null;
      if (before !== undefined && before.moves !== moves) changedAt = nowMs;
      else if (changedAt !== null && changedAt > nowMs) changedAt = nowMs;
      let grewAt = before?.grewAt ?? null;
      if (grew || (grewAt !== null && grewAt > nowMs)) grewAt = nowMs;
      next.set(id, {
        place, since: stays && before.since <= nowMs ? before.since : nowMs, his: stays ? before.his : johns && !grew,
        byOther: stays ? before.byOther : before !== undefined && !((johns || own) && !grew), moved: stays && before.moved, asked: stays && before.asked, moves, changedAt,
        writes: new Set(writes), grewAt, blocks, step,
      });
    }
    this.#rows = next;
    // The hold of a step, drawn or not: let go once it has had its time; started again by a clock that went back, so that none outlasts its length.
    for (const [id, at] of [...this.#stepped]) {
      if (at > nowMs) this.#stepped.set(id, nowMs);
      else if (nowMs - at >= REST_MS) this.#stepped.delete(id);
    }
  }

  // A pointer was seen over the list, moving or coming down, at the point
  // `x`, `y` of the window, over the row of the item `id` or over none. It
  // has really moved when the point is another than the last it was seen at:
  // the move an engine makes up after the layout changed, to say what now
  // lies under a pointer at rest, is at the same point, and so is the second
  // press of a double click. The first sight of a pointer is no move.
  pointer(id: string | null, x: number, y: number): void {
    const last = this.#pointer;
    this.#pointer = { x, y };
    this.#finger = false;
    if (id === null || last === null || (last.x === x && last.y === y)) return;
    const row = this.#rows.get(id);
    if (row !== undefined) row.moved = true;
  }

  // A finger, or a pen, came down on the list at that point, over the row of
  // the item `id` or over none (J82: a tap answers from the list, by one of
  // a question's option buttons). A touch is no pointer at rest that a row
  // can slide under: its aim is fixed as it comes down (the ruling Q26), on
  // the row as it stands then. So it counts as a pointer moved onto that
  // row, though none was seen before and though it comes down where the
  // last one was. What holds a tap is the row's wait alone, as it holds
  // every press: a row that has just come to its place, or to a new version,
  // takes none for its settle time, and its buttons are drawn so.
  //
  // But not on a row that another hand has just moved (`byOther`): a finger
  // that comes down within REST_MS of that, at `nowMs`, has aimed at what
  // stood there before, and is no pointer moved onto the row as it now
  // stands. Its tap is refused as a click of a pointer at rest is (takes).
  touched(id: string | null, x: number, y: number, nowMs: number): void {
    this.#pointer = { x, y };
    this.#finger = true;
    const row = id === null ? undefined : this.#rows.get(id);
    if (row !== undefined && !(row.byOther && !(nowMs - row.since >= REST_MS))) row.moved = true;
  }

  // Whether the controls of the row of the item `id` that start a write wait
  // at `nowMs`, and are drawn so: the row has just come to its place, its
  // writes have just grown there, or it was just drawn anew for a changed
  // version. A row that was not in the last drawing waits: what is not drawn
  // takes nothing. And every row waits while the list that came by no press
  // of his holds (holds).
  waiting(id: string, nowMs: number): boolean {
    const row = this.#rows.get(id);
    return row === undefined || !(nowMs - row.since >= LIST_SETTLE_MS) || this.changed(id, nowMs) || this.holds(nowMs);
  }

  // Whether the row of the item `id` was drawn anew for a changed version
  // within the settle time before `nowMs`: its writes are then withheld from
  // every way to them, the keys among them.
  changed(id: string, nowMs: number): boolean {
    const at = this.#rows.get(id)?.changedAt ?? null;
    return at !== null && !(nowMs - at >= CHANGED_SETTLE_MS);
  }

  // Whether the writes of the row of the item `id` grew where it stood
  // within the settle time before `nowMs`: a key is then held as the row's
  // other ways to a write are, since the words it would answer are new.
  grew(id: string, nowMs: number): boolean {
    const at = this.#rows.get(id)?.grewAt ?? null;
    return at !== null && !(nowMs - at >= LIST_SETTLE_MS);
  }

  // Whether the row of the item `id` is the row of a form answered whole that came to another of its steps within
  // REST_MS before `nowMs` (J251), whether or not it has been drawn since: it takes no press meanwhile, by a button,
  // the menu, a swipe or a key.
  stepped(id: string, nowMs: number): boolean {
    const at = this.#stepped.get(id);
    return at !== undefined && !(nowMs - at >= REST_MS);
  }

  // How many times the version of the row of the item `id` had moved at the last drawing; null for a row that was not in it.
  movesOf(id: string): number | null {
    return this.#rows.get(id)?.moves ?? null;
  }

  // Whether `press` on the row of the item `id` may start a write at `nowMs`:
  // never on a row that was not in the last drawing, nor on one just drawn
  // anew for a changed version; a key, wherever the row stands, but not
  // while its writes have just grown, nor while the list that came by no
  // press of his holds; any other only once the row has stood
  // at its place, with the writes it offers, for the settle time, and never
  // as a later click of a double click, nor with a count that is no number;
  // and a pointer's click on one of the row's own buttons, on a row that
  // another hand brought to its place, only once the pointer has moved over
  // the row at that place, or the row has stood there for REST_MS. A row
  // that John's own press brought to its place takes a click on one of its
  // buttons from its settle time's end, with no move and whatever its count.
  //
  // It is asked once for a press, at the press, and a press on one of the
  // row's own buttons that it refuses on a row that has stood its settle
  // time is noted: `refused` counts it, and the row takes the next press on
  // it that is no key's, whatever that one's count and wherever the pointer
  // rests, unless the row has come to a place anew meanwhile. That one press
  // spends the note.
  //
  // But the row of a form that came to another of its steps (J251) takes no
  // press at all for REST_MS from then, whatever the press and whatever was
  // refused before: one on its own buttons past the settle time is counted
  // as refused, each one, and spends nothing (`stepped`).
  takes(id: string, press: RowPress, nowMs: number): boolean {
    const row = this.#rows.get(id);
    if (row === undefined || this.changed(id, nowMs)) return false;
    if (press.by === "key") return !this.grew(id, nowMs) && !this.holds(nowMs) && !this.stepped(id, nowMs);
    if (this.waiting(id, nowMs)) return false;
    if (this.stepped(id, nowMs)) {
      if (press.by === "button") this.refused.set(this.refused.get() + 1);
      return false;
    }
    // A finger on a row another hand has just moved: nothing is taken for the rest time, whatever was refused before.
    const fingerHeld = this.#finger && press.by === "button" && press.clicks !== 0 && row.byOther && !row.moved && !(nowMs - row.since >= REST_MS);
    if (row.asked && !fingerHeld) {
      row.asked = false;
      return true;
    }
    // The next of John's answers, on the row his last one brought up: only the settle time holds it.
    if (row.his && press.by === "button" && press.clicks >= 0) return true;
    const rests = press.by === "button" && press.clicks !== 0 && !row.moved && !(nowMs - row.since >= REST_MS);
    if (press.clicks <= 1 && !rests) return true;
    if (press.by === "button") {
      // A mouse's next press on the row is his answer to what the screen says. A finger's is taken once the rest time has passed.
      if (!fingerHeld) row.asked = true;
      this.refused.set(this.refused.get() + 1);
    }
    return false;
  }

  // How long from `nowMs` until the first of the waits that run has had its
  // time, when the screen is to be drawn again; null while no row waits.
  waitsFor(nowMs: number): number | null {
    let least: number | null = this.holds(nowMs) && this.#unasked !== null ? REST_MS - (nowMs - this.#unasked) : null;
    for (const row of this.#rows.values()) {
      const waits = [Math.min(LIST_SETTLE_MS - (nowMs - row.since), LIST_SETTLE_MS)];
      if (row.changedAt !== null) waits.push(Math.min(CHANGED_SETTLE_MS - (nowMs - row.changedAt), CHANGED_SETTLE_MS));
      for (const left of waits) if (left > 0 && (least === null || left < least)) least = left;
    }
    return least;
  }
}
