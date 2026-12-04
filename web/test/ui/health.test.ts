// What Health's screen draws (the design, section 8, 5.5 and 9.3; C10.1,
// C10.2; the look-and-feel addendum, 4.3, 4.4 and 4.10): the freshness line
// whole, the time of hera's snapshot, the device's alarms first, each with
// its Acknowledge, one section for each block of the snapshot with its rows,
// `Review router`, Reload and its question, and this device at the foot;
// the freshness line as the control that opens Health, with its count of
// alarms and whether an update is ready; and where the frame places the
// screen. Vitest runs without a DOM: each component here is a function of
// its props that calls no hook, drawn through test/support/vnode.ts, over
// the screen core makes of the wire's samples. The screen itself and the
// Reload keep effects, and no test here can mount them: what they decide is
// core's (test/core/health/controls.test.ts, test/core/health/screen.test.ts),
// and what is read from their text is wiring. What needs a browser is the
// end-to-end tests'.
//
// The clock is T0, 2026-11-07T22:20:05.000Z: 14:20:05 on Saturday 7 November
// in Los Angeles. Every character outside ASCII is written as its escape: the
// middle dot is "\u00B7".
import { h } from "preact";
import { describe, expect, it } from "vitest";
import type { Layout } from "../../src/core/app/layout";
import type { Route } from "../../src/core/app/routes";
import type { ReloadQuestion } from "../../src/core/health/controls";
import { healthScreen } from "../../src/core/health/screen";
import type { HealthScreen as HealthScreenModel } from "../../src/core/health/screen";
import { NoticeBoard } from "../../src/core/notice";
import { chainBroken, chainRewound, stranger } from "../../src/core/security/alarms";
import type { DeviceAlarm } from "../../src/core/security/alarms";
import { fleetSourceFailure } from "../../src/core/side/header";
import { freshnessParts, freshnessSegments, freshnessText } from "../../src/core/stream/freshness";
import type { Health } from "../../src/core/wire/health";
import { decodeHealth } from "../../src/core/wire/health";
import { parseJson } from "../../src/core/wire/json";
import { Frame } from "../../src/ui/Frame";
import { Freshness } from "../../src/ui/FreshnessLine";
import { Acknowledged, Alarms } from "../../src/ui/health/Alarms";
import { HealthView } from "../../src/ui/health/HealthScreen";
import type { HealthViewProps } from "../../src/ui/health/HealthScreen";
import { Reload, ReloadConfirm } from "../../src/ui/health/Reload";
import { Sheet } from "../../src/ui/item/Sheet";
import { TestClock } from "../support/clock";
import { decl, expectDecls, rules } from "../support/css";
import { T0 } from "../support/keys";
import { fixture, readText } from "../support/node";
import { drawnInOrder } from "../support/parsed";
import { CONNECTION, COUNTS, HEALTH } from "../support/session";
import { all, byTestId, expand, textOf } from "../support/vnode";
import type { El, Node } from "../support/vnode";

const LA = "America/Los_Angeles";
const AT = "2026-11-07T22:02:00.000Z";
const TWO: DeviceAlarm[] = [chainBroken(41, AT), stranger("a-1", "phone", "2026-11-06T22:02:00.000Z")];
// With them, a rewound audit's, whose control is the way to a new pairing (J51).
const THREE: DeviceAlarm[] = [...TWO, chainRewound(905, AT)];

// Two that John acknowledged, the later first: a break today, and a stranger's answer the day before (J50).
const ACKNOWLEDGED: DeviceAlarm[] = [{ ...chainBroken(40, AT, "ab".repeat(32)), acknowledged_at: "2026-11-07T22:19:59.000Z" },
  { ...stranger("a-0", "phone", AT), acknowledged_at: "2026-11-06T22:19:59.000Z" }];

// The screen core makes of `health` at T0 in Los Angeles, with `alarms` standing and `acknowledged` listed under them.
function model(health: Health | null, alarms: readonly DeviceAlarm[] = [], updateReady: boolean = false, acknowledged: readonly DeviceAlarm[] = []): HealthScreenModel {
  return healthScreen({ state: "live", connection: CONNECTION, health, counts: COUNTS, alarms, acknowledged, updateReady, nowMs: T0, timeZone: LA });
}

// Every element whose `data-testid` is `id`.
function withId(nodes: Node[] | El, id: string): El[] {
  return all(Array.isArray(nodes) ? nodes : [nodes], (el) => el.props["data-testid"] === id);
}

// The test ids of `nodes`, in document order.
const ids = (nodes: Node[]): string[] => all(nodes, (el) => typeof el.props["data-testid"] === "string").map((el) => String(el.props["data-testid"]));

// Whether a control is held: disabled, and saying that it is busy.
const held = (el: El): [unknown, unknown] => [el.props.disabled, el.props["aria-busy"]];

// What the view's hands were handed.
interface Noted { acts: [string, number][]; reviews: number }

// The view of `screen`, drawn, with what its hands were handed noted.
function viewOf(screen: HealthScreenModel, more: Partial<HealthViewProps> = {}): { nodes: El[]; noted: Noted } {
  const noted: Noted = { acts: [], reviews: 0 };
  const nodes = expand(HealthView({ screen, waits: () => false, onAct: (id, clicks) => void noted.acts.push([id, clicks]), onReview: () => void (noted.reviews += 1), ...more })) as El[];
  return { nodes, noted };
}

