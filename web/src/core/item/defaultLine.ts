// The caption line under the question, which says what happens if John does
// nothing (S4.6, S6.1). The page never applies a default: the question's owner
// does, and this line only reports it. DefaultLine.swift, carried.
import * as L from "../lines";
import type { Item } from "../wire/item";
import { parseWireTime } from "../wire/time";

// The time left as a duration, from its whole minutes: `{m} min` under an
// hour, else `{h} h` or `{h} h {m} min`, with no larger unit, and `0 min` in
// the last minute, since a duration has to read as one.
function relative(minutes: number): string {
  if (minutes < 60) return minutes + " min";
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return rest === 0 ? hours + " h" : hours + " h " + rest + " min";
}

// The line's last segment for a deadline: ` in {rel}` while it is ahead, the
// time left in whole minutes rounded down, and `due now` once it has passed,
// which includes the moment itself.
function tail(deadlineMs: number, nowMs: number): string {
  const remaining = deadlineMs - nowMs;
  return remaining > 0 ? L.dueIn(relative(Math.floor(remaining / 60_000))) : L.dueNow;
}

// The line for `item` as of `nowMs`. `timeZone` is the zone of the clock time
// of a deadline.
//
// With a default, `Default by {by}: {text}`, where `by` is the asker's own
// cell (`17:00Z`) and, when it gave none, the deadline as C11.0's {time}; a
// default with neither reads `Default: {text}`. A deadline without a default
// reads `Deadline {time}`. Neither reads `No deadline. The session waits.` and
// nothing more, but for a withheld item, whose default C1.6 withholds rather
// than lacks: with no deadline it has no line, null.
//
// A line with a deadline then says how long is left (`tail`). A default whose
// deadline the asker gave only as its own cell has no deadline to count to,
// and adds nothing.
//
// The default's words and its cell are as the gateway sent them (C0.4). A
// decoded item's deadline was checked as it was read (C0.3); one that is no
// time, which only an item built by hand can hold, is no deadline here.
export function defaultLine(item: Item, nowMs: number, timeZone: string): string | null {
  const deadlineMs = item.deadline === null ? null : parseWireTime(item.deadline);
  const segments: string[] = [];
  if (item.default !== null) {
    // An empty cell names no time, and would read `Default by : hold`.
    const cell = item.default.by_text === "" ? null : item.default.by_text;
    const by = cell ?? (deadlineMs === null ? null : L.hm(deadlineMs, timeZone));
    segments.push(by === null ? L.defaultWithoutTime(item.default.text) : L.defaultBy(by, item.default.text));
  } else if (deadlineMs !== null) {
    segments.push(L.deadline(L.hm(deadlineMs, timeZone)));
  } else {
    return item.withheld ? null : L.noDeadline;
  }
  if (deadlineMs !== null) segments.push(tail(deadlineMs, nowMs));
  return segments.join(" \u00B7 ");
}
