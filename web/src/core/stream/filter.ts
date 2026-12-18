// A filter on the stream (S5.5): by kind, host or group, or to risky items. A part that is empty or null does not narrow, and an item
// must match every part that is set. StreamFilter.swift, carried.
//
// A filter changes which rows show and nothing that is counted: the title,
// the sections' headers and the badge count the rows the Inbox lists whatever
// it hides, and the model's filter bar says how many rows it hides.
import { asksForWords } from "../item/replyText";
import { askTag, byCodeUnit, kindTag, riskyFilterWord } from "../lines";
import type { Item } from "../wire/item";

export interface StreamFilter {
  // The kinds to show, each as the filter knows it (filterKind): as the gateway writes it, and `ask`; none shows every kind.
  kinds: readonly string[];
  // The asker's host.
  host: string | null;
  // The asker's agent-deck group.
  group: string | null;
  // Only the items the row marks `!`: those whose `risk.level` is not
  // routine, a level this build does not know included.
  riskyOnly: boolean;
}

// Own (CC-210). The filter's kind for a session's question that lists no
// option and that only his words answer (`asksForWords` of
// item/replyText.ts), which its row tags `ASK` and not `POLL` (J236, CC-197;
// `askTag` of lines.ts). It is the filter's alone: on the wire the item is a
// poll still, or a yes/no, and hera writes no kind of this name. Were she to
// write one, its rows would be tagged `ASK` as these are (kindTag), and the
// filter would show them with these.
export const ASK_KIND = "ask";

// The kinds the filter bar names first, in its order, each by its tag
// (filterKindTag); the filter's sheet lists its kinds in the same order
// (choices.ts). The ask stands after the poll, which it was until CC-210.
export const NAMED_FIRST: readonly string[] = ["poll", ASK_KIND, "yesno", "chat", "notice"];

// The kind `item` is filtered by: `ask` for a session's question that lists
// no option, whatever its kind on the wire, and else the wire's kind. So
// `poll` is the polls that offer options, and `yesno` the dialogs that do.
// It reads what the row's tag reads, of the same item: a withheld item,
// whose options are not told, is the kind hera wrote until the copy with its
// text is read (C1.6), and nothing is asked of hera to know it sooner.
export function filterKind(item: Item): string {
  return asksForWords(item) ? ASK_KIND : item.kind;
}

// A filter's kind as the bar and the sheet name it: the row's own tag for
// it, `ASK` for the ask and the kind's tag for every other.
export function filterKindTag(kind: string): string {
  return kind === ASK_KIND ? askTag : kindTag(kind);
}

// Whether `filter` shows `item`. `read` is the copy of the item that has
// its text, where the caller holds one (the model's `whole`), and the item
// itself otherwise: the kind alone is read off it, as the row's tag is, and
// every other part off the item as it is held.
export function filterMatches(filter: StreamFilter, item: Item, read: Item = item): boolean {
  if (filter.kinds.length > 0 && !filter.kinds.includes(filterKind(read))) return false;
  if (filter.host !== null && item.asker.host !== filter.host) return false;
  if (filter.group !== null && item.asker.group !== filter.group) return false;
  if (filter.riskyOnly && item.risk.level === "routine") return false;
  return true;
}

// What the filter bar names: the parts that are set, joined with `, `. The
// kinds come first as their tags, `POLL`, `ASK`, `YES/NO`, `CHAT` and
// `NOTICE` in that order, then any other kind, uppercased and in order, each
// once; then the host, the group and `risky`.
export function filterLabel(filter: StreamFilter): string {
  const parts = NAMED_FIRST.filter((kind) => filter.kinds.includes(kind)).map(filterKindTag);
  const others = new Set(filter.kinds.filter((kind) => !NAMED_FIRST.includes(kind)).map(filterKindTag));
  parts.push(...[...others].sort(byCodeUnit));
  for (const part of [filter.host, filter.group]) if (part !== null) parts.push(part);
  if (filter.riskyOnly) parts.push(riskyFilterWord);
  return parts.join(", ");
}
