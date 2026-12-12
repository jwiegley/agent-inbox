// The marks and the drafts (the design, 7.3): an opened mark is an id and the
// time it was set, under `opened:<item id>` of the store `marks`; a seen mark
// is the seq of the last message John has seen of a chat and the time it was
// written, under `seen:<chat id>` of the same store; each goes by its own
// age. Beside them the store `marks` holds one record that is no mark, the
// bundle the browser last reloaded for by itself, under `reloaded` (9.3). A
// draft is John's text under `draft:<item or chat id>` of the store
// `drafts`, and never a Positron item's. A test under a Swift test's name is
// that test translated, from InboxStoreContractTests.swift; the others are
// the plans' own, or this client's.
//
// Every character outside ASCII is written as its escape.
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { committed, openDb, requested } from "../../../src/core/store/db";
import { DraftStore } from "../../../src/core/store/drafts";
import { MARKS_MAX_AGE_MS, MarksStore, reloadedFor, seenKey, setReloadedFor } from "../../../src/core/store/marks";
import { TestClock } from "../../support/clock";
import { T0 } from "../../support/keys";
import { wipeAll } from "../../support/stores";

let db: IDBDatabase;
let clock: TestClock;
let marks: MarksStore;
let drafts: DraftStore;

beforeEach(async () => {
  db = await openDb(new IDBFactory());
  clock = new TestClock();
  marks = new MarksStore(db, clock.now);
  drafts = new DraftStore(db);
});

// Every key of a store, in the keys' order.
function keysOf(store: "marks" | "drafts"): Promise<IDBValidKey[]> {
  return requested(db.transaction(store).objectStore(store).getAllKeys());
}

async function plant(store: "marks" | "drafts", key: string, value: unknown): Promise<void> {
  const tx = db.transaction(store, "readwrite");
  tx.objectStore(store).put(value, key);
  await committed(tx);
}

describe("the opened marks", () => {
  // The Swift's `lastReadSeq` is the seen mark (W3). Two of its lines read
  // otherwise here. The Swift sets the mark to 3 after 5 and reads 3; a seen
  // mark is never lowered (the chat plan's Task 7), so it still reads 5. And
  // its last line keeps an empty draft as a text; here the empty text deletes
  // the record (the plan's Task 8), so the draft of chat:d reads as none.
  it("marksArePerIdAndIndependent", async () => {
    expect((await marks.opened()).size).toBe(0);
    expect(await marks.lastSeen("chat:c")).toBeNull();
    expect(await drafts.get("chat:c")).toBeNull();
    await drafts.set("chat:c", "draft", { positron: false });
    await marks.setLastSeen("chat:c", 5);
    await marks.markOpened("chat:c");
    await marks.markOpened("qna:2b3b5c56de32");
    await marks.markOpened("qna:2b3b5c56de32");
    expect(await marks.opened()).toEqual(new Set(["chat:c", "qna:2b3b5c56de32"]));
    expect(await drafts.get("chat:c")).toBe("draft");
    expect([await marks.lastSeen("chat:c"), await marks.lastSeen("qna:2b3b5c56de32")]).toEqual([5, null]);
    await marks.setLastSeen("chat:c", 3);
    await drafts.set("chat:c", null, { positron: false });
    expect(await marks.lastSeen("chat:c")).toBe(5);
    expect(await drafts.get("chat:c")).toBeNull();
    expect((await marks.opened()).has("chat:c")).toBe(true);
    await drafts.set("chat:d", "", { positron: false });
    expect(await drafts.get("chat:d")).toBeNull();
    expect((await marks.opened()).has("chat:d")).toBe(false);
  });

  it("anOpenedMarkIsAnIdAndATime", async () => {
    await marks.markOpened("qna:2b3b5c56de32"); await marks.markOpened("qna:2b3b5c56de32");
    expect([...(await marks.opened())]).toEqual(["qna:2b3b5c56de32"]);
    expect(await requested(db.transaction("marks").objectStore("marks").get("opened:qna:2b3b5c56de32"))).toEqual({ at: T0 });
    await marks.prune(T0 + MARKS_MAX_AGE_MS); expect((await marks.opened()).size).toBe(1);
    await marks.prune(T0 + MARKS_MAX_AGE_MS + 1); expect((await marks.opened()).size).toBe(0);
  });

  it("a mark set again keeps the time it was first set", async () => {
    await marks.markOpened("qna:2b3b5c56de32");
    await clock.advance(60_000);
    await marks.markOpened("qna:2b3b5c56de32");
    await marks.markOpened("qna:4a5b6c7d8e9f");
    const store = db.transaction("marks").objectStore("marks");
    expect(await requested(store.get("opened:qna:2b3b5c56de32"))).toEqual({ at: T0 });
    expect(await requested(store.get("opened:qna:4a5b6c7d8e9f"))).toEqual({ at: T0 + 60_000 });
  });

  it("each mark goes by its own age, and the younger ones stay", async () => {
    await marks.markOpened("qna:2b3b5c56de32");
    await clock.advance(1);
    await marks.markOpened("qna:4a5b6c7d8e9f");
    await marks.prune(T0 + MARKS_MAX_AGE_MS + 1);
    expect([...(await marks.opened())]).toEqual(["qna:4a5b6c7d8e9f"]);
  });

  // The store `marks` is also where each chat's last message seen is kept
  // (7.3), under a key of its own: it is no opened mark, and it goes by its
  // own age as an opened one does. And a mark that no call here wrote has no
  // time to judge it by.
  it("only an opened mark is read as one, and only one with a time is pruned", async () => {
    await plant("marks", "seen:chat:c", { seq: 5, at: T0 });
    await plant("marks", "opened:qna:c1c2c3c4c5c6", "no record");
    await marks.markOpened("qna:2b3b5c56de32");
    expect(await marks.opened()).toEqual(new Set(["qna:2b3b5c56de32", "qna:c1c2c3c4c5c6"]));
    await marks.markOpened("qna:c1c2c3c4c5c6");
    expect(await requested(db.transaction("marks").objectStore("marks").get("opened:qna:c1c2c3c4c5c6"))).toBe("no record");
    await marks.prune(T0 + MARKS_MAX_AGE_MS);
    expect(await keysOf("marks")).toEqual(["opened:qna:2b3b5c56de32", "opened:qna:c1c2c3c4c5c6", "seen:chat:c"]);
    await marks.prune(T0 + MARKS_MAX_AGE_MS + 1);
    expect(await keysOf("marks")).toEqual(["opened:qna:c1c2c3c4c5c6"]);
  });
});

