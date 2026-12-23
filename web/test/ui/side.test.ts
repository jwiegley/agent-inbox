// What the Fleet's screens draw (S10, S11; the look-and-feel addendum, 4.2,
// 4.3 and 4.8): the list with its header, its line, its search and its
// sections; a session's row, a conductor's and a topic's, each part as core
// made it; the table with its three sorting heads; a host's stopped group;
// the sidebar's four entries; and where the frame places them. And the
// screens pushed over another (S10.5, S10.6): a session's detail, a
// steward's and a topic, each part as core made it, their open items as
// panels in cards, and their write controls drawn waiting. And the pane's
// screen (S6.9; the design, 7.8; the addendum, 4.14): its bar with Copy, the
// one text in its box, the other-window line with Show it here, and where
// the box stands against its foot. And the inspector (S11; section 8): the
// fourth pane, with the item's status line, its session's head and last
// response and the pane's body, its button in a bar, and where the frame
// places both. Vitest runs without a DOM: each
// component here is a function of its props that calls no hook, drawn
// through test/support/vnode.ts, over the screen core makes of the samples'
// fleets. What needs a browser is the end-to-end tests'.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7", the Stopped group's mark "\u203A", a drawn control character
// "\uFFFD" and a cut's ellipsis "\u2026".
import { h } from "preact";
import { describe, expect, it } from "vitest";
import { SCROLL_REGION } from "../../src/core/app/keyMap";
import type { Layout } from "../../src/core/app/layout";
import type { Route } from "../../src/core/app/routes";
import type { Connection } from "../../src/core/net/sync";
import { NoticeBoard } from "../../src/core/notice";
import { SETTLE_MS } from "../../src/core/settle";
import { detailDoing, detailHeading, detailRow, footLine, lastResponseView, shownLine, stewardShown, topicShown } from "../../src/core/side/detailScreens";
import type { StewardShown } from "../../src/core/side/detailScreens";
import type { FleetModel } from "../../src/core/side/fleetModel";
import { fleetScreen } from "../../src/core/side/fleetScreen";
import { inspected } from "../../src/core/side/inspector";
import type { FleetScreenModel } from "../../src/core/side/fleetScreen";
import { PANE_DRAW_LINES, PaneModel } from "../../src/core/side/pane";
import { PANE_HANDOVER_MS, PaneLease } from "../../src/core/side/paneLease";
import { PaneScreenModel } from "../../src/core/side/paneScreen";
import type { PaneScreenView } from "../../src/core/side/paneScreen";
import { DetailPanels } from "../../src/core/side/panels";
import type { DetailPanel } from "../../src/core/side/panels";
import type { FleetRow } from "../../src/core/side/rows";
import type { FleetRowTarget, FleetSort } from "../../src/core/side/sections";
import { shownKey } from "../../src/core/side/shown";
import type { Item } from "../../src/core/wire/item";
import type { JsonValue } from "../../src/core/wire/json";
import { Frame } from "../../src/ui/Frame";
import { ItemBar } from "../../src/ui/item/ItemBar";
import { ConductorRow } from "../../src/ui/side/ConductorRow";
import { DetailFoot, SideFrame } from "../../src/ui/side/DetailParts";
import { FleetNav } from "../../src/ui/side/FleetNav";
import { FleetList } from "../../src/ui/side/FleetScreen";
import { InspectorDrawn, InspectorToggle } from "../../src/ui/side/Inspector";
import type { InspectorDrawnProps } from "../../src/ui/side/Inspector";
import { OpenItems } from "../../src/ui/side/OpenItems";
import type { PanelHands } from "../../src/ui/side/OpenItems";
import { PaneBodyDrawn, PaneFoot, PaneScreenDrawn } from "../../src/ui/side/PaneScreen";
import type { PaneBodyDrawnProps, PaneScreenDrawnProps } from "../../src/ui/side/PaneScreen";
import { SessionDetailDrawn } from "../../src/ui/side/SessionDetail";
import type { SessionDetailDrawnProps } from "../../src/ui/side/SessionDetail";
import { SessionRow } from "../../src/ui/side/SessionRow";
import { StewardDetailDrawn } from "../../src/ui/side/StewardDetail";
import type { StewardDetailDrawnProps } from "../../src/ui/side/StewardDetail";
import { TopicScreenDrawn } from "../../src/ui/side/TopicScreen";
import { settle, TestClock } from "../support/clock";
import { fleetFixture, OFFLINE_LINE, scriptFleet } from "../support/fleetFixture";
import { activityApart, fleetBody, IDS, paneBody, readsBody } from "../support/fleetSamples";
import { T0 } from "../support/keys";
import { TestChannel, TestLocks } from "../support/locks";
import { fixture, listFiles, readText } from "../support/node";
import { item, refusal } from "../support/pages";
import type { Answer } from "../support/scriptedFetch";
import { bench, live, page, wholeOf } from "../support/session";
import type { Bench } from "../support/session";
import { all, byTestId, expand, textOf } from "../support/vnode";
import type { El } from "../support/vnode";

const LA = "America/Los_Angeles";

// A page that hears hera and last synced this moment, with no refusal, no clock's line and no fault.
const c: Connection = { lastHeardMs: T0, lastSyncedMs: T0, refusalLine: null, clockOff: false, fault: null };

// Every element whose `data-testid` is `id`.
function withId(nodes: El[] | El, id: string): El[] {
  return all(Array.isArray(nodes) ? nodes : [nodes], (el) => el.props["data-testid"] === id);
}

// A press on a control.
function press(el: El): void {
  (el.props.onClick as (event: unknown) => void)({ currentTarget: null });
}

// The fleet `name` as a model has read it, with the lines of the rows `onScreen` served, and the screen core makes of it.
async function fleetOf(name: "fleet-full" | "fleet-every-word" = "fleet-full", onScreen: readonly string[] = [], change?: (raw: { [key: string]: JsonValue }) => void) {
  const { f, clock, model } = await fleetFixture();
  scriptFleet(f, name);
  if (change !== undefined) f.on("GET", "/v1/fleet", () => ({ status: 200, json: fleetBody(name, change) }));
  f.on("GET", "/v1/sessions", () => ({ status: 200, json: readsBody(onScreen) }));
  await model.show({ type: "fleet" });
  if (onScreen.length > 0) {
    model.rowsShown(onScreen);
    await model.readDue(clock.now());
  }
  const screen = (more: object = {}): FleetScreenModel => fleetScreen({ fleet: model, state: "live", connection: c, health: null, sort: "host", query: "",
    openGroups: new Set(), layout: "three", nowMs: T0, timeZone: LA, idle: false, ...more });
  return { model, screen };
}

// What the list's hands were asked, each as a word.
interface Asked { done: string[] }

// The list drawn of `screen`, with `selected` selected and `query` sought, its hands noting what they are asked.
function list(screen: FleetScreenModel, asked: Asked = { done: [] }, selected: FleetRowTarget | null = null, query: string = "", settling: boolean = false): El[] {
  return expand(FleetList({
    screen, query, selected, timeZone: LA, settling,
    resume: { offered: false, said: null, onPress: () => void asked.done.push("resume") },
    onQuery: (words: string) => void asked.done.push("query:" + words),
    onSort: (sort: FleetSort) => void asked.done.push("sort:" + sort),
    onToggleGroup: (host: string) => void asked.done.push("group:" + host),
    onOpen: (target: FleetRowTarget) => void asked.done.push("open:" + JSON.stringify(target)),
    onFocusIn: (event: FocusEvent) => void asked.done.push("focus:" + String((event as { target: unknown }).target)),
  })) as El[];
}

// The one row of the session `id`, the first where the list draws two.
function sessionRow(drawn: El[], id: string): El {
  return all(drawn, (el) => el.props["data-testid"] === "session-row" && el.props["data-session"] === id)[0]!;
}

// The text of the part `id` of `row`; null where the row has no such part.
function part(row: El, id: string): string | null {
  const [found] = withId(row, id);
  return found === undefined ? null : textOf(found);
}

describe("the Fleet's list (S10.1)", () => {
  it("theListIsItsHeaderItsLinesRoomItsSearchAndItsSections", async () => {
    const { screen } = await fleetOf();
    const drawn = list(screen());
    expect(drawn).toHaveLength(1);
    const [fleet] = drawn as [El];
    expect([fleet.tag, fleet.props["data-testid"], fleet.props["data-sort"], fleet.props["data-old"]]).toEqual(["div", "fleet", "host", undefined]);
    // The header is the list's first child, one line always; then the room of the one line under it, kept with no line in it, with Resume all's at its
    // end (resumeAll.test.ts); then the search.
    const [header, under] = fleet.children as [El, El], [room, button] = under.children as [El, El];
    expect([header.props["data-testid"], textOf(header)]).toEqual(["fleet-header", "hera 4 \u00B7 remotes 2 \u00B7 clio unreachable 2h"]);
    expect(button.props["data-testid"]).toBe("resume-all");
    expect([room.props.class, room.props.role, room.children]).toEqual(["fleet-line row-mark", "status", []]);
    expect(withId(drawn, "fleet-line")).toEqual([]);
    const search = byTestId(drawn, "fleet-search");
    expect([search.tag, search.props.type, search.props["aria-label"], search.props.value, search.props.class]).toEqual(["input", "search", "Search", "", "field"]);
    // The browser is told to keep, complete and check nothing of the words sought (W5's fix wave, X16), as the History's search and the palette's field are.
    expect([search.props.autocomplete, search.props.autocapitalize, search.props.spellcheck]).toEqual(["off", "off", false]);
    // Nor to correct it, which a phone does by a word of its own (audit 2, row 14): a host's name is no word of a dictionary.
    expect(search.props.autocorrect).toBe("off");
    (search.props.onInput as (event: unknown) => void)({ currentTarget: { value: "nix" } });
    // The sections, each under its name, in the list's order; each heading is one a script can give the focus.
    const sections = withId(drawn, "fleet-section");
    expect(sections.map((section) => [section.tag, section.props["data-section"]])).toEqual([["section", "needs"], ["section", "conductors"], ["section", "topics"],
      ["tbody", "host:hera"], ["tbody", "host:andoria-08"], ["tbody", "host:clio"]]);
    const titles = withId(drawn, "fleet-section-title");
    expect(titles.map((title) => [title.tag, title.props.tabindex, textOf(title)])).toEqual([["h2", -1, "Needs you 2"], ["h2", -1, "Stewards and conductors"],
      ["h2", -1, "Topics"], ["h2", -1, "Sessions \u00B7 hera"], ["h2", -1, "Sessions \u00B7 andoria-08"], ["h2", -1, "Sessions \u00B7 clio"]]);
    // A host's line stands under its heading where it has one.
    expect(withId(drawn, "host-line").map(textOf)).toEqual(["2 archived", "unreachable since 12:14"]);
    expect(withId(drawn, "topics-cut")).toEqual([]);
    // The rows: every session once but those under two headings, in the table's order.
    expect(withId(drawn, "session-row").map((row) => row.props["data-session"])).toEqual([IDS.steward, IDS.ares, IDS.positron, IDS.andoria, IDS.clio]);
    expect(withId(drawn, "conductor-row").map((row) => row.props["data-conductor"])).toEqual(["director", "nix-steward"]);
    expect(withId(drawn, "topic-row").map((row) => row.props["data-topic"])).toEqual(["fleet", "nix-config"]);
    // The list holds no control that starts a write (the ruling E17): no Digest on a steward's row.
    expect(withId(drawn, "conductor-digest")).toEqual([]);
  });

  it("theOneLineUnderTheHeaderIsDrawnInItsRoomAndTheSearchShowsItsWords", async () => {
    const { model, screen } = await fleetOf();
    model.forget();
    const asked: Asked = { done: [] };
    const drawn = list(screen({ state: "backoff" }), asked, null, "nix");
    const [fleet] = drawn as [El];
    const [header, under] = fleet.children as [El, El], [room] = under.children as [El];
    expect([textOf(header), header.props.class]).toEqual(["", "fleet-header row-mark"]);
    expect((room.children as El[]).map((el) => [el.props["data-testid"], textOf(el)])).toEqual([["fleet-line", "Nothing to show while hera is unreachable"]]);
    expect(withId(drawn, "fleet-section")).toEqual([]);
    expect(all(drawn, (el) => el.tag === "table")).toEqual([]);
    const search = byTestId(drawn, "fleet-search");
    expect(search.props.value).toBe("nix");
    (search.props.onInput as (event: unknown) => void)({ currentTarget: { value: "nix-c" } });
    expect(asked.done).toEqual(["query:nix-c"]);
    // After an idle purge the room holds the line of that.
    expect(textOf(byTestId(list(screen({ idle: true })), "fleet-line"))).toBe("Hidden while this page is idle");
  });

  it("aSessionsRowDrawsEachPartAsCoreMadeIt", async () => {
    const { screen } = await fleetOf("fleet-full", [IDS.steward, IDS.ares, IDS.positron, IDS.andoria, IDS.clio]);
    const asked: Asked = { done: [] };
    const drawn = list(screen(), asked);
    const ares = sessionRow(drawn, IDS.ares);
    expect([ares.tag, ares.props["data-status"], ares.props["data-grey"], ares.props["data-positron"], ares.props["data-selected"], ares.props["data-row"]])
      .toEqual(["tr", "needs_you", undefined, undefined, undefined, "session:" + IDS.ares]);
    expect([part(ares, "session-word"), part(ares, "session-title"), part(ares, "session-reason"), part(ares, "session-host"), part(ares, "session-age"),
      part(ares, "session-mark"), part(ares, "session-as-of"), part(ares, "session-last-as-of")])
      .toEqual(["Needs you", "ares-pipeline", "1 waiting on you", "hera", "11m", null, null, null]);
    expect(part(ares, "session-last")).toBe('said 14:08 "I compared the two migration files. File (1) only renames columns; file (2) also rewrites the archive index."');
    // The word is the look's tag with its dot, which says nothing to a reader of the page.
    const word = byTestId([ares], "session-word");
    expect([word.tag, word.props.class, word.props["data-dot"], (word.children[0] as El).props]).toEqual(["span", "tag", "waiting", { "class": "tag-dot", "aria-hidden": "true" }]);
    // The age is the look's time, with the wire time it counts from.
    const age = byTestId([ares], "session-age");
    expect([age.tag, age.props.datetime]).toEqual(["time", "2026-11-07T22:08:10.000Z"]);
    // The row's control carries the row as a reader of the page hears it, and the row element none.
    const open = byTestId([ares], "row-open");
    expect([open.tag, open.props.type, open.props["aria-current"], ares.props["aria-label"]]).toEqual(["button", "button", undefined, undefined]);
    expect(open.props["aria-label"]).toBe(screen().sections.flatMap((section) => (section.type === "needs" ? section.rows : []))[1]!.accessibilityLabel);
    expect(String(open.props["aria-label"])).toContain("Needs you, ares-pipeline, on hera");
    press(open);
    expect(asked.done).toEqual(["open:" + JSON.stringify({ type: "session", id: IDS.ares })]);
    // A role's mark, a Positron session's own mark, and what a session does.
    expect(part(sessionRow(drawn, IDS.steward), "session-mark")).toBe("steward");
    const positron = sessionRow(drawn, IDS.positron);
    expect([positron.props["data-positron"], byTestId([positron], "session-word").props["data-dot"], part(positron, "session-title")]).toEqual(["true", "working", "positron-eval-harness"]);
    expect(part(sessionRow(drawn, IDS.andoria), "session-last")).toBe("doing: workflow ledger-check 3/5 \u00B7 6m12s");
    // A session of an unreachable host is grey with its row's one `as of`, its last line with it.
    const clio = sessionRow(drawn, IDS.clio);
    expect([clio.props["data-grey"], part(clio, "session-as-of"), byTestId([clio], "session-last").props["data-grey"], part(clio, "session-last-as-of")])
      .toEqual(["true", "as of 12:13", "true", null]);
    // Each part is text and nothing else: no element of the row holds an address or a picture.
    expect(all(drawn, (el) => el.tag === "a" || el.tag === "img" || el.props.href !== undefined)).toEqual([]);
  });

  // John's word of 2026-12-06: "show a goal's Blocked or Paused state on the Fleet screen's rows too." Where the goal decides how the session
  // reads, the row bears a mark that says whose word it is, `Goal blocked`, the look's tag in the goal's tone, the last part of the name's line; the status's own word stands
  // in its cell as it stood. The mark is the row's words, in the row's one control, whose name says it; and it is no control itself.
  it("aRowBearsItsGoalsMarkAfterItsNameAndKeepsItsStatussWord", async () => {
    const { screen } = await fleetOf("fleet-full", [IDS.positron]);
    const [hera] = screen().sections.flatMap((section) => (section.type === "host" ? [section] : []));
    const row: FleetRow = hera!.rows[0]!;
    const drawnOf = (more: Partial<FleetRow>): El => (expand(SessionRow({ row: { ...row, ...more }, selected: false, timeZone: LA, onOpen: () => undefined })) as [El])[0];
    const plain = drawnOf({}), name = (of: El): El => all([of], (el) => el.props.class === "fleet-name")[0]!;
    expect([row.goalMark, withId(plain, "session-goal"), (name(plain).children as El[]).map((child) => child.props["data-testid"])]).toEqual([null, [], ["session-title"]]);
    const blocked = drawnOf({ goalMark: { state: "blocked", word: "Goal blocked", tone: "danger" }, roleMark: "steward", accessibilityLabel: "Needs you, Goal blocked, ares-pipeline" });
    const mark = byTestId([blocked], "session-goal");
    expect([mark.tag, mark.props.class, mark.props["data-tone"], mark.props["data-goal"], textOf(mark)]).toEqual(["span", "tag fleet-goal", "danger", "blocked", "Goal blocked"]);
    // The last part of the name's line, after the title and the role's mark: what stood before it stands where it stood.
    expect((name(blocked).children as El[]).map((child) => child.props["data-testid"])).toEqual(["session-title", "session-mark", "session-goal"]);
    // The status's word is in its own cell, as on the row with no mark; and every other part of the row is the same.
    expect([part(blocked, "session-word"), part(plain, "session-word"), blocked.props["data-status"]]).toEqual([row.word, row.word, row.status]);
    expect((blocked.children as El[]).map((cell) => cell.props.class)).toEqual((plain.children as El[]).map((cell) => cell.props.class));
    const waits = byTestId([drawnOf({ goalMark: { state: "budget_limited", word: "Goal over budget", tone: "attention" } })], "session-goal");
    expect([waits.props["data-tone"], waits.props["data-goal"], textOf(waits)]).toEqual(["attention", "budget_limited", "Goal over budget"]);
    // The mark stands inside the row's one control, whose name says it, and takes no press of its own.
    const control = byTestId([blocked], "row-open");
    expect([all([control], (el) => el === mark).length, control.props["aria-label"]]).toEqual([1, "Needs you, Goal blocked, ares-pipeline"]);
    expect(all([blocked], (el) => el.tag === "button").length).toBe(1);
    expect(["tabindex" in mark.props, "role" in mark.props, Object.keys(mark.props).some((prop) => /^on[A-Z]/.test(prop))]).toEqual([false, false, false]);
    // The sheet: the mark keeps its width and its one line, as a role's mark keeps its width, and the name gives way; and its margins take it out
    // of the line's height, which it would else make a pixel taller, moving every row under it (the browser's measure is e2e/fleet-goal.spec.ts).
    expect(readText("src/styles/side.css")).toContain(".fleet-name > .fleet-goal {\n  flex: none;\n  white-space: nowrap;\n  margin-block: calc(-1 * var(--s-1));\n}");
  });

  it("aLastLineThatIsGreyByItsOwnReadSaysWhenUnderIt", async () => {
    const { screen } = await fleetOf("fleet-full", [IDS.positron]);
    const [hera] = screen().sections.flatMap((section) => (section.type === "host" ? [section] : []));
    const row: FleetRow = { ...hera!.rows[0]!, lastGrey: true, lastAsOf: "as of 14:13" };
    const [drawn] = expand(SessionRow({ row, selected: false, timeZone: LA, onOpen: () => undefined })) as [El];
    expect([drawn.props["data-grey"], byTestId([drawn], "session-last").props["data-grey"], part(drawn, "session-last-as-of"), part(drawn, "session-as-of")])
      .toEqual([undefined, "true", "as of 14:13", null]);
    // A session whose listing gives no activity has no age, and one that has said nothing no last line.
    const [bare] = expand(SessionRow({ row: { ...row, age: null, lastActivityAt: null, last: null, lastGrey: false, lastAsOf: null }, selected: false, timeZone: LA,
      onOpen: () => undefined })) as [El];
    expect([part(bare, "session-age"), part(bare, "session-last"), part(bare, "session-last-as-of")]).toEqual([null, null, null]);
    // The room of the last line is the row's with the line and without it, so that a line that comes with the on-screen read, or changes, moves no
    // row under it (John's word of 2026-12-02); the sheet gives it two lines of the row's type, at which a line is cut (sheets.test.ts).
    const rooms = (row: El): El[] => all([row], (el) => el.props.class === "fleet-last-room");
    expect([rooms(drawn).length, rooms(bare).length, rooms(bare)[0]?.children, (rooms(drawn)[0]?.children as El[]).map((child) => child.props["data-testid"])])
      .toEqual([1, 1, [], ["session-last"]]);
  });

  it("aStatusThisBuildDoesNotKnowDrawsNoTagAndItsReasonAlone", async () => {
    const { screen } = await fleetOf("fleet-every-word");
    const drawn = list(screen());
    const unknown = all(drawn, (el) => el.props["data-testid"] === "session-row" && el.props["data-status"] === "napping");
    expect(unknown).toHaveLength(1);
    expect([part(unknown[0]!, "session-word"), part(unknown[0]!, "session-reason"), part(unknown[0]!, "session-title")]).toEqual([null, "napping until 15:00", "w-new"]);
    expect(all(unknown, (el) => String(el.props.class).split(" ").includes("tag"))).toEqual([]);
    // Each of the nine words has its tag and the dot core gives it.
    const dots = withId(drawn, "session-word").map((word) => [textOf(word), word.props["data-dot"]]);
    expect(dots).toEqual([["Needs you", "waiting"], ["Error", "error"], ["Limited", "waiting"], ["Paused", "idle"], ["Stale", "waiting"], ["Working", "working"],
      ["Idle", "idle"], ["Idle", "idle"], ["Unreachable", "waiting"]]);
    // The channels' read was cut: the Topics section stands with no topic's row, and says so.
    expect(withId(drawn, "topic-row")).toEqual([]);
    expect(withId(drawn, "topics-cut").map(textOf)).toEqual(["Topics cut at 8 KB"]);
  });

  it("anOldSnapshotGreysEveryRowAndEachSaysWhen", async () => {
    const { screen } = await fleetOf();
    const drawn = list(screen({ nowMs: T0 + 90_001, state: "backoff" }));
    expect(byTestId(drawn, "fleet").props["data-old"]).toBe("true");
    expect(textOf(byTestId(drawn, "fleet-header"))).toBe("as of 14:20 \u00B7 hera 4 \u00B7 remotes 2 \u00B7 clio unreachable 2h");
    for (const id of ["session-row", "conductor-row", "topic-row"])
      expect(withId(drawn, id).map((row) => row.props["data-grey"]), id).toEqual(withId(drawn, id).map(() => "true"));
    // Grey is never a colour alone: each grey row reads what it is as of.
    expect(withId(drawn, "session-as-of").map(textOf)).toEqual(["as of 14:20", "as of 14:20", "as of 14:20", "as of 14:19", "as of 12:13"]);
    expect(withId(drawn, "conductor-as-of").map(textOf)).toEqual(["as of 14:19", "as of 14:20"]);
    expect(withId(drawn, "topic-as-of").map(textOf)).toEqual(["as of 14:19", "as of 14:19"]);
  });

  it("theTableSortsByItsThreeHeadsWhereItOffersThem", async () => {
    const { screen } = await fleetOf();
    const asked: Asked = { done: [] };
    const wide = list(screen(), asked);
    const heads = all(wide, (el) => el.tag === "th" && el.props.scope === "col");
    expect(heads.map((head) => [textOf(head), head.props["aria-sort"]])).toEqual([["Status", "none"], ["Sessions", undefined], ["Host", "ascending"], ["Last activity", "none"]]);
    const buttons = ["sort-status", "sort-host", "sort-activity"].map((id) => byTestId(wide, id));
    expect(buttons.map((button) => [button.tag, textOf(button)])).toEqual([["button", "Status"], ["button", "Host"], ["button", "Last activity"]]);
    // Each sorting button stands in its own head.
    for (const head of heads.filter((one) => one.props["aria-sort"] !== undefined)) expect(all([head], (el) => el.tag === "button")).toHaveLength(1);
    for (const button of buttons) press(button);
    expect(asked.done).toEqual(["sort:status", "sort:host", "sort:lastActivity"]);
    // Under another order the sessions under the hosts are one run, and the head sorted by says which way.
    const byActivity = list(screen({ sort: "lastActivity" }));
    expect(byTestId(byActivity, "fleet").props["data-sort"]).toBe("lastActivity");
    expect(all(byActivity, (el) => el.tag === "th" && el.props.scope === "col").map((head) => head.props["aria-sort"])).toEqual(["none", undefined, "none", "descending"]);
    expect(withId(byActivity, "fleet-section").map((section) => section.props["data-section"])).toEqual(["needs", "conductors", "topics", "run"]);
    expect(all(byActivity, (el) => el.tag === "tbody" && el.props["data-section"] === "run").flatMap((run) => withId(run, "session-row")).map((row) => row.props["data-session"]))
      .toEqual([IDS.positron, IDS.andoria, IDS.clio]);
    // In the sample that is the hosts' own order too, so a run left unsorted would read the same. With the
    // sample's orders set apart (activityApart) the run is drawn by last activity, and by host the hosts' order stands.
    const apart = await fleetOf("fleet-full", [], activityApart);
    const hosted = (drawn: El[]): unknown[] => all(drawn, (el) => el.tag === "tbody" && String(el.props["data-section"]).startsWith("host:"))
      .flatMap((host) => withId(host, "session-row")).map((row) => row.props["data-session"]);
    expect(all(list(apart.screen({ sort: "lastActivity" })), (el) => el.tag === "tbody" && el.props["data-section"] === "run").flatMap((run) => withId(run, "session-row"))
      .map((row) => row.props["data-session"])).toEqual([IDS.andoria, IDS.positron, IDS.clio]);
    expect(hosted(list(apart.screen()))).toEqual([IDS.positron, IDS.andoria, IDS.clio]);
    expect(hosted(list(apart.screen({ sort: "lastActivity" })))).toEqual([]);
    expect(list(screen({ sort: "status" })).flatMap((el) => all([el], (one) => one.tag === "th" && one.props.scope === "col")).map((head) => head.props["aria-sort"]))
      .toEqual(["ascending", undefined, "none", "none"]);
    // In one column the table offers no sort: no head is drawn, and the order is by host.
    const phone = list(screen({ sort: "status", layout: "one" }));
    expect([all(phone, (el) => el.tag === "thead"), byTestId(phone, "fleet").props["data-sort"]]).toEqual([[], "host"]);
    expect(withId(phone, "fleet-section").map((section) => section.props["data-section"]).slice(3)).toEqual(["host:hera", "host:andoria-08", "host:clio"]);
    // The sessions under the hosts are one table, and Needs you a table of the same rows above it.
    expect(all(wide, (el) => el.tag === "table").map((table) => table.props.class)).toEqual(["table fleet-table", "table fleet-table", "table fleet-table", "table fleet-table"]);
  });

  it("aStoppedGroupIsAButtonThatSaysWhetherItIsOpen", async () => {
    const { screen } = await fleetOf("fleet-every-word");
    const asked: Asked = { done: [] };
    const closed = list(screen(), asked);
    const group = byTestId(closed, "stopped-group");
    expect([group.tag, textOf(group), group.props["aria-expanded"], group.props["data-host"]]).toEqual(["button", "Stopped 2 \u203A", "false", "hera"]);
    expect(all(closed, (el) => el.props["data-status"] === "stopped")).toEqual([]);
    press(group);
    expect(asked.done).toEqual(["group:hera"]);
    const open = list(screen({ openGroups: new Set(["hera"]) }));
    expect(byTestId(open, "stopped-group").props["aria-expanded"]).toBe("true");
    const hera = all(open, (el) => el.tag === "tbody" && el.props["data-section"] === "host:hera")[0]!;
    // The group's rows stand after its button, in their host's own section.
    const after = (hera.children as El[]).slice((hera.children as El[]).findIndex((row) => withId(row, "stopped-group").length > 0) + 1);
    expect(after.map((row) => [row.props["data-testid"], part(row, "session-title"), part(row, "session-reason")])).toEqual([
      ["session-row", "w-stopped", "stopped"], ["session-row", "w-queued", "queued; starts when its group has room"]]);
    // A host with no stopped session has no group.
    expect(withId(list((await fleetOf()).screen()), "stopped-group")).toEqual([]);
  });

  it("aConductorsAndATopicsRowDrawTheirPartsAndOpenWhatTheyName", async () => {
    const { screen } = await fleetOf();
    const asked: Asked = { done: [] };
    const drawn = list(screen(), asked);
    const [director, steward] = withId(drawn, "conductor-row") as [El, El];
    expect([director.tag, director.props["data-grey"], director.props["data-row"], steward.props["data-row"]]).toEqual(["tr", undefined, "session:" + IDS.director,
      "steward:nix-steward"]);
    expect(["conductor-name", "conductor-topic", "conductor-word", "conductor-reason", "conductor-line", "conductor-as-of"].map((id) => part(director, id)))
      .toEqual(["director", null, "Idle", "at its prompt", "running", null]);
    expect(["conductor-name", "conductor-topic", "conductor-word", "conductor-reason", "conductor-line", "conductor-as-of"].map((id) => part(steward, id)))
      .toEqual(["nix-steward", "+nix-config", "Needs you", "1 waiting on you", "tick 15 \u00B7 open 6 \u00B7 active 2 \u00B7 last post 19m ago", null]);
    expect([byTestId([director], "conductor-word").props["data-dot"], byTestId([steward], "conductor-word").props["data-dot"]]).toEqual(["idle", "waiting"]);
    const conductors = screen().sections.flatMap((section) => (section.type === "conductors" ? section.rows : []));
    expect(byTestId([steward], "row-open").props["aria-label"]).toBe(conductors[1]!.row.accessibilityLabel);
    press(byTestId([director], "row-open"));
    press(byTestId([steward], "row-open"));
    const [fleet, nix] = withId(drawn, "topic-row") as [El, El];
    expect([fleet.tag, fleet.props["data-grey"], nix.props["data-row"]]).toEqual(["tr", undefined, "topic:nix-config"]);
    expect(["topic-name", "topic-line", "topic-as-of"].map((id) => part(nix, id))).toEqual(["+nix-config", "12 posts in 7 days \u00B7 last 18:48Z \u00B7 3 members", null]);
    press(byTestId([nix], "row-open"));
    expect(asked.done).toEqual(["open:" + JSON.stringify({ type: "session", id: IDS.director }), "open:" + JSON.stringify({ type: "steward", name: "nix-steward" }),
      "open:" + JSON.stringify({ type: "topic", channel: "nix-config" })]);
    // A conductor whose row opens nothing is no control: its parts are drawn, and nothing in the row can be pressed.
    const [idle] = expand(ConductorRow({ row: { ...conductors[0]!.row, word: null, dot: null, reason: null, line: "not running" }, target: null, selected: false,
      onOpen: () => undefined })) as [El];
    expect([all([idle], (el) => el.tag === "button"), idle.props["data-row"], part(idle, "conductor-name"), part(idle, "conductor-word"), part(idle, "conductor-reason"),
      part(idle, "conductor-line")]).toEqual([[], undefined, "director", null, null, "not running"]);
  });

  it("theSelectedRowSaysSoInItsAttributeAndOnItsControl", async () => {
    const { screen } = await fleetOf();
    const marked = (drawn: El[]): (string | undefined)[] => all(drawn, (el) => el.props["data-selected"] === "true").map((row) => row.props["data-row"] as string | undefined);
    expect(marked(list(screen()))).toEqual([]);
    for (const target of [{ type: "session", id: IDS.andoria }, { type: "steward", name: "nix-steward" }, { type: "topic", channel: "fleet" }] as const) {
      const drawn = list(screen(), { done: [] }, target);
      const rows = all(drawn, (el) => el.props["data-selected"] === "true");
      expect(rows, target.type).toHaveLength(1);
      expect(byTestId(rows, "row-open").props["aria-current"], target.type).toBe("true");
      expect(all(drawn, (el) => el.props["aria-current"] !== undefined), target.type).toHaveLength(1);
    }
    // The steward's session under Needs you is another row than the steward's own.
    expect(marked(list(screen(), { done: [] }, { type: "session", id: IDS.steward }))).toEqual(["session:" + IDS.steward]);
  });

  // The rows' wait (J117, J139; core's ListTurn; the README's "One pane over
  // both columns"): while the list says that its rows wait their settle time,
  // the list's pane having just turned between its two boxes, each row's
  // open control but the selected row's is as the look's button is while it
  // waits: disabled, so that a press gives no click and opens nothing,
  // saying that it is busy, and bearing the mark by which the sheet draws it
  // as ready and the page's root says of a press that it was not taken. The
  // selected row's control is as ever, and opens what it names. With no wait
  // no control bears the mark or is disabled, and each opens.
  it("whileTheRowsWaitEachOpenControlButTheSelectedRowsTakesNoPressAndSaysSo", async () => {
    const { screen } = await fleetOf();
    const selected: FleetRowTarget = { type: "session", id: IDS.andoria };
    const controls = (drawn: El[]): El[] => all(drawn, (el) => el.props["data-testid"] === "row-open");
    const asked: Asked = { done: [] };
    const waiting = controls(list(screen(), asked, selected, "", true));
    expect(waiting.length, "the rows' open controls").toBeGreaterThan(5);
    const owns = waiting.filter((control) => control.props["aria-current"] === "true"), others = waiting.filter((control) => control.props["aria-current"] !== "true");
    expect(owns).toHaveLength(1);
    const [own] = owns;
    expect([own!.props["data-settling"], own!.props.disabled, own!.props["aria-busy"], typeof own!.props.onClick]).toEqual([undefined, undefined, undefined, "function"]);
    for (const control of others) expect([control.props["data-settling"], control.props.disabled, control.props["aria-busy"], control.tag], String(control.props["aria-label"])).toEqual(["true", true, "true", "button"]);
    // A session's row, a conductor's and a topic's are all among those that wait.
    const kinds = new Set(all(list(screen(), asked, selected, "", true), (el) => typeof el.props["data-row"] === "string"
      && all([el], (inner) => inner.props["data-settling"] === "true").length === 1).map((row) => String(row.props["data-row"]).split(":")[0]));
    expect([...kinds].sort()).toEqual(["session", "steward", "topic"]);
    (own!.props.onClick as () => void)();
    expect(asked.done).toEqual(["open:" + JSON.stringify(selected)]);
    // With no wait: no mark, and every control opens what it names.
    for (const drawn of [list(screen(), { done: [] }, selected), list(screen(), { done: [] }, selected, "", false)])
      expect(controls(drawn).map((control) => [control.props["data-settling"], control.props.disabled, control.props["aria-busy"], typeof control.props.onClick]))
        .toEqual(controls(drawn).map(() => [undefined, undefined, undefined, "function"]));
  });

  // X7 of W4's fix wave (S10; Q4 of W2's screens): a row that takes the
  // focus takes the selection. The list's root hears a focus that comes into
  // it from any of its controls and hands the event to the screen, which
  // finds the row by the name the row says of itself: every row the keys
  // move over is drawn under that name, with the control that takes the
  // focus in it. The search and the sort heads stand in no row.
  it("theListsRootHandsTheScreenAFocusThatComesIntoItAndEveryKeyedRowSaysItsName", async () => {
    const { screen } = await fleetOf();
    const asked: Asked = { done: [] }, made = screen({ sort: "status" });
    for (const one of [screen(), made]) {
      const [fleet] = list(one, asked) as [El];
      (fleet.props.onFocusIn as (event: unknown) => void)({ target: "a control" });
      expect(asked.done.splice(0)).toEqual(["focus:a control"]);
      const rows = all([fleet], (el) => el.tag === "tr" && el.props["data-row"] !== undefined);
      expect(new Set(rows.map((row) => row.props["data-row"]))).toEqual(new Set(one.keyRows.map(shownKey)));
      for (const row of rows) expect(all([row], (el) => el.tag === "button"), String(row.props["data-row"])).toHaveLength(1);
      // Neither the search nor a sort head stands in a row.
      const inARow = all(rows, (el) => el.props["data-testid"] === "fleet-search" || String(el.props["data-testid"]).startsWith("sort-"));
      expect(inARow).toEqual([]);
    }
  });
});

