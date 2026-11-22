// The device's alarms on Health (the design, 5.5 and section 8): what this
// browser found by itself and John has not acknowledged, first of all that
// Health shows. Each is the look's quote in the danger's tone (the
// look-and-feel addendum, 4.4), under the heading `Alarms`: the line the
// alarm was raised with, since when, and its Acknowledge. The words say what
// each is; the tone is not their only sign. With no alarm there is no
// section.
//
// What an alarm reads, and since when, are core's (core/health/screen.ts);
// whether an Acknowledge waits is core's too (AlarmAcks of
// core/health/controls.ts), and the screen hands it in. A press is handed on
// with the click's own count, which core reads; nothing is sent to hera by
// an acknowledgement. It is a function of its props, and calls no hook.
import type { VNode } from "preact";
import type { HealthAlarm } from "../../core/health/screen";
import * as L from "../../core/lines";
import { Button } from "../look/Button";

export interface AlarmsProps {
  // The alarms that stand, in their order.
  alarms: readonly HealthAlarm[];
  // Whether the Acknowledge of the alarm of an id waits, as core says.
  waits: (id: string) => boolean;
  // Acknowledge was pressed on the alarm of that id, by a click of that count, 0 for a press of the keyboard.
  onAck: (id: string, clicks: number) => void;
}

export function Alarms({ alarms, waits, onAck }: AlarmsProps): VNode | null {
  if (alarms.length === 0) return null;
  return (
    <section data-testid="alarms">
      <h2 class="label">{L.alarms}</h2>
      <ul class="health-alarm-list">
        {alarms.map((alarm) => (
          <li class="quote health-alarm" data-tone="danger" key={alarm.id} data-testid="alarm" data-alarm={alarm.id}>
            <p data-testid="alarm-text">{alarm.text}</p>
            <p class="row-mark" data-testid="alarm-since">{alarm.since}</p>
            <Button testid="alarm-ack" busy={waits(alarm.id)} onClick={(event) => onAck(alarm.id, event.detail)}>{L.acknowledge}</Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
