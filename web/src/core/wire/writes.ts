// The answers of the item reads and of an item's writes (C3.1 to C3.3): the
// 202 of a held write, the hold undone, an item read whole or by its tag, the
// rows on screen, and the chat an item opens. An enumerated value is kept as
// the string it came as (enums.ts), and a key hera may leave out is present
// and null after decoding.
import { DecodeError, arr, asObject, bool, boolOrNull, obj, partOrNull, str, strOrNull, timeOrNull, under } from "./decode";
import { decodeItem, decodeReceipt } from "./item";
import type { Item, Receipt } from "./item";
import type { JsonValue } from "./json";

// The 202 of every held write (C3.1): where the hold ends, and what it carries.
export interface HoldAccepted {
  hold_id: string;
  // When the hold ends; null on a replay whose hold hera keeps no longer:
  // there is nothing to count down to and nothing to undo.
  due_at: string | null;
  // The write the hold carries (C2.3).
  op: string;
  // An item or chat id.
  target: string;
  // For an answer.
  answer_id: string | null;
  // For a Reply and a held Chat (C3.3).
  message_id: string | null;
  // True when the id was already bound and this is the write's current answer (C3.1); false when hera says nothing of it.
  replayed: boolean;
  // The receipt of an answer, a Reply or a held Chat (C3.3); null for the other writes.
  receipt: Receipt | null;
  // For a held Chat, the session's chat, chat:<session>, to open at once (C3.3); null for the other writes.
  chat_id: string | null;
}

// `DELETE /v1/holds/{hold_id}` (C3.3): the hold, undone.
export interface HoldCancelled {
  hold_id: string;
  state: string;
  op: string;
  target: string;
}

// `GET /v1/items/{item_id}` (C3.2), the item whole, its context included; and
// `GET /v1/items?tag=`, the snapshot of the item a tag names.
export interface ItemResponse {
  item: Item;
}

// `GET /v1/items?ids=` (C3.2): the rows on screen, with the text set and no context.
export interface ItemsResponse {
  // In the answer's order. An element that cannot be read is null and costs the others nothing.
  items: (Item | null)[];
}

// `POST /v1/items/{item_id}/chat` where it types nothing (C3.3): the chat the item opens.
export interface ChatOpened {
  // chat:<session>.
  chat_id: string;
  // False when the chat was there already.
  created: boolean;
}

// The 202 that `raw` spells, `path` being the place of `raw` in its document.
// A value out of its form throws a DecodeError that names the place and never
// the value.
export function decodeHoldAccepted(raw: JsonValue, path: string = ""): HoldAccepted {
  const accepted = asObject(raw, path);
  return {
    hold_id: str(accepted, "hold_id", path),
    due_at: timeOrNull(accepted, "due_at", path),
    op: str(accepted, "op", path),
    target: str(accepted, "target", path),
    answer_id: strOrNull(accepted, "answer_id", path),
    message_id: strOrNull(accepted, "message_id", path),
    replayed: boolOrNull(accepted, "replayed", path) ?? false,
    receipt: partOrNull(accepted, "receipt", path, decodeReceipt),
    chat_id: strOrNull(accepted, "chat_id", path),
  };
}

// The hold undone that `raw` spells, `path` being the place of `raw` in its document.
export function decodeHoldCancelled(raw: JsonValue, path: string = ""): HoldCancelled {
  const cancelled = asObject(raw, path);
  return {
    hold_id: str(cancelled, "hold_id", path),
    state: str(cancelled, "state", path),
    op: str(cancelled, "op", path),
    target: str(cancelled, "target", path),
  };
}

// The one item that `raw` spells, `path` being the place of `raw` in its
// document. An item that cannot be read refuses the answer: there is no other
// part of it to keep.
export function decodeItemResponse(raw: JsonValue, path: string = ""): ItemResponse {
  const answer = asObject(raw, path);
  return { item: decodeItem(obj(answer, "item", path), under(path, "item")) };
}

// The rows on screen that `raw` spells, `path` being the place of `raw` in its
// document. Each row is read on its own under its place in `items`, as the
// open items are (responses.ts): one that cannot be read is null and the rest
// are kept.
export function decodeItemsResponse(raw: JsonValue, path: string = ""): ItemsResponse {
  const answer = asObject(raw, path);
  const at = under(path, "items");
  return {
    items: arr(answer, "items", path).map((member, index) => {
      try {
        return decodeItem(member, at + "[" + index + "]");
      } catch (error) {
        if (error instanceof DecodeError) return null;
        throw error;
      }
    }),
  };
}

// `POST /v1/items/{notice_id}/redeliver` and `.../reanswer` (C8.21): the question the notice was about, and the state the act left it in,
// `delivering` for a Try again and `open` for an Answer differently. The state is kept as the string it came as.
export interface Redelivered {
  item_id: string;
  state: string;
}

// The act's answer that `raw` spells, `path` being the place of `raw` in its document.
export function decodeRedelivered(raw: JsonValue, path: string = ""): Redelivered {
  const done = asObject(raw, path);
  return {
    item_id: str(done, "item_id", path),
    state: str(done, "state", path),
  };
}

// The chat opened that `raw` spells, `path` being the place of `raw` in its document.
export function decodeChatOpened(raw: JsonValue, path: string = ""): ChatOpened {
  const opened = asObject(raw, path);
  return {
    chat_id: str(opened, "chat_id", path),
    created: bool(opened, "created", path),
  };
}
