// What Settings' screen draws (the design, section 8, 5.3, 5.4 and 10.2; the
// look-and-feel addendum, 2.2, 4.5, 4.7 and section 8): the theme's setting
// first; the quick replies' editor; the hold with `Double the hold`; the
// full swipe with its footer and why it turned off; the device list,
// read-only; the storage line; web push's block; the Home Assistant path;
// the install hint; Reload; and the time log's export; and where the frame
// places the screen. Vitest runs without a DOM: each component here is a
// function of its props that calls no hook, drawn through
// test/support/vnode.ts, over the values core makes. The screen itself and
// the push control keep effects, and no test here can mount them: what they
// decide is core's (test/core/settings/screen.test.ts,
// test/core/settings/rules.test.ts), and what is read from their text is
// wiring. What needs a browser is the end-to-end tests'.
//
// The clock is T0, 2026-11-07T22:20:05.000Z: 14:20:05 on Saturday 7 November
// in Los Angeles. Every character outside ASCII is written as its escape: the
// middle dot is "\u00B7".
import { h } from "preact";
import { describe, expect, it } from "vitest";
import type { Layout } from "../../src/core/app/layout";
import type { Route } from "../../src/core/app/routes";
import { NoticeBoard } from "../../src/core/notice";
import type { PushView } from "../../src/core/push";
import { autoApproveDrawn } from "../../src/core/settings/autoApprove";
import { hereDrawn, pushDrawn, settingsScreen } from "../../src/core/settings/screen";
import type { RepliesDrawn, SettingsScreenModel, SettingsShown } from "../../src/core/settings/screen";
import { DEFAULT_SETTINGS } from "../../src/core/store/settings";
import type { Settings } from "../../src/core/store/settings";
import { decodeHealth } from "../../src/core/wire/health";
import { parseJson } from "../../src/core/wire/json";
import { Frame } from "../../src/ui/Frame";
import { AutoApproveBlock } from "../../src/ui/settings/AutoApprove";
import { Devices } from "../../src/ui/settings/Devices";
import { NotifyHereBlock } from "../../src/ui/settings/NotifyHere";
import { PushBlock } from "../../src/ui/settings/PushControl";
import { QuickReplies } from "../../src/ui/settings/QuickReplies";
import type { QuickRepliesProps } from "../../src/ui/settings/QuickReplies";
import { SettingsView } from "../../src/ui/settings/SettingsScreen";
import { WhyQuestion } from "../../src/ui/settings/WhyQuestion";
import type { SettingsViewProps } from "../../src/ui/settings/SettingsScreen";
import { TestClock } from "../support/clock";
import { expectDecls, rules } from "../support/css";
import { T0 } from "../support/keys";
import { fixture, readText } from "../support/node";
import { dev } from "../support/security";
import { HEALTH } from "../support/session";
import { all, byTestId, expand, textOf, withId } from "../support/vnode";
import type { El, Node } from "../support/vnode";

const LA = "America/Los_Angeles";
const OWN = "7c1e2b9a40d3";
const ROSTER = [dev("aaaaaaaaaaaa", { name: "Mac Chrome", sig_key_sha256: "cd".repeat(32) }), dev(OWN, { name: "Phone Safari" })];
const TRIPPED: Settings = { ...DEFAULT_SETTINGS, full_swipe_tripped_at: "2026-11-07T22:20:05.000Z", full_swipe_trip_corrected: 2, full_swipe_trip_answers: 60 };
const SHOWN: SettingsShown = { settings: DEFAULT_SETTINGS, roster: ROSTER, ownDeviceId: OWN, persistent: true, health: HEALTH, installed: false, nowMs: T0, timeZone: LA };

// The screen core makes of what is shown, with `over` in the place of some of it.
const model = (over: Partial<SettingsShown> = {}): SettingsScreenModel => settingsScreen({ ...SHOWN, ...over });

// The test ids of `nodes`, in document order.
const ids = (nodes: Node[]): string[] => all(nodes, (el) => typeof el.props["data-testid"] === "string").map((el) => String(el.props["data-testid"]));

// Whether a control is held: disabled, and saying that it is busy.
const held = (el: El): [unknown, unknown] => [el.props.disabled, el.props["aria-busy"]];

// What the view's hands were handed, in order.
type Noted = [string, ...unknown[]][];

// The view of `screen`, drawn, with what its hands were handed noted.
function viewOf(screen: SettingsScreenModel, more: Partial<SettingsViewProps> = {}): { nodes: El[]; noted: Noted } {
  const noted: Noted = [];
  const nodes = expand(SettingsView({ screen, theme: "dark", exporting: false, onTheme: (theme) => void noted.push(["theme", theme]), onHold: (value) => void noted.push(["hold", value]),
    onDouble: (doubled) => void noted.push(["double", doubled]), onSwipe: (value) => void noted.push(["swipe", value]), onExport: () => void noted.push(["export"]), ...more })) as El[];
  return { nodes, noted };
}

