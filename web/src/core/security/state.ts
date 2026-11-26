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
// time only later. A record that no call here wrote reads as none kept.
//
// A CHECKPOINT GOES BACK AT THE STORES' WIPE AND NOWHERE ELSE (C2.4; John's
// J51 of 2026-11-23). An audit that ends before the checkpoint, hera's audit
// having been rewound or restored, raises an alarm that takes no
// acknowledgement (`acknowledge`): it stands until a new pairing of the
// browser, or a revocation, wipes this store with the others (store/db.ts).
// Meanwhile nothing is verified: while that alarm stands no commit puts a
// checkpoint or a verified time, whatever page a check was served (`commit`),
// so the alarm is the one sign that the checks have stopped, and it stays
// for as long as they have. The floor is written once, by the first page
// this browser checks, and nothing moves it. A new pairing begins the
// browser's checks at the restored audit's head, as any pairing begins
// them; what it cannot do is vouch for the records written in the old
// pairing's name before it.
//
// WHAT THE RULE LEAVES UNCHECKED. One order stays SILENT under it, the
// residual round's (c); it is John's Q6, and is not mended.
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
// time, and neither while the store keeps a rewound audit's alarm; `floor`
// and `seedAcknowledged` are kept only where the store holds none; each
// alarm of `raise` is kept unless one of its id is.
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

// Whether the records `kept` of the store hold a rewound audit's alarm that
// stands: one of the kind `chainRewound` that is not acknowledged. None is
// acknowledged by this build (`acknowledge`); a record that reads so is one
// an earlier build wrote, and holds nothing.
function rewindStands(kept: ReadonlyMap<IDBValidKey, unknown>): boolean {
  for (const [key, record] of kept) {
    const alarm = typeof key === "string" && key.startsWith(ALARM) ? alarmOf(record) : null;
    if (alarm !== null && alarm.kind === "chainRewound" && alarm.acknowledged_at === null) return true;
  }
  return false;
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
  // UNDER A STANDING REWIND NEITHER IS PUT (J51). Where the store, as this
  // transaction reads it, keeps an alarm of the kind `chainRewound` that is
  // not acknowledged, `checkpoint` and `verifiedAtMs` are passed over,
  // whatever page they came of: one hera served before its audit was
  // restored, or an audit regrown past the checkpoint, links on and is still
  // not written as verified. The rule is here, in the commit's own
  // transaction, because the store is every tab's: a second window's check
  // that read the checkpoint before the first window's commit raised the
  // rewind is held by it too. The floor, the seed and the alarms of `raise`
  // are written as ever. A rewind that this very write raises does not hold
  // the write's own checkpoint; the watch never gives both.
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
        if (!rewindStands(kept)) {
          const checkpoint = checkpointOf(kept.get(CHECKPOINT));
          if (write.checkpoint !== undefined && (checkpoint === null || write.checkpoint.seq > checkpoint.seq)) {
            store.put({ seq: write.checkpoint.seq, hash: write.checkpoint.hash }, CHECKPOINT);
          }
          const verifiedAtMs = numberOf(kept.get(VERIFIED_AT));
          if (write.verifiedAtMs !== undefined && (verifiedAtMs === null || write.verifiedAtMs > verifiedAtMs)) store.put(write.verifiedAtMs, VERIFIED_AT);
        }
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
  // resolves true. With it, for a new device, its id joins the acknowledged
  // devices, so that no later roster raises it again. The alarm stays, as
  // the record. No acknowledgement moves the checkpoint or the floor.
  //
  // A REWOUND AUDIT'S ALARM IS NOT ACKNOWLEDGED (`chainRewound`; J51): the
  // call resolves false and writes nothing, the alarm stands, and the
  // checkpoint is where it was. What ends that alarm is the stores' wipe at
  // a new pairing, which the alarm's own line asks for (the head of this
  // file).
  //
  // An alarm that is not kept, or is acknowledged already, resolves false
  // and changes nothing.
  async acknowledge(id: string, at: string): Promise<boolean> {
    const tx = this.#db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    let acknowledged = false;
    whole(store, (kept) => {
      const alarm = alarmOf(kept.get(ALARM + id));
      if (alarm === null || alarm.acknowledged_at !== null || alarm.kind === "chainRewound") return;
      store.put({ ...alarm, acknowledged_at: at }, ALARM + id);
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
