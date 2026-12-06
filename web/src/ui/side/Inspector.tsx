// The inspector (S11; the design, section 8): the fourth pane of a wide
// window, beside the detail, which shows the session of the item the detail
// shows, or else of the stream's selected row. InspectorView.swift, carried.
// Under the word `Inspector`: the item's status line, as its own screen's
// header words it; then, of the session's detail (S10.6), its word and its
// reason as hera gives them, why the detail's read failed, while it did, and
// its last response; then its pane, read every 2 s while it shows. An item
// no session asks shows its status line alone, and with no item the
// inspector is empty. It has no title of its own beyond that word, and the
// page's title follows the detail, as before. Its switch is the root's, and
// so is the key that turns it; the button that turns it is here
// (InspectorToggle), for the bar of whatever stands in the detail.
//
// What is drawn is core's (core/side/inspector.ts, detailScreens.ts,
// rows.ts): this file reads the model's values and decides nothing. It keeps
// what only a mounted pane has, and tells the fleet's model what it shows:
//
// - where the selection rests (InspectorRest). J and K over the stream move
//   the selection through one session after another, so the status line is
//   drawn at once, from the item, and hera is asked for nothing of a session
//   until the selection has rested on it for a second: at each change of the
//   inspected session the wait before is aborted and a new one begun;
// - that a view of the session's detail stands, from that rest on and for as
//   long as the selection stays: the model reads a detail only while one is
//   shown, and counts this view beside a detail's screen of the same session;
// - the pane's body, from that rest on, through the session's one model of
//   that pane and the tab's one lease, as the pane's screen has them
//   (PaneBody). While the detail shows that very session's pane the
//   inspector draws none and takes no model, so that hera reads the session
//   once every 2 s and not twice.
//
// The fleet is held in memory only, and every purge of Positron text
// empties the model (C1.6, S13.13): the inspector holds nothing of a session
// itself, and is drawn again at each purge. While the page may show no text
// it says that the page is idle, as the Fleet's list does: its pane's body
// where it draws one, and else its own line.
import { useSignal } from "@preact/signals";
import type { VNode } from "preact";
import { useEffect, useMemo } from "preact/hooks";
import type { InboxSession } from "../../core/app/session";
import * as L from "../../core/lines";
import { detailRow, lastResponseView, shownLine } from "../../core/side/detailScreens";
import type { LastResponseView } from "../../core/side/detailScreens";
import { inspected, InspectorRest, inspectorShowsPane } from "../../core/side/inspector";
import type { FleetRow } from "../../core/side/rows";
import type { SideScreen } from "../../core/side/screens";
import type { FleetShown } from "../../core/side/shown";
import type { Item } from "../../core/wire/item";
import { signalOf } from "../cells";
import { Button } from "../look/Button";
import { DetailLine, LastResponse } from "./DetailParts";
import { PaneBody } from "./PaneScreen";
import { flag, GoalLineDrawn, WordTag } from "./SessionRow";

// How often the status line's age is read again: an age is in whole minutes at its finest.
const AGE_TICK_MS = 60_000;

export interface InspectorToggleProps {
  // Whether the inspector's switch is on.
  on: boolean;
  // Turns the switch.
  onToggle: () => void;
}

// The button that shows and hides the inspector, for the bar of what stands
// in the detail: an icon button of the look under the inspector's own name,
// which says which way the switch stands. The page draws it only where the
// inspector is offered.
export function InspectorToggle({ on, onToggle }: InspectorToggleProps): VNode {
  return <Button variants={["icon", "quiet"]} icon="inspector" name={L.inspector} pressed={on} testid="inspector-toggle" onClick={onToggle} />;
}

export interface InspectorDrawnProps {
  // The session the inspector shows, the one that asks the inspected item; null while it shows none.
  sessionId: string | null;
  // The item's status line; null for an item that has none, and with no item.
  statusLine: string | null;
  // The session's row, of which the head draws the word, the reason and `as of`; null until the selection has rested on the session, and while the fleet has no row of it.
  row: FleetRow | null;
  // Why the detail's last read failed; null while it did not.
  line: string | null;
  // The session's last response; null while there is nothing to say of it.
  response: LastResponseView | null;
  // The page's own origin, which no link of the last response may go to.
  origin: string;
  // The pane's body; null while the inspector draws no pane.
  pane: VNode | null;
  // The zone the exact form of the goal's `since` is read in.
  timeZone: string;
}

