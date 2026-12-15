// The keys of every screen (section 8; S11's key map): what a press does
// where it is pressed (keyAction), `G` then a letter, which is two presses
// (KeyReader), the key help's rows as the map itself gives them (keyHelp),
// the option a digit, Y or N picks on the answer bar, and the answer a key
// has armed while the screen still offers it (S6.7). Of KeyMap.swift,
// carried: every action, `option(for:on:)` and `armedKey`. Its `rows`, the
// table the `?` sheet shows, are not carried: the help is asked of the map
// (the addendum, 7), so that there is no second list to drift.
//
// Where the design differs from the native map (section 8): Z undoes and
// Cmd-Z is left to text fields and to the browser; Ctrl-Return sends as
// Cmd-Return does; a digit, Y and N act on the stream's selected row too;
// send, then the next item, is a chat's chord alone, as are the bare keys of
// a chat, of which none answers a question pinned there; the Fleet has a
// row of its own (J, K, O, C, P), the pane its own beside it, and the
// History the list's; the inspector's key is a bare I, since a tab's browser
// keeps Option-Cmd-I; `/` searches and Cmd-F is left to the browser's find;
// the three lists are `G` then `I`, `R` or `F`, since a tab's browser keeps
// Cmd-1 to Cmd-9, and Cmd-1 to Cmd-3 too where the page receives them, as in
// an installed window.
//
// The map's own, which section 8 does not name: Ctrl-K opens the palette as
// Cmd-K, the design's key, does, but only while no text field has the
// focus. In a field Ctrl-K is the system's and the browser's own editing
// key, which deletes to the end of the line: the map gives nothing for it
// there, so that no taker keeps the press from the field.
import type { OptionButton } from "../item/answerBar";
import { isRefusing, optionAtDigit } from "../item/canAct";
import type { ShownScreen } from "../item/itemScreen";

// What a key does: each row of the key map that is one of these screens'.
//
// - next, previous: the next or the previous item, marking nothing read.
// - open: opens the selected row.
// - choose: the option the digit `index + 1` names (optionAtDigit): the one
//   that carries that number, a router's; among letters, a steward's and a
//   declared poll's, the one at the place `index`, from 0.
// - yes, no: a yes/no's affirming and refusing options.
// - confirm: answers with the option armed on a risky or protected item (S6.7).
// - reply, chat, pane: the item's Reply, Chat and Pane.
// - markReadOrDone: Mark read on a notice or a question, Done for now on a chat.
// - pageDown, pageUp: pages the context.
// - undo: undoes John's latest write within its hold (S6.6).
// - send: sends what a sheet's field holds, or a chat's composer.
// - sendAndNext: sends what a chat's composer holds, then goes on to the next item.
// - escape: closes a sheet, leaves a field, or goes back.
// - inspector: shows or hides the inspector, the fourth pane of a wide window.
// - palette: the command palette.
// - search: the search of the screen in front.
// - keyMap: shows the key map.
// - showInbox, showRead, showFleet: the three lists: the stream, the read
//   history and the Fleet.
export type KeyAction = { type: "next" } | { type: "previous" } | { type: "open" } | { type: "choose"; index: number } | { type: "yes" } | { type: "no" }
  | { type: "confirm" } | { type: "reply" } | { type: "chat" } | { type: "pane" } | { type: "markReadOrDone" } | { type: "pageDown" } | { type: "pageUp" }
  | { type: "undo" } | { type: "send" } | { type: "sendAndNext" } | { type: "escape" } | { type: "inspector" }
  | { type: "palette" } | { type: "search" } | { type: "keyMap" } | { type: "showInbox" } | { type: "showRead" } | { type: "showFleet" };

// A key going down: `key` as KeyboardEvent.key gives it (`j`, `3`, ` `,
// `Enter`, `Escape`, `ArrowDown`), the modifiers held with it, whether it
// is the keyboard's automatic repeat of a key held down, and whether it is a
// part of a text being composed, as an input method's keys and a dead key's
// are (KeyboardEvent.isComposing).
export interface KeyPress { key: string; meta: boolean; ctrl: boolean; alt: boolean; shift: boolean; repeat: boolean; composing: boolean }

