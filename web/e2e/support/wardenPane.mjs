// The pane of dev-warden, the e2e suite's own stand-in for a Pi session that
// pi-warden stopped with no dialog (support/warden.ts, `wardenHold`): a
// composer that takes a typed line and writes it to the session's record as
// the user's next message, with the agent's closing words after it, each
// entry naming the one before it as Pi's do. It is run by tmux on the
// fixture fleet's own server with one argument, the record's path, reads
// lines from the terminal, and calls nothing: no model, no network, no tool.
import { appendFileSync, readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createInterface } from "node:readline";

const record = process.argv[2];
if (record === undefined) throw new Error("the one argument is the record's path");

// The screen, drawn whole each time.
function draw(last) {
  process.stdout.write("\u001b[2J\u001b[H dev-warden: a Pi session that pi-warden stopped (the e2e suite's stand-in).\n"
    + " A line typed here is the user's next message.\n\n" + (last === null ? "" : " Recorded: " + last + "\n\n"));
}

// One more entry at the record's end, after the entry that ended it.
function append(message) {
  const lines = readFileSync(record, "utf8").split("\n").filter((line) => line !== "");
  const parent = JSON.parse(lines[lines.length - 1] ?? "{}").id ?? null;
  const now = Date.now();
  appendFileSync(record, JSON.stringify({ type: "message", id: randomBytes(4).toString("hex"), parentId: parent, timestamp: new Date(now).toISOString(),
    message: { ...message, timestamp: now } }) + "\n");
}

draw(null);
createInterface({ input: process.stdin }).on("line", (text) => {
  if (text.trim() === "") return;
  append({ role: "user", content: [{ type: "text", text }] });
  append({ role: "assistant", content: [{ type: "text", text: "The stand-in's turn ends here." }], stopReason: "stop" });
  draw(text.length > 60 ? text.slice(0, 60) + "..." : text);
});
