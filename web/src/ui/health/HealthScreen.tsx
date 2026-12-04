// Health's screen (S5.3, C10.1, C10.2; the design, section 8): the
// freshness line with every segment whole, where the list's pane cuts it,
// and under it how many items a sync could not read, while there are any;
// when hera's snapshot was made; Reload, while an update is ready, in a row
// that the head keeps with the button or without; the device's own alarms,
// first, each with its Acknowledge, or the way to a new pairing for a
// rewound audit's (John's J51); under them the alarms he acknowledged in
// the last 30 days (his J50); one section for each block of the
// snapshot, the router copy's with `Review router`; and this device at the
// foot. It stands in the detail's pane, under the root's heading, which is
// the frame's. What is drawn is core's, as one value
// (core/health/screen.ts) of the app's cells at a `now` that a second
// moves; the screen makes no call of its own. Hera's own values, an
// environment, a source's state, a cause, a mode, are text nodes as they
// were served.
//
// This file keeps what only a screen has:
//
// - the clock, moved once a second, so that the line's seconds count up;
// - the record of the acknowledgements (AlarmAcks of core/health/controls.ts),
//   which it tells of each drawing, in the drawing: an alarm that is
//   acknowledged leaves at once, the next moves up under the pointer, and no
//   Acknowledge takes a press until the list has stood still. The record is
//   keyed on the session, whose pairing the alarms are of. An
//   acknowledgement is the app's, and sends hera nothing. The control of a
//   rewound audit's alarm, `Pair this browser`, takes its press through the
//   same record, so that it too takes none while the list has just moved
//   and never a double click's second click: its act asks the app for the
//   pairing screen;
// - one more drawing when that wait has had its time;
// - a view of the fleet, held while the screen names the sessions whose
//   questions hera cannot read and at no other time (core's
//   `namesSessions`): the fleet's model then reads the snapshot, as for a
//   pane, and each session stands under its title;
// - the push of the router review over Health, a new entry at Health's own
//   path whose state names the review by the client's word.
//
// The view is drawn by a function of its props that calls no hook
// (HealthView), and the hooks are the screen's alone.
import { useSignal } from "@preact/signals";
import type { ComponentChildren, VNode } from "preact";
import { useEffect, useMemo } from "preact/hooks";
import type { InboxApp } from "../../core/app/inboxApp";
import type { Route } from "../../core/app/routes";
import type { InboxSession } from "../../core/app/session";
import { AlarmAcks, isCommit, namesSessions, updateIsReady } from "../../core/health/controls";
import { healthScreen, sessionTitle } from "../../core/health/screen";
import type { HealthScreen as HealthScreenModel } from "../../core/health/screen";
import * as L from "../../core/lines";
import type { FleetShown } from "../../core/side/shown";
import type { JsonValue } from "../../core/wire/json";
import { signalOf } from "../cells";
import { Button } from "../look/Button";
import type { Busy } from "../look/Button";
import { useSettled } from "../look/useSettled";
import { ThisDevice } from "../settings/ThisDevice";
import { Acknowledged, Alarms } from "./Alarms";
import { ReloadButton } from "./Reload";

// How often the screen's `now` moves, so that the seconds of the line count up.
const TICK_MS = 1_000;

// The view of the fleet that this screen is while it names sessions: the Fleet's own, which reads the snapshot and nothing else.
const THE_FLEET: FleetShown = { type: "fleet" };

export interface HealthViewProps {
  // The screen, as core made it.
  screen: HealthScreenModel;
  // Whether the control of the alarm of an id waits, as core says, and for what (Button.tsx, `Busy`).
  waits: (alarmId: string) => Busy;
  // Reload, which the screen draws and the view places under the line; nothing while none is handed.
  reload?: ComponentChildren;
  // This device, which the screen draws and the view places at the foot; nothing while none is handed.
  device?: ComponentChildren;
  // The control of the alarm of that id was pressed, by a click of that count.
  onAct: (alarmId: string, clicks: number) => void;
  // `Review router` was pressed.
  onReview: () => void;
}

