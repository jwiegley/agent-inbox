// The quick replies' editor's rules (the look's addendum, section 8): what
// becomes of John's list when a reply is added, edited, removed or moved.
// Each is a plain function of the list, which it leaves as it was given: it
// gives the new list, or the list as it was with why. The editor draws what
// these give and holds no rule of its own; the settings keep the list
// (store/settings.ts), whose `quickReplyRefusal` is the one judge of a text.
import * as L from "../lines";
import { quickReplyRefusal } from "../store/settings";

// Why a text was not taken: nothing left of it once trimmed, more than 40
// characters or more than one line, a reply the list holds already, or a
// list that holds its 12.
export type ReplyRefusal = "empty" | "tooLong" | "repeated" | "full";

// What an edit came to: the list after it, which is the list as it was where
// the text was refused; why it was refused, or null; and the code points of
// the text, trimmed, which the line of a text too long names.
export interface ReplyEdit { list: string[]; refusal: ReplyRefusal | null; length: number }

// Whether the list has the place `index`.
function has(list: readonly string[], index: number): boolean {
  return Number.isInteger(index) && index >= 0 && index < list.length;
}

// `text` joins `list` at its end, trimmed, unless `quickReplyRefusal` refuses it.
export function replyAdded(list: readonly string[], text: string): ReplyEdit {
  const trimmed = text.trim(), refusal = quickReplyRefusal(list, text);
  return { list: refusal === null ? [...list, trimmed] : [...list], refusal, length: Array.from(trimmed).length };
}

// The reply at `index` becomes `text`, trimmed. It is judged against the
// other replies, the list without the one edited: so its own text is no
// repeat, and a full list takes the edit. A text with nothing left of it
// removes the reply, and is no refusal. A place the list does not have
// changes nothing.
export function replyEdited(list: readonly string[], index: number, text: string): ReplyEdit {
  const trimmed = text.trim(), length = Array.from(trimmed).length;
  if (!has(list, index)) return { list: [...list], refusal: null, length };
  const others = replyRemoved(list, index);
  const refusal = quickReplyRefusal(others, text);
  if (refusal === "empty") return { list: others, refusal: null, length };
  if (refusal !== null) return { list: [...list], refusal, length };
  return { list: list.map((reply, at) => (at === index ? trimmed : reply)), refusal: null, length };
}

// `list` without the reply at `index`; the list as it was for a place it does not have.
export function replyRemoved(list: readonly string[], index: number): string[] {
  return has(list, index) ? list.filter((_, at) => at !== index) : [...list];
}

// `list` with the reply at `index` one place up, or one place down: the
// first does not move up, nor the last down, and a place the list does not
// have moves nothing.
export function replyMoved(list: readonly string[], index: number, up: boolean): string[] {
  const moved = [...list], to = up ? index - 1 : index + 1;
  const reply = moved[index], other = moved[to];
  if (!has(list, index) || !has(list, to) || reply === undefined || other === undefined) return moved;
  moved[index] = other;
  moved[to] = reply;
  return moved;
}

// The line that says why an edit was refused: null for one that was not, and
// for an empty text, which says nothing.
export function replyRefusalLine(edit: ReplyEdit): string | null {
  switch (edit.refusal) {
    case "tooLong": return L.quickReplyTooLong(edit.length);
    case "repeated": return L.quickReplyRepeated;
    case "full": return L.quickRepliesFull;
    case "empty": return null;
    case null: return null;
  }
}
