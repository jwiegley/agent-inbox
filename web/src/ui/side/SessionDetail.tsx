// A session's detail (S10.6; C3.7, C11.10; the design, section 8), which a
// row of the Fleet opens and the header of an item the session asks. Under
// the heading, the session's word and reason as hera gives them, its host,
// its role's mark and how long since it last did anything; why the detail's
// read failed, while it did;
// what it is doing; its open items, each a panel answered in place
// (OpenItems.tsx); and its whole last response, as Markdown where hera says
// it is. Pinned at the foot are Pane, the session's pane, and Chat, which
// leads to the chat's own screen and its composer: this screen has no field
// of its own.
//
// What is drawn is core's (core/side/detailScreens.ts, rows.ts): this file
// reads the model's values and decides nothing. It keeps what only a screen
// has, and tells the fleet's model what the screen sees:
//
// - that a view of this session's detail stands, for as long as it does: the
//   model reads a detail only while one is shown, and again every 30 s;
// - what stands over the open items, so that their controls wait a moment
//   after it changed. The foot's Pane and Chat wait with them, and while a
//   write or an opening of the detail's is under way, drawn so: core says at
//   each press whether the foot may open anything;
// - where the page stands, so that a chat hera opens after a wait is pushed
//   only where John still is;
// - the keys (section 8; S11): C is Chat, P is Pane, Escape closes an open
//   sheet and else goes back, and Z undoes. Beside a list the list holds J,
//   K, Return and O. C and P act on an identifier and take no wait; C opens
//   the chat through the detail's one record of its writes, as the button
//   does, so that one opening is out at a time.
//
// The heading in the bar shows the session's title whole, a Positron
// session's too: it is the screen's content. The page's title is the root's,
// and names no Positron session (positronTitled). The screen is emptied with
// the model at every purge of Positron text (C1.6, S13.13); its panels stay
// meanwhile, by their ids alone, and while the page may show no text its
// line says that it is idle, as the Fleet's list does.
import type { ComponentChildren, RefObject, VNode } from "preact";
import { useEffect, useMemo, useRef } from "preact/hooks";
import * as L from "../../core/lines";
import { aboveOpenItems, detailDoing, detailHeading, detailRow, footLine, keyTargetOf, LastResponseDrawn, lastResponseView, shownLine } from "../../core/side/detailScreens";
import type { DetailDoing, LastResponseView } from "../../core/side/detailScreens";
import { keyChat, keyPane } from "../../core/side/fleetScreen";
import type { DetailPanel } from "../../core/side/panels";
import type { FleetRow } from "../../core/side/rows";
import { openFleetChat, stateFor } from "../../core/side/screens";
import type { FleetShown } from "../../core/side/shown";
import { signalOf } from "../cells";
import { waitDrawn } from "../keys";
import { Button } from "../look/Button";
import { Time } from "../look/Time";
import { Markdown } from "../markdown/Markdown";
import { DetailFoot, DetailLine, DetailSection, LastResponse, SideFrame, useArriving, useHeadingFocus, useShownNow, useSideKeys } from "./DetailParts";
import type { SideProps } from "./DetailParts";
import { OpenItems, useOpenItems } from "./OpenItems";
import type { PanelHands } from "./OpenItems";
import { flag, GoalLineDrawn, WordTag } from "./SessionRow";

// The head of a session's detail: its row's parts as the Fleet's list draws
// them, less the title, which is the screen's heading, and the last line,
// which stands under Doing. The word in the look's tag, none for a status
// this build does not know, and hera's reason as it stands; the session's
// goal, where hera serves one, its state whatever it is and since when; that
// he has flagged it, since when and what that does (J272); the
// host, the role's mark and the age, as the look's time; and `as of` while
// the row is grey.
export function SessionHead({ row, timeZone }: { row: FleetRow; timeZone: string }): VNode {
  return (
    <div class="side-head" data-testid="detail-head" data-status={row.status} data-grey={flag(row.grey)}>
      <p class={row.grey ? "side-status row-host" : "side-status"}>
        {row.word !== null && <WordTag word={row.word} dot={row.dot} testid="detail-word" />}
        <span data-testid="detail-reason">{row.reason}</span>
      </p>
      {row.goalLine !== null && <GoalLineDrawn line={row.goalLine} timeZone={timeZone} testid="detail-goal" />}
      {row.flaggedLine !== null && <p data-testid="detail-flagged">{row.flaggedLine}</p>}
      <p class="side-marks row-mark">
        <span data-testid="detail-host">{row.host}</span>
        {row.roleMark !== null && <span data-testid="detail-mark">{row.roleMark}</span>}
        {row.age !== null && row.lastActivityAt !== null && <Time at={row.lastActivityAt} text={row.age} timeZone={timeZone} testid="detail-age" />}
      </p>
      {row.asOf !== null && <p class="row-mark" data-testid="detail-as-of">{row.asOf}</p>}
    </div>
  );
}

