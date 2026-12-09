// The settings (the design, 7.3 and section 8): the hold, the full swipe with
// the trip that turned it off, E17's switch to double the hold, the theme
// (the look's addendum, 2.2) and John's quick replies (its section 8), kept as
// the one record `settings` of the store `settings`. A test under a Swift
// test's name is that test translated, from MeasureContractTests.swift; the
// others are this client's own.
import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it, vi } from "vitest";
import { committed, openDb, requested } from "../../../src/core/store/db";
import {
  DEFAULT_SETTINGS, QUICK_REPLIES_MAX, QUICK_REPLY_MAX_CHARS, SettingsStore, THEMES, WHY_QUESTION_MAX_CHARS, quickReplyRefusal, readSettings,
} from "../../../src/core/store/settings";
import type { Settings } from "../../../src/core/store/settings";
import { parseWireTime } from "../../../src/core/wire/time";
import { T0 } from "../../support/keys";

// The settings John has not changed, written out: no value here is read from the code under test.
const UNCHANGED: Settings = {
  hold_seconds: 3, full_swipe: "automatic", double_hold: false,
  full_swipe_tripped_at: null, full_swipe_trip_corrected: null, full_swipe_trip_answers: null,
  theme: "system", quick_replies: [], why_question: null,
};

// The record under the key `settings` of the store `settings`, as it is kept.
function kept(db: IDBDatabase): Promise<unknown> {
  return requested(db.transaction("settings").objectStore("settings").get("settings"));
}

async function plant(db: IDBDatabase, value: unknown): Promise<void> {
  const tx = db.transaction("settings", "readwrite");
  tx.objectStore("settings").put(value, "settings");
  await committed(tx);
}

