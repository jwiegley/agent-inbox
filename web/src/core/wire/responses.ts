// The answers of the calls this plan makes besides the sync (C3): the open
// items, read after a resync, and the pairing's 202. The answers of the other
// calls join this file with the plans that build those calls.
import { DecodeError, arr, asObject, int, str, strArr, strOrNull, under } from "./decode";
import { isDeviceId } from "./ids";
import { decodeItem } from "./item";
import type { Item } from "./item";
import type { JsonObject, JsonValue } from "./json";

// `GET /v1/items?state=open` (C3.2): the snapshots, text withheld for Positron
// items, and the `head` read in the same transaction, which the client resumes
// `/v1/sync` from after a resync (C2.5).
export interface OpenItemsResponse {
  // In the answer's order. An item that could not be read is null, and costs the answer nothing else.
  items: (Item | null)[];
  head: number;
}

// `POST /v1/pair` (C6.2): the 202. The device is `pending` until the terminal confirms.
export interface PairAccepted {
  // 12 lowercase hex, assigned by the gateway.
  device_id: string;
  state: string;
  // A web device awaits `terminal` alone (the design's 5.3).
  awaiting: string[];
  // Six digits, which the page computes for itself and compares (C6.3; the design's 5.2).
  comparison_code: string;
  gateway: string | null;
  // `prod` or `dev`.
  env: string | null;
}

// The items of a list, each read on its own under its place in `items`. One
// that cannot be read is null and the rest are kept.
function decodeItems(answer: JsonObject, path: string): (Item | null)[] {
  const at = under(path, "items");
  return arr(answer, "items", path).map((member, index) => {
    try {
      return decodeItem(member, at + "[" + index + "]");
    } catch (error) {
      if (error instanceof DecodeError) return null;
      throw error;
    }
  });
}

// The open items that `raw` spells, `path` being the place of `raw` in its document.
export function decodeOpenItems(raw: JsonValue, path: string = ""): OpenItemsResponse {
  const answer = asObject(raw, path);
  return {
    items: decodeItems(answer, path),
    head: int(answer, "head", path),
  };
}

// The string under `key`, which must pass `test`: a value out of its form is dataCorrupted at its place.
function formed(parent: JsonObject, key: string, path: string, test: (text: string) => boolean): string {
  const text = str(parent, key, path);
  if (!test(text)) throw new DecodeError("dataCorrupted", under(path, key));
  return text;
}

// Six ASCII digits, the comparison code's one form (C6.3).
function isComparisonCode(text: string): boolean {
  return /^[0-9]{6}$/.test(text);
}

// The pairing's answer that `raw` spells, `path` being the place of `raw` in
// its document. It is checked before it is believed: the device id must be one
// (C0.5), since it joins the key id of every later request, and the comparison
// code must be six digits, since it is compared with the page's own and shown.
export function decodePairAccepted(raw: JsonValue, path: string = ""): PairAccepted {
  const answer = asObject(raw, path);
  return {
    device_id: formed(answer, "device_id", path, isDeviceId),
    state: str(answer, "state", path),
    awaiting: strArr(answer, "awaiting", path),
    comparison_code: formed(answer, "comparison_code", path, isComparisonCode),
    gateway: strOrNull(answer, "gateway", path),
    env: strOrNull(answer, "env", path),
  };
}
