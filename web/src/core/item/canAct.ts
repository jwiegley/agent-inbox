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

// Whether `option` refuses: its label begins with the word `no` or `cancel`,
// in any case. `\b` is the boundary between a word character (an ASCII
// letter or digit, or `_`) and any other, so `No, then chat` and `Cancel`
// refuse, and `Nope` and `Cancelled` do not. An option without a label does
// not.
export function isRefusing(option: ItemOption): boolean {
  return option.label !== null && /^(no|cancel)\b/i.test(option.label);
}
