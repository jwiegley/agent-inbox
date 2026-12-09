// A stand-in for a Codex session's approval of a patch (C8.28; the gateway's
// `shape.codexask.shape_codex_approval`), as large as hera serves one whole
// (J196, John's answer of 2026-12-08: 400 lines and 40,000 characters), and
// the form she serves of one that is larger.
//
// The open question of a fleet session is given that shape on its way to
// the page (support/typedRow.ts, `standsIn`), and nothing of the gateway or
// of the fleet is changed: the dialog's own title as its question; its
// context the patch's files, each a whole path in a code span, and the
// patch in a fence of `text`; its two options by the dialog's names, the
// second with what it does; the risk that stands on an approval's own
// floor; and neither a Reply nor a Chat. A patch that is cut has the line
// of what is not shown after its fence, the mark that it is answered at its
// terminal, and both options disabled for that line. The item's id, its
// tag and its asker stay hera's own. And an approval of a command, for the
// line of where it runs (CC-174).
//
// An answer from the page carries the digest of the item it shows (C5.1),
// which is no longer hera's: so a case reads that the answers stand where a
// hand reaches them and presses none.
import type { BrowserContext } from "@playwright/test";
import { standsIn } from "./typedRow";
import type { Reshape } from "./typedRow";

// The dialog's title, its two rows and what its No does (the gateway's `shape.codexask`).
export const PATCH_ASK = "Would you like to make the following edits?";
export const PATCH_YES = "Yes, proceed", PATCH_NO = "No, and tell Codex what to do differently";
export const PATCH_STOPS = "Stops the session's turn: it then waits for your instruction.";
// hera's line of an item that is answered at its terminal, and of a session's own question that takes no Reply and no Chat (the gateway's `vocab`).
export const AT_THE_TERMINAL = "Answer at the terminal";
const NO_WORDS = "A typed answer: answer at the terminal";
// The line that stands for what was cut of a patch, its last (the gateway's `PREVIEW_CUT`).
const CUT = "...";

// The files of the stand-in's patch, each by its whole path: made up, and the second long enough to need three lines of a phone.
export const PATCH_FILES = [
  "/home/dev/made-up/project/src/store.py",
  "/home/dev/made-up/a-project-with-a-long-name/packages/notification-preferences/src/components/settings/panels/advanced/AdvancedNotificationPreferencesPanelContainer.tsx",
];

// The most characters of one line of a made patch, and how often a line is that long.
const LONG = 320, EVERY = 23;

// The `count` lines of a made patch, its first and last the patch's own marks: each of the others says its number, and one in EVERY is LONG
// characters on one line with no blank after its number, as a line of minified code is. With `chars`, the lines are filled until the patch,
// its lines' ends counted, is that many characters exactly.
export function patchLines(count: number, chars?: number): string[] {
  const lines = ["*** Begin Patch", "*** Update File: src/store.py", "@@ def keep(entry):"];
  for (let at = lines.length + 1; at < count; at += 1) {
    const head = (at % 3 === 0 ? "-" : "+") + "    line " + String(at) + " of the patch";
    lines.push(at % EVERY === 0 ? head + ":" + "x".repeat(LONG - head.length - 1) : head);
  }
  lines.push("*** End Patch");
  if (chars === undefined) return lines;
  // What is short of `chars` is shared among the short lines, in words of ten characters.
  let short = chars - lines.join("\n").length;
  if (short < 0) throw new Error("a made patch of " + String(count) + " lines is longer than " + String(chars) + " characters before it is filled");
  for (let at = 3; short > 0; at = at + 1 < count - 1 ? at + 1 : 3) {
    const line = lines[at] ?? "";
    if (line.length >= LONG) continue;
    const more = Math.min(short, 10);
    lines[at] = line + " filled up".slice(0, more);
    short -= more;
  }
  return lines;
}

// The line hera says of a patch of `all` lines of which she shows the first `shown` (the gateway's `shape.codexask._patch`).
export function notShown(shown: number, all: number): string {
  return "Shown: the first " + String(shown) + " of the patch's " + String(all) + " lines. Not shown: " + String(all - shown) + ".";
}

// The context hera serves of the patch `lines`, of which she shows at most `most` lines: the files, the fence, and under it the line of what is not shown where it is cut.
export function patchContext(lines: readonly string[], most: number): string {
  const files = "Files:\n\n" + PATCH_FILES.map((file) => "- `" + file + "`").join("\n");
  const cut = lines.length > most;
  const fence = "```text\n" + (cut ? [...lines.slice(0, most), CUT] : lines).join("\n") + "\n```";
  return [files, fence, ...(cut ? [notShown(most, lines.length)] : [])].join("\n\n");
}

// The shape of a Codex patch approval whose context is `context`: one the inbox answers, or with `cut` one for its terminal.
function patchShape(context: string, cut: boolean): Reshape {
  return (whole) => {
    const marks: unknown = whole["marks"], escapes: unknown = whole["escapes"];
    const option = (key: string, label: string, description: string | null): Record<string, unknown> =>
      ({ key, label, description, recommended: false, enabled: !cut, disabled_reason: cut ? AT_THE_TERMINAL : null });
    const off = { enabled: false, via: null, reason: cut ? AT_THE_TERMINAL : NO_WORDS };
    return { ...whole, ask: PATCH_ASK, context, context_format: "markdown", command: null,
      options: [option("1", PATCH_YES, null), option("2", PATCH_NO, PATCH_STOPS)],
      risk: { level: "risky", rule: "codex-approval", context_word: null },
      marks: { ...(typeof marks === "object" && marks !== null ? marks : {}), needs_pane: cut ? AT_THE_TERMINAL : null },
      escapes: { ...(typeof escapes === "object" && escapes !== null ? escapes : {}), reply: off, chat: off } };
  };
}

// The dialog's title of a command's approval, and the stand-in's command and its reason (the gateway's `shape.codexask`).
export const COMMAND_ASK = "Would you like to run the following command?";
export const COMMAND = "pytest -q gateway/tests", COMMAND_REASON = "the suite needs the network";

// The shape of a Codex approval of a command that runs in `directory`: the command in the item's own place for one, and its context the call's
// reason and where it runs, a whole path in a code span (CC-174).
function commandShape(directory: string): Reshape {
  return (whole) => ({ ...patchShape("Reason: " + COMMAND_REASON + "\n\nDirectory: `" + directory + "`", false)(whole), ask: COMMAND_ASK,
    command: { text: COMMAND, warning: null, clipped: false } });
}

// For every page of `context` loaded from now on: the open question of the session titled `title` is a Codex approval of a command that runs in `directory`.
export function commandAsked(context: BrowserContext, title: string, directory: string): Promise<void> {
  return standsIn(context, title, commandShape(directory));
}

// For every page of `context` loaded from now on: the open question of the session titled `title` is a Codex approval of the patch `lines`, of
// which hera shows at most `most` lines.
export function patchAsked(context: BrowserContext, title: string, lines: readonly string[], most: number): Promise<void> {
  return standsIn(context, title, patchShape(patchContext(lines, most), lines.length > most));
}
