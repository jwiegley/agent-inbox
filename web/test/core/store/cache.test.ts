// The cache (the design, 7.3): the cursor, the unread stream's snapshots and
// the last sync's counts, health and roster, in the store `cache`. Each write
// is one transaction, so the cursor never moves without what it stands for; a
// context is never kept, and of a Positron item no words (C1.6). A test under
// a Swift test's name is that test translated, from InboxStoreTests.swift or
// InboxStoreContractTests.swift; the others are this client's own. Each test
// takes a database of its own from a new IDBFactory of fake-indexeddb.
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CACHE_MAX_AGE_MS, Cache, cachedForm } from "../../../src/core/store/cache";
import type { PageWrite } from "../../../src/core/store/cache";
import { STORES, committed, openDb, requested, wipeAll } from "../../../src/core/store/db";
import { DecodeError } from "../../../src/core/wire/decode";
import { decodeDevice } from "../../../src/core/wire/device";
import type { Device } from "../../../src/core/wire/device";
import { decodeHealth } from "../../../src/core/wire/health";
import type { Health } from "../../../src/core/wire/health";
import { decodeItem, withheldForm } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import type { JsonObject, JsonValue } from "../../../src/core/wire/json";
import type { Counts } from "../../../src/core/wire/sync";
import { T0 } from "../../support/keys";
import { fixture } from "../../support/node";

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
    await cache.applyPage(page([applied], 1), 0);
    expect(await cache.itemByTag("a".repeat(16))).toEqual(withheld(applied));

    const open = poll("c", { positron: true });
    await cache.replaceAll([open], 3, T0);
    expect(await cache.itemByTag("c".repeat(16))).toEqual(withheld(open));
    expect(await cache.itemByTag("a".repeat(16)), "replaceAll clears what applyPage wrote").toBeNull();

    await cache.applyEvent(4, { item: poll("d", { context: "personal context" }) });
    expect((await cache.itemByTag("d".repeat(16)))?.ask).toBe("Write the migration for file (2) only, or both?");
    const turned = poll("d", { positron: true });
    await cache.applyEvent(5, { item: turned });
    expect(await cache.itemByTag("d".repeat(16))).toEqual(withheld(turned));

    await cache.applyPage(page([applied], 6), 5);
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

    expect(await cache.applyPage(page([positronWithText, withContext], 1043), 0)).toBe(true);
    await clean("applyPage");
    expect(await cache.applyEvent(1044, { item: { ...positronWithText, rev: 2 } })).toBe(true);
    await clean("applyEvent");
    await cache.replaceAll([positronWithText, withContext], 1050, T0);
    await clean("replaceAll");
    expect((await cache.read()).items.map((kept) => [kept.id, kept.withheld, kept.context])).toEqual([
      ["qna:2b3b5c56de32", false, null], ["qna:7d0e4b1c9a2f", true, null],
    ]);
  });
});