describe("the sidebar's entries under Fleet (S11)", () => {
  it("theFourEntriesAreButtonsUnderTheirOwnNames", () => {
    const drawn = expand(FleetNav()) as El[];
    const entries = ["fleet-nav-needs", "fleet-nav-conductors", "fleet-nav-topics", "fleet-nav-hosts"].map((id) => byTestId(drawn, id));
    expect(entries.map((entry) => [entry.tag, textOf(entry)])).toEqual([["button", "Needs you"], ["button", "Stewards and conductors"], ["button", "Topics"], ["button", "Hosts"]]);
    expect(all(drawn, (el) => el.tag === "button")).toHaveLength(4);
    // The one navigation is the roots': these are no anchors and no second `nav`.
    expect(all(drawn, (el) => el.tag === "a" || el.tag === "nav")).toEqual([]);
  });
});

describe("where the frame places the Fleet (section 8; the ruling E28)", () => {
  const clock = new TestClock();
  const notices = new NoticeBoard({ setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
  const line = h("div", { "data-testid": "freshness" }), strip = h("div", { "data-testid": "strip" });
  const fleet = h("div", { "data-testid": "fleet" }), fleetNav = h("ul", { "data-testid": "fleet-nav" });
  const handed: unknown[] = [];
  const side = (pinned: unknown): unknown => {
    handed.push(pinned);
    return h("div", { "data-testid": "side-screen" }, pinned as never);
  };
  const frame = (layout: Layout, route: Route, more: object = {}): El[] => expand(Frame({ notices, layout, route, freshness: line, strip, fleet, fleetNav, ...more })) as El[];
  // The test ids of what a pane's scroller holds.
  const scrolled = (pane: El): unknown[] => (all([pane], (el) => String(el.props.class).split(" ").includes("scroll"))[0]!.children as El[]).map((el) => el.props["data-testid"]);

  it("onTheFleetsRouteTheListIsInTheListsScrollerAndTheEntriesInTheSidebars", () => {
    const three = frame("three", { name: "fleet" });
    expect(three.map((pane) => [pane.props["data-testid"], scrolled(pane)])).toEqual([["sidebar", ["fleet-nav"]], ["list", ["fleet"]], ["detail", []]]);
    const two = frame("two", { name: "fleet" });
    expect(two.map((pane) => [pane.props["data-testid"], scrolled(pane)])).toEqual([["list", ["fleet"]], ["detail", []]]);
    expect(withId(two, "fleet-nav")).toEqual([]);
    const one = frame("one", { name: "fleet" });
    expect(one.map((pane) => [pane.props["data-testid"], scrolled(pane)])).toEqual([["list", ["fleet"]]]);
    expect(withId(one, "fleet-nav")).toEqual([]);
    // On every other route nothing of the Fleet's list is drawn; and no side screen but on the stream's, where one may stand on top of the stream (below).
    for (const layout of ["one", "two", "three"] as const) {
      for (const route of [{ name: "stream" }, { name: "history" }, { name: "health" }, { name: "item", tag: "0123456789abcdef" }] as const)
        expect([withId(frame(layout, route), "fleet"), withId(frame(layout, route), "fleet-nav")], route.name + " " + layout).toEqual([[], []]);
      for (const route of [{ name: "history" }, { name: "health" }, { name: "item", tag: "0123456789abcdef" }] as const)
        expect(withId(frame(layout, route, { side }), "side-screen"), route.name + " " + layout).toEqual([]);
    }
    expect(handed).toEqual([]);
  });

  // A side screen that stands on top of the stream, as a detail opened beside
  // it does, is given the detail as on the Fleet's route; the stream stays
  // in the list beside it, and in one column the side screen has the one
  // pane. An item's route keeps the item's own screen, which draws a side
  // screen over itself.
  it("aSideScreenOnTheStreamsRouteIsGivenTheDetailAndAnItemsRouteKeepsTheItemsScreen", () => {
    const stream = h("div", { "data-testid": "stream" });
    for (const layout of ["two", "three"] as const) {
      const wide = frame(layout, { name: "stream" }, { side, stream });
      expect((byTestId(wide, "detail").children as El[]).map((el) => el.props["data-testid"]), layout).toEqual(["side-screen"]);
      expect((byTestId(wide, "side-screen").children as El[]).map((el) => el.props.class ?? el.props["data-testid"]), layout).toEqual(["foot-band"]);
      expect(scrolled(byTestId(wide, "list")), layout).toEqual(["stream"]);
    }
    const one = frame("one", { name: "stream" }, { side, stream });
    expect(one.map((pane) => [pane.props["data-testid"], (pane.children as El[]).map((el) => el.props["data-testid"])])).toEqual([["detail", ["side-screen"]]]);
    expect(withId(one, "stream")).toEqual([]);
    const item = (pinned: unknown): unknown => h("div", { "data-testid": "item-screen" }, pinned as never);
    for (const layout of ["one", "two", "three"] as const) {
      const onItem = frame(layout, { name: "item", tag: "0123456789abcdef" }, { side, item });
      expect([withId(onItem, "item-screen").length, withId(onItem, "side-screen").length], layout).toEqual([1, 0]);
    }
  });

  it("aSideScreenIsGivenTheDetailWholeAndInOneColumnTheOnePane", () => {
    for (const layout of ["two", "three"] as const) {
      const wide = frame(layout, { name: "fleet" }, { side });
      const detail = byTestId(wide, "detail");
      expect([detail.props.class, (detail.children as El[]).map((el) => el.props["data-testid"])], layout).toEqual(["col col--detail", ["side-screen"]]);
      // Beside the list it is handed the foot band alone to pin, which holds the notice and the strip: the list has the freshness line.
      expect((byTestId(wide, "side-screen").children as El[]).map((el) => el.props.class ?? el.props["data-testid"]), layout).toEqual(["foot-band"]);
      expect(scrolled(byTestId(wide, "list")), layout).toEqual(["fleet"]);
    }
    const one = frame("one", { name: "fleet" }, { side });
    expect(one.map((pane) => [pane.props.class, pane.props["data-testid"], (pane.children as El[]).map((el) => el.props["data-testid"])])).toEqual([
      ["col col--detail", "detail", ["side-screen"]]]);
    // In the one pane it is handed everything pinned: the freshness line's room, the part that is laid over its scroller, and the foot
    // band, which holds the notice and the strip; and the list under it is not drawn.
    expect((byTestId(one, "side-screen").children as El[]).map((el) => el.props.class ?? el.props["data-testid"])).toEqual(["freshness-room", "laid-over", "foot-band"]);
    expect(withId(one, "fleet")).toEqual([]);
    // With none handed over, the detail is the frame's own empty pane and the one pane the list.
    for (const none of [false, null, undefined] as const) {
      expect((byTestId(frame("two", { name: "fleet" }, { side: none }), "detail").children as El[]).map((el) => el.props.class ?? el.props["data-testid"]), String(none)).toEqual(["bar", "scroll", "foot-band"]);
      expect(scrolled(byTestId(frame("one", { name: "fleet" }, { side: none }), "list")), String(none)).toEqual(["fleet"]);
    }
  });

  // The inspector (S11; the fleet plan's ruling E31) is a fourth pane, after
  // the detail, from 1,100 alone; and its button stands in the bar of what
  // the detail holds. The frame draws that button in the bar of its own
  // detail pane, which on the stream's route is otherwise empty; an item's
  // screen and a side screen have the detail whole, with bars of their own.
  it("theInspectorIsTheFourthPaneFrom1100AndItsButtonStandsInTheFramesOwnDetailBar", () => {
    const stream = h("div", { "data-testid": "stream" });
    const inspector = h("aside", { "data-testid": "inspector" }), inspectorToggle = h("button", { "data-testid": "inspector-toggle" });
    const panes = (drawn: El[]): unknown[] => drawn.map((pane) => pane.props["data-testid"]);
    // What the bar of the detail pane holds: each child's class, and the test ids of what that child holds.
    const detailBar = (drawn: El[]): unknown[] => ((byTestId(drawn, "detail").children as El[])[0]!.children as El[])
      .map((el) => [el.props.class, (el.children as El[]).map((child) => child.props["data-testid"])]);
    const wide = frame("three", { name: "stream" }, { stream, inspector, inspectorToggle });
    expect(panes(wide)).toEqual(["sidebar", "list", "detail", "inspector"]);
    expect([(byTestId(wide, "detail").children as El[]).map((el) => el.props.class ?? el.props["data-testid"]), detailBar(wide)])
      .toEqual([["bar", "scroll", "foot-band"], [["bar-actions", ["inspector-toggle"]]]]);
    // The button alone, while the switch is off: the pane is not drawn, and the detail's bar still offers it.
    const off = frame("three", { name: "stream" }, { stream, inspector: false, inspectorToggle });
    expect([panes(off), detailBar(off)]).toEqual([["sidebar", "list", "detail"], [["bar-actions", ["inspector-toggle"]]]]);
    // Under 1,100 the frame places no fourth pane, whatever it is handed; and with no button handed over its detail's bar is empty, as it was.
    expect([panes(frame("two", { name: "stream" }, { stream, inspector })), withId(frame("two", { name: "stream" }, { stream, inspector }), "inspector")]).toEqual([["list", "detail"], []]);
    expect([panes(frame("one", { name: "stream" }, { stream, inspector, inspectorToggle })), withId(frame("one", { name: "stream" }, { stream, inspector, inspectorToggle }), "inspector-toggle")])
      .toEqual([["list"], []]);
    for (const none of [false, null, undefined] as const) expect(detailBar(frame("three", { name: "stream" }, { stream, inspectorToggle: none })), String(none)).toEqual([]);
    // An item's screen and a side screen on top of the stream are given the detail whole: the pane stands after them, and the frame draws no button of its own there.
    const item = (pinned: unknown): unknown => h("div", { "data-testid": "item-screen" }, pinned as never);
    const onItem = frame("three", { name: "item", tag: "0123456789abcdef" }, { stream, item, inspector, inspectorToggle });
    expect([panes(onItem), (byTestId(onItem, "detail").children as El[]).map((el) => el.props["data-testid"]), withId(onItem, "inspector-toggle")])
      .toEqual([["sidebar", "list", "detail", "inspector"], ["item-screen"], []]);
    const underSide = frame("three", { name: "stream" }, { stream, side, inspector, inspectorToggle });
    expect([panes(underSide), (byTestId(underSide, "detail").children as El[]).map((el) => el.props["data-testid"]), withId(underSide, "inspector-toggle")])
      .toEqual([["sidebar", "list", "detail", "inspector"], ["side-screen"], []]);
  });
});

// The detail of the session `id` as its screen draws it, of what core makes
// of `model` at `nowMs`, with `more` in place of its own.
function sessionDetail(model: FleetModel, id: string, nowMs: number = T0, more: Partial<SessionDetailDrawnProps> = {}): El[] {
  const what = { type: "session", id } as const, row = detailRow(model, id, nowMs, LA);
  return expand(SessionDetailDrawn({ id, title: detailHeading(what, row), row, line: shownLine(model, what), doing: detailDoing(model, id, nowMs, LA),
    response: lastResponseView(model, id, nowMs, LA), panels: [], waits: false, busy: false, hands: noHands(), pane: () => undefined, chat: () => undefined, footLine: null, timeZone: LA,
    origin: "http://127.0.0.1:7444", onBack: () => undefined, ...more })) as El[];
}

// The hands of a detail's panels, each noting what it was asked.
function noHands(done: string[] = []): PanelHands {
  return {
    answer: (id, key) => void done.push("answer:" + id + ":" + key), showNewVersion: (id) => void done.push("new:" + id), markRead: (id) => void done.push("read:" + id),
    reply: (panel) => void done.push("reply:" + panel.id), moreOptions: (panel) => void done.push("options:" + panel.id), pane: (sessionId) => void done.push("pane:" + sessionId),
    open: (id) => void done.push("open:" + id),
  };
}

// A model that has read the fleet `name` and the detail of each session of `ids`.
async function detailsOf(name: "fleet-full" | "fleet-every-word", ids: readonly string[]): Promise<FleetModel> {
  const { f, model } = await fleetFixture();
  scriptFleet(f, name);
  for (const id of ids) await model.show({ type: "session", id });
  return model;
}

// The classes of an element's children, a test id standing in where a child has no class.
const partsOf = (el: El): unknown[] => (el.children as El[]).map((child) => child.props.class ?? child.props["data-testid"]);

describe("a session's detail (S10.6)", () => {
  // The sessions of `fleet-every-word` these read: one hera cut the last response of, one whose last response is plain text, one hera read that has
  // said nothing, one hera has not read, and one of a status no build lists.
  const WORDS = { unread: "e0000001-1794100000", cut: "e0000002-1794100000", plain: "e0000003-1794100000", silent: "e0000008-1794100000", napping: "e0000009-1794100000" };

  it("theDetailIsItsBarWhatIsPinnedItsScrollerAndItsFoot", async () => {
    const model = await detailsOf("fleet-full", [IDS.andoria]);
    const done: string[] = [];
    const drawn = sessionDetail(model, IDS.andoria, T0, { pinned: h("div", { class: "strip" }), onBack: () => void done.push("back"), pane: () => void done.push("pane"),
      chat: () => void done.push("chat") });
    expect(drawn).toHaveLength(1);
    const [detail] = drawn as [El];
    expect([detail.tag, detail.props.class, detail.props["data-testid"], detail.props["data-session"], detail.props["data-positron"], detail.props["data-steward"]])
      .toEqual(["div", "side", "session-detail", IDS.andoria, undefined, undefined]);
    // The bar, what the frame pins, the one scroller, then the foot on the look's panel: the scroller is not the screen's last part.
    expect(partsOf(detail)).toEqual(["bar", "strip", "scroll side-scroll", "panel"]);
    const [bar] = detail.children as [El];
    const back = byTestId([bar], "detail-back");
    expect([bar.tag, back.tag, back.props["aria-label"], back.props.class]).toEqual(["header", "button", "Back", "btn btn--icon btn--quiet"]);
    // The heading is the session's title, one a script can give the focus.
    const title = byTestId([bar], "detail-title");
    expect([title.tag, title.props.tabindex, title.props.class, textOf(title)]).toEqual(["h1", -1, "bar-title", "ledger-semantics"]);
    press(back);
    // The foot: Pane and Chat, each a button that does its hand's work.
    const pane = byTestId(drawn, "detail-pane"), chat = byTestId(drawn, "detail-chat");
    expect([pane.tag, textOf(pane), pane.props.disabled, chat.tag, textOf(chat), chat.props.disabled, chat.props.class]).toEqual(["button", "Terminal view", undefined, "button", "Chat",
      undefined, "btn btn--primary"]);
    press(pane);
    press(chat);
    expect(done).toEqual(["back", "pane", "chat"]);
    // The screen has no field of its own: Chat leads to the chat's screen and its composer.
    expect(all(drawn, (el) => el.tag === "input" || el.tag === "textarea")).toEqual([]);
  });

  it("theHeadDrawsTheRowsPartsAsCoreMadeThemAndDoingStandsUnderItsHeading", async () => {
    const model = await detailsOf("fleet-full", [IDS.andoria, IDS.steward]);
    const drawn = sessionDetail(model, IDS.andoria);
    const head = byTestId(drawn, "detail-head"), row = detailRow(model, IDS.andoria, T0, LA)!;
    expect([head.props["data-status"], head.props["data-grey"]]).toEqual(["working", undefined]);
    expect(["detail-word", "detail-reason", "detail-host", "detail-mark", "detail-age", "detail-as-of"].map((id) => part(head, id)))
      .toEqual([row.word, row.reason, "andoria-08", null, row.age, null]);
    expect([part(head, "detail-word"), part(head, "detail-age")]).toEqual(["Working", "1m"]);
    // The word is the look's tag with the dot core gives its status, and the age the look's time with the wire time it counts from.
    const word = byTestId([head], "detail-word"), age = byTestId([head], "detail-age");
    expect([word.props.class, word.props["data-dot"], age.tag, age.props.datetime]).toEqual(["tag", "working", "time", row.lastActivityAt]);
    // Doing: hera's line as the detail's read served it, under its heading; it is no line of the head.
    const doing = byTestId(drawn, "detail-doing");
    expect([textOf(doing), doing.props["data-grey"], doing.props.class, withId(drawn, "detail-doing-as-of")]).toEqual(["workflow ledger-check 3/5 \u00B7 6m12s", undefined, undefined, []]);
    expect(all(drawn, (el) => el.tag === "h2").map(textOf)).toEqual(["Doing", "Last response 13:39"]);
    expect(withId(drawn, "detail-line")).toEqual([]);
    // A role's mark stands in the head of a session that has one.
    expect(part(byTestId(sessionDetail(model, IDS.steward), "detail-head"), "detail-mark")).toBe("steward");
  });

  // John's word of 2026-12-06: a session's goal in its detail, one line under the word and the reason: `Goal: `, the state's word in the look's
  // tag, in the state's tone where it has one, and since when as the look's time. For every state the wire may send, and one this build does
  // not know as sent; and nothing where the session has no goal. Words alone: no part of it is a control.
  it("theHeadSaysTheSessionsGoalUnderItsStatusAndNothingWhereItHasNone", async () => {
    const model = await detailsOf("fleet-full", [IDS.andoria]);
    const row = detailRow(model, IDS.andoria, T0, LA)!;
    const SINCE = "2026-11-07T21:02:00.000Z";
    const headOf = (line: FleetRow["goalLine"]): El => byTestId(sessionDetail(model, IDS.andoria, T0, { row: { ...row, goalLine: line } }), "detail-head");
    // No goal: the head as it always was.
    expect([row.goalLine, withId(headOf(null), "detail-goal"), partsOf(headOf(null))]).toEqual([null, [], ["side-status", "side-marks row-mark"]]);
    const blocked = headOf({ state: "blocked", word: "Blocked", tone: "danger", since: SINCE, sinceText: "since 13:02", wait: null });
    expect(partsOf(blocked)).toEqual(["side-status", "side-goal row-mark", "side-marks row-mark"]);
    const goal = byTestId([blocked], "detail-goal"), word = byTestId([blocked], "detail-goal-word"), since = byTestId([blocked], "detail-goal-since");
    expect([goal.tag, goal.props["data-goal"], textOf(goal)]).toEqual(["p", "blocked", "Goal: Blocked since 13:02"]);
    expect([word.tag, word.props.class, word.props["data-tone"], textOf(word)]).toEqual(["span", "tag", "danger", "Blocked"]);
    expect([since.tag, since.props.datetime, since.props.title, textOf(since)]).toEqual(["time", SINCE, "Saturday 7 November 2026, 13:02:00", " since 13:02"]);
    // Each state by its word and its tone; a state with no tone is a tag of none.
    const drawn = (state: string, wordOf: string, tone: "danger" | "attention" | null): unknown[] => {
      const head = headOf({ state, word: wordOf, tone, since: null, sinceText: null, wait: null });
      return [textOf(byTestId([head], "detail-goal")), byTestId([head], "detail-goal-word").props["data-tone"], withId(head, "detail-goal-since").length];
    };
    expect([drawn("active", "Active", null), drawn("paused", "Paused", "attention"), drawn("budget_limited", "Budget limited", "attention"), drawn("complete", "Complete", null),
      drawn("something-new", "something-new", null)]).toEqual([["Goal: Active", undefined, 0], ["Goal: Paused", "attention", 0], ["Goal: Budget limited", "attention", 0],
      ["Goal: Complete", undefined, 0], ["Goal: something-new", undefined, 0]]);
    expect(all([goal], (el) => ["button", "a", "input"].includes(el.tag) || "tabindex" in el.props || Object.keys(el.props).some((name) => /^on[A-Z]/.test(name)))).toEqual([]);
    // CC-153: of an active goal with a wait scheduled the line says the wait in since when's place, as the look's time of its `until`; the comma
    // that joins it to the word is the text's alone, for a reader's software and a copy of the line, and is not drawn.
    const UNTIL = "2026-11-07T23:00:00.000Z";
    const waiting = headOf({ state: "active", word: "Active", tone: "attention", since: null, sinceText: null, wait: { until: UNTIL, text: "waiting until 15:00" } });
    const line = byTestId([waiting], "detail-goal"), wait = byTestId([waiting], "detail-goal-wait");
    expect([textOf(line), byTestId([waiting], "detail-goal-word").props["data-tone"], withId(waiting, "detail-goal-since")]).toEqual(["Goal: Active, waiting until 15:00", "attention", []]);
    expect([wait.tag, wait.props.datetime, wait.props.title, textOf(wait)]).toEqual(["time", UNTIL, "Saturday 7 November 2026, 15:00:00", " waiting until 15:00"]);
    expect(all([line], (el) => el.props.class === "vh").map((el) => textOf(el))).toEqual([","]);
    const ended = headOf({ state: "active", word: "Active", tone: "attention", since: null, sinceText: null, wait: { until: UNTIL, text: "wait ended 15:00" } });
    expect(textOf(byTestId([ended], "detail-goal"))).toBe("Goal: Active, wait ended 15:00");
    // And a line that says since when has no comma and no wait.
    expect([all([goal], (el) => el.props.class === "vh"), withId(blocked, "detail-goal-wait")]).toEqual([[], []]);
  });

  it("aGreyDetailSaysWhenInItsHeadUnderDoingAndOverItsLastResponse", async () => {
    const model = await detailsOf("fleet-full", [IDS.andoria]);
    const old = sessionDetail(model, IDS.andoria, T0 + 90_001);
    const head = byTestId(old, "detail-head");
    expect([head.props["data-grey"], part(head, "detail-as-of")]).toEqual(["true", "as of 14:19"]);
    expect(all([head], (el) => String(el.props.class).split(" ").includes("row-host"))).toHaveLength(1);
    const doing = byTestId(old, "detail-doing");
    expect([doing.props["data-grey"], doing.props.class]).toEqual(["true", "row-host"]);
    // Grey is never a colour alone: the last response says what it is as of, over its text.
    const response = byTestId(old, "last-response");
    expect([response.props["data-grey"], response.props.class, withId(old, "last-response-as-of").map(textOf)]).toEqual(["true", "item-context row-host", ["as of 14:20"]]);
    // A doing line that is grey by its own reply says when over it.
    const drawn = sessionDetail(model, IDS.andoria, T0, { doing: { text: "agent: read the menu", grey: true, asOf: "as of 14:18" } });
    expect([part(drawn[0]!, "detail-doing-as-of"), part(drawn[0]!, "detail-doing")]).toEqual(["as of 14:18", "agent: read the menu"]);
  });

  it("aSessionTheFleetHasNotListedDrawsNoHeadItsLineAndNeitherControlOfItsFoot", async () => {
    const model = await detailsOf("fleet-full", [IDS.ares]);
    // Listed, the foot has no line; core says which line stands there otherwise (footLine), and for no screen but a session's or a steward's.
    expect([footLine(model, { type: "session", id: IDS.ares }), footLine(model, { type: "session", id: "0000dead-1790000000" }), footLine(model, { type: "steward", name: "no-such-steward" }),
      footLine(model, { type: "fleet" }), footLine(model, { type: "topic", channel: "fleet" })]).toEqual([null, "hera no longer lists it.", "hera no longer lists it.", null, null]);
    model.forget();
    expect([footLine(model, { type: "session", id: IDS.ares }), footLine(model, { type: "steward", name: "nix-steward" })]).toEqual(["Waiting for hera to list it.", "Waiting for hera to list it."]);
    // After a purge nothing of the session is held: the heading names none, and neither Pane nor Chat is drawn until the fleet lists it again.
    const drawn = sessionDetail(model, IDS.ares, T0, { line: "Session not listed.", pane: null, chat: null, footLine: footLine(model, { type: "session", id: IDS.ares }) });
    expect([textOf(byTestId(drawn, "detail-title")), withId(drawn, "detail-head"), withId(drawn, "detail-doing"), withId(drawn, "last-response")])
      .toEqual(["Positron item", [], [], []]);
    const line = byTestId(drawn, "detail-line");
    expect([line.tag, line.props.role, textOf(line)]).toEqual(["p", "status", "Session not listed."]);
    expect([withId(drawn, "detail-pane"), withId(drawn, "detail-chat"), textOf(byTestId(drawn, "detail-foot-reason"))]).toEqual([[], [], "Waiting for hera to list it."]);
    expect(all(drawn, (el) => el.tag === "h2")).toEqual([]);
  });

  // The fix wave's X2: the foot stands where the Fleet's lowest rows stood a
  // frame before, so Pane and Chat are drawn busy, and take nothing, while
  // the detail's controls wait or a write or an opening of the detail's is
  // under way; and each press is handed on with its event, whose count core
  // judges.
  it("theFootIsDrawnBusyWhileTheDetailWaitsOrAWriteOfItsIsUnderWay", async () => {
    const model = await detailsOf("fleet-full", [IDS.andoria]);
    const foot = (drawn: El[]): unknown[] => ["detail-pane", "detail-chat"].map((id) => [byTestId(drawn, id).props.disabled, byTestId(drawn, id).props["aria-busy"]]);
    expect(foot(sessionDetail(model, IDS.andoria))).toEqual([[undefined, undefined], [undefined, undefined]]);
    expect(foot(sessionDetail(model, IDS.andoria, T0, { waits: true }))).toEqual([[true, "true"], [true, "true"]]);
    expect(foot(sessionDetail(model, IDS.andoria, T0, { busy: true }))).toEqual([[true, "true"], [true, "true"]]);
    // The detail's wait alone is a settle time, and both are drawn as ready through it (Button.tsx, `settling`); a write under way is drawn, that wait beside it or not.
    const settling = (drawn: El[]): unknown[] => ["detail-pane", "detail-chat"].map((id) => byTestId(drawn, id).props["data-settling"]);
    expect([settling(sessionDetail(model, IDS.andoria, T0, { waits: true })), settling(sessionDetail(model, IDS.andoria, T0, { busy: true })),
      settling(sessionDetail(model, IDS.andoria, T0, { waits: true, busy: true })), settling(sessionDetail(model, IDS.andoria))])
      .toEqual([["true", "true"], [undefined, undefined], [undefined, undefined], [undefined, undefined]]);
    // Not yet listed: neither is drawn, the detail waiting or not.
    for (const waits of [false, true]) {
      const unlisted = sessionDetail(model, IDS.andoria, T0, { pane: null, chat: null, footLine: "Waiting for hera to list it.", waits });
      expect([withId(unlisted, "detail-pane"), withId(unlisted, "detail-chat")]).toEqual([[], []]);
    }
    // The press's own event reaches the hand.
    const counts: unknown[] = [];
    const drawn = sessionDetail(model, IDS.andoria, T0, { pane: (event) => void counts.push(["pane", event.detail]), chat: (event) => void counts.push(["chat", event.detail]) });
    (byTestId(drawn, "detail-pane").props.onClick as (event: unknown) => void)({ currentTarget: null, detail: 2 });
    (byTestId(drawn, "detail-chat").props.onClick as (event: unknown) => void)({ currentTarget: null, detail: 1 });
    expect(counts).toEqual([["pane", 2], ["chat", 1]]);
  });

  it("aStatusThisBuildDoesNotKnowDrawsNoTagAndAPositronSessionsTitleShowsInTheContent", async () => {
    const words = await detailsOf("fleet-every-word", [WORDS.napping]);
    const napping = sessionDetail(words, WORDS.napping);
    expect([withId(napping, "detail-word"), textOf(byTestId(napping, "detail-reason")), byTestId(napping, "detail-head").props["data-status"]])
      .toEqual([[], "napping until 15:00", "napping"]);
    expect(all(napping, (el) => String(el.props.class).split(" ").includes("tag"))).toEqual([]);
    const full = await detailsOf("fleet-full", [IDS.positron]);
    const positron = sessionDetail(full, IDS.positron);
    expect([positron[0]!.props["data-positron"], textOf(byTestId(positron, "detail-title"))]).toEqual(["true", "positron-eval-harness"]);
  });

  it("aLastResponseIsMarkdownOrPlainCutOrNoneAndNothingWhileHeraHasNotReadIt", async () => {
    const model = await detailsOf("fleet-every-word", Object.values(WORDS));
    const full = await detailsOf("fleet-full", [IDS.ares]);
    // Markdown where hera says so: the text is drawn through the page's own Markdown, a table among it, in the holder that styles it.
    const ares = sessionDetail(full, IDS.ares);
    const markdown = byTestId(ares, "last-response");
    expect([markdown.props["data-format"], markdown.props["data-grey"], markdown.props.class, textOf(byTestId(ares, "last-response-heading"))])
      .toEqual(["markdown", undefined, "item-context", "Last response 14:08"]);
    expect([all([markdown], (el) => el.tag === "table").length, all([markdown], (el) => el.tag === "pre"), withId(ares, "last-response-cut"), withId(ares, "last-response-as-of")])
      .toEqual([1, [], [], []]);
    // Any other format is its text as it stands, in a `pre`: no star of it is read as Markdown.
    const plain = byTestId(sessionDetail(model, WORDS.plain), "last-response");
    expect([plain.props["data-format"], (plain.children as El[]).map((el) => [el.tag, el.props.class, textOf(el)])])
      .toEqual(["plain", [["pre", "mono", "Usage limit reached at **13:58**; it resets at 16:00."]]]);
    // A response hera cut says so under its text.
    expect(withId(sessionDetail(model, WORDS.cut), "last-response-cut").map(textOf)).toEqual(["Last response cut at 64 KB"]);
    // A session hera read that has said nothing reads one line, under no heading; one hera has not read says nothing of it.
    const silent = sessionDetail(model, WORDS.silent);
    expect([withId(silent, "last-response-none").map(textOf), withId(silent, "last-response"), withId(silent, "last-response-heading")]).toEqual([["No last response"], [], []]);
    const unread = sessionDetail(model, WORDS.unread);
    expect([withId(unread, "last-response-none"), withId(unread, "last-response"), part(unread[0]!, "detail-doing")]).toEqual([[], [], "agent: read the menu"]);
  });
});

describe("a detail's open items (S10.5, S10.6)", () => {
  // ares-pipeline's poll and the stall's notice, as a sync serves them.
  const POLL = "qna:2b3b5c56de32", NOTICE = "page:0123456789abcdef0123456789abcdef", STEWARD = "stq:nix-steward:nix-4";

  // A detail's panels of `names`, the samples of those items, over a session whose page is visible and hera heard, each item read whole.
  async function panelsOf(names: readonly string[]): Promise<{ b: Bench; panels: DetailPanels }> {
    const b = await bench();
    await live(b);
    const items: Item[] = names.map((name) => item(name, { context: null }));
    for (const [at, one] of items.entries())
      b.f.on("GET", wholeOf(one.id), { status: 200, json: { item: { ...(JSON.parse(fixture(names[at]!)) as Record<string, unknown>), context: "THE CONTEXT" } } });
    await b.session.changed(page(items));
    await settle();
    const panels = new DetailPanels({ session: b.session, now: b.clock.now, timeZone: "UTC", size: () => "standard", live: () => true, setTimeout: b.clock.setTimeout,
      clearTimeout: b.clock.clearTimeout });
    panels.setListed(items.map((one) => one.id));
    await settle();
    return { b, panels };
  }
  const drawnOf = (panels: readonly DetailPanel[], done: string[] = [], busy: boolean = false): El[] =>
    expand(OpenItems({ title: "Open items", panels, busy, hands: noHands(done) })) as El[];

  it("eachOpenItemIsACardWithItsTitlesLinkOverItsPanel", async () => {
    const { panels } = await panelsOf(["c17-poll", "notice-stall"]);
    const done: string[] = [];
    const drawn = drawnOf(panels.view.get(), done);
    const [section] = drawn as [El];
    expect([section.tag, section.props["data-testid"], textOf((section.children as El[])[0]!), (section.children as El[])[0]!.tag]).toEqual(["section", "detail-open-items",
      "Open items", "h2"]);
    const cards = withId(drawn, "detail-panel");
    expect(cards.map((card) => [card.props.class, card.props["data-item"], card.props["data-bar"], card.props["data-positron"]])).toEqual([["card", POLL, "options", undefined],
      ["card", NOTICE, "notice", undefined]]);
    // Each card: the item's title, a link to the item's own screen at its tag's path, over W2's panel.
    for (const card of cards) expect((card.children as El[]).map((el) => el.props["data-testid"])).toEqual(["detail-panel-open", "panel"]);
    const [poll, notice] = cards as [El, El];
    const open = byTestId([poll], "detail-panel-open");
    expect([open.tag, open.props.href, textOf(open)]).toEqual(["a", "/item/2805c8d5d9dfcc11", "ares-pipeline"]);
    expect(panels.view.get()[0]!.screen.item.tag).toBe("2805c8d5d9dfcc11");
    (open.props.onClick as (event: unknown) => void)({ button: 0 });
    // The panel is the item's own, with its question, and the bar core makes for a detail: no Chat, no More, no Context button, nothing armed.
    expect(textOf(byTestId([poll], "panel-question"))).toBe("Write the migration for file (2) only, or both?");
    expect([withId(poll, "escape-chat"), withId(poll, "escape-more"), withId(poll, "more-options"), withId(poll, "context-button"), withId(poll, "bar-confirm")])
      .toEqual([[], [], [], [], []]);
    // A bar with no Next draws none; a notice's Next marks it read.
    expect([withId(poll, "bar-next"), withId(notice, "bar-next").length]).toEqual([[], 1]);
    press(byTestId([notice], "bar-next"));
    expect(done).toEqual(["open:" + POLL, "read:" + NOTICE]);
    panels.close();
  });

  it("aWaitingPanelsControlsAreDrawnBusyAndTakeNothingUntilTheWaitIsOver", async () => {
    const { b, panels } = await panelsOf(["c17-poll"]);
    const done: string[] = [];
    // The panel's first drawing is a move: its controls wait, drawn so, and a control drawn so cannot be pressed.
    const waiting = panels.view.get();
    expect([waiting[0]!.waits, panels.still.waits()]).toEqual([true, true]);
    const held = withId(drawnOf(waiting, done), "option");
    expect(held.length).toBeGreaterThan(1);
    expect(held.map((option) => [option.props.disabled, option.props["aria-busy"]])).toEqual(held.map(() => [true, "true"]));
    // That wait is a settle time: they are drawn as ready through it, unless a write of the detail's is under way.
    expect([held.map((option) => option.props["data-settling"]), withId(drawnOf(waiting, done, true), "option").map((option) => option.props["data-settling"])])
      .toEqual([held.map(() => "true"), held.map(() => undefined)]);
    await b.clock.advance(SETTLE_MS);
    const free = withId(drawnOf(panels.view.get(), done), "option");
    expect([panels.view.get()[0]!.waits, free.map((option) => [option.props.disabled, option.props["aria-busy"]])]).toEqual([false, free.map(() => [undefined, undefined])]);
    press(free[0]!);
    expect(done).toEqual(["answer:" + POLL + ":" + String(free[0]!.props["data-key"])]);
    // hera disabled this sample's Reply and Chat, and a panel draws neither, nor a line of why (5b163848, John's word of 2026-12-03, of a
    // several-questions box: "The "Reply" and "Chat" buttons under the green numbered buttons are not doing anything": a control he cannot use is
    // not drawn). Until then both stood there greyed, over their reason.
    const drawn = drawnOf(panels.view.get(), done);
    expect([withId(drawn, "escape-reply").length, withId(drawn, "escape-chat").length, withId(drawn, "escape-reason").length]).toEqual([0, 0, 0]);
    // A write of the detail's own that is under way holds them too.
    expect(withId(drawnOf(panels.view.get(), done, true), "option").map((option) => option.props["aria-busy"])).toEqual(free.map(() => "true"));
    panels.close();
    // A Reply hera offers is drawn, and its press is handed on with its panel: the same question as the router's card serves it.
    const offered = await panelsOf(["c17-poll-r6"]);
    await offered.b.clock.advance(SETTLE_MS);
    const said: string[] = [], reply = byTestId(drawnOf(offered.panels.view.get(), said), "escape-reply");
    expect(reply.props.disabled).toBeUndefined();
    press(reply);
    expect(said).toEqual(["reply:" + POLL]);
    offered.panels.close();
  });

  // John's J60 (the parity pass's Task 24): a detail's panel carries the answering controls. A steward's question keeps its letter Reply,
  // and has no More, no Chat and no Not a question, which stay on the item's own screen; a question of more than four options shows four and
  // More options, whose press is handed on with its panel.
  it("aPanelCarriesTheAnsweringControlsAndNoMoreNoChatAndNoNotAQuestion", async () => {
    const { b, panels } = await panelsOf(["steward-nix-ready", "d3-permission"]);
    await b.clock.advance(SETTLE_MS);
    const done: string[] = [];
    const [steward, needs] = withId(drawnOf(panels.view.get(), done), "detail-panel") as [El, El];
    const controls = (card: El): string[] => all([card], (el) => typeof el.props["data-testid"] === "string").map((el) => String(el.props["data-testid"]))
      .filter((id) => id.startsWith("escape-") || id.startsWith("bar-") || id === "more-options");
    // (The bar's first part is the room of its offline line, f53bd2d8, which is no control.)
    expect([controls(steward), textOf(byTestId([steward], "escape-reply"))]).toEqual([["bar-offline-room", "bar-options", "escape-reply"], "Reply (letter, condition)"]);
    // A panel that needs the pane: its reason and the Pane, and no Not a question.
    expect([needs.props["data-bar"], controls(needs)]).toEqual(["needsPane", ["bar-reason", "bar-pane"]]);
    press(byTestId([steward], "escape-reply"));
    expect(done).toEqual(["reply:" + STEWARD]);
    panels.close();
    // Seven options: four on the bar, and More options.
    const many = await bench();
    await live(many);
    const poll = item("c17-poll", { context: null }), first = poll.options![0]!;
    await many.session.changed(page([{ ...poll, options: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ ...first, key: String(n), label: "Option " + String(n), recommended: false })) }]));
    await settle();
    const seven = new DetailPanels({ session: many.session, now: many.clock.now, timeZone: "UTC", size: () => "standard", live: () => true, setTimeout: many.clock.setTimeout,
      clearTimeout: many.clock.clearTimeout });
    seven.setListed([POLL]);
    await settle();
    await many.clock.advance(SETTLE_MS);
    const drawn = drawnOf(seven.view.get(), done);
    expect([withId(drawn, "option").map((el) => el.props["data-key"]), textOf(byTestId(drawn, "more-options"))]).toEqual([["1", "2", "3", "4"], "More options"]);
    press(byTestId(drawn, "more-options"));
    expect(done.slice(1)).toEqual(["options:" + POLL]);
    seven.close();
  });

  it("aDetailThatListsNoneDrawsNoSection", () => {
    expect(drawnOf([])).toEqual([]);
  });
});

