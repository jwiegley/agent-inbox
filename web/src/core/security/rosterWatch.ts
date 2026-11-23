// The roster as a browser watches it (the design's 5.5). No browser sees
// another device approved: the terminal confirms every one. So the watch's
// rule is not what this device saw approved but what John acknowledged on
// it: a pairing he made costs one tap on each other browser, and one he did
// not make is seen on all of them. What a browser takes as acknowledged
// without a tap is its seed alone (watch.ts): the devices that read active
// on the first roster it reads, and none that was still pending there.
import type { Device } from "../wire/device";

// The devices of `roster` that read active, that are not this device, and
// whose id `acknowledged` lacks, in the roster's order. A pending device is
// not enrolled yet and a revoked one no longer is; a state this build does
// not know is not `active` either.
export function unacknowledged(roster: readonly Device[], acknowledged: ReadonlySet<string>, ownDeviceId: string): Device[] {
  return roster.filter((device) => device.state === "active" && device.device_id !== ownDeviceId && !acknowledged.has(device.device_id));
}