describe("a write is one transaction (7.4)", () => {
  it("anEventAndItsCursorAreOneTransaction", async () => {
    await cache.applyPage(page([item("c17-poll")], 1043), 0);
    const unstorable = { ...item("prose-yesno"), notified: (() => 1) as unknown as JsonValue };   // a value IndexedDB cannot clone
    await expect(cache.applyEvent(1044, { item: unstorable })).rejects.toThrow();
    expect(await cache.cursor()).toBe(1043);                                      // the cursor did not move without its item
    expect((await cache.read()).items.map((i) => i.id)).toEqual(["qna:2b3b5c56de32"]);
    expect(await cache.applyEvent(1044, { item: item("prose-yesno") })).toBe(true);
    expect(await cache.cursor()).toBe(1044);
  });

  // InboxStoreContractTests.aPageIsOneTransaction: a page that fails part way writes nothing.
  it("aPageIsOneTransaction", async () => {
    const unstorable = { ...item("prose-yesno"), notified: (() => 1) as unknown as JsonValue };
    await expect(cache.applyPage(page([item("c17-poll"), unstorable], 1044), 0)).rejects.toThrow();
    expect(await cache.read()).toEqual({ cursor: 0, items: [], counts: null, health: null, roster: null, syncedAt: null });
  });

  it("a page that fails leaves what an earlier page wrote, and a replacement that fails leaves it too", async () => {
    const first = page([poll("a")], 5, { health: HEALTH, roster: [device("7c1e2b9a40d3", "iPhone")], syncedAt: T0 });
    await cache.applyPage(first, 0);
    const before = await cache.read();
    const other: Counts = { unread: 9, blocking: 9, rest: 0, badge: 9, check: 0, unreachable: {} };
    await expect(cache.applyPage(page([poll("b"), uncloneable()], 9, { counts: other, syncedAt: T0 + 1 }), 5)).rejects.toThrow();
    expect(await cache.read()).toEqual(before);
    await expect(cache.replaceAll([poll("b"), uncloneable()], 50, T0 + 1)).rejects.toThrow();
    expect(await cache.read()).toEqual(before);
    expect(before.items.map((kept) => kept.id)).toEqual(["qna:aaaaaaaaaaaa"]);
  });

  it("a write that fails rejects with the error that failed it", async () => {
    await expect(cache.applyEvent(1, { item: uncloneable() })).rejects.toMatchObject({ name: "DataCloneError" });
  });

  it("each write opens one transaction, over the store cache alone", async () => {
    const opened = vi.spyOn(db, "transaction");
    await cache.applyPage(page([item("c17-poll")], 1043, { health: HEALTH, syncedAt: T0 }), 0);
    await cache.applyEvent(1044, { item: item("prose-yesno"), device: device("7c1e2b9a40d3", "iPhone") });
    await cache.advance(1045);
    await cache.replaceAll([item("c17-poll")], 1050, T0);
    await cache.pruneStale(T0 + CACHE_MAX_AGE_MS + 1);
    expect(opened.mock.calls).toEqual(Array.from({ length: 5 }, () => ["cache", "readwrite"]));
    opened.mockRestore();
  });
});

