// The answer journal (S12.9; the design's 5.5): the ids this device signed
// under, an answer's `answer_id`, a message's `message_id` and, since John's
// decision J54, the `write_id` of every other write it signs (C0.5, C3.1),
// and the check each sync's audit records are held to. The gateway
// attributes every answer, message and other signed write it records to a
// device; one attributed to this device whose id the journal lacks is a
// stranger, a write in the device's name that it did not send, which is how
// the use of a copied key shows (5.1).
//
// An id vouches for a record only as what it was signed as (C2.4). A sync
// serves a device the ids of its own records, so whoever holds its key reads
// them there, and every one of them is an id this journal keeps. hera
// refuses a write under a `write_id` that a record names already (C3.1),
// and takes a request under an answer's or a message's id only as what the
// first record of that id names, a refused one's among them (C3.1, "The
// first record binds"; W7's Task 50): a try under such an id is refused and
// recorded, under an id this journal holds, and raises nothing here. What
// is left to this check is an id of the other kind: an answer's or a
// message's sent as a write's, and a write's sent as an answer's or a
// message's. So a record's `write_id` is held to a row signed as a write's
// alone, and its `answer_id` and `message_id` to a row signed as anything
// else (`strangers`).
//
// A row is the record `{ kind, at }` under its id in the store `journal`
// (7.3): what the id was signed as, and the time of its latest signing, in
// milliseconds since the epoch. The client writes a row before it signs the
// request that carries the id (net/client.ts), so the row is there before
// hera can record the id, in whichever tab the audit is next read (7.8).
//
// Every failure of the database here is a JournalError, whatever the
// database threw or rejected with: the client sends nothing after one, and
// no stranger is judged from a journal that could not be read.
import { committed, requested } from "../store/db";
import type { AuditSummary } from "../wire/sync";

// What an id was signed as. Send again's id becomes the new message's id, and
// is a message's (C3.4). A write's is the id of a signed write that is no
// answer and no message: a mark, an undo, a steward's call, an approval, a
// change of the push subscription, a chat opened without a hold (C3.1).
export type JournalKind = "answer" | "message" | "write";

// The journal could not be read or written: `cause` is what the database
// threw or rejected with. The message holds no id and nothing hera sent.
export class JournalError extends Error {
  constructor(cause: unknown) {
    super("the journal could not be read or written", { cause });
    this.name = "JournalError";
  }
}

// How old a row must be, counted from its latest signing, before it may go: more than 30 days.
export const JOURNAL_MAX_AGE_MS = 30 * 86_400_000;

// How long before the verified audit a row must have been signed to go: more
// than 600 s. An answer signed while a sync was on its way can land in the
// audit after the page that sync verified, so the floor stands back from it.
export const JOURNAL_SLACK_MS = 600_000;

const STORE = "journal";

interface Row { kind: JournalKind; at: number }

// The row a record of the store is, or null for no record and for one that
// no call here wrote: a kind of the three, and a time that is a finite number.
function rowOf(kept: unknown): Row | null {
  if (typeof kept !== "object" || kept === null || !("kind" in kept) || !("at" in kept)) return null;
  const { kind, at } = kept;
  if ((kind !== "answer" && kind !== "message" && kind !== "write") || typeof at !== "number" || !Number.isFinite(at)) return null;
  return { kind, at };
}

// What `work` comes to; whatever it throws or rejects with, as a JournalError.
async function journalled<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw new JournalError(error);
  }
}

export class Journal {
  readonly #db: IDBDatabase;

  constructor(db: IDBDatabase) {
    this.#db = db;
  }

  // Records that the device signs `id` as `kind` at `at`. It resolves only
  // once the row is kept, which is when its transaction has completed, and
  // rejects when it is not: a request of a transaction may succeed and the
  // transaction still abort, as when the storage has no room, and then
  // nothing was written.
  //
  // Recording an id again is no error, since an answer is sent again under
  // its id, from the outbox or after a refusal: the row keeps its first kind,
  // and its time becomes the later of the two, so that it stays until a sync
  // has checked the audit past the latest signing.
  //
  // The transaction asks strict durability, this write alone of the page's:
  // the request is signed on its `complete` (net/client.ts), and at a
  // browser's default, relaxed in Chromium, `complete` may come before the
  // row is on disk. A crash of the machine after such a commit would lose
  // the row of an answer that left, which hera records and the next sync
  // then reads as a stranger's.
  record(id: string, kind: JournalKind, at: number): Promise<void> {
    return journalled(async () => {
      const store = this.#db.transaction(STORE, "readwrite", { durability: "strict" }).objectStore(STORE);
      const read = store.get(id);
      // The write is asked for inside the read's own event, while the transaction is surely still active.
      read.addEventListener("success", () => {
        const first = rowOf(read.result);
        const row: Row = first === null ? { kind, at } : { kind: first.kind, at: Math.max(first.at, at) };
        store.put(row, id);
      });
      await committed(store.transaction);
    });
  }