export interface SessionDetailDrawnProps {
  // The session's id.
  id: string;
  // The screen's heading, as core gives it.
  title: string;
  // The session's row; null while the fleet has none to draw.
  row: FleetRow | null;
  // Why the detail's last read failed; null while it did not.
  line: string | null;
  // What stands under Doing; null for a session that does nothing its detail names.
  doing: DetailDoing | null;
  // The last response; null while there is nothing to say of it.
  response: LastResponseView | null;
  // What the screen made of the last response's Markdown before, drawn in its place; left out, the text is read at this drawing.
  markdown?: ComponentChildren;
  // The open items, as panels; whether the detail's write controls wait; and whether a write of the detail's is under way.
  panels: readonly DetailPanel[];
  waits: boolean;
  busy: boolean;
  hands: PanelHands;
  // What Pane and Chat do, each given its press; null until the fleet has listed the session, and neither is drawn then.
  pane: ((event: MouseEvent) => void) | null;
  chat: ((event: MouseEvent) => void) | null;
  // Flags the session, or takes its flag off, as `on` says, given its press (J272): the toggle at the bar's end. Null or left out where none can be
  // set: a gateway without the flag, and a conductor's or a steward's session.
  onFlag?: ((event: MouseEvent, on: boolean) => void) | null;
  // The line in their place meanwhile, as core says (footLine); null for a session that is listed.
  footLine: string | null;
  timeZone: string;
  // The page's own origin, which no link of the last response may go to.
  origin: string;
  onBack: () => void;
  // The detail has just come, and takes no press for its settle time (SideFrame's `arriving`).
  arriving?: boolean;
  heading?: RefObject<HTMLHeadingElement>;
  pinned?: ComponentChildren;
  // The sheet that stands over the detail; nothing for none.
  sheet?: ComponentChildren;
}

// The screen as it stands, of what core gave: a function of its props, which calls no hook.
export function SessionDetailDrawn(props: SessionDetailDrawnProps): VNode {
  const { row, doing, response, onFlag = null } = props;
  const flagged = row !== null && row.flagged;
  // One control in one place, which says what its press does.
  const toggle = row === null || onFlag === null ? undefined : (
    <Button variants={["quiet"]} icon="flag" testid="detail-flag" busy={waitDrawn(props.busy, props.waits)} onClick={(event) => onFlag(event, !flagged)}>{flagged ? L.unflagAction : L.flagAction}</Button>
  );
  return (
    <SideFrame testid="session-detail" sessionId={props.id} positron={row !== null && row.positron} title={props.title} heading={props.heading} onBack={props.onBack}
      arriving={props.arriving} act={toggle} pinned={props.pinned} foot={<DetailFoot pane={props.pane} chat={props.chat} line={props.footLine} waits={waitDrawn(props.busy, props.waits)} />} sheet={props.sheet}>
      {row !== null && <SessionHead row={row} timeZone={props.timeZone} />}
      <DetailLine line={props.line} testid="detail-line" />
      {doing !== null && (
        <DetailSection title={L.doingHeading}>
          {doing.asOf !== null && <p class="row-mark" data-testid="detail-doing-as-of">{doing.asOf}</p>}
          <p class={doing.grey ? "row-host" : undefined} data-testid="detail-doing" data-grey={flag(doing.grey)}>{doing.text}</p>
        </DetailSection>
      )}
      <OpenItems title={L.openItems} panels={props.panels} busy={props.busy} hands={props.hands} />
      {response !== null && <LastResponse view={response} origin={props.origin} markdown={props.markdown} />}
    </SideFrame>
  );
}

export interface SessionDetailProps extends SideProps {
  // The session whose detail this is.
  id: string;
}

