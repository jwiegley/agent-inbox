// A filter on the stream (S5.5): by kind, host, group, steward or topic, or
// to risky items. A part that is empty or null does not narrow, and an item
// must match every part that is set. StreamFilter.swift, carried.
//
// A filter changes which rows show and nothing that is counted: the title,
// the sections' headers and the badge come from the gateway's `counts` whatever it
// hides, and the model's filter bar says how many rows it hides.
import { byCodeUnit, kindTag, riskyFilterWord, topicFilterWord } from "../lines";
import type { Item } from "../wire/item";

export interface StreamFilter {
  // The kinds to show, as the gateway writes them; none shows every kind.
  kinds: readonly string[];
  // The asker's host.
  host: string | null;
  // The asker's agent-deck group.
  group: string | null;
  // The asker's steward.
  steward: string | null;
  // The asker's topic: the steward's channel, without its `+`.
  topic: string | null;
  // Only the items the row marks `!`: those whose `risk.level` is not
  // routine, a level this build does not know included.
  riskyOnly: boolean;
}

// The kinds the filter bar names first, in its order, each by its tag
// (kindTag); the filter's sheet lists its kinds in the same order (choices.ts).
export const NAMED_FIRST: readonly string[] = ["poll", "yesno", "chat", "notice"];

export function filterMatches(filter: StreamFilter, item: Item): boolean {
  if (filter.kinds.length > 0 && !filter.kinds.includes(item.kind)) return false;
  if (filter.host !== null && item.asker.host !== filter.host) return false;
  if (filter.group !== null && item.asker.group !== filter.group) return false;
  if (filter.steward !== null && item.asker.steward !== filter.steward) return false;
  if (filter.topic !== null && item.asker.topic !== filter.topic) return false;
  if (filter.riskyOnly && item.risk.level === "routine") return false;
  return true;
}

// What the filter bar names: the parts that are set, joined with `, `. The
// kinds come first as their tags, `POLL`, `YES/NO`, `CHAT` and `NOTICE` in
// that order, then any other kind, uppercased and in order, each once; then
// the host, the group, the steward, `+<topic>` and `risky`.
export function filterLabel(filter: StreamFilter): string {
  const parts = NAMED_FIRST.filter((kind) => filter.kinds.includes(kind)).map(kindTag);
  const others = new Set(filter.kinds.filter((kind) => !NAMED_FIRST.includes(kind)).map(kindTag));
  parts.push(...[...others].sort(byCodeUnit));
  for (const part of [filter.host, filter.group, filter.steward, filter.topic === null ? null : topicFilterWord(filter.topic)])
    if (part !== null) parts.push(part);
  if (filter.riskyOnly) parts.push(riskyFilterWord);
  return parts.join(", ");
}
