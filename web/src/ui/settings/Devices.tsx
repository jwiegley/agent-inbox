// Settings' device list (the design, 5.3 and section 8): each device of the
// roster that every sync carries, this device first, with its name, its
// platform, state and pairing time in one line, and the fingerprint of its
// signing key, whole, in the mono face. It is read-only: approval and
// revocation are the terminal's, and this file holds no button, no link and
// no handler. What a row holds is core's (deviceRows of
// core/settings/rules.ts); the name, the platform and the state are hera's
// own, shown as served. A function of its props, which calls no hook.
import type { VNode } from "preact";
import * as L from "../../core/lines";
import type { DeviceRow } from "../../core/settings/rules";

export interface DevicesProps {
  // The rows, as core made them of the roster.
  rows: readonly DeviceRow[];
}

// A state's attribute: `true` while it holds, and no attribute otherwise.
function flag(on: boolean): "true" | undefined {
  return on ? "true" : undefined;
}

export function Devices({ rows }: DevicesProps): VNode {
  return (
    <section class="setting" data-testid="roster">
      <h2 class="label">{L.roster}</h2>
      <ul class="settings-devices">
        {rows.map((row) => (
          <li class="settings-device" key={row.deviceId} data-testid="device-row" data-device={row.deviceId} data-own={flag(row.own)}>
            <span data-testid="device-name">{row.name}</span>
            <span class="row-mark" data-testid="device-line">{row.line}</span>
            <div data-testid="device-key">
              <span class="field-label">{L.sigKey}</span>
              <span class="mono">{row.fingerprint}</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