describe("a steward's detail (S10.5, S10.6)", () => {
  const NIX = { type: "steward", name: "nix-steward" } as const;

  // A model that has read `fleet-full` and nix-steward's detail.
  async function nix(): Promise<FleetModel> {
    const { f, model } = await fleetFixture();
    scriptFleet(f);
    await model.show(NIX);
    return model;
  }
  // The steward's detail as its screen draws it, of `shown`, with `more` in place of its own.
  function steward(shown: StewardShown, more: Partial<StewardDetailDrawnProps> = {}): El[] {
    return expand(StewardDetailDrawn({ name: "nix-steward", title: detailHeading(NIX, null), shown, line: null, panels: [], waits: false, digestWaits: false, busy: false, hands: noHands(),
      onDigest: () => undefined, onReadDigest: () => undefined, chat: () => undefined, footLine: null, origin: "http://127.0.0.1:7444", onBack: () => undefined, ...more })) as El[];
  }

  it("theDetailDrawsItsStatusItsPurposeItsMembersAndItsDecisionsAsCoreMadeThem", async () => {
    const model = await nix();
    const shown = stewardShown(model, "nix-steward", T0, LA);
    const drawn = steward(shown);
    const [detail] = drawn as [El];
    expect([detail.props.class, detail.props["data-testid"], detail.props["data-steward"], detail.props["data-session"], textOf(byTestId(drawn, "detail-title"))])
      .toEqual(["side", "steward-detail", "nix-steward", undefined, "nix-steward"]);
    expect(all(drawn, (el) => el.tag === "h2").map(textOf)).toEqual(["Status", "Purpose", "Members", "Decisions", "Digest"]);
    const status = byTestId(drawn, "steward-status");
    expect([status.props["data-grey"], ...["steward-topic", "steward-word", "steward-reason", "steward-line", "steward-as-of"].map((id) => part(status, id))])
      .toEqual([undefined, "+nix-config", "Needs you", "1 waiting on you", "tick 15 \u00B7 open 6 \u00B7 active 2 \u00B7 last post 19m ago", null]);
    expect(byTestId([status], "steward-word").props["data-dot"]).toBe("waiting");
    const purpose = byTestId(drawn, "steward-purpose");
    expect([textOf(purpose), purpose.props["data-grey"]]).toEqual([shown.purpose!.text, undefined]);
    expect(withId(drawn, "steward-member").map((member) => [member.tag, textOf(member)])).toEqual([["li", "nix-1 \u00B7 hera \u00B7 claude"],
      ["li", "ares-1 \u00B7 andoria-08 \u00B7 claude"]]);
    // Each decision's line stands over its option's text, as the steward wrote it.
    expect(withId(drawn, "steward-decision").map((decision) => (decision.children as El[]).map(textOf))).toEqual([["D-7 21:40Z \u00B7 nix-4 A \u00B7 by John", "pin"],
      ["D-6 19:05Z \u00B7 by steward default", "hold the rollout until Monday"]]);
    // The foot has Chat and no Pane: a steward has no pane.
    expect([withId(drawn, "detail-pane"), withId(drawn, "detail-chat").length, withId(drawn, "steward-chat")]).toEqual([[], 1, []]);
    // An old snapshot greys the status and the purpose, and the status says when.
    const old = steward(stewardShown(model, "nix-steward", T0 + 90_001, LA));
    expect([byTestId(old, "steward-status").props["data-grey"], part(old[0]!, "steward-as-of"), byTestId(old, "steward-purpose").props["data-grey"]])
      .toEqual(["true", "as of 14:20", "true"]);
  });

  it("digestAndReadDigestAreDrawnBusyWhileTheDetailsControlsWaitAndTheSecondStopsWhileItReads", async () => {
    const shown = stewardShown(await nix(), "nix-steward", T0, LA);
    const done: string[] = [];
    const hands = { onDigest: (event: MouseEvent): void => void done.push("digest:" + String(event.detail)), onReadDigest: (): void => void done.push("read") };
    const free = steward(shown, hands);
    const controls = (drawn: El[]): unknown[] => ["steward-digest", "steward-read-digest"].map((id) => {
      const button = byTestId(drawn, id);
      return [button.tag, textOf(button), button.props.disabled, button.props["aria-busy"]];
    });
    expect(controls(free)).toEqual([["button", "Digest", undefined, undefined], ["button", "Read DIGEST.md", undefined, undefined]]);
    // Digest's press is handed on with its event, whose count core judges.
    (byTestId(free, "steward-digest").props.onClick as (event: unknown) => void)({ currentTarget: null, detail: 2 });
    press(byTestId(free, "steward-read-digest"));
    expect(done).toEqual(["digest:2", "read"]);
    // While what the controls stand under moved a moment ago both wait, drawn so: Read DIGEST.md by the detail's wait, Digest by core's word for it, which holds through that wait.
    expect(controls(steward(shown, { ...hands, waits: true, digestWaits: true }))).toEqual([["button", "Digest", true, "true"], ["button", "Read DIGEST.md", true, "true"]]);
    expect(controls(steward(shown, { ...hands, waits: true }))).toEqual([["button", "Digest", undefined, undefined], ["button", "Read DIGEST.md", true, "true"]]);
    // A write of the detail's under way holds Digest, which starts one; a read on its way stops Read DIGEST.md alone.
    expect(controls(steward(shown, { ...hands, busy: true }))).toEqual([["button", "Digest", true, "true"], ["button", "Read DIGEST.md", undefined, undefined]]);
    // The fix wave's X1: while a Digest of this tab's is out for the steward, on its way or in its hold, Digest waits, drawn so; Read DIGEST.md does not.
    expect(controls(steward(shown, { ...hands, digestWaits: true }))).toEqual([["button", "Digest", true, "true"], ["button", "Read DIGEST.md", undefined, undefined]]);
    // A wait that is the settle time alone is drawn as ready (Button.tsx, `settling`): Read DIGEST.md's always, and Digest's where core says no Digest is out
    // (`digestSettles`); a write of the detail's under way, or a Digest that is out, is drawn.
    const settling = (drawn: El[]): unknown[] => ["steward-digest", "steward-read-digest"].map((id) => byTestId(drawn, id).props["data-settling"]);
    expect([settling(steward(shown, { ...hands, waits: true, digestWaits: "settling" })), settling(steward(shown, { ...hands, waits: true, digestWaits: true })),
      settling(steward(shown, { ...hands, digestWaits: "settling", busy: true })), settling(free)])
      .toEqual([["true", "true"], [undefined, "true"], [undefined, undefined], [undefined, undefined]]);
    // And the steward's foot: Chat waits with the detail's controls and while a write of the detail's is under way (X2); a Digest's hold does not hold it.
    const chatOf = (drawn: El[]): unknown[] => [byTestId(drawn, "detail-chat").props.disabled, byTestId(drawn, "detail-chat").props["aria-busy"]];
    expect([chatOf(free), chatOf(steward(shown, { waits: true })), chatOf(steward(shown, { busy: true })), chatOf(steward(shown, { digestWaits: true }))])
      .toEqual([[undefined, undefined], [true, "true"], [true, "true"], [undefined, undefined]]);
    expect(controls(steward({ ...shown, digest: { ...shown.digest, reading: true } }, hands))).toEqual([["button", "Digest", undefined, undefined],
      ["button", "Read DIGEST.md", true, undefined]]);
    // A steward the fleet has not listed has no Digest section and no Chat: the line that hera lists it no longer stands at its foot.
    const none = steward({ listed: false, row: null, purpose: null, members: [], decisions: [], digest: shown.digest }, { chat: null, footLine: "hera no longer lists it.",
      line: "No such steward." });
    expect([withId(none, "steward-digest"), withId(none, "steward-read-digest"), all(none, (el) => el.tag === "h2"), withId(none, "detail-chat"),
      textOf(byTestId(none, "detail-foot-reason")), textOf(byTestId(none, "detail-line"))]).toEqual([[], [], [], [], "hera no longer lists it.", "No such steward."]);
    // A steward that is listed and has no session has none to chat with (John's rule, J123 and J141): no Chat, no line, and so no foot, and its scroller
    // is the screen's last part, as a topic's is. Chat stood there live, and a press only said `Chat with this session at its terminal for now.`
    const [alone] = steward(shown, { chat: null }) as [El];
    expect([partsOf(alone), withId([alone], "detail-chat"), withId([alone], "detail-foot-reason"), all([alone], (el) => el.tag === "footer")])
      .toEqual([["bar", "scroll scroll--last side-scroll"], [], [], []]);
    expect(partsOf(free[0]!)).toEqual(["bar", "scroll side-scroll", "panel"]);
  });

  // The detail's own wait (what its controls stand under moved a moment ago), with no write under way and no Digest out: the foot's Chat and Read
  // DIGEST.md are drawn busy, which is disabled, and neither is so once the wait is over. The screen hands that wait on by the wiring line pinned below.
  it("theStewardsFootChatAndReadDigestAreDrawnBusyWhileTheDetailWaits", async () => {
    const shown = stewardShown(await nix(), "nix-steward", T0, LA);
    const drawnBusy = (drawn: El[]): unknown[] => ["detail-chat", "steward-read-digest"].map((id) => {
      const button = byTestId(drawn, id);
      return [textOf(button), button.props.disabled, button.props["aria-busy"]];
    });
    expect(drawnBusy(steward(shown, { waits: true }))).toEqual([["Chat", true, "true"], ["Read DIGEST.md", true, "true"]]);
    expect(drawnBusy(steward(shown, { waits: false }))).toEqual([["Chat", undefined, undefined], ["Read DIGEST.md", undefined, undefined]]);
  });

  it("whatTheReadOfDigestMdGaveStandsUnderTheTwoButtons", async () => {
    const model = await nix();
    const digestOf = (drawn: El[]): unknown[] => ["steward-digest-text", "steward-digest-cut", "steward-digest-none", "steward-digest-failed"].map((id) => part(drawn[0]!, id));
    expect(digestOf(steward(stewardShown(model, "nix-steward", T0, LA)))).toEqual([null, null, null, null]);
    await model.readDigest("nix-steward");
    const read = steward(stewardShown(model, "nix-steward", T0, LA));
    // DIGEST.md is Markdown: its heading is a heading and its list a list, in the holder that styles them.
    const text = byTestId(read, "steward-digest-text");
    expect([text.props.class, all([text], (el) => el.tag === "h3").map(textOf), all([text], (el) => el.tag === "li").length]).toEqual(["item-context", ["Digest"], 2]);
    expect(digestOf(read).slice(1)).toEqual([null, null, null]);
    const shown = stewardShown(model, "nix-steward", T0, LA);
    const empty = { reading: false, text: null, cut: null, none: null, failed: null };
    expect(digestOf(steward({ ...shown, digest: { ...empty, text: "Nothing is open.", cut: "DIGEST.md cut at 32 KB" } }))).toEqual(["Nothing is open.", "DIGEST.md cut at 32 KB", null, null]);
    expect(digestOf(steward({ ...shown, digest: { ...empty, none: "No DIGEST.md" } }))).toEqual([null, null, "No DIGEST.md", null]);
    const failed = steward({ ...shown, digest: { ...empty, failed: "hera is restarting." } });
    expect([digestOf(failed), byTestId(failed, "steward-digest-failed").props.role]).toEqual([[null, null, null, "hera is restarting."], "status"]);
  });
});