describe("the settings as they are read", () => {
  // The Swift's two lines on HoldPolicy, 3,000 ms and 6,000 while VoiceOver runs, are the hold's own, with the plan that builds it.
  it("theSettingsStartAtThreeSecondsAndAutomatic", () => {
    expect(DEFAULT_SETTINGS).toEqual(UNCHANGED);
    expect([DEFAULT_SETTINGS.hold_seconds, DEFAULT_SETTINGS.full_swipe]).toEqual([3, "automatic"]);
    const chosen: Settings = { ...DEFAULT_SETTINGS };
    chosen.hold_seconds = 0;
    chosen.full_swipe = "off";
    expect(chosen).toEqual({ ...UNCHANGED, hold_seconds: 0, full_swipe: "off" });
    expect(chosen).not.toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS).toEqual(UNCHANGED);
  });

  it("the settings John has not changed cannot be changed in place", () => {
    expect(() => { DEFAULT_SETTINGS.hold_seconds = 0; }).toThrow(TypeError);
    expect(DEFAULT_SETTINGS.hold_seconds).toBe(3);
    const read = readSettings({});
    read.hold_seconds = 5;
    expect(readSettings({}).hold_seconds).toBe(3);
  });

  it("settingsKeptWithoutSomeOfTheirKeysReadWithTheirDefaults", async () => {
    expect(readSettings({ hold_seconds: 2, full_swipe: "off" })).toEqual({ ...UNCHANGED, hold_seconds: 2, full_swipe: "off" });
    expect(readSettings({ full_swipe: "on" })).toEqual({ ...UNCHANGED, hold_seconds: 3, full_swipe: "on" });
    expect(readSettings({ hold_seconds: 0 })).toEqual({ ...UNCHANGED, hold_seconds: 0, full_swipe: "automatic" });
    expect(readSettings({})).toEqual(UNCHANGED);
    const tripOnly = readSettings({ full_swipe_tripped_at: "2026-11-07T22:20:05.000Z" });
    expect(parseWireTime(tripOnly.full_swipe_tripped_at ?? "")).toBe(T0);
    expect([tripOnly.full_swipe_trip_corrected, tripOnly.full_swipe_trip_answers], "a trip without its counts").toEqual([null, null]);
    expect(readSettings({ full_swipe_trip_corrected: 2, full_swipe_trip_answers: 60 })).toEqual({
      ...UNCHANGED, full_swipe_trip_corrected: 2, full_swipe_trip_answers: 60,
    });
    const db = await openDb(new IDBFactory());
    const store = new SettingsStore(db);
    await store.write(readSettings({ hold_seconds: 2, full_swipe: "off" }));
    expect(await store.read()).toEqual({ ...UNCHANGED, hold_seconds: 2, full_swipe: "off" });
    // As a build before a field was added kept them: the record itself without some of its keys.
    await plant(db, { hold_seconds: 4 });
    expect(await store.read()).toEqual({ ...UNCHANGED, hold_seconds: 4 });
  });

  it("doubleTheHoldIsOffUntilSet", () => {
    expect(DEFAULT_SETTINGS.double_hold).toBe(false);
    expect(readSettings({ double_hold: true }).double_hold).toBe(true);
    expect(readSettings({ double_hold: true })).toEqual({ ...UNCHANGED, double_hold: true });
    expect(() => readSettings({ hold_seconds: "3" })).toThrow();
    expect(() => readSettings({ full_swipe: "sometimes" })).toThrow();
  });

  it("a field kept with a value it cannot read throws, whichever field it is", () => {
    const unreadable: { [key: string]: unknown }[] = [
      { hold_seconds: "3" }, { hold_seconds: 2.5 }, { hold_seconds: true }, { hold_seconds: 2 ** 53 },
      { full_swipe: "sometimes" }, { full_swipe: "On" }, { full_swipe: 1 }, { full_swipe: "" },
      { double_hold: "true" }, { double_hold: 1 },
      { full_swipe_tripped_at: "yesterday" }, { full_swipe_tripped_at: "2026-11-07T22:20:05Z" }, { full_swipe_tripped_at: T0 },
      { full_swipe_trip_corrected: "2" }, { full_swipe_trip_corrected: 0.5 },
      { full_swipe_trip_answers: "60" }, { full_swipe_trip_answers: [60] },
    ];
    for (const stored of unreadable) expect(() => readSettings(stored), JSON.stringify(stored)).toThrow();
    // One field that cannot be read is not made good by the others.
    expect(() => readSettings({ ...UNCHANGED, hold_seconds: "3" })).toThrow();
  });

  it("a key kept as null or with no value reads as a key that is missing", () => {
    expect(readSettings({ hold_seconds: null, full_swipe: null, double_hold: null })).toEqual(UNCHANGED);
    expect(readSettings({ hold_seconds: undefined, full_swipe_tripped_at: undefined })).toEqual(UNCHANGED);
    expect(readSettings(UNCHANGED)).toEqual(UNCHANGED);
  });

  it("what is kept in the settings' place and is no record throws", () => {
    for (const stored of [null, undefined, 3, "automatic", true, [], [3, "automatic"]]) {
      expect(() => readSettings(stored), JSON.stringify(stored)).toThrow();
    }
  });

  it("a key the settings do not have is not read", () => {
    expect(readSettings({ hold_seconds: 1, ask: "Write the migration?", constructor: 7 })).toEqual({ ...UNCHANGED, hold_seconds: 1 });
  });
});