describe("a chat's last message seen", () => {
  const CHAT = "chat:e6f7a8b9-1794060000", OTHER = "chat:48d63b54-1793914207";
  const kept = (chatId: string): Promise<unknown> => requested(db.transaction("marks").objectStore("marks").get(seenKey(chatId)));

  // The chat plan's `markSeenNeverLowersTheMark`, under the name the
  // pre-flight gave it (D31): the model's test keeps the Swift's name.
  it("aSeenMarkIsNeverLowered", async () => {
    await marks.setLastSeen(CHAT, 2004);
    await marks.setLastSeen(CHAT, 2001);
    expect(await marks.lastSeen(CHAT)).toBe(2004);
    expect(await marks.lastSeen(OTHER)).toBeNull();
    expect(await kept(CHAT)).toEqual({ seq: 2004, at: T0 });
    expect(await keysOf("marks")).toEqual(["seen:chat:e6f7a8b9-1794060000"]);
    await marks.prune(T0 + MARKS_MAX_AGE_MS + 1);
    expect(await keysOf("marks")).toEqual([]);
  });

  // The record's time is that of the write that raised the mark: a seq at or
  // under the one kept writes nothing, so it leaves the time too, and the
  // mark goes 30 days after its seq last rose.
  it("a seen mark keeps the time its seq last rose, and goes by that age", async () => {
    await marks.setLastSeen(CHAT, 2001);
    await clock.advance(60_000);
    await marks.setLastSeen(CHAT, 2001);
    expect(await kept(CHAT)).toEqual({ seq: 2001, at: T0 });
    await marks.setLastSeen(CHAT, 2002);
    await marks.setLastSeen(OTHER, 999);
    expect([await kept(CHAT), await kept(OTHER)]).toEqual([{ seq: 2002, at: T0 + 60_000 }, { seq: 999, at: T0 + 60_000 }]);
    await marks.prune(T0 + 60_000 + MARKS_MAX_AGE_MS);
    expect([await marks.lastSeen(CHAT), await marks.lastSeen(OTHER)]).toEqual([2002, 999]);
    await marks.prune(T0 + 60_000 + MARKS_MAX_AGE_MS + 1);
    expect(await keysOf("marks")).toEqual([]);
  });

  // A seen mark is no opened mark and an opened mark no seen one, of the same
  // id; and a record that no call here wrote reads as no mark, and the next
  // mark takes its place.
  it("a seen mark and an opened mark of one id are two records, and a record that is no mark reads as none", async () => {
    await marks.setLastSeen(CHAT, 2002);
    expect((await marks.opened()).size).toBe(0);
    await marks.markOpened(CHAT);
    expect([[...(await marks.opened())], await marks.lastSeen(CHAT)]).toEqual([[CHAT], 2002]);
    expect(await keysOf("marks")).toEqual(["opened:" + CHAT, "seen:" + CHAT]);
    for (const stray of ["2002", { seq: "2002", at: T0 }, { at: T0 }, null, { seq: 0.5, at: T0 }]) {
      await plant("marks", seenKey(OTHER), stray);
      expect(await marks.lastSeen(OTHER), JSON.stringify(stray)).toBeNull();
    }
    await marks.setLastSeen(OTHER, 995);
    expect(await kept(OTHER)).toEqual({ seq: 995, at: T0 });
  });
});

