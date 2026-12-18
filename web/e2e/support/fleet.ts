// What a test asks of the run's fixture fleet (gateway/README.md, "The web
// mode in development"): its commands, run once each through the tool, and
// its panes, read and typed into on the fleet's own tmux server, which stands
// under the run's state directory and is never the caller's. A test types
// into a pane through paneKeys alone. And what several specs ask of a pane's
// text: that it comes to hold a line, that a session's pane was typed exactly
// one line more, however full it is (typed.ts), with a line of other words
// typed between two tests where a pane repeats, and dev-menu's question
// answered where it stands. And what the chat's specs ask beside: a session
// bound a discussion, a session that says more with no prompt before it,
// awaited or while the test's next line runs, the fleet's loop held still,
// and the fleet started again as new. And what the fleet does for the
// parity pass: the steward's question asked again and dropped, a session
// set to queue what it is sent, dev-menu's form and its menu of seven opened
// and settled back to its own menu, and a commit made for the router review.
import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { readEnv } from "./env";
import { endLoop, inbox, inboxSoon, loopState, pauseLoop, resumeLoop, startLoop } from "./gateway";
import type { Done } from "./gateway";
import { RECORDED_WAIT_MS } from "./page";
import { OTHER_WORDS, oneMoreTyped, repeats, typedLines } from "./typed";

// The tmux session of each pane of the fleet, by the session's title.
const SESSIONS: Readonly<Record<string, string>> = {
  "dev-menu": "agentdeck_dev-menu_de0e0001",
  "dev-prose": "agentdeck_dev-prose_de0e0002",
  "conductor-dev-steward": "agentdeck_conductor-dev-steward_de0e0003",
  "dev-permission": "agentdeck_dev-permission_de0e0004",
  "dev-positron": "agentdeck_dev-positron_de0e0005",
  // The session of Pi's `ask_user`, which is there only between `dev-fleet pi-ask` and its `--end` (support/ask.ts).
  "dev-ask": "agentdeck_dev-ask_de0e000b",
  // The own-call session, which is there only between `ownCall` and `endOwnCall`.
  "dev-approve": "agentdeck_dev-approve_de0e0006",
  // The goal-draft session, which is there only between `goalDraft` and `endGoalDraft`.
  "dev-goal": "agentdeck_dev-goal_de0e0007",
  // The limit-menu session, which is there only between `limitMenu` and `endLimitMenu`.
  "dev-limit": "agentdeck_dev-limit_de0e0008",
  // The session that pi-warden stopped: the fleet's between `wardenDialog` and `endWardenDialog`, and the suite's own stand-in under the same name (support/warden.ts).
  "dev-warden": "agentdeck_dev-warden_de0e0009",
};

const TMUX_WAIT_MS = 10_000;
// How many lines the fleet gives each pane (`tmux new-session -y 40`; the gateway's devfleet/fleet.py).
const PANE_LINES = 40;

// What dev-menu's pane shows while its menu is open: the menu's last line.
export const MENU_OPEN = "Enter to select";
// What dev-menu's pane says once its menu has taken option 1.
export const STRICT_TAKEN = "Using Strict (Recommended) for the evaluation.";
// The id of the steward's question, which the fleet asks once.
export const STEWARD_QUESTION = "stq:dev-steward:dev-1";

function said(done: Done): string {
  return done.stdout + done.stderr;
}

// `dev-fleet` and `args`, for the run's own gateway.
export function fleet(args: string[]): Done {
  return inbox(["dev-fleet", ...args]);
}