describe("the device's alarms (5.5; the addendum, 4.4)", () => {
  it("withNoAlarmThereIsNoSection", () => {
    expect(expand(Alarms({ alarms: [], waits: () => false, onAct: () => undefined }))).toEqual([]);
  });

  it("eachAlarmIsAQuoteInTheDangersToneWithItsLineSinceWhenAndAcknowledge", () => {
    const acts: [string, number][] = [];
    const drawn = expand(Alarms({ alarms: model(HEALTH, THREE).alarms, waits: () => false, onAct: (id, clicks) => void acts.push([id, clicks]) })) as El[];
    const section = byTestId(drawn, "alarms");
    expect([section.tag, drawn.length]).toEqual(["section", 1]);
    // Under the heading `Alarms`, in the label style.
    const [heading] = all([section], (el) => el.tag === "h2");
    expect([heading!.props.class, textOf(heading!)]).toEqual(["label", "Alarms"]);
    const alarms = withId(section, "alarm");
    expect(alarms.map((alarm) => [alarm.tag, alarm.props.class, alarm.props["data-tone"], alarm.props["data-alarm"]])).toEqual([
      ["li", "quote health-alarm", "danger", "chain:41"], ["li", "quote health-alarm", "danger", "stranger:a-1"], ["li", "quote health-alarm", "danger", "rewind:905"]]);
    expect(alarms.map((alarm) => [textOf(byTestId([alarm], "alarm-text")), textOf(byTestId([alarm], "alarm-since"))])).toEqual([
      ["The audit chain broke at record 41.", "since 14:02"],
      ["An action was recorded in your phone's name that it did not take.", "since 6 Nov 14:02"],
      ["The audit ends before this device's checkpoint at record 905. Pair this browser again.", "since 14:02"]]);
    // A rewound audit's alarm has no Acknowledge: in its place, the way to a new pairing (J51).
    expect(alarms.map((alarm) => ids([alarm]))).toEqual([["alarm", "alarm-text", "alarm-since", "alarm-ack"], ["alarm", "alarm-text", "alarm-since", "alarm-ack"],
      ["alarm", "alarm-text", "alarm-since", "alarm-pair"]]);
    // Acknowledge is a real button named so, and its press is handed on with the click's own count.
    const ack = byTestId([alarms[1]!], "alarm-ack");
    expect([ack.tag, ack.props.type, ack.props.class, textOf(ack), held(ack)]).toEqual(["button", "button", "btn", "Acknowledge", [undefined, undefined]]);
    (ack.props.onClick as (event: unknown) => void)({ detail: 1 });
    (byTestId([alarms[0]!], "alarm-ack").props.onClick as (event: unknown) => void)({ detail: 2 });
    // And so is the rewind's one control, in the words the pairing screen's own button has.
    const pair = byTestId([alarms[2]!], "alarm-pair");
    expect([pair.tag, pair.props.type, pair.props.class, textOf(pair), held(pair)]).toEqual(["button", "button", "btn", "Pair this browser", [undefined, undefined]]);
    (pair.props.onClick as (event: unknown) => void)({ detail: 1 });
    expect(acts).toEqual([["stranger:a-1", 1], ["chain:41", 2], ["rewind:905", 1]]);
  });

  it("anAcknowledgeIsDrawnWaitingWhileCoreSaysSo", () => {
    const drawn = expand(Alarms({ alarms: model(HEALTH, TWO).alarms, waits: (id) => id === "chain:41", onAct: () => undefined })) as El[];
    expect(withId(drawn, "alarm-ack").map(held)).toEqual([[true, "true"], [undefined, undefined]]);
    // The rewind's control waits by the same word of core's.
    const three = expand(Alarms({ alarms: model(HEALTH, THREE).alarms, waits: (id) => id === "rewind:905", onAct: () => undefined })) as El[];
    expect([withId(three, "alarm-ack").map(held), withId(three, "alarm-pair").map(held)]).toEqual([[[undefined, undefined], [undefined, undefined]], [[true, "true"]]]);
    // A wait that is the list's settle time alone, with no acknowledgement behind it, takes no press and is drawn as ready (Button.tsx, `settling`); one
    // whose acknowledgement is under way is drawn waiting. The screen asks core which it is (`AlarmAcks.settles`).
    const settling = expand(Alarms({ alarms: model(HEALTH, TWO).alarms, waits: (id) => (id === "chain:41" ? "settling" : true), onAct: () => undefined })) as El[];
    expect(withId(settling, "alarm-ack").map((el) => [...held(el), el.props["data-settling"]])).toEqual([[true, "true", "true"], [true, "true", undefined]]);
    expect(readText("src/ui/health/HealthScreen.tsx")).toContain('waits={(id) => (acks.settles(id) ? "settling" : acks.waits(id))}');
  });
});