// The design's 9.3, by the pre-flight ruling F15: the bundle this browser
// last reloaded for by itself is one record of the store `marks`, read and
// written over the database itself and not through a pairing's MarksStore.
describe("the bundle the browser reloaded for", () => {
  const NEW = "b".repeat(64);
  const LATER = "c".repeat(64);

  it("the record is the bundle and a time under reloaded, and a later one takes its place", async () => {
    expect(await reloadedFor(db)).toBeNull();
    await setReloadedFor(db, NEW, clock.now());
    expect(await keysOf("marks")).toEqual(["reloaded"]);
    expect(await requested(db.transaction("marks").objectStore("marks").get("reloaded"))).toEqual({ bundle: NEW, at: T0 });
    expect(await reloadedFor(db)).toBe(NEW);
    await clock.advance(1_000);
    await setReloadedFor(db, LATER, clock.now());
    expect(await requested(db.transaction("marks").objectStore("marks").getAll())).toEqual([{ bundle: LATER, at: T0 + 1_000 }]);
    expect(await reloadedFor(db)).toBe(LATER);
  });

  it("the prune never takes it, however old, and no mark is read of it", async () => {
    await setReloadedFor(db, NEW, T0);
    await marks.markOpened("qna:2b3b5c56de32");
    await marks.prune(T0 + 10 * MARKS_MAX_AGE_MS);
    expect(await keysOf("marks")).toEqual(["reloaded"]);
    expect([await reloadedFor(db), (await marks.opened()).size, await marks.lastSeen("reloaded")]).toEqual([NEW, 0, null]);
  });

  it("it is written after a pairing's marks have ended, and a wipe takes it", async () => {
    marks.end();
    await setReloadedFor(db, NEW, T0);
    expect(await reloadedFor(db)).toBe(NEW);
    await wipeAll(db);
    expect([await reloadedFor(db), await keysOf("marks")]).toEqual([null, []]);
  });

  it("each is one transaction over the store marks alone, and the write is done when it has committed", async () => {
    const opened = vi.spyOn(db, "transaction");
    await setReloadedFor(db, NEW, T0);
    await reloadedFor(db);
    expect(opened.mock.calls).toEqual([["marks", "readwrite"], ["marks"]]);
    opened.mockRestore();
  });

  it("a record that no call here wrote reads as none", async () => {
    for (const value of ["text", 7, null, {}, { bundle: 7, at: T0 }, { at: T0 }, [NEW]]) {
      await plant("marks", "reloaded", value);
      expect(await reloadedFor(db), JSON.stringify(value)).toBeNull();
    }
  });
});

