// The stream read by a signed fetch (the design, 7.4; C2.4): how it is asked
// for, the outputs it hands over and their order, the forty-five seconds
// without a byte that end it, the forty-five that give up a request no answer
// came to, the caller's abort, a handler that fails, and every end told from
// the others.
//
// No test reaches a network: fetch is the scripted stand-in, whose body the
// test writes while the stream is read, and time is the tests' clock.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_DIGEST, signatureBase, verify } from "../../../src/core/crypto/sign";
import { GatewayClient, GatewayError } from "../../../src/core/net/client";
import type { Identity } from "../../../src/core/net/client";
import type { SseOutput } from "../../../src/core/net/sse";
import { STREAM_IDLE_MS, followStream } from "../../../src/core/net/stream";
import type { StreamDeps, StreamEnd } from "../../../src/core/net/stream";
import { fromHex } from "../../../src/core/wire/hex";
import { TestClock, settle } from "../../support/clock";
import { GENERATOR_B64URL, GENERATOR_HEX, scalarOneKey } from "../../support/keys";
import { ScriptedFetch, StreamScript } from "../../support/scriptedFetch";
import type { Answer } from "../../support/scriptedFetch";

const ORIGIN = "http://127.0.0.1:7444";
// C0.6's refusal of a cursor that is too old, as the contracts spell it.
const RESYNC = '{"error": {"code": "resync", "reason": "Too far behind: reloading.", "args": {"oldest": 900, "head": 2000}, "retry_after_s": null}}';

let f: ScriptedFetch;
let clock: TestClock;
let identity: Identity;
let client: GatewayClient;
// The body of the stream that `GET /v1/stream` answers with.
let s: StreamScript;
// What onOutput was handed, in order.
let outputs: SseOutput[];
// How many times onOpen was called.
let opened: number;
// The caller's own signal.
let controller: AbortController;