describe("Settings' view (section 8)", () => {
  it("theViewIsTheScreensOneValueDrawnInItsOrderTheThemeFirst", () => {
    const replies = h("div", { "data-testid": "the-replies" }), push = h("div", { "data-testid": "the-push" }), reload = h("div", { "data-testid": "the-reload" });
    const why = h("div", { "data-testid": "the-why" });
    const health = decodeHealth(parseJson(JSON.stringify({ ...(JSON.parse(fixture("stream-basic")) as { health: { notifier: object } }).health,
      notifier: { state: "ok", since: null, sent_today: 0, limit: 500, mode: "normal", device: "Phone Safari" } })));
    const { nodes } = viewOf(model({ settings: TRIPPED, health }), { replies, why, push, reload });
    const [root] = nodes;
    expect([nodes.length, root!.tag, root!.props.class, root!.props["data-testid"]]).toEqual([1, "div", "settings", "settings"]);
    expect(ids(nodes)).toEqual(["settings", "theme-setting", "theme-system", "theme-light", "theme-dark", "the-replies", "the-why", "hold-value", "hold", "double-hold", "full-swipe",
      "full-swipe-footer", "full-swipe-trip", "roster", "device-row", "device-name", "device-line", "device-key", "device-row", "device-name", "device-line", "device-key",
      "settings-storage", "the-push", "ha-path", "ha-device", "ha-state", "install-hint", "export-times", "the-reload"]);
    // Each setting is the look's setting: a section of that class, or what a slot hands.
    expect((root!.children as El[]).map((part) => [part.tag, part.props.class ?? part.props["data-testid"]])).toEqual([["section", "setting"], ["div", "the-replies"],
      ["div", "the-why"], ["section", "setting"], ["section", "setting"], ["section", "setting"], ["section", "setting"], ["div", "the-push"], ["section", "setting"], ["section", "setting"],
      ["section", "setting"]]);
    // The screen draws no heading of the root's: that is the frame's.
    expect(all(nodes, (el) => el.tag === "h1")).toEqual([]);
  });

  // John, 2026-12-09 (J200): "This is the text for the "why" question, although it should be customizable in the Settings".
  it("theWhyQuestionIsALabelledFieldOfSeveralLinesWithWhatItIsForAndAWayBackToTheDefault", () => {
    const noted: Noted = [];
    const drawn = (text: string, own: boolean): El[] => expand(WhyQuestion({ drawn: { text, own }, onTyped: (typed) => void noted.push(["typed", typed]),
      onChanged: (left) => void noted.push(["changed", left]), onDefault: () => void noted.push(["default"]) })) as El[];
    const nodes = drawn("What stops you?", true);
    const [block] = nodes;
    expect([nodes.length, block!.tag, block!.props.class, ids(nodes)]).toEqual([1, "section", "setting", ["why-question", "why-text", "why-says", "why-default"]]);
    const field = byTestId(nodes, "why-text"), says = byTestId(nodes, "why-says"), back = byTestId(nodes, "why-default");
    // The look's field, of three rows and at most the 500 characters a question has, holding the text core drew.
    expect([field.tag, field.props.class, field.props.rows, field.props.maxLength, field.props.value, field.props.autocomplete])
      .toEqual(["textarea", "field", 3, 500, "What stops you?", "off"]);
    // Its label names it, by its id, and the line under it says more of it.
    const [label] = all(nodes, (el) => el.tag === "label");
    expect([label!.props.class, textOf(label!), label!.props.for === field.props.id, typeof field.props.id]).toEqual(["label", "Why question", true, "string"]);
    expect([says.tag, says.props.class, field.props["aria-describedby"] === says.props.id, textOf(says)]).toEqual(["p", "field-status", true,
      "What the Why link sends a paused or blocked Pi session, from the fleet's summary. For this device only; left empty, it is the default again."]);
    // Each key is told, and the field's change, when he leaves it, is what keeps the text.
    (field.props.onInput as (event: unknown) => void)({ currentTarget: { value: "What st" } });
    (field.props.onChange as (event: unknown) => void)({ currentTarget: { value: "What stops you? " } });
    expect([back.tag, back.props.type, back.props.class, textOf(back), back.props.disabled]).toEqual(["button", "button", "btn", "Use the default", undefined]);
    (back.props.onClick as (event: unknown) => void)({});
    expect(noted).toEqual([["typed", "What st"], ["changed", "What stops you? "], ["default"]]);
    // With no question of his own the way back is there all the same, disabled: nothing of the block comes or goes.
    const plain = drawn("Why are you blocked, or paused? What is needed and how can I help you to continue?", false);
    expect([ids(plain), byTestId(plain, "why-default").props.disabled, byTestId(plain, "why-text").props.value]).toEqual([ids(nodes), true,
      "Why are you blocked, or paused? What is needed and how can I help you to continue?"]);
  });

  it("theThemesSettingShowsTheChoiceInForceAndHandsAChoiceOn", () => {
    const { nodes, noted } = viewOf(model());
    const pressed = (id: string): unknown => byTestId(nodes, id).props["aria-pressed"];
    expect([pressed("theme-system"), pressed("theme-light"), pressed("theme-dark")]).toEqual(["false", "false", "true"]);
    (byTestId(nodes, "theme-system").props.onClick as (event: unknown) => void)({});
    expect(noted).toEqual([["theme", "system"]]);
  });

  it("theHoldIsARangeFromNoneToFiveNamedByItsLineWithDoubleTheHoldBesideIt", () => {
    const { nodes, noted } = viewOf(model());
    const range = byTestId(nodes, "hold"), line = byTestId(nodes, "hold-value");
    expect([range.tag, range.props.type, range.props.min, range.props.max, range.props.step, range.props.value]).toEqual(["input", "range", "0", "5", "1", "3"]);
    // It is the look's range, and says its value with its unit, as core's line for a number of seconds has it (audit 2, row 5).
    expect([range.props.class, range.props["aria-valuetext"]]).toEqual(["range", "3 s"]);
    // The line is the range's label, by the range's id: so it names it, and says its value in words.
    expect([line.tag, line.props.class, textOf(line), line.props.for === range.props.id, typeof range.props.id]).toEqual(["label", "label", "Hold 3 s", true, "string"]);
    (range.props.onInput as (event: unknown) => void)({ currentTarget: { value: "5" } });
    // `Double the hold` is a checkbox in its label, whose words name it.
    const box = byTestId(nodes, "double-hold");
    const [label] = all(nodes, (el) => el.tag === "label" && el.children.includes(box));
    expect([box.tag, box.props.type, box.props.checked, label!.props.class, textOf(label!)]).toEqual(["input", "checkbox", false, "settings-check", "Double the hold"]);
    (box.props.onChange as (event: unknown) => void)({ currentTarget: { checked: true } });
    expect(noted).toEqual([["hold", "5"], ["double", true]]);
    const other = viewOf(model({ settings: { ...DEFAULT_SETTINGS, hold_seconds: 0, double_hold: true } })).nodes;
    expect([textOf(byTestId(other, "hold-value")), byTestId(other, "hold").props.value, byTestId(other, "double-hold").props.checked]).toEqual(["Hold 0 s", "0", true]);
    expect(byTestId(other, "hold").props["aria-valuetext"]).toBe("0 s");
  });

  it("theFullSwipeIsASelectOfThreeUnderItsNameOverItsFooter", () => {
    const { nodes, noted } = viewOf(model());
    const select = byTestId(nodes, "full-swipe"), footer = byTestId(nodes, "full-swipe-footer");
    expect([select.tag, select.props.value]).toEqual(["select", "automatic"]);
    expect((select.children as El[]).map((option) => [option.tag, option.props.value, textOf(option)])).toEqual([["option", "on", "On"], ["option", "off", "Off"],
      ["option", "automatic", "Automatic"]]);
    const [label] = all(nodes, (el) => el.tag === "label" && el.props.for === select.props.id);
    expect([label!.props.class, textOf(label!)]).toEqual(["label", "Full swipe to answer"]);
    expect([footer.tag, footer.props.class, textOf(footer), select.props["aria-describedby"] === footer.props.id]).toEqual(["p", "field-status",
      "A full swipe still marks a notice read or a chat done for now.", true]);
    (select.props.onChange as (event: unknown) => void)({ currentTarget: { value: "off" } });
    expect(noted).toEqual([["swipe", "off"]]);
    // Why it turned off is a note under the footer, absent while there is no trip.
    expect(withId(nodes, "full-swipe-trip")).toEqual([]);
    const trip = byTestId(viewOf(model({ settings: TRIPPED })).nodes, "full-swipe-trip");
    expect([trip.tag, trip.props.class, trip.props["data-tone"], textOf(trip)]).toEqual(["p", "quote", "attention", "Full swipe turned off: 2 of 60 corrected"]);
  });

  it("theStorageLineIsOneOfTheTwoAndAbsentWhileItIsNotKnown", () => {
    expect(textOf(byTestId(viewOf(model()).nodes, "settings-storage"))).toBe("Storage: persistent");
    expect(textOf(byTestId(viewOf(model({ persistent: false })).nodes, "settings-storage"))).toBe("Storage: the browser may clear it, and this browser would then be paired again");
    expect(withId(viewOf(model({ persistent: null })).nodes, "settings-storage")).toEqual([]);
    // This device's own block is Health's, and no part of Settings.
    expect(withId(viewOf(model()).nodes, "this-device")).toEqual([]);
  });

  it("theHomeAssistantPathIsReadOnlyWithItsDeviceWhereHeraNamesOne", () => {
    const basic = JSON.parse(fixture("stream-basic")) as { health: Record<string, unknown> };
    const health = (notifier: object) => decodeHealth(parseJson(JSON.stringify({ ...basic.health, notifier })));
    const named = viewOf(model({ health: health({ state: "ok", since: null, sent_today: 3, limit: 500, mode: "normal", device: "Phone Safari" }) })).nodes;
    const path = byTestId(named, "ha-path");
    expect([path.tag, path.props.class, ids([path])]).toEqual(["section", "setting", ["ha-path", "ha-device", "ha-state"]]);
    const [heading] = all([path], (el) => el.tag === "h2");
    expect([heading!.props.class, textOf(heading!)]).toEqual(["label", "Home Assistant"]);
    expect([byTestId(named, "ha-device").children, textOf(byTestId(named, "ha-state"))]).toEqual([["Phone Safari"], "ok"]);
    // The state alone where hera names no device; with since when where the snapshot says.
    const off = viewOf(model({ health: health({ state: "down", since: "2026-11-07T22:02:00.000Z", sent_today: 0, limit: 500, mode: "normal", device: null }) })).nodes;
    expect([withId(off, "ha-device"), textOf(byTestId(off, "ha-state"))]).toEqual([[], "down since 14:02"]);
    // With no snapshot there is no block; and it holds no control of any kind.
    expect(withId(viewOf(model({ health: null })).nodes, "ha-path")).toEqual([]);
    expect(all([path], (el) => ["button", "a", "input", "select"].includes(el.tag))).toEqual([]);
  });

  it("theInstallHintIsANoteAbsentInAnInstalledWindow", () => {
    const hint = byTestId(viewOf(model()).nodes, "install-hint");
    expect([hint.tag, hint.props.class, textOf(hint)]).toEqual(["p", "quote", "Install: Add to Home Screen, Add to Dock, or the browser's Install"]);
    expect(withId(viewOf(model({ installed: true })).nodes, "install-hint")).toEqual([]);
  });

  it("exportTimeLogIsAButtonNamedSoThatWaitsWhileAnExportIsOnItsWay", () => {
    const { nodes, noted } = viewOf(model());
    const button = byTestId(nodes, "export-times");
    expect([button.tag, button.props.type, button.props.class, textOf(button), held(button)]).toEqual(["button", "button", "btn", "Export time log", [undefined, undefined]]);
    (button.props.onClick as (event: unknown) => void)({});
    expect(noted).toEqual([["export"]]);
    expect(held(byTestId(viewOf(model(), { exporting: true }).nodes, "export-times"))).toEqual([true, "true"]);
    // With no session there is no log to export, and no settings to change.
    const bare = viewOf(model({ settings: null }), { exporting: null }).nodes;
    expect(ids(bare).filter((id) => ["export-times", "hold", "hold-value", "double-hold", "full-swipe", "full-swipe-footer"].includes(id))).toEqual([]);
    expect(withId(bare, "theme-setting")).toHaveLength(1);
  });

  // Section 8 draws the key map and the palette as a sheet on a phone, and
  // names no way to them without a keyboard: Settings' foot has a button for
  // each, which hands the page's own action on with itself, the control
  // that asked (W5's Task 27).
  it("theFootHasAButtonForTheKeyMapAndOneForThePaletteWhereTheScreenHandsTheirHand", () => {
    const opened: [unknown, unknown][] = [];
    const { nodes } = viewOf(model(), { onSheet: (action, opener) => void opened.push([action, opener]) });
    expect(ids(nodes).slice(-3)).toEqual(["export-times", "open-key-map", "open-palette"]);
    const map = byTestId(nodes, "open-key-map"), palette = byTestId(nodes, "open-palette");
    expect([map.tag, map.props.type, map.props.class, textOf(map), held(map)]).toEqual(["button", "button", "btn", "Key map", [undefined, undefined]]);
    expect([palette.tag, palette.props.type, palette.props.class, textOf(palette), held(palette)]).toEqual(["button", "button", "btn", "Command palette", [undefined, undefined]]);
    // Both stand in the foot's own setting, after the export.
    const foot = (byTestId(nodes, "settings").children as El[]).at(-1)!;
    expect([foot.props.class, withId(foot, "open-key-map").length, withId(foot, "open-palette").length]).toEqual(["setting", 1, 1]);
    const first = { name: "the key map's button" }, second = { name: "the palette's button" };
    (map.props.onClick as (event: unknown) => void)({ currentTarget: first });
    (palette.props.onClick as (event: unknown) => void)({ currentTarget: second });
    expect(opened).toEqual([[{ type: "keyMap" }, first], [{ type: "palette" }, second]]);
    // Handed no hand, as while no session stands, the view draws neither.
    const bare = viewOf(model()).nodes;
    expect([withId(bare, "open-key-map"), withId(bare, "open-palette")]).toEqual([[], []]);
    // On a device with no keys to press, a phone's page, the key map is not drawn, which would list keys he has not; the palette is, whose button
    // is the one way to it there and whose entries a tap takes.
    const keyless = viewOf(model({ keys: false }), { onSheet: (action, opener) => void opened.push([action, opener]) }).nodes;
    expect([withId(keyless, "open-key-map"), withId(keyless, "open-palette").length, ids(keyless).slice(-2)]).toEqual([[], 1, ["export-times", "open-palette"]]);
  });

  // Reload is drawn only while an update is offered, and takes a press at
  // once. As the foot's first child its coming moved the export and the two
  // buttons down by one place under the finger (W5's fix wave, X13): it is
  // the foot's last, so that with it or without it the three stand where
  // they stood.
  it("reloadIsTheFootsLastChildAndItsComingMovesNoButtonOfTheFoot", () => {
    const reload = h("div", { "data-testid": "the-reload" });
    const hand = (): void => undefined;
    const foot = (nodes: El[]): unknown[] => ((byTestId(nodes, "settings").children as El[]).at(-1)!.children as El[]).map((el) => el.props["data-testid"]);
    expect(foot(viewOf(model(), { reload, onSheet: hand }).nodes)).toEqual(["export-times", "open-key-map", "open-palette", "the-reload"]);
    for (const nothing of [false, null, undefined])
      expect(foot(viewOf(model(), { reload: nothing, onSheet: hand }).nodes), String(nothing)).toEqual(["export-times", "open-key-map", "open-palette"]);
    // With no session's export and no hand for the sheets it is the foot's one child.
    expect(foot(viewOf(model(), { reload, exporting: null }).nodes)).toEqual(["the-reload"]);
  });

  it("theSlotsDrawNothingWhereTheScreenHandsNone", () => {
    for (const nothing of [false, null, undefined]) {
      const { nodes } = viewOf(model({ settings: null, roster: null, persistent: null, health: null, installed: true }), { replies: nothing, push: nothing, reload: nothing, exporting: null });
      expect(ids(nodes), String(nothing)).toEqual(["settings", "theme-setting", "theme-system", "theme-light", "theme-dark"]);
    }
  });
});

