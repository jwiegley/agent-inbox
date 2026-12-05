// A Pi session that pi-warden stopped, for the browser cases of the hold's
// item (e2e/warden-hold.spec.ts): dev-warden, one more session on the run's
// fixture fleet, made here and not by `dev-fleet warden --steer`, the
// gateway's own fixture of the same session (its devfleet/wardenfleet.py,
// since 9b46713b), under whose name, id and pane's name this one stands: the
// two are never there together, and `wardenHold` refuses while either is.
// The gateway's holds one fixed command, and its row and its pane lack what
// the direct route's approved copy knows a Pi conversation by (below), so
// that in this suite, whose gateway has such a copy, an answer to it is
// `not delivered yet: the session is not as it was listed`; its own tests
// pause that route. Once `dev-fleet warden --steer` takes a case's commands
// and gives the copy its three things, this file can go.
//
// pi-warden in its steer mode opens no dialog: it fails the risky call
// with words of its own, the agent then asks in prose, the turn ends, and
// the approval is the user's next typed message. The gateway reads that off
// the session's own record (its readers/wardenheld.py), so the session is
// its record and a pane that takes a typed line:
//
// - its record, a Pi session's file where the development gateway looks for
//   one, `<state>/fleet/pi/agent-deck/<id>/`: the entries of a real capture,
//   the gateway's own fixture `gateway/tests/fixtures/warden_steer_hold.json`
//   (its run `held`), with the held call or calls, pi-warden's reasons and
//   the agent's question of the case in the capture's place, at this moment;
// - its row of fleet.json and its output, as `dev-fleet goal-draft` lists
//   its Pi session, at its prompt (`waiting`): written whole beside the file
//   and renamed over it, so that the fleet's loop reads the old file or the
//   new one. The row names a transcript too, a file of this session's own
//   that no reader of a Pi session reads: the fleet's stand-in for
//   agent-deck writes its scripted reply there after a send, as it does for
//   every session it types into;
// - its pane, on the fleet's own tmux server: support/wardenPane.mjs, which
//   writes each line typed into it to the record as the user's message,
//   with the agent's closing words after it. So an answer that the gateway
//   types is recorded as a Pi session records it, and a line that a test
//   types there (`paneKeys`) is John's own answer at the terminal.
//
// The gateway sends its one message by the direct route, whose approved
// copy of the director's modules knows a Pi conversation by three things,
// each given here as a Pi session of agent-deck's gives it: the row's
// `pi_session_id` and `pi_session_path`, the conversation's id, which is
// the record's header's, and the record's file; the pane's last line, Pi's
// foot, which ends in that id; and a record whose every entry names the one
// before it. Without them the copy refuses the session before anything is
// typed, and the answer is `not delivered yet: the session is not as it
// was listed`.
//
// Nothing here calls a model, a network or a tool, and nothing of the
// gateway's is changed: the gateway's reader, shaper and executor are the
// run's own. The session is there from `wardenHold` until `endWardenHold`,
// which takes away all of it.
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readEnv } from "./env";

// The session, as agent-deck would name it and its pane.
export const WARDEN = "dev-warden";
const SESSION_ID = "de0e0009-1794100000";
export const WARDEN_PANE = "agentdeck_dev-warden_de0e0009";
// pi-warden's words before its reasons and after them, as its result's text has them (the gateway's readers/wardenheld.py, HEAD and AFTER).
const HELD = "pi-warden held this bash call before it ran: ";
const AFTER = ". Do not retry it unchanged";

// One held call: the command that it would run, and pi-warden's reasons for holding it.
export interface HeldCall { command: string; reasons: string }

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The entries of the capture's run `held`: a whole Pi session's file that ends in a hold of one bash call.
function captured(): Json[] {
  const read: unknown = JSON.parse(readFileSync(join(readEnv().repoRoot, "gateway", "tests", "fixtures", "warden_steer_hold.json"), "utf8"));
  const record: unknown = isObject(read) && isObject(read["runs"]) && isObject(read["runs"]["held"]) ? read["runs"]["held"]["record"] : null;
  if (!Array.isArray(record) || record.length !== 8 || !record.every(isObject)) throw new Error("the gateway's capture of a hold is not the eight entries this fixture is made of");
  return record;
}

function directory(): string {
  return join(readEnv().fleetDir, "pi", "agent-deck", SESSION_ID);
}

// The session's transcript for the fleet's stand-in, beside the fleet's files and in no directory that a reader of Pi sessions reads.
function transcript(): string {
  return join(readEnv().fleetDir, "dev-warden-sent.jsonl");
}