describe("pages and events against the cursor", () => {
  // InboxStoreTests.appliesAPage.
  it("appliesAPage", async () => {
    const counts: Counts = { unread: 2, blocking: 2, rest: 0, badge: 1, check: 0, unreachable: {} };
    expect(await cache.applyPage(page([item("c17-poll"), item("c17-positron")], 1043, { counts }), 0)).toBe(true);
    const kept = await cache.read();
    expect([kept.items.length, kept.cursor, await cache.cursor()]).toEqual([2, 1043, 1043]);
    expect(kept.counts).toEqual(counts);
    expect((await cache.itemByTag("2805c8d5d9dfcc11"))?.id).toBe("qna:2b3b5c56de32");
  });

  it("a page overtaken on its way writes nothing", async () => {
    await cache.applyPage(page([item("c17-poll")], 1043), 0);
    expect(await cache.applyPage(page([item("prose-yesno")], 1050), 0)).toBe(false);     // the cursor is 1043 now, not the 0 the page was asked from
    expect([await cache.cursor(), (await cache.read()).items.length]).toEqual([1043, 1]);
  });

  it("a page overtaken leaves the counts, the health, the roster and the time of the last sync", async () => {
    await cache.applyPage(page([item("c17-poll")], 1043, { health: HEALTH, syncedAt: T0 }), 0);
    const before = await cache.read();
    const late = page([], 1050, {
      counts: { unread: 0, blocking: 0, rest: 0, badge: 0, check: 0, unreachable: {} }, health: decodeHealth({}),
      roster: [device("111111111111", "iPad")], syncedAt: T0 + 5,
    });
    expect(await cache.applyPage(late, 0)).toBe(false);
    expect(await cache.read()).toEqual(before);
  });

  it("an event the cursor has passed is left alone", async () => {
    await cache.applyPage(page([item("c17-poll")], 1043), 0);
    expect(await cache.applyEvent(1043, { item: item("c17-poll", { ask: "older" }) })).toBe(false);
    expect((await cache.read()).items[0]!.ask).toBe(item("c17-poll").ask);
    expect(await cache.applyEvent(1042, { device: device("111111111111", "iPad") })).toBe(false);
    expect((await cache.read()).roster).toEqual([]);
    expect(await cache.cursor()).toBe(1043);
  });

  it("an item that leaves the stream leaves the cache", async () => {
    await cache.applyPage(page([item("c17-poll")], 1043), 0);
    await cache.applyEvent(1044, { item: item("c17-poll", { stream: null, state: "answered" }) });
    expect((await cache.read()).items).toEqual([]);
    expect(await cache.cursor()).toBe(1044);
  });

  it("a page takes its items in the order served: the later snapshot of an item stands, and one that left is gone", async () => {
    const first = poll("a"), changed = poll("a", { rev: 2, ask: "Both, then?" });
    const left = poll("b", { stream: null, state: "answered" });
    await cache.applyPage(page([first, poll("b"), changed, left], 7), 0);
    expect((await cache.read()).items).toEqual([cachedForm(changed)]);
  });

  it("aRosterEventReplacesItsDeviceOrJoins", async () => {
    const phone = device("7c1e2b9a40d3", "iPhone"), pad = device("111111111111", "iPad", { platform: "ipados" });
    await cache.applyPage(page([], 10, { roster: [phone, pad] }), 0);
    const revoked = device("7c1e2b9a40d3", "iPhone", { state: "revoked", revoked_at: "2026-11-07T22:20:05.000Z" });
    expect(await cache.applyEvent(11, { device: revoked })).toBe(true);
    expect((await cache.read()).roster).toEqual([revoked, pad]);                  // in its own place, the other untouched
    const browser = device("222222222222", "Firefox", {
      platform: "web", key_storage: "webcrypto", roster_guard: "none", roster_key_sha256: null,
    });
    expect(await cache.applyEvent(12, { device: browser })).toBe(true);
    expect((await cache.read()).roster).toEqual([revoked, pad, browser]);
    expect(await cache.cursor()).toBe(12);
  });

  it("a roster event before any roster is kept begins one", async () => {
    const phone = device("7c1e2b9a40d3", "iPhone");
    expect(await cache.applyEvent(1, { device: phone })).toBe(true);
    expect((await cache.read()).roster).toEqual([phone]);
  });

  it("an event that carries neither an item nor a device moves the cursor alone", async () => {
    await cache.applyPage(page([item("c17-poll")], 1043), 0);
    const before = await cache.read();
    expect(await cache.applyEvent(1044, {})).toBe(true);
    expect(await cache.read()).toEqual({ ...before, cursor: 1044 });
  });

  it("advanceNeverMovesTheCursorBack", async () => {
    await cache.advance(7);
    expect(await cache.cursor()).toBe(7);
    await cache.advance(5);
    expect(await cache.cursor()).toBe(7);
    await cache.advance(7);
    expect(await cache.cursor()).toBe(7);
    await cache.advance(8);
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
    await cache.applyPage(page([], 20, { roster: [phone], counts, health: HEALTH, syncedAt: T0 }), 0);
    expect(await cache.applyPage(page([], 7, { roster: [phone], counts }), 20)).toBe(true);
    const kept = await cache.read();
    expect([kept.cursor, kept.syncedAt]).toEqual([7, T0]);                        // the cursor is always the page's next
    expect([kept.roster, kept.counts, kept.health]).toEqual([[phone], counts, HEALTH]);
    await cache.applyPage(page([], 8, { roster: [], counts }), 7);
    expect((await cache.read()).roster).toEqual([]);
  });

  it("healthIsKeptWhenAPageBringsNone", async () => {
    await cache.applyPage(page([], 1, { health: HEALTH }), 0);
    await cache.applyPage(page([], 2), 1);
    expect((await cache.read()).health).toEqual(HEALTH);
    const later = decodeHealth({ at: "2026-11-07T22:21:05.000Z" });
    await cache.applyPage(page([], 3, { health: later }), 2);
    expect((await cache.read()).health).toEqual(later);
  });

  it("the counts and the roster are the last page's", async () => {
    const phone = device("7c1e2b9a40d3", "iPhone");
    await cache.applyPage(page([], 1, { roster: [phone] }), 0);
    const other: Counts = { unread: 44, blocking: 12, rest: 32, badge: 9, check: 1, unreachable: { clio: 11 } };
    await cache.applyPage(page([], 2, { counts: other, roster: [] }), 1);
    const kept = await cache.read();
    expect([kept.counts, kept.roster]).toEqual([other, []]);
  });

  // InboxStoreContractTests.metaValues, for the five keys of this store: each value comes back under its key,
  // the keys are stored under their own names, and a key that is not kept reads as none (the cursor as 0).
  it("metaValues", async () => {
    expect(await cache.read()).toEqual(EMPTY);
    expect(await cache.cursor()).toBe(0);
    const phone = device("7c1e2b9a40d3", "iPhone");
    await cache.applyPage(page([], 41, { roster: [phone], health: HEALTH, syncedAt: T0 }), 0);
    const kept = await records(db);
    expect([...kept.keys()].sort()).toEqual(["counts", "cursor", "health", "roster", "synced_at"]);
    expect([kept.get("cursor"), kept.get("counts"), kept.get("health"), kept.get("roster"), kept.get("synced_at")])
      .toEqual([41, COUNTS, HEALTH, [phone], T0]);
    expect(await cache.read()).toEqual({ cursor: 41, items: [], counts: COUNTS, health: HEALTH, roster: [phone], syncedAt: T0 });
  });

  it("an item is kept under item: and its id", async () => {
    await cache.applyPage(page([item("c17-poll"), item("c17-positron")], 1043), 0);
    const kept = await records(db);
    expect([...kept.keys()].sort()).toEqual(["counts", "cursor", "item:qna:2b3b5c56de32", "item:qna:7d0e4b1c9a2f", "roster"]);
    expect(kept.get("item:qna:2b3b5c56de32")).toEqual(cachedForm(item("c17-poll")));
  });
});