// What names a region of the page that scrolls by the keys while it has the
// focus, as a selector: the element that carries the attribute, a pane's
// box (S6.9), and every element within it. The page says it by this
// attribute and the listener reads it off the focused element (ui/keys.ts),
// so that the fact has one name.
export const SCROLL_REGION = "[data-scroll-region]";

// Where a key is pressed: on the stream's list, on an item's screen, on a
// chat's, on the Fleet, on a pane, on the History, on Health or on Settings;
// whether a field has the focus, which then takes the bare keys as text;
// whether a sheet lies over the screen; whether an answer is armed on a
// risky or protected item, waiting for Return (`armedKey`); on a chat,
// whether its list of messages has the focus, which then scrolls by the
// arrows; and whether a region of the page that scrolls by the keys has the
// focus (`scrollFocused`: SCROLL_REGION), on whatever screen, the
// inspector's pane beside it among them.
export interface KeyContext {
  screen: "stream" | "item" | "chat" | "fleet" | "pane" | "history" | "health" | "settings";
  fieldFocused: boolean; sheetOpen: boolean; armed: boolean; listFocused?: boolean; scrollFocused?: boolean;
  // On an item's screen: whether a bare Return submits with no answer armed, at the review of a form that the screen asks itself where every
  // question it answers is routine (item/wholeForm.ts; J221; S6.7): the press is then `send`. Left out, it is not.
  submits?: boolean;
}

// A key as the map reads it: a letter in lower case, so that Caps Lock
// changes nothing, and any other key as the keyboard event names it.
function keyOf(press: KeyPress): string {
  return press.key.length === 1 ? press.key.toLowerCase() : press.key;
}

