// What Settings' screen draws and what its controls take (the design,
// section 8, 5.3, 5.4 and 10.2; the look-and-feel addendum, 2.2 and section
// 8): the screen as one value of John's settings and the app's cells; what a
// change of the hold, of `Double the hold` and of the full swipe comes to;
// the theme's choice told to the other tabs once it is kept; the quick
// replies' editor, whose fields' texts and whose wait are its own; what the
// web push block draws of each view; and the time log's export.
//
// The clock is T0, 2026-11-07T22:20:05.000Z: 14:20:05 on Saturday 7 November
// in Los Angeles. Every character outside ASCII is written as its escape: the
// middle dot is "\u00B7".
import { describe, expect, it } from "vitest";
import * as L from "../../../src/core/lines";
import type { PushView } from "../../../src/core/push";
import { deviceRows, homeAssistantPath, TIME_LOG_FILE } from "../../../src/core/settings/rules";
import { HOLD_RANGE, LogExport, ReplyEditor, TIME_LOG_TYPE, doubleChosen, hereDrawn, holdChosen, pushDrawn, pushTurnsOff, settingsScreen, swipeChosen,
  themeChosen } from "../../../src/core/settings/screen";
import type { SettingsShown } from "../../../src/core/settings/screen";
import { SETTLE_MS } from "../../../src/core/settle";
import { DEFAULT_SETTINGS } from "../../../src/core/store/settings";
import type { Settings, Theme } from "../../../src/core/store/settings";
import { settle, TestClock } from "../../support/clock";
import { T0 } from "../../support/keys";
import { dev } from "../../support/security";
import { HEALTH } from "../../support/session";

const LA = "America/Los_Angeles";
const OWN = "7c1e2b9a40d3";
const ROSTER = [dev("aaaaaaaaaaaa", { name: "Mac Chrome", sig_key_sha256: "cd".repeat(32) }), dev(OWN, { name: "Phone Safari" })];
const TRIPPED: Settings = { ...DEFAULT_SETTINGS, full_swipe_tripped_at: "2026-11-07T22:20:05.000Z", full_swipe_trip_corrected: 2, full_swipe_trip_answers: 60 };

// What the screen is made of, with everything known, in a browser's tab.
const SHOWN: SettingsShown = { settings: DEFAULT_SETTINGS, roster: ROSTER, ownDeviceId: OWN, persistent: true, health: HEALTH, installed: false, nowMs: T0, timeZone: LA };

