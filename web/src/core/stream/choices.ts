// What the stream's items offer a filter (S5.5): the kinds, hosts, groups,
// stewards and topics they hold, as the gateway sent them, each once. The
// filter's sheet draws its choices from these, so that it offers nothing the
// stream does not hold. Of FilterSheet.swift, its `kinds` and `values`,
// carried; the kinds are the ones the items hold, where the native sheet
// lists the contracts' four whether or not the stream holds one.
import type { Item } from "../wire/item";

export interface FilterChoices { kinds: string[]; hosts: string[]; groups: string[]; stewards: string[]; topics: string[] }

// The kinds the sheet names first, in its order, as the filter bar does (filter.ts).
const NAMED_FIRST: readonly string[] = ["poll", "yesno", "chat", "notice"];

// By code unit, as every other list of the stream is sorted: whatever the browser's locale.
function byName(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// The values that are not null, each once, by name.
function sorted(values: readonly (string | null)[]): string[] {
  return [...new Set(values.filter((value) => value !== null))].sort(byName);
}

// The choices `items` offer: the kinds in the order poll, yesno, chat,
// notice, then any other by name; and the hosts, groups, stewards and
// topics by name. An item with no group, steward or topic offers none.
export function filterChoices(items: readonly Item[]): FilterChoices {
  const kinds = new Set(items.map((item) => item.kind));
  return {
    kinds: [...NAMED_FIRST.filter((kind) => kinds.has(kind)), ...sorted([...kinds].filter((kind) => !NAMED_FIRST.includes(kind)))],
    hosts: sorted(items.map((item) => item.asker.host)),
    groups: sorted(items.map((item) => item.asker.group)),
    stewards: sorted(items.map((item) => item.asker.steward)),
    topics: sorted(items.map((item) => item.asker.topic)),
  };
}
