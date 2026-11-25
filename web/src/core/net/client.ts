// The client for hera's API (C3, C4): one signed fetch for each call. It
// signs every request afresh, proves before it sends that the URL parser
// leaves the target as signed, and reads what hera answers: a 2xx as the
// call's own answer, anything else as a refusal (C0.6). There is one origin,
// so no listener is chosen and nothing is tried twice (the design, 5.5); a
// caller that repeats a call makes a new one.
//
// How a call goes:
// 1. A client that has ended throws notPaired.
// 2. The identity is read. A call that signs under the device's id needs
//    one: without it, notPaired, before anything is signed.
// 3. The journal records the endpoint's id, when it names one, before
//    anything is signed. A journal or an identity that throws sends nothing,
//    and its error is thrown as it stands.
// 4. The target is proved (sendsAsSigned): one the parser would rewrite, and
//    a query with half of a surrogate pair by itself, is never signed or sent.
// 5. The body's canonical JSON is signed, with the clock's second and a new
//    nonce, and sent.
// 6. A call gives up after CALL_TIMEOUT_MS; the stream's opening has no time
//    of its own.
// 7. A status outside 2xx is a refusal. A 2xx is read as the call's answer.
// 8. A client that ended while a call was on its way throws notPaired for
//    it, whatever came back.
import { canonicalBytes } from "../canonical";
import { encodeQuery } from "../crypto/query";
import { newNonce, sign } from "../crypto/sign";
import { DecodeError } from "../wire/decode";
import { parseJson, parseJsonByParts } from "../wire/json";
import { decodeRefusal, unreadableRefusal } from "../wire/refusal";
import type { Refusal } from "../wire/refusal";
import type { Endpoint } from "./endpoints";

// Who the device is to hera: the id the gateway gave it at pairing, null
// until it has one, and its key (C4.4). `point` is the key's public point,
// 65 bytes in base64url, which a pairing signs under.
export interface Identity { deviceId: string | null; privateKey: CryptoKey; point: string }

// Why a call failed.
// - refused: hera answered outside 2xx, and `refusal` is its body, or the
//   device's own line when the body is not C0.6's.
// - transport: no answer, or none within the time; the request may or may
//   not have reached hera.
// - decoding: a 2xx that cannot be read as the call's answer, or, for the
//   stream's opening, one that is not a 200 of the event stream's type.
// - notPaired: the call signs under a device id and there is none, or the
//   client has ended.
// - aborted: the caller's signal.
// - target: the URL parser would send another target than the one signed, or
//   the query has text that cannot be encoded; nothing was signed or sent.
export type GatewayErrorKind = "refused" | "transport" | "decoding" | "notPaired" | "aborted" | "target";

export class GatewayError extends Error {
  readonly kind: GatewayErrorKind;
  // The status of a refusal; null for every other kind.
  readonly status: number | null;
  // hera's refusal, whose `error.reason` is the line to show; null for every other kind.
  readonly refusal: Refusal | null;

  // The message is the kind, with a refusal's status, unless one is given. It
  // never holds a value hera sent, which can be a Positron item's text (C1.6):
  // a decoding failure's names the call and where it failed, and a refusal's
  // line is in `refusal`, not here.
  constructor(kind: GatewayErrorKind, status: number | null = null, refusal: Refusal | null = null, message?: string) {
    super(message ?? (status === null ? kind : kind + " (" + String(status) + ")"));
    this.name = "GatewayError";
    this.kind = kind;
    this.status = status;
    this.refusal = refusal;
  }
}

// How long a call waits for its answer, body included, before it gives up.
export const CALL_TIMEOUT_MS = 15_000;

export interface ClientDeps {
  fetch: typeof fetch;
  // The origin every call goes to, as `location.origin` spells it: scheme, host and port, with nothing after.
  origin: string;
  // The device's identity now; null for a browser that keeps no key.
  identity: () => Promise<Identity | null>;
  // The time, in milliseconds since 1970: each signature's `created`, and each journal record's time.
  now: () => number;
  // A new nonce for each transmission (C4.3); newNonce unless given.
  nonce?: () => string;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
  // Records the ids the device signs under, an answer's, a message's and
  // that of a write which is neither; null, or left out, keeps no journal.
  journal?: { record(id: string, kind: "answer" | "message" | "write", at: number): Promise<void> } | null;
}

// The functions of ClientDeps, each to be called with no receiver.
type Functions = Required<Pick<ClientDeps, "fetch" | "identity" | "now" | "nonce" | "setTimeout" | "clearTimeout">>;

// The page's own fetch and timers refuse to run as members of another
// object, the one that holds them here included. So each function is taken
// out of `deps` once and called by its own name.
function detached(deps: ClientDeps): Functions {
  const { fetch, identity, now, nonce = newNonce, setTimeout, clearTimeout } = deps;
  return {
    fetch: (input, init) => fetch(input, init),
    identity: () => identity(),
    now: () => now(),
    nonce: () => nonce(),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
  };
}

