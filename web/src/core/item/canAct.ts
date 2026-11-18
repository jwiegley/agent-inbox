// What the device may do with an item as it holds it: whether it can act on
// it at all, which session's pane it opens, and which of its options refuses.
// Item.deviceCanAct, PaneSession and AnswerBar.isRefusing of the native app,
// carried.
import { digestDocument } from "../digest";
import { hasUnknownValues } from "../wire/item";
import type { Item, ItemOption } from "../wire/item";

// Whether the device holds all it needs to act on the item (S5.6, S6.4): it
// holds no value this build does not know, the item does not need the pane,
// it is not withheld, and its digest can be computed, which a Positron item's
// can only once its text is fetched. This is the one source of these
// conditions for every path to an answer: the row's swipes and keys, the item
// screen's answer bar, the outbox and the flow's refusal. Without it a row
// offers no full swipe and no answer. Risk is not among them: each path
// decides that for itself.
export function deviceCanAct(item: Item): boolean {
  return !hasUnknownValues(item) && item.marks.needs_pane === null && !item.withheld && digestDocument(item) !== null;
}

// The session whose pane an item opens (S6.9): the session that asks it,
// `asker.session_id`, on the asker's own host; null for an item no session
// asks, as the gateway's own notices, which have no pane. This is the one rule
// for whether an item has a pane: a chat part that names a session the asker
// does not is no pane.
export function paneSession(item: Item): string | null {
  return item.asker.session_id;
}

// The option a digit names among `options`, an item's options in the
// producer's order; `index` is the digit less one, as the key map gives it
// (`choose`). This is the one rule for a digit, on the item's screen and on
// the stream's selected row.
//
// An option's key is the router's number, a steward's letter or a declared
// poll's letter (C1.2), and the gateway serves a router's options under the
// pane's own numbers with the escape rows left out, so the numbers can have
// a gap: Pi's goal draft is keyed 1 and 3. Where any option's key is a
// decimal number's text, a digit therefore names the option whose key is
// exactly that digit's text, and no option where none carries it; it is
// never read as a place there, so that the number a button shows is the key
// that answers it, and the digit means on the keyboard what it means in the
// pane (S6.2). Only where no key is a number, among letters, is a digit the
// option's place. Null for an index that is no whole number from 0, and for
// a digit that names no option; whether the option is enabled is the
// caller's to judge.
export function optionAtDigit(options: readonly ItemOption[], index: number): ItemOption | null {
  if (!Number.isInteger(index) || index < 0) return null;
  if (!options.some((option) => /^[0-9]+$/.test(option.key))) return options[index] ?? null;
  const digit = String(index + 1);
  return options.find((option) => option.key === digit) ?? null;
}

// Whether `option` refuses: its label begins with one of the words `no`,
// `cancel`, `deny` or `reject`, in any case. They are the four words by
// which the gateway classes a menu of two options as a yes/no, its second
// option refusing (gateway/agent_inbox/shape/cards.py, `_REFUSING`: `Allow
// once / Deny` is a yes/no there), so that such an item has its refusing
// option here too: N picks it, and a risky or protected yes/no shows it
// first (S6.4). The native app and the plan read `no` and `cancel` alone.
// `\b` is the boundary between a word character (an ASCII letter or digit,
// or `_`) and any other, so `No, then chat`, `Cancel` and `Deny` refuse, and
// `Nope`, `Cancelled` and `Denying` do not. An option without a label does
// not.
export function isRefusing(option: ItemOption): boolean {
  return option.label !== null && /^(no|cancel|deny|reject)\b/i.test(option.label);
}