describe("a resync, a search by tag, and the seven days", () => {
  it("replaceAllKeepsOnlyTheOpenItemsOfTheStream", async () => {
    const phone = device("7c1e2b9a40d3", "iPhone");
    await cache.applyPage(page([poll("a"), poll("b")], 20, { roster: [phone], health: HEALTH, syncedAt: T0 }), 0);
    // An open item hera lists and no run of the stream holds is not kept.
    const outside = poll("d", { stream: null });
    await cache.replaceAll([poll("b", { rev: 2 }), poll("c"), outside], 12, T0 + 60_000);
    const kept = await cache.read();
    expect(kept.items).toEqual([cachedForm(poll("b", { rev: 2 })), cachedForm(poll("c"))]);
    expect([kept.cursor, kept.syncedAt]).toEqual([12, T0 + 60_000]);              // the cursor is the head, though it was past it
    expect([kept.counts, kept.health, kept.roster]).toEqual([COUNTS, HEALTH, [phone]]);   // left for the sync that follows
  });

  it("itemByTagFindsACachedItemAndNoOther", async () => {
    await cache.applyPage(page([item("c17-poll"), item("c17-positron"), item("answered")], 1043), 0);
    expect(await cache.itemByTag("2805c8d5d9dfcc11")).toEqual(cachedForm(item("c17-poll")));
    expect((await cache.itemByTag("6a1d9e3f0b7c2e45"))?.id).toBe("qna:7d0e4b1c9a2f");
    expect(await cache.itemByTag("67c00ae649a44b04")).toBeNull();                 // the answered sample's tag: it is in no run
    expect(await cache.itemByTag("0000000000000000")).toBeNull();
    expect(await cache.itemByTag("qna:2b3b5c56de32")).toBeNull();                 // an id is no tag
    expect(await cache.itemByTag("")).toBeNull();
  });

  it("seven days without a sync empty the cache and its cursor", async () => {
    await cache.applyPage({ ...page([item("c17-poll")], 1043), syncedAt: T0 }, 0);
    expect(await cache.pruneStale(T0 + CACHE_MAX_AGE_MS)).toBe(false);
    expect(await cache.pruneStale(T0 + CACHE_MAX_AGE_MS + 1)).toBe(true);
    expect(await cache.read()).toEqual({ cursor: 0, items: [], counts: null, health: null, roster: null, syncedAt: null });
  });

  it("the seven days are 604,800,000 ms, and a cache within them is left whole", async () => {
    expect(CACHE_MAX_AGE_MS).toBe(604_800_000);
    await cache.applyPage(page([item("c17-poll")], 1043, { health: HEALTH, syncedAt: T0 }), 0);
    const before = await cache.read();
    expect(await cache.pruneStale(T0)).toBe(false);
    expect(await cache.pruneStale(T0 - 1000)).toBe(false);                        // a clock set back prunes nothing
    expect(await cache.read()).toEqual(before);
  });

  it("a cache no sync has confirmed is emptied at the next open", async () => {
    // A first page that did not reach head: no time of a sync is kept.
    await cache.applyPage(page([item("c17-poll")], 1043), 0);
    expect((await cache.read()).syncedAt).toBeNull();
    expect(await cache.pruneStale(T0)).toBe(true);
    expect(await cache.read()).toEqual(EMPTY);
    expect((await records(db)).size).toBe(0);
  });

  it("a time of the last sync that cannot be read confirms nothing", async () => {
    for (const kept of ["then", Number.NaN, Number.POSITIVE_INFINITY, T0 + 0.5, null]) {
      await cache.applyPage(page([item("c17-poll")], 1043, { syncedAt: T0 }), 0);
      await plant(db, "synced_at", kept);
      expect(await cache.pruneStale(T0), String(kept)).toBe(true);
      expect(await cache.read(), String(kept)).toEqual(EMPTY);
    }
  });

  // InboxStoreTests.wipeLeavesNothing, for the cache's part; the wipe itself is db.test.ts's.
  it("wipeLeavesNothing", async () => {
    await cache.applyPage(page([item("c17-poll")], 7, { syncedAt: T0 }), 0);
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
    await cache.applyPage(page([served, item("c17-steward"), item("prose-chat")], 1043, { counts, health: HEALTH, roster: [phone], syncedAt: T0 }), 0);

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
    await new Cache(first).applyPage(page([item("c17-poll")], 1043, { health: HEALTH, syncedAt: T0 }), 0);
    const written = await new Cache(first).read();
    first.close();
    expect(await new Cache(await openDb(factory)).read()).toEqual(written);
    expect(written.cursor).toBe(1043);
  });

  it("a record no call of the cache wrote fails the read, and is never passed over", async () => {
    await cache.applyPage(page([item("c17-poll")], 1043), 0);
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
    await expect(cache.applyPage(page([item("c17-poll")], 1044), 1043)).rejects.toBeInstanceOf(DecodeError);
    await expect(cache.applyEvent(1044, { item: item("c17-poll") })).rejects.toBeInstanceOf(DecodeError);
    await expect(cache.advance(1044)).rejects.toBeInstanceOf(DecodeError);
    await expect(cache.cursor()).rejects.toBeInstanceOf(DecodeError);
    expect([...(await records(db)).entries()]).toEqual([["cursor", "1043"]]);
  });
});
