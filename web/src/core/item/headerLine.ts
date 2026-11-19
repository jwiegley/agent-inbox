// The lines that head the item screen's scrolling text (S6.2): who asks and
// how long ago, what the item waits for, and the word its context adds to its
// risk. HeaderLine.swift, carried.
import * as L from "../lines";
import { ageLong } from "../stream/ages";
import { NO_MARKS } from "../stream/local";
import { presentRow } from "../stream/row";
import { shortId } from "../wire/ids";
import type { Item } from "../wire/item";
import { parseWireTime } from "../wire/time";

export interface HeaderLine {
  // The kind, with a `!` when the item's risk is not routine, then the asker,
  // the host, the age and the short id: `POLL \u00B7 ares-pipeline \u00B7 hera
  // \u00B7 11m \u00B7 q-2b3b5c`, and `YES/NO ! \u00B7 ingest-worker-2 \u00B7
  // andoria-08 \u00B7 6m \u00B7 q-9f3c0d`.
  first: string;
  // What the item is waiting for, in the dashboard's words (S6.2): `Waiting at
  // a menu for 11 min \u00B7 Claude \u00B7 my-sessions`. Empty for a source
  // that has no such line.
  status: string;
  // `Context mentions push` when the item's action word was found only in its context (S4.6), else null.
  contextMark: string | null;
}

// The dialog of its session's that an item of each source waits at, as the
// status line names it: `Waiting at a {place} for {age}`. A `declared` item, a
// poll its session asked in prose, reads as a `prose-yesno` one does (C8.12).
// A source that is not here waits at no dialog.
const PLACES: ReadonlyMap<string, string> = new Map([
  ["menu", "menu"],
  ["review", "review"],
  ["goal-draft", "goal draft"],
  ["prose-yesno", "prompt"],
  ["declared", "prompt"],
  ["permission", "permission dialog"],
]);

// `value` unless it is null or empty: an asker with no group sends null, and
// an empty one would leave a bare middle dot.
function nonEmpty(value: string | null): string | null {
  return value === null || value === "" ? null : value;
}

// The segments of the status line, by the item's source.
//
// - At a dialog of the session's (PLACES): `Waiting at a {place} for {age}`,
//   then the tool (`Claude`, `Codex` or `Pi`, and one this build does not
//   know as it was sent) and the group, each when the asker has one.
// - A `steward` item: `Q {q-id}`, then `blocks {n} items` when it blocks any.
//   The q-id is in the id too (`stq:<steward>:<q-id>`), for an item whose
//   `native` lacks it.
// - A `discussion` or `conductor` item, and a `page` that is a chat:
//   `Waiting for you for {age}`.
// - A `page` that is a notice, and a `pipeline` item: `since {time}`.
// - Every other source, and a `page` of any other kind: none.
function statusOf(item: Item, sinceMs: number, nowMs: number, timeZone: string): string[] {
  const waited = ageLong(sinceMs, nowMs);
  const place = PLACES.get(item.source);
  if (place !== undefined) {
    const segments = [L.waitingAt(place, waited)];
    const tool = nonEmpty(item.asker.tool);
    if (tool !== null) segments.push(L.toolName(tool));
    const group = nonEmpty(item.asker.group);
    if (group !== null) segments.push(group);
    return segments;
  }
  const since = (): string[] => [L.since(L.hm(sinceMs, timeZone))];
  switch (item.source) {
    case "steward": {
      const segments = [L.stewardQuestion(item.native.q_id ?? shortId(item.id))];
      const blocks = item.blocking.blocks;
      if (blocks !== null && blocks > 0) segments.push(L.blocksItems(blocks));
      return segments;
    }
    case "discussion":
    case "conductor": return [L.waitingForYou(waited)];
    case "page":
      if (item.kind === "chat") return [L.waitingForYou(waited)];
      return item.kind === "notice" ? since() : [];
    case "pipeline": return since();
    default: return [];
  }
}

// The header of `item` as of `nowMs`. `timeZone` is the zone of the clock
// time `since {time}` shows.
//
// `first` takes the kind's tag, the `!`, the title, the host and the age from
// the item's row (presentRow, with none of the device's marks), so a kind
// this build does not know, a Positron item whose text is withheld
// (`Positron item`) and a notice of the gateway's own, which has no title
// (`gateway`), read here as they read there. Every string is as the gateway
// sent it (C0.4).
export function headerLines(item: Item, nowMs: number, timeZone: string): HeaderLine {
  const row = presentRow(item, NO_MARKS, nowMs, timeZone);
  // An item built by hand whose `since` is no time counts as asked now, as its row has it.
  const sinceMs = parseWireTime(item.since) ?? nowMs;
  const contextWord = nonEmpty(item.risk.context_word);
  return {
    first: L.headerFirstLine(row.kindLabel, row.bang, row.title, row.host, row.age, shortId(item.id)),
    status: statusOf(item, sinceMs, nowMs, timeZone).join(" \u00B7 "),
    contextMark: contextWord === null ? null : L.contextMentions(contextWord),
  };
}