// What the press does in `context`; null for one that does nothing there,
// which is then the field's or the browser's.
//
// An automatic repeat does nothing, whatever else holds: one press is one
// act. Nor does a key of a text being composed, Escape and Return among
// them: it is the composition's, which Escape cancels and Return commits.
//
// On a chat with no sheet open, Return with Cmd or with Ctrl, one of the two
// and no Alt, sends what the composer holds, and with Shift held too sends
// and goes on to the next item, whether or not a field has the focus.
//
// Under an open sheet, and while a field has the focus, Escape acts,
// whatever is held with it, Return with Cmd or with Ctrl, and with nothing
// else held, sends, and no other press reaches the screen: under a sheet
// over a chat that send is the sheet's, and send and next is refused.
//
// The palette's key and Cmd-1 to Cmd-3 (commandKey) act on every screen,
// while a field has the focus too, and never under an open sheet; but for
// Ctrl-K, which acts only while no field has the focus, since in a field it
// is the field's own key (delete to the end of the line). Any other press
// with Cmd, Ctrl or Alt is the browser's or the field's: Cmd-F, Cmd-Z and
// Option-Cmd-I among them, which the native map took (section 8).
//
// Of the bare keys, on every screen: Escape, with Shift or without it; `?`
// shows the key map, typed with Shift or without it, as the keyboard has
// it; and `/` searches. `g` does nothing here: it is the first of two
// presses, which KeyReader holds. And of the bare keys of the stream and of
// an item:
//
// - `j` or the down arrow is the next item, `k` or the up arrow the previous one.
// - Return opens the selected row on the stream; on an item it confirms the
//   armed answer; with none armed it is `send` where the screen says that
//   Return submits, the review of a form it asks itself (`submits`), and
//   does nothing otherwise. `o` opens the selected row, on the stream alone.
// - `1` to `9` choose the option of that number, a steward's letters in
//   order; `y` and `n`.
// - `r`, `c` and `p` are an item's Reply, Chat and Pane.
// - `e` is Mark read, or Done for now.
// - Space pages an item's context down, and with Shift up.
// - `z` undoes.
// - `i` is the inspector's.
// - Escape, with Shift or without it.
//
// The bare keys of a chat are fewer (chatKey), those of the Fleet are its
// own (fleetKey), a pane has its own row (paneKey), and the History has a
// list's (historyKey); Health and Settings have Z alone, which undoes.
// Escape, `?` and `/` are on each as on the other screens.
//
// While a region that scrolls by the keys has the focus (`scrollFocused`),
// the down arrow, the up arrow and Space, with Shift or without it, do
// nothing on any screen: they are the browser's, which scrolls the region,
// so that one press never both scrolls a pane and moves a list's selection,
// skips an item or pages its context. J, K, Escape and every other key are
// as they are with the focus anywhere else.
//
// A letter is read whatever its case, so that Caps Lock changes nothing, and
// only while Shift is not held: Shift goes with Space, with Escape and with
// `?` alone.
export function keyAction(press: KeyPress, context: KeyContext): KeyAction | null {
  if (press.repeat || press.composing) return null;
  const inChat = context.screen === "chat";
  const chord = press.key === "Enter" && press.meta !== press.ctrl && !press.alt;
  if (inChat && !context.sheetOpen && chord) return press.shift ? { type: "sendAndNext" } : { type: "send" };
  if (context.sheetOpen || context.fieldFocused) {
    if (press.key === "Escape") return { type: "escape" };
    if (chord && !press.shift) return { type: "send" };
    // In a field a press with Ctrl is the field's: of commandKey's presses that leaves out Ctrl-K alone.
    return context.sheetOpen || press.ctrl ? null : commandKey(press);
  }
  if (press.meta || press.ctrl || press.alt) return commandKey(press);
  if (press.key === "Escape") return { type: "escape" };
  if (press.key === "?") return { type: "keyMap" };
  if (context.scrollFocused === true && (press.key === "ArrowDown" || press.key === "ArrowUp" || press.key === " ")) return null;
  const onItem = context.screen === "item";
  if (press.shift) return press.key === " " && onItem ? { type: "pageUp" } : null;
  const key = keyOf(press);
  if (key === "/") return { type: "search" };
  if (inChat) return chatKey(key, context.listFocused === true);
  if (context.screen === "fleet") return fleetKey(key);
  if (context.screen === "pane") return paneKey(key);
  if (context.screen === "history") return historyKey(key);
  if (context.screen === "health" || context.screen === "settings") return key === "z" ? { type: "undo" } : null;
  switch (key) {
    case "j":
    case "ArrowDown": return { type: "next" };
    case "k":
    case "ArrowUp": return { type: "previous" };
    case "Enter":
      if (onItem) return context.armed ? { type: "confirm" } : context.submits === true ? { type: "send" } : null;
      return { type: "open" };
    case "o": return onItem ? null : { type: "open" };
    case "y": return { type: "yes" };
    case "n": return { type: "no" };
    // On the stream R is the selected row's Reply, where the row offers one: a question that only his words answer (stream/selection.ts).
    case "r": return onItem || context.screen === "stream" ? { type: "reply" } : null;
    case "c": return onItem ? { type: "chat" } : null;
    case "p": return onItem ? { type: "pane" } : null;
    case "e": return { type: "markReadOrDone" };
    case " ": return onItem ? { type: "pageDown" } : null;
    case "z": return { type: "undo" };
    case "i": return { type: "inspector" };
    default: return /^[1-9]$/.test(press.key) ? { type: "choose", index: Number(press.key) - 1 } : null;
  }
}

// What a press with Cmd or with Ctrl held does, on whatever screen it is
// made (section 8); null for any other press, and for one with Alt or Shift
// held too. keyAction asks it in a field for a press without Ctrl alone.
//
// - `k` with Cmd or with Ctrl, one of the two, is the palette's.
// - `1`, `2` and `3` with Cmd alone are the three lists: the stream, the
//   read history and the Fleet. A tab's browser keeps these presses for
//   itself, and an installed window hands them to the page.
function commandKey(press: KeyPress): KeyAction | null {
  if (press.alt || press.shift) return null;
  const key = keyOf(press);
  if (key === "k" && press.meta !== press.ctrl) return { type: "palette" };
  if (!press.meta || press.ctrl) return null;
  switch (key) {
    case "1": return { type: "showInbox" };
    case "2": return { type: "showRead" };
    case "3": return { type: "showFleet" };
    default: return null;
  }
}

