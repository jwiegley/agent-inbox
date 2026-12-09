// A stand-in for a question of which several options may be chosen (CC-179; J202), until the fixture fleet has a
// session that asks one. The open question of a fleet session is given that shape on its way to the page
// (support/typedRow.ts, `standsIn`): hera's `select` of `many`, four options with a description each, the line
// her context says of such a question, and neither a Reply nor a Chat. The item's id, its tag and its asker stay
// hera's own.
//
// An answer of several is a body hera does not take yet: it names the options in `choices`, its `choice` is
// null, and its digest is of the item as changed; and a request is signed over its body, so it cannot be made
// one she takes on its way. So the page's answer is held to its form by the test, as the page sent it, and is
// answered here in hera's place: her 202 of a held write (C3.1), under a hold of the answer's own length, and,
// for the Undo of that hold, her word that it is undone (C3.3). Nothing of it reaches hera, who holds the
// question open throughout: what a case reads after the press is the page's own doing up to the hold's end, and
// the receipt of an answer delivered is the fleet's own session's to show, once it asks such a question.
import { randomUUID } from "node:crypto";
import type { BrowserContext } from "@playwright/test";
import { standsIn } from "./typedRow";

// The stand-in's question, its options, each by key, label and description, and hera's line of such a question in its context.
export const SEVERAL_ASK = "Which checks should run before the merge?";
export const SEVERAL_OPTIONS: readonly (readonly [key: string, label: string, description: string])[] = [
  ["1", "Unit tests", "Run the unit suite of the gateway and of the page, which takes about four minutes on Hera."],
  ["2", "Browser cases", "Run the Playwright cases in the four projects, one project at a time, on the fixture fleet."],
  ["3", "Lint", "Check the sources for the marks of a merge and for text that is not ASCII, in every file."],
  ["4", "Type check", "Run the compiler under both configurations, the page's whole and the core's alone."],
];
export const SEVERAL_CONTEXT = "More than one option may be chosen.";
const NO_WORDS = "A typed answer: answer at the terminal";

// For every page of `context` loaded from now on: the open question of the session titled `title` is a question of which several of
// four options may be chosen, with `off` the keys of the options that cannot be; and an answer of several, and the Undo of its hold,
// is answered in hera's place.
export async function severalAsked(context: BrowserContext, title: string, off: readonly string[] = []): Promise<void> {
  await standsIn(context, title, (whole) => {
    const escapes: unknown = whole["escapes"];
    const none = { enabled: false, via: null, reason: NO_WORDS };
    return { ...whole, ask: SEVERAL_ASK, context: SEVERAL_CONTEXT, context_format: "markdown", select: "many",
      options: SEVERAL_OPTIONS.map(([key, label, description]) => ({ key, label, description, recommended: false, enabled: !off.includes(key),
        disabled_reason: off.includes(key) ? "Not offered for this branch" : null })),
      escapes: { ...(typeof escapes === "object" && escapes !== null ? escapes : {}), reply: none, chat: none } };
  });
  // Set after the stand-in's own route, so that they are asked first. An answer of several: hera's 202 of a held write.
  const holds = new Map<string, string>();
  await context.route((url) => /^\/v1\/items\/[^/]+\/answer$/.test(url.pathname), async (route) => {
    const request = route.request();
    let body: unknown;
    try {
      body = request.postDataJSON();
    } catch {
      body = null;
    }
    if (request.method() !== "POST" || typeof body !== "object" || body === null || !Array.isArray(Reflect.get(body, "choices"))) return route.fallback();
    const target = decodeURIComponent(new URL(request.url()).pathname.split("/")[3] ?? ""), holdId = randomUUID(), now = Date.now();
    const held = Number(Reflect.get(body, "hold_ms") ?? 0);
    holds.set(holdId, target);
    return route.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ hold_id: holdId, due_at: new Date(now + held).toISOString(), op: "answer", target,
      answer_id: Reflect.get(body, "answer_id"), message_id: null, replayed: false,
      receipt: { state: "held", code: null, text: "Held", at: new Date(now).toISOString() }, chat_id: null }) });
  });
  // The Undo of such a hold: hera's word that it is undone.
  await context.route((url) => /^\/v1\/holds\/[^/]+$/.test(url.pathname), async (route) => {
    const request = route.request(), holdId = new URL(request.url()).pathname.split("/")[3] ?? "", target = holds.get(holdId);
    if (request.method() !== "DELETE" || target === undefined) return route.fallback();
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ hold_id: holdId, state: "cancelled", op: "answer", target }) });
  });
}
