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

  // A key came down while `field` had the focus. It says whether the press
  // is a letter of his typing that no field takes: the listener then keeps
  // it from the browser, and no screen, no control and no reader of keys is
  // handed it.
  //
  // Escape, Tab and a key with Cmd or Ctrl are acts, whatever has the focus,
  // and end his typing; so does Return in a field of one line. Any other key
  // into a field is typed. With no field focused, a key within
  // TYPING_QUIET_MS of the last typed one is typed too, into nothing, and
  // begins the time anew; a clock that reads before that key was set back,
  // and the time begins anew from what it reads now, so that it never lasts
  // longer than itself. A key after the time is his own, and ends it.
  key(press: KeyPress, field: FocusedField): boolean {
    if (press.key === "Escape" || press.key === "Tab" || press.meta || press.ctrl) {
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
