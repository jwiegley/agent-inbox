// A stand-in for a session's own question that takes only a typed answer
// (J189; the gateway's `shape_native` with no option, whose mark is hera's
// line `vocab.TYPED_ANSWER`). The fixture fleet has no session with such a
// call: its one own-call session asks Claude's AskUserQuestion, which always
// has options, and its one Pi session stands in pi-goal-x's dialog. So the
// open question of a fleet session is given that shape on its way to the
// page, wherever hera serves it, and nothing of the gateway or of the fleet
// is changed: it has no option, the mark that it is answered at its
// terminal for hera's line, and neither a Reply nor a Chat, each for the
// same line. Everything else of the item is hera's own: its id, its tag, its
// asker and its ask, so that its Mark read is a write hera takes, its
// terminal's view is the session's real pane, and an answer made in that
// pane is hera's own word that takes the item out of the stream. An item
// that has left the stream is passed on as it is.
//
// The three ways an item reaches the page: the events of a sync, a read of
// one item or of several, and the frames of the stream, the last by the
// page's own `fetch`, wrapped before the client takes it (as
// e2e/glance.spec.ts does for a list of a test's own). The item's display
// digest is of its options among the rest (C5.1), and the page says so in
// its console where the digest it is served is not the one it computes: so
// the digest is made anew for the item as changed, by the client's own
// function, here in Node, to which the page hands each line of a frame.
import type { BrowserContext } from "@playwright/test";
import { digestOf } from "./digest";

// The two shapes hera gives a question that has no option: `terminal`, one she cannot type into, marked for its
// terminal by her line with its Reply disabled for it (J189's first form); and `words`, one she types his answer
// into (CC-166): no mark, its Reply enabled via `native-text`. In both the Chat is disabled for her line.
export type TypedShape = "terminal" | "words";

// hera's own digest of each item the stand-in changed, by the item's id: what a write to it must carry for hera to take it.
export type RealDigests = Map<string, string>;

// `value` with every open poll that the session titled `title` asks made a typed-answer question for `line`, in the
// shape `shape`, to any depth, each with the digest of what it now is; hera's own digest of each is noted in `real`.
export async function retyped(value: unknown, title: string, line: string, shape: TypedShape = "terminal", real: RealDigests = new Map()): Promise<unknown> {
  const walk = async (one: unknown): Promise<unknown> => {
    if (Array.isArray(one)) return Promise.all(one.map(walk));
    if (typeof one !== "object" || one === null) return one;
    const whole = Object.fromEntries(Object.entries(one));
    const asker: unknown = whole["asker"], marks: unknown = whole["marks"], escapes: unknown = whole["escapes"];
    const asks = typeof whole["id"] === "string" && whole["kind"] === "poll" && whole["stream"] !== null && whole["stream"] !== undefined
      && typeof asker === "object" && asker !== null && Reflect.get(asker, "title") === title && typeof marks === "object" && marks !== null;
    if (!asks) return Object.fromEntries(await Promise.all(Object.entries(whole).map(async ([key, held]): Promise<[string, unknown]> => [key, await walk(held)])));
    const off = { enabled: false, via: null, reason: line }, reply = shape === "words" ? { enabled: true, via: "native-text", reason: null } : off;
    if (typeof whole["display_digest"] === "string") real.set(whole["id"], whole["display_digest"]);
    const item = { ...whole, options: [], marks: { ...marks, needs_pane: shape === "words" ? null : line },
      escapes: { ...(typeof escapes === "object" && escapes !== null ? escapes : {}), reply, chat: off } };
    return { ...item, display_digest: await digestOf({ item }) };
  };
  return walk(value);
}

// The name, on a page's `window`, of the function that changes one line of a frame, in Node.
const CHANGE_LINE = "inboxE2eTypedLine";

// In the page, before any script of it: the frames of the stream, each line of data handed to the function `name` of the window and passed on as it answers.
function wrapStream(name: string): void {
  const real = window.fetch.bind(window);
  const changed = async (text: string): Promise<string> => {
    const change: unknown = Reflect.get(window, name);
    return text.startsWith("data:") && typeof change === "function" ? String(await change(text)) : text;
  };
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const response = await real(input, init);
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (new URL(url, location.href).pathname !== "/v1/stream" || response.body === null || !response.ok) return response;
    const decoder = new TextDecoder(), encoder = new TextEncoder();
    let rest = "";
    const frames = new TransformStream<Uint8Array, Uint8Array>({
      async transform(chunk, out) {
        const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
        rest = lines.pop() ?? "";
        if (lines.length === 0) return;
        const made: string[] = [];
        for (const one of lines) made.push(await changed(one));
        out.enqueue(encoder.encode(made.join("\n") + "\n"));
      },
      async flush(out) {
        if (rest !== "") out.enqueue(encoder.encode(await changed(rest)));
      },
    });
    return new Response(response.body.pipeThrough(frames), { status: response.status, statusText: response.statusText, headers: response.headers });
  };
}

// For every page of `context` loaded from now on: the open question of the session titled `title` is a typed-answer
// question for `line`, in the shape `shape`. What is given back holds hera's own digest of each item so changed.
export async function typedAnswers(context: BrowserContext, title: string, line: string, shape: TypedShape = "terminal"): Promise<RealDigests> {
  const real: RealDigests = new Map();
  // A sync's events, and a read of one item or of several: hera's own answer, changed on its way.
  await context.route((url) => url.pathname === "/v1/sync" || url.pathname === "/v1/items" || url.pathname.startsWith("/v1/items/"), async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    let heras: unknown;
    try {
      heras = response.ok() ? await response.json() : undefined;
    } catch {
      heras = undefined;
    }
    if (heras === undefined) return route.fulfill({ response });
    const headers = Object.fromEntries(Object.entries(response.headers()).filter(([name]) => !["content-length", "content-encoding"].includes(name.toLowerCase())));
    return route.fulfill({ status: response.status(), headers, body: JSON.stringify(await retyped(heras, title, line, shape, real)) });
  });
  // A line of a frame, `data:` and its JSON: the same with its JSON changed; a line that is no JSON as it is.
  await context.exposeFunction(CHANGE_LINE, async (text: string): Promise<string> => {
    try {
      return "data: " + JSON.stringify(await retyped(JSON.parse(text.slice(5)), title, line, shape, real));
    } catch {
      return text;
    }
  });
  await context.addInitScript(wrapStream, CHANGE_LINE);
  return real;
}
