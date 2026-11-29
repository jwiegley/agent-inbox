// The alarms a device raises itself (S12.9; the design's 5.5): the audit
// chain broke, was pruned past the device's checkpoint or ends before it
// (C2.4), an answer was recorded in this device's name that it did not sign,
// or a device reads active that this browser has not acknowledged. An alarm's
// `id` names what it is about, so one finding raises one alarm however many
// syncs find it again; it stands until John acknowledges it, and is kept
// after that as the record (security/state.ts). One kind takes no
// acknowledgement: an audit that ends before the checkpoint asks for a new
// pairing of the browser in its own line, and stands until the stores are
// wiped (John's J51).
//
// A break and a prune past the checkpoint share the id `chain:<seq>`, as the
// native app has them. An audit that ends before the checkpoint has an id of
// its own, `rewind:<seq>`, where the native app's is `chain:<seq>` too: it
// stands whatever is acknowledged, so a kept break of the same record must
// not pass it over, and its own record must not silence a later break
// there. No reader takes an id apart: what an alarm is, is its `kind`.
//
// A break and a prune share their kind too, so neither the id nor the kind
// says which of the two an alarm is. What tells a break is `adopt`, the
// record its check broke at, which a break's alarm alone carries: John's
// acknowledgement of that alarm makes the record the device's checkpoint
// (C2.4; his J50 of 2026-11-23), and of no other alarm.
import * as L from "../lines";
import type { Device } from "../wire/device";
import { parseWireTime } from "../wire/time";
import { isHash } from "./audit";
import type { AuditCheckpoint } from "./audit";

// What raised an alarm. A kind is kept in the store under its own word.
// - `chainBroken`: a record does not follow the last one verified, or the
//   audit was pruned past the checkpoint.
// - `chainRewound`: the audit ends before the checkpoint. Its kind is its
//   own, and so is its id, since it alone takes no acknowledgement, holds
//   every check's checkpoint and verified time while it stands, and offers
//   the way to a new pairing in an Acknowledge's place (C2.4; J51).
// - `strangerAnswer`: an answer, a message or another signed write in this
//   device's name that its journal lacks.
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
  // The record that John's acknowledgement of the alarm makes the
  // checkpoint (J50): the audit record a break was found at, its seq and
  // its hash as hera served it. null for every alarm but a break's, and
  // for a break that has no such record (`chainBroken`).
  adopt: AuditCheckpoint | null;
}

// An alarm of the audit chain, under `id`, which carries `adopt`.
function chain(id: string, kind: AlarmKind, text: string, at: string, adopt: AuditCheckpoint | null = null): DeviceAlarm {
  return { id, kind, text, raised_at: at, acknowledged_at: null, device_id: null, adopt };
}

// The audit record at `seq` does not follow the last one verified, or does
// not link to it (C4.5). `hash` is that record's own, as hera served it;
// left out where hera served no such record, a page having stopped short of
// its head before it.
//
// The alarm carries the record for John's acknowledgement to adopt where it
// has one that a chain can go on from: a seq that is a safe integer above 0,
// and a hash in C4.5's one spelling, from which the next record's link can
// be computed. Otherwise it carries none: the break reads the same, its
// acknowledgement adopts nothing, and it is raised again while it is found
// (security/state.ts).
export function chainBroken(seq: number, at: string, hash?: string): DeviceAlarm {
  const adopt = hash !== undefined && isHash(hash) && Number.isSafeInteger(seq) && seq > 0 ? { seq, hash } : null;
  return chain("chain:" + seq, "chainBroken", L.auditChainBroke(seq), at, adopt);
}

// The audit was pruned past `seq`, this device's checkpoint, so the records
// the prune removed after it were never checked here (C2.4). Its id and its
// kind are a break's, and it carries no record to adopt: its check has
// already gone on from the audit's base, and moved the checkpoint there.
export function chainPruned(seq: number, at: string): DeviceAlarm {
  return chain("chain:" + seq, "chainBroken", L.auditPrunedPastCheckpoint(seq), at);
}

// The audit's head is below `seq`, this device's checkpoint, so the chain
// was rewound or replaced on hera (C2.4). Its id is its own, `rewind:<seq>`,
// so that it is raised whatever break of record `seq` is kept (the head of
// this file), and its line carries the instruction to pair the browser
// again, which is the one way it ends (J51).
export function chainRewound(seq: number, at: string): DeviceAlarm {
  return chain("rewind:" + seq, "chainRewound", L.auditRewound(seq), at);
}

// The audit attributes `id`, an answer's, a message's or that of another
// signed write (C3.1's `write_id`), to this device, and its journal lacks
// it: one alarm and one line for the three, the lines having no other.
// `deviceName` is this device's name, as it stands.
export function stranger(id: string, deviceName: string, at: string): DeviceAlarm {
  return { id: "stranger:" + id, kind: "strangerAnswer", text: L.strangerAnswer(deviceName), raised_at: at, acknowledged_at: null, device_id: null,
    adopt: null };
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
    acknowledged_at: null, device_id: device.device_id, adopt: null };
}
