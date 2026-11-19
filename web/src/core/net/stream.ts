// The live stream of C2.4, followed from its opening to its end (the design,
// 7.4). EventSource cannot set headers, so the stream is a signed fetch whose
// body is read chunk by chunk: the bytes go through SseLines and SseParser,
// and each message or comment they make is handed to the caller, one at a
// time. A stream that brings no byte for 45 s is dead, and so is a request
// that brings no answer in 45 s: either is given up here, so that a
// connection held open and silent cannot pass for a live one.
//
// Nothing here keeps a cursor, reads a frame or opens the stream again: that
// is sync.ts, with reconnect.ts's delays.
import { GatewayError } from "./client";
import type { GatewayClient } from "./client";
import { stream } from "./endpoints";
import { SseLines, SseParser } from "./sse";
import type { SseOutput } from "./sse";

// How long a stream may bring no byte, and a request no answer, before it is
// given up: three of the gateway's keepalive comments, one every 15 s (C2.4).
export const STREAM_IDLE_MS = 45_000;

// How a followed stream ended.
// - opened false: no stream opened, and `error` says why, as the client does:
//   `refused` with hera's refusal, `transport` for no answer, `aborted` for
//   the caller's signal, and the client's other kinds as they stand. An error
//   the client did not make (the identity's, the key's) is `transport` here.
// - opened true: the stream opened and has ended, `livedMs` after its opening.
//   - ended: the body ended, as when hera closes the stream.
//   - failed: a read failed, as when the connection is lost.
//   - idle: STREAM_IDLE_MS passed with no byte.
//   - aborted: the caller's signal.
//   - handler: onOpen or onOutput failed, and `error` is what it threw; for
//     every other reason `error` is null.
export type StreamEnd =
  | { opened: false; error: GatewayError }
  | { opened: true; reason: "ended" | "failed" | "idle" | "aborted" | "handler"; livedMs: number; error: unknown };

export interface StreamDeps {
  client: Pick<GatewayClient, "open">;
  // The time, in milliseconds since 1970.
  now: () => number;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
}

// Why this reader gave the request up: the caller's signal, or the 45 s.
type Cause = "aborted" | "idle";

// Opens the stream after the cursor `after` and follows it to its end.
//
// The opening: a refusal, or any other failure of the client's, resolves
// `opened: false` with the client's error. A request that has brought no
// answer STREAM_IDLE_MS after it was made is aborted and reported as a
// `transport` error. An error that is not the client's own (the identity's or
// the key's, which the client throws as it stands, with nothing sent) is a
// failure to open too: it resolves `opened: false` with a `transport` error,
// or an `aborted` one when the caller's signal had aborted, and the error
// itself is not carried. So the promise never rejects, whatever the opening
// throws.
//
// Once open: `onOpen` is called, and the body is read chunk by chunk. Every
// chunk, whatever it holds, starts the STREAM_IDLE_MS again, which first run
// from the opening. Each output of the parser is handed to `onOutput` and
// awaited before the next, in the stream's order. The promise resolves with
// the reason of StreamEnd. Before `idle`, `aborted` and `handler` resolve the
// request has been aborted, and none of them hands over another output, not
// even one already read. The end waits for the output in hand: when the
// promise resolves, nothing of this stream is still running. The
// STREAM_IDLE_MS do not wait for it, so an `onOutput` that holds the reading
// that long ends the stream as `idle` once it settles.
//
// The request has its own controller, which `signal` aborts: aborting the
// request ends the body, so the read in hand rejects (Fetch, "abort a
// fetch"). However it ends, no timer is left behind and no listener on
// `signal`.
export async function followStream(
  deps: StreamDeps,
  after: number,
  onOpen: () => void,
  onOutput: (output: SseOutput) => Promise<void>,
  signal: AbortSignal,
): Promise<StreamEnd> {
  // The page's own timers refuse to run as members of another object, so each is called by its own name.
  const { client, now, setTimeout, clearTimeout } = deps;
  const request = new AbortController();
  let cause: Cause | null = null;
  // A function, since the compiler takes a variable it has seen null to stay so across a wait.
  const gaveUp = (): Cause | null => cause;
  // The first cause stands: a request the caller aborted is not idle 45 s later.
  const giveUp = (why: Cause): void => {
    cause ??= why;
    request.abort();
  };

  // The one timer: the 45 s, started again by arm.
  let timer: { id: unknown } | null = null;
  const disarm = (): void => {
    if (timer !== null) clearTimeout(timer.id);
    timer = null;
  };
  const arm = (): void => {
    disarm();
    timer = {
      id: setTimeout(() => {
        timer = null;
        giveUp("idle");
      }, STREAM_IDLE_MS),
    };
  };

  const onAbort = (): void => giveUp("aborted");
  if (signal.aborted) giveUp("aborted");
  else signal.addEventListener("abort", onAbort, { once: true });
  try {
    // The 45 s run from the request, so that a connection that never answers is not waited on for good.
    arm();
    let body: ReadableStream<Uint8Array>;
    try {
      body = await client.open(stream(after), request.signal);
    } catch (error) {
      // An error that is not the client's own is read as the client reads a failure of fetch: the caller's abort, or no answer.
      const failure = error instanceof GatewayError ? error : new GatewayError(gaveUp() === "aborted" ? "aborted" : "transport");
      // The client reports any abort of the request as `aborted`; the one the 45 s made is no answer in time.
      return { opened: false, error: failure.kind === "aborted" && gaveUp() === "idle" ? new GatewayError("transport") : failure };
    }
    // An answer that came as the request was given up opens nothing: its body ended with the request.
    const late = gaveUp();
    if (late !== null) return { opened: false, error: new GatewayError(late === "idle" ? "transport" : "aborted") };

    const openedAt = now();
    const ended = (reason: Extract<StreamEnd, { opened: true }>["reason"], error: unknown = null): StreamEnd => ({ opened: true, reason, livedMs: now() - openedAt, error });
    arm();
    try {
      onOpen();
    } catch (error) {
      request.abort();
      return ended("handler", error);
    }
    const reader = body.getReader();
    const lines = new SseLines();
    const parser = new SseParser();
    for (;;) {
      let read: ReadableStreamReadResult<Uint8Array>;
      try {
        read = await reader.read();
      } catch {
        return ended(gaveUp() ?? "failed");
      }
      const stopped = gaveUp();
      if (stopped !== null) return ended(stopped);
      // A message the body's end cuts short is dropped, as the format has it.
      if (read.done) return ended("ended");
      arm();
      for (const line of lines.push(read.value)) {
        const output = parser.feed(line);
        if (output === null) continue;
        try {
          await onOutput(output);
        } catch (error) {
          request.abort();
          return ended("handler", error);
        }
        const stoppedMeanwhile = gaveUp();
        if (stoppedMeanwhile !== null) return ended(stoppedMeanwhile);
      }
    }
  } finally {
    disarm();
    signal.removeEventListener("abort", onAbort);
  }
}
