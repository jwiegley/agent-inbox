// The stream of C2.4 from its bytes to its frames, and the delays between
// reconnections: the lines the bytes hold, whatever the chunks; the messages
// and the comments the lines make, by the event-stream format's rules; each
// message read as the frame its name says; and how long the client waits
// before it opens a stream again.
//
// A test under a Swift test's name is that test translated, from the file its
// block names, with the wire's own keys in place of the Swift properties and
// milliseconds in place of durations; the others are this client's own. Every
// expected value is written out here, never made by the code under test.
import { describe, expect, it } from "vitest";
import { ReconnectPolicy } from "../../../src/core/net/reconnect";
import { SseLines, SseParser, decodeFrame } from "../../../src/core/net/sse";
import type { SseMessage, SseOutput, StreamFrame } from "../../../src/core/net/sse";
import { DecodeError } from "../../../src/core/wire/decode";
import type { WireEvent } from "../../../src/core/wire/events";
import type { Health } from "../../../src/core/wire/health";
import type { Counts } from "../../../src/core/wire/sync";
import { fixture } from "../../support/node";

const bytes = (s: string) => new TextEncoder().encode(s);

// What the parser makes of `lines`, in order.
function parse(lines: string[]): SseOutput[] {
  const parser = new SseParser(), out: SseOutput[] = [];
  for (const line of lines) {
    const output = parser.feed(line);
    if (output !== null) out.push(output);
  }
  return out;
}

function message(id: string | null, event: string | null, data: string): SseOutput {
  return { kind: "message", message: { id, event, data } };
}

function comment(text: string): SseOutput {
  return { kind: "comment", text };
}

// The message an output is, which it must be.
function messageOf(output: SseOutput | undefined): SseMessage {
  if (output === undefined || output.kind !== "message") throw new Error("not a message");
  return output.message;
}

// The event a frame named `name` carries, which it must be one.
function eventOf(name: string, data: string): WireEvent {
  const frame = decodeFrame({ id: null, event: name, data });
  if (frame.kind !== "event") throw new Error(name + " was not read as an event");
  return frame.event;
}

// The words of the DecodeError that reading `unread` throws, which it must throw.
function failure(unread: SseMessage): string {
  let thrown: unknown;
  try { decodeFrame(unread); } catch (e) { thrown = e; }
  expect(thrown).toBeInstanceOf(DecodeError);
  return (thrown as DecodeError).message;
}

// The first `count` delays of a policy that is told `lived` each time.
function delays(policy: ReconnectPolicy, count: number, lived: number | null): number[] {
  return Array.from({ length: count }, () => policy.delayMs(lived));
}

// C2.4's example stream, line by line; each line ends with LF, the blank one after the comment too.
const C24_ITEM = '{"seq":1043,"at":"2026-11-07T22:10:02.000Z","type":"item","data":{"id":"qna:7d0e4b1c9a2f"}}';
const C24_COUNTS = '{"unread":45,"blocking":13,"rest":32,"badge":10,"check":1,"unreachable":{"clio":11}}';
const C24_FLEET = '{"fleet_rev":13,"at":"2026-11-07T22:10:10.000Z"}';
const C24_KEEPALIVE = ": keepalive 2026-11-07T22:10:17.000Z";
const C24_LINES = [
  "id: 1043", "event: item", "data: " + C24_ITEM, "",
  "event: counts", "data: " + C24_COUNTS, "",
  "event: fleet", "data: " + C24_FLEET, "",
  C24_KEEPALIVE, "",
];