export function SessionDetail(props: SessionDetailProps): VNode {
  const { app, session, id, state, now, timeZone } = props;
  const fleet = session.fleet;
  const what = useMemo<FleetShown>(() => ({ type: "session", id }), [id]);

  // A view of this session's detail stands while the screen does (C2.4, C3.7).
  useEffect(() => {
    void fleet.show(what);
    return () => fleet.hide(what);
  }, [fleet, what]);

  // Each change of what the model holds draws the screen again, the clock's
  // move among them, so that the ages and the grey go on by the device's
  // clock; and so does each purge.
  void signalOf(fleet.state).value;
  void signalOf(session.purges).value;
  // Whether the page may show no text now: emptied by the purge, the detail says so on its own line (core's shownLine).
  const idle = !signalOf(session.shows).value;
  const nowMs = now();
  const row = detailRow(fleet, id, nowMs, timeZone);
  const line = shownLine(fleet, what, idle);
  const doing = detailDoing(fleet, id, nowMs, timeZone);
  const response = lastResponseView(fleet, id, nowMs, timeZone);
  // The last response's Markdown is made once for its text, and each tick's drawing is handed that same element: core keeps it by the text, and lets it go
  // in the drawing after a purge, when the detail has no last response (LastResponseDrawn; measured first, web/README.md, "A detail's Markdown at a tick").
  const drawn = useMemo(() => new LastResponseDrawn<VNode>(), [fleet, id]);
  const markdown = drawn.of(response, (text) => <Markdown text={text} origin={location.origin} />);
  // What Chat and Pane open, and C and P with them; null until the fleet has listed the session.
  const target = keyTargetOf(fleet, what);

  const shownNow = useShownNow(state);
  const open = useOpenItems({ app, session, what, above: aboveOpenItems({ line, row, doing, statusLine: null, purpose: null }), state, hidden: props.hidden, now, timeZone,
    size: props.size, shownNow, push: props.push, over: props.over, under: props.under, back: props.onBack });

  const heading = useRef<HTMLHeadingElement>(null);
  useHeadingFocus(heading);

  // Pane: the session's pane, pushed over the detail. Chat: hera is asked for the session's chat, and its screen is pushed. Neither
  // opens anything while core says the foot may not (the detail's wait, a later click of a double click), and a chat's opening is
  // begun through the detail's one record of its writes: one is out at a time, and the detail's controls wait by it.
  const paneOf = target === null ? null : target.pane;
  const pane = paneOf === null ? null : (event: MouseEvent): void => {
    if (open.panels.mayOpen(event.detail)) props.over({ ...stateFor({ type: "pane", sessionId: paneOf.sessionId }, state) });
  };
  const chatOf = keyChat(fleet, what);
  const chat = chatOf === null ? null : (event: MouseEvent): void => {
    if (open.panels.mayOpen(event.detail)) open.run(() => openFleetChat(session, chatOf, shownNow, props.push));
  };

  // The flag's toggle (J272), a write of the detail's as a chat's opening is, where hera has the flag and the session is no conductor's.
  const listed = fleet.session(id), hasFlag = signalOf(session.local).value.flags === true;
  const onFlag = !hasFlag || listed === null || listed.role !== null || listed.conductor !== null ? null : (event: MouseEvent, on: boolean): void => {
    if (open.panels.mayOpen(event.detail)) open.run(() => session.setFlag(id, on));
  };

  useSideKeys(props.keys, open.over, {
    chat: () => {
      const of = keyChat(fleet, what);
      if (of !== null) open.run(() => openFleetChat(session, of, shownNow, props.push));
      return of !== null;
    },
    pane: () => {
      const of = keyPane(fleet, what);
      if (of !== null) props.over({ ...stateFor({ type: "pane", sessionId: of.sessionId }, state) });
      return of !== null;
    },
    back: props.onBack,
    undo: () => void session.flow.undo(),
    shut: open.shut,
    send: open.sendSheet,
  });

  // The detail has just come, perhaps under the pointer that opened it: it takes no press for its settle time.
  const arriving = useArriving(now);
  return (
    <SessionDetailDrawn id={id} title={detailHeading(what, row)} row={row} line={line} doing={doing} response={response} markdown={markdown} panels={open.shown} waits={open.waits} busy={open.busy}
      hands={open.hands} pane={pane} chat={chat} onFlag={onFlag} footLine={footLine(fleet, what)} timeZone={timeZone} origin={location.origin} onBack={props.onBack} heading={heading} pinned={props.pinned}
      sheet={open.sheet} arriving={arriving} />
  );
}