describe("Settings' screen as one value (section 8)", () => {
  it("theScreenIsTheSettingsTheRosterTheStorageThePathAndTheHint", () => {
    expect(settingsScreen(SHOWN)).toEqual({
      hold: { value: "3", line: "Hold 3 s", said: "3 s", doubled: false },
      swipe: { value: "automatic", choices: [{ value: "on", label: "On" }, { value: "off", label: "Off" }, { value: "automatic", label: "Automatic" }],
        footer: "A full swipe still marks a notice read or a chat done for now.", trip: null },
      devices: [
        { deviceId: OWN, name: "Phone Safari", line: "web \u00B7 active \u00B7 since 14:02 \u00B7 this device", fingerprint: "ab".repeat(32), own: true },
        { deviceId: "aaaaaaaaaaaa", name: "Mac Chrome", line: "web \u00B7 active \u00B7 since 14:02", fingerprint: "cd".repeat(32), own: false }],
      storage: "Storage: persistent",
      homeAssistant: { device: null, state: "off" },
      installHint: "Install: Add to Home Screen, Add to Dock, or the browser's Install",
      keys: true,
    });
    // The key map is offered where the device has keys to press, which is wherever the browser does not say otherwise (J141; the lead's word of
    // 2026-12-04: on a phone it lists keys he has not).
    expect([settingsScreen({ ...SHOWN, keys: true }).keys, settingsScreen({ ...SHOWN, keys: false }).keys]).toEqual([true, false]);
    // The rows and the path are the rules' own, of the same roster, health, clock and zone.
    expect(settingsScreen(SHOWN).devices).toEqual(deviceRows(ROSTER, OWN, T0, LA));
    expect(settingsScreen(SHOWN).homeAssistant).toEqual(homeAssistantPath(HEALTH, T0, LA));
    // The hold's range is 0 to 5 by 1, as the range input spells it.
    expect(HOLD_RANGE).toEqual({ min: "0", max: "5", step: "1" });
  });

  it("theHoldAndTheFullSwipeAreJohnsSettingsAsTheyStand", () => {
    const screen = settingsScreen({ ...SHOWN, settings: { ...TRIPPED, hold_seconds: 0, double_hold: true } });
    expect(screen.hold).toEqual({ value: "0", line: "Hold 0 s", said: "0 s", doubled: true });
    expect([screen.swipe!.value, screen.swipe!.trip]).toEqual(["automatic", "Full swipe turned off: 2 of 60 corrected"]);
    // Under `on` and `off` a trip kept beside them says nothing.
    for (const full_swipe of ["on", "off"] as const) {
      const fixed = settingsScreen({ ...SHOWN, settings: { ...TRIPPED, full_swipe } }).swipe!;
      expect([fixed.value, fixed.trip], full_swipe).toEqual([full_swipe, null]);
    }
  });

  it("eachPartIsAbsentWhileWhatItShowsIsNotKnown", () => {
    // With no session there are no settings to show or to change.
    const bare = settingsScreen({ ...SHOWN, settings: null });
    expect([bare.hold, bare.swipe]).toEqual([null, null]);
    // The device list needs the roster and this device's id.
    expect(settingsScreen({ ...SHOWN, roster: null }).devices).toBeNull();
    expect(settingsScreen({ ...SHOWN, ownDeviceId: null }).devices).toBeNull();
    expect(settingsScreen({ ...SHOWN, roster: [] }).devices).toEqual([]);
    // 5.4's two lines, and neither while the browser has not said which holds.
    expect([true, false, null].map((persistent) => settingsScreen({ ...SHOWN, persistent }).storage)).toEqual([
      "Storage: persistent", "Storage: the browser may clear it, and this browser would then be paired again", null]);
    expect(settingsScreen({ ...SHOWN, health: null }).homeAssistant).toBeNull();
    // An installed window is told nothing of installing.
    expect(settingsScreen({ ...SHOWN, installed: true }).installHint).toBeNull();
  });
});

describe("what a change of a control comes to (S5.6, S6.6, E17)", () => {
  it("eachChangeIsTheWholeSettingsWithItsOneKeyChanged", () => {
    const settings: Settings = { ...TRIPPED, quick_replies: ["On it"] };
    expect(holdChosen(settings, "5")).toEqual({ ...settings, hold_seconds: 5 });
    expect(holdChosen(settings, "0")).toEqual({ ...settings, hold_seconds: 0 });
    expect(doubleChosen(settings, true)).toEqual({ ...settings, double_hold: true });
    expect(swipeChosen(settings, "off")).toEqual({ ...settings, full_swipe: "off" });
    for (const value of ["on", "off", "automatic"] as const) expect(swipeChosen(settings, value).full_swipe, value).toBe(value);
    // The trip and the range are the session's rules to apply (settings/rules.ts): nothing here clears or clamps.
    expect(swipeChosen(settings, "on").full_swipe_tripped_at).toBe(TRIPPED.full_swipe_tripped_at);
    expect(holdChosen(settings, "9").hold_seconds).toBe(9);
  });

  it("aValueThatIsNoChoiceLeavesTheSettingsAsTheyAre", () => {
    for (const value of ["", "On", "auto", "true"]) expect(swipeChosen(TRIPPED, value), value).toBe(TRIPPED);
    // A hold that is no number is the session's to read: it keeps the hold in force.
    expect(Number.isNaN(holdChosen(TRIPPED, "three").hold_seconds)).toBe(true);
  });
});