// A fresh question of dev-approve's, the fleet's one session whose own call
// the development gateway reads itself and makes the call's own item of,
// with no router's card (gateway/README.md, "In development"): Approve or
// Reject, of a plain question, or with `protected` of one that the risk
// vocabulary classes protected. The session is no part of the fleet that
// `up` starts: it is there from this call until `endOwnCall`. The gateway
// reads the call within about 10 s and a tick of its own, with no pass of
// the scanner's stand-in. The fleet refuses while a call of the session's
// is still open, which is thrown: a test answers or ends before it asks
// again. With `choice`, the call asks a question that takes several of its
// three options, boxes to check and a Submit (`question`; CC-179), or a form
// of two questions, that one and then one that takes one of two options, and
// its review (`form`), or that form with its questions the other way about,
// the one that takes one option first (`last`; J239): the pane takes the
// gateway's keys as Claude Code's
// own dialog does, and says what was chosen once the call is answered. With
// `fault` beside `choice`, the pane does what no working one does, so that
// an answer of boxes stops after its first digit (`--fault`): `stuck`,
// every digit is lost once a box is checked, so that an answer of two boxes
// leaves one checked; `dark`, the pane is drawn empty from the first digit.
export function ownCall(options: { protected?: boolean; choice?: "question" | "form" | "last"; fault?: "stuck" | "dark" } = {}): void {
  const kind = options.choice === "question" ? ["--choice"] : options.choice === "form" ? ["--choice-form"] : options.choice === "last" ? ["--choice-last"]
    : options.protected === true ? ["--protected"] : [];
  const flags = [...kind, ...(options.fault === undefined ? [] : ["--fault", options.fault])];
  const done = fleet(["own-call", ...flags]);
  if (done.status !== 0) throw new Error("dev-fleet own-call failed; it printed:\n" + said(done));
}

// dev-approve taken away whole, whatever stands in its pane; nothing where there is none.
export function endOwnCall(): void {
  const done = fleet(["own-call", "--end"]);
  if (done.status !== 0) throw new Error("dev-fleet own-call --end failed; it printed:\n" + said(done));
}

// A patch of `lines` lines that dev-codex, the fleet's Codex session, asks
// an approval for (`dev-fleet codex --approval --patch-lines`; CC-177): the
// session stopped in Codex's dialog of a patch, its record ending in the
// call that applies it. The lines are counted from the patch's first to its
// last, as hera's bound counts them; the patch adds one made-up file, each
// of whose lines is 99 characters. The development gateway reads the call
// itself, makes its item once the call has waited, and answers it in the
// pane. The session is no part of the fleet that `up` starts: it is there
// from this call until `endCodex`. The fleet refuses while a question of
// the session's is still open, which is thrown. Given back: the patch's
// characters, as the fleet counts them.
export function codexPatch(lines: number): number {
  const done = fleet(["codex", "--approval", "--patch-lines", String(lines)]);
  const told = /a patch of (\d+) lines \((\d+) characters\) waits for approval/.exec(done.stdout);
  if (done.status !== 0 || told === null || Number(told[1]) !== lines) throw new Error("dev-fleet codex --approval --patch-lines failed; it printed:\n" + said(done));
  return Number(told[2]);
}

// dev-codex taken away whole, whatever stands in its pane, with its record; nothing where there is none.
export function endCodex(): void {
  const done = fleet(["codex", "--end"]);
  if (done.status !== 0) throw new Error("dev-fleet codex --end failed; it printed:\n" + said(done));
}

// A fresh goal draft of dev-goal's, the fleet's one Pi session with a pane,
// stopped in pi-goal-x's dialog (the contracts' C8.23; gateway/README.md,
// "A goal draft to confirm"): a new goal's, or with `form` a `tweak`'s,
// which changes the running goal, or a `sisyphus` goal's. The development
// gateway reads the pending draft itself, makes its item, and answers it in
// the pane by Down, Up and Enter. The session is no part of the fleet that
// `up` starts: it is there from this call until `endGoalDraft`. The fleet
// refuses while a draft of the session's is still open, which is thrown: a
// test answers or ends before it asks again.
export function goalDraft(options: { form?: "tweak" | "sisyphus" } = {}): void {
  const done = fleet(["goal-draft", ...(options.form === undefined ? [] : ["--" + options.form])]);
  if (done.status !== 0) throw new Error("dev-fleet goal-draft failed; it printed:\n" + said(done));
}