describe("LiveTests.swift", () => {
  it("parsesTheC24Stream", () => {
    const out = parse([
      "id: 1043", "event: item", "data: " + C24_ITEM, "",
      "event: counts", "data: " + C24_COUNTS, "",
      C24_KEEPALIVE, "",
    ]);
    expect(out.length).toBe(3);
    expect(out[2]).toEqual(comment(" keepalive 2026-11-07T22:10:17.000Z"));
    const m = messageOf(out[0]), item = decodeFrame(m);
    if (item.kind !== "event") throw new Error("no event");
    expect([m.id, item.event.seq]).toEqual(["1043", 1043]);
    // An abbreviated item must not decode.
    expect(item.event.payload.type).toBe("undecodable");
    const counts = decodeFrame(messageOf(out[1]));
    if (counts.kind !== "counts") throw new Error("no counts");
    expect([counts.counts.unread, counts.counts.badge]).toEqual([45, 10]);
    const fleet = decodeFrame({ id: null, event: "fleet", data: C24_FLEET });
    if (fleet.kind !== "fleet") throw new Error("fleet");
    expect(fleet.frame.fleet_rev).toBe(13);
  });

  it("joinsDataLines", () => {
    const p = new SseParser();
    expect(p.feed("data: a")).toBeNull();
    expect(p.feed("data:b")).toBeNull();
    expect(p.feed("")).toEqual(message(null, null, "a\nb"));
  });

  it("reconnectDelays", () => {
    const r = new ReconnectPolicy();
    expect(delays(r, 7, 1_000)).toEqual([1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000]);
    expect(r.delayMs(61_000)).toBe(1_000);
  });
});

describe("LiveContractTests.swift: the parser", () => {
  it("eachMessageHasItsOwnIdAndName", () => {
    // C2.4's stream: the counts frame that follows an item carries no id, and a name is not carried over either.
    expect(parse(["id: 1043", "event: item", "data: {}", "", "event: counts", "data: {}", "", "data: {}", ""]))
      .toEqual([message("1043", "item", "{}"), message(null, "counts", "{}"), message(null, null, "{}")]);
  });

  it("aBlankLineWithoutDataDispatchesNothingAndForgetsTheFields", () => {
    expect(parse(["id: 7", "event: item", "", "data: x", ""])).toEqual([message(null, null, "x")]);
    expect(parse(["", "", "retry: 10", ""])).toEqual([]);
  });

  it("theLastIdAndNameWin", () => {
    expect(parse(["id: 1", "event: a", "id: 2", "event: b", "data: x", ""])).toEqual([message("2", "b", "x")]);
  });

  it("onlyOneSpaceAfterTheColonIsDropped", () => {
    expect(parse(["data:  two", "data:\ttab", "data:", "data: ", "event:  item", ""]))
      .toEqual([message(null, " item", " two\n\ttab\n\n")]);
  });

  it("aLineWithoutAColonIsAFieldWithAnEmptyValue", () => {
    expect(parse(["data", ""])).toEqual([message(null, null, "")]);
    expect(parse(["id", "event", "data", "data", ""])).toEqual([message("", "", "\n")]);
  });

  it("aValueKeepsTheColonsAfterTheFirst", () => {
    expect(parse(['data: {"a":"b: c"}', "event: a:b", "id: 1:2", ""])).toEqual([message("1:2", "a:b", '{"a":"b: c"}')]);
  });

  it("otherFieldsAreIgnoredAndNamesAreCaseSensitive", () => {
    expect(parse(["retry: 5000", "Data: x", "DATA: y", "ID: 3", "Event: e", "foo: bar", " data: z", ""])).toEqual([]);
    expect(parse(["retry: 5000", "data: x", "foo", "Event: e", ""])).toEqual([message(null, null, "x")]);
  });

  it("commentsKeepWhatFollowsTheColonAndLeaveTheMessageOpen", () => {
    expect(parse([":", ": keepalive", "::x", "data: a", ": between", "data: b", ""]))
      .toEqual([comment(""), comment(" keepalive"), comment(":x"), comment(" between"), message(null, null, "a\nb")]);
  });

  it("theParserReadsScalarsAndKeepsThem", () => {
    // U+0301, a combining acute accent, joins the colon or the space before it into one character as a reader sees it;
    // the format reads code points, so the colon still ends the name and the space is still dropped.
    expect(parse([":\u0301x"])).toEqual([comment("\u0301x")]);
    expect(parse(["data:\u0301a", "data: \u0301b", "event:\u0301", ""])).toEqual([message(null, "\u0301", "\u0301a\n\u0301b")]);
    // The decomposed form and the composed one stay the bytes they came as.
    const decomposed = messageOf(parse(["data: e\u0301 \u00e9", "event: e\u0301", ""])[0]);
    expect(Array.from(bytes(decomposed.data))).toEqual([0x65, 0xcc, 0x81, 0x20, 0xc3, 0xa9]);
    expect(Array.from(bytes(decomposed.event ?? ""))).toEqual([0x65, 0xcc, 0x81]);
  });
});

