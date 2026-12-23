// The cache (the design, 7.3): the cursor, the unread stream's snapshots and
// the last sync's counts, health and roster, in the store `cache`. Each write
// is one transaction, so the cursor never moves without what it stands for; a
// context is never kept, and of a Positron item no words (C1.6). Each test
// takes a database of its own from a new IDBFactory of fake-indexeddb. The
// last block is the chat plan's row X1: what a Positron snapshot's write
// takes out of the stores `drafts` and `outbox`.
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DeviceAlarm } from "../../../src/core/security/alarms";
import { Journal } from "../../../src/core/security/journal";
import { SecurityState } from "../../../src/core/security/state";
import { CACHE_MAX_AGE_MS, Cache, cachedForm, itemKey, keptAsPositron, movedUnder } from "../../../src/core/store/cache";
import type { PageWrite, Stand } from "../../../src/core/store/cache";
import { STORES, committed, openDb, requested } from "../../../src/core/store/db";
import type { StoreName } from "../../../src/core/store/db";
import { conditionKey, draftKey } from "../../../src/core/store/drafts";
import { MarksStore } from "../../../src/core/store/marks";
import { entriesOf } from "../../../src/core/store/outbox";
import type { OutboxEntry } from "../../../src/core/store/outbox";
import { NO_MARKS } from "../../../src/core/stream/local";
import { StreamModel, rowId } from "../../../src/core/stream/model";
import { DecodeError } from "../../../src/core/wire/decode";
import { decodeDevice } from "../../../src/core/wire/device";
import type { Device } from "../../../src/core/wire/device";
import { decodeHealth } from "../../../src/core/wire/health";
import type { Health } from "../../../src/core/wire/health";
import { decodeItem, hasUnknownValues, withheldForm } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import type { JsonObject, JsonValue } from "../../../src/core/wire/json";
import type { Counts } from "../../../src/core/wire/sync";
import { formatWireTime } from "../../../src/core/wire/time";
import { T0 } from "../../support/keys";
import { fixture } from "../../support/node";
import { wipeAll } from "../../support/stores";

// A wire sample as the document it spells.
function sample(name: string): JsonObject {
  return parseJson(fixture(name)) as JsonObject;
}

// A decoded sample, with the keys of `overrides` in place of its own.
function item(name: string, overrides: Partial<Item> = {}): Item {
  return { ...decodeItem(sample(name)), ...overrides };
}

// The words hera holds of the Positron sample and never stores (C1.6): the sample positron-text.
const TEXT = sample("positron-text");
const POSITRON_WORDS = ["pos-train", "Retry the shard on gpu-7?", "Shard 12 failed twice.", "Retry", "Skip"];

// The sample c17-positron as a gateway that did not withhold would send it: with the words of positron-text.
const positronWithText: Item = (() => {
  const document = sample("c17-positron");
  const asker = document["asker"] as JsonObject;
  return decodeItem({
    ...document, withheld: false, asker: { ...asker, title: TEXT["title"] ?? null }, ask: TEXT["ask"] ?? null,
    context: TEXT["context"] ?? null, options: TEXT["options"] ?? null,
  });
})();

// The poll sample as an item of its own: the id qna: and the letter twelve times, the tag the letter sixteen times.
function poll(letter: string, overrides: Partial<Item> = {}): Item {
  return item("c17-poll", { id: "qna:" + letter.repeat(12), tag: letter.repeat(16), ...overrides });
}

const COUNTS: Counts = { unread: 2, blocking: 1, rest: 1, badge: 1, check: 0, unreachable: {} };

// A page as the sync engine hands it over: the items as served, the counts above, an empty roster, no health, not at head.
function page(items: Item[], next: number, more: Partial<PageWrite> = {}): PageWrite {
  return { items, next, counts: COUNTS, health: null, roster: [], syncedAt: null, ...more };
}

function device(deviceId: string, name: string, overrides: Partial<Device> = {}): Device {
  return {
    ...decodeDevice({
      device_id: deviceId, name, platform: "ios", key_storage: "secure-enclave", roster_guard: "biometry", state: "active",
      awaiting: [], paired_at: "2026-10-29T22:20:05.000Z", revoked_at: null, approved_by: "terminal",
      sig_key_sha256: "a".repeat(64), roster_key_sha256: "b".repeat(64), build: { commit: "dev", profile_expires_at: null },
      rekey_pending: false,
    }),
    ...overrides,
  };
}

// InboxStoreContractTests.aPageKeepsWhatItDoesNotCarry's snapshot, at T0.
const HEALTH: Health = decodeHealth({
  at: "2026-11-07T22:20:05.000Z", gateway: { env: "prod", commit: "c".repeat(40), started_at: null },
  sources: { router_store: "ok" }, executors: { router: 1 },
});

const EMPTY = { cursor: 0, items: [], counts: null, health: null, roster: null, syncedAt: null };

// An item no write can keep: where its notification would be is a value IndexedDB cannot clone.
function uncloneable(): Item {
  return { ...item("prose-yesno"), notified: (() => 1) as unknown as JsonValue };
}

// Every record of the store `cache`, by its key.
async function records(db: IDBDatabase): Promise<Map<string, unknown>> {
  const store = db.transaction("cache").objectStore("cache");
  const [keys, values] = await Promise.all([requested(store.getAllKeys()), requested(store.getAll())]);
  return new Map(keys.map((key, index) => [String(key), values[index] as unknown]));
}

// Every record of every one of the nine stores, as one text.
async function everything(db: IDBDatabase): Promise<string> {
  const tx = db.transaction(STORES);
  const all = await Promise.all(STORES.map((name) => requested(tx.objectStore(name).getAll())));
  return JSON.stringify(all);
}

// Puts a record into the store `cache` as no call of the cache would.
async function plant(db: IDBDatabase, key: string, value: unknown): Promise<void> {
  const tx = db.transaction("cache", "readwrite");
  tx.objectStore("cache").put(value, key);
  await committed(tx);
}

// The code units of a text, to compare two texts unit for unit.
function units(text: string | null | undefined): number[] {
  return Array.from({ length: (text ?? "").length }, (_, index) => (text ?? "").charCodeAt(index));
}

let db: IDBDatabase;
let cache: Cache;

beforeEach(async () => {
  db = await openDb(new IDBFactory());
  cache = new Cache(db);
});

// Where a writer that begins now stands in `of`, with `cursor` in place of the cache's own when one is given.
async function at(cursor?: number, of: Cache = cache): Promise<Stand> {
  const stand = await of.stand();
  return cursor === undefined ? stand : { ...stand, cursor };
}

// The writes as a lone writer makes them, who stands where the cache does: a
// page that was asked for from `expectCursor`, an event, a cursor moved, a
// replacement. Each resolves with whether it was written.
async function applyPage(write: PageWrite, expectCursor: number): Promise<boolean> {
  return (await cache.applyPage(write, await at(expectCursor))).written;
}

async function applyEvent(seq: number, change: { item?: Item; device?: Device; superseded?: string }): Promise<boolean> {
  return (await cache.applyEvent(seq, change, await at())).written;
}

async function advance(seq: number): Promise<boolean> {
  return (await cache.applyEvent(seq, {}, await at())).written;
}

async function replaceAll(open: Item[], head: number, syncedAt: number): Promise<boolean> {
  return (await cache.replaceAll(open, head, syncedAt, await at())) !== null;
}

describe("what the cache keeps of an item (7.3, C1.6)", () => {
  it("the cache keeps a snapshot, never a context, and never a Positron item's words", async () => {
    const poll = item("c17-poll", { context: "ALL THE CONTEXT", context_format: "markdown" });
    expect(cachedForm(poll)).toEqual({ ...poll, context: null, context_format: null });
    expect(cachedForm(item("answered"))).toBeNull();                              // out of the stream: stream is null
    const kept = cachedForm(positronWithText)!;
    expect([kept.withheld, kept.ask, kept.options, kept.asker.title, kept.context]).toEqual([true, null, null, null, null]);
    expect(kept.display_digest).toBe(positronWithText.display_digest);
  });

  it("the cached form leaves the item it was made from as it was", () => {
    const poll = item("c17-poll", { context: "ALL THE CONTEXT", context_format: "markdown" });
    cachedForm(poll);
    expect([poll.context, poll.context_format]).toEqual(["ALL THE CONTEXT", "markdown"]);
    const before = structuredClone(positronWithText);
    cachedForm(positronWithText);
    expect(positronWithText).toEqual(before);
    expect(positronWithText.ask).toBe("Retry the shard on gpu-7?");
  });

  // InboxStoreContractTests.everyWriteKeepsAPositronItemWithheld. The history the Swift's replaceAll takes, and the
  // context it saves, the cache does not keep (7.3).
  it("everyWriteKeepsAPositronItemWithheld", async () => {
    const withheld = (written: Item): Item => ({ ...withheldForm(written), context: null, context_format: null });
    const applied = poll("a", { positron: true });
    await applyPage(page([applied], 1), 0);
    expect(await cache.itemByTag("a".repeat(16))).toEqual(withheld(applied));

    const open = poll("c", { positron: true });
    await replaceAll([open], 3, T0);
    expect(await cache.itemByTag("c".repeat(16))).toEqual(withheld(open));
    expect(await cache.itemByTag("a".repeat(16)), "replaceAll clears what applyPage wrote").toBeNull();

    await applyEvent(4, { item: poll("d", { context: "personal context" }) });
    expect((await cache.itemByTag("d".repeat(16)))?.ask).toBe("Write the migration for file (2) only, or both?");
    const turned = poll("d", { positron: true });
    await applyEvent(5, { item: turned });
    expect(await cache.itemByTag("d".repeat(16))).toEqual(withheld(turned));

    await applyPage(page([applied], 6), 5);
    const again = await cache.itemByTag("a".repeat(16));
    expect(again).toEqual(withheld(applied));
    expect([again?.withheld, again?.ask, again?.options, again?.asker.title, again?.default, again?.native.location])
      .toEqual([true, null, null, null, null, null]);
  });

  // InboxStoreContractTests.noFileHoldsPositronText, over the nine stores where the Swift reads the database's files.
  it("noStoreHoldsPositronTextOrAContext", async () => {
    const withContext = item("c17-poll", { context: "ALL THE CONTEXT", context_format: "markdown" });
    const clean = async (label: string): Promise<void> => {
      const text = await everything(db);
      // The search sees what it looks for: a personal item's ask is there.
      expect(text, label).toContain("Write the migration for file (2) only, or both?");
      for (const words of [...POSITRON_WORDS, "ALL THE CONTEXT"]) expect(text, label + ": " + words).not.toContain(words);
      expect(text, label).toContain(positronWithText.id);
    };
    for (const words of POSITRON_WORDS) expect(JSON.stringify(positronWithText)).toContain(words);

    expect(await applyPage(page([positronWithText, withContext], 1043), 0)).toBe(true);
    await clean("applyPage");
    expect(await applyEvent(1044, { item: { ...positronWithText, rev: 2 } })).toBe(true);
    await clean("applyEvent");
    await replaceAll([positronWithText, withContext], 1050, T0);
    await clean("replaceAll");
    expect((await cache.read()).items.map((kept) => [kept.id, kept.withheld, kept.context])).toEqual([
      ["qna:2b3b5c56de32", false, null], ["qna:7d0e4b1c9a2f", true, null],
    ]);
  });
});