function tmux(args: readonly string[]): { status: number | null; stdout: string; stderr: string } {
  const env: NodeJS.ProcessEnv = { ...process.env, TMUX_TMPDIR: readEnv().tmuxDir };
  delete env.TMUX;
  const done = spawnSync("tmux", args, { env, encoding: "utf8", timeout: 10_000 });
  if (done.error !== undefined) throw done.error;
  return { status: done.status, stdout: done.stdout, stderr: done.stderr };
}

// fleet.json changed by `change` and written whole: beside itself, mode 0600, and renamed into its place.
function rewriteFleet(change: (doc: Json) => void): void {
  const path = join(readEnv().fleetDir, "fleet.json");
  const doc: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isObject(doc) || !Array.isArray(doc["sessions"]) || !isObject(doc["outputs"])) throw new Error(path + " is not the fleet's file");
  change(doc);
  const beside = path + ".dev-warden";
  writeFileSync(beside, JSON.stringify(doc), { mode: 0o600 });
  renameSync(beside, path);
}

// A hold of dev-warden's, fresh: the session made, its record ending in the agent's question `said` after
// pi-warden held each of `calls`, one turn's, in their order. The id of the first held call, by which the
// gateway names the hold. Thrown while the session is there already: a test ends one before it makes another.
export function wardenHold(calls: readonly HeldCall[], said: string): string {
  const env = readEnv();
  if (!env.fleet) throw new Error("the run has no fixture fleet");
  if (existsSync(directory()) || tmux(["has-session", "-t", "=" + WARDEN_PANE]).status === 0) throw new Error(WARDEN + " is there already: end it first");
  const [header, model, thinking, system, asked, calling, result, question] = captured();
  if (header === undefined || model === undefined || thinking === undefined || system === undefined || asked === undefined || calling === undefined || result === undefined
    || question === undefined) throw new Error("the capture lacks an entry");
  const now = Date.now(), at = new Date(now).toISOString();
  const ids = calls.map((_, place) => "tool:" + String(now) + ":" + randomBytes(5).toString("hex") + String(place));
  const messageOf = (entry: Json): Json => (isObject(entry["message"]) ? entry["message"] : {});
  // pi-warden's own text of a held call, with the case's reasons where the capture's stood.
  const heldText = (reasons: string): string => {
    const content: unknown = messageOf(result)["content"];
    const text: unknown = Array.isArray(content) && isObject(content[0]) ? content[0]["text"] : null;
    if (typeof text !== "string" || !text.startsWith(HELD) || !text.includes(AFTER)) throw new Error("the capture's result is not pi-warden's text of a held call");
    return HELD + reasons + text.slice(text.indexOf(AFTER));
  };
  const turn: Json[] = [
    { ...asked, message: { ...messageOf(asked), timestamp: now } },
    { ...calling, message: { ...messageOf(calling), timestamp: now,
      content: calls.map((call, place) => ({ type: "toolCall", id: ids[place], name: "bash", arguments: { command: call.command } })) } },
    ...calls.map((call, place) => ({ ...result, message: { ...messageOf(result), timestamp: now, toolCallId: ids[place], content: [{ type: "text", text: heldText(call.reasons) }] } })),
    { ...question, message: { ...messageOf(question), timestamp: now, content: [{ type: "text", text: said }] } },
  ];
  // Each entry of the turn is of this moment, under an id of its own, after the one before it.
  let parent: unknown = system["id"] ?? null;
  const entries = [header, model, thinking, system, ...turn.map((entry) => {
    const id = randomBytes(4).toString("hex"), made = { ...entry, id, parentId: parent, timestamp: at };
    parent = id;
    return made;
  })];
  for (const made of [join(env.fleetDir, "pi"), join(env.fleetDir, "pi", "agent-deck"), directory()]) {
    mkdirSync(made, { recursive: true, mode: 0o700 });
    chmodSync(made, 0o700);
  }
  const record = join(directory(), "2026-12-04T00-00-00-000Z_" + randomUUID() + ".jsonl");
  writeFileSync(record, entries.map((entry) => JSON.stringify(entry) + "\n").join(""), { mode: 0o600 });
  writeFileSync(transcript(), "", { mode: 0o600 });
  const conversation = header["id"];
  if (typeof conversation !== "string") throw new Error("the capture's header names no conversation");
  const began = tmux(["new-session", "-d", "-s", WARDEN_PANE, "-x", "120", "-y", "40", process.execPath, join(env.repoRoot, "web", "e2e", "support", "wardenPane.mjs"), record, conversation]);
  if (began.status !== 0) throw new Error("tmux could not start " + WARDEN + ": " + began.stderr.trim());
  const listed = at.replace(/\.\d{3}Z$/, "Z");
  rewriteFleet((doc) => {
    const sessions = doc["sessions"] as Json[], outputs = doc["outputs"] as Json;
    doc["sessions"] = [...sessions.filter((row) => row["id"] !== SESSION_ID), { id: SESSION_ID, title: WARDEN, path: env.fleetDir, group: "dev-fleet", tool: "pi", status: "waiting",
      tmux_session: WARDEN_PANE, last_activity_at: listed, viewers: [], profile: "default", transcript_path: transcript(), claude_session_id: randomUUID(), pi_session_id: conversation, pi_session_path: record }];
    outputs[SESSION_ID] = { content: said, timestamp: listed };
  });
  return ids[0] ?? "";
}

