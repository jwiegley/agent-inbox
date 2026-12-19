// Letters he is typing never become keys (the lead's word of 2026-12-04, on
// John's rule that nothing under his hand changes without him). A bare key
// acts on a screen whenever no field has the focus (keyMap.ts), and a field
// he is typing in can be taken from the page by no act of his: a chat's
// composer gives way to the reason's panel when hera marks the chat as one
// that needs the pane, whatever the composer holds; a sheet closes as its
// question leaves. The focus then falls to no field, and the next letters of
// his sentence were `j`, which goes on to the next item, `e`, a held write,
// `z`, an Undo, `p`, and on the item that followed `y`, `n` and the digits,
// which answer.
//
// The rule needs no word of what took the field, and so holds for any field
// and in every engine, of which none tells alike of a focused element that
// was removed. The focus leaves a field by his own act only through a
// pointer's press, Escape, Tab, a chord with Cmd or Ctrl, or Return in a
// field of one line, which is that field's own act. So a bare key with no
// field focused that follows a key typed into a field, with none of those
// between them and less than TYPING_QUIET_MS after it, is a letter of what
// he was typing: it acts on nothing, and is kept from the browser too, since
// Return or Space would else press a control that was handed the focus.
// Each such key begins the time anew, so that a man who types a sentence is
// safe to its end. The keys are his again at his first act that is no
// typing, a pointer's press, Escape, Tab or a chord, and at the first key
// that follows TYPING_QUIET_MS with no key.
//
// A chord that edits the text of the field it is pressed in is typing, and
// no act (`editsText`; CC-218, audit-57's I3). Until then every chord ended
// his typing: a paste, an undo or a line taken out by Cmd-Backspace that was
// his last key before the composer went left his next letters keys of the
// chat, of which `e` is Done for now, and left the pane beside an emptied
// list to be cleared from under him (`typingStill`). Such a chord takes the
// focus nowhere: the field has it after the chord as before it, so a bare
// key that finds no field within the quiet time is a letter of his, as after
// any other key he typed. So is a chord that moves the caret or the
// selection (`movesCaret`), but only in a field of text: on a tick box or
// any other control that the watch reads as a field, Cmd with an arrow is
// the browser's way back, and an act. A chord that acts is as it was, and so
// is every chord pressed with no field focused, an editing one among them:
// it edits nothing there, and the modifier's own press, which comes before
// its letter's, has ended his typing by then.
//
// The page's one key listener asks `key` of every press before anything
// reads it, and tells `acted` of every pointer that comes down (ui/App.tsx).
//
// What the page would clear or move by itself can ask `typingStill` first,
// and wait while it says so (2026-12-18; audit-53, Q4(b)): the letters he
// types on are taken for nothing for exactly as long, so a screen that went
// meanwhile went from under the middle of a sentence. The root's clearing
// of the pane beside a list that shows nothing asks it (ui/App.tsx, J126):
// until that day it took the reason's panel of the list's last chat 1.5 s
// after that panel had taken the composer's place.
import type { KeyPress } from "./keyMap";

// For this long after a key he typed, a key with no field focused is taken
// for the next letter of his typing.
export const TYPING_QUIET_MS = 1_500;

// What has the focus at a press, as the watch reads it: no field; a field of
// one line, an input or a select, whose Return is its own act; or a field of
// lines, a text area or content that can be edited, whose Return is a line.
export type FocusedField = "none" | "line" | "lines";

// The keys that edit a field's text when Cmd or Ctrl is held with them, a
// letter in lower case, with Shift or without: each is the field's own on
// the Mac, on Linux or on both, and none takes the focus from it. Alt held
// besides changes nothing where the key reads as its letter still. On the
// Mac Alt gives a key another character, and a chord with it is then none
// of these: Safari's paste that matches the style, Cmd-Option-Shift-V, is
// read as an act, as it was.
//
// - `v`, paste, with Shift too, which pastes the text without its look.
// - `x`, cut.
// - `c`, copy. It leaves the field as it was, and is here all the same
//   (the lead's ruling of 2026-12-19 on audit-59): it is a part of editing
//   in place, what he copies he goes on to paste or to type beside, and
//   counting it brings no hazard, the focus staying where it was.
// - `z`, undo, and with Shift redo.
// - Backspace and Delete: with Cmd the line to the caret and from it, with
//   Ctrl the word before and after it.
// - `a`, select all. It changes no text by itself. It is here because the
//   key that follows it does: a letter or a paste then takes the place of
//   the whole text, so the letter after it is his typing more surely than
//   any; and with Ctrl on the Mac it is the caret's move to the line's
//   start, the field's own too.
const EDITS: ReadonlySet<string> = new Set(["v", "x", "c", "z", "a", "Backspace", "Delete"]);

// And with Ctrl alone, Cmd not held: `y`, redo on Linux and Windows, and
// the Mac's own text keys that change the text, which a text field of
// every browser there takes: `k`, the line from the caret on (core/app/
// keyMap.ts leaves it to the field for that), `d` and `h`, the letter
// after the caret and before it, `t`, two letters changed about, `o`, a
// line opened, and `y`, what `k` took put back. With Cmd each of these is
// the page's or the browser's: Cmd-K is the palette's.
const CTRL_EDITS: ReadonlySet<string> = new Set(["y", "k", "d", "h", "t", "o"]);

