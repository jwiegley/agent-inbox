// The text of a Reply, of a No, then chat and of a steward's condition,
// judged at the tap as the gateway judges it (C3.3, CC-24, CC-50; hera's
// `sanitize.one_line`), so that a text hera would refuse is refused on the
// device with every character kept. The text is sent as John typed it: hera
// trims it and makes each run of spaces one.
//
// Every length is counted in code points (`for (const c of text)`), as hera
// counts, never in UTF-16 units.
import { conditionTooLong, nothingToSend, oneLine, replyTooLong, textTooLong, typedCount, typedTooLong } from "../lines";
import { hasUnknownValues } from "../wire/item";
import type { Item } from "../wire/item";
import { isSuggestedPoll } from "./suggested";

// The most a Reply's or a No, then chat's text holds, in code points (C3.3).
export const REPLY_LIMIT = 2000;

// The most code points a text may have as typed, before anything is taken
// out of it (hera's `_RAW_LIMIT`).
export const REPLY_RAW_LIMIT = 16_000;

// The most a typed answer into a session's own question holds, a Reply via
// `native-text`, in code points (C3.3, C8.19).
export const TYPED_LIMIT = 500;

// The most a chat's message holds, in code points, as hera counts them (CC-24).
export const MESSAGE_LIMIT = 4000;

// The most a steward's condition holds, in code points (C3.3).
export const CONDITION_LIMIT = 300;

// The code points hera's sanitizer removes, C0.4's forbidden set as
// `sanitize._FORBIDDEN` prints it, each range by its first and last: every
// control but TAB and LF, every format character of Unicode 16.0 (the
// bidirectional and zero-width ones and the soft hyphen among them), and the
// whole Tags block.
const REMOVED: ReadonlyArray<readonly [number, number]> = [
  [0x0000, 0x0008], [0x000B, 0x001F], [0x007F, 0x009F], [0x00AD, 0x00AD], [0x0600, 0x0605], [0x061C, 0x061C],
  [0x06DD, 0x06DD], [0x070F, 0x070F], [0x0890, 0x0891], [0x08E2, 0x08E2], [0x180E, 0x180E], [0x200B, 0x200F],
  [0x202A, 0x202E], [0x2060, 0x2064], [0x2066, 0x206F], [0xFEFF, 0xFEFF], [0xFFF9, 0xFFFB], [0x110BD, 0x110BD],
  [0x110CD, 0x110CD], [0x13430, 0x1343F], [0x1BCA0, 0x1BCA3], [0x1D173, 0x1D17A], [0xE0000, 0xE007F],
];

// A character that is not white space, as Unicode's property White_Space has
// it: what is left of a text once hera strips its ends begins with one.
const NOT_WHITE_SPACE = /\P{White_Space}/u;

// What makes a text more than one line, as hera's `one_line` reads it: a
// control character (Unicode category Cc: LF, CR, TAB, VT, FF, NEL, ESC, DEL
// and the rest), U+2028 or U+2029.
const BREAKS_THE_LINE = /[\p{Cc}\u2028\u2029]/u;

// Whether hera's sanitizer removes `codePoint` (REMOVED).
export function isRemoved(codePoint: number): boolean {
  return REMOVED.some(([first, last]) => first <= codePoint && codePoint <= last);
}

// `text` as hera's `sanitize` leaves it, but for its credential masks: CRLF
// and CR made LF, then the removed set taken out. The masks are not modelled,
// and they change a value's length (hera puts a mask that says how long the
// value was in its place, or between its first and last four characters from
// 16 on), so a text that holds a credential near the limit may be judged
// differently at the tap than on hera: hera's refusal then shows, with the
// same line.
export function sanitized(text: string): string {
  let kept = "";
  for (const c of text.replace(/\r\n?/g, "\n")) if (!isRemoved(c.codePointAt(0) ?? 0)) kept += c;
  return kept;
}

// Whether `text` has more than `most` code points. A text of no more UTF-16
// units than that has no more code points either, and the count stops once it
// is past `most`, so a long paste costs no more to refuse than a short one.
function longerThan(text: string, most: number): boolean {
  if (text.length <= most) return false;
  let count = 0;
  for (const _ of text) {
    count += 1;
    if (count > most) return true;
  }
  return false;
}