// The inspector as it stands, of what core gave: a function of its props,
// which calls no hook. A pane of the page, an `aside` under the inspector's
// name: its bar, with that name as its heading; the one scroller, which
// holds the status line, the session's head, the line of a failed read and
// the last response; and under it the pane's body, in a part of its own, by
// whose name the page tells the inspector's pane from a pane's screen beside
// it. The scroller is the pane's last part while no pane is drawn. The head
// is a row's parts: the word in the look's tag, none for a status this build
// does not know, hera's reason as it stands, the session's goal where hera
// serves one, and `as of` while the row is grey, which the head says by its
// attribute and the muted words too.
export function InspectorDrawn(props: InspectorDrawnProps): VNode {
  const { row } = props;
  // An accessible name is a line of core's, handed to its attribute as a variable.
  const name = L.inspector;
  return (
    <aside class="col inspector" data-testid="inspector" aria-label={name} data-session={props.sessionId ?? undefined}>
      <header class="bar">
        <h2 class="bar-title">{name}</h2>
      </header>
      <div class={props.pane === null ? "scroll scroll--last" : "scroll"}>
        {props.statusLine !== null && <p class="row-mark" data-testid="inspector-status">{props.statusLine}</p>}
        {row !== null && (
          <div class="side-head" data-grey={flag(row.grey)}>
            <p class={row.grey ? "side-status row-host" : "side-status"}>
              {row.word !== null && <WordTag word={row.word} dot={row.dot} testid="inspector-word" />}
              <span data-testid="inspector-reason">{row.reason}</span>
            </p>
            {row.goalLine !== null && <GoalLineDrawn line={row.goalLine} timeZone={props.timeZone} testid="inspector-goal" />}
            {row.asOf !== null && <p class="row-mark" data-testid="inspector-as-of">{row.asOf}</p>}
          </div>
        )}
        <DetailLine line={props.line} testid="inspector-line" />
        {props.response !== null && <LastResponse view={props.response} origin={props.origin} testid="inspector-last" />}
      </div>
      {props.pane !== null && <div class="inspector-pane" data-testid="inspector-pane">{props.pane}</div>}
    </aside>
  );
}

export interface InspectorProps {
  // The session of the pairing in force, whose fleet and whose panes the inspector shows.
  session: InboxSession;
  // The inspected item: the one the detail shows, else the stream's selected row's; null for none.
  item: Item | null;
  // The side screen on top of the detail, as the entry in front names it; null for none.
  top: SideScreen | null;
  // The page's clock, in milliseconds since 1970.
  now: () => number;
  // The zone the inspector shows its times in.
  timeZone: string;
}

export function Inspector({ session, item, top, now, timeZone }: InspectorProps): VNode {
  const fleet = session.fleet;
  // Where the selection rests. A session's own: another pairing's fleet is another's.
  const rest = useMemo(() => new InspectorRest(), [session]);

  // The status line counts its age by the device's clock, a minute at a time.
  const minute = useSignal(0);
  useEffect(() => {
    const tick = window.setInterval(() => {
      minute.value += 1;
    }, AGE_TICK_MS);
    return () => window.clearInterval(tick);
  }, [minute]);

  // Each change of what the fleet's model holds draws the inspector again,
  // the clock's move among them, so that the grey goes on by the device's
  // clock; and so does each purge, each minute, and the selection's rest.
  void signalOf(fleet.state).value;
  void signalOf(session.purges).value;
  void minute.value;
  // Whether the page may show no text now: emptied by the purge, the inspector says so, once.
  const idle = !signalOf(session.shows).value;
  const rested = signalOf(rest.rested).value;
  const nowMs = now();
  const of = inspected(item, nowMs, timeZone);
  const selected = of.sessionId;

  // The selection is on `selected`: the wait of the session before is
  // aborted, and this one is rested on once a second has passed there.
  useEffect(() => {
    const moved = new AbortController();
    void rest.rest(selected, session.sleep, moved.signal);
    return () => moved.abort();
  }, [rest, selected, session]);

  // A view of the session's detail stands from the rest on (C2.4, C3.7), and
  // goes when the selection moves: a session the selection only passed over
  // is never shown to the model, and so never asked for.
  useEffect(() => {
    if (selected !== null && rest.detailed(selected) !== null) {
      const what: FleetShown = { type: "session", id: selected };
      void fleet.show(what);
      return () => fleet.hide(what);
    }
    return undefined;
  }, [fleet, rest, selected, rested]);

  // What is drawn of the fleet is the rested session's alone.
  const detailed = rest.detailed(selected);
  const row = detailed === null ? null : detailRow(fleet, detailed, nowMs, timeZone);
  const response = detailed === null ? null : lastResponseView(fleet, detailed, nowMs, timeZone);
  // The pane, unless the detail shows that very session's pane already. It is the one view of it here, so it is shown for as long as it is drawn.
  const pane = detailed !== null && item !== null && inspectorShowsPane(detailed, top) ? <PaneBody session={session} sessionId={detailed} itemId={item.id} shown={true} /> : null;
  // The detail's line. That the page is idle it says only while the inspector draws no pane: the pane's body says it in its own line otherwise, under this one's place, and the one pane says it once.
  const line = detailed === null ? null : shownLine(fleet, { type: "session", id: detailed }, idle && pane === null);

  return <InspectorDrawn sessionId={selected} statusLine={of.statusLine} row={row} line={line} response={response} origin={location.origin} pane={pane} timeZone={timeZone} />;
}