// A request signed and ready: what fetch is given, but for its signal.
interface SignedRequest { url: string; init: RequestInit }

// Whether a request for `path` and `query` at `origin` goes out with exactly
// that target. The signature covers the raw path and query (C4.2), and hera
// verifies the target as it arrives, so a target the URL parser would write
// otherwise, a dot segment removed or a space encoded, would be refused as a
// bad signature, and one that named another origin must never leave. The
// parser is asked, and its answer compared: the origin, the path, the query
// and no fragment.
function sendsAsSigned(origin: string, path: string, query: string): boolean {
  // The parser keeps a path that begins with two slashes, but whoever reads
  // such a target by itself may take what follows them for a host (RFC 3986,
  // 4.2).
  if (path.startsWith("//")) return false;
  let parsed: URL;
  try {
    parsed = new URL(origin + (query === "" ? path : path + "?" + query));
  } catch {
    return false;
  }
  return parsed.origin === origin && parsed.pathname === path && parsed.search === (query === "" ? "" : "?" + query) && parsed.hash === "";
}

// The query of `endpoint` as it is signed and sent, or null for one that
// cannot be: a name or a value with half of a surrogate pair by itself, which
// has no UTF-8 (crypto/query.ts).
function queryOf<R>(endpoint: Endpoint<R>): string | null {
  try {
    return encodeQuery(endpoint.query);
  } catch {
    return null;
  }
}

