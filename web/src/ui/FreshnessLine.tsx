// The freshness line (C10.2; the design, 7.4): what the page hears of hera,
// shown in every phase once the page has started. Its words are
// connectionSegment's; this file only says when to read them again.
import { useSignal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import type { InboxApp } from "../core/app/inboxApp";
import { connectionSegment } from "../core/stream/freshness";
import { signalOf } from "./cells";

// How often the line's `now` moves, so that the seconds of `Live` count up.
const TICK_MS = 1_000;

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
  return (
    <p class="freshness" data-testid="freshness" data-state={state}>
      {connectionSegment(state, connection, at.value, timeZone)}
    </p>
  );
}
