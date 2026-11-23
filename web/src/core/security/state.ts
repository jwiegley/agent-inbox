// What the store `audit` keeps of the device's three checks (the design's
// 5.5 and 7.3), each under a key of its own:
// - `checkpoint`: the last audit record the device verified (C2.4, C4.5);
// - `floor`: the audit seq at and below which no record is held to the
//   journal, written once, by the first audit page this browser checks:
//   nothing raises it afterwards and nothing lowers it;
// - `verified_at`: hera's time on the last sync whose audit the device
//   verified to its head, in milliseconds since the epoch;
// - `acknowledged`: the ids of the devices this browser does not alarm on,
//   seeded once from the devices that read active on the first roster it
//   reads and joined by each device whose alarm John acknowledges;
// - `alarm:<id>`: one device alarm, standing or acknowledged.
//
// What one sync's checks come to is written in one transaction (`commit`),
// and so is an acknowledgement: the checkpoint never moves without the alarm
// its page raised, and no alarm is acknowledged without what follows from
// it. The store is every tab's of the browser (7.8), so what one tab keeps
// the others find at their next read, and no tab's commit takes back what
// another kept: a commit moves the checkpoint only forward and the verified
// time only later. A checkpoint goes back at the acknowledgement of a
// rewind, which deletes it, and at the stores' wipe, and nowhere else
// (C2.4). A record that no call here wrote reads as none kept.
//
// THE FLOOR IS WRITTEN ONCE, and a rewind's acknowledgement does not move
// it: the reference's rule (the fix wave's X2, which raised the floor there,
// is withdrawn; the residual round's E11). The acknowledgement deletes the
// checkpoint and does nothing else to the store's other keys, so the next
// sync verifies the audit from its base and holds to the journal every
// record above the floor in this device's name. What it costs: the journal
// lets go of a row after 30 days (journal.ts), so after a rewind's
// acknowledgement this browser's own answers older than that read as
// strangers, one alarm each, FALSE and loud. That is accepted over a floor
// raised at the acknowledgement: every rule tried that raised it left an
// order in which a record written after a restore of hera's audit, in this
// device's name and above the floor the first page wrote, was never held to
// the journal. The two ways out of the false alarms are beside
// `acknowledge`: a new pairing of the browser, and, for the future, the
// journal's rows kept for as long as hera keeps the audit.
//
// WHAT THE RULE LEAVES UNCHECKED. False alarms are not its only cost: three
// orders stay SILENT under it. They come of the rule as built, which is the
// reference's, were measured by the residual round's last re-review (its
// probes Q1, N8, O14 and Q2) and are not mended in W5 (the round's E12; they
// are put to John).
// (a) A record AT OR BELOW THE FLOOR is held to nothing, whenever it was
//     written. So where hera's audit is restored to a head below this
//     browser's floor (a backup older than the browser's first checked
//     page), the records hera then writes anew at or below the floor are
//     verified and never held to the journal: one of them in this device's
//     name, which it never signed, raises no alarm, then or later
//     (aRecordAtOrBelowTheFloorIsHeldToNothingAfterARestoreBelowTheFloor of
//     watch.test.ts states it as built). The way out is a new pairing of the
//     browser after any restore of hera's audit.
// (b) A rewind found again under the checkpoint seq of a rewind whose alarm
//     is kept acknowledged is passed over by `commit`, its id being kept,
//     for the 30 days that record is kept: no alarm stands, nothing on
//     screen says so, and the checks have stopped. It comes where a page
//     served before the restore puts the checkpoint back at that seq after
//     the acknowledgement, and where the audit regrows to exactly that seq,
//     is verified and is restored again. It goes with the break's question
//     for John (the fix wave's X3).
// (c) Two windows at the browser's first checked page each read no floor
//     and each give their page's head as one, and `commit` keeps the first
//     put. Where the lower head is the one kept, a record between the two
//     heads lies above the floor, is verified by the other window, which
//     held none of its page, and is never held to the journal.
import { committed, requested } from "../store/db";
import { parseWireTime } from "../wire/time";
import type { DeviceAlarm } from "./alarms";
import { START } from "./audit";
import type { AuditCheckpoint } from "./audit";

// How long an alarm is kept after John acknowledged it: 30 days.
export const ALARM_KEPT_MS = 30 * 86_400_000;

