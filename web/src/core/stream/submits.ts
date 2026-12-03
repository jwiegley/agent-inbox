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
