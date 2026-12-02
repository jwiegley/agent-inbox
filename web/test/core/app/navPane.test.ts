// The navigation at the page's side, shown or hidden (J102;
// src/core/app/navPane.ts, src/core/store/navChoice.ts): one choice of the
// device's, offered from 700, kept in the page's own database and read
// before the page is mounted, and the page right without it.
import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { layoutFor } from "../../../src/core/app/layout";
import { NavPane, navChoiceOffered, navHiddenIn } from "../../../src/core/app/navPane";
import type { NavChoicePort } from "../../../src/core/app/navPane";
import { openDb, requested } from "../../../src/core/store/db";
import { keepNavHidden, navHiddenKept } from "../../../src/core/store/navChoice";
import { DEFAULT_SETTINGS, SettingsStore } from "../../../src/core/store/settings";

// A port over one kept value, which notes each keeping; with `broken`, every call of it rejects.
function port(kept: boolean, broken = false): NavChoicePort & { kept: boolean; keeps: boolean[] } {
  const self = {
    kept, keeps: [] as boolean[],
    read: async (): Promise<boolean> => {
      if (broken) throw new Error("the store cannot be read");
      return self.kept;
    },
    keep: async (hidden: boolean): Promise<void> => {
      self.keeps.push(hidden);
      if (broken) throw new Error("the store cannot be written");
      self.kept = hidden;
    },
  };
  return self;
}

// A database of a test's own.
function freshDb(): Promise<IDBDatabase> {
  return openDb(new IDBFactory());
}

describe("the navigation, shown or hidden (J102)", () => {
  it("theChoiceIsOfferedWhereverTheNavigationStandsAtThePagesSide", () => {
    expect([699, 700, 1099, 1100, 1920].map((width) => [layoutFor(width), navChoiceOffered(layoutFor(width))])).toEqual([
      ["one", false], ["two", true], ["two", true], ["three", true], ["three", true]]);
    // Hidden only where it is offered: a phone's bar at the foot stands whatever the device keeps.
    expect((["one", "two", "three"] as const).map((layout) => [navHiddenIn(layout, true), navHiddenIn(layout, false)])).toEqual([[false, false], [true, false], [true, false]]);
  });

  it("theRememberedChoiceIsTakenAtTheStartAndKeptAtEachTurn", async () => {
    const kept = port(true);
    const nav = new NavPane(kept);
    expect(nav.hidden.get(), "shown until the choice is read").toBe(false);
    await nav.start();
    expect([nav.hidden.get(), kept.keeps]).toEqual([true, []]);
    // A turn shows it again, at once, and keeps that; the next hides it.
    nav.turn("three");
    expect([nav.hidden.get(), kept.keeps]).toEqual([false, [false]]);
    nav.turn("two");
    expect([nav.hidden.get(), kept.keeps]).toEqual([true, [false, true]]);
    // A page loaded after it reads what was kept.
    const next = new NavPane(kept);
    await next.start();
    expect(next.hidden.get()).toBe(true);
  });

  it("inOneColumnNothingIsTurnedAndNothingIsKept", async () => {
    const kept = port(false);
    const nav = new NavPane(kept);
    await nav.start();
    nav.turn("one");
    expect([nav.hidden.get(), kept.keeps]).toEqual([false, []]);
  });

  it("thePageIsRightWithoutAStore", async () => {
    const broken = port(true, true);
    const nav = new NavPane(broken);
    // A choice that cannot be read is none: the navigation is shown, and the start does not reject.
    await expect(nav.start()).resolves.toBeUndefined();
    expect(nav.hidden.get()).toBe(false);
    // A turn holds for the page's life, though nothing keeps it, and throws nothing.
    nav.turn("three");
    await Promise.resolve();
    expect([nav.hidden.get(), broken.keeps]).toEqual([true, [true]]);
  });
});

describe("the device's record of the choice", () => {
  it("theRecordHoldsTheChoiceBesideTheSettingsAndIsGoneWhenTheNavigationIsShown", async () => {
    const db = await freshDb();
    expect(await navHiddenKept(db), "a device that never chose").toBe(false);
    await keepNavHidden(db, true);
    expect(await navHiddenKept(db)).toBe(true);
    // John's settings are another record of the same store, read and written as they were.
    const settings = new SettingsStore(db);
    await settings.write({ ...DEFAULT_SETTINGS, hold_seconds: 5 });
    expect([(await settings.read()).hold_seconds, await navHiddenKept(db)]).toEqual([5, true]);
    expect((await requested(db.transaction("settings").objectStore("settings").getAllKeys())).map(String).sort()).toEqual(["nav-hidden", "settings"]);
    // Shown again, the key is not kept.
    await keepNavHidden(db, false);
    expect(await navHiddenKept(db)).toBe(false);
    expect((await requested(db.transaction("settings").objectStore("settings").getAllKeys())).map(String)).toEqual(["settings"]);
    db.close();
  });

  it("aRecordThatNoCallHereWroteIsNoChoice", async () => {
    const db = await freshDb();
    const tx = db.transaction("settings", "readwrite");
    tx.objectStore("settings").put("yes", "nav-hidden");
    await new Promise<void>((resolve) => { tx.oncomplete = (): void => resolve(); });
    expect(await navHiddenKept(db)).toBe(false);
    db.close();
  });
});
