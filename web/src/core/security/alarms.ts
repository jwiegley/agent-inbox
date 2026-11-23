// The alarms a device raises itself (S12.9; the design's 5.5): the audit
// chain broke, was pruned past the device's checkpoint or ends before it
// (C2.4), an answer was recorded in this device's name that it did not sign,
// or a device reads active that this browser has not acknowledged. An alarm's
// `id` names what it is about, so one finding raises one alarm however many
// syncs find it again; it stands until John acknowledges it, and is kept
// after that as the record (security/state.ts).
//
// A break and a prune past the checkpoint share the id `chain:<seq>`, as the
// native app has them. An audit that ends before the checkpoint has an id of
// its own, `rewind:<seq>`, where the native app's is `chain:<seq>` too: its
// acknowledgement alone resets the checkpoint, so a kept break of the same
// record must not pass it over, and its own record, once acknowledged, must
// not silence a later break there. No reader takes an id apart: what an
// alarm is, is its `kind`.
import * as L from "../lines";
import type { Device } from "../wire/device";
import { parseWireTime } from "../wire/time";

// What raised an alarm. A kind is kept in the store under its own word.
// - `chainBroken`: a record does not follow the last one verified, or the
//   audit was pruned past the checkpoint.
// - `chainRewound`: the audit ends before the checkpoint. Its kind is its
//   own, and so is its id, since John's acknowledgement of it, and of no
//   other alarm, resets the checkpoint (C2.4).
// - `strangerAnswer`: an answer or a message in this device's name that its
//   journal lacks.
// - `newDevice`: a device that reads active and that this browser has not
//   acknowledged (5.5).
export type AlarmKind = "chainBroken" | "chainRewound" | "strangerAnswer" | "newDevice";

export interface DeviceAlarm {
  // `chain:<seq>`, `rewind:<seq>`, `stranger:<id>` or `device:<device_id>`.
  id: string;
  kind: AlarmKind;
  // The line shown, composed once, when the alarm is raised, and kept.
  text: string;
  // When it was raised, in the wire's form.
  raised_at: string;
  // When John acknowledged it, in the wire's form; null while it stands.
  acknowledged_at: string | null;
  // The device a `newDevice` alarm is about; null for every other kind.
  device_id: string | null;
}

// An alarm of the audit chain at record `seq`, under `id`.
function chain(id: string, kind: AlarmKind, text: string, at: string): DeviceAlarm {
  return { id, kind, text, raised_at: at, acknowledged_at: null, device_id: null };
}

// The audit record at `seq` does not follow the last one verified, or does
// not link to it (C4.5).
export function chainBroken(seq: number, at: string): DeviceAlarm {
  return chain("chain:" + seq, "chainBroken", L.auditChainBroke(seq), at);
}

// The audit was pruned past `seq`, this device's checkpoint, so the records
// the prune removed after it were never checked here (C2.4). Its id and its
// kind are a break's.
export function chainPruned(seq: number, at: string): DeviceAlarm {
  return chain("chain:" + seq, "chainBroken", L.auditPrunedPastCheckpoint(seq), at);
}

// The id of the alarm of an audit that ends before the checkpoint at `seq`.
// The store composes it to know the rewind a kept head was seen under
// (state.ts), so that it takes no id apart either.
export function rewindId(seq: number): string {
  return "rewind:" + seq;
}

// The audit's head is below `seq`, this device's checkpoint, so the chain
// was rewound or replaced on hera (C2.4). Its id is its own, `rewind:<seq>`,
// so that it is raised whatever break of record `seq` is kept (the head of
// this file).
export function chainRewound(seq: number, at: string): DeviceAlarm {
  return chain(rewindId(seq), "chainRewound", L.auditEndsBeforeCheckpoint(seq), at);
}

// The audit attributes `id`, an answer's or a message's, to this device, and
// its journal lacks it. `deviceName` is this device's name, as it stands.
export function stranger(id: string, deviceName: string, at: string): DeviceAlarm {
  return { id: "stranger:" + id, kind: "strangerAnswer", text: L.strangerAnswer(deviceName), raised_at: at, acknowledged_at: null, device_id: null };
}

// `device` reads active on the roster, and this browser has not acknowledged
// it (5.5). The line names the device, its platform and the time of its
// pairing, as `dated` reads that time at `nowMs` in `timeZone`: the time
// alone on today's local day, and with its day and month before it
// otherwise. A device that carries no pairing time is dated by `nowMs`.
export function newDevice(device: Device, at: string, nowMs: number, timeZone: string): DeviceAlarm {
  const paired = device.paired_at === null ? null : parseWireTime(device.paired_at);
  const time = L.dated(paired ?? nowMs, nowMs, timeZone, false);
  return { id: "device:" + device.device_id, kind: "newDevice", text: L.newDevicePaired(device.name, device.platform, time), raised_at: at,
    acknowledged_at: null, device_id: device.device_id };
}
