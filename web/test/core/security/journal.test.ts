// The answer journal (the design's 5.5; S12.9): the ids this device signed,
// each the record `{ kind, at }` under its id in the store `journal`, and the
// answers and messages recorded in the device's name that the journal lacks.
// A test in a block named for a Swift file is that file's test translated;
// the others are this client's own. Every test has a database of its own.
import { IDBFactory } from "fake-indexeddb";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { JOURNAL_MAX_AGE_MS, JOURNAL_SLACK_MS, Journal, JournalError, strangers } from "../../../src/core/security/journal";
import { committed, openDb, requested } from "../../../src/core/store/db";
import type { AuditSummary } from "../../../src/core/wire/sync";
import { T0 } from "../../support/keys";
import { chain } from "../../support/security";

const DAY = 86_400_000;

// Two ids of the tests' own.
const A = "3f2b8c1e-7a4d-4e9b-8c6f-2d1a0b9e8f7c";
const B = "b7d4e2a1-9c3f-4a6e-8b5d-0e1f2a3c4d5e";

// The devices and the ids of AuditContractTests.swift.
const OWN = "7c1e2b9a40d3";
const OTHER = "0123456789ab";
const ANSWERED = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10";
const SENT = "1a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d";
const RESENT = "9f8e7d6c-5b4a-4c3d-9e2f-1a0b9c8d7e6f";
const UNKNOWN = "aaaaaaaa-3c1d-4b8e-9a77-5d2c8e1f6b10";

let db: IDBDatabase;
let journal: Journal;

beforeEach(async () => {
  db = await openDb(new IDBFactory());
  journal = new Journal(db);
});

// The records 1 to 11 of the helper's chain, which every `rec` below is one of.
let links: AuditSummary[] = [];
beforeAll(async () => {
  links = await chain(1, 11);
});

// Record `seq` of that chain, as the gateway attributes it. `strangers` reads
// the seq, the device and the three ids of a record, and none of its hashes.
function rec(seq: number, p: { op?: string; device?: string; answer?: string; message?: string; write?: string } = {}): AuditSummary {
  return { ...links[seq - 1]!, op: p.op ?? "answer", device_id: p.device ?? null, answer_id: p.answer ?? null, message_id: p.message ?? null,
    write_id: p.write ?? null };
}

// Every id the records name, the answers' and the messages'.
function idsOf(records: readonly AuditSummary[]): string[] {
  return records.flatMap((record) => [record.answer_id, record.message_id]).filter((id) => id !== null);
}

// What the store keeps under `id`.
function rowOf(id: string): Promise<unknown> {
  return requested(db.transaction("journal").objectStore("journal").get(id));
}

// Every id the store keeps, in the keys' order.
function kept(): Promise<IDBValidKey[]> {
  return requested(db.transaction("journal").objectStore("journal").getAllKeys());
}

async function plant(id: string, value: unknown): Promise<void> {
  const tx = db.transaction("journal", "readwrite");
  tx.objectStore("journal").put(value, id);
  await committed(tx);
}

// The database, but that every transaction asked of it is first handed to
// `each`, before the journal has it, with the options it was asked with.
function standIn(each: (tx: IDBTransaction, options: IDBTransactionOptions | undefined) => void): IDBDatabase {
  const stand: IDBDatabase = Object.create(db);
  stand.transaction = (names, mode, options) => {
    const tx = db.transaction(names, mode, options);
    each(tx, options);
    return tx;
  };
  return stand;
}

describe("AuditTests.swift", () => {
  it("strangers", async () => {
    await journal.record(ANSWERED, "answer", 0);
    await journal.record(ANSWERED, "answer", 9);             // a second record keeps the first and does not throw
    expect(await rowOf(ANSWERED)).toEqual({ kind: "answer", at: 9 });
    const records = [rec(1, { device: OWN, answer: ANSWERED }), rec(2, { device: OWN, answer: UNKNOWN }),
      rec(3, { device: OTHER, answer: "bbbbbbbb-3c1d-4b8e-9a77-5d2c8e1f6b10" })];
    const found = strangers(records, OWN, await journal.holding(idsOf(records)), 0);
    expect(found.map((one) => one.record.seq)).toEqual([2]);
    expect(found.map((one) => one.id)).toEqual([UNKNOWN]);
  });
});