describe("the theme's choice (the addendum, 2.2; the pre-flight's F18)", () => {
  it("theOtherTabsAreToldOnceTheChoiceIsKept", async () => {
    const log: string[] = [];
    let keep: () => void = () => undefined;
    const theme = { choose: (choice: Theme): Promise<void> => { log.push("choose " + choice); return new Promise((resolve) => { keep = resolve; }); } };
    const done = themeChosen(theme, "dark", () => void log.push("told"));
    await settle();
    expect(log).toEqual(["choose dark"]);
    keep();
    await done;
    expect(log).toEqual(["choose dark", "told"]);
  });

  it("aChoiceTheStoreCouldNotKeepIsToldToNobodyAndRejectsNothing", async () => {
    let told = 0;
    const failing = { choose: (): Promise<void> => Promise.reject(new Error("the settings could not be written")) };
    await expect(themeChosen(failing, "light", () => void (told += 1))).resolves.toBeUndefined();
    expect(told).toBe(0);
    // Nor does a telling that throws.
    await expect(themeChosen({ choose: () => Promise.resolve() }, "light", () => { throw new Error("the channel is closed"); })).resolves.toBeUndefined();
  });
});

// An editor over a clock of the test's own, with the lists it was asked to
// keep, and `list`, the settings' list as the screen would hand it in.
function editor(first: string[] = [], save?: (list: string[]) => Promise<void>): { e: ReplyEditor; clock: TestClock; saved: string[][]; faults: unknown[]; list: () => string[] } {
  const clock = new TestClock(), saved: string[][] = [], faults: unknown[] = [];
  let kept = first;
  const e = new ReplyEditor({ save: (list) => { saved.push(list); kept = list; return save === undefined ? Promise.resolve() : save(list); }, now: clock.now,
    onFault: (error) => void faults.push(error) });
  return { e, clock, saved, faults, list: () => kept };
}

// The editor of `first`, drawn once, with the wait of that first drawing over.
async function settled(first: string[] = []): Promise<ReturnType<typeof editor>> {
  const made = editor(first);
  made.e.drawn(first);
  await made.clock.advance(SETTLE_MS);
  return made;
}

