// The block for this device (the design, 5.4 and section 8): its id, its
// key's fingerprint, what the browser says of its storage, and the build.
// Health draws it at its foot; Settings keeps the storage line alone, in its
// own screen. It is a card (the look-and-feel addendum, 4.3), since it
// stands alone: its heading in the label style, and each row a label over
// its value in the mono face.
import type { InboxApp } from "../../core/app/inboxApp";
import * as L from "../../core/lines";
import { signalOf } from "../cells";

export interface ThisDeviceProps {
  app: InboxApp;
}

export function ThisDevice({ app }: ThisDeviceProps) {
  const device = signalOf(app.device).value;
  const persistent = signalOf(app.persistent).value;
  // Without a pairing there is no device to show.
  if (device === null) return null;
  return (
    <section class="card" data-testid="this-device">
      <h2 class="label">{L.thisDevice}</h2>
      <div>
        <span class="field-label">{L.id}</span>
        <span class="mono" data-testid="device-id">{device.deviceId}</span>
      </div>
      <div>
        <span class="field-label">{L.sigKey}</span>
        <span class="mono" data-testid="device-fingerprint">{device.fingerprint}</span>
      </div>
      {/* 5.4's line is whole in itself, and is absent while the browser has not said which holds. */}
      {persistent !== null && <p data-testid="device-storage">{persistent ? L.storagePersistent : L.storageMayClear}</p>}
      <div>
        <span class="field-label">{L.build}</span>
        <span class="mono" data-testid="device-bundle">{device.bundle}</span>
      </div>
    </section>
  );
}