describe("the theme and the quick replies as they are read (the look's addendum, 2.2 and section 8)", () => {
  it("theThemeIsSystemUntilChosenAndOnlyThreeWordsAreRead", () => {
    expect(DEFAULT_SETTINGS.theme).toBe("system");
    expect(readSettings({}).theme).toBe("system");
    for (const theme of ["system", "light", "dark"]) expect(readSettings({ theme }).theme).toBe(theme);
    for (const bad of ["Dark", "auto", "", 1, null]) expect(() => readSettings({ theme: bad }), String(bad)).toThrow();
  });

  it("the three themes are listed in the order they are offered", () => {
    expect(THEMES).toEqual(["system", "light", "dark"]);
    expect(Object.isFrozen(THEMES)).toBe(true);
  });

  it("theQuickRepliesAreAtMostTwelveShortDistinctLines", () => {
    expect(readSettings({}).quick_replies).toEqual([]);
    expect(readSettings({ quick_replies: ["Go ahead", "caf\u00e9 \u{1F642}"] }).quick_replies).toEqual(["Go ahead", "caf\u00e9 \u{1F642}"]);
    const twelve = Array.from({ length: 12 }, (_, i) => "r" + i);
    expect(readSettings({ quick_replies: twelve }).quick_replies).toHaveLength(12);
    expect(readSettings({ quick_replies: ["\u{1F642}".repeat(40)] }).quick_replies).toHaveLength(1);        // 40 code points, 80 code units
    for (const bad of [[...twelve, "r12"], [""], [" x"], ["x "], ["a\nb"], ["a\u2028b"], ["x".repeat(41)], ["same", "same"], "Go ahead", [7]])
      expect(() => readSettings({ quick_replies: bad }), JSON.stringify(bad)).toThrow();
  });

  it("the two limits are twelve replies of forty characters, and each of the four line breaks is refused", () => {
    expect([QUICK_REPLIES_MAX, QUICK_REPLY_MAX_CHARS]).toEqual([12, 40]);
    expect(readSettings({ quick_replies: ["x".repeat(40)] }).quick_replies).toEqual(["x".repeat(40)]);
    for (const bad of [["a\rb"], ["a\u2029b"], ["\u{1F642}".repeat(41)], ["Yes", " "], ["Yes", "No", "Yes"], [null], [["Yes"]], { 0: "Yes", length: 1 }])
      expect(() => readSettings({ quick_replies: bad }), JSON.stringify(bad)).toThrow();
    // A list with a place that holds nothing is no list of strings.
    const holed: unknown[] = ["Yes"];
    holed.length = 2;
    expect(() => readSettings({ quick_replies: holed })).toThrow();
    // Replies that differ by case, or by an accent, are two replies.
    expect(readSettings({ quick_replies: ["Yes", "yes", "caf\u00e9", "cafe"] }).quick_replies).toHaveLength(4);
  });

  it("a theme or a list kept with no value reads as missing, and kept as null is not read", () => {
    expect(readSettings({ theme: undefined, quick_replies: undefined })).toEqual(UNCHANGED);
    expect(() => readSettings({ quick_replies: null })).toThrow();
    // One of the two that cannot be read is not made good by the other, nor by the six.
    expect(() => readSettings({ ...UNCHANGED, theme: "dark", quick_replies: ["x "] })).toThrow();
    expect(() => readSettings({ ...UNCHANGED, theme: "Dark", quick_replies: ["x"] })).toThrow();
  });

  it("the list that is read is its own, and the list John has not changed cannot be changed in place", () => {
    const stored = { quick_replies: ["Go ahead"] };
    const read = readSettings(stored);
    read.quick_replies.push("No");
    expect(stored.quick_replies).toEqual(["Go ahead"]);
    readSettings({}).quick_replies.push("No");
    expect(readSettings({}).quick_replies).toEqual([]);
    expect(() => { DEFAULT_SETTINGS.quick_replies.push("No"); }).toThrow(TypeError);
    expect(DEFAULT_SETTINGS.quick_replies).toEqual([]);
  });

  it("aCandidateIsJudgedAfterTrimmingInAFixedOrder", () => {
    expect(quickReplyRefusal(["Yes"], "  ")).toBe("empty");
    expect(quickReplyRefusal(["Yes"], "x".repeat(41))).toBe("tooLong");
    expect(quickReplyRefusal(["Yes"], "a\nb")).toBe("tooLong");
    expect(quickReplyRefusal(["Yes"], " Yes ")).toBe("repeated");
    expect(quickReplyRefusal(Array.from({ length: 12 }, (_, i) => "r" + i), "new")).toBe("full");
    expect(quickReplyRefusal(["Yes"], " No ")).toBeNull();
  });

  it("a candidate's length is counted by code point after trimming, and an earlier refusal hides a later one", () => {
    const full = Array.from({ length: 12 }, (_, i) => "r" + i);
    expect(quickReplyRefusal([], "")).toBe("empty");
    expect(quickReplyRefusal(full, " \n ")).toBe("empty");
    expect(quickReplyRefusal([], "  " + "x".repeat(40) + "  ")).toBeNull();
    expect(quickReplyRefusal([], "\u{1F642}".repeat(40))).toBeNull();
    expect(quickReplyRefusal([], "\u{1F642}".repeat(41))).toBe("tooLong");
    for (const broken of ["a\rb", "a\u2028b", "a\u2029b"]) expect(quickReplyRefusal([], broken), JSON.stringify(broken)).toBe("tooLong");
    expect(quickReplyRefusal(full, "x".repeat(41))).toBe("tooLong");
    expect(quickReplyRefusal(full, "r3")).toBe("repeated");
    expect(quickReplyRefusal(full.slice(0, 11), "new")).toBeNull();
    // What is not refused makes, trimmed and added, a list that reads.
    expect(readSettings({ quick_replies: [...full.slice(0, 11), "new"] }).quick_replies).toHaveLength(12);
  });
});