describe("LiveContractTests.swift: the frames", () => {
  it("everyListedLogEventIsAnEventWhoseOwnTypeDecidesItsPayload", () => {
    const item = eventOf("item", '{"seq": 1043, "at": "2026-11-07T22:10:02.000Z", "type": "item", "data": ' + fixture("c17-poll") + "}");
    expect(item.seq).toBe(1043);
    expect(item.payload).toMatchObject({ type: "item", item: { id: "qna:2b3b5c56de32" } });

    const chat = eventOf("message", '{"seq": 1044, "at": "2026-11-07T22:29:50.000Z", "type": "message", "data": {"chat_id": "chat:48d63b54-1793914207", "message_id": "m-1000", "seq": 1044, "rev": 1, "from": "agent", "via": null, "device_id": null, "at": "2026-11-07T22:29:50.000Z", "text": "Shall I?", "format": "markdown", "ask": "Shall I?", "binding": null, "divider": null, "after_other_input": false, "delivery": null, "withheld": false}}');
    expect(chat.payload).toMatchObject({ type: "message", message: { message_id: "m-1000", text: "Shall I?" } });

    const hold = eventOf("hold", '{"seq": 1045, "at": "2026-11-07T22:20:05.123Z", "type": "hold", "data": {"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "device_id": "7c1e2b9a40d3", "op": "answer", "target": "qna:2b3b5c56de32", "targets": null, "state": "held", "due_at": "2026-11-07T22:20:08.123Z", "reason": null}}');
    expect(hold.payload).toMatchObject({ type: "hold", hold: { hold_id: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", state: "held" } });

    const roster = eventOf("roster", '{"seq": 1046, "at": "2026-11-07T22:21:00.000Z", "type": "roster", "data": {"device_id": "0123456789ab", "name": "iPad", "platform": "ipados", "key_storage": "secure-enclave", "state": "pending", "awaiting": ["terminal", "device"], "paired_at": null, "revoked_at": null, "approved_by": null, "sig_key_sha256": "a", "roster_key_sha256": "b", "build": null}}');
    expect(roster.payload).toMatchObject({ type: "roster", device: { device_id: "0123456789ab", state: "pending" } });

    // The name says it is a log event; the event's own type says what it carries, here a type this build does not list.
    const unlisted = eventOf("item", '{"seq": 1047, "at": "2026-11-07T22:21:00.000Z", "type": "fleet2", "data": {"x": 1}}');
    expect(unlisted.payload).toEqual({ type: "unknown", name: "fleet2" });
  });

  it("countsAndHealthReadTheirOwn", () => {
    const counts = decodeFrame({ id: null, event: "counts", data: '{"unread":45,"blocking":13,"rest":32,"badge":10,"check":1,"unreachable":{"clio":11,"andoria-08":2}}' });
    const read: Counts = { unread: 45, blocking: 13, rest: 32, badge: 10, check: 1, unreachable: { "clio": 11, "andoria-08": 2 } };
    expect(counts).toEqual({ kind: "counts", counts: read });

    const none: Health = { at: null, gateway: null, scanner: null, hosts: null, sources: null, writes: null, router_copy: null,
      notifier: null, executors: null, builds: null, reconciliation: null, web: null, proxy: null };
    expect(decodeFrame({ id: null, event: "health", data: "{}" })).toEqual({ kind: "health", health: none });

    const snapshot = decodeFrame({ id: null, event: "health", data: '{"at": "2026-11-07T22:20:05.000Z", "scanner": {"last_pass_at": null, "last_pass_ok": true, "silent_s": 40, "hosts_ok": ["hera"], "hosts_failed": ["clio"]}, "sources": {"router_store": "ok"}}' });
    if (snapshot.kind !== "health") throw new Error("no health");
    expect([snapshot.health.scanner?.silent_s, snapshot.health.scanner?.hosts_failed, snapshot.health.sources])
      .toEqual([40, ["clio"], { router_store: "ok" }]);
  });

  it("anyOtherNameIsOtherAndItsDataIsNotRead", () => {
    for (const name of ["notice", "Item", "counts ", "keepalive"]) {
      expect(decodeFrame({ id: "9", event: name, data: "not JSON" }), name).toEqual({ kind: "other", name });
    }
    // No name, or an empty one: C2.4 names every frame, so neither is taken for the format's default, `message`.
    for (const name of [null, ""]) {
      const unnamed: SseMessage = { id: "1048", event: name, data: '{"seq": 1048, "at": "2026-11-07T22:21:00.000Z", "type": "message", "data": {}}' };
      expect(decodeFrame(unnamed)).toEqual({ kind: "other", name: "" });
    }
  });

  it("aFrameThatCannotBeReadThrowsWithoutItsValue", () => {
    // The Swift error's text begins with the Swift type it could not read (`Event: `, `Health: `, `Counts: `); a
    // DecodeError holds the kind and the place, which are the rest of each text, and the frame's name is the message's.
    const secret = "Positron text that no log may hold";
    expect(failure({ id: "1044", event: "item", data: '{"seq": 1044, "at": "' + secret + '", "type": "item", "data": {}}' }))
      .toBe("dataCorrupted at at");
    expect(failure({ id: null, event: "health", data: '{"hosts": [{"host": "clio", "reachable": false, "since": "' + secret + '", "open_items": 1, "blocking_items": 1}]}' }))
      .toBe("dataCorrupted at hosts[0].since");
    // F19: a null `gateway.commit` is legal while git cannot read it; a null `env` is not.
    expect(failure({ id: null, event: "health", data: '{"gateway": {"env": null, "commit": null, "started_at": null}}' }))
      .toBe("valueNotFound at gateway.env");
    expect(failure({ id: null, event: "counts", data: '{"unread": 1, "blocking": 1, "rest": 0, "check": 0, "unreachable": {}}' }))
      .toBe("keyNotFound at badge");
    expect(failure({ id: null, event: "health", data: "not JSON" })).toBe("dataCorrupted");
    expect(failure({ id: "1049", event: "roster", data: "" })).toBe("dataCorrupted");
  });

  it("aFrameThatCannotBeReadFailsAlone", () => {
    // A health frame whose router copy has no commit (C10.1 has no Null column), between two frames that read.
    const lines = ["id: 1043", "event: item", 'data: {"seq":1043,"at":"2026-11-07T22:10:02.000Z","type":"item","data":{}}', "",
      "event: health", 'data: {"router_copy":{"commit":null}}', "",
      "event: counts", 'data: {"unread":0,"blocking":0,"rest":0,"badge":0,"check":0,"unreachable":{}}', ""];
    const frames = parse(lines).map((output): StreamFrame | null => {
      try { return decodeFrame(messageOf(output)); } catch { return null; }
    });
    expect(frames.length).toBe(3);
    const [event, health, counts] = frames;
    if (event?.kind !== "event" || counts?.kind !== "counts") throw new Error("lost a frame");
    expect([event.event.seq, health, counts.counts.badge]).toEqual([1043, null, 0]);
  });
});

// The closing wave's S2: a frame is read as a page's event is, part by part.
describe("a frame with a stray value (C0.2)", () => {
  it("aFrameIsReadPartByPartAsAPagesEventIs", () => {
    const item = fixture("c17-poll").trim();
    const envelope = (data: string): string => '{"seq": 1044, "at": "2026-11-07T22:10:02.000Z", "type": "item", "data": ' + data + "}";
    // A float under a key no type names costs nothing.
    const odd = decodeFrame({ id: "1044", event: "item", data: envelope(item.replace(/^\{/, '{"zz_load": 0.5,')) });
    if (odd.kind !== "event" || odd.event.payload.type !== "item") throw new Error("the item was not read");
    expect(odd.event.payload.item.id).toBe("qna:2b3b5c56de32");
    // One in what the item keeps as it came costs the item, and the event still has its seq.
    const bad = decodeFrame({ id: "1044", event: "item", data: envelope(item.replace(/^\{/, '{"notified": {"count": 1.5},').replace(/"notified": null/, '"zz": null')) });
    if (bad.kind !== "event" || bad.event.payload.type !== "undecodable") throw new Error("the item was read");
    expect([bad.event.seq, bad.event.payload.what]).toEqual([1044, "dataCorrupted at data.notified"]);
    // The counts and the health take their own numbers as before.
    expect(failure({ id: null, event: "counts", data: '{"unread": 1.5, "blocking": 1, "rest": 0, "badge": 0, "check": 0, "unreachable": {}}' })).toBe("dataCorrupted at unread");
    const health = decodeFrame({ id: null, event: "health", data: '{"zz_load": 0.5}' });
    expect(health.kind).toBe("health");
  });
});

describe("LiveContractTests.swift: reconnection (C2.4)", () => {
  it("sixtySecondsExactlyResetTheDelaysAndJustUnderDoesNot", () => {
    const r = new ReconnectPolicy();
    expect([r.delayMs(null), r.delayMs(5_000)]).toEqual([1_000, 2_000]);
    expect(r.delayMs(60_000)).toBe(1_000);
    expect(r.delayMs(59_999)).toBe(2_000);
    expect(r.delayMs(3_600_000)).toBe(1_000);
  });

  it("withNoStreamAtAllTheDelaysClimbAndStayAt30", () => {
    const all = delays(new ReconnectPolicy(), 200, null);
    expect(all.slice(0, 6)).toEqual([1_000, 2_000, 4_000, 8_000, 16_000, 30_000]);
    expect(all.slice(5).every((delay) => delay === 30_000)).toBe(true);
  });

  it("afterAResetTheDelaysClimbAgainFromTheFirst", () => {
    const r = new ReconnectPolicy();
    delays(r, 3, 1_000);
    expect([r.delayMs(90_000), ...delays(r, 6, 59_000)]).toEqual([1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000]);
  });
});

describe("FleetAppContractTests.swift", () => {
  // The two lines of aFleetFrameIsReadAsItsRevisionAndStoresNothing that read a frame; the rest of it is the app's.
  it("aFleetFrameIsReadAsItsRevisionAndStoresNothing", () => {
    expect(decodeFrame({ id: null, event: "fleet", data: C24_FLEET }).kind).toBe("fleet");
    expect(() => decodeFrame({ id: null, event: "fleet", data: "{}" })).toThrow(DecodeError);
  });
});

describe("the stream's bytes as its lines", () => {
  it("lines come whole whatever the chunks", () => {
    const lines = new SseLines();
    expect(lines.push(bytes("id: 10"))).toEqual([]);
    expect(lines.push(bytes("43\nevent: it"))).toEqual(["id: 1043"]);
    expect(lines.push(bytes("em\n\n: keepalive\n"))).toEqual(["event: item", "", ": keepalive"]);
  });

  it("a character split between two chunks is one character", () => {
    const whole = bytes("data: caf\u00e9 \u{1F642}\n"), lines = new SseLines(), out: string[] = [];
    for (const b of whole) out.push(...lines.push(Uint8Array.of(b)));              // one byte at a time
    expect(out).toEqual(["data: caf\u00e9 \u{1F642}"]);
  });

  it("CR, LF and CRLF each end one line, and a CRLF split between chunks ends one", () => {
    const lines = new SseLines();
    expect(lines.push(bytes("a\rb\nc\r\nd\r"))).toEqual(["a", "b", "c"]);       // the last CR waits: an LF may follow
    expect(lines.push(bytes("\ne\n"))).toEqual(["d", "e"]);
    expect(new SseLines().push(bytes("x\r\ry\n"))).toEqual(["x", "", "y"]);
  });

  it("U+2028 and U+0085 inside a line are not line ends, and a leading byte-order mark is dropped", () => {
    expect(new SseLines().push(bytes("\ufeffdata: a\u2028b\u0085c\n"))).toEqual(["data: a\u2028b\u0085c"]);
  });

  it("the bytes of C2.4's example read as its frames", () => {
    const stream = bytes(C24_LINES.map((line) => line + "\n").join(""));
    const lines = new SseLines(), parser = new SseParser(), out: SseOutput[] = [];
    for (let at = 0; at < stream.length; at += 7) {
      for (const line of lines.push(stream.subarray(at, at + 7))) {
        const output = parser.feed(line);
        if (output !== null) out.push(output);
      }
    }
    expect(out).toEqual([
      message("1043", "item", C24_ITEM),
      message(null, "counts", C24_COUNTS),
      message(null, "fleet", C24_FLEET),
      comment(" keepalive 2026-11-07T22:10:17.000Z"),
    ]);
    const [item, counts, fleet] = out.slice(0, 3).map((output) => decodeFrame(messageOf(output)));
    if (item?.kind !== "event" || counts?.kind !== "counts" || fleet?.kind !== "fleet") throw new Error("lost a frame");
    expect([item.event.seq, counts.counts.unread, fleet.frame.fleet_rev]).toEqual([1043, 45, 13]);
  });
});