// What the bare key `key` does on a chat (section 8's Chat row), with no
// field focused, no sheet open and nothing held; a letter in lower case:
//
// - `j` or the down arrow is the next item. While the chat's list has the
//   focus (`listFocused`) the down arrow is the list's own scroll and does
//   nothing here, so that one press never both scrolls and leaves the chat.
// - `c` and `p` are the chat's Chat and Pane.
// - `e` is Done for now.
// - `z` undoes.
// - `i` is the inspector's: a chat is an item, and the inspector is offered
//   beside it as beside an item's screen. In the composer the letter is
//   text, as every bare key is in a field.
//
// Every other key does nothing: no digit, `y`, `n` or Return answers a
// question pinned over the composer, whatever is armed, and the chat has no
// previous item, no row to open, no Reply and no context to page.
function chatKey(key: string, listFocused: boolean): KeyAction | null {
  switch (key) {
    case "j": return { type: "next" };
    case "ArrowDown": return listFocused ? null : { type: "next" };
    case "c": return { type: "chat" };
    case "p": return { type: "pane" };
    case "e": return { type: "markReadOrDone" };
    case "z": return { type: "undo" };
    case "i": return { type: "inspector" };
    default: return null;
  }
}

// What the bare key `key` does on the Fleet (section 8's Fleet row), with no
// field focused, no sheet open and nothing held; a letter in lower case:
//
// - `j` or the down arrow is the next row, `k` or the up arrow the previous one.
// - Return and `o` open the selected row.
// - `c` and `p` are the selected row's Chat and Pane.
// - `z` undoes.
// - `i` is the inspector's.
//
// Every other key does nothing: the Fleet's list has no answer to give, no
// Reply, nothing to mark read and no context to page.
function fleetKey(key: string): KeyAction | null {
  switch (key) {
    case "j":
    case "ArrowDown": return { type: "next" };
    case "k":
    case "ArrowUp": return { type: "previous" };
    case "Enter":
    case "o": return { type: "open" };
    case "c": return { type: "chat" };
    case "p": return { type: "pane" };
    case "z": return { type: "undo" };
    case "i": return { type: "inspector" };
    default: return null;
  }
}

// What the bare key `key` does while a pane is in front (section 8's Pane
// row), with no field focused, no sheet open and nothing held; a letter in
// lower case. A pane is read, and has no control of its own that a letter
// presses: its text scrolls by the arrows and Space while its box has the
// focus (`scrollFocused`), and Escape is its way back. The keys made here
// are those of what it stands beside and over, each taken where that screen
// takes it:
//
// - `j` or the down arrow is the next row of the list beside the pane, from
//   700, and `k` or the up arrow the previous one. Return and `o` open that
//   list's selected row.
// - `c` and `p` are the Chat and the Pane of the selected row, beside the
//   Fleet's list.
// - `z` undoes.
// - `i` is the inspector's, beside a pane pushed over an item.
//
// Every other key does nothing: no digit, `y`, `n` or Return answers the
// item a pane covers, whatever is armed on it, and a pane has no Reply,
// nothing to mark read and no context to page. They are the Fleet's keys,
// key for key.
function paneKey(key: string): KeyAction | null {
  return fleetKey(key);
}

// What the bare key `key` does on the History, with no field focused, no
// sheet open and nothing held; a letter in lower case:
//
// - `j` or the down arrow is the next row, `k` or the up arrow the previous one.
// - Return and `o` open the selected row.
// - `z` undoes.
//
// Every other key does nothing: a row of the History has no answer to give,
// no Reply, no Chat or Pane by a key, nothing to mark read by one, no
// context to page and no inspector.
function historyKey(key: string): KeyAction | null {
  switch (key) {
    case "j":
    case "ArrowDown": return { type: "next" };
    case "k":
    case "ArrowUp": return { type: "previous" };
    case "Enter":
    case "o": return { type: "open" };
    case "z": return { type: "undo" };
    default: return null;
  }
}