describe("a write is one transaction (7.4)", () => {
  it("anEventAndItsCursorAreOneTransaction", async () => {
    await applyPage(page([item("c17-poll")], 1043), 0);
    const unstorable = { ...item("prose-yesno"), notified: (() => 1) as unknown as JsonValue };   // a value IndexedDB cannot clone
    await expect(applyEvent(1044, { item: unstorable })).rejects.toThrow();
    expect(await cache.cursor()).toBe(1043);                                      // the cursor did not move without its item
    expect((await cache.read()).items.map((i) => i.id)).toEqual(["qna:2b3b5c56de32"]);
    expect(await applyEvent(1044, { item: item("prose-yesno") })).toBe(true);
    expect(await cache.cursor()).toBe(1044);
  });

  // InboxStoreContractTests.aPageIsOneTransaction: a page that fails part way writes nothing.
  it("aPageIsOneTransaction", async () => {
    const unstorable = { ...item("prose-yesno"), notified: (() => 1) as unknown as JsonValue };
    await expect(applyPage(page([item("c17-poll"), unstorable], 1044), 0)).rejects.toThrow();
    expect(await cache.read()).toEqual({ cursor: 0, items: [], counts: null, health: null, roster: null, syncedAt: null });
  });

  it("a page that fails leaves what an earlier page wrote, and a replacement that fails leaves it too", async () => {
    const first = page([poll("a")], 5, { health: HEALTH, roster: [device("7c1e2b9a40d3", "iPhone")], syncedAt: T0 });
    await applyPage(first, 0);
    const before = await cache.read();
    const other: Counts = { unread: 9, blocking: 9, rest: 0, badge: 9, check: 0, unreachable: {} };
    await expect(applyPage(page([poll("b"), uncloneable()], 9, { counts: other, syncedAt: T0 + 1 }), 5)).rejects.toThrow();
    expect(await cache.read()).toEqual(before);
    await expect(replaceAll([poll("b"), uncloneable()], 50, T0 + 1)).rejects.toThrow();
    expect(await cache.read()).toEqual(before);
    expect(before.items.map((kept) => kept.id)).toEqual(["qna:aaaaaaaaaaaa"]);
  });

  it("a write that fails rejects with the error that failed it", async () => {
    await expect(applyEvent(1, { item: uncloneable() })).rejects.toMatchObject({ name: "DataCloneError" });
  });

  // A replacement's one transaction is over the outbox and the drafts too: it reads them for the items whose words they
  // hold and it did not bring (`owed`; C1.6, CC-195).
  it("each write opens one transaction: a stand, a page, an event and a pruning over the store cache alone, a replacement over the outbox and the drafts too", async () => {
    const opened = vi.spyOn(db, "transaction");
    // The stand is one too: it reads the epoch and the cursor, and gives a store without an epoch its own.
    const stand = await cache.stand();
    expect((await cache.applyPage(page([item("c17-poll")], 1043, { health: HEALTH, syncedAt: T0 }), stand)).written).toBe(true);
    expect((await cache.applyEvent(1044, { item: item("prose-yesno"), device: device("7c1e2b9a40d3", "iPhone") }, { ...stand, cursor: 1043 })).written).toBe(true);
    expect((await cache.applyEvent(1045, {}, { ...stand, cursor: 1044 })).written).toBe(true);
    expect(await cache.replaceAll([item("c17-poll")], 1050, T0, stand)).not.toBeNull();
    await cache.pruneStale(T0 + CACHE_MAX_AGE_MS + 1);
    const narrow = ["cache", "readwrite"];
    expect(opened.mock.calls).toEqual([narrow, narrow, narrow, narrow, [["cache", "outbox", "drafts"], "readwrite"], narrow]);
    opened.mockRestore();
  });
});

describe("pages and events against the cursor", () => {
  // InboxStoreTests.appliesAPage.
  it("appliesAPage", async () => {
    const counts: Counts = { unread: 2, blocking: 2, rest: 0, badge: 1, check: 0, unreachable: {} };
    expect(await applyPage(page([item("c17-poll"), item("c17-positron")], 1043, { counts }), 0)).toBe(true);
    const kept = await cache.read();
    expect([kept.items.length, kept.cursor, await cache.cursor()]).toEqual([2, 1043, 1043]);
    expect(kept.counts).toEqual(counts);
    expect((await cache.itemByTag("2805c8d5d9dfcc11"))?.id).toBe("qna:2b3b5c56de32");
  });

  it("a page overtaken on its way writes nothing", async () => {
    await applyPage(page([item("c17-poll")], 1043), 0);
    expect(await applyPage(page([item("prose-yesno")], 1050), 0)).toBe(false);     // the cursor is 1043 now, not the 0 the page was asked from
    expect([await cache.cursor(), (await cache.read()).items.length]).toEqual([1043, 1]);
  });

  it("a page overtaken leaves the counts, the health, the roster and the time of the last sync", async () => {
    await applyPage(page([item("c17-poll")], 1043, { health: HEALTH, syncedAt: T0 }), 0);
    const before = await cache.read();
    const late = page([], 1050, {
      counts: { unread: 0, blocking: 0, rest: 0, badge: 0, check: 0, unreachable: {} }, health: decodeHealth({}),
      roster: [device("111111111111", "iPad")], syncedAt: T0 + 5,
    });
    expect(await applyPage(late, 0)).toBe(false);
    expect(await cache.read()).toEqual(before);
  });

  it("an event the cursor has passed is left alone", async () => {
    await applyPage(page([item("c17-poll")], 1043), 0);
    expect(await applyEvent(1043, { item: item("c17-poll", { ask: "older" }) })).toBe(false);
    expect((await cache.read()).items[0]!.ask).toBe(item("c17-poll").ask);
    expect(await applyEvent(1042, { device: device("111111111111", "iPad") })).toBe(false);
    expect((await cache.read()).roster).toEqual([]);
    expect(await cache.cursor()).toBe(1043);
  });

  it("an item that leaves the stream leaves the cache", async () => {
    await applyPage(page([item("c17-poll")], 1043), 0);
    await applyEvent(1044, { item: item("c17-poll", { stream: null, state: "answered" }) });
    expect((await cache.read()).items).toEqual([]);
    expect(await cache.cursor()).toBe(1044);
  });

  it("a page takes its items in the order served: the later snapshot of an item stands, and one that left is gone", async () => {
    const first = poll("a"), changed = poll("a", { rev: 2, ask: "Both, then?" });
    const left = poll("b", { stream: null, state: "answered" });
    await applyPage(page([first, poll("b"), changed, left], 7), 0);
    expect((await cache.read()).items).toEqual([cachedForm(changed)]);
  });

  it("aRosterEventReplacesItsDeviceOrJoins", async () => {
    const phone = device("7c1e2b9a40d3", "iPhone"), pad = device("111111111111", "iPad", { platform: "ipados" });
    await applyPage(page([], 10, { roster: [phone, pad] }), 0);
    const revoked = device("7c1e2b9a40d3", "iPhone", { state: "revoked", revoked_at: "2026-11-07T22:20:05.000Z" });
    expect(await applyEvent(11, { device: revoked })).toBe(true);
    expect((await cache.read()).roster).toEqual([revoked, pad]);                  // in its own place, the other untouched
    const browser = device("222222222222", "Firefox", {
      platform: "web", key_storage: "webcrypto", roster_guard: "none", roster_key_sha256: null,
    });
    expect(await applyEvent(12, { device: browser })).toBe(true);
    expect((await cache.read()).roster).toEqual([revoked, pad, browser]);
    expect(await cache.cursor()).toBe(12);
  });

  it("a roster event before any roster is kept begins one", async () => {
    const phone = device("7c1e2b9a40d3", "iPhone");
    expect(await applyEvent(1, { device: phone })).toBe(true);
    expect((await cache.read()).roster).toEqual([phone]);
  });

  it("an event that carries neither an item nor a device moves the cursor alone", async () => {
    await applyPage(page([item("c17-poll")], 1043), 0);
    const before = await cache.read();
    expect(await applyEvent(1044, {})).toBe(true);
    expect(await cache.read()).toEqual({ ...before, cursor: 1044 });
  });

  it("advanceNeverMovesTheCursorBack", async () => {
    await advance(7);
    expect(await cache.cursor()).toBe(7);
    await advance(5);
    expect(await cache.cursor()).toBe(7);
    await advance(7);
    expect(await cache.cursor()).toBe(7);
    await advance(8);
    expect(await cache.cursor()).toBe(8);
    expect(await cache.read()).toEqual({ ...EMPTY, cursor: 8 });
  });
});