// Health, drawn of core's one value, in its order: the line whole, in a part
// of its own, which the sheet gives the room of two lines under 700, so
// that a segment's coming and going moves no Acknowledge under it, and
// which holds, under the line, how many items a sync could not read, while
// there are any; the time of the snapshot and the row of Health's own
// controls, which is drawn always: `Review router` first, whatever the
// snapshot holds, and Reload after it while one is handed, so that the row
// is one height and Reload's coming moves neither `Review router` beside it
// nor an Acknowledge under it; the alarms; directly under them the alarms
// acknowledged in the last 30 days; each section as a
// card under its title, a row its label over or beside its value, with its
// note under it, a commit in the mono face, a session's name on one line
// that the sheet cuts; and this device. A function of
// its props, which calls no hook.
//
// No section holds a control. The sections are hera's snapshot as it is
// now: a row of theirs comes and goes with it (the scanner's hosts reached
// and failed, a paused path, a host, a source), and a value takes the lines
// its words need. `Review router` stood at the foot of the router copy's
// section, under five others, and each such row moved it under a finger
// that had come to it (found 2026-12-04, as the fixture's scanner ended its
// first pass between two readings of a browser case). In the head nothing
// of the snapshot stands over it.
export function HealthView({ screen, waits, reload, device, onAct, onReview }: HealthViewProps): VNode {
  return (
    <div class="health" data-testid="health">
      <div class="health-head">
        <div class="health-freshness">
          <p data-testid="health-freshness">{screen.freshness}</p>
          {screen.unreadable !== null && <p class="row-mark" data-testid="health-unreadable">{screen.unreadable}</p>}
        </div>
        {screen.asOf !== null && <p class="row-mark" data-testid="health-as-of">{screen.asOf}</p>}
        <div class="health-acts">
          <Button testid="review-open" onClick={onReview}>{L.reviewRouter}</Button>
          {reload}
        </div>
      </div>
      <Alarms alarms={screen.alarms} waits={waits} onAct={onAct} />
      <Acknowledged alarms={screen.acknowledged} />
      {screen.sections.map((section) => (
        <section class="card" key={section.key} data-testid="health-section" data-section={section.key}>
          <h2 class="label" data-testid="health-section-title">{section.title}</h2>
          {section.rows.map((row) => (
            <div class="health-row" key={row.key} data-testid="health-row" data-row={row.key}>
              {row.label !== null && <span class={namesSessions(section) ? "field-label health-name" : "field-label"} data-testid="health-label">{row.label}</span>}
              <span class={isCommit(row) ? "health-value mono" : "health-value"} data-testid="health-value">{row.value}</span>
              {row.note !== null && <p class="quote health-note" data-tone="attention" data-testid="health-note">{row.note}</p>}
            </div>
          ))}
        </section>
      ))}
      {device}
    </div>
  );
}

export interface HealthScreenProps {
  app: InboxApp;
  // The session of the pairing in force, whose pairing the alarms are of; null while none stands.
  session: InboxSession | null;
  // Whether the page is hidden, and the root covered (the addendum, 4.15): no sheet stands over the screen meanwhile.
  hidden: boolean;
  // The page's clock, in milliseconds since 1970.
  now: () => number;
  // The zone the screen shows its times in.
  timeZone: string;
  // Pushes a screen over the one shown: a new entry at the route's path, whose state is what may be kept of `state`.
  push: (route: Route, state: JsonValue) => void;
}

export function HealthScreen({ app, session, hidden, now, timeZone, push }: HealthScreenProps): VNode {
  const at = useSignal(now());
  useEffect(() => {
    const tick = window.setInterval(() => {
      at.value = now();
    }, TICK_MS);
    return () => window.clearInterval(tick);
  }, [at, now]);

  // The acknowledgements of this pairing's alarms, with their wait.
  const acks = useMemo(() => new AlarmAcks(now, (error) => session?.fault(error)), [session, now]);

  // Every change of a cell and every second draws the screen again, of core's
  // one value. The acknowledgements are told of the drawing in the drawing
  // itself, before anything is drawn of them: an Acknowledge that has just
  // come to its place is never drawn live.
  // The fleet as the page holds it, which names a session hera cannot read by its title (core's `sessionTitle`): read
  // here at each drawing, which a change of it makes. Until the snapshot is read, and after each purge until it is
  // read again, such a session is under its id.
  const fleet = session === null ? null : session.fleet;
  if (fleet !== null) void signalOf(fleet.state).value;
  const view = healthScreen({
    state: signalOf(app.syncState).value.name, connection: signalOf(app.connection).value, health: signalOf(app.health).value, counts: signalOf(app.counts).value,
    alarms: signalOf(app.alarms).value, acknowledged: signalOf(app.acknowledgedAlarms).value, updateReady: updateIsReady(signalOf(app.update.state).value), nowMs: at.value, timeZone,
    unreadable: signalOf(app.unreadable).value, titleOf: (sessionId) => sessionTitle(fleet === null ? null : fleet.session(sessionId)),
  });
  acks.drew(view.alarms.map((alarm) => alarm.id));

  // A view of the fleet stands while this screen names sessions (C2.4; core's `namesSessions`), and at no other time.
  const named = view.sections.some(namesSessions);
  useEffect(() => {
    if (fleet === null || !named) return undefined;
    void fleet.show(THE_FLEET).catch((error: unknown) => session?.fault(error));
    return () => fleet.hide(THE_FLEET);
  }, [fleet, named, session]);
  // An acknowledgement that begins or ends draws the screen again.
  void signalOf(acks.busy).value;

  // The screen is drawn again once the list's wait has had its time: each drawing sets the timer anew (the look's one hook).
  useSettled(() => acks.waitsFor());

  // What a press that the record takes starts, by the act core gave the alarm: the pairing screen over this page for a
  // rewound audit's, which takes no acknowledgement (J51), and the acknowledgement for every other.
  const act = (id: string): Promise<void> => (view.alarms.some((alarm) => alarm.id === id && alarm.act === "pair") ? app.askPairAgain() : app.acknowledge(id));

  return (
    <HealthView screen={view} waits={(id) => (acks.settles(id) ? "settling" : acks.waits(id))} onAct={(id, clicks) => void acks.run(id, clicks, act)}
      onReview={() => push({ name: "health" }, { v: 1, view: "review" })}
      reload={<ReloadButton app={app} hidden={hidden} now={now} testid="health-reload" />}
      device={<ThisDevice app={app} />} />
  );
}