// dev-goal taken away whole, whatever stands in its pane; nothing where there is none.
export function endGoalDraft(): void {
  const done = fleet(["goal-draft", "--end"]);
  if (done.status !== 0) throw new Error("dev-fleet goal-draft --end failed; it printed:\n" + said(done));
}

// A fresh limit of dev-limit's, the fleet's one Claude session at its usage
// limit (the contracts' C8.24, CC-131; gateway/README.md, "In development"):
// its transcript ends in the program's notice of the limit, and its pane
// shows the rate-limit options menu, three rows, of which the third adds
// funds. The development gateway reads the menu itself under that witness,
// makes its item, and answers it in the pane by Down, Up and Enter. The
// session is no part of the fleet that `up` starts: it is there from this
// call until `endLimitMenu`. The fleet refuses while a menu of the session's
// is still open, which is thrown: a test answers or ends before it asks again.
export function limitMenu(): void {
  const done = fleet(["limit-menu"]);
  if (done.status !== 0) throw new Error("dev-fleet limit-menu failed; it printed:\n" + said(done));
}

// dev-limit taken away whole, whatever stands in its pane, with its transcript and the tripwire of its funds row; nothing where there is none.
export function endLimitMenu(): void {
  const done = fleet(["limit-menu", "--end"]);
  if (done.status !== 0) throw new Error("dev-fleet limit-menu --end failed; it printed:\n" + said(done));
}

// A fresh call of dev-warden's that pi-warden holds in its approval dialog,
// the gateway's own fixture of it (gateway/README.md, "In development";
// `dev-fleet warden`): a Pi session whose record ends in the held call, a
// made-up `git clean -fd`, with no result, and whose pane draws the dialog
// as a real one was captured; with `two`, two held calls of one message,
// each in its own dialog, the second a `git clean -fdx`, and nothing
// written to the record until the last is answered. The development
// gateway reads the dialog itself, makes its item, and answers it in the
// pane by an arrow at the most and Enter. The session is no part of the
// fleet that `up` starts: it is there from this call until
// `endWardenDialog`. The fleet refuses while a call of the session's still
// waits, which is thrown.
export function wardenDialog(options: { two?: boolean } = {}): void {
  const done = fleet(["warden", ...(options.two === true ? ["--two"] : [])]);
  if (done.status !== 0) throw new Error("dev-fleet warden failed; it printed:\n" + said(done));
}

// A fresh call of dev-warden's that pi-warden held with no dialog, its other
// mode and hera's own, the same fixture's other form (`dev-fleet warden
// --steer`): the record holds the made-up `git clean -fd`, pi-warden's
// result that held it and the agent's own question, and the pane is a Pi
// session at its prompt. The development gateway reads the hold off the
// record, makes its item, and answers it by one message, which the fleet's
// stand-in for agent-deck types into the pane. What is typed there and
// entered is written to the record as the user's message, and the session
// then does what pi-warden would let it: after a reply that approves by
// pi-warden's own two word lists it runs the call and says so, and after
// any other it says that it leaves the call. It is ended as the dialog is,
// by `endWardenDialog`.
export function wardenHeld(): void {
  const done = fleet(["warden", "--steer"]);
  if (done.status !== 0) throw new Error("dev-fleet warden --steer failed; it printed:\n" + said(done));
}

// dev-warden taken away whole, whatever stands in its pane, with its record; nothing where there is none.
export function endWardenDialog(): void {
  const done = fleet(["warden", "--end"]);
  if (done.status !== 0) throw new Error("dev-fleet warden --end failed; it printed:\n" + said(done));
}

