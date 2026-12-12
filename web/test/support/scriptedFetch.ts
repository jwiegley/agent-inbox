// The network for the tests: a fetch that answers from a script and records
// what it was sent. It reads a request as a browser's fetch does, through the
// URL parser, so the path and the query it records are the ones that would go
// on the wire; and it obeys the request's signal as fetch does. A request that
// no rule takes is refused, so that no test reaches the network.
import { expect } from "vitest";

// The origin the tests' hera answers at: the development gateway's loopback origin.
export const ORIGIN = "http://127.0.0.1:7444";

// A request as it was sent.
export interface SentRequest {
  method: string;
  // The address as fetch was given it.
  url: string;
  // The path and the query as the URL parser left them; the query without its "?", "" for none.
  path: string;
  query: string;
  // Each header under its name in lowercase.
  headers: Record<string, string>;
  // The body's bytes; none for a request without one.
  body: Uint8Array;
  // The second argument of fetch, as given.
  init: RequestInit;
}

// What a stream's answer hands to fetch: its body, and the way to end it when the request is aborted.
interface StreamEnds { readonly body: ReadableStream<Uint8Array>; abort(reason: unknown): void }
const streamEnds = new WeakMap<StreamScript, StreamEnds>();

// A response body that a test writes while the code under test reads it. One
// script is one response's body. Each push is one chunk, delivered in order,
// those made before the answer too.
export class StreamScript {
  #controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  #cancelled = false;
  // True once the script itself has ended the body, by end or by fail: there is nothing left to give up.
  #over = false;

  constructor() {
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => {
        this.#controller = controller;
      },
      cancel: () => {
        this.#cancelled = true;
      },
    });
    streamEnds.set(this, {
      body,
      abort: (reason) => {
        if (this.#cancelled || this.#over) return;
        this.#cancelled = true;
        this.#controller?.error(reason);
      },
    });
  }

  // True once the reader has given the body up: it cancelled the stream, or
  // the request's signal aborted. What the script does after that goes nowhere.
  get cancelled(): boolean {
    return this.#cancelled;
  }

  // The text's UTF-8 as one chunk.
  push(text: string): void {
    this.pushBytes(new TextEncoder().encode(text));
  }

  pushBytes(bytes: Uint8Array): void {
    if (!this.#cancelled) this.#controller?.enqueue(bytes);
  }

  // The body ends, as when hera closes the stream.
  end(): void {
    if (this.#cancelled) return;
    this.#over = true;
    this.#controller?.close();
  }

  // The body breaks off, as when the connection is lost: the reader's next read rejects as fetch's does.
  fail(): void {
    if (this.#cancelled) return;
    this.#over = true;
    this.#controller?.error(new TypeError("network error"));
  }
}

// The content type hera's stream answers with (C2.4).
const EVENT_STREAM = "text/event-stream";

// What a rule answers with: a status and a body (`json` as its JSON text, or
// `text` as it stands, or none), a status and a stream, a failure of fetch
// itself, or nothing at all until the request's signal aborts. A stream's
// answer has the event stream's content type unless `type` gives another, or
// null for none at all.
export type Answer = { status: number; json?: unknown; text?: string } | { status: number; stream: StreamScript; type?: string | null } | { fail: true } | { hang: true };

type Rule = Answer | ((request: SentRequest) => Answer | Promise<Answer>);

function bodyBytes(body: BodyInit | null | undefined): Uint8Array {
  if (body === null || body === undefined) return new Uint8Array(0);
  if (typeof body === "string") return new TextEncoder().encode(body);
  if (body instanceof Uint8Array) return new Uint8Array(body);
  throw new Error("the scripted fetch reads a body of bytes or of text, and no other");
}

function sentRequest(input: RequestInfo | URL, init: RequestInit): SentRequest {
  if (typeof input !== "string" && !(input instanceof URL)) throw new Error("the scripted fetch takes an address and an init, not a Request");
  const url = String(input);
  const parsed = new URL(url);
  const headers: Record<string, string> = {};
  new Headers(init.headers).forEach((value, name) => {
    headers[name] = value;
  });
  return { method: init.method ?? "GET", url, path: parsed.pathname, query: parsed.search.slice(1), headers, body: bodyBytes(init.body), init };
}

// The response of an answer that has one. A status that allows no body (204,
// 205, 304) gets none, and so does an answer with neither `json` nor `text`.
function responseOf(answer: { status: number; json?: unknown; text?: string } | { status: number; stream: StreamScript; type?: string | null }, signal: AbortSignal | null): Response {
  if ("stream" in answer) {
    const ends = streamEnds.get(answer.stream);
    if (ends === undefined) throw new Error("not a StreamScript");
    signal?.addEventListener("abort", () => ends.abort(signal.reason), { once: true });
    const type = answer.type === undefined ? EVENT_STREAM : answer.type;
    return new Response(ends.body, { status: answer.status, headers: type === null ? {} : { "Content-Type": type } });
  }
  const text = answer.json !== undefined ? JSON.stringify(answer.json) : answer.text;
  return new Response(text === undefined || text === "" ? null : text, { status: answer.status });
}

export class ScriptedFetch {
  // Every request in the order it came, those no rule took included.
  readonly requests: SentRequest[] = [];
  readonly #rules = new Map<string, Rule>();

  // The answer to every request of that method whose path is `path`, the
  // whole path, from now until a newer rule of the same method and path. A
  // function is asked at each request, and may take its time.
  on(method: string, path: string, answer: Rule): void {
    this.#rules.set(method + " " + path, answer);
  }

  // The stand-in for fetch. It resolves with a Response for a status,
  // whatever the status; rejects with a TypeError for a failure; and rejects
  // with the signal's reason, an AbortError unless the caller gave another,
  // once the signal aborts before the answer has come.
  readonly fetch: typeof fetch = (input, init = {}) =>
    new Promise<Response>((resolve, reject) => {
      const request = sentRequest(input, init);
      this.requests.push(request);
      const rule = this.#rules.get(request.method + " " + request.path);
      if (rule === undefined) throw new Error("no rule for " + request.method + " " + request.path);
      const signal = init.signal ?? null;
      if (signal?.aborted === true) {
        reject(signal.reason);
        return;
      }
      const onAbort = (): void => reject(signal?.reason);
      signal?.addEventListener("abort", onAbort, { once: true });
      Promise.resolve(typeof rule === "function" ? rule(request) : rule).then((answer) => {
        // The request was aborted while the rule took its time: its answer goes nowhere.
        if (signal?.aborted === true || "hang" in answer) return;
        signal?.removeEventListener("abort", onAbort);
        if ("fail" in answer) reject(new TypeError("fetch failed"));
        else resolve(responseOf(answer, signal));
      }, reject);
    });
}

// The id that a signed write which is no answer and no message names (C3.1's
// `write_id`; W7's Task 8): a lowercase UUID v4 that the page makes anew for
// each such write, so a test that reads such a body names the key by its
// form, which is `A_WRITE_ID` in an expected object.
const WRITE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const A_WRITE_ID: unknown = expect.stringMatching(WRITE_ID);

// The text of such a write's body with its `write_id` taken out, the other
// keys as they stood: what the body says beside its id. It throws for a body
// that names no id of that form, so that a test which reads the rest of a
// body still holds the body to its id.
export function withoutWriteId(text: string): string {
  const { write_id: writeId, ...rest } = JSON.parse(text) as Record<string, unknown>;
  if (typeof writeId !== "string" || !WRITE_ID.test(writeId)) throw new Error("a write's body that names no write_id of its form");
  return JSON.stringify(rest);
}
