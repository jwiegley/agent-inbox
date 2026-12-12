// The condition of a steward's letter sheet in the store `drafts` (the
// design, 7.3; the parity pass's Task 30): a personal item's condition is
// John's text under `condition:<item id>`, beside the draft of the same item
// under `draft:<item id>` and apart from it. The letter he chose has no
// record: the store keeps a text and nothing else. For a Positron item
// nothing is kept, and what the store held under the id, its condition and
// its draft, leaves it (C1.6). The record ends with the pairing as every
// record of the store does. The drafts themselves are held by
// marks.test.ts; these are the parity plan's own cases.
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { STORES, committed, openDb, requested, wipeRevoked } from "../../../src/core/store/db";
import { DraftStore, conditionKey, draftKey } from "../../../src/core/store/drafts";

// The steward's question of the wire samples, a personal item, and the Positron poll.
const STEWARD = "stq:ingest-steward:ingest-2", POSITRON = "qna:7d0e4b1c9a2f";
const CONDITION = "only on the staging lock", REPLY = "Rename only the staging columns";
const DEVICE = "7c1e2b9a40d3";

let db: IDBDatabase;
let drafts: DraftStore;

beforeEach(async () => {
  db = await openDb(new IDBFactory());
  drafts = new DraftStore(db);
});

// Every key of the store `drafts`, in the keys' order, and every record of it.
const keys = (): Promise<IDBValidKey[]> => requested(db.transaction("drafts").objectStore("drafts").getAllKeys());
const records = (): Promise<unknown[]> => requested(db.transaction("drafts").objectStore("drafts").getAll());

// Puts a record into the store `drafts` as no call of the store would.
async function plant(key: string, value: unknown): Promise<void> {
  const tx = db.transaction("drafts", "readwrite");
  tx.objectStore("drafts").put(value, key);
  await committed(tx);
}

describe("a letter sheet's condition in the store of drafts (7.3, C1.6)", () => {
  it("aPersonalConditionIsStoredAndAPositronOneNever", async () => {
    expect([conditionKey(STEWARD), draftKey(STEWARD)]).toEqual(["condition:stq:ingest-steward:ingest-2", "draft:stq:ingest-steward:ingest-2"]);
    expect(await drafts.condition(STEWARD)).toBeNull();
    await drafts.setCondition(STEWARD, CONDITION, { positron: false });
    expect([await keys(), await records(), await drafts.condition(STEWARD)]).toEqual([[conditionKey(STEWARD)], [CONDITION], CONDITION]);
    // The condition and the draft of one item are two records, and neither is read as the other.
    await drafts.set(STEWARD, REPLY, { positron: false });
    expect(await keys()).toEqual([conditionKey(STEWARD), draftKey(STEWARD)]);
    expect([await drafts.condition(STEWARD), await drafts.get(STEWARD)]).toEqual([CONDITION, REPLY]);
    await drafts.set(STEWARD, null, { positron: false });
    expect([await drafts.condition(STEWARD), await drafts.get(STEWARD)]).toEqual([CONDITION, null]);
    // The empty text and null delete the record.
    await drafts.setCondition(STEWARD, "", { positron: false });
    expect(await keys()).toEqual([]);
    await drafts.setCondition(STEWARD, CONDITION, { positron: false });
    await drafts.setCondition(STEWARD, null, { positron: false });
    expect([await keys(), await drafts.condition(STEWARD)]).toEqual([[], null]);

    // A Positron item's is never kept, whatever the text.
    await drafts.setCondition(POSITRON, "after the cache is warm", { positron: true });
    expect([await keys(), await drafts.condition(POSITRON)]).toEqual([[], null]);
    // And what the store held under the id while the item was a personal one leaves it, the condition and the draft, by either write.
    for (const turn of [(): Promise<void> => drafts.setCondition(STEWARD, CONDITION, { positron: true }), (): Promise<void> => drafts.set(STEWARD, REPLY, { positron: true }),
      (): Promise<void> => drafts.set(STEWARD, null, { positron: true })]) {
      await drafts.setCondition(STEWARD, CONDITION, { positron: false });
      await drafts.set(STEWARD, REPLY, { positron: false });
      await drafts.setCondition(POSITRON.replace("7d0e", "0000"), "another item's", { positron: false });
      expect(await keys()).toHaveLength(3);
      await turn();
      expect([await keys(), await records()]).toEqual([[conditionKey("qna:00004b1c9a2f")], ["another item's"]]);
    }
    for (const name of STORES) expect(JSON.stringify(await requested(db.transaction(name).objectStore(name).getAll())), name).not.toContain("after the cache is warm");
  });

  // The store keeps a condition's text and no letter: the record is the text itself, as a draft's is.
  it("theLetterIsNeverStored", async () => {
    await drafts.setCondition(STEWARD, CONDITION, { positron: false });
    expect(await records()).toEqual([CONDITION]);
    // A record that is no text, as one that carried a letter beside the condition would be, is no condition.
    for (const other of [{ letter: "B", text: CONDITION }, ["B", CONDITION], 7, null, ""]) {
      await plant(conditionKey(STEWARD), other);
      expect(await drafts.condition(STEWARD), JSON.stringify(other)).toBeNull();
    }
  });

  it("aConditionGoesAtThePairingsEndAndNoneIsWrittenAfterIt", async () => {
    await drafts.setCondition(STEWARD, CONDITION, { positron: false });
    // The pairing ends: the session ends its stores, and the path that ended the pairing empties them (db.ts).
    drafts.end();
    await expect(drafts.setCondition(STEWARD, "typed after the end", { positron: false })).rejects.toThrow("the pairing these drafts were kept for has ended");
    expect(await records()).toEqual([CONDITION]);
    const tx = db.transaction("key", "readwrite");
    tx.objectStore("key").put({ device_id: DEVICE }, "active");
    await committed(tx);
    expect(await wipeRevoked(db, DEVICE)).toBe(true);
    expect([await keys(), await new DraftStore(db).condition(STEWARD)]).toEqual([[], null]);
  });
});