// Whether `press` is a chord that edits the text of a field it is pressed
// in: Cmd or Ctrl with a key of EDITS, or Ctrl alone with one of
// CTRL_EDITS. On a system where one of them is the browser's own instead,
// as Ctrl-T and Ctrl-D are outside the Mac, the browser takes the focus
// from the page as a whole or leaves it be: the field has it still when a
// key next reaches the page, so counting the chord as typed changes nothing.
//
// What is left out, and acts as every chord did: Return with Cmd or Ctrl,
// which sends, and the palette's and the three lists' chords, which are the
// page's (keyMap.ts); the modifier's own press; the chords that only move
// the caret, which are typing in a field of text alone (`movesCaret`); and
// every other chord, the browser's own.
export function editsText(press: KeyPress): boolean {
  if (!press.meta && !press.ctrl) return false;
  const key = press.key.length === 1 ? press.key.toLowerCase() : press.key;
  return EDITS.has(key) || (press.ctrl && !press.meta && CTRL_EDITS.has(key));
}

// The keys that move the caret or the selection of a field of text when
// Cmd or Ctrl is held with them, with Shift, which selects, or without,
// and with Alt or without: an arrow, Home and End, to the start or the end
// of the line or of the text, or by a word.
const CARETS: ReadonlySet<string> = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"]);

// And with Ctrl alone, Cmd not held, the Mac's own caret keys: `e`, the
// line's end, `f` and `b`, a letter on and back, `n` and `p`, a line down
// and up. The line's start, Ctrl-A, is `a` of EDITS.
const CTRL_CARETS: ReadonlySet<string> = new Set(["e", "f", "b", "n", "p"]);

// Whether `press` is a chord that moves the caret or the selection of a
// field of text and changes no text: Cmd or Ctrl with a key of CARETS, or
// Ctrl alone with one of CTRL_CARETS (the lead's ruling of 2026-12-19). It
// is typing in a field of text only, which the watch is told beside the
// field (`key`): a text area, an input of a text kind or content that can
// be edited. Anywhere else it is an act as it was: with the focus on a tick
// box, a radio button, a select or a button, which take no text, Cmd with
// the left arrow is the browser's way back, the screen goes by his own act,
// and the letters after it are his keys. An arrow with Alt alone is no
// chord to the watch and was never an act: it is typed in any field, as a
// bare arrow is.
export function movesCaret(press: KeyPress): boolean {
  if (!press.meta && !press.ctrl) return false;
  const key = press.key.length === 1 ? press.key.toLowerCase() : press.key;
  return CARETS.has(key) || (press.ctrl && !press.meta && CTRL_CARETS.has(key));
}

export class TypingWatch {
  readonly #now: () => number;
  // When he last typed, by the page's clock: a key into a field, or a key
  // taken for nothing since. Null once an act of his that is no typing, or
  // the quiet time, has ended it, and before his first key.
  #typedAt: number | null = null;

  // `now` is the page's clock, in milliseconds.
  constructor(now: () => number) {
    this.#now = now;
  }

  // A pointer came down, anywhere in the page: an act of his that is no typing.
  acted(): void {
    this.#typedAt = null;
  }

  // A key came down while `field` had the focus; `text` says whether that
  // field is one of text, a text area, an input of a text kind or content
  // that can be edited, and not a tick box, a radio button, a select or any
  // other control that is a field of one line. Left unsaid, a field of
  // lines is one of text and a field of one line is not. It says whether the
  // press is a letter of his typing that no field takes: the listener then
  // keeps it from the browser, and no screen, no control and no reader of
  // keys is handed it.
  //
  // Escape, Tab and a key with Cmd or Ctrl are acts, whatever has the focus,
  // and end his typing; so does Return in a field of one line. But a chord
  // that edits the text of the field that has the focus is typed
  // (`editsText`), as any other key into a field is, and so is a chord that
  // moves the caret in a field of text (`movesCaret`). With no field focused,
  // a key within TYPING_QUIET_MS of the last typed one is typed too, into
  // nothing, and begins the time anew; a clock that reads before that key
  // was set back, and the time begins anew from what it reads now, so that
  // it never lasts longer than itself. A key after the time is his own, and
  // ends it.
  key(press: KeyPress, field: FocusedField, text: boolean = field === "lines"): boolean {
    const typed = field !== "none" && (editsText(press) || (text && movesCaret(press)));
    const acts = (press.meta || press.ctrl) && !typed;
    if (press.key === "Escape" || press.key === "Tab" || acts) {
      this.#typedAt = null;
      return false;
    }
    const now = this.#now();
    if (field !== "none") {
      this.#typedAt = press.key === "Enter" && field === "line" ? null : now;
      return false;
    }
    if (this.#typedAt === null) return false;
    if (now - this.#typedAt >= TYPING_QUIET_MS) {
      this.#typedAt = null;
      return false;
    }
    this.#typedAt = now;
    return true;
  }

  // Whether he is typing still: a key he typed, into a field or into
  // nothing, less than TYPING_QUIET_MS ago, with no act of his that is no
  // typing since. It is what `key` would say of a letter typed into nothing
  // now, and takes no key: the time is not begun anew by the asking, so
  // that what waits on it waits no longer than his typing lasts. A clock
  // that reads before his last key was set back, and the time is counted
  // from what it reads now, as `key` counts it.
  typingStill(): boolean {
    if (this.#typedAt === null) return false;
    const now = this.#now();
    if (now < this.#typedAt) this.#typedAt = now;
    return now - this.#typedAt < TYPING_QUIET_MS;
  }
}
