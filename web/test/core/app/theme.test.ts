// The theme (the look's addendum, 2.2): the choice kept in the settings is
// put on the root, the attribute first and the two theme-color metas after
// it; `system` takes the attribute away and gives the metas back the two
// values the index wrote. The port here stands in for the page: it records
// what it is told, in order, and answers as a browser would.
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { ThemeController } from "../../../src/core/app/theme";
import type { ThemePort } from "../../../src/core/app/theme";
import { openDb } from "../../../src/core/store/db";
import { DEFAULT_SETTINGS, SettingsStore } from "../../../src/core/store/settings";

// A page of two metas. Each write is one string of `calls`, and so is each
// reading of the page's colour; reading the metas is not recorded. The colour
// is the dark theme's under the attribute `dark`, and the light theme's
// otherwise; the metas read back as they were last set, as a page's do.
class RecordingPort implements ThemePort {
  readonly calls: string[] = [];
  #theme: "light" | "dark" | null = null;
  #metas: string[] = ["#f5f1e8", "#0a0b0e"];

  setTheme(theme: "light" | "dark" | null): void {
    this.#theme = theme;
    this.calls.push("theme:" + String(theme));
  }

  pageColour(): string {
    this.calls.push("colour?");
    return this.#theme === "dark" ? "rgb(10, 11, 14)" : "rgb(245, 241, 232)";
  }

  metaContents(): string[] {
    return [...this.#metas];
  }

  setMetaContents(contents: readonly string[]): void {
    this.#metas = [...contents];
    this.calls.push("metas:" + contents.join("|"));
  }
}

describe("the theme on the page (the look's addendum, 2.2)", () => {
  let port: RecordingPort;
  let store: SettingsStore;
  beforeEach(async () => {
    port = new RecordingPort();
    store = new SettingsStore(await openDb(new IDBFactory()));
  });

  it("aFixedChoiceSetsTheAttributeAndBothMetas", async () => {
    await store.write({ ...DEFAULT_SETTINGS, theme: "dark" });
    const c = new ThemeController(port, store);
    expect(port.calls).toEqual([]);                                  // nothing before start
    await c.start();
    expect(port.calls).toEqual(["theme:dark", "colour?", "metas:rgb(10, 11, 14)|rgb(10, 11, 14)"]);   // the attribute first: the colour is read under it
    expect(c.theme.get()).toBe("dark");
  });

  it("systemRemovesTheAttributeAndRestoresTheTwoValues", async () => {
    const c = new ThemeController(port, store); await c.start();
    await c.choose("light"); port.calls.length = 0;
    await c.choose("system");
    expect(port.calls).toEqual(["theme:null", "metas:#f5f1e8|#0a0b0e"]);
    expect((await store.read()).theme).toBe("system");
  });

  it("aChoiceIsAppliedAtOnceAndKeptWithTheOtherSettings", async () => {
    await store.write({ ...DEFAULT_SETTINGS, hold_seconds: 5, quick_replies: ["Go ahead"] });
    const c = new ThemeController(port, store); await c.start();
    const done = c.choose("dark");
    expect([c.theme.get(), port.calls.at(-1)]).toEqual(["dark", "metas:rgb(10, 11, 14)|rgb(10, 11, 14)"]);   // before the store answered
    await done;
    expect(await store.read()).toEqual({ ...DEFAULT_SETTINGS, hold_seconds: 5, quick_replies: ["Go ahead"], theme: "dark" });
  });

  it("aStoreThatCannotBeReadIsSystem", async () => {
    const c = new ThemeController(port, { read: () => Promise.reject(new Error("x")), write: () => Promise.resolve() });
    await expect(c.start()).resolves.toBeUndefined();
    expect([c.theme.get(), port.calls]).toEqual(["system", ["theme:null", "metas:#f5f1e8|#0a0b0e"]]);
  });

  it("aWriteThatFailsLeavesThePageAsChosen", async () => {
    const c = new ThemeController(port, { read: () => Promise.resolve({ ...DEFAULT_SETTINGS }), write: () => Promise.reject(new Error("x")) });
    await c.start();
    await expect(c.choose("dark")).rejects.toThrow("x");
    expect(c.theme.get()).toBe("dark");
    expect(port.calls.at(-1)).toBe("metas:rgb(10, 11, 14)|rgb(10, 11, 14)");
  });

  it("reloadFollowsWhatAnotherTabWrote", async () => {
    const c = new ThemeController(port, store); await c.start();
    expect([c.theme.get(), port.calls]).toEqual(["system", ["theme:null", "metas:#f5f1e8|#0a0b0e"]]);
    await store.write({ ...DEFAULT_SETTINGS, theme: "light" });      // another tab's write: this controller is not told
    await c.reload();
    expect(port.calls.slice(-3)).toEqual(["theme:light", "colour?", "metas:rgb(245, 241, 232)|rgb(245, 241, 232)"]);
    expect(c.theme.get()).toBe("light");
  });
});
