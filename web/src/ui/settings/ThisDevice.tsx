// Settings' block for this device (the design, 5.4 and section 8): its id,
// its key's fingerprint, what the browser says of its storage, and the build.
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
    <section class="this-device" data-testid="this-device">
      <h2>{L.thisDevice}</h2>
      <ul class="rows">
        <li class="row">
          <span class="label">{L.id}</span>
          <span class="value" data-testid="device-id">{device.deviceId}</span>
        </li>
        <li class="row">
          <span class="label">{L.sigKey}</span>
          <span class="value" data-testid="device-fingerprint">{device.fingerprint}</span>
        </li>
        {/* 5.4's line is whole in itself, and is absent while the browser has not said which holds. */}
        {persistent !== null && (
          <li class="row" data-testid="device-storage">{persistent ? L.storagePersistent : L.storageMayClear}</li>
        )}
        <li class="row">
          <span class="label">{L.build}</span>
          <span class="value" data-testid="device-bundle">{device.bundle}</span>
        </li>
      </ul>
    </section>
  );
}
