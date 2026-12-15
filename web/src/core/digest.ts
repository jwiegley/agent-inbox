// The display digest (C5.1; the design's 7.6): the SHA-256, as 64 lowercase
// hex, of the canonical JSON (C5.2) of what the page showed and what an answer
// will touch. An answer carries it; the gateway computes its own from the item
// as it stands and refuses a mismatch with "Item changed: look again.", so a
// tap is bound to the text John read and to the session he means to answer.
import { canonicalBytes } from "./canonical";
import { toHex } from "./wire/hex";
import type { Item } from "./wire/item";
import type { JsonValue } from "./wire/json";

// C5.1's object for `item`, every key present. It is the gateway's
// display_doc (gateway/agent_inbox/model.py) on every shape of an item, those
// the gateway's own shapers do not make today included: the gateway computes
// its digest from the item as it stands and is the judge of an answer's, so
// the client decides nothing here that the gateway does not.
//
// - v: 1.
// - id, kind and ask.
// - options: {key, label} for every option, enabled or not, in the order the
//   item lists them; [] when there are none. Descriptions and stars are left
//   out, as C5.1 lists only keys and labels.
// - command: {text, warning} when the item has a command, whatever its
//   source, else null.
// - asker: {session_id, title, host}.
// - router: {row_id, question_index, fingerprint} when the item has a
//   native.router_id, whatever the family of its id, else null. The index
//   and the fingerprint go in as they stand, a null as null.
// - binding: the chat's discussion binding, else null.
//
// Each string goes in as the item holds it, which is as it arrived (C5.2's
// rule 5): nothing here normalizes or trims one.
//
// null means the item cannot be answered from what the page holds, which is
// where the gateway has no document either: the item is withheld (a Positron
// item before its text is fetched, C1.6), or it is not withheld and has no
// options at all, which C1.1 gives to a withheld item alone.
export function digestDocument(item: Item): JsonValue | null {
  if (item.withheld || item.options === null) return null;
  const native = item.native;
  return {
    v: 1,
    id: item.id,
    kind: item.kind,
    ask: item.ask,
    options: item.options.map((option) => ({ key: option.key, label: option.label })),
    command: item.command === null ? null : { text: item.command.text, warning: item.command.warning },
    asker: { session_id: item.asker.session_id, title: item.asker.title, host: item.asker.host },
    router: native.router_id === null ? null : { row_id: native.router_id, question_index: native.question_index, fingerprint: item.fingerprint },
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

// The document of a form that is answered whole (C8.30; the forms' design,
// A2): what the one write of all its answers is bound to beside the display
// digest, every question of the form and every option he could have chosen,
// as the page drew them. It is the gateway's form_doc
// (gateway/agent_inbox/model.py):
//
// - v: 1, and the item's id.
// - questions: for every question of the form, those the dialog already
//   holds an answer for among them, in order: its `ask`; {key, label} for
//   every option in the order listed, a disabled one too; `select`, null or
//   `many` as served; and `typed`.
//
// A question's context, its risk and what was answered are not in it, so the
// document is the same in an event and in the fetch of the one item, and at
// every step of the form: where the answers begin goes beside it (`from`).
// Null where the item says no questions: a form answered a step at a time,
// an item that is no form, and a withheld item, whose questions are words.
export function formDigestDocument(item: Item): JsonValue | null {
  const questions = item.form === null || item.withheld ? null : item.form.questions;
  if (questions === null) return null;
  return {
    v: 1,
    id: item.id,
    questions: questions.map((question) => ({
      ask: question.ask,
      options: question.options.map((option) => ({ key: option.key, label: option.label })),
      select: question.select,
      typed: question.typed,
    })),
  };
}

// The digest of the form's document, or null where the item says no questions.
export async function formDigestOfItem(item: Item): Promise<string | null> {
  const covered = formDigestDocument(item);
  return covered === null ? null : digestOf(covered);
}

// The digest the gateway served with the item. This is the only read of it
// under src (7.6 item 5), and it stays in this file: the two functions below
// compare it and hand back a boolean, never the value. An answer carries the
// digest computed here, never the served one, which sent back would be
// accepted and would have bound nothing.
function servedDigest(item: Item): string {
  return item.display_digest;
}

// Whether the page's own digest of the item differs from the one the gateway
// served with it; false for an item that has no document. This is C5.1's check
// for a development build.
export async function servedDigestDiffers(item: Item): Promise<boolean> {
  const computed = await digestOfItem(item);
  return computed !== null && computed !== servedDigest(item);
}

// Whether the gateway served the two snapshots with the same digest: what an
// answer would touch is then the same in both, as the gateway reads them. A
// snapshot that differs from the one on screen is CC-12's "Changed". A
// withheld snapshot has no document to compute and is compared all the same.
export function sameServedDigest(a: Item, b: Item): boolean {
  return servedDigest(a) === servedDigest(b);
}