// The lines of the pane of the session `title`, set to `lines`, and back to
// the fleet's own measure with none given: for a pane too short for what its
// session draws. It is the pane of the fixture fleet's own tmux server and
// of no other.
export function paneHeight(title: string, lines?: number): void {
  tmux(["resize-window", "-t", session(title), "-y", String(lines ?? PANE_LINES)]);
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

// dev-menu's two-question form, or its menu of seven options, opened in
// place of its menu (`dev-fleet menu dev-menu --form`, `--seven`), and then
// a pass, so that it is paged: the form's first step, a tab for each of its
// two questions and then the review, or the seven's one question. The fleet
// opens either only once dev-menu's call before it is answered, and here its
// refusal is thrown with what it printed: the form that the test asked for
// is not the one that stands.
export function menuOf(kind: "form" | "seven"): void {
  const done = fleet(["menu", "dev-menu", "--" + kind]);
  if (done.status !== 0) throw new Error("dev-fleet menu dev-menu --" + kind + " failed; it printed:\n" + said(done));
  scan();
}

// How often settleMenu asks for dev-menu's own menu, and how long it waits after each Return it types.
const SETTLE_TRIES = 5;
const SETTLE_WAIT_MS = 1_000;

// dev-menu brought back to its own menu, open and paged, whatever form
// stands in its pane: up to five times the fleet is asked for a fresh menu
// (`dev-fleet menu dev-menu`), and where it opens one, a pass is made and
// that is all; where it refuses, the call before being still open, Return is
// typed into the pane, which takes the selected row of whatever stands there
// (a form's tab, its review's Submit, a menu's first option), and a second
// is waited. A form of two questions is through after three. It throws what
// the fleet printed if the fifth try is refused too.
export function settleMenu(): void {
  let refused = "";
  for (let tries = 0; tries < SETTLE_TRIES; tries += 1) {
    const done = fleet(["menu", "dev-menu"]);
    if (done.status === 0) {
      scan();
      return;
    }
    refused = said(done);
    paneKeys("dev-menu", ["Enter"]);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, SETTLE_WAIT_MS);
  }
  throw new Error("dev-menu did not come back to its own menu in " + String(SETTLE_TRIES) + " tries; the last refusal:\n" + refused);
}

// What `dev-fleet review` made: the stand-in's path, the approved commit, the new commit's parent and its id, and the file and the line it changed.
export interface ReviewChange { repo: string; base: string; parent: string; head: string; file: string; line: string }

// One commit more for the router review to show (`dev-fleet review`; the
// contracts' C4.6): made on what is approved, in development's own stand-in
// for the conductor's repository under the run's state directory, and
// nothing is written in the conductor's own. What the command printed, its
// one line of JSON. The review of every page of the run shows the commit
// from then on, so a case that makes one stands in a spec that sorts last.
// A refusal throws what the fleet printed, and so does a line that is not
// in that form.
export function reviewChange(): ReviewChange {
  const done = fleet(["review"]);
  if (done.status !== 0) throw new Error("dev-fleet review failed; it printed:\n" + said(done));
  const made: unknown = JSON.parse(done.stdout);
  const read = (key: keyof ReviewChange): string => {
    const value: unknown = typeof made === "object" && made !== null ? Reflect.get(made, key) : undefined;
    if (typeof value !== "string") throw new Error("dev-fleet review printed no " + key + ":\n" + done.stdout);
    return value;
  };
  return { repo: read("repo"), base: read("base"), parent: read("parent"), head: read("head"), file: read("file"), line: read("line") };
}

// A question declared for the session `title`, by inbox-declare's own
// arguments as they stand (`--ask`, `--option` and the rest): the id of its
// record, which the command prints.
export function declare(title: string, args: string[]): string {
  const done = fleet(["declare", title, ...args]);
  if (done.status !== 0) throw new Error("dev-fleet declare " + title + " failed; it printed:\n" + said(done));
  return done.stdout.trim();
}

// The fixture session `title` bound an active discussion through the approved
// copy (`dev-fleet bind <title>`; gateway/README.md, "The development
// gateway", step 5): a thread's without a thread, or with `channel` one with
// a main-channel surface, in which a hold is followed by the session's
// current message and under which a later message is posted. A session that
// was bound without `channel` is refused one with it until the fleet is
// started again (restartFleet). A bind that the fleet refuses throws what it
// wrote on its standard error.
export function bind(title: string, options: { channel?: boolean } = {}): void {
  const done = fleet(["bind", title, ...(options.channel === true ? ["--channel"] : [])]);
  if (done.status !== 0) throw new Error("dev-fleet bind " + title + " failed: " + done.stderr.trimEnd());
}