describe("what a page carries and what it leaves (7.3)", () => {
  // InboxStoreContractTests.aPageKeepsWhatItDoesNotCarry. A page here always carries its counts and its roster
  // (C2.4), so what it may not carry is its health and the time of a sync that reached head; the audit's
  // checkpoint is the store audit's, and no part of the cache.
  it("aPageKeepsWhatItDoesNotCarry", async () => {
    const phone = device("7c1e2b9a40d3", "iPhone");
    const counts: Counts = { unread: 3, blocking: 1, rest: 2, badge: 1, check: 0, unreachable: { Clio: 2 } };
    await applyPage(page([], 20, { roster: [phone], counts, health: HEALTH, syncedAt: T0 }), 0);
    expect(await applyPage(page([], 27, { roster: [phone], counts }), 20)).toBe(true);
    const kept = await cache.read();
    expect([kept.cursor, kept.syncedAt]).toEqual([27, T0]);                       // the cursor is the page's next
    expect([kept.roster, kept.counts, kept.health]).toEqual([[phone], counts, HEALTH]);
    await applyPage(page([], 28, { roster: [], counts }), 27);
    expect((await cache.read()).roster).toEqual([]);
    // Where the Swift's store takes a page whose next is below its cursor, this one never moves the cursor back (7.8).
    expect(await applyPage(page([], 7, { roster: [phone], counts }), 28)).toBe(false);
    expect([(await cache.read()).cursor, (await cache.read()).roster]).toEqual([28, []]);
  });

  it("healthIsKeptWhenAPageBringsNone", async () => {
    await applyPage(page([], 1, { health: HEALTH }), 0);
    await applyPage(page([], 2), 1);
    expect((await cache.read()).health).toEqual(HEALTH);
    const later = decodeHealth({ at: "2026-11-07T22:21:05.000Z" });
    await applyPage(page([], 3, { health: later }), 2);
    expect((await cache.read()).health).toEqual(later);
  });

  it("the counts and the roster are the last page's", async () => {
    const phone = device("7c1e2b9a40d3", "iPhone");
    await applyPage(page([], 1, { roster: [phone] }), 0);
    const other: Counts = { unread: 44, blocking: 12, rest: 32, badge: 9, check: 1, unreachable: { clio: 11 } };
    await applyPage(page([], 2, { counts: other, roster: [] }), 1);
    const kept = await cache.read();
    expect([kept.counts, kept.roster]).toEqual([other, []]);
  });

  // InboxStoreContractTests.metaValues, for the five keys of this store: each value comes back under its key,
  // the keys are stored under their own names, and a key that is not kept reads as none (the cursor as 0).
  it("metaValues", async () => {
    expect(await cache.read()).toEqual(EMPTY);
    expect(await cache.cursor()).toBe(0);
    const phone = device("7c1e2b9a40d3", "iPhone");
    await applyPage(page([], 41, { roster: [phone], health: HEALTH, syncedAt: T0 }), 0);
    const kept = await records(db);
    expect([...kept.keys()].sort()).toEqual(["counts", "cursor", "epoch", "health", "roster", "synced_at"]);
    expect([kept.get("cursor"), kept.get("counts"), kept.get("health"), kept.get("roster"), kept.get("synced_at")])
      .toEqual([41, COUNTS, HEALTH, [phone], T0]);
    expect(await cache.read()).toEqual({ cursor: 41, items: [], counts: COUNTS, health: HEALTH, roster: [phone], syncedAt: T0 });
  });

  it("an item is kept under item: and its id", async () => {
    await applyPage(page([item("c17-poll"), item("c17-positron")], 1043), 0);
    const kept = await records(db);
    expect([...kept.keys()].sort()).toEqual(["counts", "cursor", "epoch", "item:qna:2b3b5c56de32", "item:qna:7d0e4b1c9a2f", "roster"]);
    expect(kept.get("item:qna:2b3b5c56de32")).toEqual(cachedForm(item("c17-poll")));
  });
});

describe("a resync, a search by tag, and the seven days", () => {
  it("replaceAllKeepsOnlyTheOpenItemsOfTheStream", async () => {
    const phone = device("7c1e2b9a40d3", "iPhone");
    await applyPage(page([poll("a"), poll("b")], 20, { roster: [phone], health: HEALTH, syncedAt: T0 }), 0);
    // An open item hera lists and no run of the stream holds is not kept.
    const outside = poll("d", { stream: null });
    await replaceAll([poll("b", { rev: 2 }), poll("c"), outside], 12, T0 + 60_000);
    const kept = await cache.read();
    expect(kept.items).toEqual([cachedForm(poll("b", { rev: 2 })), cachedForm(poll("c"))]);
    expect([kept.cursor, kept.syncedAt]).toEqual([12, T0 + 60_000]);              // the cursor is the head, though it was past it
    expect([kept.counts, kept.health, kept.roster]).toEqual([COUNTS, HEALTH, [phone]]);   // left for the sync that follows
  });

  // InboxStoreContractTests.aResyncKeepsWhatIsTheDevicesOwn. A resync writes
  // the store `cache` alone, so what is the device's own stands through it
  // by construction; here it is read after the resync: the opened mark, the
  // journal's row, the alarm and the audit's checkpoint, and every record of
  // every other store as it was. The Swift's messages and holds, and the
  // history its resync is handed, are not kept here (7.3): the item that
  // left is in no run and is not kept.
  it("aResyncKeepsWhatIsTheDevicesOwn", async () => {
    const ago = (days: number): string => formatWireTime(T0 - days * 86_400_000);
    const marks = new MarksStore(db, () => T0), journal = new Journal(db), audit = new SecurityState(db);
    const checkpoint = { seq: 905, hash: "d".repeat(64) };
    const alarm: DeviceAlarm = { id: "faceid", kind: "chainBroken", text: "The audit chain broke at record 9.", raised_at: ago(1), acknowledged_at: null,
      device_id: null, adopt: null };
    await applyPage(page([poll("a")], 10), 0);
    await audit.commit({ checkpoint, raise: [alarm] });
    await marks.markOpened("qna:bbbbbbbbbbbb");
    await journal.record("x", "answer", T0 - 86_400_000);
    const others = STORES.filter((name) => name !== "cache");
    const ofTheOthers = (): Promise<unknown[][]> => Promise.all(others.map((name) => requested<unknown[]>(db.transaction(name).objectStore(name).getAll())));
    const before = await ofTheOthers();
    const open = poll("b"), history = poll("c", { stream: null, state: "marked_read", reason: { code: "marked_read", text: "Marked read", at: ago(1) } });
    expect(await replaceAll([open, history], 2000, T0)).toBe(true);
    expect([await cache.item("qna:aaaaaaaaaaaa"), (await cache.read()).items, await cache.item("qna:cccccccccccc")]).toEqual([null, [cachedForm(open)], null]);
    expect(await cache.cursor()).toBe(2000);
    expect([[...await marks.opened()], await journal.contains("x"), (await audit.standing()).map((one) => one.id)]).toEqual([["qna:bbbbbbbbbbbb"], true, ["faceid"]]);
    expect(await audit.checkpoint()).toEqual(checkpoint);
    expect(await ofTheOthers()).toEqual(before);
  });

  // InboxStoreContractTests.theStreamAndTheHistory, its stream half. The
  // unread stream is every item whose `stream` is set, a value this build
  // does not list included: the cache gives those in the order of their
  // ids, and the order John reads them in is the stream model's over what
  // the cache gives (7.3), where the Swift's store sorts: by run, then
  // oldest `since`, then id. Since J82 the web's order is by section, then
  // newest `since`, then id, whatever the run, one this build does not list
  // among them: these five are questions all. Its history
  // half has no counterpart: the cache keeps no item that left the stream
  // (7.3), and each of the four reads as none.
  it("theStreamAndTheHistory", async () => {
    const ago = (days: number): string => formatWireTime(T0 - days * 86_400_000);
    const inRun = (letter: string, run: string, since: string): Item => poll(letter, { stream: run, since });
    const left = (digit: string, at: string): Item => poll(digit, { stream: null, state: "marked_read", reason: { code: "marked_read", text: "Marked read", at } });
    const a = inRun("a", "rest", ago(9)), b = inRun("b", "blocking", ago(1)), c = inRun("c", "blocking", ago(2)), d = inRun("d", "blocking", ago(1));
    const e = inRun("e", "urgent", ago(3));
    const gone = [left("1", ago(3)), left("2", ago(2)), left("3", ago(1)), left("0", ago(1))];
    await applyPage(page([a, b, c, d, e, ...gone], 9), 0);
    const kept = (await cache.read()).items;
    expect(kept).toEqual([a, b, c, d, e].map(cachedForm));
    const model = new StreamModel(() => T0);
    model.update(kept, null, null, NO_MARKS);
    const shown = model.view.get();
    expect([...shown.sections.questions, ...shown.sections.chats, ...shown.sections.notices].map(rowId)).toEqual([b, d, c, e, a].map((one) => one.id));
    for (const one of gone) expect(await cache.item(one.id), one.id).toBeNull();
    expect([await cache.item("qna:999999999999"), await cache.itemByTag("9999999999999999")]).toEqual([null, null]);
  });

  it("itemByTagFindsACachedItemAndNoOther", async () => {
    await applyPage(page([item("c17-poll"), item("c17-positron"), item("answered")], 1043), 0);
    expect(await cache.itemByTag("2805c8d5d9dfcc11")).toEqual(cachedForm(item("c17-poll")));
    expect((await cache.itemByTag("6a1d9e3f0b7c2e45"))?.id).toBe("qna:7d0e4b1c9a2f");
    expect(await cache.itemByTag("67c00ae649a44b04")).toBeNull();                 // the answered sample's tag: it is in no run
    expect(await cache.itemByTag("0000000000000000")).toBeNull();
    expect(await cache.itemByTag("qna:2b3b5c56de32")).toBeNull();                 // an id is no tag
    expect(await cache.itemByTag("")).toBeNull();
  });

  // What W2 needs of the cache (its plan's row N2): one item by its id, in one read of its own record.
  it("aCachedItemIsReadByItsId", async () => {
    await applyPage(page([item("c17-poll"), item("answered")], 1042), 0);
    const kept = await cache.item("qna:2b3b5c56de32");
    expect(kept).toEqual(cachedForm(item("c17-poll")));
    expect([item("c17-poll").context === null, kept?.context]).toEqual([false, null]);
    expect(await cache.item("qna:000000000000")).toBeNull();
    expect(await cache.item("qna:e1e2e3e4e5e6")).toBeNull();                      // the answered sample: it is in no run
    expect(await cache.item("2805c8d5d9dfcc11")).toBeNull();                      // a tag is no id
    // The cache's own mark comes with it, and a record that cannot be read fails the read as it fails every other.
    await applyEvent(1043, { superseded: "qna:2b3b5c56de32" });
    expect((await cache.item("qna:2b3b5c56de32"))?.superseded).toBe(true);
    await plant(db, "item:qna:2b3b5c56de32", { id: 7 });
    await expect(cache.item("qna:2b3b5c56de32")).rejects.toBeInstanceOf(DecodeError);
  });

  it("seven days without a sync empty the cache and its cursor", async () => {
    await applyPage({ ...page([item("c17-poll")], 1043), syncedAt: T0 }, 0);
    expect(await cache.pruneStale(T0 + CACHE_MAX_AGE_MS)).toBe(false);
    expect(await cache.pruneStale(T0 + CACHE_MAX_AGE_MS + 1)).toBe(true);
    expect(await cache.read()).toEqual({ cursor: 0, items: [], counts: null, health: null, roster: null, syncedAt: null });
  });

  it("the seven days are 604,800,000 ms, and a cache within them is left whole", async () => {
    expect(CACHE_MAX_AGE_MS).toBe(604_800_000);
    await applyPage(page([item("c17-poll")], 1043, { health: HEALTH, syncedAt: T0 }), 0);
    const before = await cache.read();
    expect(await cache.pruneStale(T0)).toBe(false);
    expect(await cache.pruneStale(T0 - 1000)).toBe(false);                        // a clock set back prunes nothing
    expect(await cache.read()).toEqual(before);
  });

  it("a cache that keeps no time of a sync, and none of its first page, is emptied at the next open", async () => {
    // A page that did not reach head and brought no time of its own: nothing says how old the cache is.
    await applyPage(page([item("c17-poll")], 1043), 0);
    expect((await cache.read()).syncedAt).toBeNull();
    expect(await cache.pruneStale(T0)).toBe(true);
    expect(await cache.read()).toEqual(EMPTY);
    expect((await records(db)).size).toBe(0);
  });

  // The closing wave's S7 (the whole-branch review, engine 10).
  it("aFirstCatchUpThatDidNotReachHeadKeepsThePagesItApplied", async () => {
    // Two pages short of head, read at T0 and a minute later: no sync has reached head, and the catch-up began at T0.
    await applyPage(page([poll("a")], 500, { at: T0 }), 0);
    await applyPage(page([poll("b")], 1000, { at: T0 + 60_000 }), 500);
    expect((await cache.read()).syncedAt).toBeNull();
    expect((await records(db)).get("started_at")).toBe(T0);
    // The next open, a day later, keeps them, and the catch-up goes on from the cursor.
    expect(await cache.pruneStale(T0 + 86_400_000)).toBe(false);
    expect([(await cache.read()).cursor, (await cache.read()).items.map((kept) => kept.id)]).toEqual([1000, ["qna:aaaaaaaaaaaa", "qna:bbbbbbbbbbbb"]]);
    // The seven days run from when the catch-up began, and end it like any cache no sync has confirmed.
    expect(await cache.pruneStale(T0 + CACHE_MAX_AGE_MS)).toBe(false);
    expect(await cache.pruneStale(T0 + CACHE_MAX_AGE_MS + 1)).toBe(true);
    expect((await records(db)).size).toBe(0);
  });

  it("onceASyncHasReachedHeadItsTimeAloneAgesTheCache", async () => {
    await applyPage(page([poll("a")], 500, { at: T0 }), 0);
    await applyPage(page([poll("b")], 1000, { at: T0 + 1, syncedAt: T0 + 1 }), 500);
    // Six days on, a page short of head: the time the catch-up began is still the first one's, and the sync's time decides.
    const sixDays = T0 + 6 * 86_400_000;
    await applyPage(page([poll("c")], 1500, { at: sixDays }), 1000);
    expect([(await records(db)).get("started_at"), (await records(db)).get("synced_at")]).toEqual([T0, T0 + 1]);
    expect(await cache.pruneStale(T0 + 1 + CACHE_MAX_AGE_MS)).toBe(false);
    expect(await cache.pruneStale(T0 + 2 + CACHE_MAX_AGE_MS)).toBe(true);
    // A time of the catch-up's beginning that cannot be read confirms nothing either.
    await applyPage(page([poll("a")], 500, { at: T0 }), 0);
    await plant(db, "started_at", "then");
    expect(await cache.pruneStale(T0)).toBe(true);
  });

  it("a time of the last sync that cannot be read confirms nothing", async () => {
    for (const kept of ["then", Number.NaN, Number.POSITIVE_INFINITY, T0 + 0.5, null]) {
      await applyPage(page([item("c17-poll")], 1043, { syncedAt: T0 }), 0);
      await plant(db, "synced_at", kept);
      expect(await cache.pruneStale(T0), String(kept)).toBe(true);
      expect(await cache.read(), String(kept)).toEqual(EMPTY);
    }
  });

  // J272 (CC-249). A page of a build before the flag kept a flagged session's item without hera's stamp, and no event brings an item again: this build
  // would show it as a row until it changed. Such a cache is known by its health, which that build kept without the word of whether hera has the flag.
  it("theCacheOfABuildThatKnewOfNoFlagIsGivenUpAtTheNextOpenAndOnceAlone", async () => {
    const { session_flags: _none, ...kept } = HEALTH;
    const others = async (): Promise<string> => JSON.stringify(await Promise.all(STORES.filter((name) => name !== "cache").map((name) => requested(db.transaction(name).objectStore(name).getAll()))));
    for (const name of STORES) {
      const tx = db.transaction(name, "readwrite");
      if (name !== "cache") tx.objectStore(name).put({ of: name }, "his");
      await committed(tx);
    }
    const his = await others();
    await applyPage(page([item("c17-poll")], 1043, { health: HEALTH, syncedAt: T0 }), 0);
    await plant(db, "health", kept);
    expect(await cache.pruneStale(T0)).toBe(true);
    expect([await cache.read(), (await records(db)).size, await others()]).toEqual([EMPTY, 0, his]);
    // What this build keeps says one or the other, also under a gateway that sends no such word; and a cache with no health yet says nothing of it.
    for (const health of [HEALTH, { ...HEALTH, session_flags: true }, null]) {
      await cache.empty();
      await applyPage(page([item("c17-poll")], 1043, { health, syncedAt: T0 }), 0);
      const before = await cache.read();
      expect([await cache.pruneStale(T0), await cache.read()], JSON.stringify(health?.session_flags)).toEqual([false, before]);
    }
  });

  // What the sync engine asks before its first page (net/sync.ts: a fresh cache is resynced, and never walked from 0).
  it("theTimeASyncConfirmedTheCacheIsReadByItself", async () => {
    // None in a new store, and none from a page short of head, whatever cursor and time of its reading it keeps.
    expect(await cache.syncedAt()).toBeNull();
    await applyPage({ ...page([item("c17-poll")], 500), at: T0 }, 0);
    expect([await cache.cursor(), await cache.syncedAt()]).toEqual([500, null]);
    // A page that reached head keeps its time, and so does a resync's replacement, also at a head of 0.
    await applyPage(page([], 1043, { syncedAt: T0 + 1 }), 500);
    expect(await cache.syncedAt()).toBe(T0 + 1);
    await replaceAll([], 0, T0 + 2);
    expect([await cache.cursor(), await cache.syncedAt()]).toEqual([0, T0 + 2]);
    // An emptied cache keeps none; and a time no call here wrote fails the read, as every record does.
    await cache.empty();
    expect(await cache.syncedAt()).toBeNull();
    await plant(db, "synced_at", "then");
    await expect(cache.syncedAt()).rejects.toThrow(DecodeError);
  });

  // InboxStoreTests.wipeLeavesNothing, for the cache's part; the wipe itself is db.test.ts's.
  it("wipeLeavesNothing", async () => {
    await applyPage(page([item("c17-poll")], 7, { syncedAt: T0 }), 0);
    await wipeAll(db);
    expect(await cache.read()).toEqual(EMPTY);
    expect(await cache.cursor()).toBe(0);
    expect(await cache.itemByTag("2805c8d5d9dfcc11")).toBeNull();
  });
});