// Why `text` cannot be sent against `limit`, or null when it can, in the
// gateway's order: more than 16,000 code points as typed, `tooLong`; with
// hera's removed set taken out (`sanitized`), nothing but white space,
// `Nothing to send.`, and above `limit` code points, `tooLong`; then, as
// typed, anything that breaks the line, `One line only: no line break or
// tab.`
function refusal(text: string, limit: number, tooLong: string): string | null {
  if (longerThan(text, REPLY_RAW_LIMIT)) return tooLong;
  const clean = sanitized(text);
  if (!NOT_WHITE_SPACE.test(clean)) return nothingToSend;
  if (longerThan(clean, limit)) return tooLong;
  if (BREAKS_THE_LINE.test(text)) return oneLine;
  return null;
}

// Why a Reply's or a No, then chat's `text` cannot be sent, or null when it
// can: `refusal` against 2,000, its too-long line `Too long: at most 2000
// characters.`
export function replyRefusal(text: string): string | null {
  return refusal(text, REPLY_LIMIT, replyTooLong);
}

// Why a typed answer into a session's own question cannot be sent, or null
// when it can: `refusal` against 500, its too-long line `Too long: at most
// 500 characters.` It is one line as a Reply's is, and a line break typed is
// refused with the text kept, never made a space: hera types the text as
// John wrote it or not at all (C8.19), and so does the device send it.
export function typedRefusal(text: string): string | null {
  return refusal(text, TYPED_LIMIT, typedTooLong);
}

// Why `text` cannot be sent as a chat's message, or null when it can: nothing but white space, `Nothing to send.`, or more than
// MESSAGE_LIMIT code points of the text as it stands, never fewer than hera counts once it has sanitized it, `Too long: at most
// 4000 characters.` Its line breaks are its own (hera's `sanitize.outbound`). It is the chat's composer's rule, and that of his own
// words on a poll of suggested replies, which go into the session as such a message (`replyRefusalOn`).
export function messageRefusal(text: string): string | null {
  if (!NOT_WHITE_SPACE.test(text)) return nothingToSend;
  return longerThan(text, MESSAGE_LIMIT) ? textTooLong : null;
}

// Whether a Reply to `item` is a typed answer into a session's own question: its Reply goes via `native-text` (C8.19).
export function isTypedAnswer(item: Item): boolean {
  return item.escapes.reply?.via === "native-text";
}

// Whether `item` is a question that only John's words answer, and that hera types for him (J189, CC-166): a poll or
// a yes/no with no option he can choose, none at all or every one disabled, whose Reply is enabled and goes via
// `native-text`, and no value of which this build does not know. Every one disabled is the box of a session's
// question that stands at its editor of a typed answer, empty (CC-168), where hera types the label of none of its
// options (since CC-196 she types the label of each that she can, and such an option stays enabled: `tapsAreTyped`):
// each option carries her reason, `The box is at its typed answer: reply in words`, and the Reply is the one way
// to answer it for as long as the box stands so. John, 2026-12-08, of such a question's row while hera could not yet type into it: "it's
// visible in the Inbox but I can't actually answer." Its row says that it takes his words and offers the Reply, and
// its screen has the field in the answers' place (stream/row.ts, stream/rowActions.ts, item/answerBar.ts). A
// question that has an option he can choose and a row for a typed answer besides (C8.19) is none: its options
// answer it, and its Reply stays the sheet's.
export function takesWords(item: Item): boolean {
  const reply = item.escapes.reply;
  return (item.kind === "poll" || item.kind === "yesno") && item.options !== null && item.options.every((option) => !option.enabled)
    && reply !== null && reply.enabled && reply.via === "native-text" && !hasUnknownValues(item);
}

// Whether a tap on an option of `item` is sent as his typed answer, that option's label (J237, CC-196): hera says
// so of the item, `options_via` `native-text`, while the box of its session's question stands at its editor of a
// typed answer, empty, where no list is left to choose from; and an option is there for him to tap. Its options
// then answer it, each by a tap as at the list, and its Reply stays the sheet's: it is no question that only his
// words answer (`takesWords`), which it was until hera took such a tap.
export function tapsAreTyped(item: Item): boolean {
  return item.options_via === "native-text" && item.options !== null && item.options.some((option) => option.enabled);
}

