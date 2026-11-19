// What the gateway's event log carries (C2.1): the event, and of its payloads
// the chat message (C2.2) and the hold (C2.3); the item and the device have
// files of their own. Beside them the stream's `fleet` frame (C2.4). The keys
// are the wire's own, in the tables' order.
import { DecodeError, asObject, bool, int, json, nat, partOrNull, str, strArr, strOrNull, time, timeOrNull, under } from "./decode";
import type { Read } from "./decode";
import { decodeDevice } from "./device";
import type { Device } from "./device";
import { isItemId } from "./ids";
import { decodeItem, decodeReason } from "./item";
import type { Item, Reason } from "./item";
import type { JsonObject, JsonValue } from "./json";

// Where a message of John's stands (C2.2).
export interface Delivery {
  state: string;
  // The turn's recorded wait, when it has one.
  wait: string | null;
  // The line shown under the message, from C11.4. The gateway composes it and it is shown as it stands.
  line: string | null;
  hold_id: string | null;
  due_at: string | null;
  saved_at: string | null;
  sent_at: string | null;
  replied_at: string | null;
  // True when Send again is offered.
  resend: boolean;
}

// A message in a chat (C2.2).
export interface ChatMessage {
  // `chat:<session>`.
  chat_id: string;
  // The device's UUID for John's own messages; for the gateway's, `m-` and the seq of the message's first event.
  message_id: string;
  seq: number;
  rev: number;
  // `agent`, `john`, or `other`.
  from: string;
  // For John's messages `app`, `ha`, `discord` or `pane`; for `other`, `pane` or `session`.
  via: string | null;
  // For John's messages sent from a device.
  device_id: string | null;
  at: string;
  // As received, never normalized (C0.4). Null when withheld, and on a divider.
  text: string | null;
  // How `text` is written: only `markdown` is rendered as Markdown (C0.4).
  format: string;
  // The question the agent's message ends with. Null when withheld.
  ask: string | null;
  // The message's discussion id; null on the direct route.
  binding: string | null;
  // `restarted`, `fresh-context` or `binding-lost`, for a message that stands for a break and has no text.
  divider: string | null;
  after_other_input: boolean;
  // John's messages only.
  delivery: Delivery | null;
  withheld: boolean;
}

// A write held for its Undo window (C2.3).
export interface Hold {
  hold_id: string;
  device_id: string;
  op: string;
  // An item or chat id.
  target: string;
  // The ids of a batch, else null.
  targets: string[] | null;
  state: string;
  due_at: string;
  // Why a hold was dropped (`Not sent: gateway restarted`); its text is shown as it stands.
  reason: Reason | null;
}

// What an event carries, by its type (C2.1).
export type EventPayload =
  // An item snapshot: `context` null, the text set withheld for a Positron item.
  | { type: "item"; item: Item }
  // A chat message, or a change to one.
  | { type: "message"; message: ChatMessage }
  // A hold placed, applied, cancelled or dropped.
  | { type: "hold"; hold: Hold }
  // A pairing, an approval, a revocation, or a rekey's turn.
  | { type: "roster"; device: Device }
  // A type this build does not list, by its name. The event is passed over; the cursor still moves.
  | { type: "unknown"; name: string }
  // A listed type whose data could not be read: the kind of the decoding error
  // and where it arose (`dataCorrupted at data.since`), never the value it
  // refused, which can be a Positron item's text (C1.6). Passed over like an
  // unknown one, but for this: `itemId` is the id of the item that an `item`
  // event's data names, read by itself where it is an item's id, and null
  // otherwise, so that a snapshot the page keeps of that item is not left
  // standing as if it were the item (C0.2).
  | { type: "undecodable"; what: string; itemId: string | null };

// One entry of the gateway's event log (C2.1): `{"seq", "at", "type", "data"}`, the data read into `payload`.
export interface WireEvent {
  // From 1, only increasing; compaction leaves gaps.
  seq: number;
  at: string;
  // As sent, whether or not this build lists it.
  type: string;
  payload: EventPayload;
}

// The stream's `fleet` frame (C2.4): the fleet's revision and the gateway's clock, and nothing else.
export interface FleetFrame {
  fleet_rev: number;
  at: string;
}

const decodeDelivery: Read<Delivery> = (raw, at) => ({
  state: str(raw, "state", at),
  wait: strOrNull(raw, "wait", at),
  line: strOrNull(raw, "line", at),
  hold_id: strOrNull(raw, "hold_id", at),
  due_at: timeOrNull(raw, "due_at", at),
  saved_at: timeOrNull(raw, "saved_at", at),
  sent_at: timeOrNull(raw, "sent_at", at),
  replied_at: timeOrNull(raw, "replied_at", at),
  resend: bool(raw, "resend", at),
});

// The chat message that `raw` spells, `path` being the place of `raw` in its
// document. A value of `from`, of `format` or of a delivery's state that this
// build does not list is kept as the string it is.
export function decodeChatMessage(raw: JsonValue, path: string = ""): ChatMessage {
  const message = asObject(raw, path);
  return {
    chat_id: str(message, "chat_id", path),
    message_id: str(message, "message_id", path),
    seq: nat(message, "seq", path),
    rev: nat(message, "rev", path),
    from: str(message, "from", path),
    via: strOrNull(message, "via", path),
    device_id: strOrNull(message, "device_id", path),
    at: time(message, "at", path),
    text: strOrNull(message, "text", path),
    format: str(message, "format", path),
    ask: strOrNull(message, "ask", path),
    binding: strOrNull(message, "binding", path),
    divider: strOrNull(message, "divider", path),
    after_other_input: bool(message, "after_other_input", path),
    delivery: partOrNull(message, "delivery", path, decodeDelivery),
    withheld: bool(message, "withheld", path),
  };
}