// The fixture session `title` says `text` as a further response with no
// prompt of John's before it, posted as a later message of its main-channel
// discussion (`dev-fleet later <title> <text>`); with `unposted` the session
// says it and nothing is posted, so that the chat gains it only as the
// message shown after the next hold, or, where the text ends with a question
// mark, as a prose question's message once a pass has paged it. A refusal
// throws what the fleet wrote on its standard error.
//
// A posted message is said and posted with the fleet's loop held still, and
// the loop is let go on after (the integration pass of J82). The command has
// the session say the text first and posts the discussion's row for it only
// then, two starts of the approved copy later; and a pass of the loop that
// reads the pane in between pages a text that ends with a question mark as a
// prose question of no discussion, since the row that makes it a
// discussion's own message is not there yet (`questions`, `own_discussion`
// of the fleet). hera then folds that page into the chat as a message of its
// own, and the row's message joins it: the chat lists the text twice, for
// good. Since J82 the handover's rows have every later message end with a
// question, so that the chat stays in the stream, and row 3's fell on the
// loop's second scan, a minute after the fleet's start, in a whole run of
// its file: `row3ALaterMessageBringsTheChatBackToTheStream` then found two
// messages of its text. A pass that the loop had begun before it was
// stopped read the pane before the session said anything, and pages nothing
// of the text; the next one finds the row. A loop that a test holds already
// is left as it stands.
export function later(title: string, text: string, options: { unposted?: boolean } = {}): void {
  const held = options.unposted !== true && !loopState().startsWith("T");
  if (held) pauseLoop();
  try {
    const done = fleet(["later", ...(options.unposted === true ? ["--unposted"] : []), title, text]);
    if (done.status !== 0) throw new Error("dev-fleet later " + title + " failed: " + done.stderr.trimEnd());
  } finally {
    if (held) resumeLoop();
  }
}

// The fixture steward asks its question again, under the next id (`dev-fleet
// ask`; the contracts' C4.6), and then a pass is made: the new question's
// id, `dev-<n>`, whose item is `stq:dev-steward:dev-<n>`. The fleet refuses
// while a question of the steward's stands open, and that refusal is thrown
// with the command's own words, so that a case which asks while one is open
// fails by name. A case that asks runs in `chromium-desktop` alone, after the
// tests that spend `dev-1`, and closes what it asked in a `finally`
// (dropSteward), so that the next such case finds none open (README.md,
// "The steward's question in a run").
export function askSteward(): string {
  const done = fleet(["ask"]);
  if (done.status !== 0) throw new Error("dev-fleet ask failed: " + done.stderr.trimEnd());
  scan();
  return done.stdout.trim();
}

// The steward's open question closed as a drop closes it (`dev-fleet ask
// --drop`), by the fleet's own act, typed into no pane, and then a pass: the
// id it closed, or null where none was open, which is no failure.
export function dropSteward(): string | null {
  const done = fleet(["ask", "--drop"]);
  if (done.status !== 0) throw new Error("dev-fleet ask --drop failed: " + done.stderr.trimEnd());
  scan();
  const closed = done.stdout.trim();
  return closed === "" ? null : closed;
}

// The session `title`, one that has a pane, set to queue what it is sent
// (`dev-fleet set <title> queue=on`): the fleet's stand-in for agent-deck
// then answers each send to it as agent-deck answers for a working Claude
// session, the text typed into the pane and no reply said, so that hera's
// line for the message is `Queued; the session is working`. queueOff ends
// that turn: each message queued meanwhile then has the session's reply, as
// any sent message has. A test that sets a session to queue ends the queue
// in a `finally`. A refusal throws what the fleet wrote on its standard
// error.
export function queueOn(title: string): void {
  queue(title, "on");
}
export function queueOff(title: string): void {
  queue(title, "off");
}
function queue(title: string, to: "on" | "off"): void {
  const done = fleet(["set", title, "queue=" + to]);
  if (done.status !== 0) throw new Error("dev-fleet set " + title + " queue=" + to + " failed: " + done.stderr.trimEnd());
}

