// What a test asks of the run's fixture fleet (gateway/README.md, "The web
// mode in development"): its commands, run once each through the tool, and
// its panes, read and typed into on the fleet's own tmux server, which stands
// under the run's state directory and is never the caller's. A test types
// into a pane through paneKeys alone. And what several specs ask of a pane's
// text: that it comes to hold a line, that a session's pane was typed exactly
// one line more, however full it is (typed.ts), and dev-menu's question
// answered where it stands.
import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { readEnv } from "./env";
import { inbox } from "./gateway";
import type { Done } from "./gateway";
import { RECORDED_WAIT_MS } from "./page";
import { oneMoreTyped, typedLines } from "./typed";

// The tmux session of each pane of the fleet, by the session's title.
const SESSIONS: Readonly<Record<string, string>> = {
  "dev-menu": "agentdeck_dev-menu_de0e0001",
  "dev-prose": "agentdeck_dev-prose_de0e0002",
  "conductor-dev-steward": "agentdeck_conductor-dev-steward_de0e0003",
  "dev-permission": "agentdeck_dev-permission_de0e0004",
  "dev-positron": "agentdeck_dev-positron_de0e0005",
};

const TMUX_WAIT_MS = 10_000;

// What dev-menu's pane shows while its menu is open: the menu's last line.
export const MENU_OPEN = "Enter to select";
// What dev-menu's pane says once its menu has taken option 1.
export const STRICT_TAKEN = "Using Strict (Recommended) for the evaluation.";

function said(done: Done): string {
  return done.stdout + done.stderr;
}

// `dev-fleet` and `args`, for the run's own gateway.
export function fleet(args: string[]): Done {
  return inbox(["dev-fleet", ...args]);
}

// One pass of the scanner's stand-in, beside the fleet's loop, so that a test
// need not wait the loop's 60 s for what a session has just asked. A pass
// that fails throws what it wrote on its standard error.
export function scan(): void {
  const done = fleet(["scan"]);
  if (done.status !== 0) throw new Error("dev-fleet scan failed: " + done.stderr.trimEnd());
}

// A fresh menu on dev-menu, or a fresh dialog on dev-permission, with `esc`
// the dialog whose No row takes no text; then a pass, so that it is paged.
// The fleet refuses while the session's form is still open: that is no
// failure, since the form a test asked for is then there. Any other refusal
// is thrown.
export function openForm(title: "dev-menu" | "dev-permission", options: { esc?: boolean } = {}): void {
  const done = fleet(["menu", title, ...(options.esc === true ? ["--esc"] : [])]);
  const stillOpen = title + " has a call still open: answer it first";
  if (done.status !== 0 && done.stderr.trimEnd() !== stillOpen)
    throw new Error("dev-fleet menu " + title + " failed; it printed:\n" + said(done));
  scan();
}

// A question declared for the session `title`, by inbox-declare's own
// arguments as they stand (`--ask`, `--option` and the rest): the id of its
// record, which the command prints.
export function declare(title: string, args: string[]): string {
  const done = fleet(["declare", title, ...args]);
  if (done.status !== 0) throw new Error("dev-fleet declare " + title + " failed; it printed:\n" + said(done));
  return done.stdout.trim();
}

// tmux with `args` on the fleet's own server: TMUX removed, and TMUX_TMPDIR
// the run's. Where that directory is not there no fleet is up, and tmux
// would look for the caller's server: nothing is run.
function tmux(args: readonly string[]): string {
  const directory = readEnv().tmuxDir;
  if (!existsSync(directory) || !statSync(directory).isDirectory())
    throw new Error(directory + " is not a directory: the run has no fixture fleet");
  const env: NodeJS.ProcessEnv = { ...process.env, TMUX_TMPDIR: directory };
  delete env.TMUX;
  const done = spawnSync("tmux", args, { env, encoding: "utf8", timeout: TMUX_WAIT_MS });
  if (done.error !== undefined) throw done.error;
  if (done.status !== 0) throw new Error("tmux " + args.join(" ") + " failed: " + done.stderr.trimEnd());
  return done.stdout;
}

function session(title: string): string {
  const named = SESSIONS[title];
  if (named === undefined) throw new Error(title + " is no pane of the fixture fleet: its panes are " + Object.keys(SESSIONS).join(", "));
  return named;
}

// The pane of the session `title` as tmux shows it now, without escape sequences.
export function paneText(title: string): string {
  return tmux(["capture-pane", "-p", "-t", session(title)]);
}

// Keys typed into the pane of the session `title`, as `tmux send-keys` takes
// them (a text, or a key's name as `Enter`): for a question that is answered
// in the pane. It is the one way a test types into a pane.
export function paneKeys(title: string, keys: string[]): void {
  tmux(["send-keys", "-t", session(title), ...keys]);
}

// How often `text` stands in `whole`: the text of dev-menu's pane, which
// shows its session's last response and no more. It is no measure of what a
// session's pane was typed: such a pane lets its oldest lines go, and a count
// of a line stops rising once an older line of the same words has left (the
// pre-flight ruling A8). For that, typedIn and typedOnce.
export function times(whole: string, text: string): number {
  return whole.split(text).length - 1;
}

// The lines that the pane of the session `title` shows as typed into it now,
// oldest first, each as the pane draws it (`> Keep`): read before a test
// acts, for typedOnce, and held to itself where a test says that nothing was
// typed.
export function typedIn(title: string): string[] {
  return typedLines(paneText(title));
}

// What typedOnce's poll gives once the pane was typed its one line.
const ONE_MORE = "one line more";

// The pane of the session `title`, awaited until it shows exactly one line
// typed after `before`, its typed lines as typedIn read them earlier, and
// that line `line` (`> Keep`): whatever the pane held and however full it is,
// in a run whose one fleet has been typed more lines than a pane shows.
export async function typedOnce(title: string, before: readonly string[], line: string): Promise<void> {
  await expect.poll(() => {
    const now = typedIn(title);
    return oneMoreTyped(before, now, line) ? ONE_MORE : now;
  }, { message: "the pane of " + title + " was typed one line after those it showed, and that line is: " + line, timeout: RECORDED_WAIT_MS }).toBe(ONE_MORE);
}

// A pane's text, awaited until it holds `text`.
export async function paneHolds(title: string, text: string): Promise<void> {
  await expect.poll(() => paneText(title), { message: "the pane of " + title + " holds: " + text, timeout: RECORDED_WAIT_MS }).toContain(text);
}

// dev-menu's question answered, in its pane, where it still stands; and the pass that takes its card out of the stream.
export async function answerMenuInThePane(): Promise<void> {
  if (paneText("dev-menu").includes(MENU_OPEN)) paneKeys("dev-menu", ["Enter"]);
  await expect.poll(() => paneText("dev-menu"), "dev-menu's pane has left its menu").not.toContain(MENU_OPEN);
  scan();
}

// Whether the fleet's directory holds the file `name`, as `ALWAYS-ALLOW-CHOSEN`, which no test may find there.
export function fleetFile(name: string): boolean {
  return existsSync(join(readEnv().fleetDir, name));
}
