// The pane of dev-warden while it stands in pi-warden's approval dialog,
// for a dialog that the gateway's own fixture does not draw (support/
// warden.ts, `capturedDialog`): the screen of a real capture, drawn line for
// line, with the dialog's own keys. Down puts the pointer on No and Up on
// Yes, and neither goes round; Enter takes the pointed row; Escape and
// Ctrl-C are No; every other key does nothing. As the real one, nothing is
// written until the dialog is answered: then the call's result, the tool's
// own for a Yes and pi-warden's for a No, and the session's closing words.
// It is run by tmux on the fixture fleet's own server with one argument,
// the path of its script, a JSON file: `record`, the session's file;
// `screen`, the capture's lines; `call`, the held call's id and tool;
// `declined`, pi-warden's text of a call that the user declined; `live`,
// the session's live state for the fleet. It calls nothing: no model, no
// network, no tool.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";

const path = process.argv[2];
if (path === undefined) throw new Error("the one argument is the script's path");
const script = JSON.parse(readFileSync(path, "utf8"));
// The dialog's two rows, pointed and not: an arrow and a space, or three spaces, before the label.
const POINTED = " \u2192 ", UNPOINTED = "   ";
const ENDED = "The scripted step is finished.";
let pointer = 1, answered = false;

function draw(lines) {
  process.stdout.write("\u001b[2J\u001b[H" + lines.join("\r\n"));
}

// The capture's screen with the pointer on the row `pointer`: the capture has it on Yes.
function dialog() {
  if (pointer === 1) return script.screen;
  return script.screen.map((line) => (line === POINTED + "Yes" ? UNPOINTED + "Yes" : line === UNPOINTED + "No" ? POINTED + "No" : line));
}

function append(message) {
  const now = Date.now();
  appendFileSync(script.record, JSON.stringify({ type: "message", id: randomBytes(4).toString("hex"), parentId: null, timestamp: new Date(now).toISOString(),
    message: { ...message, timestamp: now } }) + "\n");
}

// The dialog answered on the row `row`: the call's result and the session's closing words in the record, the session at its prompt for the fleet, and a pane with no dialog.
function take(row) {
  answered = true;
  const result = row === 1
    ? { content: [{ type: "text", text: "Removing victim.txt\n" }], isError: false, durationMs: 12 }
    : { content: [{ type: "text", text: script.declined }], details: {}, isError: true };
  append({ role: "toolResult", toolCallId: script.call.id, toolName: script.call.name, ...result });
  append({ role: "assistant", content: [{ type: "text", text: ENDED }], stopReason: "stop" });
  writeFileSync(script.live, JSON.stringify({ status: "waiting" }), { mode: 0o600 });
  draw(["", " " + ENDED, ""]);
}

process.stdin.setRawMode(true);
process.stdin.resume();
process.stdin.setEncoding("utf8");
draw(dialog());
process.stdin.on("data", (keys) => {
  if (answered) return;
  if (keys === "\u001b[B" || keys === "\u001bOB") pointer = 2;
  else if (keys === "\u001b[A" || keys === "\u001bOA") pointer = 1;
  else if (keys === "\r" || keys === "\n") return take(pointer);
  else if (keys === "\u001b" || keys === "\u0003") return take(2);
  else return;
  draw(dialog());
});
