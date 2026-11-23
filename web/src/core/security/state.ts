// What the store `audit` keeps of the device's three checks (the design's
// 5.5 and 7.3), each under a key of its own:
// - `checkpoint`: the last audit record the device verified (C2.4, C4.5);
// - `floor`: the audit seq at and below which no record is held to the
//   journal, written once by the first audit page this browser checks and
//   raised only by the acknowledgement of a rewind;
// - `rewound_head`: the lowest `audit.head` this browser was served under
//   one rewind, an audit that ends before the checkpoint, kept as `{ seq,
//   head }` with the seq of that checkpoint, which names the rewind and its
//   alarm, and deleted at that alarm's acknowledgement, which raises the
//   floor to it;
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
import { committed, requested } from "../store/db";
import { parseWireTime } from "../wire/time";
import { rewindId } from "./alarms";
import type { DeviceAlarm } from "./alarms";
import { START } from "./audit";
import type { AuditCheckpoint } from "./audit";

// How long an alarm is kept after John acknowledged it: 30 days.
export const ALARM_KEPT_MS = 30 * 86_400_000;

// What one write keeps. `checkpoint` is kept where the store holds none or
// one of a lower seq, and `verifiedAtMs` where it holds none or an earlier
// time; `floor` and `seedAcknowledged` are kept only where the store holds
// none; `rewoundHead`, the head of an audit that ends before the checkpoint,
// is kept where the store holds none, one of another rewind (another `seq`)
// or a higher one of the same rewind; each alarm of `raise` is kept unless
// one of its id is.
export interface StateWrite {
  checkpoint?: AuditCheckpoint;
  floor?: number;
  verifiedAtMs?: number;
  rewoundHead?: RewoundHead;
  seedAcknowledged?: readonly string[];
  raise: readonly DeviceAlarm[];
}

// The head of an audit that ends before the checkpoint, with the rewind it
// was seen under: `seq`, the seq of the checkpoint the audit ended before,
// which the alarm `rewind:<seq>` is named for, and `head`, the `audit.head`
// served.
export interface RewoundHead {
  seq: number;
  head: number;
}

const STORE = "audit";
const CHECKPOINT = "checkpoint";
const FLOOR = "floor";
const VERIFIED_AT = "verified_at";
const REWOUND_HEAD = "rewound_head";
const ACKNOWLEDGED = "acknowledged";
const ALARM = "alarm:";

// The checkpoint a record of the store is, or null for no record and for one that no call here wrote.
function checkpointOf(kept: unknown): AuditCheckpoint | null {
  if (typeof kept !== "object" || kept === null || !("seq" in kept) || !("hash" in kept)) return null;
  const { seq, hash } = kept;
  if (typeof seq !== "number" || !Number.isSafeInteger(seq) || seq < 0 || typeof hash !== "string") return null;
  return { seq, hash };
}

// The rewound head a record of the store is, or null for no record and for
// one that no call here wrote. The fix wave kept the head as a plain number,
// with no seq: such a record reads as none, and the next rewind's commit
// writes over it (W5 was not live under that form).
function rewoundHeadOf(kept: unknown): RewoundHead | null {
  if (typeof kept !== "object" || kept === null || !("seq" in kept) || !("head" in kept)) return null;
  const { seq, head } = kept;
  if (typeof seq !== "number" || !Number.isSafeInteger(seq) || seq < 0 || typeof head !== "number" || !Number.isSafeInteger(head) || head < 0) return null;
  return { seq, head };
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
  // holds none, so each is written once by a commit: the floor is raised
  // only by `acknowledge`. `rewoundHead` is put where the store holds none,
  // and where it holds one of the same rewind (the same `seq`) only if the
  // given head is the lower, so the lowest head seen under a rewind is the
  // one kept, whichever sync or tab saw it. A kept head of another rewind is
  // replaced, never compared: a tab whose check read the checkpoint before
  // the rewind's acknowledgement and commits after it writes that rewind's
  // head back under no standing alarm, and a head so left would else hold a
  // later rewind's floor down (the residual round's E2). An alarm whose id
  // is already kept, standing or acknowledged, is passed over: one finding
  // is one alarm however many syncs, or tabs, find it again. It resolves
  // with the alarms newly kept, in the order given.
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
        const rewound = rewoundHeadOf(kept.get(REWOUND_HEAD));
        if (write.rewoundHead !== undefined && (rewound === null || rewound.seq !== write.rewoundHead.seq || write.rewoundHead.head < rewound.head)) {
          store.put({ seq: write.rewoundHead.seq, head: write.rewoundHead.head }, REWOUND_HEAD);
        }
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
  // verifies from the audit's base (C2.4), and the floor is raised (below);
  // and for a new device, its id joins the acknowledged devices, so that no
  // later roster raises it again. The alarm stays, as the record. A break's
  // or a prune's acknowledgement moves neither the checkpoint nor the floor.
  //
  // The floor at a rewind's acknowledgement. The verification from the base
  // serves again every record this browser verified before, and the journal
  // has let go of the rows of answers older than 30 days that lay before a
  // verified audit (journal.ts): held to it again, each such answer of
  // John's own would raise a stranger's alarm. So the floor is raised to the
  // lowest audit head this browser was served under the alarm
  // (`rewound_head`), never above the seq of the checkpoint being deleted and
  // never below the floor kept, and that head's record goes with the
  // checkpoint. Never to the checkpoint's own seq: after a restore to a head
  // below it, hera's next records take the seqs between the two, and those
  // must be held to the journal as any other. Where no head is kept, no
  // checkpoint or no floor, the floor stays as it is. The head is used, and
  // deleted, only where its `seq` is the acknowledged alarm's, which is told
  // by the id a rewind at that seq has: a head another rewind left is not
  // this alarm's, moves no floor, and stays for the next commit to replace.
  //
  // THE RESIDUAL. The browser keeps one hash, the checkpoint's, so after the
  // acknowledgement it cannot tell which records at or below that head it
  // verified before. A record in this device's name at or below the lowest
  // head seen is not held to the journal again: neither one forged at or
  // below it on a chain that was replaced on hera and not merely restored,
  // nor one written between hera's restore and this browser's first sync
  // after it. Both lie under the alarm John has just read. Keeping the
  // journal's rows for the audit's year would leave no residual; it changes
  // the journal's retention (S12.9), which is John's to decide.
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
      if (alarm.kind === "chainRewound") {
        const rewound = rewoundHeadOf(kept.get(REWOUND_HEAD));
        const checkpoint = checkpointOf(kept.get(CHECKPOINT));
        const floor = numberOf(kept.get(FLOOR));
        const own = rewound !== null && rewindId(rewound.seq) === alarm.id ? rewound : null;
        if (own !== null && checkpoint !== null && floor !== null) {
          const to = Math.min(own.head, checkpoint.seq);
          if (to > floor) store.put(to, FLOOR);
        }
        store.delete(CHECKPOINT);
        if (own !== null) store.delete(REWOUND_HEAD);
      }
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
