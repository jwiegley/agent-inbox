// The inspector, the fourth pane of a wide window (S11; section 8): where it
// is offered and when it is drawn, what it reads off the item it inspects,
// which session it asks hera for, and when it draws that session's pane.
// Side/InspectorRest.swift, carried; what it is offered on, its pane's rule
// and what it reads off the item are the design's and InspectorView.swift's.
//
// The inspector shows the session of the selected item. J and K over the
// stream move the selection through one session after another, and a detail
// asked for at each would spend hera's budget for the details on sessions
// John never stopped at, whose 429s would then hold the detail he does stop
// on. So it asks only for the session its selection has rested on for a
// second. Nothing here holds more of a session than its id.
import type { Layout } from "../app/layout";
import type { Route } from "../app/routes";
import { headerLines } from "../item/headerLine";
import { Cell } from "../observe";
import type { Item } from "../wire/item";
import { paneSessionOf } from "./detailScreens";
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

// Whether the inspector is drawn: its switch is on, `on`, and it is offered
// where the page stands (`inspectorOffered`). The switch is a tab's own and
// stays as John left it: in a narrower window and on another route it draws
// nothing, and the inspector comes back with the wide stream.
export function inspectorDrawn(on: boolean, layout: Layout, route: Route["name"]): boolean {
  return on && inspectorOffered(layout, route);
}

// What the inspector reads off the item it inspects, at once and before any
// rest (S11).
// - sessionId: the session that asks the item, whose detail and pane the
//   inspector shows once its selection has rested there; null for an item no
//   session asks, as a notice of the gateway's own.
// - statusLine: the item's status line, as the header of its own screen
//   words it; null for an item that has none.
export interface Inspected { sessionId: string | null; statusLine: string | null }

// What the inspector reads off `item`, the item the detail shows or else the
// stream's selected row's, at `nowMs` by the device's clock; nothing of
// either with no item. The session is the one whose pane the item opens
// (`paneSessionOf`), and the status line the item's screen's own
// (`headerLines`), which counts its age from `nowMs`.
export function inspected(item: Item | null, nowMs: number, timeZone: string): Inspected {
  if (item === null) return { sessionId: null, statusLine: null };
  const line = headerLines(item, nowMs, timeZone).status;
  return { sessionId: paneSessionOf(item)?.sessionId ?? null, statusLine: line === "" ? null : line };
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