// What one write keeps. `checkpoint` is kept where the store holds none or
// one of a lower seq, and `verifiedAtMs` where it holds none or an earlier
// time; `floor` and `seedAcknowledged` are kept only where the store holds
// none; each alarm of `raise` is kept unless one of its id is.
export interface StateWrite {
  checkpoint?: AuditCheckpoint;
  floor?: number;
  verifiedAtMs?: number;
  seedAcknowledged?: readonly string[];
  raise: readonly DeviceAlarm[];
}

const STORE = "audit";
const CHECKPOINT = "checkpoint";
const FLOOR = "floor";
const VERIFIED_AT = "verified_at";
const ACKNOWLEDGED = "acknowledged";
const ALARM = "alarm:";
// A key `rewound_head`, which a profile may keep from the fix wave's builds, is ignored and left (W5 was not live).

// The checkpoint a record of the store is, or null for no record and for one that no call here wrote.
function checkpointOf(kept: unknown): AuditCheckpoint | null {
  if (typeof kept !== "object" || kept === null || !("seq" in kept) || !("hash" in kept)) return null;
  const { seq, hash } = kept;
  if (typeof seq !== "number" || !Number.isSafeInteger(seq) || seq < 0 || typeof hash !== "string") return null;
  return { seq, hash };
}

// The number a record is, or null for no record and for anything else.
function numberOf(kept: unknown): number | null {
  return typeof kept === "number" && Number.isFinite(kept) ? kept : null;
}

// The ids a record lists, or null for no record and for anything but a list of texts.
function idsOf(kept: unknown): string[] | null {
  if (!Array.isArray(kept)) return null;
  const list: readonly unknown[] = kept;
  return list.every((one): one is string => typeof one === "string") ? [...list] : null;
}

// The alarm a record is, or null for no record and for one that no call here wrote.
function alarmOf(kept: unknown): DeviceAlarm | null {
  if (typeof kept !== "object" || kept === null) return null;
  if (!("id" in kept) || !("kind" in kept) || !("text" in kept) || !("raised_at" in kept) || !("acknowledged_at" in kept) || !("device_id" in kept)) return null;
  const { id, kind, text, raised_at, acknowledged_at, device_id } = kept;
  if (typeof id !== "string" || typeof text !== "string" || typeof raised_at !== "string") return null;
  if (kind !== "chainBroken" && kind !== "chainRewound" && kind !== "strangerAnswer" && kind !== "newDevice") return null;
  if (acknowledged_at !== null && typeof acknowledged_at !== "string") return null;
  if (device_id !== null && typeof device_id !== "string") return null;
  return { id, kind, text, raised_at, acknowledged_at, device_id };
}