// The script of the dialog's pane (support/wardenDialogPane.mjs), beside the fleet's files.
function script(): string {
  return join(readEnv().fleetDir, "dev-warden-dialog.json");
}

// The runs of the gateway's captures of pi-warden's approval dialog that `capturedDialog` draws
// (`gateway/tests/fixtures/warden_confirm.json`): a command of 13 lines and 925 characters, which the dialog
// cuts at 500; and one line of 353 characters, which the pane wraps.
export type DialogRun = "long-command" | "wide-command";

// dev-warden stopped in pi-warden's approval dialog as the capture's run `run` has it, for a dialog that the
// gateway's own fixture (`dev-fleet warden`, which holds one short command) does not draw: the session made,
// its record the capture's while its dialog stood, at this moment and with a call id of its own, so that the
// item is a new one each time; its row, a Pi session's at work; and its pane the capture's screen, line for
// line, with the dialog's own keys (support/wardenDialogPane.mjs). The held command, whole, as the record has
// it. Thrown while the session is there already.
export function capturedDialog(run: DialogRun): string {
  const env = readEnv();
  if (!env.fleet) throw new Error("the run has no fixture fleet");
  if (existsSync(directory()) || tmux(["has-session", "-t", "=" + WARDEN_PANE]).status === 0) throw new Error(WARDEN + " is there already: end it first");
  const read: unknown = JSON.parse(readFileSync(join(env.repoRoot, "gateway", "tests", "fixtures", "warden_confirm.json"), "utf8"));
  const captured: unknown = isObject(read) && isObject(read["runs"]) ? read["runs"][run] : null;
  if (!isObject(captured)) throw new Error("the gateway's captures hold no run " + run);
  const stood: unknown = captured["record_while_the_dialog_stands"], after: unknown = captured["record_after"], steps: unknown = captured["steps"];
  const first: unknown = Array.isArray(steps) && isObject(steps[0]) ? steps[0]["screen"] : null;
  if (!Array.isArray(stood) || !stood.every(isObject) || !Array.isArray(after) || !after.every(isObject) || !Array.isArray(first) || !first.every((line) => typeof line === "string"))
    throw new Error("the capture's run " + run + " is not a record and a screen");
  // A look's first line is tmux's flags of the pane; the rest is the screen, the pointer on Yes.
  const screen = first.slice(1) as string[];
  if (screen.filter((line) => line === " \u2192 Yes").length !== 1 || screen.filter((line) => line === "   No").length !== 1) throw new Error("the capture's screen is not a dialog with its pointer on Yes");
  const messageOf = (entry: Json): Json => (isObject(entry["message"]) ? entry["message"] : {});
  const calling = stood[stood.length - 1];
  const blocks: unknown = calling === undefined ? null : messageOf(calling)["content"];
  const block: unknown = Array.isArray(blocks) && blocks.length === 1 ? blocks[0] : null;
  const args: unknown = isObject(block) ? block["arguments"] : null;
  const command: unknown = isObject(args) ? args["command"] : null;
  if (!isObject(block) || typeof block["name"] !== "string" || typeof command !== "string") throw new Error("the capture's record does not end in one held call of a command");
  // pi-warden's own text of a call that the user declined, the capture's.
  const declined = after.slice(stood.length).map((entry) => messageOf(entry)).find((message) => message["role"] === "toolResult");
  const refusal: unknown = declined !== undefined && Array.isArray(declined["content"]) && isObject(declined["content"][0]) ? declined["content"][0]["text"] : null;
  if (typeof refusal !== "string" || !refusal.startsWith("pi-warden: the user declined this ")) throw new Error("the capture's run " + run + " does not end in a declined call");
  const now = Date.now(), at = new Date(now).toISOString(), id = "tool:" + String(now) + ":" + randomBytes(6).toString("hex").slice(0, 10);
  const entries = stood.map((entry, place) => {
    const made: Json = { ...entry, timestamp: at };
    if (isObject(entry["message"])) made["message"] = { ...entry["message"], timestamp: now, ...(place === stood.length - 1 ? { content: [{ ...block, id }] } : {}) };
    return made;
  });
  for (const made of [join(env.fleetDir, "pi"), join(env.fleetDir, "pi", "agent-deck"), directory()]) {
    mkdirSync(made, { recursive: true, mode: 0o700 });
    chmodSync(made, 0o700);
  }
  const record = join(directory(), "2026-12-04T00-00-00-000Z_" + randomUUID() + ".jsonl");
  writeFileSync(record, entries.map((entry) => JSON.stringify(entry) + "\n").join(""), { mode: 0o600 });
  const live = join(env.fleetDir, "live", SESSION_ID + ".json");
  writeFileSync(script(), JSON.stringify({ record, screen, call: { id, name: block["name"] }, declined: refusal, live }), { mode: 0o600 });
  const began = tmux(["new-session", "-d", "-s", WARDEN_PANE, "-x", "120", "-y", "40", process.execPath, join(env.repoRoot, "web", "e2e", "support", "wardenDialogPane.mjs"), script()]);
  if (began.status !== 0) throw new Error("tmux could not start " + WARDEN + ": " + began.stderr.trim());
  const listed = at.replace(/\.\d{3}Z$/, "Z");
  rewriteFleet((doc) => {
    const sessions = doc["sessions"] as Json[], outputs = doc["outputs"] as Json;
    doc["sessions"] = [...sessions.filter((row) => row["id"] !== SESSION_ID), { id: SESSION_ID, title: WARDEN, path: env.fleetDir, group: "dev-fleet", tool: "pi", status: "running",
      tmux_session: WARDEN_PANE, last_activity_at: listed, viewers: [], profile: "default" }];
    outputs[SESSION_ID] = { content: "The scripted step is finished.", timestamp: listed };
  });
  return command;
}

