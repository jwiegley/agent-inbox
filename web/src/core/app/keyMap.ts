// The keys of the stream, the item, the chat and the Fleet (section 8; S11's
// key map for these screens): what a press does where it is pressed, the
// option a digit, Y or N picks on the answer bar, and the answer a key has
// armed while the screen still offers it (S6.7). Of KeyMap.swift, carried:
// the keys of the stream, the item, the chat, a sheet and the strip,
// `sendAndNext`, `inspector`, `option(for:on:)` and `armedKey`. The
// palette's keys, `/`, `?` and `G` are later plans' and do nothing here.
//
// Where the design differs from the native map (section 8): Z undoes and
// Cmd-Z is left to text fields and to the browser; Ctrl-Return sends as
// Cmd-Return does; a digit, Y and N act on the stream's selected row too;
// send, then the next item, is a chat's chord alone, as are the bare keys of
// a chat, of which none answers a question pinned there; the Fleet has a
// row of its own (J, K, O, C, P); and the inspector's key is a bare I, since
// a tab's browser keeps Option-Cmd-I.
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
export type KeyAction = { type: "next" } | { type: "previous" } | { type: "open" } | { type: "choose"; index: number } | { type: "yes" } | { type: "no" }
  | { type: "confirm" } | { type: "reply" } | { type: "chat" } | { type: "pane" } | { type: "markReadOrDone" } | { type: "pageDown" } | { type: "pageUp" }
  | { type: "undo" } | { type: "send" } | { type: "sendAndNext" } | { type: "escape" } | { type: "inspector" };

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
// chat's or on the Fleet; whether a field has the focus, which then takes
// the bare keys as text; whether a sheet lies over the screen; whether an
// answer is armed on a risky or protected item, waiting for Return
// (`armedKey`); on a chat, whether its list of messages has the focus,
// which then scrolls by the arrows; and whether a region of the page that
// scrolls by the keys has the focus (`scrollFocused`: SCROLL_REGION), on
// whatever screen, the inspector's pane beside it among them.
export interface KeyContext {
  screen: "stream" | "item" | "chat" | "fleet"; fieldFocused: boolean; sheetOpen: boolean; armed: boolean; listFocused?: boolean; scrollFocused?: boolean;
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
// Otherwise a press with Cmd, Ctrl or Alt is the browser's, and of the bare
// keys of the stream and of an item:
//
// - `j` or the down arrow is the next item, `k` or the up arrow the previous one.
// - Return opens the selected row on the stream; on an item it confirms the
//   armed answer, and does nothing while none is armed. `o` opens the
//   selected row, on the stream alone.
// - `1` to `9` choose the option of that number, a steward's letters in
//   order; `y` and `n`.
// - `r`, `c` and `p` are an item's Reply, Chat and Pane.
// - `e` is Mark read, or Done for now.
// - Space pages an item's context down, and with Shift up.
// - `z` undoes.
// - `i` is the inspector's.
// - Escape, with Shift or without it.
//
// The bare keys of a chat are fewer (chatKey), and those of the Fleet are its
// own (fleetKey); Escape on either is as on the other screens.
//
// While a region that scrolls by the keys has the focus (`scrollFocused`),
// the down arrow, the up arrow and Space, with Shift or without it, do
// nothing on any screen: they are the browser's, which scrolls the region,
// so that one press never both scrolls a pane and moves a list's selection,
// skips an item or pages its context. J, K, Escape and every other key are
// as they are with the focus anywhere else.
//
// A letter is read whatever its case, so that Caps Lock changes nothing, and
// only while Shift is not held: Shift goes with Space and with Escape alone.
export function keyAction(press: KeyPress, context: KeyContext): KeyAction | null {
  if (press.repeat || press.composing) return null;
  const inChat = context.screen === "chat";
  const chord = press.key === "Enter" && press.meta !== press.ctrl && !press.alt;
  if (inChat && !context.sheetOpen && chord) return press.shift ? { type: "sendAndNext" } : { type: "send" };
  if (context.sheetOpen || context.fieldFocused) {
    if (press.key === "Escape") return { type: "escape" };
    return chord && !press.shift ? { type: "send" } : null;
  }
  if (press.meta || press.ctrl || press.alt) return null;
  if (press.key === "Escape") return { type: "escape" };
  if (context.scrollFocused === true && (press.key === "ArrowDown" || press.key === "ArrowUp" || press.key === " ")) return null;
  const onItem = context.screen === "item";
  if (press.shift) return press.key === " " && onItem ? { type: "pageUp" } : null;
  const key = press.key.length === 1 ? press.key.toLowerCase() : press.key;
  if (inChat) return chatKey(key, context.listFocused === true);
  if (context.screen === "fleet") return fleetKey(key);
  switch (key) {
    case "j":
    case "ArrowDown": return { type: "next" };
    case "k":
    case "ArrowUp": return { type: "previous" };
    case "Enter":
      if (onItem) return context.armed ? { type: "confirm" } : null;
      return { type: "open" };
    case "o": return onItem ? null : { type: "open" };
    case "y": return { type: "yes" };
    case "n": return { type: "no" };
    case "r": return onItem ? { type: "reply" } : null;
    case "c": return onItem ? { type: "chat" } : null;
    case "p": return onItem ? { type: "pane" } : null;
    case "e": return { type: "markReadOrDone" };
    case " ": return onItem ? { type: "pageDown" } : null;
    case "z": return { type: "undo" };
    case "i": return { type: "inspector" };
    default: return /^[1-9]$/.test(press.key) ? { type: "choose", index: Number(press.key) - 1 } : null;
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
//
// Every other key does nothing: no digit, `y`, `n` or Return answers a
// question pinned over the composer, whatever is armed, and the chat has no
// previous item, no row to open, no Reply, no context to page and no key for
// the inspector.
function chatKey(key: string, listFocused: boolean): KeyAction | null {
  switch (key) {
    case "j": return { type: "next" };
    case "ArrowDown": return listFocused ? null : { type: "next" };
    case "c": return { type: "chat" };
    case "p": return { type: "pane" };
    case "e": return { type: "markReadOrDone" };
    case "z": return { type: "undo" };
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