describe("the device list (5.3)", () => {
  const rows = model().devices!;

  it("eachDeviceIsItsNameItsLineAndItsKeysFingerprintThisDeviceFirst", () => {
    const [section] = expand(Devices({ rows })) as [El];
    expect([section.tag, section.props.class, section.props["data-testid"]]).toEqual(["section", "setting", "roster"]);
    const [heading] = all([section], (el) => el.tag === "h2");
    expect([heading!.props.class, textOf(heading!)]).toEqual(["label", "Roster"]);
    const drawn = withId(section, "device-row");
    expect(drawn.map((row) => [row.tag, row.props["data-device"], row.props["data-own"], "data-own" in row.props])).toEqual([["li", OWN, "true", true],
      ["li", "aaaaaaaaaaaa", undefined, false]]);
    expect(drawn.map((row) => [textOf(byTestId([row], "device-name")), textOf(byTestId([row], "device-line"))])).toEqual([
      ["Phone Safari", "web \u00B7 active \u00B7 since 14:02 \u00B7 this device"], ["Mac Chrome", "web \u00B7 active \u00B7 since 14:02"]]);
    // The key: `sig` as its label, and the 64 hex whole, in the mono face.
    const key = byTestId([drawn[1]!], "device-key");
    expect((key.children as El[]).map((part) => [part.tag, part.props.class, textOf(part)])).toEqual([["span", "field-label", "sig"], ["span", "mono", "cd".repeat(32)]]);
    expect(textOf(byTestId([drawn[0]!], "device-key"))).toBe("sig" + "ab".repeat(32));
    // A roster of none is the heading over no row.
    expect(withId(expand(Devices({ rows: [] })), "device-row")).toEqual([]);
  });

  it("theListIsReadOnlyAndHerasWordsAreTextAsServed", () => {
    const hostile = "<img src=x onerror=alert(1)> & <b>Mac</b>";
    const drawn = expand(Devices({ rows: settingsScreen({ ...SHOWN, roster: [dev("aaaaaaaaaaaa", { name: hostile, platform: hostile, state: hostile })] }).devices! }));
    expect(byTestId(drawn, "device-name").children).toEqual([hostile]);
    expect(all(drawn, (el) => el.tag === "img" || el.tag === "b")).toEqual([]);
    // No control of any kind, and no handler: approval and revocation are the terminal's.
    expect(all(drawn, (el) => ["button", "a", "input", "select", "textarea", "summary"].includes(el.tag))).toEqual([]);
    expect(all(drawn, (el) => Object.keys(el.props).some((name) => /^on[A-Z]/.test(name)))).toEqual([]);
    const text = readText("src/ui/settings/Devices.tsx");
    expect(text).not.toMatch(/<Button|<a |<button|onClick|onChange|onInput|href=|\.call\(|dangerouslySetInnerHTML/);
  });
});

describe("the quick replies' editor (the addendum, section 8)", () => {
  const DRAWN: RepliesDrawn = { rows: [{ index: 0, text: "On it", first: true, last: false }, { index: 1, text: "Go ahead", first: false, last: false },
    { index: 2, text: "Show me the diff", first: false, last: true }], fresh: "Later", count: "3 of 12", line: null, waits: false };

  // The editor of `drawn`, with what its hands were handed noted.
  function editorOf(drawn: RepliesDrawn): { nodes: El[]; noted: Noted } {
    const noted: Noted = [];
    const hands: Omit<QuickRepliesProps, "drawn"> = { onTyped: (text) => void noted.push(["typed", text]), onEntered: () => void noted.push(["entered"]),
      onAdd: (clicks) => void noted.push(["add", clicks]), onRowTyped: (index, text) => void noted.push(["rowTyped", index, text]),
      onRowChanged: (index, text) => void noted.push(["rowChanged", index, text]), onMove: (index, up, clicks) => void noted.push(["move", index, up, clicks]),
      onRemove: (index, clicks) => void noted.push(["remove", index, clicks]) };
    return { nodes: expand(QuickReplies({ drawn, ...hands })) as El[], noted };
  }

  it("theEditorIsAGroupNamedQuickReplies", () => {
    const { nodes } = editorOf(DRAWN);
    const [group] = nodes;
    expect([nodes.length, group!.tag, group!.props.class, group!.props["data-testid"], group!.props.role]).toEqual([1, "section", "setting", "quick-replies", "group"]);
    const [heading] = all(nodes, (el) => el.tag === "h2");
    expect([heading!.props.class, textOf(heading!), group!.props["aria-labelledby"] === heading!.props.id]).toEqual(["label", "Quick replies", true]);
    expect(ids(nodes)).toEqual(["quick-replies", ...Array.from({ length: 3 }, () => ["reply-row", "reply-field", "reply-up", "reply-down", "reply-remove"]).flat(),
      "reply-new", "reply-add", "reply-status", "reply-count"]);
  });

  it("aRowIsAFieldAndThreeNamedIconButtonsAndTheEndsDoNotMovePastThem", () => {
    const { nodes, noted } = editorOf(DRAWN);
    const rows = withId(nodes, "reply-row");
    expect(rows.map((row) => [row.tag, row.props.class, row.props["data-index"]])).toEqual([["li", "edit-row", 0], ["li", "edit-row", 1], ["li", "edit-row", 2]]);
    expect(rows.map((row) => { const field = byTestId([row], "reply-field"); return [field.tag, field.props.type, field.props.class, field.props.value, field.props["aria-label"]]; }))
      .toEqual([["input", "text", "field", "On it", "Quick reply 1"], ["input", "text", "field", "Go ahead", "Quick reply 2"], ["input", "text", "field", "Show me the diff", "Quick reply 3"]]);
    // No two fields of the editor have one name, and none has the group's (audit 2, row 16); and a row's three buttons, which are named alike on
    // every row, are each described by their own row's field, so that each says which reply it moves or removes.
    const fields = rows.map((row) => byTestId([row], "reply-field"));
    expect(new Set([...fields.map((field) => field.props["aria-label"]), byTestId(nodes, "reply-new").props["aria-label"], "Quick replies"]).size).toBe(5);
    expect(new Set(fields.map((field) => field.props.id)).size).toBe(3);
    expect(rows.map((row, at) => ["reply-up", "reply-down", "reply-remove"].map((id) => byTestId([row], id).props["aria-describedby"] === fields[at]!.props.id)))
      .toEqual([[true, true, true], [true, true, true], [true, true, true]]);
    const buttons = (row: El): El[] => ["reply-up", "reply-down", "reply-remove"].map((id) => byTestId([row], id));
    expect(buttons(rows[1]!).map((button) => [button.tag, button.props.class, button.props["aria-label"], textOf(button)])).toEqual([
      ["button", "btn btn--icon btn--quiet", "Move up", ""], ["button", "btn btn--icon btn--quiet", "Move down", ""], ["button", "btn btn--icon btn--quiet", "Remove", ""]]);
    // The first row's Move up and the last row's Move down are disabled, and no other.
    expect(rows.map((row) => buttons(row).map((button) => button.props.disabled))).toEqual([[true, undefined, undefined], [undefined, undefined, undefined], [undefined, true, undefined]]);
    // Each press is handed on with its row's place and the click's own count; a field's typing and its change with its text.
    (byTestId([rows[2]!], "reply-up").props.onClick as (event: unknown) => void)({ detail: 1 });
    (byTestId([rows[0]!], "reply-down").props.onClick as (event: unknown) => void)({ detail: 0 });
    (byTestId([rows[1]!], "reply-remove").props.onClick as (event: unknown) => void)({ detail: 2 });
    (byTestId([rows[1]!], "reply-field").props.onInput as (event: unknown) => void)({ currentTarget: { value: "Go" } });
    (byTestId([rows[1]!], "reply-field").props.onChange as (event: unknown) => void)({ currentTarget: { value: "Go on" } });
    expect(noted).toEqual([["move", 2, true, 1], ["move", 0, false, 0], ["remove", 1, 2], ["rowTyped", 1, "Go"], ["rowChanged", 1, "Go on"]]);
    // A row keeps no handler for a drag.
    expect(all(nodes, (el) => Object.keys(el.props).some((name) => /^onDrag|^onPointer|^draggable$/.test(name)))).toEqual([]);
  });

  it("aNewReplyIsAFieldWithAddWhoseReturnIsTheFieldsOwn", () => {
    const { nodes, noted } = editorOf(DRAWN);
    const fresh = byTestId(nodes, "reply-new"), add = byTestId(nodes, "reply-add");
    // The field has a name of its own, where it had its button's; and Return in it, which adds the reply, says so on a phone's keyboard.
    expect([fresh.tag, fresh.props.type, fresh.props.class, fresh.props.value, fresh.props["aria-label"], fresh.props.enterkeyhint]).toEqual(["input", "text", "field", "Later", "New quick reply", "done"]);
    expect([add.tag, add.props.type, add.props.class, textOf(add)]).toEqual(["button", "button", "btn", "Add"]);
    // The two are one form, a row of the editor: Return in its one field submits it, and the page keeps the submission.
    const [form] = all(nodes, (el) => el.tag === "form");
    expect([form!.props.class, ids([form!])]).toEqual(["edit-row", ["reply-new", "reply-add"]]);
    let prevented = 0;
    (form!.props.onSubmit as (event: unknown) => void)({ preventDefault: () => void (prevented += 1) });
    (fresh.props.onInput as (event: unknown) => void)({ currentTarget: { value: "Later, maybe" } });
    (add.props.onClick as (event: unknown) => void)({ detail: 1 });
    expect([prevented, noted]).toEqual([1, [["entered"], ["typed", "Later, maybe"], ["add", 1]]]);
  });

  it("theStatusIsTheCountAndUnderItARefusedRepliesLineInTheDangersTone", () => {
    const status = byTestId(editorOf(DRAWN).nodes, "reply-status");
    expect([status.props.role, textOf(status), ids([status])]).toEqual(["status", "3 of 12", ["reply-status", "reply-count"]]);
    // The field of a new reply is described by the status.
    expect(byTestId(editorOf(DRAWN).nodes, "reply-new").props["aria-describedby"]).toBe(status.props.id);
    const refused = byTestId(editorOf({ ...DRAWN, line: "Not added: already in the list." }).nodes, "reply-status");
    expect((refused.children as El[]).map((line) => [line.tag, line.props.class, line.props["data-tone"], textOf(line)])).toEqual([
      ["p", "field-status", undefined, "3 of 12"], ["p", "field-status", "danger", "Not added: already in the list."]]);
  });

  it("theButtonsAreDrawnWaitingWhileCoreSaysSoAndADisabledEndNever", () => {
    const { nodes } = editorOf({ ...DRAWN, waits: true });
    const rows = withId(nodes, "reply-row");
    expect(rows.map((row) => ["reply-up", "reply-down", "reply-remove"].map((id) => held(byTestId([row], id))))).toEqual([
      [[true, undefined], [true, "true"], [true, "true"]], [[true, "true"], [true, "true"], [true, "true"]], [[true, "true"], [true, undefined], [true, "true"]]]);
    expect(held(byTestId(nodes, "reply-add"))).toEqual([true, "true"]);
    // The fields are never held: typing waits for nothing.
    expect([...withId(nodes, "reply-field"), byTestId(nodes, "reply-new")].map((field) => field.props.disabled)).toEqual([undefined, undefined, undefined, undefined]);
    expect(held(byTestId(editorOf(DRAWN).nodes, "reply-add"))).toEqual([undefined, undefined]);
  });

  it("anEmptyListIsTheFieldAndAddOverTheCount", () => {
    const { nodes } = editorOf({ rows: [], fresh: "", count: "0 of 12", line: null, waits: false });
    expect(ids(nodes)).toEqual(["quick-replies", "reply-new", "reply-add", "reply-status", "reply-count"]);
    expect(textOf(byTestId(nodes, "reply-status"))).toBe("0 of 12");
  });

  it("johnsOwnTextIsTextInItsField", () => {
    const hostile = "<img src=x onerror=alert(1)>";
    const { nodes } = editorOf({ ...DRAWN, rows: [{ index: 0, text: hostile, first: true, last: true }], fresh: hostile });
    expect([byTestId(nodes, "reply-field").props.value, byTestId(nodes, "reply-new").props.value]).toEqual([hostile, hostile]);
    expect(all(nodes, (el) => el.tag === "img")).toEqual([]);
  });
});

describe("web push's block (10.2)", () => {
  const ON: PushView = { name: "on", host: "web.push.apple.com", state: "ok" };

  // The block of `view`, with what its hands were handed noted.
  function blockOf(view: PushView, line: string | null = null, busy: boolean = false): { nodes: El[]; noted: string[] } {
    const noted: string[] = [];
    return { nodes: expand(PushBlock({ drawn: pushDrawn(view, line, busy)!, onToggle: () => void noted.push("toggle"), onTest: () => void noted.push("test") })) as El[], noted };
  }

  it("theBlockSaysItsViewAndOnIsTheCheckboxTheSubscriptionAndSendATest", () => {
    const { nodes, noted } = blockOf(ON);
    const [block] = nodes;
    expect([nodes.length, block!.tag, block!.props.class, block!.props["data-testid"], block!.props["data-view"]]).toEqual([1, "section", "setting", "push", "on"]);
    expect(ids(nodes)).toEqual(["push", "push-toggle", "push-state", "push-test"]);
    const box = byTestId(nodes, "push-toggle");
    const [label] = all(nodes, (el) => el.tag === "label" && el.children.includes(box));
    expect([box.tag, box.props.type, box.props.checked, box.props.disabled, "aria-busy" in box.props, label!.props.class, textOf(label!)]).toEqual(["input", "checkbox", true, false, false,
      "settings-check", "Web push on this device"]);
    expect(textOf(byTestId(nodes, "push-state"))).toBe("web.push.apple.com \u00B7 ok");
    const test = byTestId(nodes, "push-test");
    expect([test.tag, test.props.type, textOf(test), held(test)]).toEqual(["button", "button", "Send a test", [undefined, undefined]]);
    (test.props.onClick as (event: unknown) => void)({});
    expect(noted).toEqual(["test"]);
  });

  it("eachOtherViewDrawsWhatCoreSaysOfIt", () => {
    expect(ids(blockOf({ name: "needsInstall" }).nodes)).toEqual(["push", "push-install"]);
    const install = byTestId(blockOf({ name: "needsInstall" }).nodes, "push-install");
    expect([install.tag, install.props.class, textOf(install)]).toEqual(["p", "quote", "Install the app to the Home Screen to turn web push on"]);
    for (const [view, wanted, checked, disabled, line] of [
      [{ name: "off" }, ["push", "push-toggle"], false, false, null],
      [{ name: "blocked" }, ["push", "push-toggle", "push-line"], false, false, "Web push is blocked for this site in the browser's settings"],
      [{ name: "unknown", line: "Offline \u00B7 last synced 14:20:05" }, ["push", "push-toggle", "push-line"], false, true, "Offline \u00B7 last synced 14:20:05"]] as const) {
      const { nodes } = blockOf(view);
      expect([nodes[0]!.props["data-view"], ids(nodes)], view.name).toEqual([view.name, wanted]);
      expect([byTestId(nodes, "push-toggle").props.checked, byTestId(nodes, "push-toggle").props.disabled], view.name).toEqual([checked, disabled]);
      expect(withId(nodes, "push-line").map((el) => textOf(el)), view.name).toEqual(line === null ? [] : [line]);
    }
    // Where hera has no push key the block is its line alone: no checkbox that cannot be pressed (J141), and after her line what sets push up.
    const off = blockOf({ name: "serverOff", line: "Web push is not set up on hera." }).nodes;
    expect([off[0]!.props["data-view"], ids(off)]).toEqual(["serverOff", ["push", "push-line"]]);
    expect(all(off, (el) => el.tag === "input" || el.tag === "label" || el.props.disabled !== undefined)).toEqual([]);
    expect(textOf(byTestId(off, "push-line"))).toBe("Web push is not set up on hera. To set it up, at hera: make a key with agent-inbox vapid new, keep it in the login keychain as agent-inbox-vapid-key, set push_contact in gateway.toml, and restart the gateway. The gateway's README has each step under \"Web push\".");
  });

  it("theLineIsANoteInAStatusThatIsAlwaysThere", () => {
    const refused = "Too many requests: wait 41 s.";
    const { nodes } = blockOf(ON, refused);
    const line = byTestId(nodes, "push-line");
    expect([line.tag, line.props.class, line.props["data-tone"], line.children]).toEqual(["p", "quote", "attention", [refused]]);
    for (const drawn of [nodes, blockOf(ON).nodes, blockOf({ name: "needsInstall" }).nodes]) expect(all(drawn, (el) => el.props.role === "status")).toHaveLength(1);
    expect(all(nodes, (el) => el.props.role === "status")[0]!.children).toEqual([line]);
  });

  it("whileTheModelIsBusyTheCheckboxAndTheTestAreHeld", () => {
    const { nodes } = blockOf(ON, null, true);
    expect([held(byTestId(nodes, "push-toggle")), held(byTestId(nodes, "push-test"))]).toEqual([[true, "true"], [true, "true"]]);
    expect(held(byTestId(blockOf({ name: "off" }, null, true).nodes, "push-toggle"))).toEqual([true, "true"]);
  });

  it("aTapReachesTheModelFirstAndTheBoxThenSaysWhatTheModelSays", () => {
    // The browser has turned the box already when its change is heard: the hand is called first, and the box is put back to the view's.
    for (const [view, on] of [[ON, true], [{ name: "off" }, false], [{ name: "blocked" }, false]] as const) {
      const { nodes, noted } = blockOf(view);
      const box = { checked: !on };
      const seen: boolean[] = [];
      const block = expand(PushBlock({ drawn: pushDrawn(view, null, false)!, onToggle: () => void seen.push(box.checked), onTest: () => undefined })) as El[];
      (byTestId(block, "push-toggle").props.onChange as (event: unknown) => void)({ currentTarget: box });
      expect([seen, box.checked], view.name).toEqual([[!on], on]);
      (byTestId(nodes, "push-toggle").props.onChange as (event: unknown) => void)({ currentTarget: { checked: !on } });
      expect(noted, view.name).toEqual(["toggle"]);
    }
  });
});

// J224: the switch of the notifications a loaded page raises by itself (core/notifyHere.ts), under web push's block.
describe("the block of the page's own notifications (J224)", () => {
  const source = readText("src/ui/settings/NotifyHere.tsx"), screen = readText("src/ui/settings/SettingsScreen.tsx");

  // The block of `view`, with what its hand was handed noted.
  function blockOf(view: "off" | "on" | "blocked"): { nodes: El[]; noted: string[] } {
    const noted: string[] = [];
    return { nodes: expand(NotifyHereBlock({ drawn: hereDrawn(view)!, onToggle: () => void noted.push("toggle") })) as El[], noted };
  }

  it("theBlockSaysItsViewAndIsOneCheckboxUnderItsLabel", () => {
    for (const [view, on] of [["off", false], ["on", true], ["blocked", false]] as const) {
      const { nodes } = blockOf(view);
      const [block] = nodes;
      expect([nodes.length, block!.tag, block!.props.class, block!.props["data-testid"], block!.props["data-view"]], view).toEqual([1, "section", "setting", "notify-here", view]);
      const box = byTestId(nodes, "notify-here-toggle");
      const [label] = all(nodes, (el) => el.tag === "label" && el.children.includes(box));
      expect([box.tag, box.props.type, box.props.class, box.props.checked, label!.props.class, textOf(label!)], view).toEqual(["input", "checkbox", "check", on, "settings-check",
        "Notify here while this page is open"]);
    }
    expect(ids(blockOf("on").nodes)).toEqual(["notify-here", "notify-here-toggle", "notify-here-says"]);
  });

  // The line under the box, where the switch can be on: that this tab stays connected in the background while it is. The box names it.
  // Under `blocked` it is not drawn (the review of 2026-12-15): the tab does not stay connected there, and the box names no line.
  it("theLineUnderTheBoxSaysThatTheTabStaysConnectedAndIsNotDrawnWhereItIsBlocked", () => {
    for (const view of ["off", "on"] as const) {
      const { nodes } = blockOf(view);
      const says = byTestId(nodes, "notify-here-says"), box = byTestId(nodes, "notify-here-toggle");
      expect([says.tag, says.props.class, textOf(says), box.props["aria-describedby"] === says.props.id], view).toEqual(["p", "field-status",
        "While this is on, this tab stays connected to hera in the background, so that it can tell you when something new waits.", true]);
    }
    const { nodes } = blockOf("blocked");
    expect([ids(nodes), byTestId(nodes, "notify-here-toggle").props["aria-describedby"]]).toEqual([["notify-here", "notify-here-toggle", "notify-here-line"], undefined]);
  });

  it("aRefusedPermissionIsSaidInTheBlocksStatusAndNoOtherViewHasALine", () => {
    const { nodes } = blockOf("blocked");
    const line = byTestId(nodes, "notify-here-line");
    const [status] = all(nodes, (el) => el.props.role === "status");
    expect([textOf(line), line.props["data-tone"], status!.children.includes(line)]).toEqual(["Notifications are blocked for this site in the browser's settings", "attention", true]);
    for (const view of ["off", "on"] as const) expect(ids(blockOf(view).nodes), view).not.toContain("notify-here-line");
    // The status region stands in every view, so that a line that comes is said.
    for (const view of ["off", "on", "blocked"] as const) expect(all(blockOf(view).nodes, (el) => el.props.role === "status"), view).toHaveLength(1);
  });

  it("aTapReachesTheModelFirstAndTheBoxThenSaysWhatTheModelSays", () => {
    for (const [view, on] of [["on", true], ["off", false], ["blocked", false]] as const) {
      const box = { checked: !on };
      const seen: boolean[] = [];
      const block = expand(NotifyHereBlock({ drawn: hereDrawn(view)!, onToggle: () => void seen.push(box.checked) })) as El[];
      (byTestId(block, "notify-here-toggle").props.onChange as (event: unknown) => void)({ currentTarget: box });
      expect([seen, box.checked], view).toEqual([[!on], on]);
    }
  });

  it("theTapCallsTheModelAsItsFirstStatementWithNothingAwaitedAndTheBlockStandsUnderWebPushs", () => {
    // In the block, the change's handler calls the hand first; that hand is the model's own call, made at once, so that the browser's prompt is the tap's own.
    expect(source).toMatch(/onChange=\{\(event\) => \{\n\s+onToggle\(\);\n\s+event\.currentTarget\.checked = drawn\.on;\n\s+\}\}/);
    expect(source).toMatch(/onToggle=\{\(\) => \{\n\s+void \(drawn\.on \? model\.turnOff\(\) : model\.turnOn\(\)\);\n\s+\}\}/);
    expect(source).not.toMatch(/\bawait\b|\.then\(|setTimeout|requestPermission|Notification\b|showNotification/);
    expect([source.match(/model\.turnOn\(\)/g), source.match(/model\.turnOff\(\)/g)].map((found) => found?.length)).toEqual([1, 1]);
    // The model is the session's, and says again what it reads when the block mounts: the permission may have changed in the browser meanwhile.
    expect(source).toContain("const model = session === null ? null : session.notify;");
    expect(source).toMatch(/useEffect\(\(\) => \{\n\s+model\?\.look\(\);\n\s+\}, \[model\]\);/);
    expect(source).toContain("const drawn = hereDrawn(signalOf(model.view).value);");
    expect(source).toMatch(/if \(model === null\) return null;\n\s+const drawn = hereDrawn\(signalOf\(model\.view\)\.value\);\n\s+if \(drawn === null\) return null;/);
    // The screen draws it right under web push's block, and the view places the two in that order.
    expect(screen).toContain("notify={<NotifyHereControl session={session} />}");
    expect(screen).toMatch(/\{push\}\n\s+\{notify\}\n/);
    expect(source).toMatch(/<label class="settings-check">\n\s+<input type="checkbox" class="check" /);
    expect(source).not.toMatch(/dangerouslySetInnerHTML|innerHTML|<Markdown|href|setAttribute/);
  });
});

// John's word of 2026-12-03: "a global checkbox labelled 'Auto-approve'". The box is hera's setting, drawn as she has it.
describe("hera's Auto-approve, in Settings", () => {
  const ON = { enabled: true, changed_at: "2026-11-07T22:20:06.000Z", changed_by: "7c1e2b9a40d3" };
  const OFFLINE = "Offline \u00B7 last synced 22:20";
  type Shown = Parameters<typeof autoApproveDrawn>[0];
  // The block of what the model holds, with what its hand was handed noted.
  function blockOf(over: Partial<Shown> = {}): { nodes: El[]; noted: boolean[] } {
    const noted: boolean[] = [];
    const drawn = autoApproveDrawn({ known: ON, atOpening: true, busy: false, line: null, heard: true, offlineLine: OFFLINE, ...over });
    if (drawn === null) throw new Error("hera has said nothing of the setting: Settings draws no block");
    return { nodes: expand(AutoApproveBlock({ drawn, onSet: (enabled) => void noted.push(enabled) })) as El[], noted };
  }
  const box = (nodes: El[]): El => byTestId(nodes, "auto-approve-toggle");
  const lines = (nodes: El[]): string[] => withId(nodes, "auto-approve-line").map(textOf);

  it("isOneCheckboxNamedAutoApproveWithWhatItDoesUnderIt", () => {
    const { nodes } = blockOf();
    const [block] = nodes;
    expect([block!.tag, block!.props.class, block!.props["data-testid"]]).toEqual(["section", "setting", "auto-approve"]);
    const label = all(nodes, (el) => el.tag === "label")[0]!;
    expect([label.props.class, textOf(label), box(nodes).props.type, box(nodes).props.class]).toEqual(["settings-check", "Auto-approve", "checkbox", "check"]);
    expect(textOf(byTestId(nodes, "auto-approve-says")))
      .toBe("Approves a session's plain approve-or-not and authorize-or-not questions for you. Protected ones still come to you, and each approval is listed under Read.");
    // The box is described by both lines under it: what it does, and why it cannot be pressed or what hera said.
    const said = all(nodes, (el) => el.props.class === "settings-said")[0]!;
    expect(box(nodes).props["aria-describedby"]).toBe(String(byTestId(nodes, "auto-approve-says").props.id) + " " + String(said.props.id));
    expect([said.props.role, said.children]).toEqual(["status", []]);
  });

  it("isDrawnAsHeraHasItAndSaysWhyItCannotBePressed", () => {
    const of = (over: Partial<Shown>): unknown[] => {
      const { nodes } = blockOf(over);
      return [box(nodes).props.checked, box(nodes).props.disabled, box(nodes).props["aria-busy"], lines(nodes)];
    };
    expect(of({})).toEqual([true, false, undefined, []]);
    expect(of({ known: { ...ON, enabled: false } })).toEqual([false, false, undefined, []]);
    expect(of({ heard: false })).toEqual([true, true, undefined, [OFFLINE]]);
    expect(of({ busy: true })).toEqual([true, true, "true", []]);
    // hera's refusal is a quote in the attention's tone; why the box cannot be pressed has no tone.
    const refused = blockOf({ line: "Not sent: the request was not understood." }).nodes;
    expect([lines(refused), byTestId(refused, "auto-approve-line").props["data-tone"], byTestId(blockOf({ heard: false }).nodes, "auto-approve-line").props["data-tone"]])
      .toEqual([["Not sent: the request was not understood."], "attention", undefined]);
    // The room of that line is there whatever it holds: the same section, the same four children, the last of them the room.
    for (const over of [{}, { known: { ...ON, enabled: false } }, { heard: false }, { line: "Not sent." }, { busy: true }]) {
      const [block] = blockOf(over).nodes;
      expect((block!.children as El[]).map((child) => [child.tag, child.props.class])).toEqual([["label", "settings-check"], ["p", "field-status"], ["div", "settings-said"]]);
    }
    expectDecls(readText("src/styles/settings.css"), ".settings-said", { "align-self": "stretch", "min-height": "calc(var(--lh-ui) * 1em + 2 * var(--s-3))" });
  });

  it("aPressAsksForWhatTheBoxWouldReadAndTheBoxThenSaysWhatHeraHas", () => {
    // The browser has turned the box already when its change is heard: the hand is given that, and the box is put back to hera's.
    for (const enabled of [true, false]) {
      const { nodes, noted } = blockOf({ known: { ...ON, enabled } });
      const pressed = { checked: !enabled };
      (box(nodes).props.onChange as (event: unknown) => void)({ currentTarget: pressed });
      expect([noted, pressed.checked]).toEqual([[!enabled], enabled]);
    }
  });

  it("standsInSettingsUnderTheThemeAndOnlyWhereTheScreenHandsIt", () => {
    const block = h("section", { "data-testid": "auto-approve" });
    const ids = (nodes: Node[]): string[] => all(nodes, (el) => el.tag === "section" || el.props.class === "settings-replies").map((el) => String(el.props["data-testid"] ?? el.props.class));
    const withIt = ids(viewOf(model(), { autoApprove: block }).nodes), without = ids(viewOf(model()).nodes);
    expect(withIt.indexOf("auto-approve")).toBe(1);
    expect(without).toEqual(withIt.filter((id) => id !== "auto-approve"));
    // The screen hands it while a pairing's session stands, with that session, whose connection's line it says.
    expect(readText("src/ui/settings/SettingsScreen.tsx")).toContain("autoApprove={session !== null && <AutoApproveControl app={app} session={session} />}");
    // And the control draws no block where core draws none: a gateway that does not offer the setting leaves Settings without it,
    // no box and no line (J99, J123). The view then has every other part where it stands without the block.
    const control = readText("src/ui/settings/AutoApprove.tsx");
    expect(control).toContain("if (drawn === null) return null;\n  return <AutoApproveBlock drawn={drawn} onSet={(enabled) => void model.set(enabled)} />;");
    expect(autoApproveDrawn({ known: null, atOpening: true, busy: false, line: null, heard: true, offlineLine: OFFLINE })).toBeNull();
    // J117: whether hera had said is asked once as the showing opens, for the pairing's model, and handed to every drawing of it:
    // a Settings that is drawn never gains the block, which would move every setting under it.
    expect(control).toContain("const atOpening = useMemo(() => saidAtOpening(model), [model]);");
    expect(control).toContain("autoApproveDrawn({ known: signalOf(model.known).value, atOpening, busy:");
    expect(control.match(/saidAtOpening\(/g)).toHaveLength(1);
    expect(autoApproveDrawn({ known: ON, atOpening: false, busy: false, line: null, heard: true, offlineLine: OFFLINE })).toBeNull();
    expect(withId(viewOf(model(), { autoApprove: null }).nodes, "auto-approve")).toEqual([]);
  });
});

describe("where the frame places Settings (section 8; the pre-flight's F9 and F11)", () => {
  const clock = new TestClock();
  const notices = new NoticeBoard({ setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
  const line = h("div", { "data-testid": "freshness" }), strip = h("div", { "data-testid": "strip" });
  const settings = h("div", { "data-testid": "settings" }), health = h("div", { "data-testid": "health" }), stream = h("div", { "data-testid": "stream" });
  const frame = (layout: Layout, route: Route, more: object = {}): El[] => expand(Frame({ notices, layout, route, freshness: line, strip, settings, health, stream, ...more })) as El[];
  // The test ids of what a pane's scroller holds.
  const scrolled = (pane: El): unknown[] => (all([pane], (el) => String(el.props.class).split(" ").includes("scroll"))[0]!.children as El[]).map((el) => el.props["data-testid"]);

  it("settingsStandsInTheDetailAndFrom700TheListBesideItHoldsNothing", () => {
    expect(frame("three", { name: "settings" }).map((pane) => [pane.props["data-testid"], scrolled(pane)])).toEqual([["sidebar", []], ["list", []], ["detail", ["settings"]]]);
    expect(frame("two", { name: "settings" }).map((pane) => [pane.props["data-testid"], scrolled(pane)])).toEqual([["list", []], ["detail", ["settings"]]]);
    expect(frame("one", { name: "settings" }).map((pane) => [pane.props["data-testid"], scrolled(pane)])).toEqual([["detail", ["settings"]]]);
  });

  it("theRootsHeadingIsTheFramesAndReadsSettings", () => {
    for (const layout of ["one", "two", "three"] as const) {
      const drawn = frame(layout, { name: "settings" });
      const heading = byTestId(drawn, "root-title");
      expect([heading.tag, textOf(heading)], layout).toEqual(["h1", "Settings"]);
      expect(all([byTestId(drawn, layout === "one" ? "detail" : "list")], (el) => el === heading), layout).toHaveLength(1);
      expect(all(drawn, (el) => el.tag === "h1"), layout).toHaveLength(1);
    }
  });

  it("onNoOtherRouteIsSettingsDrawnAndTheFrameDrawsNothingOfItsOwnThere", () => {
    for (const layout of ["one", "two", "three"] as const) {
      for (const route of [{ name: "stream" }, { name: "history" }, { name: "fleet" }, { name: "health" }, { name: "item", tag: "0123456789abcdef" }, { name: "pair" }] as const)
        expect(withId(frame(layout, route), "settings"), route.name + " " + layout).toEqual([]);
      // With none handed the scroller is empty: the theme's setting and this device are no part of the frame.
      for (const nothing of [false, null, undefined])
        expect(scrolled(byTestId(frame(layout, { name: "settings" }, { settings: nothing }), "detail")), layout + " " + String(nothing)).toEqual([]);
      expect([withId(frame(layout, { name: "settings" }), "stream"), withId(frame(layout, { name: "settings" }), "health")], layout).toEqual([[], []]);
    }
    expect(readText("src/ui/Frame.tsx")).not.toMatch(/ThemeSetting|ThisDevice|theme\.choose|\bapp\b\./);
  });

  it("theStripStandsOverItAsOverEveryPairedScreen", () => {
    expect(withId(frame("one", { name: "settings" }), "strip")).toHaveLength(1);
    for (const layout of ["two", "three"] as const) {
      const drawn = frame(layout, { name: "settings" });
      expect([withId(byTestId(drawn, "list"), "strip").length, withId(byTestId(drawn, "detail"), "strip").length], layout).toEqual([0, 1]);
    }
  });
});

// Settings' own sheet holds where its parts stand, and nothing of how they
// look: that is the base's, on the tokens (the addendum, 12.2). The browser's
// own controls get the box a control must have, as layout.
describe("Settings' sheet (section 8; the addendum, 12.2)", () => {
  const sheet = readText("src/styles/settings.css");

  it("theScreenIsOneColumnOfReadingWhoseLongWordsBreakAtEveryWidth", () => {
    expectDecls(sheet, ".settings", { "display": "grid", "grid-template-columns": "minmax(0, 1fr)", "max-width": "var(--measure)", "overflow-wrap": "anywhere" });
    // One layout: nothing stands under a condition, and nothing is cut or held to one line, a fingerprint least of all.
    expect([...new Set(rules(sheet).map((rule) => rule.media))]).toEqual([null]);
    for (const rule of rules(sheet))
      for (const property of ["white-space", "text-overflow", "overflow", "-webkit-line-clamp"]) expect(rule.decls[property], rule.selector + " { " + property + " }").toBeUndefined();
  });

  it("eachNativeControlHasAControlsBox", () => {
    // A checkbox is the look's own box (audit 2, row 4): what a press lands on is its label, a control's height, and the sheet gives the box nothing.
    expect(rules(sheet).filter((rule) => rule.selector.includes(".settings-check")).map((rule) => rule.selector)).toEqual([".settings-check"]);
    expectDecls(sheet, ".settings-check", { "display": "flex", "align-items": "center", "min-height": "var(--control-min)" });
    // The range's room is the sheet's, and its two parts the base's (.range): the one range of the screen carries that class.
    expectDecls(sheet, '.settings input[type="range"]', { "width": "100%", "min-height": "var(--control-min)" });
    expect(readText("src/ui/settings/SettingsScreen.tsx")).toContain('<input type="range" class="range" id={HOLD_ID} ');
    expectDecls(sheet, ".settings select", { "min-width": "var(--control-min)", "min-height": "var(--control-min)", "max-width": "100%" });
    // Both checkboxes are drawn in that label, and the range and the select inside the screen.
    const view = readText("src/ui/settings/SettingsScreen.tsx"), push = readText("src/ui/settings/PushControl.tsx");
    for (const text of [view, push]) expect(text).toMatch(/<label class="settings-check">\n\s+<input type="checkbox" class="check" /);
    expect((view + push).match(/type="checkbox"/g)).toHaveLength(2);
    expect([view.match(/<input type="range" /g), view.match(/<select /g)].map((found) => found?.length)).toEqual([1, 1]);
  });

  it("theSheetHoldsLayoutAloneAndTheLookIsTheBases", () => {
    // No colour, type, weight, corner, border or shadow of its own; nothing fetched.
    const looks = /^(?:color|background|background-color|font|font-family|font-size|font-weight|line-height|letter-spacing|border|border-.*|outline|box-shadow|text-decoration|text-transform|opacity|appearance|accent-color)$/;
    expect(rules(sheet).flatMap((rule) => Object.keys(rule.decls).filter((property) => looks.test(property)).map((property) => rule.selector + " { " + property + " }"))).toEqual([]);
    expect(sheet).not.toMatch(/url\(|@import/);
    // Every class it lays out is one the screen's own files draw, and each of those that is no class of the base has its rule here.
    const files = ["src/ui/settings/SettingsScreen.tsx", "src/ui/settings/Devices.tsx", "src/ui/settings/QuickReplies.tsx", "src/ui/settings/PushControl.tsx",
      "src/ui/settings/AutoApprove.tsx", "src/ui/settings/WhyQuestion.tsx", "src/ui/settings/NotifyHere.tsx"];
    const drawn = files.map((file) => readText(file)).join("\n");
    const laid = [...new Set(rules(sheet).flatMap((rule) => [...rule.selector.matchAll(/\.(settings[\w-]*)/g)].map((match) => match[1]!)))].sort();
    expect(laid).toEqual(["settings", "settings-check", "settings-device", "settings-devices", "settings-replies", "settings-said", "settings-status"]);
    for (const name of laid) expect(drawn, name).toMatch(new RegExp("[\"\\s]" + name + "[\"\\s]"));
    expect([...new Set([...drawn.matchAll(/class="([^"]+)"/g)].flatMap((match) => match[1]!.split(" ")).filter((name) => name.startsWith("settings")))].sort()).toEqual(laid);
    // The fingerprint's face is the base's class, and it wraps by the screen's own rule.
    expect(readText("src/ui/settings/Devices.tsx")).toContain('<span class="mono">{row.fingerprint}</span>');
    expect(readText("src/main.tsx")).toContain('import "./styles/settings.css";');
  });
});

// The screen's wiring, read from its text: what each hook hands to core.
// What core does with it is held by cases that run it.
describe("Settings' screen and its push control: their wiring", () => {
  const screen = readText("src/ui/settings/SettingsScreen.tsx"), push = readText("src/ui/settings/PushControl.tsx"), shell = readText("src/ui/App.tsx");

  it("theScreenIsCoresValueOfTheSettingsAndTheAppsCells", () => {
    expect(screen).toContain("const settings = session === null ? null : signalOf(session.settings).value;");
    expect(screen).toMatch(/const screen = settingsScreen\(\{\n\s+settings, roster: signalOf\(app\.roster\)\.value, ownDeviceId: device === null \? null : device\.deviceId, persistent: signalOf\(app\.persistent\)\.value,\n\s+health: signalOf\(app\.health\)\.value, installed, keys, nowMs: now\(\), timeZone,\n\s+\}\);/);
    expect(screen).toContain("const installed = useMemo(() => installedWindow(), []);");
    // Whether the device has keys to press is the browser's to say, asked once for the window (ports.ts, `hasKeys`).
    expect(screen).toContain("const keys = useMemo(() => hasKeys(), []);");
    // It asks hera nothing itself, reads no item, and draws no heading of the root's.
    expect(screen).not.toMatch(/\.call\(|fetch\(|whole\(|flow\.|RootHeading|document\.title|location\.|history\./);
  });

  it("eachChangeOfASettingIsOneSaveOfTheWholeSettingsThroughTheSession", () => {
    expect(screen).toMatch(/const save = \(changed: \(current: Settings\) => Settings\): void => \{\n\s+if \(session !== null\) void session\.saveSettings\(changed\(session\.settings\.get\(\)\)\)\.catch\(\(error: unknown\) => session\.fault\(error\)\);\n\s+\};/);
    expect(screen).toContain("onHold={(value) => save((current) => holdChosen(current, value))} onDouble={(doubled) => save((current) => doubleChosen(current, doubled))}");
    expect(screen).toContain("onSwipe={(value) => save((current) => swipeChosen(current, value))}");
    // The settings are written by the session alone: the editor's saves and these, and nothing writes the store.
    expect(screen.match(/session\.saveSettings\(/g)).toHaveLength(3);
    expect(screen).not.toMatch(/SettingsStore|\.write\(|indexedDB/);
  });

  it("theEditorAndTheExportAreKeyedOnTheSessionAndTheEditorIsToldOfEachDrawing", () => {
    expect(screen).toMatch(/const editor = useMemo\(\(\) => \(session === null \? null : new ReplyEditor\(\{\n\s+save: \(list\) => session\.saveSettings\(\{ \.\.\.session\.settings\.get\(\), quick_replies: list \}\), now, onFault: \(error\) => session\.fault\(error\),\n\s+\}\)\), \[session, now\]\);/);
    expect(screen).toMatch(/const log = useMemo\(\(\) => \(session === null \? null : new LogExport\(\{\n\s+read: \(\) => session\.timing\.exportJson\(\), save: \(name, text, type\) => saveFile\(name, text, type\), onFault: \(error\) => session\.fault\(error\),\n\s+\}\)\), \[session\]\);/);
    expect(screen).toContain("if (editor !== null) void signalOf(editor.changes).value;");
    expect(screen).toContain("const replies = editor === null || settings === null ? null : editor.drawn(settings.quick_replies);");
    // The editor is told in the drawing, before anything is drawn of it, and the screen draws again when its wait is over.
    expect(screen.indexOf("editor.drawn(")).toBeLessThan(screen.indexOf("<SettingsView "));
    expect(screen).toContain("useSettled(() => (editor === null ? null : editor.waitsFor()));");
    expect(screen).toContain("onExport={() => void log?.run()}");
    expect(screen).toContain("exporting={log === null ? null : signalOf(log.busy).value}");
  });

  // J200. The Why question's editor is the session's, as the quick replies' is: a text he leaves in the field is one save of the whole settings.
  it("theWhyQuestionsEditorIsKeyedOnTheSessionToldOfEachDrawingAndKeepsWhatStandsTypedWhenTheScreenGoes", () => {
    expect(screen).toMatch(/const asker = useMemo\(\(\) => \(session === null \? null : new WhyEditor\(\{\n\s+save: \(question\) => session\.saveSettings\(\{ \.\.\.session\.settings\.get\(\), why_question: question \}\), onFault: \(error\) => session\.fault\(error\),\n\s+\}\)\), \[session\]\);/);
    expect(screen).toContain("if (asker !== null) void signalOf(asker.changes).value;");
    expect(screen).toContain("const why = asker === null || settings === null ? null : asker.drawn(settings.why_question);");
    expect(screen.indexOf("asker.drawn(")).toBeLessThan(screen.indexOf("<SettingsView "));
    expect(screen).toContain("<WhyQuestion drawn={why} onTyped={(text) => asker.typed(text)} onChanged={(text) => void asker.changed(text)} onDefault={() => void asker.reset()} />");
    // A screen that goes while a text stands typed, by the browser's Back or a key of the page's, keeps it: no change of the field is told then.
    expect(screen).toContain("  useEffect(() => () => void asker?.left(), [asker]);");
  });

  it("aChoiceOfThemeGoesToTheControllerAndIsToldThroughTheSessionOnceKept", () => {
    expect(screen).toContain("theme={signalOf(theme.theme).value}");
    expect(screen).toContain("onTheme={(choice) => void themeChosen(theme, choice, () => session?.settingsWritten())}");
    expect(screen).not.toMatch(/theme\.choose\(/);
  });

  it("reloadIsHealthsButtonUnderSettingsOwnIdAndWebPushIsTheAppsModel", () => {
    expect(screen).toContain('reload={<ReloadButton app={app} hidden={hidden} now={now} testid="settings-reload" />}');
    expect(screen).toContain("push={<PushControl app={app} />}");
    expect(push).toContain("const model = signalOf(app.push).value;");
    // The model is opened when the block mounts, and again for another pairing's model.
    // The fix wave's X8: Settings opens push through the app's one door, which waits for an ending of the browser's subscription that is on its way.
    expect(push).toMatch(/useEffect\(\(\) => \{\n\s+if \(model !== null\) void app\.openPush\(\);\n\s+\}, \[model\]\);/);
    expect(push).not.toMatch(/model\.open\(/);
    expect(push).toContain("const drawn = pushDrawn(view, signalOf(model.line).value, signalOf(model.busy).value);");
    expect(push).toContain("onTest={() => void model.sendTest()}");
  });

  it("theCheckboxsTapCallsTheModelAsItsFirstStatementWithNothingAwaited", () => {
    // In the block, the change's handler calls the hand first, and that hand is the model's own call, made at once.
    expect(push).toMatch(/onChange=\{\(event\) => \{\n\s+onToggle\(\);\n\s+event\.currentTarget\.checked = toggle\.on;\n\s+\}\}/);
    expect(push).toMatch(/onToggle=\{\(\) => \{\n\s+void \(off \? model\.turnOff\(\) : model\.turnOn\(\)\);\n\s+\}\}/);
    expect(push).toContain("const off = pushTurnsOff(view);");
    expect(push).not.toMatch(/\bawait\b|\.then\(|setTimeout|requestPermission|Notification\b/);
    expect([push.match(/model\.turnOn\(\)/g), push.match(/model\.turnOff\(\)/g)].map((found) => found?.length)).toEqual([1, 1]);
  });

  // The two buttons at the foot hand their action to the page's one hand for actions, with the button that asked; and there is neither while no session stands, whose record of what stands over the app they open in.
  it("theFootsTwoButtonsHandTheirActionToThePagesOneHand", () => {
    expect(screen).toContain("onSheet={session === null ? undefined : (action, opener) => dispatch(action, opener instanceof HTMLElement ? opener : null)}");
    expect(screen.match(/dispatch\(/g)).toHaveLength(1);
    expect(shell).toContain("timeZone={timeZone} dispatch={dispatch} />");
  });

  it("theRootDrawsSettingsOnItsRouteForTheFrameToPlace", () => {
    expect(shell).toContain('const settingsDetail = framed && shown === "settings" && (');
    expect(shell.match(/<SettingsScreen /g)).toHaveLength(1);
    expect(shell).toContain("settings={settingsDetail}");
  });

  it("noFileOfTheScreenMakesMarkupOfAStringOrSetsAnAddressButTheSave", () => {
    for (const file of ["SettingsScreen.tsx", "Devices.tsx", "QuickReplies.tsx", "PushControl.tsx", "WhyQuestion.tsx", "NotifyHere.tsx"])
      expect(readText("src/ui/settings/" + file), file).not.toMatch(/dangerouslySetInnerHTML|innerHTML|<Markdown|href|setAttribute/);
    expect(readText("src/ui/settings/saveFile.ts").match(/setAttribute\("href"/g)).toHaveLength(1);
  });
});
