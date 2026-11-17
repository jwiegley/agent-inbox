// The freshness line (C10.2; the design, 7.4; the look-and-feel addendum,
// 4.10): what the page hears of hera, shown in every phase once the page has
// started. Its words are connectionSegment's; this file says when to read
// them again, and draws them after a dot that the sheet fills while the
// state is `live` and leaves a ring in every other.
import { useSignal } from "@preact/signals";
import type { VNode } from "preact";
import { useEffect } from "preact/hooks";
import type { InboxApp } from "../core/app/inboxApp";
import { connectionSegment } from "../core/stream/freshness";
import { signalOf } from "./cells";

// How often the line's `now` moves, so that the seconds of `Live` count up.
const TICK_MS = 1_000;

export interface FreshnessProps {
  // The engine's state by its name, which the sheet selects on.
  state: string;
  // The line's words, as core/ gives them.
  line: string;
}

// What the line draws: the dot, which says nothing to a reader of the page,
// and the words. It calls no hook, so that it is drawn the same wherever it is called.
export function Freshness({ state, line }: FreshnessProps): VNode {
  return (
    <div class="freshness" data-testid="freshness" data-state={state}>
      <span class="freshness-dot" aria-hidden="true" />
      <span class="freshness-seg">{line}</span>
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
  return <Freshness state={state} line={connectionSegment(state, connection, at.value, timeZone)} />;
}