describe("what the cache gives back", () => {
  // InboxStoreContractTests.textComesBackAsItWent, for the item; the cache keeps no message and no draft (7.3).
  it("whatTheCacheGivesBackIsWhatWasServed", async () => {
    const served = item("c17-poll", { ask: " cafe\u0301\u200B / \"x\"\t" });
    served.asker = { ...served.asker, title: "caf\u00E9-steward " };
    served.options = (served.options ?? []).map((option, index) => (index === 0 ? { ...option, label: "\uFEFFA\u0301" } : option));
    const phone = device("7c1e2b9a40d3", "iPhone");
    const counts: Counts = { unread: 3, blocking: 1, rest: 2, badge: 1, check: 0, unreachable: { "Cli\u00F3": 2 } };
    await applyPage(page([served, item("c17-steward"), item("prose-chat")], 1043, { counts, health: HEALTH, roster: [phone], syncedAt: T0 }), 0);

    const back = await cache.itemByTag(served.tag);
    expect(units(back?.ask)).toEqual(units(" cafe\u0301\u200B / \"x\"\t"));
    expect(units(back?.ask)).toEqual([0x20, 0x63, 0x61, 0x66, 0x65, 0x301, 0x200B, 0x20, 0x2F, 0x20, 0x22, 0x78, 0x22, 0x09]);
    expect(units(back?.asker.title)).toEqual(units("caf\u00E9-steward "));
    expect(units(back?.options?.[0]?.label)).toEqual([0xFEFF, 0x41, 0x301]);

    const kept = await cache.read();
    expect(kept).toEqual({
      cursor: 1043,
      // In the order of their ids.
      items: [cachedForm(item("prose-chat")), cachedForm(served), cachedForm(item("c17-steward"))],
      counts, health: HEALTH, roster: [phone], syncedAt: T0,
    });
    expect(kept.items.map((i) => i.id)).toEqual(["chat:0a1b2c3d-1794000000", "qna:2b3b5c56de32", "stq:nix-steward:nix-4"]);
    expect(Object.keys(kept.counts?.unreachable ?? {})).toEqual(["Cli\u00F3"]);
  });

  it("the cache outlives the connection that wrote it", async () => {
    const factory = new IDBFactory();
    const first = await openDb(factory);
    await new Cache(first).applyPage(page([item("c17-poll")], 1043, { health: HEALTH, syncedAt: T0 }), await at(0, new Cache(first)));
    const written = await new Cache(first).read();
    first.close();
    expect(await new Cache(await openDb(factory)).read()).toEqual(written);
    expect(written.cursor).toBe(1043);
  });

  it("a record no call of the cache wrote fails the read, and is never passed over", async () => {
    await applyPage(page([item("c17-poll")], 1043), 0);
    const kept = (await records(db)).get("item:qna:2b3b5c56de32") as JsonObject;
    await plant(db, "item:qna:2b3b5c56de32", { ...kept, since: "yesterday" });
    await expect(cache.read()).rejects.toBeInstanceOf(DecodeError);
    await expect(cache.itemByTag("2805c8d5d9dfcc11")).rejects.toBeInstanceOf(DecodeError);
    // The error names the place and never the value.
    await expect(cache.read()).rejects.toMatchObject({ kind: "dataCorrupted", path: "item.since" });

    await plant(db, "item:qna:2b3b5c56de32", kept);
    expect((await cache.read()).items.length).toBe(1);
    for (const [key, value] of [["cursor", "1043"], ["cursor", -1], ["cursor", 1.5], ["counts", { unread: 1 }], ["roster", {}],
      ["roster", [7]], ["health", []], ["synced_at", "then"], ["synced_at", new Date(T0)], ["counts", new Map()]] as const) {
      const before = (await records(db)).get(key);
      await plant(db, key, value);
      await expect(cache.read(), key + " " + String(value)).rejects.toBeInstanceOf(DecodeError);
      if (before === undefined) {
        const tx = db.transaction("cache", "readwrite");
        tx.objectStore("cache").delete(key);
        await committed(tx);
      } else await plant(db, key, before);
    }
    expect((await cache.read()).cursor).toBe(1043);
  });

  it("a write over a cursor that cannot be read is refused, and writes nothing", async () => {
    await plant(db, "cursor", "1043");
    await expect(applyPage(page([item("c17-poll")], 1044), 1043)).rejects.toBeInstanceOf(DecodeError);
    await expect(applyEvent(1044, { item: item("c17-poll") })).rejects.toBeInstanceOf(DecodeError);
    await expect(advance(1044)).rejects.toBeInstanceOf(DecodeError);
    await expect(cache.cursor()).rejects.toBeInstanceOf(DecodeError);
    expect([...(await records(db)).entries()]).toEqual([["cursor", "1043"]]);
  });
});

