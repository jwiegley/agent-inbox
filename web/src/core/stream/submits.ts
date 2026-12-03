// A form's review that asks one thing, to submit what its steps chose.
//
// John's word of 2026-12-03: "I never want to see an Inbox entry whose only
// button is "Submit answers". This should always be automatically submitted
// whenever it occurs, so that I don't have to click that in the Inbox." Such
// an item is no row of the Inbox (model.ts), and the session answers it by
// itself as soon as the device can (session.ts, `#autoSubmit`). Where that
// answer is refused or is undone, the item is listed after all, with its
// button, so that it is never lost unseen.
import type { Item } from "../wire/item";

// The key of the one option of `item` that submits its form, where the item
// is an open review of a form with that option alone, enabled; null for any
// other item.
export function submitOnly(item: Item): string | null {
  if (item.kind !== "poll" && item.kind !== "yesno") return null;
  if (item.form === null || !item.form.review || item.state !== "open") return null;
  const options = item.options ?? [];
  const only = options[0];
  return options.length === 1 && only !== undefined && only.enabled ? only.key : null;
}

// Where an answer stands once it has come to nothing (C1.2's receipt.state):
// taken back by his Undo, dropped with its hold, refused, not known to have
// arrived, or not delivered. A step that hera took reads `sent` or
// `recorded`, and is none of them.
const CAME_BACK: ReadonlySet<string> = new Set(["cancelled", "dropped", "refused", "uncertain", "not_applied", "unconfirmed", "undelivered"]);

// Whether the open item `item` carries an answer that came to nothing: on a
// review, its submit was undone or was not delivered, or the step before it
// was refused and hera put the item at the review by itself (C8.18's
// `other_step`, where the review shows other answers than he chose). Such a
// review is no one's to submit by itself: it is a row with its button on
// every page and every device, whichever of them made the answer, and for
// as long as it is open. hera says it with the item, so a page that was put
// away while he took the submit back reads it too when it is shown again.
export function cameBack(item: Item): boolean {
  return item.state === "open" && item.answer !== null && CAME_BACK.has(item.answer.receipt.state);
}