// Whether `item` is a session's own question that lists no option at all, which only his words answer (CC-166;
// J236, CC-197): a poll or a yes/no by its kind, of a session's own call (a `page:` item that names its call, and no
// question that the page itself asks: `direct`, or the call of one that lost it), with an empty list of options,
// no form and no mark that sends it to the terminal. By what the item is and never by its Reply, which a closed
// item has lost: its row in the history is tagged as its row in the stream was. A withheld item, whose options
// are not told, is none until its text is read.
export function asksForWords(item: Item): boolean {
  const call = item.native.tool_use_id;
  return (item.kind === "poll" || item.kind === "yesno") && item.options !== null && item.options.length === 0 && item.form === null
    && item.direct === undefined && item.id.startsWith("page:") && call !== null && !call.startsWith("broker:") && item.marks.needs_pane === null;
}

// From how many code points on a typed answer's field says its count: four fifths of the most it holds.
export const TYPED_COUNT_FROM = 400;

// How many code points of `text` hera counts against a typed answer's limit: what her sanitizer leaves of it.
export function typedLength(text: string): number {
  return [...sanitized(text)].length;
}

// The count a typed answer's field shows under it for `text`, `462 of 500 characters`; null while the text is short of
// TYPED_COUNT_FROM, so that the count comes only near the limit. Past the limit it stands on, with the count as it is.
export function typedCounter(text: string): string | null {
  const count = typedLength(text);
  return count >= TYPED_COUNT_FROM ? typedCount(count, TYPED_LIMIT) : null;
}

// What the field of a typed answer shows under it and whether its Send takes a press, of the text `text`, the line
// `refused` of a Send that hera or the device refused, null for none, and whether a Send is out, `sending`.
// - count: the text's count near its limit and past it (typedCounter); null short of that.
// - line: why the last Send was refused, as it stands, while the text is the one refused; else why this text
//   cannot be sent, a line break, a tab or more than the limit, each in the device's line for it; null for a text
//   that can be sent, and for none at all, of which nothing is said: an empty field's Send is only disabled.
// - canSend: there is a text, it can be sent, and no Send of it is out.
// The limit is hera's (`sanitize.NATIVE_TEXT_MOST`, 500 code points, and one line: C3.3, C8.19), which the gateway
// both refuses at the door and cannot type past; nothing here raises it.
export interface TypedState { count: string | null; line: string | null; canSend: boolean }

export function typedState(text: string, refused: string | null, sending: boolean): TypedState {
  const why = text === "" ? null : typedRefusal(text);
  return { count: typedCounter(text), line: refused ?? why, canSend: text !== "" && why === null && !sending };
}

// Why `text` cannot be sent as a Reply to `item`, or null when it can: a chat's message's rule on a poll of a message's suggested
// replies (CC-234), a typed answer's where it is one, a held call's among them, else a Reply's.
export function replyRefusalOn(item: Item, text: string): string | null {
  if (isSuggestedPoll(item)) return messageRefusal(text);
  return isTypedAnswer(item) ? typedRefusal(text) : replyRefusal(text);
}

// Why a steward's condition cannot be sent, or null when it can: `refusal`
// against 300, its too-long line `Too long: at most 300 characters.` Empty
// and too long are hera's own refusals of a condition, in hera's order. The
// one line is held here as a Reply's is: hera refuses a condition of more
// than one line as 400 `malformed`, which says nothing of the line break,
// keeps a TAB and drops any other control, where the device refuses each at
// the tap with the line that says why.
export function conditionRefusal(text: string): string | null {
  return refusal(text, CONDITION_LIMIT, conditionTooLong);
}

// Whether a session's composer would take `text` as a command, as hera's
// `looks_like_command` reads the text its sanitizer returned, for every tool
// alike (C3.4): its first character that is not white space, once hera's
// removed set is taken out, is `!` or `/`.
export function looksLikeCommand(text: string): boolean {
  const first = NOT_WHITE_SPACE.exec(sanitized(text))?.[0];
  return first === "!" || first === "/";
}