  // Whether `id` was recorded. Ids are compared as written: one in another case is another id.
  contains(id: string): Promise<boolean> {
    return journalled(async () => (await requested(this.#db.transaction(STORE).objectStore(STORE).getKey(id))) !== undefined);
  }

  // Those of `ids` that were recorded, in the order asked, from one read of
  // the store: what a page of audit records is checked against. Ids are
  // compared as written.
  holding(ids: readonly string[]): Promise<Set<string>> {
    return journalled(async () => {
      const kept = new Set(await requested(this.#db.transaction(STORE).objectStore(STORE).getAllKeys()));
      return new Set(ids.filter((id) => kept.has(id)));
    });
  }

  // Those of `ids` whose row says the id was signed as a write's (C3.1's
  // `write_id`), in the order asked, from one read of the store: what a
  // record is held to beside `holding`, since an id vouches only as what it
  // was signed as (`strangers`). A row that no call here wrote says nothing
  // of what was signed, and is no write's. Ids are compared as written.
  writes(ids: readonly string[]): Promise<Set<string>> {
    return journalled(async () => {
      const store = this.#db.transaction(STORE).objectStore(STORE);
      // Every read is asked for at once, in the one transaction, and then waited for.
      const rows = await Promise.all(ids.map((id) => requested(store.get(id))));
      return new Set(ids.filter((_, index) => rowOf(rows[index])?.kind === "write"));
    });
  }

  // Deletes every row that is more than JOURNAL_MAX_AGE_MS old at `nowMs`
  // and was signed more than JOURNAL_SLACK_MS before `verifiedAuditAtMs`,
  // hera's time on the last sync page whose audit the device verified to its
  // head; both are counted from the row's latest signing. It resolves, once
  // the deletions are kept, with how many rows went.
  //
  // With no verified time nothing goes, and nothing is asked of the store:
  // until a sync has checked the audit past a row's signing, its id may still
  // come in a record attributed to the device, and must then be found. So
  // the floor is never the device's own clock. A record that no call here
  // wrote is left.
  prune(nowMs: number, verifiedAuditAtMs: number | null): Promise<number> {
    if (verifiedAuditAtMs === null) return Promise.resolve(0);
    const floor = verifiedAuditAtMs - JOURNAL_SLACK_MS;
    return journalled(async () => {
      const store = this.#db.transaction(STORE, "readwrite").objectStore(STORE);
      const keys = store.getAllKeys();
      const values = store.getAll();
      let gone = 0;
      // Both lists are in the keys' order, and the second read's event comes after the first's.
      values.addEventListener("success", () => {
        const records: unknown[] = values.result;
        keys.result.forEach((key, index) => {
          const row = rowOf(records[index]);
          // Written as what must hold for a row to go, so that a time that is no number takes none.
          if (row === null || !(nowMs - row.at > JOURNAL_MAX_AGE_MS && row.at < floor)) return;
          store.delete(key);
          gone += 1;
        });
      });
      await committed(store.transaction);
      return gone;
    });
  }
}

// The answers, the messages and the other signed writes recorded in this
// device's name that it did not sign (S12.9; C2.4): the records of `records`,
// one sync's `audit.records`, in their order, whose `device_id` is
// `ownDeviceId`, whose `seq` is above `floorSeq`, and of whose `answer_id`,
// `message_id` and `write_id` one is an id that the journal does not vouch
// for. `held` is the journal's answer for the ids the records name
// (`holding`), and `writes` those of them it keeps as a write's (`writes`);
// left out, it keeps none as a write's. `id` is the first id not vouched
// for, the answer's before the message's and the message's before the
// write's.
//
// An id vouches only as what it was signed as (the head of this file): a
// record's `write_id` wants a row signed as a write's, and its `answer_id`
// and `message_id` a row that is no write's. An answer's and a message's are
// not told apart: they share one id space (C3.1), and hera records a reply's
// and a held chat's hold with its message's id as the hold's `answer_id`.
//
// A record that names none of the three, a pairing for one, and what hera
// records by itself of a hold's end, has nothing to check.
// One attributed to any other device is never a stranger here, an answer
// from a notification among them, which the gateway records under the pseudo
// device `ha` and never under an enrolled device (C7.7).
// The ids of a device's own making that an audit record names, in the order
// they are judged: its answer's, its message's, and its write's. What the
// journal is asked for (security/watch.ts), and what `strangers` holds to it.
export function auditIds(record: AuditSummary): string[] {
  return [record.answer_id, record.message_id, record.write_id].filter((one) => one !== null);
}

export function strangers(
  records: readonly AuditSummary[],
  ownDeviceId: string,
  held: ReadonlySet<string>,
  floorSeq: number,
  writes: ReadonlySet<string> = new Set<string>(),
): { record: AuditSummary; id: string }[] {
  const found: { record: AuditSummary; id: string }[] = [];
  for (const record of records) {
    if (record.device_id !== ownDeviceId || record.seq <= floorSeq) continue;
    // Each id with whether the record names it as a write's, in the order they are judged (`auditIds`).
    for (const [id, asWrite] of [[record.answer_id, false], [record.message_id, false], [record.write_id, true]] as const) {
      if (id === null || (asWrite ? writes.has(id) : held.has(id) && !writes.has(id))) continue;
      found.push({ record, id });
      break;
    }
  }
  return found;
}