describe("the drafts", () => {
  // S4: the native store dropped the draft in the transaction that wrote the
  // Positron snapshot. Here the draft's own store is told what its item is
  // now, at the next write of the draft: the flow's, for a draft it holds in
  // memory, and the session's as it takes a snapshot that turns the item
  // Positron (test/core/app/session.test.ts).
  it("aPositronSnapshotTakesItsItemsStoredDraft", async () => {
    const personal = "qna:aaaaaaaaaaaa", other = "qna:bbbbbbbbbbbb";
    await drafts.set(personal, "Rename only", { positron: false });
    await drafts.set(other, "Keep it", { positron: false });
    await drafts.set(personal, "Rename only", { positron: true });
    expect(await drafts.get(personal)).toBeNull();
    expect(await drafts.get(other)).toBe("Keep it");
    expect(await keysOf("drafts")).toEqual(["draft:" + other]);
  });

  it("aDraftIsTextUnderItsIdAndNeverAPositronItems", async () => {
    await drafts.set("qna:2b3b5c56de32", "Rename the columns", { positron: false });
    expect(await drafts.get("qna:2b3b5c56de32")).toBe("Rename the columns");
    await drafts.set("qna:7d0e4b1c9a2f", "Retry on gpu-3", { positron: true });
    expect(await drafts.get("qna:7d0e4b1c9a2f")).toBeNull();
    await drafts.set("qna:2b3b5c56de32", "", { positron: false });
    expect(await requested(db.transaction("drafts").objectStore("drafts").count())).toBe(0);
  });

  it("a draft is the text itself under draft: and its id, and a later one takes its place", async () => {
    await drafts.set("qna:2b3b5c56de32", "Rename the columns", { positron: false });
    await drafts.set("chat:48d63b54-1793914207", "Which constraints?", { positron: false });
    await drafts.set("qna:2b3b5c56de32", "Rename both", { positron: false });
    expect(await keysOf("drafts")).toEqual(["draft:chat:48d63b54-1793914207", "draft:qna:2b3b5c56de32"]);
    expect(await requested(db.transaction("drafts").objectStore("drafts").get("draft:qna:2b3b5c56de32"))).toBe("Rename both");
  });

  it("remove deletes the draft of that id and no other", async () => {
    await drafts.set("qna:2b3b5c56de32", "Rename the columns", { positron: false });
    await drafts.set("qna:4a5b6c7d8e9f", "Not yet", { positron: false });
    await drafts.set("qna:2b3b5c56de32", null, { positron: false });
    await drafts.set("qna:ffffffffffff", null, { positron: false });
    expect(await drafts.get("qna:2b3b5c56de32")).toBeNull();
    expect(await drafts.get("qna:4a5b6c7d8e9f")).toBe("Not yet");
  });

  // InboxStoreContractTests.textComesBackAsItWent's line on a draft (C0.4).
  it("a draft comes back code unit for code unit", async () => {
    const text = " e\u0301 draft\n\u200B\uFEFF\t";
    await drafts.set("chat:c", text, { positron: false });
    const back = await drafts.get("chat:c");
    expect(Array.from(back ?? "", (unit) => unit.charCodeAt(0))).toEqual(Array.from(text, (unit) => unit.charCodeAt(0)));
  });

  it("a record that is no text reads as no draft", async () => {
    await plant("drafts", "draft:qna:2b3b5c56de32", { text: "Rename" });
    expect(await drafts.get("qna:2b3b5c56de32")).toBeNull();
  });
});

describe("the two stores as the database sees them", () => {
  it("each write is one transaction, over its own store alone", async () => {
    const opened = vi.spyOn(db, "transaction");
    await marks.markOpened("qna:2b3b5c56de32");
    await marks.prune(T0);
    await marks.setLastSeen("chat:c", 5);
    await drafts.set("qna:2b3b5c56de32", "Rename", { positron: false });
    await drafts.set("qna:2b3b5c56de32", "Rename", { positron: true });
    await drafts.set("qna:2b3b5c56de32", null, { positron: false });
    await drafts.set("qna:2b3b5c56de32", null, { positron: false });
    expect(opened.mock.calls).toEqual([
      ["marks", "readwrite"], ["marks", "readwrite"], ["marks", "readwrite"], ["drafts", "readwrite"], ["drafts", "readwrite"],
      ["drafts", "readwrite"], ["drafts", "readwrite"],
    ]);
    opened.mockRestore();
  });

  // The pre-flight ruling on a write after a pairing's end: the stores are
  // emptied for the next pairing, and a write begun under the old one must
  // not land among the new one's records.
  it("once ended, each write is refused before it asks anything of the database", async () => {
    await marks.markOpened("qna:2b3b5c56de32");
    await drafts.set("qna:2b3b5c56de32", "Rename", { positron: false });
    marks.end();
    drafts.end();
    const opened = vi.spyOn(db, "transaction");
    await expect(marks.markOpened("qna:4a5b6c7d8e9f")).rejects.toThrow("ended");
    await expect(marks.prune(T0 + MARKS_MAX_AGE_MS + 1)).rejects.toThrow("ended");
    await expect(marks.setLastSeen("chat:c", 5)).rejects.toThrow("ended");
    await expect(drafts.set("qna:4a5b6c7d8e9f", "Not yet", { positron: false })).rejects.toThrow("ended");
    await expect(drafts.set("qna:2b3b5c56de32", "Rename", { positron: true })).rejects.toThrow("ended");
    await expect(drafts.set("qna:2b3b5c56de32", null, { positron: false })).rejects.toThrow("ended");
    expect(opened.mock.calls).toEqual([]);
    opened.mockRestore();
    expect([...(await marks.opened())]).toEqual(["qna:2b3b5c56de32"]);
    expect(await marks.lastSeen("chat:c")).toBeNull();
    expect(await drafts.get("qna:2b3b5c56de32")).toBe("Rename");
  });
});
