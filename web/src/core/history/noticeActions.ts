// What a notice offers beyond what any item does (S8.3): the batch of
// notices marked read together. NoticeActions.swift, carried, less its `next`,
// which is the line `next` of lines.ts here. This is the one home of the
// batch's rule: the stream's Select reads it, and so does the history.
import type { Item } from "../wire/item";

// The most ids one batch read takes (C3.3, CC-24).
export const MOST_IN_A_BATCH = 200;

// Whether `items` can be marked read together, under one hold and one Undo
// (C3.3): notices only, at most 200, and at least one, since a hold's target
// is an item (C2.3). hera refuses a list with any other kind of item,
// `notices_only`.
export function canBatch(items: readonly Item[]): boolean {
  return items.length > 0 && items.length <= MOST_IN_A_BATCH && items.every((item) => item.kind === "notice");
}
