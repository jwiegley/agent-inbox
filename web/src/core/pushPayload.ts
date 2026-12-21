// The push payload's type and its check (the design, 10.2; the contracts,
// C7.10's payload): what a web push carries once it is decrypted, and the one
// function that says whether a text is such a payload. A push comes through a
// relay that is not hera, so nothing of it is used before all of it was
// taken: a text is a payload whole, or it is none (W5's Review Focus 4).
//
// This file is the service worker's and asks for no other module: the worker
// takes nothing else of the client, and no file of the page takes this one,
// so that the build shares no part between the page's script and the
// worker's, which loads no other. The tag's form and the two paths are
// therefore written here again; test/core/pushPayload.test.ts holds them to
// `isTag` and to the routes' own reading.

// A payload as hera composes it: ten keys. `tag` is the notification's tag,
// `path` the page a tap on the card opens, `badge` the count of what is
// unread when the payload was made, `at` that moment, and `stale` the tags
// of this browser's cards whose items have closed with nothing to say so,
// which the worker takes away (John's J261 of 2026-12-21; CC-232).
export interface PushPayload {
  v: 1;
  kind: "item" | "replacement" | "summary" | "test";
  tag: string;
  title: string;
  body: string;
  level: "active" | "passive" | "time-sensitive";
  path: string;
  badge: number;
  at: string;
  stale: string[];
}

// The longest text that is read at all, counted as the string's own length.
// Hera's payload is at most 3,000 bytes (C7.10), so one of hera's is never
// near it.
export const PUSH_MAX_CHARS = 4_096;

const KINDS = ["item", "replacement", "summary", "test"] as const;
const LEVELS = ["active", "passive", "time-sensitive"] as const;

// A notification tag: 16 lowercase hex digits, and nothing before or after.
const TAG = /^[0-9a-f]{16}$/;

// The two forms of a path that a card may open: the stream's, and an item's,
// which is ITEM_PREFIX and the item's tag.
const STREAM_PATH = "/stream";
const ITEM_PREFIX = "/item/";

// Whether `value` is one of `values`, a string among them.
function oneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return values.some((one) => one === value);
}

// Whether `path` is a path a card may open: exactly `/stream`, or `/item/`
// and sixteen lowercase hex digits. It is compared as it is spelt, with no
// parser: an address, a query, a fragment, a `..`, another case or a space is
// none of the two.
export function isOpenPath(path: unknown): path is string {
  if (typeof path !== "string") return false;
  return path === STREAM_PATH || (path.startsWith(ITEM_PREFIX) && TAG.test(path.slice(ITEM_PREFIX.length)));
}

// The tags that `value` names, a payload's `stale`: a list of strings each of
// the tag's form, copied; none for anything else, as for a payload from
// before J261, which has no such key. A list out of its form is passed over
// whole, as a key beyond the payload's is, so that a push still shows its
// card and takes nothing away.
function staleOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const tags: string[] = [];
  for (const one of value as unknown[]) {
    if (typeof one !== "string" || !TAG.test(one)) return [];
    tags.push(one);
  }
  return tags;
}

// The payload that `text` is, or null: for a text longer than PUSH_MAX_CHARS,
// one that is no JSON, and one that is no object holding every one of the
// nine keys that a card needs, each in its form (a list holds none of them).
// `v` is exactly 1; `kind` and `level` are each one of their words; `tag` has
// the tag's form; `title` and `body` are strings, an empty one too (a
// Positron item's title is empty); `badge` is a safe integer of 0 or more;
// `at` is a string. `path` is one `isOpenPath` takes that agrees with the
// kind and the tag: an item's card and the line of one that closed open that
// very item, the summary and a test the stream. The tenth, `stale`, is the
// tags of the cards to take away (`staleOf`), none where it is absent or out
// of its form. A key beyond the ten is passed over (C0.2), and what is
// returned holds the ten and no other, so nothing a payload carries besides
// them goes any further.
export function checkPush(text: string): PushPayload | null {
  if (text.length > PUSH_MAX_CHARS) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  // The keys the object itself holds, each read once.
  const held = new Map<string, unknown>(Object.entries(parsed));
  const v = held.get("v");
  const kind = held.get("kind");
  const tag = held.get("tag");
  const title = held.get("title");
  const body = held.get("body");
  const level = held.get("level");
  const path = held.get("path");
  const badge = held.get("badge");
  const at = held.get("at");
  if (v !== 1 || !oneOf(KINDS, kind) || typeof tag !== "string" || !TAG.test(tag)) return null;
  if (typeof title !== "string" || typeof body !== "string" || !oneOf(LEVELS, level)) return null;
  if (typeof badge !== "number" || !Number.isSafeInteger(badge) || badge < 0 || typeof at !== "string") return null;
  if (!isOpenPath(path)) return null;
  const own = kind === "item" || kind === "replacement" ? ITEM_PREFIX + tag : STREAM_PATH;
  if (path !== own) return null;
  return { v, kind, tag, title, body, level, path, badge, at, stale: staleOf(held.get("stale")) };
}