// Whether the caller has given the call up. A function, since the compiler
// takes a signal it has seen unaborted to stay so across a wait.
function gaveUp(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

function isSuccess(status: number): boolean {
  return status >= 200 && status <= 299;
}

// hera's refusal in `text`, or, when that is not C0.6's body, the device's own line for `status`.
function refusalOf(status: number, text: string): Refusal {
  try {
    return decodeRefusal(parseJson(text));
  } catch {
    return unreadableRefusal(status);
  }
}

// The answer of `endpoint` that `text` spells; an empty body is given to the
// decoder as null. The document is checked whole before the decoder sees it,
// read as the endpoint says where it names a way of its own (`parse`), unless
// the endpoint's answer is one that is read part by part. A body that
// is not JSON, and one the decoder refuses, are a decoding failure, named by
// the call's method and path, never its query, and by the DecodeError's own
// message, which holds the place and no value.
function answerOf<R>(endpoint: Endpoint<R>, text: string): R {
  try {
    return endpoint.decode(text === "" ? null : endpoint.byParts === true ? parseJsonByParts(text) : parseJson(text, endpoint.parse));
  } catch (error) {
    const call = endpoint.method + " " + endpoint.path;
    throw new GatewayError("decoding", null, null, error instanceof DecodeError ? call + ": " + error.message : call);
  }
}

// Whether `response` is hera's stream (C2.4): a 200 whose content type is
// the event stream's, whatever the type's case and its parameters. Any other
// 2xx is not: a proxy that answers the stream's request with a page of its
// own, or holds the body back under another type, opens no stream.
function isEventStream(response: Response): boolean {
  const type = (response.headers.get("content-type") ?? "").split(";")[0] ?? "";
  return response.status === 200 && type.trim().toLowerCase() === "text/event-stream";
}

export class GatewayClient {
  readonly #origin: string;
  readonly #journal: NonNullable<ClientDeps["journal"]> | null;
  readonly #fn: Functions;
  #ended = false;

  constructor(deps: ClientDeps) {
    this.#origin = deps.origin;
    this.#journal = deps.journal ?? null;
    this.#fn = detached(deps);
  }

  // Makes the call and reads its answer with the endpoint's decoder. It gives
  // up CALL_TIMEOUT_MS after the request went, by aborting it, as a transport
  // failure; `signal` aborts it as `aborted`. The page's one caller that
  // hands a signal is the read history's search, through the answer flow's
  // `call`, for the words John has typed past: the abort saves the answer's
  // work, and not hera's count of the read, which she takes as the request
  // arrives.
  //
  // Throws a GatewayError of the kind that says why. An error of the
  // identity, the journal or the key is thrown as it stands, and nothing was
  // sent.
  async call<R>(endpoint: Endpoint<R>, signal?: AbortSignal): Promise<R> {
    const request = await this.#signed(endpoint, signal);
    // The signed request comes back a tick after the signing last looked at
    // the caller's signal. An abort in that tick fires no listener that is
    // added from here on, so the signal is read once more, and from this line
    // to the fetch nothing waits.
    if (gaveUp(signal)) throw new GatewayError("aborted");
    // One signal for the request: the caller's, and the time.
    const sending = new AbortController();
    let timedOut = false;
    const stop = (): void => sending.abort();
    const timer = this.#fn.setTimeout(() => {
      timedOut = true;
      sending.abort();
    }, CALL_TIMEOUT_MS);
    signal?.addEventListener("abort", stop, { once: true });
    let status: number;
    let text: string;
    try {
      const response = await this.#fn.fetch(request.url, { ...request.init, signal: sending.signal });
      status = response.status;
      text = await response.text();
    } catch {
      this.#stillPaired();
      throw new GatewayError(gaveUp(signal) && !timedOut ? "aborted" : "transport");
    } finally {
      this.#fn.clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
    }
    this.#stillPaired();
    if (!isSuccess(status)) throw new GatewayError("refused", status, refusalOf(status, text));
    return answerOf(endpoint, text);
  }

  // Opens the stream and hands over its body for a 200 whose content type is
  // `text/event-stream`. A status outside 2xx is read and thrown as a
  // refusal. Any other 2xx is a failure to open, thrown as `decoding`: it is
  // an answer that cannot be read as the stream, and its body is let go. The
  // request is signed as a call's is. It has no time limit of its own:
  // `signal` ends the opening, as `aborted`, and afterwards the body, whose
  // reader then sees the abort.
  async open(endpoint: Endpoint<null>, signal: AbortSignal): Promise<ReadableStream<Uint8Array>> {
    const request = await this.#signed(endpoint, signal);
    // As in call: an abort in the tick since the signing's last look sends nothing.
    if (gaveUp(signal)) throw new GatewayError("aborted");
    let response: Response;
    let refused: string | null = null;
    let body: ReadableStream<Uint8Array> | null = null;
    try {
      response = await this.#fn.fetch(request.url, { ...request.init, signal });
      if (!isSuccess(response.status) && !this.#ended) refused = await response.text();
      else if (isEventStream(response) && !this.#ended) body = response.body;
      // A stream that opens for a client that has ended, and a 2xx that is no stream, are let go, read by no one.
      else await response.body?.cancel();
    } catch {
      this.#stillPaired();
      throw new GatewayError(gaveUp(signal) ? "aborted" : "transport");
    }
    this.#stillPaired();
    if (refused !== null) throw new GatewayError("refused", response.status, refusalOf(response.status, refused));
    if (body === null) throw new GatewayError("decoding", null, null, endpoint.method + " " + endpoint.path + ": not an event stream");
    return body;
  }

  // Ends the client, for good: the pairing it called for is over, as when
  // hera revokes the device (the design, 5.3). No call goes after this, and
  // whatever comes back for one on its way is dropped.
  end(): void {
    this.#ended = true;
  }

  #stillPaired(): void {
    if (this.#ended) throw new GatewayError("notPaired");
  }

  // Steps 1 to 5 but the sending: the request for `endpoint`, signed now.
  // After each wait it looks again at whether the client has ended, and at
  // last at the caller's signal, so that a call given up meanwhile sends
  // nothing.
  async #signed<R>(endpoint: Endpoint<R>, signal: AbortSignal | undefined): Promise<SignedRequest> {
    this.#stillPaired();
    if (gaveUp(signal)) throw new GatewayError("aborted");
    const identity = await this.#fn.identity();
    this.#stillPaired();
    if (identity === null) throw new GatewayError("notPaired");
    let keyId: string;
    if (endpoint.signWith === "pairing") keyId = "pair:" + identity.point;
    else if (identity.deviceId === null) throw new GatewayError("notPaired");
    else keyId = identity.deviceId + ".sig";
    if (endpoint.journal !== null && this.#journal !== null) {
      await this.#journal.record(endpoint.journal.id, endpoint.journal.kind, this.#fn.now());
      this.#stillPaired();
    }
    const query = queryOf(endpoint);
    if (query === null || !sendsAsSigned(this.#origin, endpoint.path, query)) throw new GatewayError("target");
    const body = endpoint.body === null ? null : canonicalBytes(endpoint.body);
    const signed = await sign({
      method: endpoint.method,
      path: endpoint.path,
      query,
      body: body ?? new Uint8Array(0),
      keyId,
      // Whole seconds, never rounded up.
      created: Math.floor(this.#fn.now() / 1000),
      nonce: this.#fn.nonce(),
      key: identity.privateKey,
    });
    this.#stillPaired();
    if (gaveUp(signal)) throw new GatewayError("aborted");
    // No credential goes and none is kept, no redirect is followed, and no cache answers in hera's place.
    const init: RequestInit = { method: endpoint.method, headers: { ...signed }, cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" };
    if (body !== null) {
      // C0.2's Content-Type, beside a body only.
      init.headers = { ...signed, "Content-Type": "application/json" };
      init.body = body;
    }
    return { url: this.#origin + (query === "" ? endpoint.path : endpoint.path + "?" + query), init };
  }
}