describe("the quick replies' editor (the addendum, section 8)", () => {
  it("theEditorDrawsTheListTheCountAndWhichRowIsFirstAndLast", async () => {
    const { e, list } = await settled(["On it", "Go ahead", "Show me the diff"]);
    expect(e.drawn(list())).toEqual({
      rows: [{ index: 0, text: "On it", first: true, last: false }, { index: 1, text: "Go ahead", first: false, last: false },
        { index: 2, text: "Show me the diff", first: false, last: true }],
      fresh: "", count: "3 of 12", line: null, waits: false,
    });
    // One reply is the first and the last; none is no row.
    expect((await settled(["On it"])).e.drawn(["On it"]).rows).toEqual([{ index: 0, text: "On it", first: true, last: true }]);
    expect((await settled()).e.drawn([])).toEqual({ rows: [], fresh: "", count: "0 of 12", line: null, waits: false });
  });

  it("aReplyTypedAndAddedIsOneSaveAndEmptiesItsField", async () => {
    const { e, saved, list } = await settled(["On it"]);
    e.typed("  Go ahead ");
    expect(e.drawn(list()).fresh).toBe("  Go ahead ");
    expect(saved).toEqual([]);
    expect(e.add(1)).toBe(true);
    expect(saved).toEqual([["On it", "Go ahead"]]);
    expect(e.drawn(list())).toMatchObject({ fresh: "", count: "2 of 12", line: null, rows: [{ text: "On it" }, { text: "Go ahead" }] });
  });

  it("returnInTheNewFieldAddsAsTheButtonDoesAndNeverWaits", () => {
    const { e, saved } = editor();
    // The very first drawing: the buttons wait, and the keyboard's Return in the field does not.
    expect(e.drawn([]).waits).toBe(true);
    e.typed("On it");
    expect(e.add(1)).toBe(false);
    expect(saved).toEqual([]);
    expect(e.entered()).toBe(true);
    expect(saved).toEqual([["On it"]]);
  });

  it("aRefusedReplyWritesNothingKeepsItsTextAndSaysWhy", async () => {
    const twelve = Array.from({ length: 12 }, (_, n) => "reply " + String(n + 1));
    for (const [first, typed, line] of [
      [["On it"], "On it", "Not added: already in the list."],
      [["On it"], "x".repeat(41), "Not added: at most 40 characters, this one has 41."],
      [twelve, "one more", "Not added: the list holds 12."],
      // An empty text says nothing, and is not added.
      [["On it"], "   ", null]] as const) {
      const { e, saved } = await settled([...first]);
      e.typed(typed);
      expect(e.add(1), typed).toBe(false);
      expect([saved, e.drawn([...first]).fresh, e.drawn([...first]).line], typed).toEqual([[], typed, line]);
    }
  });

  it("theLineOfARefusalGoesWithTheNextEditThatIsTaken", async () => {
    const { e, list } = await settled(["On it"]);
    e.typed("On it");
    e.add(1);
    expect(e.drawn(list()).line).toBe("Not added: already in the list.");
    e.typed("Go ahead");
    // Typing alone leaves the line: it is the reason of the last edit.
    expect(e.drawn(list()).line).toBe("Not added: already in the list.");
    expect(e.entered()).toBe(true);
    expect(e.drawn(list()).line).toBeNull();
  });

  it("aRowsFieldHoldsWhatIsTypedUntilItsChangeCommitsIt", async () => {
    const { e, saved, list } = await settled(["On it", "Go ahead"]);
    e.rowTyped(1, "Go ahead, and show me");
    // Typed, not yet committed: the field shows it through every drawing, and nothing is written.
    expect(e.drawn(list()).rows.map((row) => row.text)).toEqual(["On it", "Go ahead, and show me"]);
    expect(saved).toEqual([]);
    expect(e.rowChanged(1, " Go ahead, and show me ")).toBe(true);
    expect(saved).toEqual([["On it", "Go ahead, and show me"]]);
    expect(e.drawn(list()).rows.map((row) => row.text)).toEqual(["On it", "Go ahead, and show me"]);
    // An edit in place moves no row: nothing waits for it.
    expect(e.drawn(list()).waits).toBe(false);
  });

  it("aRowsEditThatIsRefusedKeepsItsTextInItsFieldAndWritesNothing", async () => {
    const { e, saved, list } = await settled(["On it", "Go ahead"]);
    e.rowTyped(1, "On it");
    expect(e.rowChanged(1, "On it")).toBe(false);
    expect(saved).toEqual([]);
    expect(e.drawn(list())).toMatchObject({ rows: [{ text: "On it" }, { text: "On it" }], line: "Not added: already in the list." });
    // Its own text is no repeat, and with only the spaces about it changed nothing is written.
    e.rowTyped(1, " Go ahead ");
    expect(e.rowChanged(1, " Go ahead ")).toBe(false);
    expect(saved).toEqual([]);
    expect(e.drawn(list())).toMatchObject({ rows: [{ text: "On it" }, { text: "Go ahead" }], line: null });
  });

  it("anEditToNothingRemovesTheReply", async () => {
    const { e, saved, list } = await settled(["On it", "Go ahead", "Later"]);
    e.rowTyped(2, "Later, maybe");
    e.rowTyped(1, "  ");
    expect(e.rowChanged(1, "  ")).toBe(true);
    expect(saved).toEqual([["On it", "Later"]]);
    // What was typed in the row after it moves up with its row; and the rows moved, so the buttons wait.
    expect(e.drawn(list())).toMatchObject({ rows: [{ text: "On it" }, { text: "Later, maybe" }], count: "2 of 12", waits: true });
  });

  it("moveUpMoveDownAndRemoveAreOneSaveEach", async () => {
    const { e, clock, saved, list } = await settled(["a", "b", "c"]);
    expect(e.move(2, true, 1)).toBe(true);
    await clock.advance(SETTLE_MS);
    expect(e.move(0, false, 0)).toBe(true);
    await clock.advance(SETTLE_MS);
    expect(e.remove(1, 1)).toBe(true);
    expect(saved).toEqual([["a", "c", "b"], ["c", "a", "b"], ["c", "b"]]);
    expect(e.drawn(list()).rows.map((row) => row.text)).toEqual(["c", "b"]);
  });

  it("theFirstDoesNotMoveUpNorTheLastDownAndAPlaceTheListLacksIsNoRow", async () => {
    const { e, saved } = await settled(["a", "b"]);
    expect([e.move(0, true, 1), e.move(1, false, 1), e.move(2, true, 1), e.remove(2, 1), e.remove(-1, 1), e.rowChanged(2, "c")]).toEqual([false, false, false, false, false, false]);
    e.rowTyped(2, "c");
    expect(e.drawn(["a", "b"]).rows.map((row) => row.text)).toEqual(["a", "b"]);
    expect(saved).toEqual([]);
  });

  it("whatIsTypedInARowGoesWithItsRowWhenRowsMove", async () => {
    const { e, clock, list } = await settled(["a", "b", "c"]);
    e.rowTyped(0, "a, typed");
    e.move(0, false, 1);
    expect(e.drawn(list()).rows.map((row) => row.text)).toEqual(["b", "a, typed", "c"]);
    await clock.advance(SETTLE_MS);
    e.remove(0, 1);
    expect(e.drawn(list()).rows.map((row) => row.text)).toEqual(["a, typed", "c"]);
    await clock.advance(SETTLE_MS);
    // The row removed takes what was typed in it along.
    e.remove(0, 1);
    expect(e.drawn(list()).rows.map((row) => row.text)).toEqual(["c"]);
  });

  it("theButtonsTakeNothingUntilTheRowsHaveStoodStill", async () => {
    const { e, clock, saved, list } = editor(["a", "b", "c"]);
    // The first drawing: every row has just come to its place.
    expect(e.drawn(list()).waits).toBe(true);
    expect(e.waitsFor()).toBe(SETTLE_MS);
    expect([e.remove(0, 1), e.move(1, true, 1), e.add(1)]).toEqual([false, false, false]);
    await clock.advance(SETTLE_MS - 1);
    expect([e.drawn(list()).waits, e.waitsFor(), e.remove(0, 1)]).toEqual([true, 1, false]);
    await clock.advance(1);
    expect([e.drawn(list()).waits, e.waitsFor()]).toEqual([false, null]);
    // A row removed: the next has moved up under the pointer, and the same press again takes nothing.
    expect(e.remove(0, 1)).toBe(true);
    expect([e.drawn(list()).waits, e.remove(0, 1), e.move(0, false, 1)]).toEqual([true, false, false]);
    expect(saved).toEqual([["b", "c"]]);
    // A reply added moves Add itself down a row.
    await clock.advance(SETTLE_MS);
    e.typed("d");
    expect(e.add(1)).toBe(true);
    e.typed("e");
    expect([e.add(1), e.remove(2, 1)]).toEqual([false, false]);
    expect(saved).toEqual([["b", "c"], ["b", "c", "d"]]);
  });

  it("theSecondClickOfADoubleClickTakesNothing", async () => {
    const { e, saved } = await settled(["a", "b", "c"]);
    expect([e.remove(0, 2), e.move(1, true, 2), e.move(1, false, 3)]).toEqual([false, false, false]);
    e.typed("d");
    expect(e.add(2)).toBe(false);
    expect(saved).toEqual([]);
    // A press of the keyboard has no count, and is taken.
    expect(e.remove(0, 0)).toBe(true);
  });

  it("aListChangedElsewhereIsDrawnWithNothingTypedInItsRowsAndWaits", async () => {
    const { e } = await settled(["a", "b"]);
    e.rowTyped(1, "b, typed");
    e.typed("fresh");
    // Another tab wrote the list: the rows are others now, and what was typed by place is no row's any more.
    expect(e.drawn(["b", "a", "c"])).toMatchObject({ rows: [{ text: "b" }, { text: "a" }, { text: "c" }], fresh: "fresh", count: "3 of 12", waits: true });
    expect(e.remove(0, 1)).toBe(false);
    // The same list drawn again begins no wait anew.
    const { e: other, clock } = await settled(["a"]);
    await clock.advance(5);
    expect([other.drawn(["a"]).waits, other.waitsFor()]).toEqual([false, null]);
  });

  it("eachChangeOfWhatTheEditorHoldsIsToldSoThatTheScreenDrawsAgain", async () => {
    const { e } = await settled(["a", "b"]);
    const seen: number[] = [];
    e.changes.subscribe((count) => void seen.push(count));
    e.typed("c");
    e.rowTyped(0, "a!");
    e.add(1);
    e.rowChanged(0, "a!");
    expect(seen.length).toBeGreaterThanOrEqual(4);
    expect(new Set(seen).size).toBe(seen.length);
  });

  // The screen draws the settings' own list at each telling: the save, which
  // puts the new list there at once, is begun before the screen is told.
  it("theSaveIsBegunBeforeTheScreenIsTold", async () => {
    const { e, saved } = await settled(["a", "b"]);
    const seen: number[] = [];
    e.changes.subscribe(() => void seen.push(saved.length));
    e.remove(0, 1);
    expect(seen).toEqual([1]);
  });

  it("aSaveThatRejectsAndAListenerThatThrowsAreHandedOnAndStopNothing", async () => {
    const failed = new Error("the settings could not be written");
    const { e, clock, faults, saved } = editor(["a"], () => Promise.reject(failed));
    e.drawn(["a"]);
    await clock.advance(SETTLE_MS);
    e.changes.subscribe(() => { throw new Error("a listener's own"); });
    expect(() => e.typed("b")).not.toThrow();
    expect(e.add(1)).toBe(true);
    await settle();
    expect(saved).toEqual([["a", "b"]]);
    expect(faults).toContain(failed);
    expect(faults.length).toBeGreaterThan(1);
  });
});

