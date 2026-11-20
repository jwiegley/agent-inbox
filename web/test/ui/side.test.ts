// What the Fleet's screens draw (S10, S11; the look-and-feel addendum, 4.2,
// 4.3 and 4.8): the list with its header, its line, its search and its
// sections; a session's row, a conductor's and a topic's, each part as core
// made it; the table with its three sorting heads; a host's stopped group;
// the sidebar's four entries; and where the frame places them. Vitest runs
// without a DOM: each component here is a function of its props that calls
// no hook, drawn through test/support/vnode.ts, over the screen core makes
// of the samples' fleets. What needs a browser is the end-to-end tests'.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7" and the Stopped group's mark "\u203A".
import { h } from "preact";
import { describe, expect, it } from "vitest";
import type { InboxApp } from "../../src/core/app/inboxApp";
import type { Layout } from "../../src/core/app/layout";
import type { Route } from "../../src/core/app/routes";
import type { ThemeController } from "../../src/core/app/theme";
import type { Connection } from "../../src/core/net/sync";
import { NoticeBoard } from "../../src/core/notice";
import { Cell } from "../../src/core/observe";
import { fleetScreen } from "../../src/core/side/fleetScreen";
import type { FleetScreenModel } from "../../src/core/side/fleetScreen";
import type { FleetRow } from "../../src/core/side/rows";
import type { FleetRowTarget, FleetSort } from "../../src/core/side/sections";
import type { JsonValue } from "../../src/core/wire/json";
import { Frame } from "../../src/ui/Frame";
import { ConductorRow } from "../../src/ui/side/ConductorRow";
import { FleetNav } from "../../src/ui/side/FleetNav";
import { FleetList } from "../../src/ui/side/FleetScreen";
import { SessionRow } from "../../src/ui/side/SessionRow";
import { TestClock } from "../support/clock";
import { fleetFixture, scriptFleet } from "../support/fleetFixture";
import { fleetBody, IDS, readsBody } from "../support/fleetSamples";
import { T0 } from "../support/keys";
import { readText } from "../support/node";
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
    model.rowsShown(onScreen, "list");
    await model.readDue(clock.now());
  }
  const screen = (more: object = {}): FleetScreenModel => fleetScreen({ fleet: model, state: "live", connection: c, health: null, sort: "host", query: "",
    openGroups: new Set(), layout: "three", nowMs: T0, timeZone: LA, idle: false, ...more });
  return { model, screen };
}

// What the list's hands were asked, each as a word.
interface Asked { done: string[] }