beforeEach(async () => {
  f = new ScriptedFetch();
  clock = new TestClock();
  identity = { deviceId: "7c1e2b9a40d3", privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
  client = new GatewayClient({ fetch: f.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
  s = new StreamScript();
  f.on("GET", "/v1/stream", { status: 200, stream: s });
  outputs = [];
  opened = 0;
  controller = new AbortController();
});

async function collect(output: SseOutput): Promise<void> {
  outputs.push(output);
}

// Follows the stream from the cursor 1042 over the tests' client and clock,
// with `over` in place of those.
function follow(over: { onOutput?: (output: SseOutput) => Promise<void>; signal?: AbortSignal; client?: StreamDeps["client"] } = {}): Promise<StreamEnd> {
  const deps: StreamDeps = { client: over.client ?? client, now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout };
  return followStream(deps, 1042, () => { opened += 1; }, over.onOutput ?? collect, over.signal ?? controller.signal);
}

// The stream followed and open: the request has been answered.
async function followOpen(over: Parameters<typeof follow>[0] = {}): Promise<{ end: Promise<StreamEnd> }> {
  const end = follow(over);
  await settle();
  expect(opened).toBe(1);
  return { end };
}

// A handler that keeps each output in hand until the test releases it.
function held(): { onOutput: (output: SseOutput) => Promise<void>; release: () => void } {
  const waiting: Array<() => void> = [];
  return {
    onOutput: (output) => {
      outputs.push(output);
      return new Promise<void>((resolve) => waiting.push(resolve));
    },
    release: () => waiting.shift()?.(),
  };
}

// Whether `end` has resolved, looked at whenever the test asks.
function watched(end: Promise<StreamEnd>): { over: boolean } {
  const state = { over: false };
  void end.then(() => { state.over = true; });
  return state;
}

function message(id: string | null, event: string | null, data: string): SseOutput {
  return { kind: "message", message: { id, event, data } };
}

describe("the watchdog (7.4)", () => {
  it("the watchdog is forty-five seconds", () => {
    expect(STREAM_IDLE_MS).toBe(45_000);
  });

  it("fortyFiveSecondsWithoutAByteEndTheStream", async () => {
    const { end } = await followOpen();
    s.push(": keepalive 1\n\n");
    await clock.advance(44_999);
    expect(s.cancelled).toBe(false);
    await clock.advance(1);
    expect(await end).toMatchObject({ opened: true, reason: "idle", livedMs: 45_000 });
    expect(s.cancelled).toBe(true);                                 // the request was aborted, not left open
    expect(clock.pending).toBe(0);
  });

  it("anyByteStartsTheFortyFiveSecondsAgain", async () => {
    const { end } = await followOpen();
    for (let i = 0; i < 4; i++) { await clock.advance(30_000); s.push(": keepalive\n\n"); await settle(); }
    expect(s.cancelled).toBe(false);                                // two minutes open, never 45 s silent
    await clock.advance(20_000); s.push("id: 1");                   // half a line is still a byte
    await clock.advance(44_999);
    expect(s.cancelled).toBe(false);
    await clock.advance(1);
    expect(await end).toMatchObject({ reason: "idle", livedMs: 185_000 });
  });

  it("an idle end is the stream's own: its error is null and the caller's signal is not aborted", async () => {
    const { end } = await followOpen();
    await clock.advance(45_000);
    expect(await end).toEqual({ opened: true, reason: "idle", livedMs: 45_000, error: null });
    expect(controller.signal.aborted).toBe(false);
  });

  it("once open, the forty-five seconds run from the opening, not from the request", async () => {
    // The answer takes ten seconds to come, and the stream then says nothing.
    f.on("GET", "/v1/stream", async (): Promise<Answer> => {
      await clock.sleep(10_000);
      return { status: 200, stream: s };
    });
    const end = follow();
    await clock.advance(10_000);
    expect(opened).toBe(1);
    await clock.advance(44_999);
    expect(s.cancelled).toBe(false);
    await clock.advance(1);
    expect(await end).toMatchObject({ opened: true, reason: "idle", livedMs: 45_000 });
    expect(clock.pending).toBe(0);
  });

  it("the forty-five seconds run on while an output is in hand, and the end waits for it", async () => {
    const hand = held();
    const { end } = await followOpen({ onOutput: hand.onOutput });
    const state = watched(end);
    s.push("data: a\n\ndata: b\n\n");
    await clock.advance(45_000);
    expect(s.cancelled).toBe(true);
    expect(state.over).toBe(false);
    hand.release();
    expect(await end).toMatchObject({ opened: true, reason: "idle", livedMs: 45_000 });
    // The second message, read before the stream was given up, is not handed over after it.
    expect(outputs).toEqual([message(null, null, "a")]);
    expect(clock.pending).toBe(0);
  });

  it("aStreamThatNeverOpensIsGivenUpAfterFortyFiveSeconds", async () => {
    f.on("GET", "/v1/stream", { hang: true });
    const end = follow();
    const state = watched(end);
    await clock.advance(44_999);
    expect(f.requests).toHaveLength(1);
    expect(f.requests[0]?.init.signal?.aborted).toBe(false);
    expect(state.over).toBe(false);
    await clock.advance(1);
    expect(f.requests[0]?.init.signal?.aborted).toBe(true);
    const ended = await end;
    expect(ended).toMatchObject({ opened: false, error: { kind: "transport" } });
    expect(!ended.opened && ended.error instanceof GatewayError).toBe(true);
    expect(opened).toBe(0);
    expect(clock.pending).toBe(0);
    // The request was given up by the stream's own controller, not through the caller's signal.
    expect(controller.signal.aborted).toBe(false);
  });
});

describe("what the stream hands over", () => {
  it("frames are handed over one at a time, in order, each awaited", async () => {
    const hand = held();
    const { end } = await followOpen({ onOutput: hand.onOutput });
    s.push('id: 1043\nevent: item\ndata: {"seq":1043}\n\nid: 1044\nevent: message\ndata: {"seq":1044}\n\n');
    await settle();
    const first = message("1043", "item", '{"seq":1043}'), second = message("1044", "message", '{"seq":1044}');
    expect(outputs).toEqual([first]);
    hand.release();
    await settle();
    expect(outputs).toEqual([first, second]);
    // A comment is an output too, and a message that two chunks share is one message.
    hand.release();
    s.push(": keepalive 2026-11-07T22:10:17.000Z\n\nevent: counts\nda");
    await settle();
    const keepalive: SseOutput = { kind: "comment", text: " keepalive 2026-11-07T22:10:17.000Z" };
    expect(outputs).toEqual([first, second, keepalive]);
    hand.release();
    s.push('ta: {"unread":44}\n\n');
    await settle();
    expect(outputs).toEqual([first, second, keepalive, message(null, "counts", '{"unread":44}')]);
    hand.release();
    s.end();
    expect(await end).toMatchObject({ opened: true, reason: "ended" });
    expect(opened).toBe(1);
  });

  it("the caller's abort ends it and aborts the request", async () => {
    const { end } = await followOpen();
    s.push("data: a\n\n");
    await clock.advance(5_000);
    expect(s.cancelled).toBe(false);
    controller.abort();
    expect(await end).toEqual({ opened: true, reason: "aborted", livedMs: 5_000, error: null });
    expect(s.cancelled).toBe(true);
    expect(clock.pending).toBe(0);
    expect(outputs).toEqual([message(null, null, "a")]);
  });

  it("an abort while an output is in hand ends the stream once that output is done, and hands over no other", async () => {
    const hand = held();
    const { end } = await followOpen({ onOutput: hand.onOutput });
    const state = watched(end);
    s.push("data: a\n\ndata: b\n\n");
    await settle();
    controller.abort();
    await settle();
    expect(s.cancelled).toBe(true);
    expect(state.over).toBe(false);
    // The first cause stands: the forty-five seconds that pass meanwhile do not make it idle.
    await clock.advance(45_000);
    expect(state.over).toBe(false);
    hand.release();
    expect(await end).toEqual({ opened: true, reason: "aborted", livedMs: 45_000, error: null });
    expect(outputs).toEqual([message(null, null, "a")]);
    expect(clock.pending).toBe(0);
  });

  it("a handler that fails ends the stream with the request aborted", async () => {
    const broken = new Error("the write failed");
    let messages = 0;
    const { end } = await followOpen({
      onOutput: async (output) => {
        if (output.kind === "message" && (messages += 1) === 2) throw broken;
        outputs.push(output);
      },
    });
    s.push("id: 1\ndata: a\n\n");
    await clock.advance(2_000);
    s.push("id: 2\ndata: b\n\nid: 3\ndata: c\n\n");
    const ended = await end;
    expect(ended).toEqual({ opened: true, reason: "handler", livedMs: 2_000, error: broken });
    expect(ended.opened && ended.error).toBe(broken);
    expect(s.cancelled).toBe(true);
    // The third message, in the chunk of the second and pushed again after, is never handed over.
    s.push("id: 3\ndata: c\n\n");
    await settle();
    expect(outputs).toEqual([message("1", null, "a")]);
    expect(messages).toBe(2);
    expect(clock.pending).toBe(0);
  });

  it("a handler that throws before it returns a promise fails the same way", async () => {
    const broken = new Error("thrown at once");
    const { end } = await followOpen({ onOutput: () => { throw broken; } });
    s.push(": keepalive\n\n");
    expect(await end).toEqual({ opened: true, reason: "handler", livedMs: 0, error: broken });
    expect(s.cancelled).toBe(true);
    expect(clock.pending).toBe(0);
  });

  it("an onOpen that throws ends the stream as a handler's failure, with the request aborted", async () => {
    const broken = new Error("no one to tell");
    const deps: StreamDeps = { client, now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout };
    s.push("data: a\n\n");
    const end = followStream(deps, 1042, () => { throw broken; }, collect, controller.signal);
    expect(await end).toEqual({ opened: true, reason: "handler", livedMs: 0, error: broken });
    expect(s.cancelled).toBe(true);
    expect(outputs).toEqual([]);
    expect(clock.pending).toBe(0);
  });

  it("the body's end and a failed read are told apart", async () => {
    const first = await followOpen();
    s.push("data: a\n\n");
    await clock.advance(7_000);
    s.end();
    expect(await first.end).toEqual({ opened: true, reason: "ended", livedMs: 7_000, error: null });
    expect(clock.pending).toBe(0);

    const lost = new StreamScript();
    f.on("GET", "/v1/stream", { status: 200, stream: lost });
    const second = follow();
    await settle();
    expect(opened).toBe(2);
    await clock.advance(3_000);
    lost.fail();
    expect(await second).toEqual({ opened: true, reason: "failed", livedMs: 3_000, error: null });
    expect(clock.pending).toBe(0);
    // Neither was given up by the reader: the one ended and the other broke off by itself.
    expect([s.cancelled, lost.cancelled]).toEqual([false, false]);
    expect(outputs).toEqual([message(null, null, "a")]);
  });

  it("a message the body's end cuts short is not handed over", async () => {
    const { end } = await followOpen();
    s.push("id: 7\ndata: half");
    s.end();
    expect(await end).toMatchObject({ reason: "ended" });
    expect(outputs).toEqual([]);
  });
});

describe("the opening", () => {
  it("a stream that does not open says why", async () => {
    f.on("GET", "/v1/stream", { status: 410, text: RESYNC });
    const refused = await follow();
    expect(refused).toMatchObject({ opened: false, error: { kind: "refused", status: 410, refusal: { error: { code: "resync", args: { oldest: 900, head: 2000 } } } } });
    expect(!refused.opened && refused.error instanceof GatewayError).toBe(true);
    expect(clock.pending).toBe(0);

    f.on("GET", "/v1/stream", { fail: true });
    expect(await follow()).toMatchObject({ opened: false, error: { kind: "transport" } });
    expect(clock.pending).toBe(0);

    // The signal aborted before the answer.
    f.on("GET", "/v1/stream", { hang: true });
    const waiting = follow();
    await settle();
    expect(f.requests).toHaveLength(3);
    controller.abort();
    expect(await waiting).toMatchObject({ opened: false, error: { kind: "aborted" } });
    expect(f.requests[2]?.init.signal?.aborted).toBe(true);
    expect(clock.pending).toBe(0);

    // A signal that had aborted already: nothing is sent.
    expect(await follow()).toMatchObject({ opened: false, error: { kind: "aborted" } });
    expect(f.requests).toHaveLength(3);
    expect(clock.pending).toBe(0);

    expect(opened).toBe(0);
    expect(outputs).toEqual([]);
  });

  it("an answer that comes as the caller aborts opens nothing", async () => {
    // The body is in hand, and the signal aborted before it could be followed.
    const late: StreamDeps["client"] = {
      open: async () => {
        controller.abort();
        return new ReadableStream<Uint8Array>();
      },
    };
    expect(await follow({ client: late })).toMatchObject({ opened: false, error: { kind: "aborted" } });
    expect(opened).toBe(0);
    expect(clock.pending).toBe(0);
  });

  it("an error of the identity is a failure to open, never a rejection, with no timer left", async () => {
    // The client throws the identity's error as it stands, with nothing sent: the stream reports no answer.
    const broken = new Error("the key could not be read");
    const unread = new GatewayClient({
      fetch: f.fetch, origin: ORIGIN, identity: async () => { throw broken; }, now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
    });
    const ended = await follow({ client: unread });
    expect(ended).toMatchObject({ opened: false, error: { kind: "transport", status: null, refusal: null } });
    expect(!ended.opened && ended.error instanceof GatewayError).toBe(true);
    expect(f.requests).toHaveLength(0);
    expect(opened).toBe(0);
    expect(clock.pending).toBe(0);
    expect(controller.signal.aborted).toBe(false);
  });

  it("whatever the opening throws resolves as a failure to open", async () => {
    // Thrown before any promise was returned, and no Error at all.
    const thrown: StreamDeps["client"] = { open: () => { throw "no database"; } };
    const first = await follow({ client: thrown });
    expect(first).toMatchObject({ opened: false, error: { kind: "transport" } });
    expect(!first.opened && first.error instanceof GatewayError).toBe(true);
    expect(clock.pending).toBe(0);

    // A rejection with nothing in it.
    const empty: StreamDeps["client"] = { open: () => Promise.reject(undefined) };
    const second = await follow({ client: empty });
    expect(second).toMatchObject({ opened: false, error: { kind: "transport" } });
    expect(!second.opened && second.error instanceof GatewayError).toBe(true);
    expect(clock.pending).toBe(0);

    expect(opened).toBe(0);
    expect(outputs).toEqual([]);
  });

  it("an error of the identity after the caller's abort is the caller's abort", async () => {
    // The identity is being read when the caller aborts, and the read then fails.
    let fail: (error: Error) => void = () => {};
    const reading = new GatewayClient({
      fetch: f.fetch, origin: ORIGIN, identity: () => new Promise<Identity | null>((_, reject) => { fail = reject; }),
      now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
    });
    const end = follow({ client: reading });
    await settle();
    controller.abort();
    fail(new Error("the key could not be read"));
    const ended = await end;
    expect(ended).toMatchObject({ opened: false, error: { kind: "aborted" } });
    expect(!ended.opened && ended.error instanceof GatewayError).toBe(true);
    expect(f.requests).toHaveLength(0);
    expect(opened).toBe(0);
    expect(clock.pending).toBe(0);
  });

  it("an error of the identity after the forty-five seconds is no answer in time", async () => {
    let fail: (error: Error) => void = () => {};
    const reading = new GatewayClient({
      fetch: f.fetch, origin: ORIGIN, identity: () => new Promise<Identity | null>((_, reject) => { fail = reject; }),
      now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
    });
    const end = follow({ client: reading });
    await clock.advance(45_000);
    fail(new Error("the key could not be read"));
    expect(await end).toMatchObject({ opened: false, error: { kind: "transport" } });
    expect(f.requests).toHaveLength(0);
    expect(opened).toBe(0);
    expect(clock.pending).toBe(0);
    expect(controller.signal.aborted).toBe(false);
  });

  it("the stream is asked from the cursor, signed", async () => {
    const { end } = await followOpen();
    expect(f.requests).toHaveLength(1);
    const sent = f.requests[0]!;
    expect([sent.method, sent.path, sent.query]).toEqual(["GET", "/v1/stream", "after=1042"]);
    // C4.1's three headers and no other, signed under the device's id at the clock's second.
    expect(Object.keys(sent.headers).sort()).toEqual(["content-digest", "signature", "signature-input"]);
    expect(sent.headers["content-digest"]).toBe(EMPTY_DIGEST);
    const input = sent.headers["signature-input"]!;
    expect(input).toMatch(/^inbox=\("@method" "@path" "@query" "content-digest"\);created=1794090005;keyid="7c1e2b9a40d3\.sig";nonce="[A-Za-z0-9_-]{22}"$/);
    // The signature verifies under the device's key over C4.2's base of the request as it went.
    const base = signatureBase("GET", "/v1/stream", "after=1042", EMPTY_DIGEST, input.slice("inbox=".length));
    expect(await verify(base, sent.headers["signature"]!, fromHex(GENERATOR_HEX)!)).toBe(true);
    controller.abort();
    await end;
  });

  it("the caller's signal keeps no listener of a stream that is over", async () => {
    const added = vi.spyOn(controller.signal, "addEventListener");
    const removed = vi.spyOn(controller.signal, "removeEventListener");
    const { end } = await followOpen();
    s.end();
    await end;
    expect(added).toHaveBeenCalledTimes(1);
    expect(removed).toHaveBeenCalledTimes(1);
    expect(removed.mock.calls[0]?.slice(0, 2)).toEqual(added.mock.calls[0]?.slice(0, 2));
  });
});