describe("a topic's screen (S10.5)", () => {
  // A model that has read `fleet-full` for the topic's view.
  async function topics(): Promise<FleetModel> {
    const { f, model } = await fleetFixture();
    scriptFleet(f);
    await model.show({ type: "topic", channel: "nix-config" });
    return model;
  }
  const topic = (model: FleetModel, channel: string, nowMs: number, asked: string[] = [], line: string | null = null): El[] =>
    expand(TopicScreenDrawn({ channel, title: detailHeading({ type: "topic", channel }, null), shown: topicShown(model, channel, nowMs, LA), line,
      onSteward: (name) => void asked.push("steward:" + name), onBack: () => void asked.push("back") })) as El[];

  it("theTopicDrawsItsPurposeItsLineItsSubscribersAndTheStewardWhoseTopicItIs", async () => {
    const model = await topics();
    const asked: string[] = [];
    const drawn = topic(model, "nix-config", T0, asked);
    const [screen] = drawn as [El];
    expect([screen.props.class, screen.props["data-testid"], screen.props["data-topic"], textOf(byTestId(drawn, "detail-title"))]).toEqual(["side", "topic-screen", "nix-config",
      "+nix-config"]);
    // It has no foot: its scroller is the screen's last part, and takes the bottom inset.
    expect(partsOf(screen)).toEqual(["bar", "scroll scroll--last side-scroll"]);
    expect(all(drawn, (el) => el.tag === "h2").map(textOf)).toEqual(["Purpose", "Subscribers listed"]);
    expect(["topic-purpose", "topic-line", "topic-as-of"].map((id) => part(screen, id))).toEqual(["nix-config changes, pins and host rollouts",
      "12 posts in 7 days \u00B7 last 18:48Z \u00B7 3 members", null]);
    expect(withId(drawn, "topic-subscriber").map(textOf)).toEqual(["ares-1", "nix-1", "nix-steward"]);
    const steward = byTestId(drawn, "topic-steward");
    expect([steward.tag, textOf(steward), withId(drawn, "topic-no-steward")]).toEqual(["button", "Steward nix-steward", []]);
    press(steward);
    press(byTestId(drawn, "detail-back"));
    expect(asked).toEqual(["steward:nix-steward", "back"]);
  });

  it("aTopicNoStewardKeepsSaysSoAndAGreyOneSaysWhen", async () => {
    const model = await topics();
    const fleet = topic(model, "fleet", T0);
    expect([withId(fleet, "topic-no-steward").map(textOf), withId(fleet, "topic-steward"), withId(fleet, "topic-subscriber")]).toEqual([["No steward"], [], []]);
    const old = topic(model, "fleet", T0 + 90_001);
    expect([byTestId(old, "topic-purpose").props["data-grey"], byTestId(old, "topic-line").props["data-grey"], part(old[0]!, "topic-as-of")]).toEqual(["true", "true", "as of 14:19"]);
    // After a purge nothing of the topic is held: the heading stays, with the line of the snapshot's failed read while there is one.
    model.forget();
    const gone = topic(model, "nix-config", T0, [], "Offline \u00B7 last synced 14:20");
    expect([textOf(byTestId(gone, "detail-title")), textOf(byTestId(gone, "detail-line")), all(gone, (el) => el.tag === "h2"), withId(gone, "topic-purpose")])
      .toEqual(["+nix-config", "Offline \u00B7 last synced 14:20", [], []]);
  });
});

describe("the parts of a side screen (3.2)", () => {
  it("aScreenWithNoFootHasItsScrollerLastAndTheFootStandsOnTheLooksPanel", () => {
    const [bare] = expand(SideFrame({ testid: "topic-screen", topic: "fleet", title: "+fleet", onBack: () => undefined })) as [El];
    expect(partsOf(bare)).toEqual(["bar", "scroll scroll--last side-scroll"]);
    // A screen that has just come says that its ground waits, for its settle time, and at no other time (core's Came; the sheet then takes
    // the pointer from its three parts, side.css). Each of the three side screens asks the one hook, by the page's clock, and hands it on.
    expect(bare.props["data-waits"]).toBeUndefined();
    const [coming] = expand(SideFrame({ testid: "topic-screen", topic: "fleet", title: "+fleet", onBack: () => undefined, arriving: true })) as [El];
    expect([coming.props["data-waits"], partsOf(coming)]).toEqual(["true", ["bar", "scroll scroll--last side-scroll"]]);
    expect((expand(SideFrame({ testid: "topic-screen", title: "+fleet", onBack: () => undefined, arriving: false })) as [El])[0].props["data-waits"]).toBeUndefined();
    for (const file of ["SessionDetail.tsx", "StewardDetail.tsx", "TopicScreen.tsx"]) {
      const text = readText("src/ui/side/" + file);
      expect(text, file).toContain("const arriving = useArriving(now);");
      // The screen's drawing is handed it, and hands it to the frame.
      expect(text, file).toMatch(/Drawn (?:(?!\/>)[^])*?arriving=\{arriving\} \/>/);
      expect(text.match(/<SideFrame [^>]*?arriving=\{(?:props\.)?arriving\}/g), file).toHaveLength(1);
    }
    expect(readText("src/ui/side/DetailParts.tsx")).toContain("export function useArriving(now: () => number): boolean {\n  const came = useMemo(() => new Came(now), []);\n"
      + "  useSettled(() => came.waitsFor());\n  return came.waitsFor() !== null;\n}");
    // A foot draws a control only where it is handed its press (John's rule, J123 and J141: what he cannot press is not drawn). Until the fleet lists the
    // detail it is handed none, and the line it is handed stands in their place, over the room kept for each: laid out, hidden from a reader and inert,
    // with no name a test or a reader could find it by, so that the listing's coming moves nothing. Until 2026-12-04 the two stood there disabled, and
    // named the line as their reason (the polish wave's audit 2, row 7).
    const rooms = (foot: El): unknown[] => all([foot], (el) => el.props.class === "kept-room").map((room) => {
      const [kept] = all([room], (el) => el.tag === "button") as [El];
      return [room.tag, room.props["aria-hidden"], room.props.inert, textOf(room), kept.props.disabled, kept.props["data-testid"], kept.props.onClick];
    });
    const [foot] = expand(DetailFoot({ chat: null, line: "Waiting for hera to list it.", waits: false })) as [El];
    expect([foot.tag, foot.props.class, partsOf(foot), withId(foot, "detail-pane"), withId(foot, "detail-chat")]).toEqual(["footer", "panel", ["option-reason", "side-foot"], [], []]);
    expect(rooms(foot)).toEqual([["span", "true", true, "Chat", true, undefined, undefined]]);
    const why = byTestId([foot], "detail-foot-reason");
    expect([why.tag, textOf(why)]).toEqual(["p", "Waiting for hera to list it."]);
    const [both] = expand(DetailFoot({ pane: null, chat: null, line: "hera no longer lists it.", waits: true })) as [El];
    expect([withId(both, "detail-pane"), withId(both, "detail-chat"), textOf(byTestId([both], "detail-foot-reason")), rooms(both).map((room) => (room as unknown[])[3])])
      .toEqual([[], [], "hera no longer lists it.", ["Terminal view", "Chat"]]);
    // No control of a foot is disabled for a reason, and none names a line.
    for (const drawn of [foot, both]) expect(all([drawn], (el) => el.props["aria-describedby"] !== undefined)).toEqual([]);
    // A control that is not offered and has no line over it keeps no room: it will not come.
    const [chatOnly] = expand(DetailFoot({ pane: null, chat: () => undefined, line: null, waits: false })) as [El];
    expect([partsOf(chatOnly), rooms(chatOnly), withId(chatOnly, "detail-pane"), byTestId([chatOnly], "detail-chat").props.disabled]).toEqual([["side-foot"], [], [], undefined]);
    // A foot whose controls are ready has no line and no room.
    const [ready] = expand(DetailFoot({ pane: () => undefined, chat: () => undefined, line: null, waits: false })) as [El];
    expect([partsOf(ready), rooms(ready), byTestId([ready], "detail-pane").props.disabled, byTestId([ready], "detail-chat").props.disabled]).toEqual([["side-foot"], [], undefined, undefined]);
    // While the detail waits both are drawn busy, which is disabled (the fix wave's X2).
    const [waiting] = expand(DetailFoot({ pane: () => undefined, chat: () => undefined, line: null, waits: true })) as [El];
    expect(["detail-pane", "detail-chat"].map((id) => [byTestId([waiting], id).props.disabled, byTestId([waiting], id).props["aria-busy"]])).toEqual([[true, "true"], [true, "true"]]);
    // A settle time is said as busy too, and drawn as ready.
    const [settling] = expand(DetailFoot({ pane: () => undefined, chat: () => undefined, line: null, waits: "settling" })) as [El];
    expect(["detail-pane", "detail-chat"].map((id) => [byTestId([settling], id).props.disabled, byTestId([settling], id).props["aria-busy"], byTestId([settling], id).props["data-settling"]]))
      .toEqual([[true, "true", "true"], [true, "true", "true"]]);
    // The room's button is sized as the one that comes (side.css), and neither is seen (base.css).
    expect(readText("src/styles/side.css")).toContain(".side-foot > .btn,\n.side-foot > .kept-room > .btn {\n  flex: 1;\n}");
  });
});

