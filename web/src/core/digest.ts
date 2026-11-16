// The display digest (C5.1; the design's 7.6): the SHA-256, as 64 lowercase
// hex, of the canonical JSON (C5.2) of what the page showed and what an answer
// will touch. An answer carries it; the gateway computes its own from the item
// as it stands and refuses a mismatch with "Item changed: look again.", so a
// tap is bound to the text John read and to the session he means to answer.
import { canonicalBytes } from "./canonical";
import { toHex } from "./wire/hex";
import { isRouterCard } from "./wire/item";
import type { Item } from "./wire/item";
import type { JsonValue } from "./wire/json";

// C5.1's object for `item`, every key present:
//
// - v: 1.
// - id, kind and ask.
// - options: {key, label} for every option, enabled or not, in the order the
//   item lists them; [] when there are none. Descriptions and stars are left
//   out, as C5.1 lists only keys and labels.
// - command: {text, warning} for a permission dialog that has one, else null.
// - asker: {session_id, title, host}.
// - router: {row_id, question_index, fingerprint} for a router card, else
//   null. An unset question_index is 0, as for a card that is no form (C1.2).
// - binding: the chat's discussion binding, else null.
//
// Each string goes in as the item holds it, which is as it arrived (C5.2's
// rule 5): nothing here normalizes or trims one.
//
// null means the item cannot be answered from what the page holds: it is
// withheld (a Positron item before its text is fetched, C1.6), or it is a
// router card without the native.router_id or the fingerprint that its router
// member needs.
export function digestDocument(item: Item): JsonValue | null {
  if (item.withheld) return null;
  let router: JsonValue = null;
  if (isRouterCard(item)) {
    if (item.native.router_id === null || item.fingerprint === null) return null;
    router = { row_id: item.native.router_id, question_index: item.native.question_index ?? 0, fingerprint: item.fingerprint };
  }
  let command: JsonValue = null;
  if (item.source === "permission" && item.command !== null) command = { text: item.command.text, warning: item.command.warning };
  return {
    v: 1,
    id: item.id,
    kind: item.kind,
    ask: item.ask,
    options: (item.options ?? []).map((option) => ({ key: option.key, label: option.label })),
    command,
    asker: { session_id: item.asker.session_id, title: item.asker.title, host: item.asker.host },
    router,
    binding: item.chat === null ? null : item.chat.binding,
  };
}

// The SHA-256 of the value's canonical JSON (C5.2), as 64 lowercase hex. The
// value is a document of digestDocument, or any other JSON value.
export async function digestOf(value: JsonValue): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", canonicalBytes(value))));
}

// The digest of the item's document, or null when the item cannot be answered.
export async function digestOfItem(item: Item): Promise<string | null> {
  const covered = digestDocument(item);
  return covered === null ? null : digestOf(covered);
}

// Whether the page's own digest of the item differs from the one the gateway
// served with it; false for an item that has no document. This is C5.1's check
// for a development build, and the only read of the served digest under src
// (7.6 item 5): an answer carries the digest computed here, never the served
// one, which sent back would be accepted and would have bound nothing.
export async function servedDigestDiffers(item: Item): Promise<boolean> {
  const computed = await digestOfItem(item);
  return computed !== null && computed !== item.display_digest;
}