// J224: the switch of the notifications the page raises by itself (core/notifyHere.ts).
describe("what the block of the page's own notifications draws of each view (J224)", () => {
  const SAYS = "While this is on, this tab stays connected to hera in the background, so that it can tell you when something new waits.";

  it("anUnsupportedBrowserHasNoBlockAndTheBoxIsOnOnlyWhereThePageRaisesThem", () => {
    expect(hereDrawn("unsupported")).toBeNull();
    expect(hereDrawn("off")).toEqual({ view: "off", on: false, says: SAYS, line: null });
    expect(hereDrawn("on")).toEqual({ view: "on", on: true, says: SAYS, line: null });
  });

  // The lead's word of 2026-12-14: the line under the switch says in plain words that this tab stays connected in the background while
  // the switch is on (net/listen.ts). It stands where he can have the switch on, so that he reads it before he presses; and not under
  // `blocked` (the review of 2026-12-15), where the tab does not stay connected and the line would say what is not so.
  it("theLineSaysThatTheTabStaysConnectedWhereTheSwitchCanBeOnAndIsNotDrawnWhereItIsBlocked", () => {
    for (const view of ["off", "on"] as const) expect(hereDrawn(view)!.says, view).toBe(SAYS);
    expect(hereDrawn("blocked")!.says).toBeNull();
    expect(SAYS).toBe(L.notifyHereSays);
    expect(SAYS).toMatch(/this tab stays connected to hera in the background/);
  });

  it("aRefusedPermissionSaysWhereItIsAsWebPushsBlockDoesOfItsOwn", () => {
    expect(hereDrawn("blocked")).toEqual({ view: "blocked", on: false, says: null, line: "Notifications are blocked for this site in the browser's settings" });
    // The same sentence as web push's line of the same case, of notifications.
    expect(L.notificationsBlocked.replace(/^Notifications are/, "Web push is")).toBe(L.webPushBlocked);
    expect(L.notifyHere).toBe("Notify here while this page is open");
  });
});