// John, 2026-12-09 (J200): "This is the text for the "why" question, although it should be customizable in the Settings".
describe("the Why link's question as it is read (J200)", () => {
  it("theQuestionIsTheBuildsOwnUntilHeWritesOneAndARecordKeptWithoutTheKeyReadsSo", async () => {
    expect(DEFAULT_SETTINGS.why_question).toBeNull();
    expect(readSettings({}).why_question).toBeNull();
    // As a build before the key kept them: every other key, and none of this one.
    const before = { hold_seconds: 4, full_swipe: "off", double_hold: true, full_swipe_tripped_at: null, full_swipe_trip_corrected: null,
      full_swipe_trip_answers: null, theme: "dark", quick_replies: ["On it"] };
    expect(readSettings(before)).toEqual({ ...before, why_question: null });
    const db = await openDb(new IDBFactory());
    await plant(db, before);
    expect(await new SettingsStore(db).read()).toEqual({ ...before, why_question: null });
    // Kept as null, or with no value, it is the build's own too.
    expect(readSettings({ why_question: null }).why_question).toBeNull();
    expect(readSettings({ why_question: undefined }).why_question).toBeNull();
  });

  it("aQuestionOfHisOwnIsOneTrimmedTextOfOneToFiveHundredCharactersOnOneLineOrSeveral", () => {
    expect(WHY_QUESTION_MAX_CHARS).toBe(500);
    for (const own of ["Why?", "x", "What stops you?\nAnd what do you need of me?", "a\r\nb", "caf\u00e9 \u{1F642}", "x".repeat(500), "\u{1F642}".repeat(500)])
      expect(readSettings({ why_question: own }).why_question, JSON.stringify(own).slice(0, 40)).toBe(own);
    for (const bad of ["", " ", "\n", " Why?", "Why? ", "Why?\n", "\tWhy?", "x".repeat(501), "\u{1F642}".repeat(501), 7, true, ["Why?"], { text: "Why?" }])
      expect(() => readSettings({ why_question: bad }), JSON.stringify(bad).slice(0, 40)).toThrow();
    // One that cannot be read is not made good by the other keys.
    expect(() => readSettings({ ...UNCHANGED, why_question: " Why?" })).toThrow();
  });

  it("aQuestionOfHisOwnIsKeptInTheOneRecordAndOneThatCouldNotBeReadBackIsNotWritten", async () => {
    const db = await openDb(new IDBFactory());
    const store = new SettingsStore(db);
    await store.write({ ...UNCHANGED, why_question: "What stops you?" });
    expect(await store.read()).toEqual({ ...UNCHANGED, why_question: "What stops you?" });
    expect(await kept(db)).toEqual({ ...UNCHANGED, why_question: "What stops you?" });
    await expect(store.write({ ...UNCHANGED, why_question: "" })).rejects.toThrow();
    await expect(store.write({ ...UNCHANGED, why_question: "x".repeat(501) })).rejects.toThrow();
    expect(await store.read()).toEqual({ ...UNCHANGED, why_question: "What stops you?" });
    await store.write({ ...UNCHANGED, why_question: null });
    expect(await kept(db)).toEqual(UNCHANGED);
  });
});