describe("AuditContractTests.swift", () => {
  it("strangersComeByEitherIdFromThisDevicesRecordsOnly", async () => {
    await journal.record(ANSWERED, "answer", T0 + 311);
    await journal.record(SENT, "message", T0 + 311);
    await journal.record(RESENT, "message", T0 + 311);       // Send again's id is journalled as a message's
    const records = [
      rec(1, { op: "pair", device: OWN }),                                      // names neither id
      rec(2, { device: OWN, answer: ANSWERED }),
      rec(3, { op: "message", device: OWN, message: SENT }),
      rec(4, { op: "resend", device: OWN, message: RESENT }),                  // Send again's id is the message id
      rec(5, { device: OWN, answer: UNKNOWN }),
      rec(6, { op: "message", device: OWN, message: UNKNOWN }),
      rec(7, { device: OWN, answer: ANSWERED, message: UNKNOWN }),             // either id lacking
      rec(8, { device: OWN, answer: UNKNOWN, message: SENT }),
      rec(9, { device: OWN, answer: ANSWERED.toUpperCase() }),                 // another case, another id
      rec(10, { device: OTHER, answer: UNKNOWN }),
      rec(11, { answer: UNKNOWN }),                                            // attributed to no device
    ];
    const held = await journal.holding(idsOf(records));
    expect([...held]).toEqual([ANSWERED, SENT, RESENT]);
    const own = strangers(records, OWN, held, 0);
    expect(own.map((one) => one.record.seq)).toEqual([5, 6, 7, 8, 9]);
    // Each id is the one the journal lacks.
    expect(own.map((one) => one.id)).toEqual([UNKNOWN, UNKNOWN, UNKNOWN, UNKNOWN, ANSWERED.toUpperCase()]);
    // Each record is the page's own, in the page's order.
    expect(own.map((one) => one.record)).toEqual(records.slice(4, 9));
    expect(own[0]?.record).toBe(records[4]);
    const second = strangers(records, OTHER, held, 0);
    expect(second.map((one) => one.record.seq)).toEqual([10]);
    expect(second.map((one) => one.id)).toEqual([UNKNOWN]);
    expect(strangers([], OWN, held, 0)).toEqual([]);
  });

  it("anIdIsHeldOnceItsRecordResolves", async () => {         // AuditContractTests.theMemoryJournalKeepsEachIdOnceAndOnlyItsOwn
    expect(await journal.contains(A)).toBe(false);
    await journal.record(A, "answer", T0); await journal.record(A, "message", T0 + 5_000);
    expect(await journal.contains(A)).toBe(true); expect(await journal.contains(A.toUpperCase())).toBe(false);
    expect(await requested(db.transaction("journal").objectStore("journal").get(A))).toEqual({ kind: "answer", at: T0 + 5_000 });
    expect([...(await journal.holding([A, B]))]).toEqual([A]);
    // Again, under another kind and at the Swift's time 0: the first kind, and the later of the two times.
    await journal.record(A, "message", 0);
    expect(await rowOf(A)).toEqual({ kind: "answer", at: T0 + 5_000 });
    await journal.record(B, "message", T0);
    expect(await rowOf(B)).toEqual({ kind: "message", at: T0 });
    expect(await kept()).toEqual([A, B]);
    expect([await journal.contains(A), await journal.contains(B)]).toEqual([true, true]);
    expect([await journal.contains(UNKNOWN), await journal.contains(B.toUpperCase()), await journal.contains("")]).toEqual([false, false, false]);
    expect([...(await journal.holding([B, UNKNOWN, A, A.toUpperCase(), "", B]))]).toEqual([B, A]);
    expect((await journal.holding([])).size).toBe(0);
    // Another journal, on a database of its own, holds none of them.
    const another = new Journal(await openDb(new IDBFactory()));
    expect([await another.contains(A), (await another.holding([A, B])).size]).toEqual([false, 0]);
  });

  it("aWriteTheDatabaseRefusesRejectsAsAJournalError", async () => {   // AuditContractTests.aJournalThatCannotBeReadThrows
    await journal.record(B, "answer", T0 - 31 * DAY);
    db.close();
    await expect(journal.record(A, "answer", T0)).rejects.toBeInstanceOf(JournalError);
    await expect(journal.contains(A)).rejects.toBeInstanceOf(JournalError);
    // No verdict on a stranger is made of a journal that cannot be read: the set never comes.
    await expect(journal.holding([B])).rejects.toBeInstanceOf(JournalError);
    await expect(journal.prune(T0, T0)).rejects.toBeInstanceOf(JournalError);
    // The error carries what the database refused with, and is an error of the journal's by its name too.
    const refused: unknown = await journal.record(A, "answer", T0).catch((error: unknown) => error);
    expect(refused instanceof JournalError ? [refused.name, refused.cause instanceof DOMException && refused.cause.name] : refused)
      .toEqual(["JournalError", "InvalidStateError"]);
  });
});