describe("what the web push block draws of each view (10.2)", () => {
  const ON: PushView = { name: "on", host: "web.push.apple.com", state: "ok" };

  it("anUnsupportedBrowserHasNoBlockAndATabOnIosTheInstallLineAlone", () => {
    expect(pushDrawn({ name: "unsupported" }, null, false)).toBeNull();
    expect(pushDrawn({ name: "needsInstall" }, null, false)).toEqual({ view: "needsInstall", install: "Install the app to the Home Screen to turn web push on", toggle: null,
      state: null, test: null, line: null });
  });

  it("eachViewHasItsCheckboxItsStateItsTestAndItsLine", () => {
    expect(pushDrawn({ name: "off" }, null, false)).toEqual({ view: "off", install: null, toggle: { on: false, disabled: false, busy: false }, state: null, test: null, line: null });
    expect(pushDrawn({ name: "blocked" }, null, false)).toEqual({ view: "blocked", install: null, toggle: { on: false, disabled: false, busy: false }, state: null, test: null,
      line: "Web push is blocked for this site in the browser's settings" });
    expect(pushDrawn(ON, null, false)).toEqual({ view: "on", install: null, toggle: { on: true, disabled: false, busy: false }, state: "web.push.apple.com \u00B7 ok",
      test: { busy: false }, line: null });
    // hera's host and state are shown as served.
    expect(pushDrawn({ name: "on", host: "fcm.googleapis.com", state: "failing" }, null, false)!.state).toBe("fcm.googleapis.com \u00B7 failing");
    // hera has not yet said whether push can be turned on: the checkbox waits, disabled, under her line or the connection's.
    expect(pushDrawn({ name: "unknown", line: "Offline \u00B7 last synced 14:20:05" }, null, false)).toEqual({ view: "unknown", install: null,
      toggle: { on: false, disabled: true, busy: false }, state: null, test: null, line: "Offline \u00B7 last synced 14:20:05" });
  });

  // hera has no push key, which nothing he does on the page changes: there is no checkbox, where one stood disabled until 2026-12-04 (J141), and her
  // line that web push is not set up is followed by what sets it up, the four steps of the gateway's README.
  it("whereHeraHasNoPushKeyThereIsNoCheckboxAndTheLineSaysWhatSetsItUp", () => {
    const drawn = pushDrawn({ name: "serverOff", line: "Web push is not set up on hera." }, null, false);
    expect(drawn).toEqual({ view: "serverOff", install: null, toggle: null, state: null, test: null,
      line: "Web push is not set up on hera. To set it up, at hera: make a key with agent-inbox vapid new, keep it in the login keychain as agent-inbox-vapid-key, set push_contact in gateway.toml, and restart the gateway. The gateway's README has each step under \"Web push\"." });
    expect(drawn!.line).toBe("Web push is not set up on hera. " + L.webPushSetUp);
    // Busy or not, there is nothing to hold; and a line of the model's own, her word for a later call, is followed by the same.
    expect(pushDrawn({ name: "serverOff", line: "Web push is not set up on hera." }, null, true)!.toggle).toBeNull();
    expect(pushDrawn({ name: "serverOff", line: "Web push is not set up on hera." }, "Too many requests: wait 41 s.", false)!.line).toBe("Too many requests: wait 41 s. " + L.webPushSetUp);
    // Each step is named as the README names it.
    for (const step of ["agent-inbox vapid new", "agent-inbox-vapid-key", "push_contact in gateway.toml", "restart the gateway", "\"Web push\""]) expect(L.webPushSetUp, step).toContain(step);
  });

  it("theModelsLineIsTheLineWheneverItHasOne", () => {
    const refused = "Too many requests: wait 41 s.";
    expect(pushDrawn(ON, refused, false)!.line).toBe(refused);
    expect(pushDrawn({ name: "off" }, "This browser's push service is not one hera sends to.", false)!.line).toBe("This browser's push service is not one hera sends to.");
    expect(pushDrawn({ name: "blocked" }, refused, false)!.line).toBe(refused);
    expect(pushDrawn({ name: "unknown", line: "Offline \u00B7 last synced 14:20:05" }, refused, false)!.line).toBe(refused);
    expect(pushDrawn({ name: "needsInstall" }, null, false)!.line).toBeNull();
  });

  it("whileTheModelIsBusyEveryControlIsHeld", () => {
    expect(pushDrawn(ON, null, true)).toMatchObject({ toggle: { on: true, disabled: true, busy: true }, test: { busy: true } });
    expect(pushDrawn({ name: "off" }, null, true)!.toggle).toEqual({ on: false, disabled: true, busy: true });
    expect(pushDrawn({ name: "blocked" }, null, true)!.toggle).toEqual({ on: false, disabled: true, busy: true });
    expect(pushDrawn({ name: "unknown", line: "Offline \u00B7 last synced 14:20:05" }, null, true)!.toggle).toEqual({ on: false, disabled: true, busy: true });
  });

  it("aTapTurnsPushOffOnlyWhereItIsOn", () => {
    expect(pushTurnsOff(ON)).toBe(true);
    for (const view of [{ name: "off" }, { name: "blocked" }, { name: "unknown", line: "x" }, { name: "serverOff", line: "x" }, { name: "needsInstall" }, { name: "unsupported" }] as PushView[])
      expect(pushTurnsOff(view), view.name).toBe(false);
  });
});

