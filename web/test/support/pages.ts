// What hera answers a sync with, for the tests: C2.4's page, an item event of
// the log, the same event as the stream's frame, and C0.6's refusal. Each is
// the JSON document as the wire would carry it, so that the code under test
// reads it through its own decoders.
import { decodeEvent } from "../../src/core/wire/events";
import { decodeItem } from "../../src/core/wire/item";
import type { Item } from "../../src/core/wire/item";
import { parseJson } from "../../src/core/wire/json";
import { fixture } from "./node";

// The counts of the cache tests' page (cache.test.ts): what a page here carries unless it is given others.
const COUNTS = { unread: 2, blocking: 1, rest: 1, badge: 1, check: 0, unreachable: {} };

// The three characters a reader could take for line ends, which C0.2 has the
// gateway escape on a `data:` line: U+0085, U+2028 and U+2029.
const LINE_ENDS = new RegExp("[" + String.fromCharCode(0x85, 0x2028, 0x2029) + "]", "g");

// The answer of `GET /v1/sync` (C2.4), every key present. The audit page is
// empty, its base seq 0 and 64 zeros, as before any prune; `more` says whether
// `next` is short of `head`. Unless given: no events, the counts above, no
// health, an empty roster, and C2.4's own `server_time`.
export function syncPage(p: { events?: unknown[]; next: number; head: number; counts?: unknown; health?: unknown; roster?: unknown[]; serverTime?: string }): unknown {
  return {
    events: p.events ?? [],
    next: p.next,
    head: p.head,
    more: p.next < p.head,
    audit: { records: [], head: 0, more: false, base: { seq: 0, hash: "0".repeat(64) } },
    roster: p.roster ?? [],
    counts: p.counts ?? COUNTS,
    health: p.health ?? null,
    server_time: p.serverTime ?? "2026-11-07T22:20:05.311Z",
  };
}

// An `item` event of the log (C2.1) at `seq`: its data is the wire sample
// `name` with its own `seq` set to the event's, and the keys of `overrides` in
// place of the sample's.
export function itemEvent(seq: number, name: string, overrides: object = {}): unknown {
  const sample: unknown = JSON.parse(fixture(name));
  if (typeof sample !== "object" || sample === null) throw new Error("the wire sample " + name + " is no object");
  return { seq, at: "2026-11-07T22:20:05.000Z", type: "item", data: { ...sample, seq, ...overrides } };
}

// A log event as the stream's frame text (C2.4): `id:` its seq, `event:` its
// type, `data:` the whole event as compact JSON on one line, and the blank
// line that ends the frame.
export function sseOf(event: unknown): string {
  const { seq, type } = event as { seq: number; type: string };
  const data = JSON.stringify(event).replace(LINE_ENDS, (character) => "\\u" + character.charCodeAt(0).toString(16).padStart(4, "0"));
  return "id: " + String(seq) + "\nevent: " + type + "\ndata: " + data + "\n\n";
}

// A decoded sample, with the keys of `overrides` in place of its own.
export function item(name: string, overrides: Partial<Item> = {}): Item {
  return { ...decodeItem(parseJson(fixture(name))), ...overrides };
}

// The items of the sample `name` as a sync serves them, in the order of its
// events: each event's sample with the event's seq as its own and no context.
export function manifest(name: string): Item[] {
  return (parseJson(fixture(name)) as { events: { seq: number; item: string }[] }).events.map((entry) => {
    const event = decodeEvent(parseJson(JSON.stringify(itemEvent(entry.seq, entry.item, { context: null }))));
    if (event.payload.type !== "item") throw new Error("the sample " + entry.item + " did not read as an item");
    return event.payload.item;
  });
}

// The item `id` of `items`, with the keys of `overrides` in place of its own.
export function from(items: Item[], id: string, overrides: Partial<Item> = {}): Item {
  const found = items.find((one) => one.id === id);
  if (found === undefined) throw new Error("the sample has no item " + id);
  return { ...structuredClone(found), ...overrides };
}

// C0.6's body for a refusal of that code, with hera's line for it.
export function refusal(code: string, reason: string): unknown {
  return { error: { code, reason, args: {}, retry_after_s: null } };
}
