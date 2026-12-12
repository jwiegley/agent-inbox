// The answer of `GET /v1/history` (C3.2): a page of the items out of the
// stream that carry a reason, newest first, as snapshots, and so with a
// Positron item's text withheld (C1.6), a search's hits among them.
import { asObject, eachOrNull, nat, strOrNull } from "./decode";
import { decodeItem } from "./item";
import type { Item } from "./item";
import type { JsonValue } from "./json";

// One page of the history, or of a search of it.
export interface HistoryResponse {
  // In the page's order. An item that could not be read is null, and costs the page nothing else.
  items: (Item | null)[];
  // What the next page is asked for with, hera's own and opaque; null on the last page.
  next_cursor: string | null;
  // hera's head seq, read beside the page.
  head: number;
}

// The page that `raw` spells, `path` being the place of `raw` in its
// document. Each item is read on its own under its place in `items`, as the
// open items and the rows on screen are (responses.ts, writes.ts): one that
// cannot be read is null and the rest are kept.
export function decodeHistory(raw: JsonValue, path: string = ""): HistoryResponse {
  const answer = asObject(raw, path);
  return {
    items: eachOrNull(answer, "items", path, decodeItem),
    next_cursor: strOrNull(answer, "next_cursor", path),
    head: nat(answer, "head", path),
  };
}