// The list drawn of `screen`, with `selected` selected and `query` sought, its hands noting what they are asked.
function list(screen: FleetScreenModel, asked: Asked = { done: [] }, selected: FleetRowTarget | null = null, query: string = ""): El[] {
  return expand(FleetList({
    screen, query, selected, timeZone: LA,
    onQuery: (words: string) => void asked.done.push("query:" + words),
    onSort: (sort: FleetSort) => void asked.done.push("sort:" + sort),
    onToggleGroup: (host: string) => void asked.done.push("group:" + host),
    onOpen: (target: FleetRowTarget) => void asked.done.push("open:" + JSON.stringify(target)),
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
    // The header is the list's first child, one line always; then the room of the one line under it, kept with no line in it; then the search.
    const [header, room] = fleet.children as [El, El];
    expect([header.props["data-testid"], textOf(header)]).toEqual(["fleet-header", "hera 4 \u00B7 remotes 2 \u00B7 clio unreachable 2h"]);
    expect([room.props.class, room.props.role, room.children]).toEqual(["fleet-line row-mark", "status", []]);
    expect(withId(drawn, "fleet-line")).toEqual([]);
    const search = byTestId(drawn, "fleet-search");
    expect([search.tag, search.props.type, search.props["aria-label"], search.props.value, search.props.class]).toEqual(["input", "search", "Search", "", "field"]);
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
    expect(withId(drawn, "session-row").map((row) => row.props["data-session"])).toEqual([IDS.ares, IDS.steward, IDS.positron, IDS.andoria, IDS.clio]);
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
    const [header, room] = fleet.children as [El, El];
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
    const { screen } = await fleetOf("fleet-full", [IDS.ares, IDS.steward, IDS.positron, IDS.andoria, IDS.clio]);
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
    expect(open.props["aria-label"]).toBe(screen().sections.flatMap((section) => (section.type === "needs" ? section.rows : []))[0]!.accessibilityLabel);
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
  // The frame reads nothing of the app or of the theme off Settings.
  const app = {} as unknown as InboxApp, theme = {} as unknown as ThemeController;
  const clock = new TestClock();
  const notices = new NoticeBoard({ setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
  const line = h("div", { "data-testid": "freshness" }), strip = h("div", { "data-testid": "strip" });
  const fleet = h("div", { "data-testid": "fleet" }), fleetNav = h("ul", { "data-testid": "fleet-nav" });
  const handed: unknown[] = [];
  const side = (pinned: unknown): unknown => {
    handed.push(pinned);
    return h("div", { "data-testid": "side-screen" }, pinned as never);
  };
  const frame = (layout: Layout, route: Route, more: object = {}): El[] => expand(Frame({ app, theme, notices, layout, route, freshness: line, strip, fleet, fleetNav, ...more })) as El[];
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
    // On every other route nothing of the Fleet is drawn.
    for (const layout of ["one", "two", "three"] as const) {
      for (const route of [{ name: "stream" }, { name: "history" }, { name: "health" }, { name: "item", tag: "0123456789abcdef" }] as const) {
        const other = frame(layout, route, { side });
        expect([withId(other, "fleet"), withId(other, "fleet-nav"), withId(other, "side-screen")], route.name + " " + layout).toEqual([[], [], []]);
      }
    }
    expect(handed).toEqual([]);
  });

  it("aSideScreenIsGivenTheDetailWholeAndInOneColumnTheOnePane", () => {
    for (const layout of ["two", "three"] as const) {
      const wide = frame(layout, { name: "fleet" }, { side });
      const detail = byTestId(wide, "detail");
      expect([detail.props.class, (detail.children as El[]).map((el) => el.props["data-testid"])], layout).toEqual(["col col--detail", ["side-screen"]]);
      // Beside the list it is handed the strip alone to pin: the list has the freshness line and the notice.
      expect((byTestId(wide, "side-screen").children as El[]).map((el) => el.props.class ?? el.props["data-testid"]), layout).toEqual(["strip"]);
      expect(scrolled(byTestId(wide, "list")), layout).toEqual(["fleet"]);
    }
    const one = frame("one", { name: "fleet" }, { side });
    expect(one.map((pane) => [pane.props.class, pane.props["data-testid"], (pane.children as El[]).map((el) => el.props["data-testid"])])).toEqual([
      ["col col--detail", "detail", ["side-screen"]]]);
    // In the one pane it is handed everything pinned, the strip the last of it; and the list under it is not drawn.
    expect((byTestId(one, "side-screen").children as El[]).map((el) => el.props.class ?? el.props["data-testid"])).toEqual(["freshness", "notice", "strip"]);
    expect(withId(one, "fleet")).toEqual([]);
    // With none handed over, the detail is the frame's own empty pane and the one pane the list.
    for (const none of [false, null, undefined] as const) {
      expect((byTestId(frame("two", { name: "fleet" }, { side: none }), "detail").children as El[]).map((el) => el.props.class ?? el.props["data-testid"]), String(none)).toEqual(["bar", "strip", "scroll scroll--last"]);
      expect(scrolled(byTestId(frame("one", { name: "fleet" }, { side: none }), "list")), String(none)).toEqual(["fleet"]);
    }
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
    expect(screenText).toContain("fleet.rowsShown(rows.told, kept.view);");
    expect(screenText).toContain("fleet.rowsShown([], kept.view);");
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
    expect(shell).toContain("{ fleet: fleetKeys.current, top: sideKeys.current, screen: sideScreenOf(entry.value), layout: layout.value });");
    expect(shell).toContain("keys={fleetKeys}");
    expect(shell).toContain("fleet={fleet} fleetNav={fleetNav} />}");
  });
});
