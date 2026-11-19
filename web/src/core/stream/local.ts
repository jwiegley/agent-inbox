// What the device itself knows of the stream's items, beside what hera
// serves: the marks of its own writes and of what John has opened (S5.2, S6.5,
// S9.5). LocalState of StreamModel.swift, carried, with the run an item shows
// in.
import type { Item } from "../wire/item";

// The two runs of the stream (S5.1).
export type Run = "blocking" | "rest";

export interface LocalState {
  // The items with a write in flight: their rows leave the stream at once,
  // even while the list holds its arrivals, until a snapshot settles them (S6.5).
  sending: ReadonlySet<string>;
  // The items whose answer waits in the outbox: their rows stay, marked `queued` (S9.5).
  queued: ReadonlySet<string>;
  // By run, the outbox's answers too old to go by themselves, which wait under the review line, notSentReview's (S9.5).
  notSent: { blocking: number; rest: number };
  // The items John has opened, whose rows lose the unopened dot (S5.2).
  opened: ReadonlySet<string>;
  // For an item in `sending`, the line its answer bar reads, as the write on
  // its way gives it: `Sending {key}` for an answer, the write's own line
  // without its Undo for any other.
  sendingLines: ReadonlyMap<string, string>;
  // For an item in `queued` whose answer waits under the review line, the line
  // its answer bar reads, `Answer 1, given 14:02 offline`.
  reviewLines: ReadonlyMap<string, string>;
}

// A device with no marks of its own. A state made from it by a spread shares
// its counts, so they are frozen with it: a caller that means to count makes
// its own.
export const NO_MARKS: LocalState = Object.freeze({
  sending: new Set<string>(),
  queued: new Set<string>(),
  notSent: Object.freeze({ blocking: 0, rest: 0 }),
  opened: new Set<string>(),
  sendingLines: new Map<string, string>(),
  reviewLines: new Map<string, string>(),
});

// The run the item shows in: `rest` for a run this build does not know, so
// that a newer gateway's item still shows, with its unknown value, and is
// never hidden (C0.2); and for an item in no run, which the stream does not
// list.
export function runOf(item: Item): Run {
  return item.stream === "blocking" ? "blocking" : "rest";
}