describe("Health's view (section 8; C10.1)", () => {
  it("theViewIsTheScreensOneValueDrawnInItsOrder", () => {
    const reload = h("div", { "data-testid": "the-reload" }), device = h("div", { "data-testid": "the-device" });
    const { nodes } = viewOf(model(HEALTH, TWO), { reload, device });
    const [root] = nodes;
    expect([nodes.length, root!.tag, root!.props.class, root!.props["data-testid"]]).toEqual([1, "div", "health", "health"]);
    // The line, when hera's snapshot was made, Reload; the alarms first of what follows; the sections; this device.
    expect((root!.children as El[]).map((el) => el.props["data-testid"] ?? el.props.class)).toEqual(["health-head", "alarms",
      ...Array.from({ length: 9 }, () => "health-section"), "the-device"]);
    const [head] = all(nodes, (el) => el.props.class === "health-head");
    expect(ids([head!])).toEqual(["health-freshness", "health-as-of", "review-open", "the-reload"]);
    expect(withId(nodes, "health-section").map((section) => section.props["data-section"])).toEqual(["gateway", "scanner", "hosts", "sources", "writes", "router", "notifier", "executors",
      "reconciliation"]);
  });

  // Reload is drawn only while an update is ready, over the alarms, whose Acknowledge takes a press at once: so
  // the head keeps the row of Health's controls always, the last of its parts, and the sheet keeps that row one
  // row, a control tall, so that Reload's coming and its going move no alarm (W7's Task 17). `Review router` is
  // the row's first, always, and Reload comes after it: it moves neither (2026-12-04).
  it("theHeadKeepsTheRowOfItsControlsWithReloadAndWithout", () => {
    const reload = h("div", { "data-testid": "the-reload" });
    const rowOf = (more: Partial<HealthViewProps>): El => {
      const [head] = all(viewOf(model(HEALTH, TWO), more).nodes, (el) => el.props.class === "health-head");
      const parts = head!.children as El[];
      expect(parts.map((part) => part.props["data-testid"] ?? part.props.class)).toEqual(["health-freshness", "health-as-of", "health-acts"]);
      return parts[2]!;
    };
    const offered = rowOf({ reload });
    expect([offered.tag, offered.props, ids(offered.children)]).toEqual(["div", { class: "health-acts" }, ["review-open", "the-reload"]]);
    // With none handed, and with what a Reload that is not offered draws, which is nothing, the row holds `Review router` alone.
    for (const nothing of [undefined, null, false]) {
      const bare = rowOf({ reload: nothing });
      expect([bare.tag, bare.props, ids(bare.children)], String(nothing)).toEqual(["div", { class: "health-acts" }, ["review-open"]]);
    }
    expect(Reload({ testid: "health-reload", offered: false, busy: false, onReload: () => undefined })).toBeNull();
    // The row is one row, which nothing wraps, and a control's least height, whatever it holds; and no rule gives it another form under a condition.
    const laid = rules(readText("src/styles/health.css")).filter((rule) => /\.health-acts(?![\w-])/.test(rule.selector));
    expect(laid.map((rule) => [rule.selector, rule.media, rule.decls])).toEqual([[".health-acts", null, { display: "flex", gap: "var(--s-3)", "min-height": "var(--control-min)" }]]);
    expect(decl(readText("src/styles/base.css"), ".btn", "min-height")).toBe("var(--control-min)");
  });

  // The ruling on Task 17's finding (2026-11-24), built by the fix wave's Task 55 (Review Focus 4). Health's own line
  // is drawn whole and wraps, over the alarms, whose Acknowledge takes a press at once: a segment that came or went
  // moved every one of them by a line. So the line stands in a part of its own, the head's first, which under 700
  // keeps the room of two lines of the page's type whatever it holds; from 700 it is as tall as what it holds. A third
  // line is the limit. The count of what a sync could not read is said in that part, under the line, in the
  // History's words and its look, only while there is one: it comes and goes inside the same room.
  it("theLinesPartKeepsTheRoomOfTwoLinesInANarrowDetailAndHoldsTheCountOfWhatCouldNotBeRead", () => {
    const partOf = (screen: HealthScreenModel): El => {
      const [head] = all(viewOf(screen).nodes, (el) => el.props.class === "health-head");
      const parts = head!.children as El[];
      expect(parts.map((part) => part.props["data-testid"] ?? part.props.class)).toEqual(["health-freshness", "health-as-of", "health-acts"]);
      return parts[0]!;
    };
    const plain = partOf(model(HEALTH, TWO));
    expect([plain.tag, plain.props, (plain.children as El[]).map((el) => [el.tag, el.props["data-testid"]])]).toEqual(["div", { class: "health-freshness" }, [["p", "health-freshness"]]]);
    const counted = partOf({ ...model(HEALTH, TWO), unreadable: "2 items could not be read" });
    expect((counted.children as El[]).map((el) => [el.tag, el.props.class, el.props["data-testid"], textOf(el)])).toEqual([
      ["p", undefined, "health-freshness", "Live \u00B7 synced 0 s ago \u00B7 2 alarms \u00B7 clio unreachable 1h"], ["p", "row-mark", "health-unreadable", "2 items could not be read"]]);
    // The room: two lines of the page's type, whose line height is the base's, in a detail under 28rem wide alone.
    const sheet = readText("src/styles/health.css");
    const laid = rules(sheet).filter((rule) => /\.health-freshness(?![\w-])/.test(rule.selector));
    expect(laid.map((rule) => [rule.selector, rule.media, rule.decls])).toEqual([[".health-freshness", null, { "min-height": "calc(2 * var(--lh-ui) * 1em)" }],
      [".health-freshness", "@container detail (min-width: 28rem)", { "min-height": "0" }]]);
    expect(decl(readText("src/styles/base.css"), "body", "line-height")).toBe("var(--lh-ui)");
    // The screen hands core the count as the app keeps it.
    expect(readText("src/ui/health/HealthScreen.tsx")).toContain("unreadable: signalOf(app.unreadable).value,");
  });

  it("theLineStandsWholeAndTheTimeOfTheSnapshotUnderIt", () => {
    const screen = model(HEALTH, TWO, true);
    const { nodes } = viewOf(screen);
    const line = byTestId(nodes, "health-freshness");
    expect(textOf(line)).toBe("Live \u00B7 synced 0 s ago \u00B7 2 alarms \u00B7 clio unreachable 1h \u00B7 Update ready");
    expect(textOf(line)).toBe(freshnessText(freshnessSegments({ state: "live", connection: CONNECTION, alarms: 2, health: HEALTH, counts: COUNTS, updateReady: true, nowMs: T0, timeZone: LA })));
    // One text node, in an element with no class of the frame's line, whose segments the list's pane cuts.
    expect([line.tag, line.children.length, "class" in line.props]).toEqual(["p", 1, false]);
    const asOf = byTestId(nodes, "health-as-of");
    expect([asOf.tag, asOf.props.class, textOf(asOf)]).toEqual(["p", "row-mark", "as of 14:20:05"]);
    // With no snapshot there is no time to show, and the line still stands.
    const none = viewOf(model(null)).nodes;
    expect([withId(none, "health-as-of"), textOf(byTestId(none, "health-freshness"))]).toEqual([[], "Live \u00B7 synced 0 s ago"]);
  });

  it("aSectionIsACardUnderItsTitleAndARowItsLabelItsValueAndItsNote", () => {
    const { nodes } = viewOf(model(HEALTH));
    const section = (key: string): El => withId(nodes, "health-section").find((one) => one.props["data-section"] === key)!;
    const gateway = section("gateway");
    expect([gateway.tag, gateway.props.class]).toEqual(["section", "card"]);
    const title = byTestId([gateway], "health-section-title");
    expect([title.tag, title.props.class, textOf(title)]).toEqual(["h2", "label", "Gateway"]);
    expect(withId(nodes, "health-section-title").map((one) => textOf(one))).toEqual(["Gateway", "Scanner", "Hosts", "Sources", "Writes", "Router copy", "Notifier", "Executors", "Reconciliation"]);
    const rows = withId(gateway, "health-row");
    expect(rows.map((row) => [row.tag, row.props.class, row.props["data-row"], ids([row]), textOf(byTestId([row], "health-label")), textOf(byTestId([row], "health-value"))])).toEqual([
      ["div", "health-row", "env", ["health-row", "health-label", "health-value"], "Environment", "dev"],
      ["div", "health-row", "commit", ["health-row", "health-label", "health-value"], "Commit", "9d1f3a5"],
      ["div", "health-row", "started", ["health-row", "health-label", "health-value"], "Started", "07:00"]]);
    // A label is the look's label over a value that is only read; a commit is in the mono face, and nothing else is.
    expect(byTestId([rows[0]!], "health-label").props.class).toBe("field-label");
    expect(withId(nodes, "health-value").filter((value) => value.props.class === "health-value mono").map((value) => textOf(value))).toEqual(["9d1f3a5", "5c7dd70"]);
    expect(new Set(withId(nodes, "health-value").map((value) => value.props.class))).toEqual(new Set(["health-value", "health-value mono"]));
    // A row that is a line by itself has no label, and no element for one.
    const line = withId(section("reconciliation"), "health-row")[0]!;
    expect([line.props["data-row"], ids([line]), textOf(line)]).toEqual(["line", ["health-row", "health-value"],
      "Discord pages today: 142 \u00B7 in the app: 142 \u00B7 menus not read by the scanner: 1"]);
    // No row of the sample has a note, and none is drawn.
    expect(withId(nodes, "health-note")).toEqual([]);
  });

  it("aNoteIsAQuoteUnderItsRowAndAbsentWhileNull", () => {
    const sample = JSON.parse(fixture("stream-basic")) as { health: { writes: object; sources: object } };
    const tripped = decodeHealth(parseJson(JSON.stringify({ ...sample.health,
      writes: { ...sample.health.writes, breaker: { tripped: true, since: "2026-11-07T22:00:00.000Z", cause: "30 typed operations in 60 s" } },
      sources: { ...sample.health.sources, session_output: "unreadable" } })));
    const { nodes } = viewOf(model(tripped));
    const notes = withId(nodes, "health-note");
    expect(notes.map((note) => [note.tag, note.props.class, note.props["data-tone"], textOf(note)])).toEqual([
      ["p", "quote health-note", "attention", fleetSourceFailure("session_output", "unreadable")],
      ["p", "quote health-note", "attention", "Reset it at hera's terminal: agent-inbox breaker reset"]]);
    const breaker = withId(nodes, "health-row").find((row) => row.props["data-row"] === "breaker")!;
    expect([ids([breaker]), textOf(byTestId([breaker], "health-value"))]).toEqual([["health-row", "health-label", "health-value", "health-note"],
      "tripped since 14:00: 30 typed operations in 60 s"]);
  });

  // C10.1 `unread_sessions`: the block of the sessions whose own questions hera cannot read, the last section and one
  // card as every other; its rows are a label and a value, and nothing in it takes a press. With no such session the
  // screen is the one it was, to the element.
  it("theSessionsHeraCannotReadAreTheLastCardAndOfferNothingToPress", () => {
    const sample = JSON.parse(fixture("stream-basic")) as { health: object };
    const withList = (list: unknown): Health => decodeHealth(parseJson(JSON.stringify({ ...sample.health, unread_sessions: list })));
    const titleOf = (id: string): string | null => (id === "1f2a3b4c-1793950000" ? "mail-dev" : null);
    const drawn = (health: Health): El[] => viewOf(healthScreen({ state: "live", connection: CONNECTION, health, counts: COUNTS, alarms: [], acknowledged: [], updateReady: false,
      nowMs: T0, timeZone: LA, titleOf })).nodes;
    const nodes = drawn(withList([{ session_id: "1f2a3b4c-1793950000", host: "clio", cause: "host_unread", since: "2026-11-07T21:02:00.000Z" },
      { session_id: "9b8a7c6d-1794005000", host: "hera", cause: "no_record", since: "2026-11-07T22:19:00.000Z" }]));
    const sections = withId(nodes, "health-section");
    expect(sections.map((section) => section.props["data-section"])).toEqual(["gateway", "scanner", "hosts", "sources", "writes", "router", "notifier", "executors", "reconciliation",
      "unread_sessions"]);
    const block = sections.at(-1)!;
    expect([block.tag, block.props.class, textOf(byTestId([block], "health-section-title"))]).toEqual(["section", "card", "Sessions whose questions hera cannot read"]);
    expect(withId(block, "health-row").map((row) => [row.props["data-row"], ids([row]), textOf(byTestId([row], "health-label")), textOf(byTestId([row], "health-value"))])).toEqual([
      ["unread:clio:1f2a3b4c-1793950000", ["health-row", "health-label", "health-value"], "mail-dev", "clio \u00B7 its host did not answer: look at its terminal \u00B7 since 13:02"],
      ["unread:hera:9b8a7c6d-1794005000", ["health-row", "health-label", "health-value"], "9b8a7c6d-1794005000", "hera \u00B7 hera finds no record of its conversation: look at its terminal \u00B7 since 14:19"]]);
    // A session's name is a label on one line, which the sheet cuts: there, and in no other section.
    expect(all(nodes, (el) => typeof el.props.class === "string" && el.props.class.split(" ").includes("health-name")).map((el) => [el.props.class, el.props["data-testid"], textOf(el)]))
      .toEqual([["field-label health-name", "health-label", "mail-dev"], ["field-label health-name", "health-label", "9b8a7c6d-1794005000"]]);
    expect(new Set(all(nodes, (el) => el.props["data-testid"] === "health-label" && !all([block], (inside) => inside === el).length).map((el) => el.props.class))).toEqual(new Set(["field-label"]));
    // Nothing of the block takes a press; and no section holds anything that does.
    expect(all([block], (el) => el.tag === "button" || el.tag === "a" || el.props.onClick !== undefined)).toEqual([]);
    expect(all(sections, (el) => el.tag === "button" || el.tag === "a" || el.tag === "input" || el.props.onClick !== undefined)).toEqual([]);
    // An empty list and no list draw what the sample draws.
    const plain = JSON.stringify(drawn(decodeHealth(parseJson(JSON.stringify(sample.health)))));
    expect(JSON.stringify(drawn(withList([])))).toBe(plain);
    expect(withId(drawn(withList([])), "health-section").map((section) => section.props["data-section"])).not.toContain("unread_sessions");
  });

  it("herasValuesAreTextNodesAsServed", () => {
    const hostile = "<img src=x onerror=alert(1)> & <b>dev</b>";
    const sample = JSON.parse(fixture("stream-basic")) as { health: { gateway: object } };
    const { nodes } = viewOf(model(decodeHealth(parseJson(JSON.stringify({ ...sample.health, gateway: { ...sample.health.gateway, env: hostile } })))));
    const env = withId(nodes, "health-row").find((row) => row.props["data-row"] === "env")!;
    expect(byTestId([env], "health-value").children).toEqual([hostile]);
    expect(all(nodes, (el) => el.tag === "img" || el.tag === "b")).toEqual([]);
    // No prop of the view's own file makes markup of a string.
    for (const file of ["src/ui/health/HealthScreen.tsx", "src/ui/health/Alarms.tsx", "src/ui/health/Reload.tsx"])
      expect(readText(file), file).not.toMatch(/dangerouslySetInnerHTML|innerHTML|<Markdown/);
  });

  // `Review router` stands in the head, in the row of Health's controls, whatever the snapshot holds: over the
  // alarms and over every section. A section's rows come and go with hera's snapshot, and the button stood at the
  // foot of the router copy's, the sixth, where each of them moved it under a finger (2026-12-04; the browser's
  // case is e2e/health.spec.ts's `theRowsThatComeAndGoInHealthMoveNoButtonOfIt`). No section holds a control now.
  it("reviewRouterStandsInTheHeadOverTheAlarmsAndEverySectionWhateverTheSnapshotHolds", () => {
    const { nodes, noted } = viewOf(model(HEALTH, TWO, false, ACKNOWLEDGED));
    const open = byTestId(nodes, "review-open");
    expect([open.tag, open.props.type, textOf(open)]).toEqual(["button", "button", "Review router"]);
    const [head] = all(nodes, (el) => el.props.class === "health-head");
    expect(all([head!], (el) => el === open)).toHaveLength(1);
    expect(withId(nodes, "review-open")).toHaveLength(1);
    const order = ids(nodes);
    expect(order.indexOf("review-open")).toBeLessThan(order.indexOf("alarms"));
    expect(order.indexOf("review-open")).toBeLessThan(order.indexOf("acknowledged-alarms"));
    expect(order.indexOf("review-open")).toBeLessThan(order.indexOf("health-section"));
    // Nothing in a section takes a press: the rows that come and go there move no control.
    expect(withId(nodes, "health-section")).toHaveLength(9);
    expect(all(withId(nodes, "health-section"), (el) => el.tag === "button" || el.tag === "a" || el.tag === "input" || el.props.onClick !== undefined)).toEqual([]);
    (open.props.onClick as (event: unknown) => void)({});
    expect(noted.reviews).toBe(1);
    // With no snapshot it is where it was, in the same row of the same head, and nothing stands under the head.
    const none = viewOf(model(null));
    expect((byTestId(none.nodes, "health").children as El[]).map((el) => el.props["data-testid"] ?? el.props.class)).toEqual(["health-head"]);
    const [bare] = all(none.nodes, (el) => el.props.class === "health-head");
    expect((bare!.children as El[]).map((part) => part.props["data-testid"] ?? part.props.class)).toEqual(["health-freshness", "health-acts"]);
    expect(ids((bare!.children as El[]).at(-1)!.children)).toEqual(["review-open"]);
    expect(withId(none.nodes, "health-section")).toEqual([]);
    (byTestId(none.nodes, "review-open").props.onClick as (event: unknown) => void)({});
    expect(none.noted.reviews).toBe(1);
    // With alarms and no snapshot the alarms stand under the head, which holds it.
    expect((byTestId(viewOf(model(null, TWO)).nodes, "health").children as El[]).map((el) => el.props["data-testid"] ?? el.props.class)).toEqual(["health-head", "alarms"]);
  });

  it("theAlarmsAreHandedCoresWaitAndTheirPresses", () => {
    const { nodes, noted } = viewOf(model(HEALTH, THREE), { waits: (id) => id === "stranger:a-1" });
    expect(withId(nodes, "alarm-ack").map(held)).toEqual([[undefined, undefined], [true, "true"]]);
    (withId(nodes, "alarm-ack")[0]!.props.onClick as (event: unknown) => void)({ detail: 1 });
    // The rewind's control is handed on by the same hand, with its own id.
    (byTestId(nodes, "alarm-pair").props.onClick as (event: unknown) => void)({ detail: 1 });
    expect(noted.acts).toEqual([["chain:41", 1], ["rewind:905", 1]]);
    // With no alarm the section is absent, and the sections follow the head.
    expect(withId(viewOf(model(HEALTH)).nodes, "alarms")).toEqual([]);
  });

  // J50 (W7's Task 47): the alarms John acknowledged in the last 30 days,
  // listed under those that stand so that an acknowledgement never vanishes
  // from view. A row is the alarm's kept line over the time he acknowledged
  // it: no quote of the danger's tone, which is the standing alarms', and no
  // control, there being nothing to press.
  it("theAcknowledgedListStandsUnderTheAlarmsWithNoControlAndIsAbsentWhileEmpty", () => {
    const { nodes } = viewOf(model(HEALTH, TWO, false, ACKNOWLEDGED));
    // Directly under the alarms, and above every section; `Review router` stands over both, in the head.
    expect((byTestId(nodes, "health").children as El[]).map((el) => el.props["data-testid"] ?? el.props.class)).toEqual(["health-head", "alarms", "acknowledged-alarms",
      ...Array.from({ length: 9 }, () => "health-section")]);
    const order = ids(nodes);
    expect(order.indexOf("alarms")).toBeLessThan(order.indexOf("acknowledged-alarms"));
    expect(order.indexOf("review-open")).toBeLessThan(order.indexOf("alarms"));
    expect(order.indexOf("acknowledged-alarms")).toBeLessThan(order.indexOf("health-section"));
    expect(order.lastIndexOf("alarm-ack")).toBeLessThan(order.indexOf("acknowledged-alarms"));
    const section = byTestId(nodes, "acknowledged-alarms");
    const [heading] = all([section], (el) => el.tag === "h2");
    expect([section.tag, heading!.props.class, textOf(heading!)]).toEqual(["section", "label", "Acknowledged in the last 30 days"]);
    const rows = withId(section, "acknowledged-alarm");
    expect(rows.map((row) => [row.tag, row.props["data-alarm"], ids([row])])).toEqual([
      ["li", "chain:40", ["acknowledged-alarm", "acknowledged-text", "acknowledged-at"]], ["li", "stranger:a-0", ["acknowledged-alarm", "acknowledged-text", "acknowledged-at"]]]);
    expect(rows.map((row) => [textOf(byTestId([row], "acknowledged-text")), byTestId([row], "acknowledged-at").props.class, textOf(byTestId([row], "acknowledged-at"))])).toEqual([
      ["The audit chain broke at record 40.", "row-mark", "14:19"], ["An action was recorded in your phone's name that it did not take.", "row-mark", "6 Nov 14:19"]]);
    // No control, and no quote: nothing of the section takes a press or carries a tone.
    expect(all([section], (el) => el.tag === "button" || el.tag === "a" || el.tag === "input")).toEqual([]);
    expect(all([section], (el) => String(el.props.class ?? "").split(" ").includes("quote") || "data-tone" in el.props)).toEqual([]);
    // With no alarm standing it still stands, where the alarms would; with no snapshot too, under the head.
    expect((byTestId(viewOf(model(null, [], false, ACKNOWLEDGED)).nodes, "health").children as El[]).map((el) => el.props["data-testid"] ?? el.props.class))
      .toEqual(["health-head", "acknowledged-alarms"]);
    // With no row there is no section: the component draws nothing, and the view none.
    expect(expand(Acknowledged({ alarms: [] }))).toEqual([]);
    expect(withId(viewOf(model(HEALTH, TWO)).nodes, "acknowledged-alarms")).toEqual([]);
    // It is a function of its props, and calls no hook.
    expect(readText("src/ui/health/Alarms.tsx")).not.toMatch(/\buse[A-Z]\w*\(/);
  });

  it("theSlotsDrawNothingWhereTheScreenHandsNone", () => {
    for (const nothing of [false, null, undefined]) {
      const { nodes } = viewOf(model(null), { reload: nothing, device: nothing });
      expect(ids(nodes), String(nothing)).toEqual(["health", "health-freshness", "review-open"]);
    }
  });
});

describe("Reload, and the question before it drops a Positron draft (9.3; the pre-flight's F13 and F15)", () => {
  const given = (node: { props: unknown }): Record<string, unknown> => node.props as Record<string, unknown>;
  const asked = (more: Partial<ReloadQuestion> = {}): ReloadQuestion => ({ question: "Reload and lose the Positron draft?", action: "Reload", waits: false, ...more });

  it("reloadIsAButtonNamedReloadDrawnOnlyWhileAnUpdateIsReady", () => {
    const pressed: unknown[] = [];
    const drawn = (more: object): Node[] => expand(Reload({ testid: "health-reload", offered: true, busy: false, onReload: (opener) => void pressed.push(opener), ...more }));
    expect(drawn({ offered: false })).toEqual([]);
    const [button] = drawn({}) as El[];
    expect([button!.tag, button!.props.type, button!.props.class, button!.props["data-testid"], textOf(button!), held(button!)]).toEqual(["button", "button", "btn", "health-reload", "Reload",
      [undefined, undefined]]);
    // The press is handed on with the button itself, which takes the focus back from the question.
    const itself = { name: "the button" };
    (button!.props.onClick as (event: unknown) => void)({ currentTarget: itself });
    expect(pressed).toEqual([itself]);
    // Settings draws the same button under its own id; and a Reload on its way is drawn waiting.
    expect((drawn({ testid: "settings-reload" })[0] as El).props["data-testid"]).toBe("settings-reload");
    expect(held(drawn({ busy: true })[0] as El)).toEqual([true, "true"]);
  });

  it("theQuestionIsThePagesOneConfirmationUnderItsOwnIds", () => {
    const done: string[] = [];
    const opener = { name: "the Reload button" } as unknown as HTMLElement;
    const dialog = ReloadConfirm({ asked: asked(), opener, onConfirm: () => done.push("confirm"), onCancel: () => done.push("cancel") });
    expect([dialog.type === Sheet, given(dialog).kind, given(dialog).title, given(dialog).focus, given(dialog).opener]).toEqual([true, "confirm", "Confirm", "reload-cancel", opener]);
    // Escape, the scrim and the close button cancel.
    (given(dialog).onClose as () => void)();
    expect(done.splice(0)).toEqual(["cancel"]);
    const body = expand(given(dialog).children), acts = expand(given(dialog).actions);
    expect(ids(body)).toEqual(["reload-ask", "reload-question"]);
    expect(textOf(byTestId(body, "reload-question"))).toBe("Reload and lose the Positron draft?");
    expect(ids(acts)).toEqual(["reload-cancel", "reload-confirm"]);
    expect([textOf(byTestId(acts, "reload-cancel")), textOf(byTestId(acts, "reload-confirm"))]).toEqual(["Cancel", "Reload"]);
    (byTestId(acts, "reload-confirm").props.onClick as (event: unknown) => void)({});
    (byTestId(acts, "reload-cancel").props.onClick as (event: unknown) => void)({});
    expect(done).toEqual(["confirm", "cancel"]);
  });

  it("theQuestionsActIsDrawnWaitingWhileCoreSaysSoAndCancelNever", () => {
    const acts = (waits: boolean): Node[] => expand(given(ReloadConfirm({ asked: asked({ waits }), opener: null, onConfirm: () => undefined, onCancel: () => undefined })).actions);
    const state = (of: Node[]): unknown[] => [held(byTestId(of, "reload-cancel")), held(byTestId(of, "reload-confirm"))];
    expect([state(acts(true)), state(acts(false))]).toEqual([[[undefined, undefined], [true, "true"]], [[undefined, undefined], [undefined, undefined]]]);
    // The act's wait is the settle time from the question's opening: drawn as ready through it.
    expect([byTestId(acts(true), "reload-confirm").props["data-settling"], byTestId(acts(false), "reload-confirm").props["data-settling"]]).toEqual(["true", undefined]);
  });
});

describe("the freshness line as the control that opens Health (C10.2; the addendum, 4.10; the pre-flight's F10)", () => {
  const segments = freshnessSegments({ state: "live", connection: CONNECTION, alarms: 2, health: HEALTH, counts: COUNTS, updateReady: true, nowMs: T0, timeZone: LA });
  const [first, ...rest] = freshnessParts(segments);

  it("onAPairedPageTheWholeLineIsOneAnchorToHealth", () => {
    const clicks: unknown[] = [];
    const [line] = expand(Freshness({ state: "live", line: first!.text, rest, alarms: 2, update: "ready", onOpen: (event) => void clicks.push(event) })) as [El];
    // The anchor is itself the element of the class and the test id: the sheets select it as a pane's own child.
    expect([line.tag, line.props.class, line.props["data-testid"], line.props["data-state"], line.props.href]).toEqual(["a", "freshness", "freshness", "live", "/health"]);
    expect([line.props["data-alarms"], line.props["data-update"]]).toEqual([2, "ready"]);
    // Its parts are the line's own: the dot, and each segment in an element of its own, the alarms' marked.
    expect((line.children as El[]).map((child) => [child.tag, child.props.class, child.props["data-kind"], textOf(child)])).toEqual([
      ["span", "freshness-dot", undefined, ""], ["span", "freshness-seg", undefined, "Live \u00B7 synced 0 s ago"], ["span", "freshness-seg", "alarm", " \u00B7 2 alarms"],
      ["span", "freshness-seg", undefined, " \u00B7 clio unreachable 1h"], ["span", "freshness-seg", undefined, " \u00B7 Update ready"]]);
    expect(textOf(line)).toBe(freshnessText(segments));
    // The click is handed on as it came: whether it is the page's to follow is the root's to say.
    const event = { button: 0 };
    (line.props.onClick as (event: unknown) => void)(event);
    expect(clicks).toEqual([event]);
  });

  it("withNoHandToOpenHealthTheLineStaysTheElementItWas", () => {
    for (const state of ["unpaired", "live"]) {
      const [line] = expand(Freshness({ state, line: "This browser is not paired." })) as [El];
      expect([line.tag, line.props.class, line.props["data-testid"], "href" in line.props, "onClick" in line.props, "data-alarms" in line.props, "data-update" in line.props], state)
        .toEqual(["div", "freshness", "freshness", false, false, false, false]);
    }
    // The count and the update are said on either element, where they are handed.
    const [counted] = expand(Freshness({ state: "live", line: "Live", alarms: 0, update: "current" })) as [El];
    expect([counted.tag, counted.props["data-alarms"], counted.props["data-update"]]).toEqual(["div", 0, "current"]);
  });

  it("theTickingLineHandsTheAlarmsThatStandAndWhetherAnUpdateIsReady", () => {
    const text = readText("src/ui/FreshnessLine.tsx");
    expect(text).toContain("const alarms = signalOf(app.alarms).value.length;");
    expect(text).toContain("const update = signalOf(app.update.state).value;");
    expect(text).toMatch(/const segments = freshnessSegments\(\{\n\s+state, connection, alarms, health: signalOf\(app\.health\)\.value, counts: signalOf\(app\.counts\)\.value, updateReady: updateIsReady\(update\), nowMs: at\.value, timeZone,\n\s+\}\);/);
    expect(text).toContain("alarms={alarms} update={update} onOpen={onOpen} bar={bar} />");
    // The address is the route's own path, written in the attribute itself, once.
    expect(text.match(/href=/g)).toHaveLength(1);
    expect(text).toContain('href={routePath({ name: "health" })}');
  });

  it("theRootHandsTheLineItsOpenOnAPairedPageAloneAndTheBadgeTheAlarms", () => {
    const shell = readText("src/ui/App.tsx");
    expect(shell).toContain("const freshness = phase !== \"starting\" && <FreshnessLine app={app} now={now} timeZone={timeZone} onOpen={framed ? openHealth : undefined} hidden={covered.value} />;");
    // And the line in the bar of an item's page, in one column (J116), opens Health by the same.
    expect(shell).toContain("const status = framed && single && <FreshnessLine app={app} now={now} timeZone={timeZone} onOpen={openHealth} bar />;");
    expect(shell.match(/<FreshnessLine /g)).toHaveLength(2);
    // A plain click is the page's, and goes to Health by the root's own push, with no load; any other is the browser's.
    expect(shell).toMatch(/const openHealth = \(event: MouseEvent\): void => \{\n\s+if \(!plainClick\(event\)\) return;\n\s+event\.preventDefault\(\);\n\s+push\(\{ name: "health" \}, \{ v: 1 \}\);\n\s+\};/);
    // The badge of Health is the alarms that stand, on a paired page and an unpaired one; the Inbox's, on a paired page, is how many items it lists (J126).
    expect(shell).toContain("badges={session === null ? badges(counts, signalOf(app.alarms).value.length) : { ...badges(counts, signalOf(app.alarms).value.length), stream: streamListed ?? 0 }}");
    expect(shell).not.toContain("badges(counts, 0)");
  });
});

describe("where the frame places Health (section 8; the pre-flight's F9 and F11)", () => {
  const clock = new TestClock();
  const notices = new NoticeBoard({ setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
  const line = h("div", { "data-testid": "freshness" }), strip = h("div", { "data-testid": "strip" });
  const health = h("div", { "data-testid": "health" }), stream = h("div", { "data-testid": "stream" }), history = h("div", { "data-testid": "history" });
  const frame = (layout: Layout, route: Route, more: object = {}): El[] => expand(Frame({ notices, layout, route, freshness: line, strip, health, stream, history, ...more })) as El[];
  // The test ids of what a pane's scroller holds.
  const scrolled = (pane: El): unknown[] => (all([pane], (el) => String(el.props.class).split(" ").includes("scroll"))[0]!.children as El[]).map((el) => el.props["data-testid"]);

  it("healthStandsInTheDetailAndFrom700TheListBesideItHoldsNothing", () => {
    expect(frame("three", { name: "health" }).map((pane) => [pane.props["data-testid"], scrolled(pane)])).toEqual([["sidebar", []], ["list", []], ["detail", ["health"]]]);
    expect(frame("two", { name: "health" }).map((pane) => [pane.props["data-testid"], scrolled(pane)])).toEqual([["list", []], ["detail", ["health"]]]);
    expect(frame("one", { name: "health" }).map((pane) => [pane.props["data-testid"], scrolled(pane)])).toEqual([["detail", ["health"]]]);
  });

  it("theRootsHeadingIsTheFramesAndReadsHealth", () => {
    for (const layout of ["one", "two", "three"] as const) {
      const drawn = frame(layout, { name: "health" });
      const heading = byTestId(drawn, "root-title");
      expect([heading.tag, textOf(heading)], layout).toEqual(["h1", "Health"]);
      // One heading, in the bar of the list's pane, and of the one pane under 700: the screen draws none of its own.
      expect(all([byTestId(drawn, layout === "one" ? "detail" : "list")], (el) => el === heading), layout).toHaveLength(1);
      expect(all(drawn, (el) => el.tag === "h1"), layout).toHaveLength(1);
    }
  });

  it("onNoOtherRouteIsHealthDrawnAndWithNoneHandedTheScrollerIsEmpty", () => {
    for (const layout of ["one", "two", "three"] as const) {
      for (const route of [{ name: "stream" }, { name: "history" }, { name: "fleet" }, { name: "item", tag: "0123456789abcdef" }, { name: "pair" }] as const)
        expect(withId(frame(layout, route), "health"), route.name + " " + layout).toEqual([]);
      for (const nothing of [false, null, undefined])
        expect(scrolled(byTestId(frame(layout, { name: "health" }, { health: nothing }), "detail")), layout + " " + String(nothing)).toEqual([]);
      // Nothing of another root stands beside it.
      expect([withId(frame(layout, { name: "health" }), "stream"), withId(frame(layout, { name: "health" }), "history")], layout).toEqual([[], []]);
    }
  });

  it("theStripStandsOverItAsOverEveryPairedScreen", () => {
    expect(withId(frame("one", { name: "health" }), "strip")).toHaveLength(1);
    for (const layout of ["two", "three"] as const) {
      const drawn = frame(layout, { name: "health" });
      expect([withId(byTestId(drawn, "list"), "strip").length, withId(byTestId(drawn, "detail"), "strip").length], layout).toEqual([0, 1]);
    }
  });
});

// Health's own sheet holds where its parts stand, and nothing of how they
// look: that is the base's, on the tokens (the addendum, 12.2).
describe("Health's sheet (section 8; the addendum, 12.2)", () => {
  // The width that decides is the detail's own, the pane the screen stands in, and not the window's (the Agenda
  // look's plan, stage 3): beside a list the detail of a window 700 wide is 19rem, narrower than a phone, and a
  // label's column of at least 8rem left the value no room there.
  const sheet = readText("src/styles/health.css"), TWO = "@container detail (min-width: 28rem)";

  it("aRowsLabelStandsOverItsValueAndBesideItInADetailOf28Rem", () => {
    // In a narrow detail one column: the label, the value and the note one under another.
    expectDecls(sheet, ".health-row", { "display": "grid", "grid-template-columns": "minmax(0, 1fr)" });
    // From 28rem two: the label beside its value, the note under the value, and a row that is a line by itself across both.
    expectDecls(sheet, ".health-row", { "grid-template-columns": "minmax(8rem, 14rem) minmax(0, 1fr)", "column-gap": "var(--s-5)", "align-items": "baseline" }, TWO);
    expectDecls(sheet, ".health-row > .health-note", { "grid-column": "2" }, TWO);
    expectDecls(sheet, ".health-row > .health-value:first-child", { "grid-column": "1 / -1" }, TWO);
    // The one condition of the sheet is that width, written from the narrow up, and the pane it is asked of is a container by the base's word.
    expect([...new Set(rules(sheet).map((rule) => rule.media))]).toEqual([null, TWO]);
    const base = readText("src/styles/base.css");
    expect([decl(base, ".col--detail", "container"), decl(base, ".col--list", "container")]).toEqual(["detail / inline-size", "list / inline-size"]);
  });

  it("theScreenIsOneColumnOfReadingWhoseLongWordsBreak", () => {
    expectDecls(sheet, ".health", { "display": "grid", "grid-template-columns": "minmax(0, 1fr)", "max-width": "var(--measure)", "overflow-wrap": "anywhere" });
    // The line whole: nothing of the sheet holds it, or anything of the screen, to one line or cuts it; but for a session's name as a row's label (the lead's
    // ruling of 2026-12-04), which comes in its id's place while John reads and may make its row no taller: one line, cut with an ellipsis, at every width.
    const NAME = ".health-name";
    for (const rule of rules(sheet).filter((one) => one.selector !== NAME))
      for (const property of ["white-space", "text-overflow", "overflow", "-webkit-line-clamp"]) expect(rule.decls[property], rule.selector + " { " + property + " }").toBeUndefined();
    expect(rules(sheet).filter((one) => one.selector === NAME).map((one) => [one.media, one.decls])).toEqual([[null, { "min-width": "0", "white-space": "nowrap", "overflow": "hidden",
      "text-overflow": "ellipsis" }]]);
  });

  it("theSheetHoldsLayoutAloneAndTheLookIsTheBases", () => {
    // No colour, type, weight, corner, border or shadow of its own; nothing fetched.
    const looks = /^(?:color|background|background-color|font|font-family|font-size|font-weight|line-height|letter-spacing|border|border-.*|outline|box-shadow|text-decoration|text-transform|opacity)$/;
    expect(rules(sheet).flatMap((rule) => Object.keys(rule.decls).filter((property) => looks.test(property)).map((property) => rule.selector + " { " + property + " }"))).toEqual([]);
    expect(sheet).not.toMatch(/url\(|@import/);
    // Every class it lays out is one the screen's own files draw, and each of those that is no class of the base has its rule here.
    const drawn = ["src/ui/health/HealthScreen.tsx", "src/ui/health/Alarms.tsx"].map((file) => readText(file)).join("\n");
    const laid = [...new Set(rules(sheet).flatMap((rule) => [...rule.selector.matchAll(/\.(health[\w-]*)/g)].map((match) => match[1]!)))].sort();
    expect(laid).toEqual(["health", "health-acts", "health-alarm", "health-alarm-list", "health-freshness", "health-head", "health-name", "health-note", "health-row",
      "health-value"]);
    for (const name of laid) expect(drawn, name).toMatch(new RegExp("[\"\\s]" + name + "[\"\\s]"));
    // The commit's face is the base's class, not a face named here.
    expect(decl(sheet, ".health-value", "font-family")).toBeNull();
    expect(readText("src/main.tsx")).toContain('import "./styles/health.css";');
  });
});

// The screen's wiring, read from its text: what each hook hands to core.
// What core does with it is held by cases that run it.
describe("Health's screen and its Reload: their wiring", () => {
  const screen = readText("src/ui/health/HealthScreen.tsx"), reload = readText("src/ui/health/Reload.tsx"), shell = readText("src/ui/App.tsx");

  it("theScreenIsCoresValueOfTheAppsCellsAtANowThatASecondMoves", () => {
    expect(screen).toContain("const TICK_MS = 1_000;");
    expect(screen).toMatch(/const tick = window\.setInterval\(\(\) => \{\n\s+at\.value = now\(\);\n\s+\}, TICK_MS\);\n\s+return \(\) => window\.clearInterval\(tick\);/);
    expect(screen).toMatch(/const view = healthScreen\(\{\n\s+state: signalOf\(app\.syncState\)\.value\.name, connection: signalOf\(app\.connection\)\.value, health: signalOf\(app\.health\)\.value, counts: signalOf\(app\.counts\)\.value,\n\s+alarms: signalOf\(app\.alarms\)\.value, acknowledged: signalOf\(app\.acknowledgedAlarms\)\.value, updateReady: updateIsReady\(signalOf\(app\.update\.state\)\.value\), nowMs: at\.value, timeZone,\n\s+unreadable: signalOf\(app\.unreadable\)\.value, titleOf: \(sessionId\) => sessionTitle\(fleet === null \? null : fleet\.session\(sessionId\)\),\n\s+\}\);/);
    // A session hera cannot read is named by its title where the page's copy of the fleet lists it: read at each drawing, which a change of the fleet makes.
    expect(screen).toContain("const fleet = session === null ? null : session.fleet;\n  if (fleet !== null) void signalOf(fleet.state).value;");
    // While the screen names such sessions, and at no other time, it is a view of the fleet, the Fleet's own, so that the fleet's model reads the snapshot (C2.4):
    // taken when the block comes and given back when it goes or the screen does, once each. FleetModel's own cases hold what a view shown and hidden reads.
    expect(screen).toContain('const THE_FLEET: FleetShown = { type: "fleet" };');
    expect(screen).toContain("  const named = view.sections.some(namesSessions);\n  useEffect(() => {\n    if (fleet === null || !named) return undefined;\n"
      + "    void fleet.show(THE_FLEET).catch((error: unknown) => session?.fault(error));\n    return () => fleet.hide(THE_FLEET);\n  }, [fleet, named, session]);");
    expect([screen.match(/fleet\.show\(/g), screen.match(/fleet\.hide\(/g)].map((found) => found?.length)).toEqual([1, 1]);
    // It makes no call of its own, and reads no item.
    expect(screen).not.toMatch(/\.call\(|fetch\(|whole\(|flow\./);
  });

  it("theAcknowledgementsAreKeyedOnTheSessionToldOfEachDrawingAndMadeThroughCoresRecord", () => {
    expect(screen).toContain("const acks = useMemo(() => new AlarmAcks(now, (error) => session?.fault(error)), [session, now]);");
    expect(screen).toContain("acks.drew(view.alarms.map((alarm) => alarm.id));");
    expect(screen).toContain("void signalOf(acks.busy).value;");
    // One press, one record: the control of an alarm takes its press through the record whatever its act is, core's
    // word for the alarm (J51): the way to a new pairing for a rewound audit's, the acknowledgement for every other.
    expect(screen).toContain('const act = (id: string): Promise<void> => (view.alarms.some((alarm) => alarm.id === id && alarm.act === "pair") ? app.askPairAgain() : app.acknowledge(id));');
    expect(screen).toContain("onAct={(id, clicks) => void acks.run(id, clicks, act)}");
    expect([screen.match(/acks\.run\(/g), screen.match(/app\.askPairAgain\(/g)].map((found) => found?.length)).toEqual([1, 1]);
    // The record is told in the drawing, before anything is drawn of it, and nothing else acknowledges.
    // The order is read from the parsed source (drawnInOrder), of the screen's own function, where the telling is a call and the view an element.
    const drawn = drawnInOrder(screen, "HealthScreen");
    expect([drawn.filter((name) => name === "acks.drew").length, drawn.filter((name) => name === "<HealthView>").length]).toEqual([1, 1]);
    expect(drawn.indexOf("acks.drew")).toBeLessThan(drawn.indexOf("<HealthView>"));
    expect(screen.match(/app\.acknowledge\(/g)).toHaveLength(1);
    // One more drawing when the list's wait has had its time, by the look's one hook (look/useSettled.ts; look.test.ts holds the hook).
    expect(screen).toContain("useSettled(() => acks.waitsFor());");
  });

  it("reviewRouterPushesTheReviewOverHealthAndThisDeviceStandsAtTheFoot", () => {
    expect(screen).toContain('onReview={() => push({ name: "health" }, { v: 1, view: "review" })}');
    expect(screen.match(/push\(/g)).toHaveLength(1);
    expect(screen).toContain('reload={<ReloadButton app={app} hidden={hidden} now={now} testid="health-reload" />}');
    expect(screen).toContain("device={<ThisDevice app={app} />}");
    expect(screen).not.toMatch(/document\.title|location\.|history\.|setAttribute|RootHeading/);
  });

  it("reloadReachesTheWatchThroughCoresRecordAndLetsTheQuestionGoWithTheScreenAndUnderTheCover", () => {
    expect(reload).toContain("const asked = useMemo(() => new ReloadAsked(app.update, now), [app, now]);");
    expect(reload).toContain("useEffect(() => () => asked.letGo(), [asked]);");
    expect(reload).toMatch(/useEffect\(\(\) => \{\n\s+if \(hidden\) asked\.letGo\(\);\n\s+\}, \[asked, hidden\]\);/);
    // The question is the watch's, one for the page, and three controls reach it, two of which stand at once: only
    // the control whose press asked it draws it (John's ruling of 2026-12-03 made the freshness line's `Update ready` the third).
    expect(reload).toContain("const standing = asked.drawn(hidden);\n  const question = own.current ? standing : null;");
    expect(reload).toContain("if (!signalOf(app.update.asking).value) own.current = false;");
    expect(reload).toMatch(/own\.current = true;\n\s+asked\.ask\(\);/);
    expect(reload).toContain("offered={updateIsReady(signalOf(app.update.state).value)} busy={signalOf(app.update.busy).value}");
    expect(reload).toContain("asked.ask();");
    expect(reload).toContain("onConfirm={() => void asked.confirm()} onCancel={() => asked.cancel()}");
    // One more drawing when the wait of the question's act has had its time, by the look's one hook.
    expect(reload).toContain("useSettled(() => asked.waitsFor());");
    // Nothing of the watch is called but through the record.
    expect(reload).not.toMatch(/update\.reloadAsked\(|update\.confirm\(|update\.cancel\(|location\.reload/);
  });

  it("theRootDrawsHealthOnItsRouteForTheFrameToPlace", () => {
    expect(shell).toContain('const healthDetail = framed && shown === "health" && (');
    expect(shell).toContain("<HealthScreen app={app} session={session} hidden={covered.value} now={now} timeZone={timeZone} push={push} />");
    expect(shell.match(/<HealthScreen /g)).toHaveLength(1);
    expect(shell).toContain("health={healthDetail}");
  });
});