// The hold that `raw` spells, `path` being the place of `raw` in its document.
export function decodeHold(raw: JsonValue, path: string = ""): Hold {
  const hold = asObject(raw, path);
  return {
    hold_id: str(hold, "hold_id", path),
    device_id: str(hold, "device_id", path),
    op: str(hold, "op", path),
    target: str(hold, "target", path),
    targets: json(hold, "targets", path) === null ? null : strArr(hold, "targets", path),
    state: str(hold, "state", path),
    due_at: time(hold, "due_at", path),
    reason: partOrNull(hold, "reason", path, decodeReason),
  };
}

// The reader of the `data` of an event of `type`, at the data's own place; null for a type this build does not list.
function dataReader(type: string): ((data: JsonValue, at: string) => EventPayload) | null {
  switch (type) {
    case "item": return (data, at) => ({ type: "item", item: decodeItem(data, at) });
    case "message": return (data, at) => ({ type: "message", message: decodeChatMessage(data, at) });
    case "hold": return (data, at) => ({ type: "hold", hold: decodeHold(data, at) });
    case "roster": return (data, at) => ({ type: "roster", device: decodeDevice(data, at) });
    default: return null;
  }
}

// The id that the data of an `item` event names, when the data is an object
// whose own `id` is an item's id (C0.5); null for anything else.
function itemIdOf(data: JsonValue): string | null {
  if (typeof data !== "object" || data === null || Array.isArray(data) || !Object.hasOwn(data, "id")) return null;
  const id = data["id"];
  return typeof id === "string" && isItemId(id) ? id : null;
}

// The payload for data that could not be read: the error's own words, which
// name a kind and a place and never a value, and the item the data names.
function undecodable(error: DecodeError, itemId: string | null = null): EventPayload {
  return { type: "undecodable", what: error.message, itemId };
}

// The payload of an event. A type this build does not list is `unknown`, and
// its data is not read at all, whatever it holds. A failure in the data of a
// listed type does not fail the event: the payload is `undecodable`. An event
// of a listed type with no `data` key is named by the key it lacks.
function decodePayload(event: JsonObject, type: string, path: string): EventPayload {
  const read = dataReader(type);
  if (read === null) return { type: "unknown", name: type };
  const at = under(path, "data");
  if (!Object.hasOwn(event, "data")) return undecodable(new DecodeError("keyNotFound", at));
  const data = event["data"] ?? null;
  try {
    return read(data, at);
  } catch (error) {
    if (error instanceof DecodeError) return undecodable(error, type === "item" ? itemIdOf(data) : null);
    throw error;
  }
}

// The event that `raw` spells, `path` being the place of `raw` in its
// document. Only an envelope that cannot be read (`seq`, `at` or `type`)
// throws; a page of events then drops that one event and keeps the rest
// (sync.ts), and the cursor still moves (C2.4). What such an event still
// says of an item is unreadItemEvent's to read.
export function decodeEvent(raw: JsonValue, path: string = ""): WireEvent {
  const event = asObject(raw, path);
  const seq = nat(event, "seq", path);
  const at = time(event, "at", path);
  const type = str(event, "type", path);
  return { seq, at, type, payload: decodePayload(event, type, path) };
}

// What is left of an `item` event whose envelope could not be read, a bad
// `seq`, a bad `at` or anything else of it, so that decodeEvent threw: the
// id of the item its data names, read by itself as itemIdOf reads it, and
// the event's `seq` where that can be read by itself, null where it cannot.
// The data may be a snapshot that reads whole; without its envelope it is
// not taken as one. But hera has sent a later state of that item, so a
// snapshot the page keeps of it is not left standing as if it were the item
// (C0.2): whoever passes the event over marks what is kept (store/cache.ts).
export interface UnreadItemEvent {
  unreadItem: string;
  seq: number | null;
}

// That, for the event `raw` spells; null for anything that is no object,
// for an event whose own `type` is not the text `item`, and for one whose
// data names no item.
export function unreadItemEvent(raw: JsonValue): UnreadItemEvent | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  if (!Object.hasOwn(raw, "type") || raw["type"] !== "item" || !Object.hasOwn(raw, "data")) return null;
  const unreadItem = itemIdOf(raw["data"] ?? null);
  if (unreadItem === null) return null;
  const seq = Object.hasOwn(raw, "seq") ? raw["seq"] : null;
  return { unreadItem, seq: typeof seq === "number" && Number.isSafeInteger(seq) && seq >= 0 ? seq : null };
}

// The fleet frame that `raw` spells, `path` being the place of `raw` in its document.
export function decodeFleetFrame(raw: JsonValue, path: string = ""): FleetFrame {
  const frame = asObject(raw, path);
  return {
    fleet_rev: int(frame, "fleet_rev", path),
    at: time(frame, "at", path),
  };
}