describe("the time log's export (S5.4; section 8)", () => {
  it("theLogIsReadAndSavedUnderItsNameAsJson", async () => {
    const saved: [string, string, string][] = [];
    const exported = new LogExport({ read: () => Promise.resolve('[{"item_id":"qna:000000000001"}]'), save: (name, text, type) => void saved.push([name, text, type]) });
    expect(exported.run()).toBe(true);
    // The button waits from the press, before anything is read.
    expect(exported.busy.get()).toBe(true);
    await settle();
    expect(saved).toEqual([["agent-inbox-times.json", '[{"item_id":"qna:000000000001"}]', "application/json"]]);
    expect([TIME_LOG_FILE, TIME_LOG_TYPE]).toEqual(["agent-inbox-times.json", "application/json"]);
    expect(exported.busy.get()).toBe(false);
  });

  it("aSecondPressWhileOneIsOnItsWaySavesNoSecondFile", async () => {
    const saved: string[] = [];
    let read: (text: string) => void = () => undefined;
    const exported = new LogExport({ read: () => new Promise((resolve) => { read = resolve; }), save: (name) => void saved.push(name) });
    expect([exported.run(), exported.run()]).toEqual([true, false]);
    read("[]");
    await settle();
    expect(saved).toEqual(["agent-inbox-times.json"]);
    // Once it has ended the next press is taken.
    expect(exported.run()).toBe(true);
  });

  it("aLogThatCannotBeReadSavesNothingIsHandedOnAndLetsTheButtonGo", async () => {
    const failed = new Error("the log could not be read"), faults: unknown[] = [], saved: string[] = [];
    const exported = new LogExport({ read: () => Promise.reject(failed), save: (name) => void saved.push(name), onFault: (error) => void faults.push(error) });
    exported.run();
    await settle();
    expect([saved, faults, exported.busy.get()]).toEqual([[], [failed], false]);
  });
});