describe("JournalFloorTests.swift", () => {
  it("theFloorIsSixHundredSecondsBeforeTheVerifiedAuditAndNothingGoesWithoutOne", async () => {
    expect([JOURNAL_MAX_AGE_MS, JOURNAL_SLACK_MS]).toEqual([30 * DAY, 600_000]);
    const verified = T0;
    const now = verified + 31 * DAY;
    const rows: [string, number][] = [["300 s", 300_000], ["600 s", 600_000], ["600 s and 1 ms", 600_001], ["900 s", 900_000]];
    for (const [id, before] of rows) await journal.record(id, "answer", verified - before);
    // Without a verified audit nothing goes, however old.
    expect(await journal.prune(now, null)).toBe(0);
    expect(await kept()).toEqual(["300 s", "600 s", "600 s and 1 ms", "900 s"]);
    // A row signed 600 s before the audit is not older than the floor.
    expect(await journal.prune(now, verified)).toBe(2);
    expect(await kept()).toEqual(["300 s", "600 s"]);
    expect(await journal.prune(now, verified)).toBe(0);
    // A row 29 days old stays whatever the verified time, beside rows that the same prune takes.
    await journal.record("29 days", "answer", now - 29 * DAY);
    expect(await journal.prune(now, now)).toBe(2);
    expect(await kept()).toEqual(["29 days"]);
    expect(await journal.prune(now, now + 365 * DAY)).toBe(0);
    expect(await journal.contains("29 days")).toBe(true);
  });

  // Of the Swift test, the journal's part: the row's time, the prune and the
  // check of the resend's record. Its call that hera never hears and its two
  // syncs are the client's and the watch's.
  it("anAnswerSentAgainAfterThirtyOneDaysKeepsItsRowThroughThePruneAtTheNextLaunch", async () => {
    // The answer is journalled before it is signed, and hera cannot be reached; a second answer of that day is never sent again.
    await journal.record(ANSWERED, "answer", T0);
    await journal.record(B, "answer", T0);
    // 31 days on a sync verifies the audit to its head, and John sends the answer again a minute later, under the same id.
    const synced = T0 + 31 * DAY;
    await journal.record(ANSWERED, "answer", synced + 60_000);
    expect(await rowOf(ANSWERED)).toEqual({ kind: "answer", at: synced + 60_000 });
    // An hour later the app launches again and prunes first: the row signed once goes, the one signed again stays.
    const launched = synced + 60_000 + 3_600_000;
    expect(await journal.prune(launched, synced)).toBe(1);
    expect([await journal.contains(ANSWERED), await journal.contains(B)]).toEqual([true, false]);
    // The sync that brings the resend's record, attributed to this device, finds its id: no stranger.
    const resent = [rec(1, { device: OWN, answer: ANSWERED })];
    expect(strangers(resent, OWN, await journal.holding(idsOf(resent)), 0)).toEqual([]);
  });
});

