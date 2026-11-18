// What the specs that leave an answer's digest to the gateway's verdict share
// (the design, 7.6; C5.1): an answer of hera's to a read of one item, taken
// apart and changed on its way to the page, and the client's own digest of
// the item it holds, run in Node. What a digest must be is said by the
// client's own function alone, `digestOfItem`, on the item as the client
// decodes it.
import { digestOfItem } from "../../src/core/digest";
import { decodeItem } from "../../src/core/wire/item";
import type { Item } from "../../src/core/wire/item";
import { parseJson } from "../../src/core/wire/json";

// A digest as an answer carries it: 64 lowercase hex digits (C5.1).
export const HEX64 = /^[0-9a-f]{64}$/;
// A digest in form that is no item's.
export const ZEROS = "0".repeat(64);
// The browser's own line in the console for hera's 409, which an answer to a version it does not hold is refused with.
export const CONFLICT_LINE = "Failed to load resource: the server responded with a status of 409 (Conflict)";

// A JSON object's members; what is no object is no answer of hera's that a test changes.
export function objectOf(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("hera's answer holds no object where a test reads one");
  return Object.fromEntries(Object.entries(value));
}

// The item of an answer to a read of one item (C3.2), as the client decodes it.
export function itemOf(answer: unknown): Item {
  return decodeItem(parseJson(JSON.stringify(objectOf(answer)["item"])));
}

// The client's digest of the item of such an answer.
export async function digestOf(answer: unknown): Promise<string> {
  const digest = await digestOfItem(itemOf(answer));
  if (digest === null) throw new Error("the item that hera served has no digest: it is withheld, or has no options");
  return digest;
}

// An answer to a read of one item with `over` in place of those members of its item.
export function withItem(answer: unknown, over: Record<string, unknown>): Record<string, unknown> {
  const whole = objectOf(answer);
  return { ...whole, item: { ...objectOf(whole["item"]), ...over } };
}

// Such an answer as a version of its item that hera does not hold: the item
// under the asker's title `title`, served with the digest that is that
// version's own, which is another than hera's since the digest covers the
// asker's title (C5.1).
export async function underTheTitle(answer: unknown, title: string): Promise<Record<string, unknown>> {
  const titled = withItem(answer, { asker: { ...objectOf(objectOf(objectOf(answer)["item"])["asker"]), title } });
  return withItem(titled, { display_digest: await digestOf(titled) });
}
