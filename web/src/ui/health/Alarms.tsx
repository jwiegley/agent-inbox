// The device's alarms on Health (the design, 5.5 and section 8): what this
// browser found by itself and John has not acknowledged, first of all that
// Health shows. Each is the look's quote in the danger's tone (the
// look-and-feel addendum, 4.4), under the heading `Alarms`: the line the
// alarm was raised with, since when, and its one control. That is its
// Acknowledge, but for a rewound audit's alarm, which takes none (John's
// J51): in its place stands `Pair this browser`, the way to the pairing
// screen, since a new pairing is what ends that alarm. The words say what
// each is; the tone is not their only sign. With no alarm there is no
// section.
//
// What an alarm reads, since when, and which control it has are core's
// (core/health/screen.ts); whether a control waits is core's too (AlarmAcks
// of core/health/controls.ts), and the screen hands it in. A press is handed
// on with the click's own count, which core reads; nothing is sent to hera
// by either control. It is a function of its props, and calls no hook.
import type { VNode } from "preact";
import type { HealthAlarm } from "../../core/health/screen";
import * as L from "../../core/lines";
import { Button } from "../look/Button";

export interface AlarmsProps {
  // The alarms that stand, in their order.
  alarms: readonly HealthAlarm[];
  // Whether the control of the alarm of an id waits, as core says.
  waits: (id: string) => boolean;
  // The control of the alarm of that id was pressed, by a click of that count, 0 for a press of the keyboard.
  onAct: (id: string, clicks: number) => void;
}

export function Alarms({ alarms, waits, onAct }: AlarmsProps): VNode | null {
  if (alarms.length === 0) return null;
  return (
    <section data-testid="alarms">
      <h2 class="label">{L.alarms}</h2>
      <ul class="health-alarm-list">
        {alarms.map((alarm) => (
          <li class="quote health-alarm" data-tone="danger" key={alarm.id} data-testid="alarm" data-alarm={alarm.id}>
            <p data-testid="alarm-text">{alarm.text}</p>
            <p class="row-mark" data-testid="alarm-since">{alarm.since}</p>
            {alarm.act === "pair"
              ? <Button testid="alarm-pair" busy={waits(alarm.id)} onClick={(event) => onAct(alarm.id, event.detail)}>{L.pairThisBrowser}</Button>
              : <Button testid="alarm-ack" busy={waits(alarm.id)} onClick={(event) => onAct(alarm.id, event.detail)}>{L.acknowledge}</Button>}
          </li>
        ))}
      </ul>
    </section>
  );
}