describe("the settings in their store (7.3)", () => {
  it("theSettingsAreKeptInTheStoresSettingsKey", async () => {
    const db = await openDb(new IDBFactory());
    const store = new SettingsStore(db);
    // Nothing is kept until John changes a setting, and the settings then read as the ones he has not changed.
    expect(await kept(db)).toBeUndefined();
    expect(await store.read()).toEqual(UNCHANGED);
    expect(await kept(db)).toBeUndefined();
    for (const seconds of [0, 1, 2, 3, 4, 5]) {
      for (const setting of ["on", "off", "automatic"] as const) {
        const chosen: Settings = { ...UNCHANGED, hold_seconds: seconds, full_swipe: setting };
        await store.write(chosen);
        expect(await store.read(), seconds + " " + setting).toEqual(chosen);
        expect(await kept(db), seconds + " " + setting).toEqual(chosen);
      }
    }
    expect(await requested(db.transaction("settings").objectStore("settings").getAllKeys())).toEqual(["settings"]);
  });

  it("a trip, its counts and the doubled hold read back as written", async () => {
    const db = await openDb(new IDBFactory());
    const store = new SettingsStore(db);
    const tripped: Settings = {
      hold_seconds: 5, full_swipe: "automatic", double_hold: true, full_swipe_tripped_at: "2026-11-07T22:20:05.000Z",
      full_swipe_trip_corrected: 2, full_swipe_trip_answers: 60, theme: "system", quick_replies: [], why_question: "What stops you?\nAnd what do you need of me?",
    };
    await store.write(tripped);
    expect(await store.read()).toEqual(tripped);
    expect(await kept(db)).toEqual(tripped);
  });

  it("the record holds the nine settings and nothing else", async () => {
    const db = await openDb(new IDBFactory());
    const store = new SettingsStore(db);
    const more = { ...UNCHANGED, hold_seconds: 1, ask: "Write the migration?" };
    await store.write(more);
    expect(Object.keys((await kept(db)) as object).sort()).toEqual([
      "double_hold", "full_swipe", "full_swipe_trip_answers", "full_swipe_trip_corrected", "full_swipe_tripped_at", "hold_seconds",
      "quick_replies", "theme", "why_question",
    ]);
  });

  it("theTwoFieldsAreKeptInTheOneRecord", async () => {
    const db = await openDb(new IDBFactory());
    const store = new SettingsStore(db);
    const chosen: Settings = { ...DEFAULT_SETTINGS, theme: "dark", quick_replies: ["Go ahead"] };
    await store.write(chosen);
    expect(await store.read()).toEqual({ ...UNCHANGED, theme: "dark", quick_replies: ["Go ahead"] });
    expect(await requested(db.transaction("settings").objectStore("settings").getAllKeys())).toEqual(["settings"]);
    expect(Object.keys((await kept(db)) as object).sort()).toEqual([
      "double_hold", "full_swipe", "full_swipe_trip_answers", "full_swipe_trip_corrected", "full_swipe_tripped_at", "hold_seconds",
      "quick_replies", "theme", "why_question",
    ]);
    expect(await kept(db)).toEqual({ ...UNCHANGED, theme: "dark", quick_replies: ["Go ahead"] });
  });

  it("settings John has not changed, read from the store, are their own each time", async () => {
    const store = new SettingsStore(await openDb(new IDBFactory()));
    (await store.read()).quick_replies.push("No");
    expect(await store.read()).toEqual(UNCHANGED);
  });

  it("a theme or a list that could not be read back is not written", async () => {
    const db = await openDb(new IDBFactory());
    const store = new SettingsStore(db);
    await store.write({ ...UNCHANGED, theme: "light", quick_replies: ["Yes"] });
    await expect(store.write({ ...UNCHANGED, theme: "auto" } as unknown as Settings)).rejects.toThrow();
    await expect(store.write({ ...UNCHANGED, quick_replies: ["Yes", "Yes"] })).rejects.toThrow();
    await expect(store.write({ ...UNCHANGED, quick_replies: ["Yes "] })).rejects.toThrow();
    expect(await store.read()).toEqual({ ...UNCHANGED, theme: "light", quick_replies: ["Yes"] });
  });

  it("settings that could not be read back are not written", async () => {
    const db = await openDb(new IDBFactory());
    const store = new SettingsStore(db);
    await store.write({ ...UNCHANGED, hold_seconds: 2 });
    const bad = { ...UNCHANGED, full_swipe: "sometimes" } as unknown as Settings;
    await expect(store.write(bad)).rejects.toThrow();
    expect(await store.read()).toEqual({ ...UNCHANGED, hold_seconds: 2 });
  });

  it("a record that cannot be read fails the read, and a write replaces it", async () => {
    const db = await openDb(new IDBFactory());
    const store = new SettingsStore(db);
    await plant(db, { hold_seconds: "3" });
    await expect(store.read()).rejects.toThrow();
    await store.write(UNCHANGED);
    expect(await store.read()).toEqual(UNCHANGED);
  });

  it("the read and the write are of the store settings alone, and the settings outlive the connection", async () => {
    const factory = new IDBFactory();
    const db = await openDb(factory);
    const store = new SettingsStore(db);
    const opened = vi.spyOn(db, "transaction");
    await store.write({ ...UNCHANGED, hold_seconds: 1 });
    await store.read();
    expect(opened.mock.calls).toEqual([["settings", "readwrite"], ["settings"]]);
    opened.mockRestore();
    db.close();
    expect(await new SettingsStore(await openDb(factory)).read()).toEqual({ ...UNCHANGED, hold_seconds: 1 });
  });
});