// How long `G` waits for its letter, in milliseconds.
export const G_PREFIX_MS = 1_500;

// The letters after `G` (section 8), in the order of the three lists: `i`
// the stream, `r` the read history, `f` the Fleet.
const AFTER_G: readonly (readonly [string, KeyAction])[] = [["i", { type: "showInbox" }], ["r", { type: "showRead" }], ["f", { type: "showFleet" }]];

// The list `G` then the bare key `key` goes to; null for any other key.
function afterG(key: string): KeyAction | null {
  const found = AFTER_G.find(([letter]) => letter === key);
  return found === undefined ? null : { ...found[1] };
}

// The page's reader of every press: the key map, and before it `G` then a
// letter, which is two presses and so the one thing a press alone does not
// say. It holds the time `G` was pressed, by the clock `now` it is made
// with, and nothing else.
//
// A bare `g`, with nothing held, no field focused and no sheet open, is no
// action and begins the prefix, which stands for G_PREFIX_MS from that
// press, the last millisecond included. While it stands, a bare `i`, `r` or
// `f` is the list it names, on whatever screen, and the prefix is spent.
// Any other press ends the prefix and is read as itself, by keyAction: so
// `g` then `g` begins it again, `g` then `j` is the next item, and a press
// with a key held, in a field or under a sheet neither begins the prefix nor
// uses it.
//
// An automatic repeat is no press: it acts on nothing (keyAction), and it
// neither begins, uses nor ends the prefix. A `g` held a moment long repeats
// before the letter comes, and those repeats are still the one press of
// `g`; the prefix's time is counted from that press whatever repeats.
export class KeyReader {
  readonly #now: () => number;
  // When `g` was pressed, while its prefix is not yet spent or ended; whether it still stands is `pending`'s to say, by the time.
  #since: number | null = null;

  constructor(now: () => number) {
    this.#now = now;
  }