// What dev-warden's record holds of its calls' results, in their order: for each, whether pi-warden's own text
// of a declined call is its result; else the tool ran. None where the session is not there.
export function wardenResults(): ("ran" | "declined")[] {
  if (!existsSync(directory())) return [];
  const file = spawnSync("ls", [directory()], { encoding: "utf8" }).stdout.split("\n").find((name) => name.endsWith(".jsonl"));
  if (file === undefined) return [];
  return readFileSync(join(directory(), file), "utf8").split("\n").filter((line) => line !== "").map((line): unknown => JSON.parse(line)).flatMap((entry) => {
    const message = isObject(entry) && isObject(entry["message"]) ? entry["message"] : null;
    if (message === null || message["role"] !== "toolResult") return [];
    const content: unknown = message["content"];
    const text: unknown = Array.isArray(content) && isObject(content[0]) ? content[0]["text"] : null;
    return [typeof text === "string" && text.startsWith("pi-warden: the user declined this ") ? "declined" as const : "ran" as const];
  });
}

// dev-warden taken away whole, whatever became of its hold or its dialog: its row and its output out of fleet.json, its pane, its record, its transcript, its dialog's script and its live state. Nothing where there is none.
export function endWardenHold(): void {
  const env = readEnv();
  if (!env.fleet) return;
  rewriteFleet((doc) => {
    doc["sessions"] = (doc["sessions"] as Json[]).filter((row) => row["id"] !== SESSION_ID);
    delete (doc["outputs"] as Json)[SESSION_ID];
  });
  if (tmux(["has-session", "-t", "=" + WARDEN_PANE]).status === 0) tmux(["kill-session", "-t", "=" + WARDEN_PANE]);
  rmSync(directory(), { recursive: true, force: true });
  rmSync(transcript(), { force: true });
  rmSync(script(), { force: true });
  rmSync(join(env.fleetDir, "live", SESSION_ID + ".json"), { force: true });
}

// Whether dev-warden is there with its hold standing: its record holds no message of the user's after the hold.
export function wardenWaits(): boolean {
  return existsSync(directory()) && wardenReplies().length === 0;
}

// The texts of the user's messages that the session's record holds after its hold, in their order: what was typed into its pane, by the gateway or at the terminal.
export function wardenReplies(): string[] {
  if (!existsSync(directory())) return [];
  const files = spawnSync("ls", [directory()], { encoding: "utf8" }).stdout.split("\n").filter((name) => name.endsWith(".jsonl"));
  const file = files[0];
  if (file === undefined) return [];
  const entries = readFileSync(join(directory(), file), "utf8").split("\n").filter((line) => line !== "").map((line): unknown => JSON.parse(line));
  const texts = entries.flatMap((entry) => {
    const message = isObject(entry) && isObject(entry["message"]) ? entry["message"] : null;
    if (message === null || message["role"] !== "user") return [];
    const content: unknown = message["content"];
    return [Array.isArray(content) ? content.map((block: unknown) => (isObject(block) && typeof block["text"] === "string" ? block["text"] : "")).join("") : String(content)];
  });
  // The first is the capture's own prompt, before the hold.
  return texts.slice(1);
}
