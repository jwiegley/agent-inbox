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
//
// The same way serves any other shape that a fleet session's open question
// is to stand in for (`standsIn`, with what makes the shape): a Codex
// approval of a patch of a given size is one (support/patch.ts). And it
// serves a state that the fleet cannot bring an item to (`standsInBy`, with
// what changes hera's answer): a task list's review that ended at its
// terminal under hera's walk is one (support/goalReview.ts).
import type { BrowserContext } from "@playwright/test";
import { digestOf } from "./digest";

// What a stand-in makes of an open question of its session: the item as hera serves it, and the item to draw in its place, without its digest.
export type Reshape = (item: Record<string, unknown>) => Record<string, unknown>;

// `value` with every open poll that the session titled `title` asks given the shape that `reshape` makes of it, to any depth, each with the digest of what it now is.
export async function reshaped(value: unknown, title: string, reshape: Reshape): Promise<unknown> {
  const walk = async (one: unknown): Promise<unknown> => {
    if (Array.isArray(one)) return Promise.all(one.map(walk));
    if (typeof one !== "object" || one === null) return one;
    const whole = Object.fromEntries(Object.entries(one));
    const asker: unknown = whole["asker"], marks: unknown = whole["marks"];
    const asks = typeof whole["id"] === "string" && whole["kind"] === "poll" && whole["stream"] !== null && whole["stream"] !== undefined
      && typeof asker === "object" && asker !== null && Reflect.get(asker, "title") === title && typeof marks === "object" && marks !== null;
    if (!asks) return Object.fromEntries(await Promise.all(Object.entries(whole).map(async ([key, held]): Promise<[string, unknown]> => [key, await walk(held)])));
    const item = reshape(whole);
    return { ...item, display_digest: await digestOf({ item }) };
  };
  return walk(value);
}

// The shape of a typed-answer question for `line`: no option, the mark for the line, and neither a Reply nor a Chat, each for the same line.
function typed(line: string): Reshape {
  return (whole) => {
    const marks: unknown = whole["marks"], escapes: unknown = whole["escapes"];
    const off = { enabled: false, via: null, reason: line };
    return { ...whole, options: [], marks: { ...(typeof marks === "object" && marks !== null ? marks : {}), needs_pane: line },
      escapes: { ...(typeof escapes === "object" && escapes !== null ? escapes : {}), reply: off, chat: off } };
  };
}

// `value` with every open poll that the session titled `title` asks made a typed-answer question for `line`, to any depth, each with the digest of what it now is.
export function retyped(value: unknown, title: string, line: string): Promise<unknown> {
  return reshaped(value, title, typed(line));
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

// For every page of `context` loaded from now on: the open question of the session titled `title` has the shape that `reshape` makes of it.
export function standsIn(context: BrowserContext, title: string, reshape: Reshape): Promise<void> {
  return standsInBy(context, (heras) => reshaped(heras, title, reshape));
}

// For every page of `context` loaded from now on: whatever hera serves of items, by each of the three ways, is what `change` makes of it. One
// such stand-in for a context: the function that changes a frame's line is given to its pages under one name.
export async function standsInBy(context: BrowserContext, change: (heras: unknown) => Promise<unknown>): Promise<void> {
  // A sync's events, and a read of one item or of several: hera's own answer, changed on its way. A page that is closed while an answer of
  // hera's is on its way takes none, and the answer is then gone from under the route (`disposed`, `closed`): the test is over, and that is
  // no failure of it. Anything else that fails here is thrown.
  const gone = (error: unknown): boolean => /has been disposed|has been closed|Target closed/.test(error instanceof Error ? error.message : String(error));
  await context.route((url) => url.pathname === "/v1/sync" || url.pathname === "/v1/items" || url.pathname.startsWith("/v1/items/"), async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    try {
      const response = await route.fetch();
      let heras: unknown;
      try {
        heras = response.ok() ? await response.json() : undefined;
      } catch {
        heras = undefined;
      }
      if (heras === undefined) return await route.fulfill({ response });
      const headers = Object.fromEntries(Object.entries(response.headers()).filter(([name]) => !["content-length", "content-encoding"].includes(name.toLowerCase())));
      return await route.fulfill({ status: response.status(), headers, body: JSON.stringify(await change(heras)) });
    } catch (error) {
      if (!gone(error)) throw error;
    }
  });
  // A line of a frame, `data:` and its JSON: the same with its JSON changed; a line that is no JSON as it is.
  await context.exposeFunction(CHANGE_LINE, async (text: string): Promise<string> => {
    try {
      return "data: " + JSON.stringify(await change(JSON.parse(text.slice(5))));
    } catch {
      return text;
    }
  });
  await context.addInitScript(wrapStream, CHANGE_LINE);
}

// For every page of `context` loaded from now on: the open question of the session titled `title` is a typed-answer question for `line`.
export function typedAnswers(context: BrowserContext, title: string, line: string): Promise<void> {
  return standsIn(context, title, typed(line));
}