// The journal's two tests of the native store's file, on `Journal`: a row is
// read from the store `journal` where the Swift reads the database's file,
// the Swift's kind `resend` is a message's here (C3.4), and the prune is
// handed the verified audit's time where the Swift's store reads a value of
// its own.
describe("InboxStoreContractTests.swift", () => {
  // `days` days and `millis` milliseconds before the Swift's `now`, which is T0.
  const ago = (days: number, millis: number = 0): number => T0 - days * DAY - millis;

  it("theJournalKeepsItsFirstKindAndItsLatestSigning", async () => {
    await journal.record(ANSWERED, "answer", ago(2));
    await journal.record(ANSWERED, "message", ago(1));
    expect([await journal.contains(ANSWERED), await journal.contains(ANSWERED.toUpperCase()), await journal.contains("0f8e5a52")]).toEqual([true, false, false]);
    expect([await kept(), await rowOf(ANSWERED)]).toEqual([[ANSWERED], { kind: "answer", at: ago(1) }]);
    // An earlier time leaves it; a time one millisecond later moves it.
    await journal.record(ANSWERED, "message", ago(2));
    expect([await kept(), await rowOf(ANSWERED)]).toEqual([[ANSWERED], { kind: "answer", at: ago(1) }]);
    await journal.record(ANSWERED, "answer", ago(1) + 1);
    expect([await kept(), await rowOf(ANSWERED)]).toEqual([[ANSWERED], { kind: "answer", at: ago(1) + 1 }]);
  });

  it("theJournalNeedsBothConditions", async () => {
    // The verified audit's time whose floor is `floor`.
    const audit = (floor: number): number => floor + 600_000;
    const held = async (): Promise<boolean[]> => Promise.all(["31 days", "30 days and 1 ms", "30 days", "1 day"].map((id) => journal.contains(id)));
    await journal.record("31 days", "message", ago(31));
    await journal.record("30 days and 1 ms", "answer", ago(30, 1));
    await journal.record("30 days", "answer", ago(30));
    await journal.record("1 day", "message", ago(1));
    // None is older than the floor.
    await journal.prune(T0, audit(ago(31, 1)));
    expect(await held()).toEqual([true, true, true, true]);
    // As old as the floor is not older.
    await journal.prune(T0, audit(ago(30, 1)));
    expect(await held()).toEqual([false, true, true, true]);
    await journal.prune(T0, audit(T0));
    expect(await held()).toEqual([false, false, true, true]);
  });
});

// The one test of the native store's first file that is the journal's: the
// prune is handed the verified audit's time, where the Swift's store reads
// its own, and with none verified it is handed none.
describe("InboxStoreTests.swift", () => {
  it("journalKeepsTheFirstRowUntilALaterSync", async () => {
    const now = T0;
    await journal.record(ANSWERED, "answer", now - 31 * DAY);
    await journal.record(ANSWERED, "answer", now);
    await journal.prune(now, null);
    expect(await journal.contains(ANSWERED)).toBe(true);
    // The floor is the verified audit's time less 600 s, never the clock's; and the second record moved the row's time to `now`, so the row waits for a sync 31 days on.
    await journal.prune(now, now);
    expect(await journal.contains(ANSWERED)).toBe(true);
    const later = now + 31 * DAY;
    await journal.prune(later, later);
    expect(await journal.contains(ANSWERED)).toBe(false);
  });
});