// `dev-fleet` and `args`, begun and not awaited: thrown, once it has ended, where it failed.
async function soon(args: string[]): Promise<void> {
  const done = await inboxSoon(["dev-fleet", ...args]);
  if (done.status !== 0) throw new Error("dev-fleet " + args.join(" ") + " failed: " + done.stderr.trimEnd());
}

// The session `title` says `text`, unposted, and then a pass is made, while
// the test's next lines run: the first command is begun before this
// returns, neither is awaited by the caller's next line, and the promise
// resolves once both have ended, the pass after the saying. For a test that
// acts on the page while a message of the session's is on its way to it.
export async function laterSoon(title: string, text: string): Promise<void> {
  await soon(["later", "--unposted", title, text]);
  await soon(["scan"]);
}

// The fleet's loop held still and let go on, and the state of its process
// as `ps` gives it (gateway.ts): by the process id of the run's file alone,
// and only while that process is the loop.
export { loopState, pauseLoop, resumeLoop };

// The fleet started again as new (gateway/README.md, step 8): its loop ended
// and awaited, since a loop left running would carry on against the new
// fleet; `dev-fleet reset`, which kills the fleet's tmux server, removes its
// files, its stores and its pass, and brings it up; and the loop started
// again, its process written into the run's file. The gateway keeps its own
// store: the cards of the old fleet's questions stand until each is
// answered, marked or withdrawn, and a session may be bound anew.
export async function restartFleet(): Promise<void> {
  await endLoop();
  const done = fleet(["reset"]);
  if (done.status !== 0) throw new Error("dev-fleet reset failed; it printed:\n" + said(done));
  startLoop();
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

// The fleet's panes that take prose, whose program draws every line it was typed (typed.ts).
const PROSE_PANES: readonly string[] = ["dev-prose", "dev-positron"];
// How long such a pane has to draw a line it was typed, and how often it is read meanwhile.
const DRAWN_WAIT_MS = 5_000, DRAWN_POLL_S = "0.05";

// Before a test begins (the fixture `otherWords` of fixtures.ts): each pane of the fleet that takes prose, where its newest typed
// lines are all the same words (`repeats` of typed.ts), is typed a line of other words, and has drawn it before this returns. So
// that no test begins in reach of the one case `typedOnce` tells wrongly, a full pane that shows the awaited words alone, which a
// run of 2026-12-17 came to (typed.ts). The line goes into the pane as tmux types one, through paneKeys: the session's record
// holds nothing of it, and a test that reads its pane's typed lines afterwards reads it among them. A pane that is not there, the
// fleet being started again or its session not made, is passed by; and a run without a fleet types nothing. A pane that does not
// draw the line throws: every check of what it is typed would be in doubt.
export function otherWordsWhereAPaneRepeats(): void {
  if (!readEnv().fleet) return;
  for (const title of PROSE_PANES) {
    let typed: string[];
    try {
      typed = typedIn(title);
    } catch {
      continue;
    }
    if (!repeats(typed)) continue;
    paneKeys(title, ["-l", "--", OTHER_WORDS]);
    paneKeys(title, ["Enter"]);
    const until = Date.now() + DRAWN_WAIT_MS;
    while (typedIn(title).at(-1) !== "> " + OTHER_WORDS) {
      if (Date.now() > until) throw new Error("the pane of " + title + " did not draw the line of other words it was typed: " + JSON.stringify(typedIn(title).slice(-3)));
      spawnSync("sleep", [DRAWN_POLL_S]);
    }
  }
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