// The closing wave's S3 (the whole-branch review, engine 2 and 4): the store
// is every tab's, so a write is conditional on where its writer stands.
describe("writers and where they stand (7.8)", () => {
  it("aStandGivesAStoreWithoutAnEpochItsOwnAndKeepsTheOneItHas", async () => {
    expect((await records(db)).has("epoch")).toBe(false);
    const first = await cache.stand();
    expect(first.cursor).toBe(0);
    expect(first.epoch).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect((await records(db)).get("epoch")).toBe(first.epoch);
    // Every writer that begins reads the same epoch, another tab's connection too, and the cursor as it stands.
    await applyEvent(7, { item: poll("a") });
    const other = new Cache(db);
    expect(await other.stand()).toEqual({ epoch: first.epoch, cursor: 7 });
    // The epoch is no part of what the cache gives its reader.
    expect(Object.keys(await cache.read())).toEqual(["cursor", "items", "counts", "health", "roster", "syncedAt"]);
    // An epoch that is no text is a record no call here wrote.
    await plant(db, "epoch", 7);
    await expect(cache.stand()).rejects.toMatchObject({ message: "dataCorrupted at epoch" });
  });

  it("aWriteTellsAnEventTheCacheHasFromACacheReplacedUnderItsWriter", async () => {
    const a = await cache.stand();
    // Another writer, which stands in the same cache, takes event 5.
    expect(await cache.applyEvent(5, { item: poll("a") }, a)).toEqual({ written: true, epoch: a.epoch, cursor: 0 });
    // The first has the event too, from its own stream: the cache is at 5 already, nothing is written, and nothing moved under it.
    const had = await cache.applyEvent(5, { item: poll("a", { ask: "older" }) }, a);
    expect(had).toEqual({ written: false, epoch: a.epoch, cursor: 5 });
    expect(movedUnder(a, had)).toBe(false);
    expect((await cache.read()).items[0]?.ask).toBe(poll("a").ask);
    // An event above the cursor is written by a writer that stands behind it: the cursor only moves forward.
    expect((await cache.applyEvent(6, { item: poll("b") }, a)).written).toBe(true);
    expect((await cache.applyEvent(4, {}, a)).written).toBe(false);
    expect(await cache.cursor()).toBe(6);
  });

  it("aWriteIsNeverMadeIntoACacheThatIsNotTheWriters", async () => {
    const writer = await cache.stand();
    await cache.applyPage(page([poll("a")], 10), writer);
    const at10 = { ...writer, cursor: 10 };
    // Another tab replaces the cache whole: a new epoch, and here a cursor that is behind the writer's.
    const replaced = await cache.replaceAll([poll("c")], 3, T0, await cache.stand());
    expect(replaced?.cursor).toBe(3);
    expect(replaced?.epoch).not.toBe(writer.epoch);
    const before = await records(db);
    for (const found of [
      await cache.applyEvent(11, { item: poll("b") }, at10),
      await cache.applyEvent(12, {}, at10),
      await cache.applyPage(page([poll("b")], 20), at10),
      await cache.applyPage(page([poll("b")], 20), { ...writer, cursor: 3 }),
    ]) {
      expect(found).toEqual({ written: false, epoch: replaced?.epoch, cursor: 3 });
      expect(movedUnder(at10, found)).toBe(true);
    }
    expect(await cache.replaceAll([poll("b")], 50, T0, at10)).toBeNull();
    expect(await records(db)).toEqual(before);

    // The store is emptied, as by a later pairing's commit: it holds no epoch, and no writer of an earlier cache writes into it.
    await wipeAll(db);
    const emptied = await cache.applyEvent(4, { item: poll("b") }, replaced!);
    expect(emptied).toEqual({ written: false, epoch: "", cursor: 0 });
    expect(movedUnder(replaced!, emptied)).toBe(true);
    expect(await cache.replaceAll([poll("b")], 50, T0, replaced!)).toBeNull();
    expect(await cache.read()).toEqual(EMPTY);
    // The next writer to take a stand gives it a new epoch, which is none of the earlier ones.
    const next = await cache.stand();
    expect([writer.epoch, replaced?.epoch]).not.toContain(next.epoch);
  });

  // SR1 of the residual round (S3, the cursor never moves back): a resync's replacement was conditional on
  // the epoch alone, and took the cursor to its head wherever another writer had brought it meanwhile.
  it("aReplacementNeverTakesTheCursorBackFromAnotherWriter", async () => {
    // A writer that stands at 12 asks hera for the open items. While they are on their way another writer of
    // the same cache, a tab whose stream is open, brings the cursor to 1003: past the head they were read at.
    const writer = await cache.stand();
    await cache.applyPage(page([poll("a")], 12), writer);
    const at12 = { ...writer, cursor: 12 };
    await cache.applyPage(page([poll("b")], 1003), at12);
    const before = await records(db);
    // The replacement at head 1002 would put back what the cache is past: it is not made, and resolves as for a cache that moved.
    expect(await cache.replaceAll([poll("a"), poll("c")], 1002, T0, at12)).toBeNull();
    expect(await records(db)).toEqual(before);
    // A head at the stored cursor, or past it, takes nothing back: the replacement is made, under a new epoch.
    const made = await cache.replaceAll([poll("c")], 1003, T0, at12);
    expect([made?.cursor, made?.epoch === writer.epoch, (await cache.read()).items.map((kept) => kept.id), await cache.cursor()]).toEqual([1003, false, [poll("c").id], 1003]);

    // Where hera's own log has gone back, the stored cursor is still where the writer stands, above hera's
    // head, and hera answers it 410: the replacement at the lower head is the way out, and is made.
    const stood = await cache.stand();
    const back = await cache.replaceAll([poll("a")], 100, T0 + 1, stood);
    expect([back?.cursor, back?.epoch === stood.epoch, await cache.cursor(), (await cache.read()).items.map((kept) => kept.id)]).toEqual([100, false, 100, [poll("a").id]]);
    // And so where the cursor is behind its writer, which a replacement repairs.
    const ahead = { ...(await cache.stand()), cursor: 500 };
    expect((await cache.replaceAll([], 50, T0 + 2, ahead))?.cursor).toBe(50);
    expect(await cache.cursor()).toBe(50);
  });

  it("aCursorBehindItsWriterIsACacheThatMoved", async () => {
    // The same epoch, and a cursor below the writer's own: only a writer that kept no rule could have made it, and nothing is written over it.
    const writer = await cache.stand();
    await cache.applyPage(page([poll("a")], 10), writer);
    await plant(db, "cursor", 4);
    const found = await cache.applyEvent(11, { item: poll("b") }, { ...writer, cursor: 10 });
    expect(found).toEqual({ written: false, epoch: writer.epoch, cursor: 4 });
    expect(movedUnder({ ...writer, cursor: 10 }, found)).toBe(true);
    expect(await cache.cursor()).toBe(4);
  });
});

// The closing wave's S7 (the whole-branch review, engine 6).
describe("a cache that cannot be read (7.3)", () => {
  it("emptyClearsTheCacheAndNoOtherStore", async () => {
    await applyPage(page([item("c17-poll")], 1043, { health: HEALTH, syncedAt: T0 }), 0);
    // A record in each of the other eight stores, the key's among them.
    for (const name of STORES) {
      if (name === "cache") continue;
      const tx = db.transaction(name, "readwrite");
      tx.objectStore(name).put({ kept: name }, name === "key" ? "active" : "x");
      await committed(tx);
    }
    // Every record of the eight, as one text.
    const others = async (): Promise<string> => {
      const names = STORES.filter((name) => name !== "cache");
      const tx = db.transaction(names);
      return JSON.stringify(await Promise.all(names.map((name) => requested(tx.objectStore(name).getAll()))));
    };
    const before = await others();
    await plant(db, "item:qna:2b3b5c56de32", { id: 7 });
    await expect(cache.read()).rejects.toBeInstanceOf(DecodeError);
    await cache.empty();
    // Nothing of the cache is left, its epoch neither, and the key and every other store are as they were.
    expect((await records(db)).size).toBe(0);
    expect(await cache.read()).toEqual(EMPTY);
    expect(await others()).toBe(before);
    expect(before).toContain('{"kept":"key"}');
  });

  it("theRosterIsReadByItself", async () => {
    const phone = device("7c1e2b9a40d3", "iPhone");
    expect(await cache.roster()).toBeNull();
    await applyPage(page([item("c17-poll")], 1043, { roster: [phone] }), 0);
    // An item that cannot be read costs the roster's reader nothing.
    await plant(db, "item:qna:2b3b5c56de32", { id: 7 });
    expect(await cache.roster()).toEqual([phone]);
    await plant(db, "roster", {});
    await expect(cache.roster()).rejects.toBeInstanceOf(DecodeError);
  });
});

