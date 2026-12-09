// A stand-in for what the fleet's own question of boxes cannot draw (CC-179; J202). The fleet's session asks a
// question that takes several of three options, each with a description of one short line, all of which can be
// chosen (`dev-fleet own-call --choice`; support/fleet.ts). What it has not: four options whose descriptions run
// to two lines of a phone, and an option that cannot be chosen.
//
// For those, the open question of a fleet session is given that shape on its way to the page
// (support/typedRow.ts, `standsIn`): hera's `select` of `many`, four options with a description each, the line
// her context says of such a question, and neither a Reply nor a Chat. The item's id, its tag and its asker stay
// hera's own. An answer from the page would carry the digest of the item as changed, which is not hera's: a case
// on the stand-in checks boxes and sends nothing.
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
// four options may be chosen, with `off` the keys of the options that cannot be.
export function severalAsked(context: BrowserContext, title: string, off: readonly string[] = []): Promise<void> {
  return standsIn(context, title, (whole) => {
    const escapes: unknown = whole["escapes"];
    const none = { enabled: false, via: null, reason: NO_WORDS };
    return { ...whole, ask: SEVERAL_ASK, context: SEVERAL_CONTEXT, context_format: "markdown", select: "many",
      options: SEVERAL_OPTIONS.map(([key, label, description]) => ({ key, label, description, recommended: false, enabled: !off.includes(key),
        disabled_reason: off.includes(key) ? "Not offered for this branch" : null })),
      escapes: { ...(typeof escapes === "object" && escapes !== null ? escapes : {}), reply: none, chat: none } };
  });
}

// For every page of `context` loaded while `stands.on`: the open question of the session titled `title` is served without what says
// that it takes several options, as a page from before such questions reads it: `select` is null, and nothing else of the item is other.
// hera's digest of an item does not cover `select`, so an answer of this page's carries hera's own digest and is hers to judge. Given
// back: the switch; with `on` false the item is hera's own again from the page's next read.
export async function oneAskedAsBefore(context: BrowserContext, title: string): Promise<{ on: boolean }> {
  const stands = { on: true };
  await standsIn(context, title, (whole) => (stands.on ? { ...whole, select: null } : whole));
  return stands;
}
