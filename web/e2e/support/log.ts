// The run's gateway's log, read by a test: `<stateDir>/gateway.log` and the
// files it was rotated into, `gateway.log.1` the newest of them and
// `gateway.log.5` the oldest (gateway/agent_inbox/logrule.py: 10 MB a file,
// five kept). Every line that hera writes there is one JSON object with `at`,
// an ISO time, and `event` (the system design's 12.9); a start of the gateway
// goes on in the same file, so the log of a run that restarted its gateway
// holds every start's lines, in their order.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readEnv } from "./env";

const LOG = "gateway.log";
const ROTATED = 5;

// The log's files that are there, the oldest first: the rotated ones from the highest number down, then the log itself.
function logFiles(): string[] {
  const log = join(readEnv().stateDir, LOG);
  const files: string[] = [];
  for (let number = ROTATED; number >= 1; number -= 1) files.push(log + "." + String(number));
  return [...files, log].filter((file) => existsSync(file));
}

// The log's text whole, the oldest file first: empty where hera has written none.
export function logText(): string {
  return logFiles().map((file) => readFileSync(file, "utf8")).join("");
}

// Every line of the log that parses as a JSON object, the oldest first. A line that does not, as one that hera
// was cut off in the middle of, is left out.
export function logLines(): Record<string, unknown>[] {
  const lines: Record<string, unknown>[] = [];
  for (const line of logText().split("\n")) {
    if (line === "") continue;
    let read: unknown;
    try {
      read = JSON.parse(line);
    } catch {
      continue;
    }
    if (typeof read === "object" && read !== null && !Array.isArray(read)) lines.push({ ...read });
  }
  return lines;
}

// The lines of the log whose `event` is `event`, the oldest first; with `sinceMs`, those of them whose `at` is
// that time, in milliseconds since the epoch, or later. hera writes `at` in UTC to the millisecond (C0.3), by
// its own clock, which is this machine's: a test takes `sinceMs` from `Date.now()` before the act it reads for.
export function logEvents(event: string, sinceMs?: number): Record<string, unknown>[] {
  return logLines().filter((line) => {
    if (line.event !== event) return false;
    if (sinceMs === undefined) return true;
    const at = typeof line.at === "string" ? Date.parse(line.at) : Number.NaN;
    return at >= sinceMs;
  });
}