// The closing wave's S5 (the whole-branch review, bytes 4): an update to a
// kept item that could not be read marks the kept snapshot.
describe("a kept snapshot whose update could not be read (C0.2)", () => {
  it("anUpdateThatCannotBeReadMarksTheKeptSnapshotUntilAReadableOneArrives", async () => {
    await applyPage(page([poll("a"), poll("b")], 10), 0);
    expect((await cache.read()).items.map((kept) => [kept.id, kept.superseded, hasUnknownValues(kept)])).toEqual([["qna:aaaaaaaaaaaa", false, false], ["qna:bbbbbbbbbbbb", false, false]]);
    // Event 11 is a snapshot of the first that could not be read: the kept one is marked, in the transaction that moves the cursor.
    expect(await applyEvent(11, { superseded: "qna:aaaaaaaaaaaa" })).toBe(true);
    const marked = await cache.read();
    expect(marked.cursor).toBe(11);
    expect(marked.items.map((kept) => [kept.id, kept.superseded, hasUnknownValues(kept)])).toEqual([["qna:aaaaaaaaaaaa", true, true], ["qna:bbbbbbbbbbbb", false, false]]);
    // Nothing else of the snapshot changed.
    expect({ ...marked.items[0], superseded: false }).toEqual(cachedForm(poll("a")));
    expect((await cache.itemByTag("a".repeat(16)))?.superseded).toBe(true);
    // An event the cache has already marks nothing.
    expect(await applyEvent(11, { superseded: "qna:bbbbbbbbbbbb" })).toBe(false);
    expect((await cache.read()).items[1]?.superseded).toBe(false);
    // A readable snapshot takes the marked one's place, and the mark with it.
    expect(await applyEvent(12, { item: poll("a", { ask: "read again" }) })).toBe(true);
    expect((await cache.read()).items.map((kept) => [kept.ask, kept.superseded])[0]).toEqual(["read again", false]);
    // An item the cache does not keep is not made by the mark: the cursor moves alone.
    expect(await applyEvent(13, { superseded: "qna:cccccccccccc" })).toBe(true);
    expect([(await cache.read()).cursor, (await cache.read()).items.length]).toEqual([13, 2]);
  });

  it("aPageMarksWhatItsLastSnapshotOfAnItemCouldNotBeRead", async () => {
    await applyPage(page([poll("a"), poll("b"), poll("c")], 10), 0);
    // The page's events, in order: a's snapshot that could not be read; b's readable one, and then one that could not be read;
    // c's that could not be read, and then a readable one; and d's, which the cache never kept, that could not be read.
    const write = page([poll("b", { ask: "b in the page" }), poll("c", { ask: "c in the page" })], 20,
      { superseded: ["qna:aaaaaaaaaaaa", "qna:bbbbbbbbbbbb", "qna:dddddddddddd"] });
    expect(await applyPage(write, 10)).toBe(true);
    expect((await cache.read()).items.map((kept) => [kept.id, kept.ask, kept.superseded])).toEqual([
      ["qna:aaaaaaaaaaaa", poll("a").ask, true],
      ["qna:bbbbbbbbbbbb", "b in the page", true],
      ["qna:cccccccccccc", "c in the page", false],
    ]);
    // A page overtaken on its way marks nothing.
    expect(await applyPage(page([], 30, { superseded: ["qna:cccccccccccc"] }), 10)).toBe(false);
    expect((await cache.read()).items[2]?.superseded).toBe(false);
    // The served form of an item never carries the mark, whatever its document says.
    expect(cachedForm(item("c17-poll"))?.superseded).toBe(false);
  });
});

