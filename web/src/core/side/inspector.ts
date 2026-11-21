// The inspector, the fourth pane of a wide window (S11; section 8): where it
// is offered, the room a window must have for it, when it is drawn, what it
// reads off the item it inspects, which session it asks hera for, and when
// it draws that session's pane.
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

// The room the inspector's offer is counted in (the plan's Task 23): the
// widths of the columns that stand beside the detail in the layout of three
// with the inspector, as the sheet lays them out (tokens.css: `--w-side`
// 13.75rem, `--w-list` clamp(20rem, 32vw, 26rem), `--w-inspector` 22rem;
// test/policy/sheets.test.ts holds these numbers to those declarations), the
// floor the detail keeps beside an open inspector, 28rem, and the CSS pixels
// a rem is counted as, 16, as the layout's own 700 and 1,100 are.
export const INSPECTOR_ROOM = { remPx: 16, sideRem: 13.75, listLeastRem: 20, listVw: 32, listMostRem: 26, inspectorRem: 22, detailFloorRem: 28 } as const;

// Whether a window `widthCssPx` CSS pixels wide has the room for the
// inspector: the width less the sidebar, the list, as wide as its clamp
// makes it at that width, and the inspector's own column leaves the detail
// at least its floor. With the sheet's widths that is a window from 1,436
// CSS pixels wide, where the detail keeps 448: under it an item's screen
// beside the inspector would stand in a column narrower than a phone (176
// px in a window of 1,100). A width that is no number has not the room.
export function inspectorFits(widthCssPx: number): boolean {
  const R = INSPECTOR_ROOM;
  const list = Math.min(Math.max(R.listLeastRem * R.remPx, widthCssPx * R.listVw / 100), R.listMostRem * R.remPx);
  return widthCssPx - R.sideRem * R.remPx - list - R.inspectorRem * R.remPx >= R.detailFloorRem * R.remPx;
}

// Whether the inspector is offered: in the layout of the sidebar, the list
// and the detail alone, there on the stream and on an item's screen, whose
// selected item it follows, and only in a window that has the room for it
// beside the detail (`fits`: inspectorFits of the window's width). On every
// other route, and in a window without the room, its key and its switch are
// no part of the page: the key is the browser's and no button is drawn.
export function inspectorOffered(layout: Layout, route: Route["name"], fits: boolean): boolean {
  return layout === "three" && (route === "stream" || route === "item") && fits;
}

// Whether the inspector is drawn: its switch is on, `on`, and it is offered
// where the page stands (`inspectorOffered`). The switch is a tab's own and
// stays as John left it: in a narrower window and on another route it draws
// nothing, and the inspector comes back with the wide stream.
export function inspectorDrawn(on: boolean, layout: Layout, route: Route["name"], fits: boolean): boolean {
  return on && inspectorOffered(layout, route, fits);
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
