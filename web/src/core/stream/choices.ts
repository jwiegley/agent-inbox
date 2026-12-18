// What the stream's items offer a filter (S5.5): the kinds, hosts and groups
// they hold, each once: the hosts and groups as the gateway sent them, and
// the kinds as the filter knows them (filterKind of filter.ts), which is the
// gateway's kind but for a session's question that lists no option, an
// `ask` (CC-210). The
// filter's sheet draws its choices from these, so that it offers nothing the
// stream does not hold. Of FilterSheet.swift, its `kinds` and `values`,
// carried; the kinds are the ones the items hold, where the native sheet
// lists the contracts' four whether or not the stream holds one.
import { byCodeUnit } from "../lines";
import type { Item } from "../wire/item";
import { filterKind, NAMED_FIRST } from "./filter";

export interface FilterChoices { kinds: string[]; hosts: string[]; groups: string[] }

// The values that are not null, each once, by name: by code unit, as every other list of the stream is sorted (byCodeUnit).
function sorted(values: readonly (string | null)[]): string[] {
  return [...new Set(values.filter((value) => value !== null))].sort(byCodeUnit);
}

// The choices `items` offer: the kinds the filter bar names first, in its
// order (NAMED_FIRST of filter.ts: poll, ask, yesno, chat, notice), then any
// other by name; and the hosts and groups by name. An item with no group
// offers none. An item's kind is read off `whole` of it, the copy that has
// its text where the caller holds one (the model's `whole`), as the filter
// reads it (filterMatches); its host and its group off the item as held.
export function filterChoices(items: readonly Item[], whole: (item: Item) => Item = (item) => item): FilterChoices {
  const kinds = new Set(items.map((item) => filterKind(whole(item))));
  return {
    kinds: [...NAMED_FIRST.filter((kind) => kinds.has(kind)), ...sorted([...kinds].filter((kind) => !NAMED_FIRST.includes(kind)))],
    hosts: sorted(items.map((item) => item.asker.host)),
    groups: sorted(items.map((item) => item.asker.group)),
  };
}
