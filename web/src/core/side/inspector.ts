// The inspector, the fourth pane of a wide window (S11; section 8): where it
// is offered, which session it asks hera for, and when it draws that
// session's pane. Side/InspectorRest.swift, carried; what it is offered on
// and its pane's rule are the design's.
//
// The inspector shows the session of the selected item. J and K over the
// stream move the selection through one session after another, and a detail
// asked for at each would spend hera's budget for the details on sessions
// John never stopped at, whose 429s would then hold the detail he does stop
// on. So it asks only for the session its selection has rested on for a
// second. Nothing here holds more of a session than its id.
import type { Layout } from "../app/layout";
import type { Route } from "../app/routes";
import { Cell } from "../observe";
import type { SideScreen } from "./screens";

// How long the selection rests on a session before the inspector asks for its detail, in milliseconds.
export const INSPECTOR_REST_MS = 1_000;

// The session the inspector's selection has rested on.
export class InspectorRest {
  // That session's id; null until the selection has rested on one, and from
  // the moment it moves to another session or to none.
  readonly rested = new Cell<string | null>(null);

  // The selection is on the session `id`; null for an item no session asks,
  // and for no selection. A selection already rested on stays so, and waits
  // for nothing. Else nothing is rested on, at once, until `sleep` has waited
  // out the second; a wait whose `signal` aborts, as the selection's does
  // when it moves on, rests on nothing, and so does one that fails. So a
  // session passed over within the second is never rested on, and never
  // asked for.
  //
  // It rejects only with what a listener of `rested` threw.
  async rest(id: string | null, sleep: (ms: number, signal: AbortSignal) => Promise<void>, signal: AbortSignal): Promise<void> {
    if (this.rested.get() === id) return;
    this.rested.set(null);
    if (id === null) return;
    try {
      await sleep(INSPECTOR_REST_MS, signal);
    } catch {
      return;
    }
    if (signal.aborted) return;
    this.rested.set(id);
  }

  // The session whose detail the inspector shows and asks for: `selected`,
  // the selected item's session, once the selection has rested on it; null
  // until then, and for none.
  detailed(selected: string | null): string | null {
    return this.rested.get() === selected ? selected : null;
  }
}

// Whether the inspector is offered: in the layout of the sidebar, the list
// and the detail alone, and there on the stream and on an item's screen,
// whose selected item it follows. On every other route its key and its
// switch are no part of the page.
export function inspectorOffered(layout: Layout, route: Route["name"]): boolean {
  return layout === "three" && (route === "stream" || route === "item");
}

// Whether the inspector draws the pane of the session it inspects,
// `inspected`: not while the screen on top, `side`, is that very session's
// pane, which reads it already, since hera reads a session's pane for one
// view of the device every 2 s and never for two; and not with no session to
// inspect.
export function inspectorShowsPane(inspected: string | null, side: SideScreen | null): boolean {
  if (inspected === null) return false;
  return !(side !== null && side.type === "pane" && side.sessionId === inspected);
}