// The chat plan's row X1 (C1.6, C3.4): the write of a Positron snapshot takes
// the draft kept under its id, and every chat message that waits for it, out
// of the stores, in the transaction that writes the snapshot, and hands the
// removed records out once. The records are put here as the outbox keeps
// them, each with the id of the device it was given under.
describe("a Positron snapshot's write sweeps its draft and its waiting messages (C1.6)", () => {
  const CHAT = "chat:e6f7a8b9-1794060000", OTHER_CHAT = "chat:48d63b54-1793914207", POLL = "qna:2b3b5c56de32", POSITRON_POLL = "qna:7d0e4b1c9a2f";
  const DEVICE = "7c1e2b9a40d3", OTHER_DEVICE = "111111111111";
  const M1 = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", M2 = "7d3e9c1a-5b2f-4e8d-9a6c-1f2e3d4c5b6a";
  // A message of the other chat, the answer to the poll, and a message of the chat that another device left.
  const M3 = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", A1 = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", M4 = "9b8a7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d";
  const turned = item("chat-handover", { positron: true, withheld: true, rev: 2 });

  // An entry of the outbox: a message carries its words, an answer its key, its path and a digest.
  function entry(id: string, target: string, givenAt: string, kind: OutboxEntry["kind"]): OutboxEntry {
    const message = kind === "message";
    return {
      id, kind, target, key: message ? null : "1", condition: null, path: message ? null : "screen", digest: message ? null : "d".repeat(64),
      text: message ? "WAITING WORDS " + id : null, title: target, run: "rest", given_at: givenAt, hold_ms: 5000,
      shown_message_id: message ? "m-2004" : null,
    };
  }

  async function put(name: StoreName, key: string, value: unknown): Promise<void> {
    const tx = db.transaction(name, "readwrite");
    tx.objectStore(name).put(value, key);
    await committed(tx);
  }

  // Every key, and every record, of a store of the test's own database, each from one transaction.
  function keysOf(name: StoreName): Promise<IDBValidKey[]> {
    return requested(db.transaction(name).objectStore(name).getAllKeys());
  }

  function recordsOf<T = unknown>(name: StoreName): Promise<T[]> {
    return requested(db.transaction(name).objectStore(name).getAll());
  }

  async function keep(waiting: OutboxEntry, deviceId: string = DEVICE): Promise<void> {
    await put("outbox", waiting.id, { ...waiting, device_id: deviceId });
  }

  // Two drafts, the chat's and the poll's; and five records of the outbox: two messages of the chat, the later one
  // put first, a message of another chat, an answer to the poll, and a message of the chat under another device's id.
  async function seed(): Promise<void> {
    await put("drafts", draftKey(CHAT), "half a thought");
    await put("drafts", draftKey(POLL), "kept");
    await keep(entry(M2, CHAT, "2026-11-07T22:20:06.000Z", "message"));
    await keep(entry(M1, CHAT, "2026-11-07T22:20:05.000Z", "message"));
    await keep(entry(M3, OTHER_CHAT, "2026-11-07T22:20:04.000Z", "message"));
    await keep(entry(A1, POLL, "2026-11-07T22:20:03.000Z", "answer"));
    await keep(entry(M4, CHAT, "2026-11-07T22:20:02.000Z", "message"), OTHER_DEVICE);
  }

  // The same stores in a database of their own.
  async function afresh(): Promise<void> {
    db = await openDb(new IDBFactory());
    cache = new Cache(db);
    await seed();
  }

  // The two stores the sweep reaches, whole: every key and every record of each.
  async function swept(): Promise<unknown[]> {
    return [await keysOf("drafts"), await recordsOf("drafts"), await keysOf("outbox"), await recordsOf("outbox")];
  }

  // What the sweep of the chat leaves and hands out: the poll's draft; the other chat's message and the poll's answer;
  // and the chat's three records, of which this device's two read as its entries, oldest first.
  async function sweptOfTheChat(label: string): Promise<void> {
    expect(await keysOf("drafts"), label).toEqual(["draft:qna:2b3b5c56de32"]);
    expect((await recordsOf<OutboxEntry>("outbox")).map((e) => e.target).sort(), label).toEqual(["chat:48d63b54-1793914207", "qna:2b3b5c56de32"]);
    const taken = cache.takeTurnedPositron();
    expect(taken, label).toHaveLength(3);
    expect(entriesOf(taken, DEVICE).map((e) => e.id), label).toEqual([M1, M2]);
    expect(cache.takeTurnedPositron(), label).toEqual([]);
  }

  it("aChatThatTurnsPositronTakesItsDraftAndItsWaitingMessagesOutOfTheStores", async () => {
    await seed();
    // The search below sees what it looks for: the words wait in the outbox.
    expect(JSON.stringify(await recordsOf("outbox"))).toContain("WAITING WORDS " + M1);
    expect(await applyEvent(1044, { item: turned })).toBe(true);
    expect(await keysOf("drafts")).toEqual(["draft:qna:2b3b5c56de32"]);
    expect((await recordsOf<OutboxEntry>("outbox")).map((e) => e.target).sort()).toEqual(["chat:48d63b54-1793914207", "qna:2b3b5c56de32"]);
    // The records as the store held them, another device's among them; this device's entries are read from them.
    const taken = cache.takeTurnedPositron();
    expect(taken).toContainEqual({ ...entry(M4, CHAT, "2026-11-07T22:20:02.000Z", "message"), device_id: OTHER_DEVICE });
    expect(taken).toHaveLength(3);
    const removed = entriesOf(taken, DEVICE);
    expect(removed.map((e) => [e.id, e.text])).toEqual([[M1, "WAITING WORDS " + M1], [M2, "WAITING WORDS " + M2]]);   // oldest first
    expect(cache.takeTurnedPositron()).toEqual([]);                                 // handed out once
    for (const name of STORES) expect(JSON.stringify(await recordsOf(name)), name).not.toContain("WAITING WORDS " + M1);
    // The snapshot itself was written, withheld, with the cursor that stands for it.
    expect([(await cache.item(CHAT))?.withheld, (await cache.item(CHAT))?.rev, await cache.cursor()]).toEqual([true, 2, 1044]);
  });

  it("everyWriteOfAPositronSnapshotSweepsAndAPersonalOneSweepsNothing", async () => {
    // A page, which also carries a personal item before the chat and a Positron poll after it, whose own draft goes too.
    await seed();
    await put("drafts", draftKey(POSITRON_POLL), "a thought on the shard");
    expect(await applyPage(page([item("c17-poll"), turned, item("c17-positron")], 1044), 0)).toBe(true);
    await sweptOfTheChat("applyPage");
    await afresh();
    expect(await replaceAll([turned], 1044, T0)).toBe(true);
    await sweptOfTheChat("replaceAll");
    // A Positron snapshot that is in no run of the stream is not kept, and sweeps all the same.
    await afresh();
    expect(await applyEvent(1044, { item: { ...turned, stream: null, state: "resolved_elsewhere" } })).toBe(true);
    expect(await cache.item(CHAT)).toBeNull();
    await sweptOfTheChat("applyEvent, out of the stream");

    // A personal snapshot of the chat: both drafts and all five records stay.
    await afresh();
    const before = await swept();
    expect(await applyEvent(1044, { item: item("chat-handover") })).toBe(true);
    expect(await swept()).toEqual(before);
    expect(cache.takeTurnedPositron()).toEqual([]);

    // A Positron item that is no chat, with a draft under its id and an answer that waits: the draft goes, and
    // the answer stays as it was, since only a chat's message is swept.
    await put("drafts", draftKey(POSITRON_POLL), "a thought on the shard");
    const answer = { ...entry("5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d", POSITRON_POLL, "2026-11-07T22:20:01.000Z", "answer"), device_id: DEVICE };
    await put("outbox", answer.id, answer);
    expect(await applyEvent(1045, { item: item("c17-positron") })).toBe(true);
    expect(await keysOf("drafts")).toEqual(["draft:chat:e6f7a8b9-1794060000", "draft:qna:2b3b5c56de32"]);
    expect(await recordsOf("outbox")).toHaveLength(6);
    expect(await recordsOf("outbox")).toContainEqual(answer);
    expect(cache.takeTurnedPositron()).toEqual([]);
  });

  it("aWriteThatFailsSweepsNothing", async () => {
    await seed();
    const before = await swept();
    await expect(applyPage(page([turned, uncloneable()], 1044), 0)).rejects.toThrow();
    await expect(replaceAll([turned, uncloneable()], 1044, T0)).rejects.toThrow();
    expect(await swept()).toEqual(before);
    expect(cache.takeTurnedPositron()).toEqual([]);
    expect(await cache.cursor()).toBe(0);
  });

  // The removed records join what is handed out only once their transaction has completed: here it is aborted
  // after the sweep has asked for the one message's deletion, and nothing was removed.
  it("aSweepWhoseTransactionAbortsRemovedNothingAndHandsNothingOut", async () => {
    await put("drafts", draftKey(CHAT), "half a thought");
    await keep(entry(M1, CHAT, "2026-11-07T22:20:05.000Z", "message"));
    const before = await swept();
    const stand = await cache.stand();
    const open = db.transaction.bind(db);
    let deletions = 0;
    const opened = vi.spyOn(db, "transaction").mockImplementation((names, mode) => {
      const tx = open(names, mode);
      const storeOf = tx.objectStore.bind(tx);
      tx.objectStore = (name: string): IDBObjectStore => {
        const store = storeOf(name);
        if (name !== "outbox") return store;
        const remove = store.delete.bind(store);
        store.delete = (key: IDBValidKey | IDBKeyRange): IDBRequest<undefined> => {
          const request = remove(key);
          deletions += 1;
          tx.abort();
          return request;
        };
        return store;
      };
      return tx;
    });
    await expect(cache.applyEvent(1044, { item: turned }, stand)).rejects.toMatchObject({ name: "AbortError" });
    opened.mockRestore();
    expect(deletions).toBe(1);
    expect(await swept()).toEqual(before);
    expect(cache.takeTurnedPositron()).toEqual([]);
    expect([await cache.item(CHAT), await cache.cursor()]).toEqual([null, 0]);
  });

  // A write that the cache does not make, since its writer stands elsewhere (7.8), is no write of the snapshot.
  it("aWriteSkippedByTheCursorOrTheEpochSweepsNothingAndHandsNothingOut", async () => {
    await seed();
    const before = await swept();
    expect(await applyPage(page([item("c17-poll")], 1043), 0)).toBe(true);
    // The cursor has passed the event, and the page was asked for from a cursor the cache has left.
    expect(await applyEvent(1043, { item: turned })).toBe(false);
    expect(await applyPage(page([turned], 1050), 0)).toBe(false);
    // The cache is another one than the writer read.
    const elsewhere = { epoch: "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a", cursor: 1043 };
    expect((await cache.applyEvent(1044, { item: turned }, elsewhere)).written).toBe(false);
    expect((await cache.applyPage(page([turned], 1050), elsewhere)).written).toBe(false);
    expect(await cache.replaceAll([turned], 1050, T0, elsewhere)).toBeNull();
    expect(await swept()).toEqual(before);
    expect(cache.takeTurnedPositron()).toEqual([]);
    expect(await cache.item(CHAT)).toBeNull();
  });

  // The pin of `each write opens one transaction: a stand, a page, an event and a pruning over the store cache
  // alone, a replacement over the outbox and the drafts too` stands for an event and a page that are handed no
  // Positron snapshot; one that is handed one opens its one transaction over the three stores, as a replacement
  // does whatever it is handed. (Until 2026-12-18 the two cases were titled `each write opens one transaction, over
  // the store cache alone` and `onlyAWriteHandedAPositronSnapshotOpensTheOutboxAndTheDrafts`, neither of which had
  // been true of a replacement since CC-195: audit-49, F5.)
  it("anEventOrAPageHandedAPositronSnapshotOpensTheOutboxAndTheDraftsTooAsEveryReplacementDoes", async () => {
    await seed();
    const stand = await cache.stand();
    const opened = vi.spyOn(db, "transaction");
    expect((await cache.applyEvent(1044, { item: item("chat-handover") }, stand)).written).toBe(true);
    expect((await cache.applyEvent(1045, { item: turned }, { ...stand, cursor: 1044 })).written).toBe(true);
    expect((await cache.applyPage(page([item("c17-poll"), item("c17-positron")], 1046), { ...stand, cursor: 1045 })).written).toBe(true);
    expect(await cache.replaceAll([item("c17-poll"), turned], 1050, T0, stand)).not.toBeNull();
    const wide = [["cache", "outbox", "drafts"], "readwrite"];
    expect(opened.mock.calls).toEqual([["cache", "readwrite"], wide, wide, wide]);
    opened.mockRestore();
  });

  // The parity pass's Task 30 (C1.6; the outbox fixes' residue M26, and S9's): beside the draft, the write of a
  // Positron snapshot takes the condition kept under its id, the words John typed on its letter sheet while it was a
  // personal item; and of an answer to it that waits in the outbox it takes the title, the one word of the item that
  // such a record carries, which becomes the item's id, as for an item that gave no title. All of it is in the
  // transaction that writes the snapshot, whatever device the record is of. The answer itself stays, and waits.
  const A2 = "5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d", A3 = "6b7c8d9e-0f1a-4b2c-9d3e-4f5a6b7c8d9e";
  const titled = (id: string, target: string, deviceId: string = DEVICE): OutboxEntry & { device_id: string } =>
    ({ ...entry(id, target, "2026-11-07T22:20:01.000Z", "answer"), title: "ares-pipeline", device_id: deviceId });

  it("theWriteOfAPositronSnapshotTakesItsConditionAndTheTitleOfAnAnswerThatWaitsForIt", async () => {
    await put("drafts", conditionKey(POSITRON_POLL), "only on gpu-3");
    await put("drafts", conditionKey(POLL), "only on the staging lock");
    await put("outbox", A1, titled(A1, POSITRON_POLL));
    await put("outbox", A2, titled(A2, POSITRON_POLL, OTHER_DEVICE));
    await put("outbox", A3, titled(A3, POLL));
    expect(await applyPage(page([item("c17-poll"), item("c17-positron")], 1044), 0)).toBe(true);
    expect(await keysOf("drafts")).toEqual([conditionKey(POLL)]);
    // Every other key of each record stands; the personal item's answer keeps its title.
    expect(await recordsOf("outbox")).toEqual([{ ...titled(A1, POSITRON_POLL), title: POSITRON_POLL }, { ...titled(A2, POSITRON_POLL, OTHER_DEVICE), title: POSITRON_POLL },
      titled(A3, POLL)]);
    // An answer is no message: none was removed, and none is handed out.
    expect(cache.takeTurnedPositron()).toEqual([]);
  });

  // At the start of a session nothing is written to the cache, so no write sweeps. A record may stand under the id of
  // an item the cache already holds as a Positron item all the same: a window that had not yet heard of the item's
  // turn wrote it after the write that swept, or a build before this one left it. So the session's start asks for
  // the sweep by itself (`sweepPositron`): one transaction over the three stores reads which items the cache holds
  // as Positron items, and takes out for each what a write of its snapshot takes out. The order is the database's:
  // the sweep is asked for before the session reads the outbox, and what was written before it is gone when it ends.
  it("aDraftOfAnItemThatTurnedPositronIsGoneAtTheSessionsStart", async () => {
    // The cache holds the personal poll, the Positron poll and the chat that turned Positron.
    expect(await applyPage(page([item("c17-poll"), item("c17-positron"), turned], 1044), 0)).toBe(true);
    // Written after that write: a draft and a condition under each item's id, and a message that waits for the chat.
    for (const id of [POLL, POSITRON_POLL, CHAT]) {
      await put("drafts", draftKey(id), "a draft of " + id);
      await put("drafts", conditionKey(id), "a condition of " + id);
    }
    await keep(entry(M1, CHAT, "2026-11-07T22:20:05.000Z", "message"));
    await keep(entry(M3, OTHER_CHAT, "2026-11-07T22:20:04.000Z", "message"));
    const kept = await records(db);
    const opened = vi.spyOn(db, "transaction");
    await cache.sweepPositron();
    expect(opened.mock.calls).toEqual([[["cache", "outbox", "drafts"], "readwrite"]]);
    opened.mockRestore();
    // The personal item's records stay, and so does the message of a chat the cache does not hold as a Positron chat.
    expect(await keysOf("drafts")).toEqual([conditionKey(POLL), draftKey(POLL)]);
    expect((await recordsOf<OutboxEntry>("outbox")).map((e) => e.id)).toEqual([M3]);
    // The removed message is handed out once, as after a write; and the cache itself is as it was.
    expect(entriesOf(cache.takeTurnedPositron(), DEVICE).map((e) => [e.id, e.text])).toEqual([[M1, "WAITING WORDS " + M1]]);
    expect(cache.takeTurnedPositron()).toEqual([]);
    expect(await records(db)).toEqual(kept);
    for (const name of STORES) for (const id of [POSITRON_POLL, CHAT]) for (const words of ["a draft of " + id, "a condition of " + id, "WAITING WORDS " + M1])
      expect(JSON.stringify(await recordsOf(name)), name).not.toContain(words);

    // A cache that holds no Positron item sweeps nothing; nor does an empty one.
    await afresh();
    await put("drafts", conditionKey(POSITRON_POLL), "only on gpu-3");
    const before = await swept();
    await cache.sweepPositron();
    expect(await applyPage(page([item("c17-poll")], 1044), 0)).toBe(true);
    await cache.sweepPositron();
    expect([await swept(), cache.takeTurnedPositron()]).toEqual([before, []]);
  });

  it("aPositronItemsStoredTitleIsEmptiedAtTheSessionsStart", async () => {
    expect(await applyPage(page([item("c17-poll"), item("c17-positron")], 1044), 0)).toBe(true);
    // Entered after that write, under the title the item's asker had while it was a personal item: this device's and another's.
    await put("outbox", A1, titled(A1, POSITRON_POLL));
    await put("outbox", A2, titled(A2, POSITRON_POLL, OTHER_DEVICE));
    await put("outbox", A3, titled(A3, POLL));
    await cache.sweepPositron();
    expect(await recordsOf("outbox")).toEqual([{ ...titled(A1, POSITRON_POLL), title: POSITRON_POLL }, { ...titled(A2, POSITRON_POLL, OTHER_DEVICE), title: POSITRON_POLL },
      titled(A3, POLL)]);
    expect(cache.takeTurnedPositron()).toEqual([]);
    // A second sweep finds every record under its item's id, and leaves each as it is.
    const withheld = await recordsOf("outbox");
    await cache.sweepPositron();
    expect(await recordsOf("outbox")).toEqual(withheld);
  });

  // The review of 2026-12-14 (C1.6; CC-195): a replacement is handed the open items alone, and hera says nothing there
  // of an item that left the stream in the events the resync passed over, which may have turned Positron first. A walk
  // would have been handed its snapshot and swept for it. So the replacement lists, in its own transaction, every
  // item whose words the two stores hold and it did not bring (`owed`), for the engine to ask hera of; and what hera
  // answered settles them (`settleOwed`).
  it("aReplacementOwesHerasWordOnEveryItemWhoseWordsTheStoresHoldAndItDidNotBring", async () => {
    await seed();
    // Beside seed's: a condition and no draft under a question's id, an answer the poll's title stands on, and an
    // answer under its item's own id, which holds no word of that item.
    await put("drafts", conditionKey(POSITRON_POLL), "only on gpu-3");
    await put("outbox", A2, titled(A2, POLL));
    await put("outbox", A3, { ...entry(A3, "qna:aaaaaaaaaaaa", "2026-11-07T22:20:01.000Z", "answer"), device_id: DEVICE });
    // Nothing is owed before any replacement, and a page or an event owes nothing.
    expect(await cache.owed()).toEqual([]);
    expect(await applyPage(page([item("c17-poll")], 1043), 0)).toBe(true);
    expect(await applyEvent(1044, { item: item("prose-yesno") })).toBe(true);
    expect(await cache.owed()).toEqual([]);
    const before = await swept();
    // The replacement brings the other chat, as a personal one: hera has said what it is. Every other id is owed, each
    // once, in the ids' order: the chat (a draft, and messages of two devices), the poll (a draft and a title) and the
    // question (a condition). The answer under its item's id owes nothing.
    expect(await replaceAll([item("chat-handover", { id: OTHER_CHAT })], 1050, T0)).toBe(true);
    expect(await cache.owed()).toEqual([CHAT, POLL, POSITRON_POLL]);
    // The list is a record of the cache, and names ids alone; the replacement itself swept nothing.
    expect((await records(db)).get("owed")).toEqual([CHAT, POLL, POSITRON_POLL]);
    expect([await swept(), cache.takeTurnedPositron()]).toEqual([before, []]);
    // It is not in what the page opens on, and a page and an event leave it as it is.
    expect((await cache.read()).items.map((kept) => kept.id)).toEqual([OTHER_CHAT]);
    expect(await applyPage(page([item("c17-poll")], 1051), 1050)).toBe(true);
    expect(await applyEvent(1052, { item: turned })).toBe(true);
    expect(await cache.owed()).toEqual([CHAT, POLL, POSITRON_POLL]);
  });

  it("aReplacementListsAnewAndOneThatIsNotMadeOrFailsListsNothing", async () => {
    await seed();
    const elsewhere = { epoch: "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a", cursor: 0 };
    expect(await cache.replaceAll([], 1050, T0, elsewhere)).toBeNull();
    await expect(replaceAll([uncloneable()], 1050, T0)).rejects.toThrow();
    expect([await cache.owed(), (await records(db)).has("owed")]).toEqual([[], false]);
    expect(await replaceAll([], 1050, T0)).toBe(true);
    expect(await cache.owed()).toEqual([OTHER_CHAT, CHAT, POLL]);
    // The next replacement reads the stores as they stand then: it brings the poll, the other chat's message has gone
    // meanwhile, and a draft has come under another id. Its list takes the place of the last.
    await requested(db.transaction("outbox", "readwrite").objectStore("outbox").delete(M3));
    await put("drafts", draftKey(POSITRON_POLL), "a thought on the shard");
    expect(await replaceAll([item("c17-poll")], 1060, T0)).toBe(true);
    expect(await cache.owed()).toEqual([CHAT, POSITRON_POLL]);
    // One that brings everything the stores hold words of, or finds them empty, deletes the key.
    expect(await replaceAll([item("c17-poll"), item("chat-handover"), item("c17-positron")], 1070, T0)).toBe(true);
    expect([await cache.owed(), (await records(db)).has("owed")]).toEqual([[], false]);
    // A Positron snapshot it brings is swept for by the same write, and is owed nothing.
    await afresh();
    expect(await replaceAll([turned], 1050, T0)).toBe(true);
    expect(await cache.owed()).toEqual([OTHER_CHAT, POLL]);
    expect(await keysOf("drafts")).toEqual([draftKey(POLL)]);
    // The list goes with the cache: emptied, or past its seven days, the next sync replaces it and lists anew.
    await cache.empty();
    expect(await cache.owed()).toEqual([]);
    expect(await replaceAll([], 1050, T0)).toBe(true);
    expect(await cache.owed()).toEqual([OTHER_CHAT, POLL]);
    expect(await cache.pruneStale(T0 + CACHE_MAX_AGE_MS + 1)).toBe(true);
    expect(await cache.owed()).toEqual([]);
  });

  it("settlingSweepsTheWordsOfEveryItemHeraDidNotNameAsPersonalAndKeepsTheOthers", async () => {
    await seed();
    await put("drafts", conditionKey(CHAT), "only after the handover");
    await put("outbox", A2, titled(A2, OTHER_CHAT));
    expect(await replaceAll([], 1050, T0)).toBe(true);
    expect(await cache.owed()).toEqual([OTHER_CHAT, CHAT, POLL]);
    const kept = await records(db);
    const opened = vi.spyOn(db, "transaction");
    // hera was asked of the two chats, and named neither as a personal one; the poll is not yet asked of.
    await cache.settleOwed([CHAT, OTHER_CHAT], []);
    expect(opened.mock.calls).toEqual([[["cache", "outbox", "drafts"], "readwrite"]]);
    opened.mockRestore();
    // Of the two chats the drafts and the condition are gone, and every message, whatever device it is of; the answer
    // that waits for one of them stays under its id; and the poll's records are as they were.
    expect(await keysOf("drafts")).toEqual([draftKey(POLL)]);
    expect(await recordsOf("outbox")).toEqual([{ ...entry(A1, POLL, "2026-11-07T22:20:03.000Z", "answer"), device_id: DEVICE }, { ...titled(A2, OTHER_CHAT), title: OTHER_CHAT }]);
    // The removed messages are handed out once, as after a Positron snapshot's write: this device's are read from them.
    const taken = cache.takeTurnedPositron();
    expect(taken).toHaveLength(4);
    expect(entriesOf(taken, DEVICE).map((e) => e.id)).toEqual([M3, M1, M2]);
    expect(cache.takeTurnedPositron()).toEqual([]);
    for (const name of STORES) for (const words of ["half a thought", "only after the handover", "WAITING WORDS", "ares-pipeline"])
      expect(JSON.stringify(await recordsOf(name)), name).not.toContain(words);
    // The two have left the list, and nothing else of the cache has changed: no cursor, no epoch, no snapshot.
    expect(await cache.owed()).toEqual([POLL]);
    expect(await records(db)).toEqual(new Map([...kept, ["owed", [POLL]]]));
    // The poll hera named as a personal item: its words stay, and the list is empty, its key gone.
    const before = await swept();
    await cache.settleOwed([POLL], [POLL]);
    expect([await swept(), cache.takeTurnedPositron(), await cache.owed(), (await records(db)).has("owed")]).toEqual([before, [], [], false]);
    // An id that is owed no longer is settled all the same, by what hera said of it.
    await cache.settleOwed([POLL], []);
    expect(await keysOf("drafts")).toEqual([]);
  });

  it("anOwedListThatNoCallWroteFailsTheReadAndTheSettling", async () => {
    await seed();
    const before = await swept();
    for (const none of ["chat:e6f7a8b9-1794060000", { ids: [CHAT] }, [CHAT, 7]]) {
      await plant(db, "owed", none);
      await expect(cache.owed()).rejects.toBeInstanceOf(DecodeError);
      await expect(cache.settleOwed([CHAT], [])).rejects.toBeInstanceOf(DecodeError);
      expect([await swept(), cache.takeTurnedPositron()]).toEqual([before, []]);
    }
    // The way out is the cache's own: emptied, it owes nothing, and the replacement that follows lists anew.
    await cache.empty();
    expect(await cache.owed()).toEqual([]);
  });

  it("each store's key is spelt by its own module, and a kept record says whether it is a Positron item's", async () => {
    expect([itemKey(CHAT), draftKey(CHAT)]).toEqual(["item:chat:e6f7a8b9-1794060000", "draft:chat:e6f7a8b9-1794060000"]);
    expect(conditionKey(POSITRON_POLL)).toBe("condition:qna:7d0e4b1c9a2f");
    await applyPage(page([item("c17-poll"), item("c17-positron")], 1043), 0);
    const kept = await records(db);
    expect([...kept.keys()].filter((key) => key.startsWith("item:"))).toEqual([itemKey(POLL), itemKey(POSITRON_POLL)]);
    expect([keptAsPositron(kept.get(itemKey(POSITRON_POLL))), keptAsPositron(kept.get(itemKey(POLL)))]).toEqual([true, false]);
    // No record, and a record no call of the cache wrote, is none.
    for (const none of [undefined, null, "positron", 7, [], {}, { positron: "true" }, { positron: 1 }, Object.create({ positron: true }) as unknown])
      expect(keptAsPositron(none), JSON.stringify(none)).toBe(false);
  });
});
