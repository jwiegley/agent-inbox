// What the page's one key listener reads of the browser (the design, section
// 8): a key event as the key map's press, whether a field has the focus,
// whether a press is the focused control's own, and what a screen in front
// gives the listener to hand its actions to. What a press does is core's
// (core/app/keyMap.ts); nothing here decides it.
import type { KeyAction, KeyPress } from "../core/app/keyMap";

// The press a `keydown` event is, under the key map's names: its key, the
// four modifiers, the keyboard's automatic repeat, and whether the key is a
// part of a text being composed.
export function pressOf(event: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; repeat: boolean; isComposing: boolean }): KeyPress {
  return { key: event.key, meta: event.metaKey, ctrl: event.ctrlKey, alt: event.altKey, shift: event.shiftKey, repeat: event.repeat, composing: event.isComposing };
}

// Whether what has the focus takes keys as its own text or choice: an input,
// a text area, a select, or content that can be edited. `active` is the
// document's active element.
export function fieldHasFocus(active: { tagName: string; isContentEditable?: boolean } | null): boolean {
  if (active === null) return false;
  return active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.tagName === "SELECT" || active.isContentEditable === true;
}

// The elements Return and Space press where they have the focus.
const PRESSED_BY_RETURN: readonly string[] = ["BUTTON", "A", "SUMMARY"];

// Whether `press` is the focused control's own: Return or Space on a button,
// a link or a summary presses that control, and is not the screen's key.
// Without this, Return on a button that Tab reached would open the stream's
// selected row and never press the button.
export function pressesControl(active: { tagName: string } | null, press: KeyPress): boolean {
  return active !== null && (press.key === "Enter" || press.key === " ") && PRESSED_BY_RETURN.includes(active.tagName);
}

// What the screen in front gives the page's key listener: whether a sheet or
// a menu of its own is open over it, under which only Escape reaches it; and
// what it does with an action of the key map, of which it says whether it
// took it, so that the listener keeps the browser from acting on the key too.
export interface KeyTaker { sheetOpen: () => boolean; act: (action: KeyAction) => boolean }
