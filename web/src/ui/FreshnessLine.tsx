// The freshness line (S5.3, C10.2; the design, 7.4; the look-and-feel
// addendum, 4.10): whether the stream can be trusted, shown in every phase
// once the page has started. Its words are core's (stream/freshness.ts):
// what the page hears of hera, then what the gateway's health and counts
// report amiss, each segment in an element of its own, so that the elements
// read one after another are the line as core joins it. This file says when
// to read them again, and draws them after a dot that the sheet fills while
// the state is `live` and leaves a ring in every other; but with no pairing
// in force, where nothing is wrong: the line then says that the browser is
// not paired, and has no dot.
import { useSignal } from "@preact/signals";
import type { VNode } from "preact";
import { useEffect } from "preact/hooks";
import type { InboxApp } from "../core/app/inboxApp";
import { connectionSegment, freshnessParts, freshnessSegments } from "../core/stream/freshness";
import type { Segment } from "../core/stream/freshness";
import { signalOf } from "./cells";

// How often the line's `now` moves, so that the seconds of `Live` count up.
const TICK_MS = 1_000;

export interface FreshnessProps {
  // The engine's state by its name, which the sheet selects on.
  state: string;
  // The first segment's words, as core/ gives them.
  line: string;
  // The line's parts after the first, each with the joint before its words (freshnessParts); none for a line of one segment.
  rest?: readonly Segment[];
}

// What the line draws: the dot, which says nothing to a reader of the page,
// and each segment's words in an element of its own, the alarms' marked as
// such for the sheet. With no pairing in force there is no dot: it is a
// fault's or a live line's sign, and an unpaired browser has neither. It
// calls no hook, so that it is drawn the same wherever it is called.
export function Freshness({ state, line, rest }: FreshnessProps): VNode {
  return (
    <div class="freshness" data-testid="freshness" data-state={state}>
      {state !== "unpaired" && <span class="freshness-dot" aria-hidden="true" />}
      <span class="freshness-seg">{line}</span>
      {rest?.map((part, index) => (
        <span class="freshness-seg" key={index} data-kind={part.kind === "alarms" ? "alarm" : undefined}>{part.text}</span>
      ))}
    </div>
  );
}

export interface FreshnessLineProps {
  app: InboxApp;
  // The page's clock, in milliseconds since 1970.
  now: () => number;
  // The zone the line's clock time is shown in.
  timeZone: string;
}

export function FreshnessLine({ app, now, timeZone }: FreshnessLineProps) {
  const at = useSignal(now());
  useEffect(() => {
    const tick = window.setInterval(() => {
      at.value = now();
    }, TICK_MS);
    return () => window.clearInterval(tick);
  }, [at, now]);
  const state = signalOf(app.syncState).value.name;
  const connection = signalOf(app.connection).value;
  // The alarms' count is 0 until the device alarms are built and hand their own, and no update is ready until the app watches for one.
  const segments = freshnessSegments({
    state, connection, alarms: 0, health: signalOf(app.health).value, counts: signalOf(app.counts).value, updateReady: false, nowMs: at.value, timeZone,
  });
  // The first segment is the connection's, whatever it reads; the others follow it, each after its joint.
  return <Freshness state={state} line={connectionSegment(state, connection, at.value, timeZone)} rest={freshnessParts(segments).slice(1)} />;
}