// Earliest raised first, then by id. A time in the wire's form has one
// width, so two of them stand in the order of their moments as texts.
function earlierFirst(a: DeviceAlarm, b: DeviceAlarm): number {
  if (a.raised_at !== b.raised_at) return a.raised_at < b.raised_at ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

// Asks `store` for every record it keeps and hands them to `then` under
// their keys, inside the second read's own event, while the transaction is
// surely still active: `then` may ask the store for its writes.
function whole(store: IDBObjectStore, then: (kept: Map<IDBValidKey, unknown>) => void): void {
  const keys = store.getAllKeys();
  const values = store.getAll();
  // Both lists are in the keys' order, and the second read's event comes after the first's.
  values.addEventListener("success", () => {
    const records: readonly unknown[] = values.result;
    then(new Map(keys.result.map((key, index) => [key, records[index]])));
  });
}

export class SecurityState {
  readonly #db: IDBDatabase;

  constructor(db: IDBDatabase) {
    this.#db = db;
  }

  // The last audit record the device verified; START while none is kept.
  async checkpoint(): Promise<AuditCheckpoint> {
    return checkpointOf(await this.#kept(CHECKPOINT)) ?? START;
  }

  // The audit seq at and below which no record is held to the journal; null while none is kept.
  async floor(): Promise<number | null> {
    return numberOf(await this.#kept(FLOOR));
  }

  // Hera's time on the last sync whose audit the device verified to its head; null before the first.
  async verifiedAtMs(): Promise<number | null> {
    return numberOf(await this.#kept(VERIFIED_AT));
  }

  // The ids of the devices this browser does not alarm on; null until a first roster seeded them.
  async acknowledged(): Promise<Set<string> | null> {
    const ids = idsOf(await this.#kept(ACKNOWLEDGED));
    return ids === null ? null : new Set(ids);
  }

  // The alarms John has not acknowledged, earliest raised first, then by id.
  async standing(): Promise<DeviceAlarm[]> {
    const tx = this.#db.transaction(STORE);
    let found: DeviceAlarm[] = [];
    whole(tx.objectStore(STORE), (kept) => {
      const alarms = [...kept].map(([key, record]) => (typeof key === "string" && key.startsWith(ALARM) ? alarmOf(record) : null));
      found = alarms.filter((alarm) => alarm !== null).filter((alarm) => alarm.acknowledged_at === null).sort(earlierFirst);
    });
    await committed(tx);
    return found;
  }

  // Keeps `write` in one transaction, all of it or, when the transaction
  // fails, nothing: it then rejects with what failed it. `checkpoint` is put
  // only where the store holds none or one of a lower seq, and `verifiedAtMs`
  // only where it holds none or an earlier time: a tab whose check began
  // before another tab's commit and ends after it (7.8) moves neither back,
  // and a checkpoint of the kept one's own seq leaves the kept record, hash
  // and all. `floor` and `seedAcknowledged` are put only where the store
  // holds none, so each is written once: no commit moves the floor, and no
  // acknowledgement does (`acknowledge`).
  //
  // An alarm whose id is already kept, standing or acknowledged, is passed
  // over: one finding is one alarm however many syncs, or tabs, find it
  // again. It resolves with the alarms newly kept, in the order given.
  async commit(write: StateWrite): Promise<DeviceAlarm[]> {
    const tx = this.#db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const done = committed(tx);
    const raised: DeviceAlarm[] = [];
    const thrown: unknown[] = [];
    whole(store, (kept) => {
      // A value the database cannot keep is refused as the write is asked
      // for, here and not in an event of the transaction's: so the
      // transaction is ended here, with whatever of the write went before.
      try {
        const checkpoint = checkpointOf(kept.get(CHECKPOINT));
        if (write.checkpoint !== undefined && (checkpoint === null || write.checkpoint.seq > checkpoint.seq)) {
          store.put({ seq: write.checkpoint.seq, hash: write.checkpoint.hash }, CHECKPOINT);
        }
        const verifiedAtMs = numberOf(kept.get(VERIFIED_AT));
        if (write.verifiedAtMs !== undefined && (verifiedAtMs === null || write.verifiedAtMs > verifiedAtMs)) store.put(write.verifiedAtMs, VERIFIED_AT);
        if (write.floor !== undefined && numberOf(kept.get(FLOOR)) === null) store.put(write.floor, FLOOR);
        if (write.seedAcknowledged !== undefined && idsOf(kept.get(ACKNOWLEDGED)) === null) store.put([...new Set(write.seedAcknowledged)], ACKNOWLEDGED);
        const taken = new Set<string>();
        for (const alarm of write.raise) {
          if (taken.has(alarm.id) || alarmOf(kept.get(ALARM + alarm.id)) !== null) continue;
          const { id, kind, text, raised_at, acknowledged_at, device_id } = alarm;
          store.put({ id, kind, text, raised_at, acknowledged_at, device_id }, ALARM + id);
          taken.add(id);
          raised.push(alarm);
        }
      } catch (error) {
        thrown.push(error);
        tx.abort();
      }
    });
    try {
      await done;
    } catch (error) {
      throw thrown.length > 0 ? thrown[0] : error;
    }
    return raised;
  }

  // Marks the alarm `id` acknowledged at `at`, in one transaction, and
  // resolves true. With it, for an audit that ends before the checkpoint
  // (`chainRewound`), the checkpoint is deleted, so that the next sync
  // verifies from the audit's base (C2.4); and for a new device, its id joins
  // the acknowledged devices, so that no later roster raises it again. The
  // alarm stays, as the record.
  //
  // A REWIND'S ACKNOWLEDGEMENT deletes the checkpoint and does nothing else
  // to the store's other keys: THE FLOOR STAYS where the first page this
  // browser checked wrote it. So the verification from the base holds to the
  // journal again every record above the floor in this device's name, John's
  // own old answers and whatever hera recorded in its name above the floor
  // after a restore alike: no seq above the floor is exempt, and every seq
  // at or below it is, as before the acknowledgement.
  //
  // WHAT IT COSTS. The journal has let go of the rows of the answers older
  // than its 30 days that lay before a verified audit (journal.ts). After a
  // rewind's acknowledgement each of them that the audit still holds above
  // the floor, this browser's own answer, reads as a stranger's: one alarm
  // each, FALSE and loud
  // (afterARewindIsAcknowledgedThisBrowsersAnswersOlderThanTheJournalReadAsStrangers
  // of watch.test.ts states it as built). The coordinator's ruling takes a
  // loud false alarm after a restore of hera's audit over a floor raised at
  // the acknowledgement: the floor was raised there for a time (the fix
  // wave's X2), and each form of that rule left an order in which a record
  // written after a restore, above the floor the first page wrote, was never
  // held to the journal (the four cases after that test, each at a floor of
  // 0).
  //
  // WHAT IT LEAVES UNCHECKED (the head of this file, (a) to (c); none is
  // mended in W5). The false alarms are not the only cost. (a) The floor
  // that stays is itself above a restore to a head below it: the records
  // hera writes anew at or below the floor after such a restore are held to
  // nothing, and a stranger's among them is never raised, by the
  // verification from the base or by any sync after it
  // (aRecordAtOrBelowTheFloorIsHeldToNothingAfterARestoreBelowTheFloor of
  // watch.test.ts). (b) The alarm stays as the record for 30 days, and
  // `commit` passes over an alarm whose id is kept: a rewind found again
  // under this alarm's checkpoint seq in that time raises nothing, with no
  // alarm standing and the checks stopped. (c) is the first page's, two
  // windows' floors, and no acknowledgement's.
  //
  // THE WAYS OUT. Of the false alarms, two. A new pairing of the browser:
  // its stores are wiped and its floor begins at the audit's head as it then
  // stands. And, for the future, keeping the journal's rows for as long as
  // hera keeps the audit, so that the verification from the base finds every
  // row: John's decision, parked for W7 as `the journal kept for the audit's
  // year`. Of (a), one: a new pairing of the browser after any restore of
  // hera's audit. Of (b), none is built: it waits on John's word on the
  // break (X3).
  //
  // An alarm that is not kept, or is acknowledged already, resolves false
  // and changes nothing.
  async acknowledge(id: string, at: string): Promise<boolean> {
    const tx = this.#db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    let acknowledged = false;
    whole(store, (kept) => {
      const alarm = alarmOf(kept.get(ALARM + id));
      if (alarm === null || alarm.acknowledged_at !== null) return;
      store.put({ ...alarm, acknowledged_at: at }, ALARM + id);
      if (alarm.kind === "chainRewound") store.delete(CHECKPOINT);
      if (alarm.kind === "newDevice" && alarm.device_id !== null) {
        // Where no roster seeded the set it begins with this device alone,
        // and every other device still raises its alarm.
        const ids = idsOf(kept.get(ACKNOWLEDGED)) ?? [];
        if (!ids.includes(alarm.device_id)) store.put([...ids, alarm.device_id], ACKNOWLEDGED);
      }
      acknowledged = true;
    });
    await committed(tx);
    return acknowledged;
  }

  // Deletes the alarms John acknowledged more than ALARM_KEPT_MS before
  // `nowMs`. An alarm that stands is never deleted, however old.
  async prune(nowMs: number): Promise<void> {
    const tx = this.#db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    whole(store, (kept) => {
      for (const [key, record] of kept) {
        const alarm = typeof key === "string" && key.startsWith(ALARM) ? alarmOf(record) : null;
        const acknowledgedMs = alarm === null || alarm.acknowledged_at === null ? null : parseWireTime(alarm.acknowledged_at);
        // Written as what must hold for an alarm to go, so that a time that cannot be read takes none.
        if (acknowledgedMs !== null && nowMs - acknowledgedMs > ALARM_KEPT_MS) store.delete(key);
      }
    });
    await committed(tx);
  }

  // What the store keeps under `key`; undefined for nothing.
  async #kept(key: string): Promise<unknown> {
    return requested(this.#db.transaction(STORE).objectStore(STORE).get(key));
  }
}