describe("the journal and the strangers, this client's own cases (5.5, S12.9)", () => {
  it("nothingAtOrBelowTheFloorIsAStranger", () => {
    const records = [rec(3, { device: OWN, answer: A, message: B }), rec(7, { op: "message", device: OWN, message: B })];
    const none = new Set<string>();
    expect(strangers(records, OWN, none, 0).map((one) => one.record.seq)).toEqual([3, 7]);
    expect(strangers(records, OWN, none, 2).map((one) => one.record.seq)).toEqual([3, 7]);
    expect(strangers(records, OWN, none, 3).map((one) => one.record.seq)).toEqual([7]);
    expect(strangers(records, OWN, none, 6).map((one) => one.record.seq)).toEqual([7]);
    expect(strangers(records, OWN, none, 7)).toEqual([]);
    expect(strangers(records, OWN, none, 8)).toEqual([]);
  });

  it("theIdNamedIsTheFirstTheJournalLacksTheAnswersBeforeTheMessages", () => {
    const records = [rec(1, { device: OWN, answer: A, message: B }), rec(2, { op: "message", device: OWN, message: B })];
    const idsWith = (held: string[]): string[] => strangers(records, OWN, new Set(held), 0).map((one) => String(one.record.seq) + " " + one.id);
    expect(idsWith([])).toEqual(["1 " + A, "2 " + B]);
    expect(idsWith([A])).toEqual(["1 " + B, "2 " + B]);
    expect(idsWith([B])).toEqual(["1 " + A]);
    expect(idsWith([A, B])).toEqual([]);
  });

  // John's decision J54 (W7's Task 8; C2.4, C3.1): a signed write that is no
  // answer and no message names its own id, which the journal keeps as a
  // write's and a record is held to as it is to an answer's and a message's.
  it("aWritesIdIsARowOfItsOwnKindAndARecordIsHeldToIt", async () => {
    const journal = new Journal(db);
    await journal.record(A, "write", T0);
    expect([await rowOf(A), await journal.contains(A), await journal.holding([B, A])]).toEqual([{ kind: "write", at: T0 }, true, new Set([A])]);
    // Signed again later, the row keeps its kind and takes the later time, as any row does; and it goes as any row goes.
    await journal.record(A, "answer", T0 + 5_000);
    expect(await rowOf(A)).toEqual({ kind: "write", at: T0 + 5_000 });
    expect([await journal.prune(T0 + 5_000 + JOURNAL_MAX_AGE_MS + 1, T0 + 5_000 + JOURNAL_SLACK_MS + 1), await kept()]).toEqual([1, []]);
    // A record in this device's name is a stranger by its write's id where the journal lacks it, and by no id where it names none.
    const records = [rec(1, { op: "read", device: OWN, write: A }), rec(2, { op: "router-approve", device: OWN, write: B }), rec(3, { op: "hold-apply", device: OWN }),
      rec(4, { op: "read", device: OTHER, write: B }), rec(5, { op: "hold-cancel", device: OWN, answer: ANSWERED, write: UNKNOWN })];
    // `held` is what the journal keeps of the ids, and `writes` those of them it keeps as a write's (the first review of Task 8).
    const found = (held: string[], writes: string[]): string[] =>
      strangers(records, OWN, new Set(held), 0, new Set(writes)).map((one) => String(one.record.seq) + " " + one.id);
    expect(found([A, ANSWERED], [A])).toEqual(["2 " + B, "5 " + UNKNOWN]);
    // The id named is the first the journal lacks: the answer's, then the message's, then the write's.
    expect(found([A, B, UNKNOWN], [A, B, UNKNOWN])).toEqual(["5 " + ANSWERED]);
    expect(found([A, B, UNKNOWN, ANSWERED], [A, B, UNKNOWN])).toEqual([]);
  });

  // The first review of W7's Task 8 (C2.4, C3.1): a sync serves a device the
  // ids of its own records, so a holder of a copied key reads them there.
  // hera refuses a write under an id that a record names as a write's
  // already; and here an id vouches only for what it was signed as, so that
  // an answer's or a message's id sent as a write's, and a write's sent as an
  // answer's or a message's, is a stranger though the journal keeps the id.
  it("anIdVouchesOnlyForARecordThatNamesItAsWhatItWasSignedAs", async () => {
    await journal.record(A, "write", T0); await journal.record(ANSWERED, "answer", T0); await journal.record(SENT, "message", T0);
    await plant(B, { kind: "resend", at: T0 });               // a row no call here wrote says nothing of what was signed
    const ids = [A, ANSWERED, SENT, B, UNKNOWN];
    const held = await journal.holding(ids), writes = await journal.writes(ids);
    expect([[...held], [...writes]]).toEqual([[A, ANSWERED, SENT, B], [A]]);
    expect([(await journal.writes([])).size, (await journal.writes([UNKNOWN, A.toUpperCase()])).size]).toEqual([0, 0]);
    const records = [
      rec(1, { op: "read", device: OWN, write: A }), rec(2, { op: "hold-place", device: OWN, write: A }),          // the write and its hold, as signed
      rec(3, { device: OWN, answer: ANSWERED }), rec(4, { op: "message", device: OWN, message: SENT }),
      rec(5, { op: "hold-place", device: OWN, answer: SENT }),                // a reply's hold names its message's id as its answer's
      rec(6, { op: "hold-cancel", device: OWN, answer: ANSWERED, write: A }), // the undo of an answer's hold: each id as it was signed
      rec(7, { op: "router-approve", device: OWN, write: ANSWERED }),         // an answer's id, sent as a write's
      rec(8, { op: "digest", device: OWN, write: SENT }),                     // a message's
      rec(9, { device: OWN, answer: A }),                                     // a write's id, sent as an answer's
      rec(10, { op: "message", device: OWN, message: A }),                    // and as a message's
      rec(11, { op: "read", device: OWN, answer: B, write: B }),              // the row no call wrote is held as before, and as no write's
    ];
    const found = strangers(records, OWN, held, 0, writes);
    expect(found.map((one) => String(one.record.seq) + " " + one.id)).toEqual(["7 " + ANSWERED, "8 " + SENT, "9 " + A, "10 " + A, "11 " + B]);
    // With no row signed as a write's, as before the writes had ids, an id held vouches for an answer and a message as it did.
    expect(strangers(records.slice(2, 5), OWN, held, 0)).toEqual([]);
    // A journal that cannot be read gives no verdict on the kind either.
    db.close();
    await expect(journal.writes([A])).rejects.toBeInstanceOf(JournalError);
  });

  // C7.7: an answer from a notification is recorded under the pseudo device
  // `ha`, never under an enrolled device, so no device's journal meets it.
  it("aRecordOfAnyOtherDeviceOrWithNeitherIdIsNeverAStranger", () => {
    const records = [rec(1, { device: "ha", answer: UNKNOWN }), rec(2, { device: OTHER, message: UNKNOWN }), rec(3, { answer: UNKNOWN, message: UNKNOWN }),
      rec(4, { op: "pair", device: OWN }), rec(5, { device: OWN.toUpperCase(), answer: UNKNOWN })];
    expect(strangers(records, OWN, new Set(), 0)).toEqual([]);
    expect(strangers(records, "ha", new Set(), 0).map((one) => one.record.seq)).toEqual([1]);
  });

  it("aRecordResolvesOnlyOnceItsTransactionHasCommitted", async () => {
    // The transaction's completion is heard before the record resolves.
    const order: string[] = [];
    const watched = new Journal(standIn((tx) => tx.addEventListener("complete", () => order.push("committed"))));
    await watched.record(A, "answer", T0).then(() => order.push("resolved"));
    expect(order).toEqual(["committed", "resolved"]);
    // A write whose request succeeded and whose transaction then aborted, as
    // one that the storage has no room for, was never kept: it rejects.
    const aborting = new Journal(standIn((tx) => {
      const storeOf = tx.objectStore.bind(tx);
      tx.objectStore = (name) => {
        const store = storeOf(name);
        const put = store.put.bind(store);
        store.put = (value, key) => {
          const request = put(value, key);
          request.addEventListener("success", () => tx.abort());
          return request;
        };
        return store;
      };
    }));
    const refused: unknown = await aborting.record(B, "answer", T0).catch((error: unknown) => error);
    expect(refused instanceof JournalError ? refused.cause instanceof DOMException && refused.cause.name : refused).toBe("AbortError");
    expect(await kept()).toEqual([A]);
    // Nor is a row that was there moved by a write that was not kept.
    await expect(aborting.record(A, "answer", T0 + 5_000)).rejects.toBeInstanceOf(JournalError);
    expect(await rowOf(A)).toEqual({ kind: "answer", at: T0 });
  });

  it("eachCallIsOneTransactionOfTheJournalsStoreAlone", async () => {
    const asked: string[] = [];
    const counted = new Journal(standIn((tx) => asked.push(tx.mode + " " + [...tx.objectStoreNames].join(","))));
    await counted.record(A, "answer", T0);
    await counted.record(A, "answer", T0 + 1);
    expect(asked).toEqual(["readwrite journal", "readwrite journal"]);
    asked.length = 0;
    expect(await counted.contains(A)).toBe(true);
    expect((await counted.holding([A, B, UNKNOWN, ANSWERED, SENT])).size).toBe(1);
    expect(asked).toEqual(["readonly journal", "readonly journal"]);
    asked.length = 0;
    expect(await counted.prune(T0, T0)).toBe(0);
    expect(asked).toEqual(["readwrite journal"]);
    // With no verified time there is nothing to decide, and nothing is asked.
    asked.length = 0;
    expect(await counted.prune(T0, null)).toBe(0);
    expect(asked).toEqual([]);
  });

  // The request that carries an id is signed once its row's transaction has
  // completed (net/client.ts). At a browser's default durability, relaxed in
  // Chromium, `complete` may come before the row is on disk: a crash of the
  // machine in that moment loses the row of an answer that left, and John's
  // own answer then reads as a stranger's at the next sync. So the one write
  // that a signature waits for asks strict durability (the fix wave's X5),
  // and no read and no prune does.
  it("aRowIsCommittedAtStrictDurability", async () => {
    const asked: [string, IDBTransactionOptions | undefined, string][] = [];
    const spied = new Journal(standIn((tx, options) => asked.push([tx.mode, options, tx.durability])));
    await spied.record(A, "answer", T0);
    await spied.record(A, "answer", T0 + 1);
    // The option as the journal asked it, and as the transaction it was given reads.
    expect(asked).toEqual([["readwrite", { durability: "strict" }, "strict"], ["readwrite", { durability: "strict" }, "strict"]]);
    asked.length = 0;
    expect([await spied.contains(A), (await spied.holding([A, B])).size, await spied.prune(T0 + 40 * DAY, T0 + 40 * DAY)]).toEqual([true, 1, 1]);
    expect(asked).toEqual([["readonly", undefined, "default"], ["readonly", undefined, "default"], ["readwrite", undefined, "default"]]);
  });

  it("aRowExactlyThirtyDaysOldStaysAndBothAgesAreCountedFromTheLaterSigning", async () => {
    const now = T0 + 40 * DAY;
    await journal.record("30 days", "answer", now - JOURNAL_MAX_AGE_MS);
    await journal.record("30 days and 1 ms", "answer", now - JOURNAL_MAX_AGE_MS - 1);
    await journal.record("signed again", "answer", now - 35 * DAY);
    await journal.record("signed again", "answer", now - JOURNAL_MAX_AGE_MS);
    await journal.record("signed again", "answer", now - 39 * DAY);
    expect(await journal.prune(now, now)).toBe(1);
    expect(await kept()).toEqual(["30 days", "signed again"]);
    // A millisecond on, each is more than 30 days old, and the floor alone keeps them: 600 s before the audit is not below it.
    expect(await journal.prune(now + 1, now - JOURNAL_MAX_AGE_MS + JOURNAL_SLACK_MS)).toBe(0);
    expect(await journal.prune(now + 1, now - JOURNAL_MAX_AGE_MS + JOURNAL_SLACK_MS + 1)).toBe(2);
    expect(await kept()).toEqual([]);
  });

  it("aRowNoCallHereWroteIsHeldNeverPrunedAndWrittenAfreshWhenItsIdIsRecorded", async () => {
    await plant(A, "no record");
    await plant(B, { kind: "answer" });
    await plant(UNKNOWN, { kind: "resend", at: T0 });
    await plant(SENT, { kind: "message", at: Number.NaN });
    expect([...(await journal.holding([A, B, UNKNOWN, SENT]))]).toEqual([A, B, UNKNOWN, SENT]);
    // The prune takes only a row it can read whole, however old the others say they are.
    const later = T0 + 31 * DAY;
    expect(await journal.prune(later, later)).toBe(0);
    expect(await kept()).toEqual([SENT, A, UNKNOWN, B]);
    // Nor does a verified time that is no number take a row that can be read.
    await journal.record(ANSWERED, "answer", T0);
    expect(await journal.prune(later, Number.NaN)).toBe(0);
    expect(await journal.contains(ANSWERED)).toBe(true);
    // Recorded, each is the new record whole: neither a kind no call here writes nor its time is carried.
    await journal.record(A, "message", T0 + 1);
    await journal.record(B, "message", T0 + 2);
    await journal.record(UNKNOWN, "message", T0 - 5);
    await journal.record(SENT, "answer", T0 + 3);
    expect([await rowOf(A), await rowOf(B), await rowOf(UNKNOWN), await rowOf(SENT)])
      .toEqual([{ kind: "message", at: T0 + 1 }, { kind: "message", at: T0 + 2 }, { kind: "message", at: T0 - 5 }, { kind: "answer", at: T0 + 3 }]);
    expect(await journal.prune(later, later)).toBe(5);
    expect(await kept()).toEqual([]);
  });
});
