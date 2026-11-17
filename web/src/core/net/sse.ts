// The stream of C2.4, from the bytes of the response's body to its frames:
// SseLines turns the bytes into lines, SseParser the lines into messages and
// comments as the event-stream format interprets them (WHATWG HTML,
// "Interpreting an event stream"), and decodeFrame reads a message as the
// frame its name says. Nothing here opens a stream or keeps a cursor: that is
// stream.ts and sync.ts.
import { KNOWN, isKnown } from "../wire/enums";
import { decodeEvent, decodeFleetFrame, unreadItemEvent } from "../wire/events";
import type { FleetFrame, WireEvent } from "../wire/events";
import { decodeHealth } from "../wire/health";
import type { Health } from "../wire/health";
import { parseJsonByParts } from "../wire/json";
import { decodeCounts } from "../wire/sync";
import type { Counts } from "../wire/sync";

// One message of the stream: the `id:`, `event:` and `data:` fields of the
// lines before the blank line that ends it. Every field is the message's own.
// A message with no `id:` line has no id, as the `health`, `counts` and
// `fleet` frames have none, even when the message before it had one. The
// format keeps the last id for a Last-Event-ID header, and the gateway ignores
// that header: the cursor travels in the query, where it is signed (C2.4).
export interface SseMessage {
  // The `id:` value, a log event's seq; null when the message has no `id:` line.
  id: string | null;
  // The `event:` value, a log event's type or the frame's name (`counts`,
  // `health`, `fleet`); null when the message has no `event:` line.
  event: string | null;
  // The values of the `data:` lines, joined with LF, as received.
  data: string;
}

// What a line of the stream completes: the message that a blank line ended, or
// a line that starts with ":", by what follows the colon, its leading space
// included. The gateway's keepalive every 15 s reads
// " keepalive 2026-11-07T22:10:17.000Z" (C2.4).
export type SseOutput = { kind: "message"; message: SseMessage } | { kind: "comment"; text: string };

// Reads the stream line by line.
//
// - A blank line ends a message. A message with at least one `data:` line is
//   dispatched, its data the lines' values joined with LF; one without is dropped.
// - A line that starts with ":" is a comment.
// - Any other line is a field: its name is what comes before the first colon,
//   and its value what comes after, less one space when one follows the colon.
//   A line with no colon names a field whose value is empty. `id`, `event` and
//   `data` are kept; any other field, `retry` included, is ignored, since C2.4
//   fixes the delays (reconnect.ts).
//
// A colon and a space are each one code unit wherever they stand, so a
// combining mark after either changes nothing, and every value keeps the
// characters it was sent with (C0.4). The lines come without their endings, as
// SseLines gives them.
export class SseParser {
  private id: string | null = null;
  private event: string | null = null;
  private data: string[] = [];

  // Takes the next line and returns the message it ends or the comment it is.
  // A field line returns null, and so does a blank line that ends no data.
  feed(line: string): SseOutput | null {
    if (line === "") return this.dispatch();
    if (line.startsWith(":")) return { kind: "comment", text: line.slice(1) };
    const colon = line.indexOf(":");
    const name = colon < 0 ? line : line.slice(0, colon);
    let value = colon < 0 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    switch (name) {
      case "id": this.id = value; break;
      case "event": this.event = value; break;
      case "data": this.data.push(value); break;
      default: break;
    }
    return null;
  }

  // The message the fields since the last blank line make, when one of them
  // was `data:`; the next message starts empty.
  private dispatch(): SseOutput | null {
    const message: SseMessage = { id: this.id, event: this.event, data: this.data.join("\n") };
    const dispatched = this.data.length > 0;
    this.id = null;
    this.event = null;
    this.data = [];
    return dispatched ? { kind: "message", message } : null;
  }
}

// The lines of the stream's bytes, whatever the chunks they come in. A line
// ends at LF, at CR, or at CR and LF as one, and at nothing else: U+0085,
// U+2028 and U+2029 are characters of a line. The bytes are read as UTF-8
// across the chunks, so a character that two chunks share is one character,
// and one byte-order mark at the stream's start is dropped; both are the
// decoder's own doing.
export class SseLines {
  private readonly decoder = new TextDecoder("utf-8");
  // The text after the last line end: the line that has not ended yet.
  private held = "";

  // The complete lines that the bytes so far hold, without their endings.
  push(chunk: Uint8Array): string[] {
    this.held += this.decoder.decode(chunk, { stream: true });
    const lines: string[] = [];
    const ending = /\r\n|\r|\n/g;
    let start = 0;
    for (let found = ending.exec(this.held); found !== null; found = ending.exec(this.held)) {
      // A CR at the end of what is held is no line end yet: the next chunk shows whether an LF follows.
      if (found[0] === "\r" && ending.lastIndex === this.held.length) break;
      lines.push(this.held.slice(start, found.index));
      start = ending.lastIndex;
    }
    this.held = this.held.slice(start);
    return lines;
  }
}

// What a message of the stream carries (C2.4), by its `event:` name.
export type StreamFrame =
  // `item`, `message`, `hold` or `roster`: a log event, whole (C2.1).
  | { kind: "event"; event: WireEvent }
  // `counts`: the numbers the screen shows (C2.6).
  | { kind: "counts"; counts: Counts }
  // `health`: C10.1's snapshot.
  | { kind: "health"; health: Health }
  // `fleet`: the fleet's revision and the gateway's clock, and nothing else.
  | { kind: "fleet"; frame: FleetFrame }
  // Any other name, which is all it carries: a frame this build does not know. Its data is not read.
  | { kind: "other"; name: string };

// The item that a message which decodeFrame could not read still names: the
// frame is a log event's by its name, and its data spells an `item` event
// whose envelope cannot be read and whose data names an item
// (wire/events.ts). Null for every other message. It never throws.
export function unreadItemOf(message: SseMessage): string | null {
  if (!isKnown(KNOWN.eventType, message.event ?? "")) return null;
  try {
    return unreadItemEvent(parseJsonByParts(message.data))?.unreadItem ?? null;
  } catch {
    // Data that is no JSON names nothing.
    return null;
  }
}

// `message` as the frame its `event:` names. A log event's type that this
// build lists reads the data as an event, whose own `type` decides its
// payload; `counts`, `health` and `fleet` read theirs; any other name is
// `other` with that name, and a message with no `event:` line is `other` with
// the empty name. C2.4 names every frame the gateway sends, and the format's
// default name for an unnamed one, `message`, would read it as a chat event.
//
// The data is read part by part, as a page's is (wire/json.ts): a value the
// wire does not carry is refused by the reader that takes it, and costs
// nothing under a key that no reader takes.
//
// Throws a DecodeError when the data cannot be read as the frame's type: the
// kind of the failure and where it arose, never the value (C1.6). The failure
// is that frame's alone: nothing is kept between messages, so the caller skips
// the frame and reads on. An event whose own `data` cannot be read does not
// throw: its payload is `undecodable`, and its seq still moves the cursor.
export function decodeFrame(message: SseMessage): StreamFrame {
  const name = message.event ?? "";
  if (isKnown(KNOWN.eventType, name)) return { kind: "event", event: decodeEvent(parseJsonByParts(message.data)) };
  switch (name) {
    case "counts": return { kind: "counts", counts: decodeCounts(parseJsonByParts(message.data)) };
    case "health": return { kind: "health", health: decodeHealth(parseJsonByParts(message.data)) };
    case "fleet": return { kind: "fleet", frame: decodeFleetFrame(parseJsonByParts(message.data)) };
    default: return { kind: "other", name };
  }
}
