// What a row's press is made on (the design, 7.6 item 4): the version of the
// row as it is drawn, so that what is sent is the digest of the words John
// saw in the row, whatever the session holds by then.
//
// The list draws each row from the newest version of its item, anew when
// that changed (drawn.ts), so no version is kept from one press to the next:
// each press has copies of its own, which nothing keeps once the flow has
// the version. A screen that kept them would hold a Positron row's fetched
// title, ask and options through the cover and the idle purge (C1.6; the
// screens' review, U5 and U16).
import { ItemCopies } from "../item/copies";
import type { Shown } from "../item/copies";
import type { Item } from "../wire/item";

// The version of a row drawn from `item`, for one press: a copy of its own,
// made by copies that are not kept.
export function rowVersion(item: Item): Shown<Item> {
  return new ItemCopies().show(item);
}