  // Whether `G` waits for its letter: it was pressed, nothing has spent or
  // ended it, and no more than G_PREFIX_MS have passed since. A clock that
  // reads earlier than the press ends it too, so that a clock set back holds
  // no prefix past its time.
  get pending(): boolean {
    if (this.#since === null) return false;
    const passed = this.#now() - this.#since;
    return passed >= 0 && passed <= G_PREFIX_MS;
  }

  // What `press` does in `context`, as keyAction says, but for `G` then a
  // letter; null for a press that does nothing there, `g` itself among them.
  read(press: KeyPress, context: KeyContext): KeyAction | null {
    if (press.repeat) return keyAction(press, context);
    const pending = this.pending;
    this.#since = null;
    if (press.composing || press.meta || press.ctrl || press.alt || press.shift || context.fieldFocused || context.sheetOpen) return keyAction(press, context);
    const key = keyOf(press), list = pending ? afterG(key) : null;
    if (list !== null) return list;
    if (key !== "g") return keyAction(press, context);
    this.#since = this.#now();
    return null;
  }
}

// The key help (the addendum, 7): the groups of the sheet `?` opens, each
// one that lines.ts has a heading for. A row of `anywhere` is true on every
// screen; the others are a screen's own, the pane's among them.
export type KeyHelpGroupName = "anywhere" | "stream" | "item" | "chat" | "fleet" | "pane";

// One binding: the press, or the two of `G` then a letter, and what it does.
export interface KeyHelpRow { presses: KeyPress[]; action: KeyAction }

// A group's rows, in the probes' order.
export interface KeyHelpGroup { group: KeyHelpGroupName; rows: KeyHelpRow[] }

// The press of `key` as a keyboard makes it once, with `held` held.
function probe(key: string, held: { meta?: boolean; shift?: boolean } = {}): KeyPress {
  return Object.freeze({ key, meta: held.meta === true, ctrl: false, alt: false, shift: held.shift === true, repeat: false, composing: false });
}

// Every press the key map's tables name, in the tables' order: the stream's
// and an item's (W2), a chat's two chords (W3), the inspector's (W4), and
// the palette's, the three lists', search's and the key map's, with `g` and
// the one letter after it that is no key by itself (W5). The help is made by
// asking the map what each does (keyHelp). W7 added no press: the pane's
// keys and a chat's `i` are presses the tables named already.
//
// A chord is named with Cmd, as the native map's rows name it and as a
// key's cap can say (lines.ts's keyCap); that Ctrl-Return sends and that
// Ctrl-K, outside a text field, opens the palette too is the map's, and no
// row of the help: the help says Cmd-K. `?` is named as the cap reads,
// without the Shift a keyboard may need for it.
export const KEY_PROBES: readonly KeyPress[] = Object.freeze([
  probe("j"), probe("ArrowDown"), probe("k"), probe("ArrowUp"), probe("Enter"), probe("o"),
  ...["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => probe(digit)),
  probe("y"), probe("n"), probe("r"), probe("c"), probe("p"), probe("e"), probe(" "), probe(" ", { shift: true }), probe("z"), probe("Escape"),
  probe("Enter", { meta: true }), probe("Enter", { meta: true, shift: true }),
  probe("i"),
  probe("k", { meta: true }), probe("1", { meta: true }), probe("2", { meta: true }), probe("3", { meta: true }), probe("/"), probe("?"), probe("g"), probe("f"),
]);

// Every screen the map knows, and those of them the help has a group for.
// The History, Health and Settings have none (lines.ts names no such group):
// each binding of theirs is a row of `anywhere` or the stream's own row
// under the same key, which the map's test holds them to.
const EVERY_SCREEN: readonly KeyContext["screen"][] = ["stream", "item", "chat", "fleet", "pane", "history", "health", "settings"];
const GROUPED_SCREENS = ["stream", "item", "chat", "fleet", "pane"] as const;

// The letters a press of `g` may be followed by: those the reader's table
// names, in its order, and then every other, so that the help is asked of
// the reader for each and takes none on the table's word.
const LETTERS: readonly string[] = [...new Set([...AFTER_G.map(([letter]) => letter), ..."abcdefghijklmnopqrstuvwxyz"])];

// Whether two answers of the map are the same.
function sameAction(a: KeyAction | null, b: KeyAction | null): boolean {
  if (a === null || b === null) return a === b;
  return a.type === b.type && (a.type !== "choose" || (b.type === "choose" && a.index === b.index));
}

// What the presses `presses`, read one after another by a reader of their
// own, come to on `screen`, with no field focused and no sheet open: the
// last press's action.
function readOn(presses: readonly KeyPress[], screen: KeyContext["screen"], armed: boolean): KeyAction | null {
  const reader = new KeyReader(() => 0);
  let action: KeyAction | null = null;
  for (const press of presses) action = reader.read(press, { screen, fieldFocused: false, sheetOpen: false, armed });
  return action;
}

// What `presses` bind on `screen`: a single press, what the map gives it;
// `g` then a letter, what the reader gives the letter, and only where the
// prefix made it other than the letter alone, so that `g` then `j`, which
// is `j`, is no binding of its own.
function boundOn(presses: readonly KeyPress[], screen: KeyContext["screen"], armed: boolean): KeyAction | null {
  const action = readOn(presses, screen, armed);
  if (presses.length === 1 || action === null) return action;
  return sameAction(action, readOn(presses.slice(-1), screen, armed)) ? null : action;
}

// The key help, asked of the map itself (the addendum, 7: there is no
// second list to drift): for each press of KEY_PROBES, and for `g` followed
// by each letter, what it does on each screen with no field focused and no
// sheet open, and once more with an answer armed, which gives Return its
// `confirm`.
//
// A binding that gives the same action on every screen is one row of
// `anywhere`. Any other is a row of its screen's group, `stream`, `item`,
// `chat`, `fleet` or `pane`, one row for each action the press has there.
// Rows stand in the probes' order, the sequences of `g` after them; the
// groups in the order above, and a group with no row is left out. Each call
// gives rows of its own.
export function keyHelp(): KeyHelpGroup[] {
  const groups: KeyHelpGroup[] = (["anywhere", ...GROUPED_SCREENS] as const).map((group) => ({ group, rows: [] }));
  const add = (group: KeyHelpGroupName, presses: readonly KeyPress[], action: KeyAction): void => {
    groups.find((one) => one.group === group)?.rows.push({ presses: presses.map((press) => ({ ...press })), action: { ...action } });
  };
  const g = probe("g");
  const bindings: KeyPress[][] = [...KEY_PROBES.map((press) => [press]), ...LETTERS.map((letter) => [g, probe(letter)])];
  for (const presses of bindings) {
    const first = boundOn(presses, "stream", false);
    const everywhere = first !== null && EVERY_SCREEN.every((screen) => sameAction(boundOn(presses, screen, false), first)) ? first : null;
    if (everywhere !== null) add("anywhere", presses, everywhere);
    for (const screen of GROUPED_SCREENS) {
      const plain = boundOn(presses, screen, false), armed = boundOn(presses, screen, true);
      for (const action of sameAction(plain, armed) ? [plain] : [plain, armed])
        if (action !== null && !sameAction(action, everywhere)) add(screen, presses, action);
    }
  }
  return groups.filter((group) => group.rows.length > 0);
}

// The option a digit, `y` or `n` picks on `screen`'s answer bar (S6.4, S6.7):
// for `choose`, the option the digit names (optionAtDigit): the one whose
// key is that number, and none where the item numbers no option so, a gap in
// a router's numbers among them; the one at that place in the producer's
// order only among letters, a steward's and a declared poll's; one only the
// sheet of every option shows among them. For `yes` a yes/no's affirming
// option and for `no` its refusing one, the option whose label begins with
// one of the gateway's four refusing words (isRefusing), wherever the bar
// puts them. Null for any other action, for an option that is disabled or
// not there, and wherever the bar offers no answers: an item the device
// cannot act on (deviceCanAct), a withheld Positron item, one whose answer
// is on its way or queued, one that left the stream or changed on screen, a
// steward's whose steward is not ready, a notice. Whether the option answers
// at once or is armed first is the bar's `armed` (S6.7); an armed option
// only the sheet lists then shows on the panel with the bar's
// (optionButtons), so that Return answers no option the panel does not show.
export function optionFor(action: KeyAction, screen: ShownScreen): OptionButton | null {
  const bar = screen.bar;
  if (bar.type !== "options") return null;
  const options = screen.item.options ?? [];
  let key: string | undefined;
  if (action.type === "choose") {
    key = optionAtDigit(options, action.index)?.key;
  } else if (action.type === "yes" || action.type === "no") {
    const refusing = options.filter(isRefusing);
    if (screen.item.kind !== "yesno" || options.length !== 2 || refusing.length !== 1) return null;
    key = action.type === "no" ? refusing[0]?.key : options.find((option) => !isRefusing(option))?.key;
  }
  if (key === undefined) return null;
  return (bar.moreSheet ?? bar.buttons).find((button) => button.key === key && button.enabled) ?? null;
}

// The answer a key armed on a risky or protected item: the item's id and the
// option's key.
export interface Armed { itemId: string; key: string }

// The key of the answer `armed` while `screen`, the screen John sees, still
// offers that option to be armed (S6.7): the same item, an armed options bar,
// and the option enabled on it or on the sheet of every option. The arming
// lapses, null, once the screen shows another item, or the item resolves,
// changes on screen, has an answer on its way or queued, or its option is
// disabled or gone, since its bar then offers no such option; so that Return
// never answers what John did not arm on what he sees.
export function armedKey(armed: Armed | null, screen: ShownScreen | null): string | null {
  if (armed === null || screen === null || armed.itemId !== screen.item.id) return null;
  const bar = screen.bar;
  if (bar.type !== "options" || !bar.armed) return null;
  return (bar.moreSheet ?? bar.buttons).some((button) => button.key === armed.key && button.enabled) ? armed.key : null;
}