// The wiring and the policy the Fleet's files keep, read from their text.
// What each rule comes to is held above and in core's own tests: here only
// that the screen is wired to core's functions and writes nothing itself.
describe("the Fleet's screen is wired to core and holds no rule (Q24)", () => {
  const screenText = readText("src/ui/side/FleetScreen.tsx"), shell = readText("src/ui/App.tsx");
  const files = ["FleetScreen", "FleetHeader", "SessionRow", "ConductorRow", "TopicRow", "SessionsTable", "FleetNav"].map((name) => readText("src/ui/side/" + name + ".tsx"));

  it("theScreenShowsTheFleetWhileItStandsAndTellsItsRowsOnScreen", () => {
    expect(screenText).toContain("void fleet.show(THE_FLEET);");
    expect(screenText).toContain("fleet.hide(THE_FLEET);");
    expect(screenText.match(/fleet\.rowsShown\(/g)).toHaveLength(2);
    expect(screenText).toContain("fleet.rowsShown(rows.told);");
    expect(screenText).toContain("fleet.rowsShown([]);");
    expect(screenText).toContain("rows.windowShowsText = shows;");
    expect(screenText).toContain("const screen = fleetScreen({");
    expect(screenText).toContain("idle: !shows,");
    // A key is judged by core, with core's holder of the keys; a row opens by a push of core's state for its screen.
    expect(screenText).toContain("const effect = fleetKeyEffect(action, {");
    expect(screenText).toContain('keyHolder("fleet", top, layout)');
    expect(screenText).toContain("return fleetKey(effect, {");
    expect(screenText).toContain("const target = keyChat(fleet, of);");
    expect(screenText).toContain("const pane = keyPane(fleet, of);");
    expect(screenText).toContain('push({ name: "fleet" }, { ...stateFor(opened) });');
    expect(screenText).toContain('push({ name: "fleet" }, { ...stateFor({ type: "pane", sessionId: pane.sessionId }) });');
    expect(screenText).toContain("void openFleetChat(session, target, shownNow, push);");
    expect(screenText).toContain("keys.current = taker;");
    expect(screenText).toContain("if (keys.current === taker) keys.current = null;");
  });

  // X7 of W4's fix wave: the focus and the selection are one cursor, and C,
  // P and O are told whether John sees the selected row. Which row a focus
  // names (rowNamed) and what a key comes to on a row out of view
  // (fleetKeyEffect's `seen`) are core's, held in test/core/side; whether a
  // row stands within the scroller's box is the stream's own two functions,
  // read at the press. Here only the wiring.
  it("aRowThatTakesTheFocusTakesTheSelectionAndTheKeysAreToldWhatJohnSees", () => {
    expect(screenText).toContain('const row = rowNamed(screen.keyRows, event.target instanceof Element ? event.target.closest("tr[data-row]")?.getAttribute("data-row") ?? null : null);\n'
      + "    if (row !== null) kept.selection.select(row);");
    expect(screenText).toContain('<div class="fleet" data-testid="fleet" data-sort={screen.sort} data-old={flag(screen.old)} ref={root} onFocusIn={onFocusIn}>');
    expect(screenText).toContain("onOpen={open} onFocusIn={focusTaken} />");
    expect(screenText.match(/onFocusIn=/g)).toHaveLength(2);
    expect(screenText).toContain("const box = clearOfItsFoot(scroller.getBoundingClientRect(), parseFloat(getComputedStyle(scroller).paddingBottom));\n"
      + "    return rowsOf(target).some((row) => rowInView(row.getBoundingClientRect(), box));");
    expect(screenText).toContain("pushed: pushedOver(state), seen,");
    // The one hand that gives a row the focus and brings it into view is the key's `select`: a key that came to it asked hera for nothing.
    // One more row is brought into view by the least scroll, and takes no focus: the selected one, where core says that the list's pane
    // changed its box and left it out of sight (rowToBringBack; the README's "One pane over both columns"). So two since 2026-12-06, one until then.
    expect(screenText.match(/scrollIntoView\(\{ block: "nearest" \}\)/g)).toHaveLength(2);
    expect(screenText).toContain("drawn?.scrollIntoView({ block: \"nearest\" });");
    expect(screenText).toContain("const back = rowToBringBack(turned, kept.selection.selected.get(), seen);\n"
      + "    if (back !== null) rowsOf(back)[0]?.scrollIntoView({ block: \"nearest\" });");
    // Whether the pane has turned, and for how long its rows then wait, are core's (ListTurn), told of each drawing by the page's clock.
    expect(screenText).toContain('const alone = fullPane(layout, "fleet", side !== null) === "list";\n'
      + "  const turn = useMemo(() => new ListTurn(), []);\n"
      + "  const turned = turn.drew(alone, now());\n"
      + "  const settling = turn.left(now()) !== null;\n"
      + "  useSettled(() => turn.left(now()));");
    expect(screenText).toContain("settling={settling} onOpen={open} onFocusIn={focusTaken} />");
  });

  // X8 of W4's fix wave: a list made anew returns John to the selected row,
  // once. Whether a place is owed, whether it waits and whether the row
  // takes the focus are core's (FleetPlace, held in test/core/side/
  // fleetScreen.test.ts), and so is the selection's life through a purge
  // (FleetSelection.follow). Here only that the screen tells core of its
  // mount, asks it after each drawing and does what it says; no behaviour
  // rests on these lines. Each before the browser paints (the polish wave's
  // audit 1, row 1), so that the list is first seen at the row.
  it("aListMadeAnewAsksCoreForItsPlaceAfterEachDrawing", () => {
    expect(screenText).toContain("useLayoutEffect(() => kept.place.made(), [kept]);");
    expect(screenText).toContain("const step = kept.place.step({ selected: kept.selection.selected.get(), rows: screen.keyRows, held: screen.held, focusNowhere: active === null || active === document.body });");
    expect(screenText).toContain('if (step.focus) row?.querySelector("button")?.focus({ preventScroll: true });');
    expect(screenText).toContain('row?.scrollIntoView({ block: "center" });');
    // Three scrolls into view in the file since 2026-12-06, two until then: the place's, the key's `select`, and the row brought back when
    // the list's pane changes its box (aRowThatTakesTheFocusTakesTheSelectionAndTheKeysAreToldWhatJohnSees, above).
    expect([screenText.match(/kept\.place\./g)?.length, screenText.match(/scrollIntoView\(/g)?.length]).toEqual([3, 3]);
    // The mount is told before the first drawing's step is asked: the effects run in the order they are written.
    expect(screenText.indexOf("kept.place.made()")).toBeLessThan(screenText.indexOf("kept.place.step("));
    expect(screenText).toContain("kept.selection.follow(screen.keyRows, detailBeside(layout, side), screen.held);");
  });

  // X9 of W4's fix wave: Escape in the search field. What it comes to is
  // core's (fleetKeyEffect's `search`, fleetSearch) and which hand takes it
  // plain code's (fleetKey), each held by its own tests; here only that the
  // screen reads the list's one search field off the page at the press and
  // that its hand clears the words the list keeps, or leaves the field.
  it("escapeInTheSearchFieldIsToldToCoreAndDoneByTheListsOwnHand", () => {
    expect(screenText).toContain("const field = list.current?.querySelector<HTMLInputElement>('input[type=\"search\"]') ?? null;");
    expect(screenText).toContain("search: fleetSearch(field !== null && document.activeElement === field, kept.query.get()),");
    expect(screenText).toContain('search: (clear) => {\n        if (clear) kept.query.set("");\n        else field?.blur();\n      },');
    // The list draws one field, a search's, in its head.
    const head = files[1]!;
    expect([head.match(/<input /g)?.length, head.includes('<input type="search" class="field" data-testid="fleet-search" aria-label={L.search} placeholder={L.search} autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck={false}')]).toEqual([1, true]);
    expect(files.filter((text) => /<input |<textarea |<select /.test(text))).toEqual([head]);
  });

  it("noFileOfTheFleetsWritesTheHistoryStartsAWriteOrComparesAStatus", () => {
    for (const text of files) {
      expect(text).not.toMatch(/pushState|replaceState|history\./);
      expect(text).not.toMatch(/status\s*===|reason\.code|style=|\.style\./);
      expect(text).not.toMatch(/flow\.write|flow\.answer|conductor-digest/);
      expect(text).not.toContain("keydown");
    }
    // The one write the list can come to is the strip's own Undo, by its key.
    expect(files.join("\n").match(/flow\.undo\(\)/g)).toHaveLength(1);
  });

  it("theRootKeepsWhatTheScreenKeepsAndHandsTheFrameTheFleet", () => {
    expect(shell).toContain("const fleetKept = useMemo(() => new FleetKept(), [session]);");
    expect(shell).toContain("const inFrontNow = (): KeyFronted | null => frontOf(route.value.name, streamKeys.current, itemKeys.current,");
    expect(shell).toContain("{ fleet: fleetKeys.current, top: sideKeys.current, screen: sideScreenOf(entry.value), layout: layout.value },\n    { history: historyKeys.current, health: plainKeys.current, settings: plainKeys.current, review: reviewKeys.current });");
    expect(shell).toContain("keys={fleetKeys}");
    expect(shell).toContain("fleet={fleet} fleetNav={fleetNav} inspector={inspector} inspectorToggle={inspectorToggle} navToggle={navToggle} />}");
  });
});

// The same for a session's detail, a steward's and a topic: what each rule
// comes to is held above and in core's own tests (detailScreens.test.ts,
// panels.test.ts, screens.test.ts, keys.test.ts); here only that the screens
// are wired to core's functions, in the order the rulings ask.
describe("the details are wired to core and hold no rule (Q24)", () => {
  const read = (name: string): string => readText("src/ui/side/" + name + ".tsx");
  const session = read("SessionDetail"), steward = read("StewardDetail"), topic = read("TopicScreen"), items = read("OpenItems"), parts = read("DetailParts");
  const shell = readText("src/ui/App.tsx"), itemScreen = readText("src/ui/item/ItemScreen.tsx");

  it("eachScreenShowsItsPartOfTheFleetWhileItStandsAndDrawsAgainAtEachPurge", () => {
    for (const [name, text] of [["session", session], ["steward", steward], ["topic", topic]] as const) {
      expect(text, name).toContain("void fleet.show(what);\n    return () => fleet.hide(what);\n  }, [fleet, what]);");
      expect(text, name).toContain("void signalOf(fleet.state).value;\n  void signalOf(session.purges).value;");
      expect(text, name).toContain("useHeadingFocus(heading);");
      expect(text.match(/fleet\.show\(/g), name).toHaveLength(1);
    }
    // The heading takes the focus as the screen opens, without scrolling.
    expect(parts).toContain("heading.current?.focus({ preventScroll: true });");
  });

  it("theOpenItemsAreToldWhatStandsOverThemBeforeTheyAreReadAndForgetAtAPurge", () => {
    // One list, one record of what stands over the detail and one of its writes, each the session's own detail's, each ended with the screen.
    expect(items.match(/new DetailPanels\(/g)).toHaveLength(1);
    expect(items).toContain("useEffect(() => () => panels.close(), [panels]);");
    // X6 of the fix wave (m23): what the panels catch goes the session's own way, which reports an error by its name alone (faultReport of net/sync.ts). No
    // screen writes an error whole to the console: its message may hold what hera sent (C1.6).
    expect(items).toContain("onFault: (error) => session.fault(error),");
    for (const text of [session, steward, topic, items, parts]) expect(text).not.toMatch(/reportError|console\./);
    expect(items).toContain("const over = useMemo(() => new ChatOver<HTMLElement>(session.purges, { prompt: () => null, cancel: () => undefined }), [session, key]);");
    expect(items).toContain("useEffect(() => () => over.gone(), [over]);");
    expect(items).toContain("const writes = useMemo(() => new BottomWrites(), [session, key]);");
    // The fleet's model says which items are listed; the session's signals bring them into step; a purge drops their Positron text.
    expect(items).toContain("const listed = (): void => panels.setListed(openItemsOf(session.fleet, latest.current.what));");
    // The session's own count is one of them: it moves at the end of the bound a press waits for the engine by, with no state of the engine changed, and a panel says Offline from then.
    for (const signal of ["session.fleet.state.subscribe(listed)", "session.stream.view.subscribe(refresh)", "session.local.subscribe(refresh)", "app.syncState.subscribe(refresh)",
      "session.changes.subscribe(refresh)", "session.purges.subscribe(() => panels.questions.forgetPositronText()),", "window.setInterval(refresh, AGE_TICK_MS)"])
      expect(items, signal).toContain(signal);
    // In the drawing: what stands over the panels is told first, the view and the wait are read after it, and the record is asked what stands over the panels drawn.
    expect(items).toContain("panels.above(source.above);\n  const shown = signalOf(panels.view).value;\n  const waits = panels.still.waits();");
    // The list is first told what the detail lists before the detail's first paint, so that its panels are in that frame and move nothing under them one frame on.
    expect(items).toContain("useLayoutEffect(() => {\n    const listed = (): void => panels.setListed(openItemsOf(session.fleet, latest.current.what));");
    expect(items).toContain("    const minute = window.setInterval(refresh, AGE_TICK_MS);\n    listed();\n    return () => {");
    expect(items).toContain("const stood = over.drawn(shown, hidden);");
    expect(items).toContain("if (hidden) over.covered();");
    expect(session).toContain("above: aboveOpenItems({ line, row, doing, statusLine: null, purpose: null })");
    expect(steward).toContain("above: aboveStewardsControls(line, shown)");
    // What a press comes to is the list's own: an answer, on the bar or in the sheet of every option, and a notice's Next through the detail's one record of its writes;
    // a Reply as core says, the text sheet or, by John's J60, a steward's letter sheet, whose answer is the list's and whose words are the session's store's; and More
    // options the sheet of the options the list gives.
    expect(items).toContain("const answer = (id: string, option: string): void => run(() => questions.tapOption(id, option));");
    expect(items).toMatch(/const hands: PanelHands = \{\n\s+answer,\n/);
    expect(items).toContain("markRead: (id) => run(() => questions.markRead(id)),");
    expect(items).toContain("const version = (): ReturnType<typeof questions.version> => questions.version(panel.id);\n      switch (questions.opens(panel.id, \"reply\")) {");
    expect(items).toContain('case "replySheet":\n          over.open(panel, { kind: "reply", text: new TextSheet(session.flow, "reply", version) }, pressed(event));');
    expect(items).toContain("const condition = new Condition({ answer: (shown, key, letterCondition) => questions.answerLetter(panel.id, shown, key, letterCondition) }, version, session.letters);\n"
      + '          over.open(panel, { kind: "condition", condition }, pressed(event));');
    expect(items).toContain("const options = questions.moreOptions(panel.id);\n"
      + '      if (options !== null) over.open(panel, { kind: "more-options", options }, pressed(event));');
    expect(items).not.toMatch(/new Condition\(session\.flow/);
    expect(items.match(/over\.open\(/g)).toHaveLength(3);
    // The sheet drawn is the one a chat draws over its pinned questions, for the panel it was opened on; a tap in the sheet of every option is the bar's own answer.
    expect(items).toContain("<QuestionSheet open={open} question={shown.find((panel) => panel.id === open.itemId) ?? null} busy={writes.busy} onSend={() => void send(open)}");
    expect(items).toContain("onAnswer={(key) => answer(open.itemId, key)} onClose={() => over.close()} />");
    expect(items).toContain("const standing = over.standing;\n    return standing !== null && send(standing);");
    expect(items).toContain("pane: (sessionId) => latest.current.over({ ...stateFor({ type: \"pane\", sessionId }, latest.current.state) }),");
    // The fix wave's X10: the title is handed the tag of the item the detail lies over and the screen's own way back, which core takes where the two are one item.
    expect(items).toContain("void openPanelItem(session, id, latest.current.shownNow, latest.current.push, latest.current.under, latest.current.back);");
    for (const [name, text] of [["session", session], ["steward", steward]] as const) expect(text, name).toContain("under: props.under, back: props.onBack });");
    expect(shell.match(/under=\{itemUnder\(route\.value, inFront\.value\)\}/g)).toHaveLength(3);
    // A panel is drawn as a chat's pinned panel is: nothing armed, no Context button, never collapsed, waiting while the list says so.
    expect(items).toContain("<Panel screen={panel.screen} armedKey={null} contextOffered={false} contextFront={false} busy={waitDrawn(busy, panel.waits)} collapsed={null}");
    expect(items).toContain("next: panel.next === null ? null : () => hands.markRead(panel.id),");
    expect(items).toContain("notAQuestion: null,");
  });

  it("theFootsAndTheDigestsGoThroughCoreAndTheKeysThroughTheOneTaker", () => {
    // Chat is one function of core's for the button and the key alike; Pane is a push of core's state for it. The foot's two presses ask core first whether
    // the foot may open anything (the fix wave's X2: not in the detail's wait, nor for the later clicks of a double click), and the opening of a chat is
    // begun through the detail's one record of its writes, the button's and the key's alike, so that one is out at a time and the detail's controls wait by it.
    for (const [name, text] of [["session", session], ["steward", steward]] as const) {
      expect(text, name).toContain("const chatOf = keyChat(fleet, what);");
      expect(text, name).toContain("const chat = chatOf === null ? null : (event: MouseEvent): void => {\n"
        + "    if (open.panels.mayOpen(event.detail)) open.run(() => openFleetChat(session, chatOf, shownNow, props.push));\n  };");
      expect(text, name).toContain("if (of !== null) open.run(() => openFleetChat(session, of, shownNow, props.push));");
      expect(text.match(/openFleetChat\(/g), name).toHaveLength(2);
      expect(text, name).not.toContain("void openFleetChat(");
    }
    expect(session).toContain("const pane = paneOf === null ? null : (event: MouseEvent): void => {\n"
      + '    if (open.panels.mayOpen(event.detail)) props.over({ ...stateFor({ type: "pane", sessionId: paneOf.sessionId }, state) });\n  };');
    expect(session).toContain("foot={<DetailFoot pane={props.pane} chat={props.chat} line={props.footLine} waits={waitDrawn(props.busy, props.waits)} />}");
    expect(steward).toContain("<DetailFoot chat={props.chat} line={props.footLine} waits={waitDrawn(props.busy, props.waits)} />;");
    // Each screen hands its foot core's line, and a Chat only for a target that has a session (keyChat): a steward with none has no Chat and no foot.
    expect(session).toContain("pane={pane} chat={chat} onFlag={onFlag} footLine={footLine(fleet, what)}");
    expect(steward).toContain("chat={chat} footLine={footLine(fleet, what)}");
    expect(steward).toContain("const foot = props.chat === null && props.footLine === null ? undefined\n");
    expect(session).toContain("panels={open.shown} waits={open.waits} busy={open.busy}");
    expect(steward).toContain('panels={open.shown} waits={open.waits}\n      digestWaits={open.panels.digestSettles(name) ? "settling" : open.panels.digestWaits(name)} busy={open.busy}');
    // The foot draws each only where it is handed its press, and names no reason: nothing of it is disabled for one (John's rule, J123 and J141).
    expect(parts).toContain('{pane !== null && pane !== undefined && <Button icon="pane" testid="detail-pane" busy={waits} onClick={pane}>{L.pane}</Button>}');
    expect(parts).toContain(': <Button variants={["primary"]} icon="chat" testid="detail-chat" busy={waits} onClick={chat}>{L.chatAction}</Button>}');
    expect(parts).not.toMatch(/FOOT_REASON_ID|describedBy|disabled=\{/);
    expect(topic).toContain('onSteward={(name) => props.over({ ...stateFor({ type: "steward", name }) })}');
    // Digest is the panels' held write, which is handed the click's count and sends nothing inside the wait, for a later click of a double click, or while a
    // Digest is out for the steward (the fix wave's X1); the screen is drawn again when a Digest comes or goes, and draws the button by core's word. Read
    // DIGEST.md is the model's read.
    expect(steward).toContain("const digest = (event: MouseEvent): void => open.run(() => open.panels.digest(name, event.detail));");
    expect(steward).toContain("void signalOf(session.flow.digests).value;");
    expect(steward).toContain('digestWaits={open.panels.digestSettles(name) ? "settling" : open.panels.digestWaits(name)}');
    expect(steward).toContain('<Button testid="steward-digest" busy={props.busy || props.digestWaits} onClick={props.onDigest}>');
    expect(steward).toContain('<Button testid="steward-read-digest" busy={props.waits && "settling"} disabled={digest.reading} onClick={props.onRead}>');
    expect(steward).toContain("const readDigest = (): void => void fleet.readDigest(name);");
    // The page's key listener finds a side screen by one taker, made of core's record of what stands over it; what a key does is sideKey's (keys.test.ts).
    expect(parts).toContain("const taker = takerOf(over, { armed: () => false, act: (action) => sideKey(action, taking.current) });");
    expect(parts).toContain("keys.current = taker;");
    expect(parts).toContain("if (keys.current === taker) keys.current = null;");
    for (const [name, text] of [["session", session], ["steward", steward]] as const) {
      expect(text, name).toContain("useSideKeys(props.keys, open.over, {");
      expect(text, name).toContain("shut: open.shut,\n    send: open.sendSheet,");
      expect(text, name).toContain("const of = keyChat(fleet, what);");
    }
    expect(session).toContain("const of = keyPane(fleet, what);");
    expect(topic).toContain("useSideKeys(props.keys, NOTHING_OVER, {");
  });

  it("noFileOfTheDetailsWritesTheHistoryStartsAWriteOfItsOwnOrComparesAStatus", () => {
    for (const text of [session, steward, topic, items, parts]) {
      expect(text).not.toMatch(/pushState|replaceState|history\./);
      expect(text).not.toMatch(/status\s*===|reason\.code|style=|\.style\./);
      expect(text).not.toMatch(/flow\.write|flow\.answer|steward-chat|header-asker/);
      expect(text).not.toContain("keydown");
      expect(text).not.toMatch(/localStorage|sessionStorage|indexedDB/);
    }
    // The one write a detail's key can come to by itself is the strip's own Undo.
    expect([session, steward, topic].map((text) => text.match(/flow\.undo\(\)/g)?.length)).toEqual([1, 1, 1]);
  });

  it("theRootDrawsTheSideScreenTheEntryNamesAndTitlesThePageByCoresJudgement", () => {
    // The title's second argument is core's judgement, whole: the item's own rule or the side screen's (positronTitled, held by detailScreens.test.ts).
    expect(shell).toContain("const positronOnScreen = positronTitled(itemIsPositron, sideScreenOf(entry.value), session === null ? null : session.fleet);");
    // Since J126 (John's word of 2026-12-03: a badge of 1 stood over an empty list) a paired page's number is how many items its Inbox lists (StreamView.listed); the gateway's badge count is an unpaired page's alone.
    // Which number that is, and the title of it, is core's to say (`carried` of app/nav.ts, held by nav.test.ts). That the root asks core for them with the rows
    // listed and with that judgement, and gives the title and the tab's icon what it is told, is read from the root's text here no longer (audit 48, finding 5): browsers
    // show it. Under hera's counts made 44 and 9 the title carries the rows listed and the icon a drawing, and with nothing listed the word alone and the page's own
    // icon (theTitleTheBadgeAndTheCountsAgree of e2e/look.spec.ts); the icon follows the title's count as it comes, goes and comes again
    // (theTabsIconFollowsTheTitlesCountAsItComesGoesAndComesAgain of e2e/tab-icon.spec.ts); and a Positron item in front titles the page `Positron item`
    // (noTextOfAPositronItemOutlivesItsScreen of e2e/positron.spec.ts).
    expect(shell).toContain("return positronTitled(false, onTop, pairing === null ? null : pairing.fleet);");
    // Each side screen is made anew for the screen the entry names, is handed where the listener looks for the screen on top, and pushes over itself where the page stands.
    for (const made of ["<SessionDetail key={topKey(top)} id={top.id} ", "<StewardDetail key={topKey(top)} name={top.name} ", "<TopicScreen key={topKey(top)} channel={top.channel} "])
      expect(shell, made).toContain(made);
    // Each is also told which item it stands over, as core says (itemUnder; the fix wave's X10).
    expect(shell.match(/push=\{push\} over=\{overHere\} onBack=\{back\} under=\{itemUnder\(route\.value, inFront\.value\)\} pinned=\{pinned\} keys=\{sideKeys\} \/>;/g)).toHaveLength(3);
    expect(shell).toContain('if (route.value.name === "fleet") push({ name: "fleet" }, state);\n    else pushOver(state);');
    expect(shell).toContain("item={item} side={side} fleet={fleet} fleetNav={fleetNav} inspector={inspector} inspectorToggle={inspectorToggle} navToggle={navToggle} />}");
    expect(shell).toContain("over={pushOver} side={side} onBack={back} onGone={toStream}");
    // An item's screen draws the side screen the page hands it in its own place, the pane's among them, and nothing of its own there.
    // Around it the freshness line's room, which the item's own page does not draw (J116), and then what is pinned: what every other route hands a side screen.
    expect(itemScreen).toContain('if (covering !== null) return <>{typeof props.side === "function" && props.side(<>{props.room}{props.pinned}</>)}</>;');
    expect(itemScreen).not.toContain("L.close");
  });
});

// The sample pane's text, and what its capture at the samples' now reads as.
const PANE_TEXT = "$ make test\nok  42 tests";

// The tabs of one browser, each a lease over the test's own locks and
// channel, and a pane's screen model in one of them as the session makes it:
// over a pane model that reads through the fixture's flow and tells its
// tab's lease of each read. `serve` scripts what hera answers a read of the
// pane of `sessionId` with.
async function paneTabs() {
  const { f, clock, flow } = await fleetFixture();
  const locks = new TestLocks(), channel = new TestChannel();
  const serve = (sessionId: string, answer: () => Answer): void => f.on("GET", "/v1/sessions/" + sessionId + "/pane", answer);
  for (const id of [IDS.ares, IDS.andoria]) serve(id, () => ({ status: 200, json: paneBody(id) }));
  // A tab whose page was loaded a hand-over before the case begins, so that its first view reads at once: a lease counts its own making as a letting go
  // (paneLease.ts), and the wait of a page just loaded is paneLease.test.ts's.
  const tab = (): PaneLease => {
    let made = false;
    const lease = new PaneLease({ locks: locks.port(), channel: channel.port(), now: () => (made ? clock.now() : clock.now() - PANE_HANDOVER_MS) });
    made = true;
    return lease;
  };
  // Whether the page may show text, which every model here is handed as its `mayRead`; true until a case says otherwise.
  const may = { value: true };
  const screenIn = (lease: PaneLease, sessionId: string = IDS.ares, host: () => string | null = () => "hera"): PaneScreenModel =>
    new PaneScreenModel({ pane: new PaneModel({ call: (endpoint) => { lease.reading(); return flow.call(endpoint); }, sessionId, sleep: clock.sleep, offlineLine: () => OFFLINE_LINE }),
      lease, sessionId, host, mayRead: () => may.value, timeZone: LA });
  return { clock, serve, tab, screenIn, may };
}

// The pane's body as its screen draws `view`, at its foot unless `more` says otherwise.
function paneBodyOf(view: PaneScreenView | null, more: Partial<PaneBodyDrawnProps> = {}): El[] {
  return expand(PaneBodyDrawn({ view, atFoot: true, onLatest: () => undefined, onShowHere: () => undefined, ...more })) as El[];
}

// The pane's screen of the session `ares` as it draws `view`, its body within it.
function paneScreenOf(view: PaneScreenView | null, more: Partial<PaneScreenDrawnProps> = {}, body: Partial<PaneBodyDrawnProps> = {}): El[] {
  return expand(PaneScreenDrawn({ sessionId: IDS.ares, turn: view === null ? undefined : view.turn, copy: () => undefined, copyLabel: "Copy", onBack: () => undefined,
    name: "ares-pipeline", children: PaneBodyDrawn({ view, atFoot: true, onLatest: () => undefined, onShowHere: () => undefined, ...body }), ...more })) as El[];
}

describe("the pane's screen (S6.9; the design, 7.8; the addendum, 4.14)", () => {
  it("theScreenIsItsBarWhatIsPinnedAndTheOneTextInItsBox", async () => {
    const { tab, screenIn } = await paneTabs();
    const model = screenIn(tab());
    model.setShown(true); await settle();
    const view = model.view.get();
    expect(view).toEqual({ turn: "reading", drawn: { text: PANE_TEXT, cut: false }, asOf: "as of 14:20:05", line: null, elsewhere: null });
    const done: string[] = [];
    const drawn = paneScreenOf(view, { pinned: h("div", { class: "strip" }), onBack: () => void done.push("back"), copy: () => void done.push("copy") });
    expect(drawn).toHaveLength(1);
    const [screen] = drawn as [El];
    expect([screen.tag, screen.props.class, screen.props["data-testid"], screen.props["data-session"], screen.props["data-turn"]]).toEqual(["div", "side", "pane", IDS.ares, "reading"]);
    // The bar, what the frame pins, then the look's wrap, which holds the as-of line and the box: no foot, and no field.
    expect(partsOf(screen)).toEqual(["bar", "strip", "pane-wrap"]);
    const [bar] = screen.children as [El];
    const back = byTestId([bar], "pane-back"), copy = byTestId([bar], "pane-copy");
    expect([bar.tag, back.tag, back.props["aria-label"], back.props.class, (back.children[0] as El).props["data-icon"]]).toEqual(["header", "button", "Back", "btn btn--icon btn--quiet", "back"]);
    const [title] = all([bar], (el) => el.tag === "h1") as [El];
    // The heading names the session beside `Pane` (J63): the word, a space, and the name it is handed, in a span of its own.
    expect([title.props.class, title.props["data-testid"], title.props.tabindex, textOf(title)]).toEqual(["bar-title", "pane-title", -1, "Terminal view ares-pipeline"]);
    // Directly under the title, in the bar, one line says what the screen is (the owner's ruling of 2026-11-30): a picture, which takes no typing.
    const note = byTestId([bar], "pane-note");
    expect([note.tag, note.props.class, textOf(note), bar.children.at(-1)]).toEqual(["p", "pane-note option-reason",
      "A read-only picture of the session's terminal. To type, use the terminal itself.", note]);
    const named = byTestId([title], "pane-session");
    expect([named.tag, textOf(named)]).toEqual(["span", "ares-pipeline"]);
    expect([copy.tag, textOf(copy), copy.props.disabled, (copy.children[0] as El).props["data-icon"]]).toEqual(["button", "Copy", undefined, "copy"]);
    press(back);
    press(copy);
    expect(done).toEqual(["back", "copy"]);
    // Under the bar: when hera captured the text, then the box, a log that takes the focus, with the one `pre`.
    const wrap = byTestId(drawn, "pane-scroll");
    expect(partsOf((screen.children as El[])[2]!)).toEqual(["pane-as-of", "pane"]);
    const asOf = byTestId(drawn, "pane-as-of");
    expect([asOf.tag, asOf.props.class, textOf(asOf)]).toEqual(["p", "pane-as-of", "as of 14:20:05"]);
    expect([wrap.tag, wrap.props.class, wrap.props.tabindex, wrap.props.role, wrap.props["aria-live"]]).toEqual(["div", "pane", 0, "log", "off"]);
    expect((wrap.children as El[]).map((el) => [el.tag, el.props["data-testid"]])).toEqual([["pre", "pane-text"]]);
    // The `pre` holds exactly one run of text, the drawn text as it stands, and says nothing of a cut.
    const text = byTestId(drawn, "pane-text");
    expect([text.children, text.props["data-cut"]]).toEqual([[PANE_TEXT], undefined]);
    // Nothing is typed into a session from here, and nothing of the text is a link: no field, no anchor, and no other control than the bar's two.
    expect(all(drawn, (el) => el.tag === "a" || el.tag === "input" || el.tag === "textarea" || el.tag === "select")).toEqual([]);
    expect(all(drawn, (el) => el.tag === "button").map((el) => el.props["data-testid"])).toEqual(["pane-back", "pane-copy"]);
    for (const absent of ["pane-line", "pane-elsewhere", "pane-show-here", "pane-latest"]) expect(withId(drawn, absent), absent).toEqual([]);
  });

  // J63: what the heading names is core's to say (paneSessionName of
  // core/side/detailScreens.ts), and the screen draws the name it is handed:
  // `Positron item` for a Positron session, and until the fleet has said
  // that the session is none.
  it("thePanesHeadingReadsPaneAndPositronItemForASessionCoreNamesSo", () => {
    const drawn = paneScreenOf(null, { name: "Positron item" });
    const [title] = all(drawn, (el) => el.tag === "h1") as [El];
    expect([title.props["data-testid"], textOf(title), textOf(byTestId([title], "pane-session"))]).toEqual(["pane-title", "Terminal view Positron item", "Positron item"]);
  });

  // X4 of W4's fix wave: the box says that it is a region which scrolls by
  // the keys, by the attribute core names (SCROLL_REGION), on the very
  // element that takes the focus, so that the listener finds it from the
  // focused element and leaves it its arrows and its Space (keys.test.ts).
  // The inspector draws this same body.
  it("thePanesBoxSaysItIsARegionThatScrollsByTheKeys", async () => {
    const named = /^\[([a-z-]+)\]$/.exec(SCROLL_REGION);
    expect(named?.[1]).toBe("data-scroll-region");
    const attribute = named?.[1] ?? "";
    const { tab, screenIn } = await paneTabs();
    const reading = screenIn(tab()), elsewhere = screenIn(tab());
    reading.setShown(true); await settle(); elsewhere.setShown(true); await settle();
    for (const [name, view] of [["reading", reading.view.get()], ["no model", null]] as const) {
      const drawn = paneBodyOf(view);
      const box = byTestId(drawn, "pane-scroll");
      expect([box.props[attribute], box.props.tabindex], name).toEqual(["true", 0]);
      // It is the one element of the body that says so.
      expect(all(drawn, (el) => el.props[attribute] !== undefined), name).toEqual([box]);
    }
    // While another window reads there is no box, and nothing says it scrolls.
    expect(all(paneBodyOf(elsewhere.view.get()), (el) => el.props[attribute] !== undefined)).toEqual([]);
  });

  // Hostile text, an escape sequence and a text past the drawing's bounds
  // reach the page as one run of text of the one `pre`: markup stays its
  // letters, a control character is a mark, and the cut says so.
  it("hostileTextIsOneRunOfTextAndACutSaysSo", async () => {
    const { serve, tab, screenIn } = await paneTabs();
    const hostile = "<img src=x onerror=alert(1)>\n[a](javascript:alert(1))\n\u001b[31mred\n";
    serve(IDS.ares, () => ({ status: 200, json: paneBody(IDS.ares, "first\n".repeat(PANE_DRAW_LINES) + hostile) }));
    const model = screenIn(tab());
    model.setShown(true); await settle();
    const view = model.view.get();
    expect(view.drawn?.cut).toBe(true);
    const drawn = paneBodyOf(view);
    const text = byTestId(drawn, "pane-text");
    expect(text.props["data-cut"]).toBe("true");
    expect(text.children).toEqual([view.drawn?.text]);
    expect(textOf(text).endsWith("<img src=x onerror=alert(1)>\n[a](javascript:alert(1))\n\uFFFD[31mred\n")).toBe(true);
    expect(all(drawn, (el) => ["img", "a", "script", "iframe", "code", "em", "strong"].includes(el.tag))).toEqual([]);
    expect(all(drawn, (el) => el.tag === "pre")).toHaveLength(1);
  });

  // John's rule (J123, J141): what he cannot press is not drawn. Copy stood disabled until the host was known; it is no control of the
  // bar until then, and its room is kept, laid out, hidden from a reader and inert, so that its coming moves nothing of the bar.
  it("copyIsNotDrawnUntilTheSessionsHostIsKnownAndItsRoomIsKept", async () => {
    const { tab, screenIn } = await paneTabs();
    let host: string | null = null;
    const model = screenIn(tab(), IDS.ares, () => host);
    model.setShown(true); await settle();
    // What the screen hands its drawing is the model's own answer at that drawing: no command, no Copy.
    expect(model.attach()).toBeNull();
    const waiting = paneScreenOf(model.view.get(), { copy: null });
    expect(all(waiting, (el) => el.props["data-testid"] === "pane-copy")).toEqual([]);
    const room = byTestId(waiting, "pane-copy-room");
    expect([room.tag, room.props.class, room.props["aria-hidden"], room.props.inert, textOf(room)]).toEqual(["span", "kept-room", "true", true, "Copy"]);
    const [kept] = all([room], (el) => el.tag === "button") as [El];
    expect([kept.props.disabled, kept.props.onClick, kept.props["data-testid"]]).toEqual([true, undefined, undefined]);
    expect(readText("src/styles/base.css")).toMatch(/\.kept-room \{\n  display: contents;\n  visibility: hidden;\n\}/);
    host = "hera";
    expect(model.attach()).toBe("agent-deck session attach " + IDS.ares);
    expect(byTestId(paneScreenOf(model.view.get()), "pane-copy").props.disabled).toBeUndefined();
  });

  // Copy says what became of the copy in the button's own place (John's
  // decision J46): the button reads the word core hands the drawing
  // (CopySaid.label of core/side/copySaid.ts; test/core/side/copySaid.test.ts
  // holds which word and for how long), and is the same button meanwhile,
  // under its own test id, live, and no part is added beside it.
  it("copyReadsTheWordItIsHandedAndTakesAPressWhileAWordIsSaid", async () => {
    const { tab, screenIn } = await paneTabs();
    const model = screenIn(tab());
    model.setShown(true); await settle();
    for (const label of ["Copy", "Copied", "Could not copy."]) {
      const pressed: string[] = [];
      const drawn = paneScreenOf(model.view.get(), { copyLabel: label, copy: () => void pressed.push("copy") });
      const copy = byTestId(drawn, "pane-copy");
      expect([copy.tag, copy.props.class, textOf(copy), copy.props.disabled, copy.props["aria-busy"], (copy.children[0] as El).props["data-icon"]], label)
        .toEqual(["button", "btn", label, undefined, undefined, "copy"]);
      press(copy);
      expect(pressed, label).toEqual(["copy"]);
      // The bar's two controls and no third, and no part under a test id of the word's own.
      expect(all(drawn, (el) => el.tag === "button").map((el) => el.props["data-testid"]), label).toEqual(["pane-back", "pane-copy"]);
      expect(all(drawn, (el) => /^copy-/.test(String(el.props["data-testid"]))), label).toEqual([]);
    }
    // Until the session's host is known there is no Copy, and the room kept for it holds the word it is handed, which is Copy: nothing was copied.
    const waiting = paneScreenOf(model.view.get(), { copy: null });
    expect([all(waiting, (el) => el.props["data-testid"] === "pane-copy"), textOf(byTestId(waiting, "pane-copy-room"))]).toEqual([[], "Copy"]);
  });

  // While a view of another window reads the pane, the other-window line and
  // Show it here stand in the text's place: no box, no text, no pill.
  it("whileAnotherWindowReadsTheLineAndShowItHereStandInTheTextsPlace", async () => {
    const { tab, screenIn } = await paneTabs();
    const first = screenIn(tab()), second = screenIn(tab());
    first.setShown(true); await settle(); second.setShown(true); await settle();
    const view = second.view.get();
    expect([first.view.get().turn, view.turn, view.elsewhere]).toEqual(["reading", "elsewhere", "The terminal view is open in another window."]);
    const done: string[] = [];
    const drawn = paneScreenOf(view, {}, { atFoot: false, onShowHere: () => void done.push("here") });
    expect((drawn[0] as El).props["data-turn"]).toBe("elsewhere");
    const line = byTestId(drawn, "pane-elsewhere"), here = byTestId(drawn, "pane-show-here");
    expect([line.tag, line.props.class, textOf(line)]).toEqual(["p", "empty", "The terminal view is open in another window."]);
    expect([here.tag, textOf(here), here.props.class, here.props.disabled]).toEqual(["button", "Show it here", "btn btn--primary", undefined]);
    press(here);
    expect(done).toEqual(["here"]);
    for (const absent of ["pane-scroll", "pane-text", "pane-as-of", "pane-latest"]) expect(withId(drawn, absent), absent).toEqual([]);
    // Once it has the pane it draws the text, and the first draws the line.
    void second.showHere(); await settle();
    expect(withId(paneBodyOf(first.view.get()), "pane-elsewhere")).toHaveLength(1);
    expect(withId(paneBodyOf(second.view.get()), "pane-elsewhere")).toEqual([]);
  });

  // A view another view of its own tab reads in place of, as the inspector's
  // beside a pane's screen, draws neither the line nor the button: the pane
  // is open in no other window. Nor does a view that shows nothing, or the
  // screen before the session has handed it its model.
  it("aViewDisplacedInItsOwnTabDrawsNeitherTheLineNorTheButton", async () => {
    const { tab, screenIn } = await paneTabs();
    const lease = tab();
    const inspector = screenIn(lease), screen = screenIn(lease, IDS.andoria, () => "andoria-08");
    inspector.setShown(true); await settle(); screen.setShown(true); await settle();
    expect([inspector.view.get().turn, inspector.view.get().elsewhere, screen.view.get().turn]).toEqual(["away", null, "reading"]);
    const hidden = screenIn(tab());
    for (const [name, view] of [["displaced", inspector.view.get()], ["never shown", hidden.view.get()], ["no model", null]] as const) {
      const drawn = paneScreenOf(view);
      expect((drawn[0] as El).props["data-turn"], name).toBe(view === null ? undefined : "away");
      for (const absent of ["pane-elsewhere", "pane-show-here", "pane-text", "pane-as-of", "pane-line", "pane-latest"]) expect(withId(drawn, absent), name + " " + absent).toEqual([]);
      // The box stands, empty.
      expect(byTestId(drawn, "pane-scroll").children, name).toEqual([]);
    }
  });

  // A read that fails leaves the last text in place under its time, and
  // hera's reason as it stands over it, as a status.
  it("aFailedReadsLineStandsOverTheTextThatStays", async () => {
    const { clock, serve, tab, screenIn } = await paneTabs();
    const model = screenIn(tab());
    model.setShown(true); await settle();
    serve(IDS.ares, () => ({ status: 404, json: refusal("not_found", "Session not listed.") }));
    await clock.advance(2_000);
    const view = model.view.get();
    expect([view.line, view.drawn?.text]).toEqual(["Session not listed.", PANE_TEXT]);
    const drawn = paneBodyOf(view);
    expect(partsOf(drawn[0] as El)).toEqual(["pane-as-of", "quote", "pane"]);
    const line = byTestId(drawn, "pane-line");
    expect([line.tag, line.props.class, line.props["data-tone"], line.props.role, textOf(line)]).toEqual(["p", "quote", "attention", "status", "Session not listed."]);
    expect(byTestId(drawn, "pane-text").children).toEqual([PANE_TEXT]);
  });

  // The pill (4.14): while the box holds a text and does not stand at its
  // foot, a button of the look with the pill's class, after the box and never
  // inside what scrolls, which goes back to the foot.
  it("thePillIsDrawnOnlyWhileTheBoxWithItsTextIsOffItsFoot", async () => {
    const { tab, screenIn } = await paneTabs();
    const first = screenIn(tab()), second = screenIn(tab()), never = screenIn(tab());
    first.setShown(true); await settle(); second.setShown(true); await settle();
    const done: string[] = [];
    const drawn = paneBodyOf(first.view.get(), { atFoot: false, onLatest: () => void done.push("latest") });
    expect(partsOf(drawn[0] as El)).toEqual(["pane-as-of", "pane", "btn pill"]);
    const pill = byTestId(drawn, "pane-latest");
    expect([pill.tag, pill.props.type, textOf(pill), (pill.children[0] as El).props["data-icon"]]).toEqual(["button", "button", "Latest", "down"]);
    press(pill);
    expect(done).toEqual(["latest"]);
    expect(withId(paneBodyOf(first.view.get(), { atFoot: true }), "pane-latest")).toEqual([]);
    // No pill over an empty box, nor beside the other-window line.
    expect(withId(paneBodyOf(never.view.get(), { atFoot: false }), "pane-latest")).toEqual([]);
    expect(withId(paneBodyOf(second.view.get(), { atFoot: false }), "pane-latest")).toEqual([]);
  });
});

// Where the pane's box stands against its foot, where a terminal's prompt
// is (S6.9; 4.14): the rule is core's staysAtFoot, and this is what the
// screen does with it, on a box the test moves.
describe("where the pane's box stands (S6.9; the addendum, 4.14)", () => {
  it("theBoxOpensAtItsFootAndFollowsItsTextOnlyWhileItStoodThere", () => {
    const foot = new PaneFoot(), box = { scrollTop: 0, clientHeight: 100, scrollHeight: 100 };
    expect(foot.atFoot.get()).toBe(true);
    // The first text: the box goes to its foot, which the browser holds to the last place there is.
    box.scrollHeight = 500;
    foot.changed(box);
    expect(box.scrollTop).toBe(500);
    box.scrollTop = 400;
    foot.scrolled(box);
    expect(foot.atFoot.get()).toBe(true);
    // More text while it stands there: it follows.
    box.scrollHeight = 700;
    foot.changed(box);
    expect([box.scrollTop, foot.atFoot.get()]).toEqual([700, true]);
    // John scrolls back: the place is his, and more text leaves it where he put it.
    box.scrollTop = 100;
    foot.scrolled(box);
    expect(foot.atFoot.get()).toBe(false);
    box.scrollHeight = 900;
    foot.changed(box);
    expect([box.scrollTop, foot.atFoot.get()]).toEqual([100, false]);
    // Within 2 of the foot is at it (staysAtFoot): a scaled screen's fraction does not take the view off the foot.
    box.scrollTop = 798.5;
    foot.scrolled(box);
    expect(foot.atFoot.get()).toBe(true);
    box.scrollTop = 797;
    foot.scrolled(box);
    expect(foot.atFoot.get()).toBe(false);
  });

  it("theBoxesOwnSizeFollowsTheSameRuleAndThePillGoesToTheFoot", () => {
    const foot = new PaneFoot(), box = { scrollTop: 600, clientHeight: 100, scrollHeight: 700 };
    foot.scrolled(box);
    expect(foot.atFoot.get()).toBe(true);
    // The box grew shorter under a keyboard, or taller: at its foot before, at its foot after.
    box.clientHeight = 60;
    foot.changed(box);
    expect(box.scrollTop).toBe(700);
    // Off its foot it keeps its place through a change of size.
    box.scrollTop = 200;
    foot.scrolled(box);
    box.clientHeight = 100;
    foot.changed(box);
    expect([box.scrollTop, foot.atFoot.get()]).toEqual([200, false]);
    // The pill: to the foot, from wherever it stood.
    foot.latest(box);
    expect([box.scrollTop, foot.atFoot.get()]).toEqual([700, true]);
    foot.latest(null);
    expect(foot.atFoot.get()).toBe(true);
  });

  it("aBoxThatWasEmptiedOrHasGoneOpensAtItsFootAgain", () => {
    const foot = new PaneFoot(), box = { scrollTop: 0, clientHeight: 100, scrollHeight: 700 };
    foot.scrolled(box);
    expect(foot.atFoot.get()).toBe(false);
    // The text was forgotten, as at a purge, with the box at its top: an empty box is at its foot, and the next text opens there.
    box.scrollHeight = 100;
    foot.changed(box);
    expect(foot.atFoot.get()).toBe(true);
    box.scrollHeight = 400;
    foot.changed(box);
    expect(box.scrollTop).toBe(400);
    // The box went, as while another window reads: the next one opens at its foot.
    box.scrollTop = 0;
    foot.scrolled(box);
    expect(foot.atFoot.get()).toBe(false);
    foot.changed(null);
    expect(foot.atFoot.get()).toBe(true);
  });
});

// The pane's screen is wired to core, and holds no rule (Q24; the rulings
// E12, E22): what each rule comes to is held above and in core's own tests
// (pane.test.ts, paneLease.test.ts, session.test.ts, keys.test.ts); here
// only that the screen takes the session's one model, tells it when it is
// shown, and does through it all that it does.
describe("the pane's screen is wired to core and holds no rule (Q24)", () => {
  const pane = readText("src/ui/side/PaneScreen.tsx"), shell = readText("src/ui/App.tsx"), itemScreen = readText("src/ui/item/ItemScreen.tsx");

  it("theScreenTakesTheSessionsOneModelAndTellsItWhenItIsShown", () => {
    // The model is the session's, counted there: taken in an effect of the session and the id, given back once in its cleanup; none is made here, and no client is named.
    expect(pane.match(/session\.openPane\(/g)).toHaveLength(1);
    expect(pane.match(/session\.closePane\(/g)).toHaveLength(1);
    expect(pane).toContain("taken.value = { session, sessionId, model: session.openPane(sessionId, opener.current) };\n    return () => {\n      taken.value = null;\n"
      + "      session.closePane(sessionId);\n    };\n  }, [session, sessionId, taken]);");
    expect(pane).toContain("const model = held !== null && held.session === session && held.sessionId === sessionId ? held.model : null;");
    expect(pane).not.toMatch(/new PaneModel|new PaneScreenModel|new PaneLease|GatewayClient|flow\.call|\.forgetText\(|\.purged\(/);
    // Shown is that the page may show text, said again at each change of that and at each purge.
    expect(pane).toContain("const shows = signalOf(session.shows).value, purges = signalOf(session.purges).value;");
    expect(pane).toContain("model?.setShown(shows);\n  }, [model, shows, purges]);");
    expect(pane.match(/\.setShown\(/g)).toHaveLength(1);
  });

  it("copyShowItHereTheKeysAndTheFootGoThroughCore", () => {
    // Copy is the model's command, read at the press; the bar is drawn again when the fleet learns the host.
    expect(pane).toContain("void signalOf(session.fleet.state).value;");
    // What became of the copy is core's to say (CopySaid, J46): the press hands it the write, and the port's answer is its outcome.
    expect(pane).toContain("const command = model.attach();\n    if (command !== null) void said.copy(() => copyText(command));");
    expect(pane.match(/copyText\(/g)).toHaveLength(1);
    // What the heading names of the session is core's (paneSessionName, J63), read of the fleet's model in each drawing: the screen reads no title of its own.
    expect(pane).toContain("name={paneSessionName(sessionId, session.fleet)}");
    expect(pane.match(/paneSessionName\(/g)).toHaveLength(1);
    expect(pane).not.toMatch(/\.title\b/);
    // The record is this pane's on this screen, made on the page's clock, and is told when the screen goes.
    expect(pane).toContain("const said = useMemo(() => new CopySaid(now, (error) => session.fault(error)), [session, sessionId, now]);");
    expect(pane).toContain("useEffect(() => () => said.gone(), [said]);");
    // Its word is read in the drawing, at each outcome and once more when the word has had its time; the button is handed it.
    expect(pane).toContain("void signalOf(said.changes).value;");
    expect(pane).toContain("copyLabel={said.label()}");
    // The drawing that takes the word away again is the look's one hook's (look/useSettled.ts; W7's Task 27), which is asked for what
    // is left of the word's time. Its three parts are held whole and as one string where the hook is (the residual round's E7;
    // look.test.ts, theOneHookDrawsAScreenAgainOnceAWaitHasHadItsTime), since each alone leaves the word standing until something
    // else draws the screen; here, that the screen calls it, once, and keeps no timer of its own for the word.
    expect(pane).toContain("  void signalOf(said.changes).value;\n  useSettled(() => said.saysFor());\n");
    expect(pane.match(/useSettled\(/g)).toHaveLength(1);
    expect(pane).not.toMatch(/setTimeout|settled/);
    expect(pane).not.toMatch(/L\.copied|L\.couldNotCopy|COPY_SAID_MS/);
    // The clock is the page's own, which the root hands the screen (theRootDrawsThePanesScreenForEveryRouteAndTheLaterScreenIsGone holds the line).
    expect(pane).toContain("onShowHere={() => void model?.showHere()}");
    // The keys: the side screens' one taker, with nothing over the screen, no chat and no pane to open; Escape is Back and Z the strip's Undo (sideKey, keys.test.ts).
    expect(pane).toContain("useSideKeys(props.keys, NOTHING_OVER, {\n    chat: () => false,\n    pane: () => false,\n    back: props.onBack,\n"
      + "    undo: () => void session.flow.undo(),\n    shut: () => false,\n  });");
    expect(pane).toContain("useHeadingFocus(heading);");
    // Where the box stands is one record's, told of each scroll, of each drawing that changed the text or the box, and of the box's own size.
    expect(pane.match(/staysAtFoot\(box\)/g)).toHaveLength(2);
    expect(pane).toContain("useLayoutEffect(() => foot.changed(box.current), [foot, text, boxed]);");
    expect(pane).toContain("const watch = new ResizeObserver(() => foot.changed(element));");
    expect(pane.match(/\.scrollTop = /g)).toHaveLength(2);
    // Nothing of the box's place is put off: the screen sets no timer of its own, the drawing after Copy's word has had its time being
    // the look's hook's, which moves a count and nothing else.
    expect(pane).not.toMatch(/scrollIntoView|scrollTo\(|scrollBy\(|scroll-behavior|setInterval|requestAnimationFrame/);
    expect(pane.match(/setTimeout\(/g)).toBeNull();
  });

  it("theScreenWritesNoHistoryNoStoreAndStartsNoWrite", () => {
    expect(pane).not.toMatch(/pushState|replaceState|history\./);
    expect(pane).not.toMatch(/status\s*===|reason\.code|style=|\.style\./);
    expect(pane).not.toMatch(/flow\.write|flow\.answer|\.send\(|keydown/);
    expect(pane).not.toMatch(/localStorage|sessionStorage|indexedDB/);
    expect(pane.match(/flow\.undo\(\)/g)).toHaveLength(1);
  });

  it("theRootDrawsThePanesScreenForEveryRouteAndTheLaterScreenIsGone", () => {
    expect(shell).toContain("const side = framed && session !== null && top !== null && ((pinned: ComponentChildren) => {");
    expect(shell).toContain("return <PaneScreen key={topKey(top)} sessionId={top.sessionId} itemId={entry.value.item_id ?? null} session={session} now={now} onBack={back} pinned={pinned} keys={sideKeys} />;");
    expect(shell.match(/<PaneScreen /g)).toHaveLength(1);
    expect(itemScreen).not.toMatch(/Later|PaneScreen/);
    expect(listFiles("src/ui/item")).not.toContain("Later.tsx");
    expect(listFiles("src/ui/side")).toContain("PaneScreen.tsx");
  });
});

// The inspector as it draws what core makes of `model` for the item `of`, at
// `nowMs`: the session and the status line read off the item at once, and
// the fleet's part only where the selection has `rested` on that session, as
// the pane itself asks its rest; with `more` in place of its own.
function inspectorOf(model: FleetModel, of: Item | null, rested: boolean, nowMs: number = T0, more: Partial<InspectorDrawnProps> = {}): El[] {
  const read = inspected(of, nowMs, LA), id = rested ? read.sessionId : null;
  return expand(InspectorDrawn({ sessionId: read.sessionId, statusLine: read.statusLine, row: id === null ? null : detailRow(model, id, nowMs, LA),
    line: id === null ? null : shownLine(model, { type: "session", id }), response: id === null ? null : lastResponseView(model, id, nowMs, LA),
    origin: "http://127.0.0.1:7444", pane: null, timeZone: LA, ...more })) as El[];
}

// The sample poll, as the session `sessionId` on `host` asks it.
function askedBy(sessionId: string | null, host: string = "hera"): Item {
  const poll = item("c17-poll");
  return { ...poll, asker: { ...poll.asker, session_id: sessionId, host } };
}

describe("the inspector (S11; the design, section 8)", () => {
  // The sessions of `fleet-every-word` these read, as a session's detail's cases have them.
  const WORDS = { unread: "e0000001-1794100000", cut: "e0000002-1794100000", plain: "e0000003-1794100000", silent: "e0000008-1794100000", napping: "e0000009-1794100000" };
  const STATUS = "Waiting at a menu for 11 min \u00B7 Claude \u00B7 my-sessions";
  // The inspector's one scroller.
  const scrollerOf = (drawn: El[]): El => (drawn[0]!.children as El[])[1]!;

  it("theInspectorIsAnAsideUnderItsNameWithItsBarItsScrollerAndThePanesBody", async () => {
    const model = await detailsOf("fleet-full", [IDS.ares]);
    const { tab, screenIn } = await paneTabs();
    const pane = screenIn(tab());
    pane.setShown(true); await settle();
    const drawn = inspectorOf(model, item("c17-poll"), true, T0, { pane: PaneBodyDrawn({ view: pane.view.get(), atFoot: true, onLatest: () => undefined, onShowHere: () => undefined }) });
    expect(drawn).toHaveLength(1);
    const [aside] = drawn as [El];
    // A pane of the page, named by the inspector's own word, which says which session it shows.
    expect([aside.tag, aside.props.class, aside.props["data-testid"], aside.props["aria-label"], aside.props["data-session"]]).toEqual(["aside", "col inspector", "inspector", "Inspector", IDS.ares]);
    // The bar, the one scroller, then the part that holds the session's pane: the scroller is not the pane's last part.
    expect(partsOf(aside)).toEqual(["bar", "scroll", "inspector-pane"]);
    // That part is named, so that the page tells the inspector's pane from a pane's screen beside it, and holds the look's wrap alone.
    const held = byTestId(drawn, "inspector-pane");
    expect([held.tag, held.props.class, partsOf(held)]).toEqual(["div", "inspector-pane", ["pane-wrap"]]);
    // The bar holds the one heading, the word `Inspector`, and no control: the inspector has no title of its own beyond it.
    const [bar] = aside.children as [El];
    expect([bar.tag, (bar.children as El[]).map((el) => [el.tag, el.props.class, textOf(el)])]).toEqual(["header", [["h2", "bar-title", "Inspector"]]]);
    // The scroller: the item's status line, the session's head, then its last response.
    expect(partsOf(scrollerOf(drawn))).toEqual(["row-mark", "side-head", "side-section"]);
    const status = byTestId(drawn, "inspector-status");
    expect([status.tag, status.props.class, textOf(status)]).toEqual(["p", "row-mark", STATUS]);
    // The pane's body is the pane's screen's own: when it was read, and the one text in its box.
    expect([textOf(byTestId(drawn, "pane-as-of")), byTestId(drawn, "pane-text").children, byTestId(drawn, "pane-scroll").props.role]).toEqual(["as of 14:20:05", [PANE_TEXT], "log"]);
    // Nothing is written or typed from the inspector: it has no button and no field.
    expect(all(drawn, (el) => el.tag === "button" || el.tag === "input" || el.tag === "textarea" || el.tag === "select")).toEqual([]);
    // With no pane drawn, as while the detail shows that session's pane, the scroller is the pane's last part and takes the bottom inset.
    const alone = inspectorOf(model, item("c17-poll"), true);
    expect([partsOf(alone[0]!), withId(alone, "inspector-pane"), withId(alone, "pane-scroll")]).toEqual([["bar", "scroll scroll--last"], [], []]);
  });

  // The status line is the item's, and is drawn at once. Nothing of the
  // fleet is drawn of a session the selection has not rested on, though the
  // model holds its detail: J and K pass over it.
  it("theStatusLineIsDrawnAtOnceAndTheFleetsPartOnlyWhereTheSelectionHasRested", async () => {
    const model = await detailsOf("fleet-full", [IDS.ares]);
    const passing = inspectorOf(model, item("c17-poll"), false);
    expect([passing[0]!.props["data-session"], partsOf(scrollerOf(passing)), textOf(byTestId(passing, "inspector-status"))]).toEqual([IDS.ares, ["row-mark"], STATUS]);
    for (const absent of ["inspector-word", "inspector-reason", "inspector-as-of", "inspector-line", "inspector-last", "inspector-last-heading", "inspector-last-none", "inspector-pane",
      "pane-scroll"])
      expect(withId(passing, absent), absent).toEqual([]);
    // The age in it goes on by the device's clock.
    expect(textOf(byTestId(inspectorOf(model, item("c17-poll"), false, T0 + 60_000), "inspector-status"))).toBe("Waiting at a menu for 12 min \u00B7 Claude \u00B7 my-sessions");
    // An item no session asks, as a notice of the gateway's own, shows its status line alone, and the pane says of no session that it shows it.
    const notice = item("fleet-notice-stall");
    const own = inspectorOf(model, { ...notice, asker: { ...notice.asker, session_id: null } }, true);
    expect(["data-session" in own[0]!.props, partsOf(scrollerOf(own)), textOf(byTestId(own, "inspector-status"))]).toEqual([false, ["row-mark"], "since 14:10"]);
    // An item with no status line draws none, and no empty one; and with no item the inspector is empty under its bar.
    const bare = inspectorOf(model, { ...askedBy(IDS.ares), source: "pane" }, false);
    expect([bare[0]!.props["data-session"], withId(bare, "inspector-status"), scrollerOf(bare).children]).toEqual([IDS.ares, [], []]);
    const none = inspectorOf(model, null, true);
    expect(["data-session" in none[0]!.props, partsOf(none[0]!), scrollerOf(none).children]).toEqual([false, ["bar", "scroll scroll--last"], []]);
  });

  it("theHeadIsTheRowsWordItsReasonAndAsOfWhileItIsGrey", async () => {
    const model = await detailsOf("fleet-full", [IDS.andoria]);
    const of = askedBy(IDS.andoria, "andoria-08"), row = detailRow(model, IDS.andoria, T0, LA)!;
    const drawn = inspectorOf(model, of, true);
    const word = byTestId(drawn, "inspector-word"), head = all(drawn, (el) => el.props.class === "side-head")[0]!;
    // The word is the look's tag with the dot core gives its status, and the reason hera's as it stands.
    expect([word.tag, word.props.class, word.props["data-dot"], textOf(word), textOf(byTestId(drawn, "inspector-reason"))]).toEqual(["span", "tag", "working", "Working", row.reason]);
    expect([head.props["data-grey"], (head.children as El[]).map((el) => el.props.class), withId(drawn, "inspector-as-of")]).toEqual([undefined, ["side-status"], []]);
    // The host, the role's mark and the age are the detail's own head's: the inspector draws a row's word, reason and `as of` alone, and names nothing as a detail does.
    expect([all(drawn, (el) => el.tag === "time"), all(drawn, (el) => String(el.props["data-testid"]).startsWith("detail-"))]).toEqual([[], []]);
    // Grey is said twice and never by a colour alone: by the head's attribute, with the look's muted words, and by when the row was read.
    const old = inspectorOf(model, of, true, T0 + 90_001);
    const grey = all(old, (el) => el.props.class === "side-head")[0]!, asOf = byTestId(old, "inspector-as-of");
    expect([grey.props["data-grey"], (grey.children as El[]).map((el) => el.props.class), asOf.tag, textOf(asOf)]).toEqual(["true", ["side-status row-host", "row-mark"], "p", "as of 14:19"]);
    // A status this build does not know draws no tag, and hera's reason alone.
    const words = await detailsOf("fleet-every-word", [WORDS.napping]);
    const napping = inspectorOf(words, askedBy(WORDS.napping), true);
    expect([withId(napping, "inspector-word"), textOf(byTestId(napping, "inspector-reason")), all(napping, (el) => String(el.props.class).split(" ").includes("tag"))])
      .toEqual([[], "napping until 15:00", []]);
  });

  // The inspector's head says the session's goal as a detail's does, under its own ids, and nothing where the session has none.
  it("theInspectorsHeadSaysTheSessionsGoalAsADetailsDoes", async () => {
    const model = await detailsOf("fleet-full", [IDS.ares]);
    const item = askedBy(IDS.ares), row = detailRow(model, IDS.ares, T0, LA)!;
    expect(withId(inspectorOf(model, item, true), "inspector-goal")).toEqual([]);
    const SINCE = "2026-11-05T19:30:00.000Z";
    const drawn = inspectorOf(model, item, true, T0, { row: { ...row, goalLine: { state: "paused", word: "Paused", tone: "attention", since: SINCE, sinceText: "since 5 Nov 11:30", wait: null } } });
    const goal = byTestId(drawn, "inspector-goal"), word = byTestId(drawn, "inspector-goal-word"), since = byTestId(drawn, "inspector-goal-since");
    expect([goal.props.class, goal.props["data-goal"], textOf(goal), word.props.class, word.props["data-tone"], since.tag, since.props.datetime])
      .toEqual(["side-goal row-mark", "paused", "Goal: Paused since 5 Nov 11:30", "tag", "attention", "time", SINCE]);
    // Under the word and the reason, in the head.
    const head = all(drawn, (el) => el.props.class === "side-head")[0]!;
    expect((head.children as El[]).map((child) => child.props.class)).toEqual(["side-status", "side-goal row-mark"]);
  });

  it("theLastResponseIsDrawnAsADetailsIsUnderTheInspectorsOwnNames", async () => {
    const full = await detailsOf("fleet-full", [IDS.ares]);
    const ares = inspectorOf(full, item("c17-poll"), true);
    const last = byTestId(ares, "inspector-last");
    expect([last.props["data-format"], last.props["data-grey"], last.props.class, textOf(byTestId(ares, "inspector-last-heading")), all([last], (el) => el.tag === "table").length])
      .toEqual(["markdown", undefined, "item-context", "Last response 14:08", 1]);
    // A detail of the same session may stand beside the inspector: no part of the inspector's is named as the detail's is.
    expect(all(ares, (el) => String(el.props["data-testid"]).startsWith("last-response"))).toEqual([]);
    expect(withId(sessionDetail(full, IDS.ares), "last-response")).toHaveLength(1);
    // A grey one says what it is as of, over its text.
    const old = inspectorOf(full, item("c17-poll"), true, T0 + 90_001);
    expect([byTestId(old, "inspector-last").props["data-grey"], byTestId(old, "inspector-last").props.class, withId(old, "inspector-last-as-of").map(textOf)])
      .toEqual(["true", "item-context row-host", ["as of 14:20"]]);
    const words = await detailsOf("fleet-every-word", Object.values(WORDS));
    // Plain text as it stands, in a `pre`; a response hera cut says so; one hera read that has said nothing reads that one line; one hera has not read says nothing.
    const plain = byTestId(inspectorOf(words, askedBy(WORDS.plain), true), "inspector-last");
    expect([plain.props["data-format"], (plain.children as El[]).map((el) => [el.tag, el.props.class, textOf(el)])])
      .toEqual(["plain", [["pre", "mono", "Usage limit reached at **13:58**; it resets at 16:00."]]]);
    expect(withId(inspectorOf(words, askedBy(WORDS.cut), true), "inspector-last-cut").map(textOf)).toEqual(["Last response cut at 64 KB"]);
    const silent = inspectorOf(words, askedBy(WORDS.silent), true);
    expect([withId(silent, "inspector-last-none").map(textOf), withId(silent, "inspector-last"), withId(silent, "inspector-last-heading")]).toEqual([["No last response"], [], []]);
    const unread = inspectorOf(words, askedBy(WORDS.unread), true);
    expect([withId(unread, "inspector-last-none"), withId(unread, "inspector-last")]).toEqual([[], []]);
  });

  it("aFailedReadsLineStandsUnderTheHeadAsADetailsDoes", async () => {
    const model = await detailsOf("fleet-full", [IDS.ares]);
    const drawn = inspectorOf(model, item("c17-poll"), true, T0, { line: "Session not listed." });
    const line = byTestId(drawn, "inspector-line");
    expect([line.tag, line.props.class, line.props.role, line.props["data-tone"], textOf(line)]).toEqual(["p", "quote", "status", "attention", "Session not listed."]);
    expect(partsOf(scrollerOf(drawn))).toEqual(["row-mark", "side-head", "quote", "side-section"]);
    // After a purge the model holds nothing of the session: the status line stays, the item's own, and nothing of the fleet is drawn.
    model.forget();
    const purged = inspectorOf(model, item("c17-poll"), true);
    expect([partsOf(scrollerOf(purged)), purged[0]!.props["data-session"]]).toEqual([["row-mark"], IDS.ares]);
  });

  // The button that shows and hides the inspector: an icon button of the
  // look under the inspector's name, which says which way the switch stands.
  // It is drawn first among a bar's actions, in an item's bar as in a chat's
  // (chat.test.ts) and the frame's own (above), and a bar handed none is as
  // it was.
  it("theButtonSaysWhichWayTheSwitchStandsAndStandsFirstAmongABarsActions", () => {
    const done: string[] = [];
    const toggle = (on: boolean): El => (expand(InspectorToggle({ on, onToggle: () => void done.push("toggle") })) as [El])[0];
    const off = toggle(false);
    expect([off.tag, off.props["data-testid"], off.props.class, off.props["aria-label"], off.props["aria-pressed"], (off.children[0] as El).props["data-icon"], textOf(off)])
      .toEqual(["button", "inspector-toggle", "btn btn--icon btn--quiet", "Inspector", "false", "inspector", ""]);
    expect(toggle(true).props["aria-pressed"]).toBe("true");
    press(off);
    expect(done).toEqual(["toggle"]);
    const nothing = (): void => undefined;
    const bar = (more: object): unknown[] => {
      // An item's bar, whose menu holds Copy id at the least: More is drawn only with a menu that holds something.
      const drawn = expand(ItemBar({ position: "3 of 44", onBack: nothing, onPane: nothing, onPrevious: nothing, onNext: nothing,
        menu: [{ act: "copy", name: "Copy id", danger: false }], menuOpen: false, onMenu: nothing, busy: false, onAct: nothing, ...more })) as El[];
      return (all(drawn, (el) => el.props.class === "bar-actions")[0]!.children as El[]).map((el) => el.props["data-testid"]);
    };
    expect(bar({ inspector: InspectorToggle({ on: true, onToggle: nothing }) })).toEqual(["inspector-toggle", "item-pane", "item-prev", "item-next", "item-menu"]);
    expect([bar({}), bar({ inspector: false })]).toEqual([["item-pane", "item-prev", "item-next", "item-menu"], ["item-pane", "item-prev", "item-next", "item-menu"]]);
    // The freshness line's dot and word (J116), which the page hands the bar in one column, stand first among the actions, at the start of the bar's end.
    const status = h("a", { "data-testid": "freshness" });
    expect(bar({ status })).toEqual(["freshness", "item-pane", "item-prev", "item-next", "item-menu"]);
    expect(bar({ status, inspector: InspectorToggle({ on: true, onToggle: nothing }) })).toEqual(["freshness", "inspector-toggle", "item-pane", "item-prev", "item-next", "item-menu"]);
    expect(bar({ status: false })).toEqual(["item-pane", "item-prev", "item-next", "item-menu"]);
  });
});

// The inspector is wired to core, and holds no rule (Q24; the rulings E22,
// E29 (k) and E31): what each rule comes to is held above and in core's own
// tests (test/core/side/keys.test.ts for its rest, where it is offered and
// drawn, what it reads off the item and when it draws a pane; keys.test.ts
// for its key); that it asks only through its rest is read from the parsed
// source (test/policy/ui.test.ts). Here only that the pane, the root and the
// screens beside it are wired to those functions.
describe("the inspector is wired to core and holds no rule (Q24)", () => {
  const text = readText("src/ui/side/Inspector.tsx"), shell = readText("src/ui/App.tsx");
  const itemScreen = readText("src/ui/item/ItemScreen.tsx"), streamScreen = readText("src/ui/stream/StreamScreen.tsx"), chatScreen = readText("src/ui/chat/ChatScreen.tsx");

  it("theInspectorRestsBeforeItShowsTheFleetASessionAndDrawsWhatCoreMade", () => {
    // One rest for a pairing's session; at each change of the inspected session the wait before is aborted and a new one begun, on the session's own sleep.
    expect(text).toContain("const rest = useMemo(() => new InspectorRest(), [session]);");
    expect(text).toContain("const moved = new AbortController();\n    void rest.rest(selected, session.sleep, moved.signal);\n    return () => moved.abort();\n  }, [rest, selected, session]);");
    // A view of the session's detail stands only from the rest on, counted by the model as any view is, and goes with the selection.
    expect(text).toContain("if (selected !== null && rest.detailed(selected) !== null) {\n      const what: FleetShown = { type: \"session\", id: selected };\n"
      + "      void fleet.show(what);\n      return () => fleet.hide(what);\n    }\n    return undefined;\n  }, [fleet, rest, selected, rested]);");
    expect([text.match(/fleet\.show\(/g)?.length, text.match(/fleet\.hide\(/g)?.length]).toEqual([1, 1]);
    // What is drawn: off the item at once, and of the fleet for the rested session alone, each of core's making.
    expect(text).toContain("const of = inspected(item, nowMs, timeZone);\n  const selected = of.sessionId;");
    expect(text).toContain("const detailed = rest.detailed(selected);");
    expect(text).toContain("const row = detailed === null ? null : detailRow(fleet, detailed, nowMs, timeZone);");
    expect(text).toContain("const line = detailed === null ? null : shownLine(fleet, { type: \"session\", id: detailed }, idle && pane === null);");
    expect(text).toContain("const response = detailed === null ? null : lastResponseView(fleet, detailed, nowMs, timeZone);");
    // It is drawn again at each change of the fleet's model, at each purge and at the rest.
    expect(text).toContain("void signalOf(fleet.state).value;\n  void signalOf(session.purges).value;");
    expect(text).toContain("const rested = signalOf(rest.rested).value;");
  });

  it("thePaneIsThePanesScreensOwnBodyAndNoneWhileTheDetailShowsThatSessionsPane", () => {
    // From the rest on, and only where core says the inspector draws a pane: the body takes the session's one model itself (PaneScreen.tsx), and none is taken while it is not drawn.
    expect(text).toContain("const pane = detailed !== null && item !== null && inspectorShowsPane(detailed, top) ? <PaneBody session={session} sessionId={detailed} itemId={item.id} /> : null;");
    expect(text.match(/<PaneBody /g)).toHaveLength(1);
    expect(text).not.toMatch(/new PaneModel|new PaneScreenModel|new PaneLease|openPane|closePane|GatewayClient|flow\./);
  });

  // P3 of W4's fix wave: the three readers of the offer, the switch the key
  // listener is handed, the button and the drawing, each take whether the
  // window has the room, which the root asks the browser where it asks the
  // layout: at its start, and whenever the answer changes. Which width has
  // the room is core's (INSPECTOR_QUERY, held in test/core/side/
  // keys.test.ts); the root counts nothing, and since the Agenda look's
  // stage 3 reads no width in pixels: each is a media query the browser
  // answers, and tells of only when its answer changes.
  it("theRootReadsTheWindowsRoomWhereItReadsTheLayoutAndHandsItToEveryReaderOfTheOffer", () => {
    expect(shell).toContain("const fits = useSignal(window.matchMedia(INSPECTOR_QUERY).matches);");
    expect(shell).toContain("      layout.value = layoutOf(two.matches, three.matches);\n      fits.value = room.matches;");
    expect(shell).toContain('    for (const asked of [two, three, room]) asked.addEventListener("change", widthChanged);');
    // And asked again at each resize, with the size of type: an engine tells of a changed answer only when it next looks at its queries, which a resize makes it do.
    expect(shell).toContain("    const resized = (): void => {\n      widthChanged();\n      type.value = typeSizeFor(parseFloat(getComputedStyle(document.documentElement).fontSize));\n    };");
    expect(shell).toContain('      for (const asked of [two, three, room]) asked.removeEventListener("change", widthChanged);');
    expect([shell.match(/window\.matchMedia\(/g)?.length, shell.match(/layoutOf\(/g)?.length, shell.match(/widthChanged\(\)/g)?.length, shell.match(/innerWidth/g)]).toEqual([6, 2, 1, null]);
    // No reader of the offer is left that does not take the room, and the root names no width of its own.
    expect([shell.match(/inspectorOffered\(/g)?.length, shell.match(/inspectorOffered\([^)]*, fits\.value\)/g)?.length]).toEqual([2, 2]);
    expect([shell.match(/inspectorDrawn\(/g)?.length, shell.match(/inspectorDrawn\([^)]*, fits\.value\)/g)?.length]).toEqual([1, 1]);
    expect(shell).not.toMatch(/innerWidth\s*[<>=]|\b1_?436\b|\b1_?100\b/);
  });

  it("theInspectorWritesNoHistoryNoStoreAndStartsNoWrite", () => {
    expect(text).not.toMatch(/pushState|replaceState|history\./);
    expect(text).not.toMatch(/status\s*===|reason\.code|style=|\.style\./);
    expect(text).not.toMatch(/localStorage|sessionStorage|indexedDB|keydown/);
    expect(text).not.toMatch(/loadSession|sessionDetail|document\.title/);
  });

  it("theRootHoldsTheSwitchAndDrawsTheInspectorAndItsButtonWhereCoreSays", () => {
    // The switch: a signal of the root's, off at first, turned in one place, by the key and by the button alike.
    expect(shell).toContain("const inspecting = useSignal(false);");
    expect(shell.match(/inspecting\.value = /g)).toHaveLength(1);
    expect(shell).toContain("const turnInspector = (): void => {\n    inspecting.value = !inspecting.value;\n  };");
    expect(shell).toContain("const inspectorSwitch: InspectorSwitch = { offered: () => inspectorOffered(layout.value, route.value.name, fits.value), toggle: turnInspector };");
    // The button is drawn only where the inspector is offered, once, and handed to the item's screen and to the frame.
    expect(shell).toContain("const inspectorToggle = framed && inspectorOffered(layout.value, shown, fits.value) && <InspectorToggle on={inspecting.value} onToggle={turnInspector} />;");
    expect(shell.match(/<InspectorToggle /g)).toHaveLength(1);
    expect(shell).toContain("keys={itemKeys} size={type.value} inspector={inspectorToggle} single={single} />");
    // The pane is drawn while core says so, of the item the detail shows or else the stream's selected row's, as the session holds it.
    expect(shell).toContain("const inspects = framed && session !== null && inspectorDrawn(inspecting.value, layout.value, shown, fits.value);");
    // The item the detail shows is known in the drawing that opens it (inFrontOf of ui/keys.ts, held by keys.test.ts: W7's Task 16), of what the item's screen said of
    // this pass, under the tag it began at and its count (saidUnder; W7's Task 19: the route's own tag follows the pass), and else of what the entry in front names.
    expect(shell).toContain("const front = inFrontOf(route.value, entry.value, saidUnder(inFront.value, beganTag, passCount));");
    expect(shell).toContain("const inspectedId = inspects ? selectedRow(front.itemId, selected.value) : null;");
    expect(shell).toContain("inFront.value = shown === null ? null : { ...shown, under: { tag: beganTag, pass: handed.pass } };");
    expect(shell).toContain("const inspector = inspects && <Inspector session={session} item={inspectedId === null ? null : session.stored(inspectedId)} top={top} now={now} timeZone={timeZone} />;");
    expect(shell.match(/<Inspector /g)).toHaveLength(1);
    // The item's screen says which item is in front by its id, and the stream's screen which row the keys act on, each null once it has gone.
    expect(itemScreen).toContain("page.current.onShows(current === null ? null : { id: shownId, tag: shownId === null ? null : session.stored(shownId)?.tag ?? null, positron });");
    expect(shell).toContain("onSelected={(itemId) => {\n        selected.value = itemId;\n      }} />");
    expect(streamScreen).toContain("telling.current?.(selectedId);\n  }, [selectedId]);\n  useEffect(() => () => telling.current?.(null), []);");
    // The button reaches the item's bar, and a chat's through its screen and its region; and beside it, by the same way, the freshness line's dot and word, which the
    // page draws in one column (J116), where it offers no inspector.
    expect(itemScreen).toContain("busy={holds} onAct={act} inspector={props.inspector} status={props.status} />");
    expect(itemScreen).toContain("      over={props.over} inspector={props.inspector} status={props.status}\n");
    expect(chatScreen).toContain("onBack={props.onBack} onPane={props.onPane} inspector={props.inspector} status={props.status} pinned={props.pinned}");
    expect(chatScreen).toContain("<ChatBar title={props.title} tag={props.tag} onBack={props.onBack} onPane={props.onPane} inspector={props.inspector} status={props.status} "
      + "menuOpen={props.menuOpen}\n        onMenu={props.onMenu}");
  });
});


// W7's Task 26. What each rule comes to is core's, held in test/core/side
// (fleetScreen.test.ts, header.test.ts, visible.test.ts, paneLease.test.ts)
// and test/core/history/screen.test.ts; here what the screens draw of it,
// and that they are wired to it.
describe("the parity pass: a place kept, a line while idle, and what the hooks kept (Task 26)", () => {
  const HIDDEN = "Hidden while this page is idle";
  const read = (name: string): string => readText("src/ui/side/" + name + ".tsx");

  // m24 (by default, pending John's Q20): after an idle purge a pane, a
  // session's and a steward's detail and the inspector stood empty with no
  // word of why. Each says the Fleet's own line, where its own line stands:
  // first, whatever else would stand there, while it holds no text and the
  // page may show none. The History's case is its own screen's
  // (test/core/history/screen.test.ts, test/ui/history.test.ts).
  it("aPaneADetailTheInspectorAndTheHistorySayTheyAreHiddenWhileIdle", async () => {
    // A pane: its view's line, drawn where the line of a failed read is.
    const { clock, serve, tab, screenIn, may } = await paneTabs();
    const pane = screenIn(tab());
    pane.setShown(true); await settle();
    expect([pane.view.get().line, pane.view.get().drawn?.text]).toEqual([null, PANE_TEXT]);
    may.value = false;
    pane.setShown(false);                                                        // as the screen tells it at each change of `shows`
    expect(pane.view.get()).toEqual({ turn: "away", drawn: null, asOf: null, line: HIDDEN, elsewhere: null });
    const body = paneBodyOf(pane.view.get());
    expect(partsOf(body[0] as El)).toEqual(["quote", "pane"]);
    expect([textOf(byTestId(body, "pane-line")), byTestId(body, "pane-line").props.role, byTestId(body, "pane-scroll").children]).toEqual([HIDDEN, "status", []]);
    // It stands before the line of a read that failed, which the model keeps; and goes at the drawing in which the page may read again.
    may.value = true;
    serve(IDS.ares, () => ({ status: 404, json: refusal("not_found", "Session not listed.") }));
    pane.setShown(true);
    expect([pane.view.get().turn, pane.view.get().line]).toEqual(["away", null]);   // before the lock's answer: the page shows text again, and nothing is hidden
    await settle(); await clock.advance(PANE_HANDOVER_MS);                       // its first read, the hand-over after its tab let the lock go
    expect([pane.view.get().turn, pane.view.get().line]).toEqual(["reading", "Session not listed."]);
    may.value = false;
    pane.purged();
    expect(pane.view.get()).toEqual({ turn: "away", drawn: null, asOf: null, line: HIDDEN, elsewhere: null });
    pane.close();

    // A session's detail, a steward's and the inspector: the detail's own line (shownLine), told that the page is idle.
    const { f, model } = await fleetFixture();
    scriptFleet(f, "fleet-full");
    const ares = { type: "session", id: IDS.ares } as const, nix = { type: "steward", name: "nix-steward" } as const;
    await model.show(ares); await model.show(nix);
    expect([shownLine(model, ares, true), shownLine(model, nix, true), shownLine(model, ares, false), shownLine(model, ares)]).toEqual([null, null, null, null]);   // while the model holds the fleet
    model.forget();
    expect([shownLine(model, ares, true), shownLine(model, nix, true)]).toEqual([HIDDEN, HIDDEN]);
    expect([shownLine(model, ares, false), shownLine(model, nix), shownLine(model, { type: "topic", channel: "fleet" })]).toEqual([null, null, null]);
    const detail = sessionDetail(model, IDS.ares, T0, { line: shownLine(model, ares, true) });
    expect([textOf(byTestId(detail, "detail-line")), byTestId(detail, "detail-line").props.role, withId(detail, "detail-head")]).toEqual([HIDDEN, "status", []]);
    const steward = expand(StewardDetailDrawn({ name: "nix-steward", title: detailHeading(nix, null), shown: stewardShown(model, "nix-steward", T0, LA), line: shownLine(model, nix, true),
      panels: [], waits: false, digestWaits: false, busy: false, hands: noHands(), onDigest: () => undefined, onReadDigest: () => undefined, chat: () => undefined,
      footLine: null, origin: "http://127.0.0.1:7444", onBack: () => undefined })) as El[];
    expect(textOf(byTestId(steward, "detail-line"))).toBe(HIDDEN);
    const inspector = inspectorOf(model, askedBy(IDS.ares), true, T0, { line: shownLine(model, ares, true) });
    expect(textOf(byTestId(inspector, "inspector-line"))).toBe(HIDDEN);
    // The line of the snapshot's failed read, which a detail shows while no snapshot is held, stands only on a page that may show text.
    f.on("GET", "/v1/fleet", { fail: true });
    await model.refresh();
    expect([shownLine(model, ares, false), shownLine(model, ares, true)]).toEqual([OFFLINE_LINE, HIDDEN]);
  });

  it("theScreensTellCoreWhetherThePageIsIdle", () => {
    // Idle is the session's `shows`, as on the Fleet's list: the page may show no text.
    for (const name of ["SessionDetail", "StewardDetail"]) {
      expect(read(name), name).toContain("const idle = !signalOf(session.shows).value;");
      expect(read(name), name).toContain("const line = shownLine(fleet, what, idle);");
    }
    // The inspector's own line says it only while it draws no pane, whose body says it under it otherwise: once in the one pane.
    const inspector = read("Inspector");
    expect(inspector).toContain("const idle = !signalOf(session.shows).value;");
    expect(inspector.indexOf("const pane = detailed !== null")).toBeLessThan(inspector.indexOf("const line = detailed === null"));
    expect(readText("src/ui/history/HistoryScreen.tsx")).toContain("const idle = !signalOf(session.shows).value;\n"
      + "  // The rows are drawn from the session's copies with their text, where it holds any: a work session's row then says its title.\n"
      + "  const copies = signalOf(session.rowCopies).value;\n"
      + "  const screen = useMemo(() => historyScreen(view, now(), timeZone, idle, copies), [view, now, timeZone, idle, copies]);");
    // The pane's line is its view's, which core makes with the session's own rule (`mayRead`): the screen adds nothing.
    expect(read("PaneScreen")).toContain('{view !== null && view.line !== null && <p class="quote" data-tone="attention" role="status" data-testid="pane-line">{view.line}</p>}');
    expect(readText("src/core/side/paneScreen.ts")).toContain("line: idleLine({ held: text !== null, idle: !this.#deps.mayRead() }) ?? (this.#turn === \"reading\" ? line : null),");
  });

  // m11, measured first (web/README.md, "A detail's Markdown at a tick"): a
  // session's detail hands its last response's Markdown to core's record of
  // what was made of the text (LastResponseDrawn), so that a tick's drawing
  // is given the element made before and the engine draws nothing of it
  // again. The drawn part takes what it is handed in the Markdown's place,
  // and draws the text itself where it is handed nothing.
  it("aDetailsLastResponseIsDrawnOfWhatWasMadeOfItsText", async () => {
    const model = await detailsOf("fleet-full", [IDS.ares]);
    const made = h("div", { "data-testid": "made-before" }, "kept");
    const kept = sessionDetail(model, IDS.ares, T0, { markdown: made }), own = sessionDetail(model, IDS.ares);
    const holder = byTestId(kept, "last-response");
    expect([holder.props["data-format"], (holder.children as El[]).map((el) => el.props["data-testid"]), all([holder], (el) => el.tag === "table")]).toEqual(["markdown", ["made-before"], []]);
    expect(all([byTestId(own, "last-response")], (el) => el.tag === "table")).toHaveLength(1);
    // A response that is no Markdown is its text, whatever was made before.
    const words = await detailsOf("fleet-every-word", ["e0000003-1794100000"]);
    const plain = byTestId(sessionDetail(words, "e0000003-1794100000", T0, { markdown: made }), "last-response");
    expect((plain.children as El[]).map((el) => el.tag)).toEqual(["pre"]);
    const screen = read("SessionDetail");
    expect(screen).toContain("const drawn = useMemo(() => new LastResponseDrawn<VNode>(), [fleet, id]);");
    expect(screen).toContain("const markdown = drawn.of(response, (text) => <Markdown text={text} origin={location.origin} />);");
    expect(screen).toContain("response={response} markdown={markdown}");
  });

  // The Fleet's list: its scroller tells core's place where it stands at
  // each scroll, with whether the latest drawing is of a snapshot, and the
  // step that gives a place back puts the scroller there. The ref is set in
  // the drawing itself, before the emptied list reaches the page: the scroll
  // that the emptying causes is told as one of a list drawn of no snapshot.
  it("theFleetsScrollerTellsCoreItsPlaceAndIsPutBackWhereCoreSays", () => {
    const screen = read("FleetScreen");
    expect(screen).toContain("const heldNow = useRef(screen.held);\n  heldNow.current = screen.held;");
    expect(screen).toContain("const scrolled = (): void => kept.place.scrolled(scroller.scrollTop, heldNow.current);\n"
      + '    scroller.addEventListener("scroll", scrolled, { passive: true });\n    return () => scroller.removeEventListener("scroll", scrolled);');
    expect(screen).toContain('if (step.type === "restore") {\n      const scroller = list.current?.closest(".scroll") ?? null;\n      if (scroller !== null) scroller.scrollTop = step.offset;\n      return;\n    }');
    expect(screen.match(/\.scrollTop/g)).toHaveLength(2);
  });

  // m13: the observer's rows and the focus's way back are core's records
  // (FleetRowsWatched and FocusReturn of core/side/visible.ts); the screens
  // hand them what the page says and do what they answer.
  it("theObserversRowsAndTheFocussWayBackAreCores", () => {
    const screen = read("FleetScreen"), parts = read("DetailParts");
    expect(screen).toContain("const watched = new FleetRowsWatched<Element>(rows);");
    expect(screen).toContain("for (const entry of entries) watched.crossed(entry.target, entry.isIntersecting);\n      telling.current();");
    expect(screen).toContain("const { watch: began, unwatch: ended } = watch.rows.drew(drawn);\n"
      + "      for (const row of began) watch.observer.observe(row);\n      for (const row of ended) watch.observer.unobserve(row);");
    expect(screen).not.toMatch(/rows\.appeared\(|rows\.disappeared\(|\.on = /);
    expect(parts).toContain("const opener = new FocusReturn(active instanceof HTMLElement ? { control: active, mark: openerMark(active) } : null);");
    expect(parts).toContain("const back = opener.to({ taken: held !== null && held !== document.body, sideStands: document.querySelector(\".side\") !== null, drawn: (control) => control.isConnected });");
    expect(parts).not.toMatch(/opener\.mark === null|opener\.element/);
  });
});
