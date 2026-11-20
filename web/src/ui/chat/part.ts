// The part of a chat's screen that a press or the focus landed on, read off
// the element it landed on: what the screen hands core's record of whether
// John writes (core/chat/writing.ts), which decides. This file reads marks
// and decides nothing.
//
// A part is marked on its element, `data-part`: the composer's field as
// `composer` (Composer.tsx), the bottom's root as `bottom` (ChatBottom.tsx),
// and Undo and Send again under a message as `list-control` (Message.tsx).
// An element stands in the part of the nearest of these marks at or above
// it; a `data-part` of any other value is no mark of a chat's part, as a
// shape of an icon carries one for its sheet (ui/Icon.tsx), and is passed
// over. What stands under no mark and in a dialog is the bottom's: the
// confirmation and a pinned question's sheet stand over the chat, outside
// the bottom's element, and their controls are the bottom's own. Everything
// else, the list's text and padding, the bar, the screen itself, and no
// element at all, is elsewhere.
import type { ChatPart } from "../../core/chat/writing";

// The mark's attribute, the part each of its values names, and the selector of an element that carries one of them.
const PART = "data-part";
const PARTS: Readonly<Record<string, ChatPart>> = { "composer": "composer", "bottom": "bottom", "list-control": "listControl" };
const MARKED = Object.keys(PARTS).map((value) => "[" + PART + '="' + value + '"]').join(", ");

// What is asked of an element: the nearest element at or above it that a selector matches, and an attribute.
interface Marked { closest: (selector: string) => unknown; getAttribute?: (name: string) => string | null }

// Whether `target` is an element that can be asked: not no target, the window or the document.
function isMarked(target: unknown): target is Marked {
  return typeof target === "object" && target !== null && "closest" in target && typeof target.closest === "function";
}

// The part of the chat's screen that `target`, an event's target, stands in.
export function partOf(target: unknown): ChatPart {
  if (!isMarked(target)) return "elsewhere";
  const marked = target.closest(MARKED);
  if (isMarked(marked)) {
    const value = marked.getAttribute?.(PART) ?? null;
    return value !== null && Object.hasOwn(PARTS, value) ? PARTS[value] ?? "elsewhere" : "elsewhere";
  }
  return target.closest("dialog") === null ? "elsewhere" : "bottom";
}

// The part that took the focus the composer lost, of its blur's `related` target; null where nothing took it.
export function takerOf(related: unknown): ChatPart | null {
  return related === null || related === undefined ? null : partOf(related);
}
