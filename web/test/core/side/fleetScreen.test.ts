// What the Fleet's screen draws (S10.1, S11; C10.2, C3.7), decided once over
// the fleet's model: its own line under the frame's freshness line, the one
// line under that, the sections in their order, the sort that stands, the
// rows the keys move over and the sessions drawn. Each fleet is read from the
// samples through the fixture's scripted gateway: `fleet-full` at T0, 14:20:05
// in Los Angeles, and `fleet-every-word`, which has a session for each word,
// two stopped ones on hera and a channels' read that was cut. The screen is
// the web's own, so no Swift test names a case here.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7" and the Stopped group's mark "\u203A".
import { describe, expect, it } from "vitest";
import type { Connection } from "../../../src/core/net/sync";
import { detailBeside, FLEET_COLUMNS, fleetListInFront, fleetScreen, FleetKept, FleetPlace, FLEET_NAV, keyChat, keyPane, ListTurn, navSection, rowToBringBack, sectionKey, sortStands } from "../../../src/core/side/fleetScreen";
import type { FleetSection } from "../../../src/core/side/fleetScreen";
import type { FleetRowTarget, FleetSort } from "../../../src/core/side/sections";
import { decodeHealth } from "../../../src/core/wire/health";
import { parseJson } from "../../../src/core/wire/json";
import { fleetFixture, scriptFleet } from "../../support/fleetFixture";
import { IDS } from "../../support/fleetSamples";
import { T0 } from "../../support/keys";

const LA = "America/Los_Angeles";
// The table's three orders (S11), as its headers stand.
const FLEET_SORTS: readonly FleetSort[] = ["host", "status", "lastActivity"];

// A page that hears hera and last synced this moment, with no refusal, no clock's line and no fault.
const c: Connection = { lastHeardMs: T0, lastSyncedMs: T0, refusalLine: null, clockOff: false, fault: null };

// The fleet `name` shown by a model that has read it, and the screen of it at T0 on a wide window, with what a test changes of that.
async function shown(name: "fleet-full" | "fleet-every-word" = "fleet-full") {
  const { f, model } = await fleetFixture();
  scriptFleet(f, name);
  await model.show({ type: "fleet" });
  const screen = (more: object = {}) => fleetScreen({ fleet: model, state: "live", connection: c, health: null, sort: "host", query: "", openGroups: new Set(),
    layout: "three", nowMs: T0, timeZone: LA, idle: false, ...more });
  return { model, screen };
}

// The sections of one type.
function ofType<T extends FleetSection["type"]>(sections: readonly FleetSection[], type: T): Extract<FleetSection, { type: T }>[] {
  return sections.filter((section): section is Extract<FleetSection, { type: T }> => section.type === type);
}

// Every row's `grey` of a section, whatever its rows are.
function greys(section: FleetSection): boolean[] {
  switch (section.type) {
    case "needs":
    case "run": return section.rows.map((row) => row.grey);
    case "conductors": return section.rows.map((one) => one.row.grey);
    case "topics": return section.rows.map((row) => row.grey);
    case "host": return [...section.rows, ...(section.stopped?.rows ?? [])].map((row) => row.grey);
  }
}

describe("the plan's own cases", () => {
  it("theFleetIsItsHeaderAndItsFourSections", async () => {
    const { screen } = await shown();
    const s = screen();
    // The frame's freshness line says the connection (the ruling E18): the Fleet's own line begins at hera's count.
    expect(s.header).toBe("hera 4 \u00B7 remotes 2 \u00B7 clio unreachable 2h");
    expect([s.old, s.line, s.sort, s.sortOffered]).toEqual([false, null, "host", true]);
    expect(s.sections.map((x) => [x.type, "title" in x ? x.title : null]))
      .toEqual([["needs", "Needs you 2"], ["conductors", "Stewards and conductors"], ["topics", "Topics"], ["host", "Sessions \u00B7 hera"],
        ["host", "Sessions \u00B7 andoria-08"], ["host", "Sessions \u00B7 clio"]]);
    const hera = s.sections[3] as Extract<FleetSection, { type: "host" }>;
    expect([hera.name, hera.line, hera.rows.map((r) => r.title), hera.stopped]).toEqual(["hera", "2 archived", ["positron-eval-harness"], null]);
    const conductors = s.sections[1] as Extract<FleetSection, { type: "conductors" }>;
    expect(conductors.rows.map((r) => [r.row.name, r.row.word, r.target])).toEqual([["director", "Idle", { type: "session", id: IDS.director }],
      ["nix-steward", "Needs you", { type: "steward", name: "nix-steward" }]]);
    // A conductor's row is its session's, on that session's host, with the scanner's last pass where the health snapshot gives one: none here.
    expect(conductors.rows.map((r) => [r.row.reason, r.row.line])).toEqual([["at its prompt", "running"],
      ["1 waiting on you", "tick 15 \u00B7 open 6 \u00B7 active 2 \u00B7 last post 19m ago"]]);
    const topics = s.sections[2] as Extract<FleetSection, { type: "topics" }>;
    expect([topics.rows.map((r) => r.name), topics.cut]).toEqual([["+fleet", "+nix-config"], null]);
    expect(s.drawn).toEqual([IDS.steward, IDS.ares, IDS.positron, IDS.andoria, IDS.clio]);
    expect(s.keyRows).toHaveLength(9);
    expect(s.sections.map(sectionKey)).toEqual(["needs", "conductors", "topics", "host:hera", "host:andoria-08", "host:clio"]);
  });

  it("aSortDrawsOneRunAndAPhoneOffersNone", async () => {
    const { screen } = await shown();
    const sorted = screen({ sort: "status" });
    expect(sorted.sort).toBe("status");
    expect(sorted.sections.map((x) => x.type)).toEqual(["needs", "conductors", "topics", "run"]);
    expect((sorted.sections[3] as Extract<FleetSection, { type: "run" }>).rows.map((r) => r.id)).toEqual([IDS.clio, IDS.positron, IDS.andoria]);
    expect(sectionKey(sorted.sections[3]!)).toBe("run");
    expect(sorted.drawn).toEqual([IDS.steward, IDS.ares, IDS.clio, IDS.positron, IDS.andoria]);
    const phone = screen({ sort: "status", layout: "one" });
    expect([phone.sort, phone.sortOffered, phone.sections.filter((x) => x.type === "host").length]).toEqual(["host", false, 3]);
    expect(phone.drawn).toEqual([IDS.steward, IDS.ares, IDS.positron, IDS.andoria, IDS.clio]);
  });

  it("theSearchKeepsWhatMatchesAndTheKeysFollowIt", async () => {
    const { screen } = await shown();
    const s = screen({ query: "nix" });
    expect(s.sections.map((x) => x.type)).toEqual(["needs", "conductors", "topics"]);
    expect(s.keyRows).toEqual([{ type: "session", id: IDS.steward }, { type: "steward", name: "nix-steward" }, { type: "topic", channel: "nix-config" }]);
    expect(s.drawn).toEqual([IDS.steward]);
    // The count in the heading is of the rows the search kept.
    expect(ofType(s.sections, "needs").map((x) => x.title)).toEqual(["Needs you 1"]);
  });

  it("aStoppedGroupIsClosedUntilItIsOpenedAndACutIsSaid", async () => {
    const { screen } = await shown("fleet-every-word");
    const closed = ofType(screen().sections, "host").find((x) => x.name === "hera")!;
    expect(closed.stopped).toEqual({ title: "Stopped 2 \u203A", open: false, rows: [] });
    const open = ofType(screen({ openGroups: new Set(["hera"]) }).sections, "host").find((x) => x.name === "hera")!;
    expect([open.stopped?.title, open.stopped?.open, open.stopped?.rows.map((r) => r.title)]).toEqual(["Stopped 2 \u203A", true, ["w-stopped", "w-queued"]]);
    expect(open.stopped?.rows[1]?.reason).toBe("queued; starts when its group has room");
    // A group that is closed is no row of the keys', and one that is open is.
    expect([screen().keyRows.length, screen({ openGroups: new Set(["hera"]) }).keyRows.length]).toEqual([11, 13]);
    // The channels' read was cut: the section stands with no row, and says so.
    const [topics] = ofType(screen().sections, "topics");
    expect([topics?.title, topics?.rows, topics?.cut]).toEqual(["Topics", [], "Topics cut at 8 KB"]);
    // A status this build does not know has no word and no dot, and its reason as served.
    const unknown = closed.rows.find((r) => r.title === "w-new")!;
    expect([unknown.word, unknown.dot, unknown.status, unknown.reason]).toEqual([null, null, "napping", "napping until 15:00"]);
    // A steward with no session opens its detail all the same, and reads that it does not run.
    expect(ofType(screen().sections, "conductors")[0]?.rows.map((r) => [r.row.name, r.row.word, r.row.line, r.target]))
      .toEqual([["quiet-steward", null, "not running", { type: "steward", name: "quiet-steward" }]]);
  });

  it("anOldSnapshotAndAnEmptyOfflineFleetSayWhatTheyAre", async () => {
    const { model, screen } = await shown();
    const old = screen({ nowMs: T0 + 90_001, state: "backoff" });
    expect(old.old).toBe(true);
    expect(old.header).toBe("as of 14:20 \u00B7 hera 4 \u00B7 remotes 2 \u00B7 clio unreachable 2h");
    expect(old.sections.flatMap(greys)).toEqual(new Array(9).fill(true));
    expect(old.line).toBeNull();                                           // the header says it
    expect(screen({ nowMs: T0 + 90_000, state: "backoff" }).old).toBe(false);
    model.forget();
    const empty = screen({ state: "backoff" });
    expect([empty.sections, empty.header, empty.old, empty.line]).toEqual([[], "", false, "Nothing to show while hera is unreachable"]);
    expect([empty.keyRows, empty.drawn]).toEqual([[], []]);
  });

  // The ruling E20: under a fault, a refusal or the clock's line hera is
  // reached, so the list does not say that it is unreachable; the freshness
  // line says what stands.
  it("anEmptyFleetUnderAFaultARefusalOrTheClocksLineDoesNotSayUnreachable", async () => {
    const { model, screen } = await shown();
    model.forget();
    expect(screen({ state: "backoff", connection: { ...c, fault: "decode" } }).line).toBeNull();
    expect(screen({ state: "backoff", connection: { ...c, refusalLine: "This device was revoked." } }).line).toBeNull();
    expect(screen({ state: "backoff", connection: { ...c, clockOff: true } }).line).toBeNull();
    expect(screen({ state: "live" }).line).toBeNull();
    for (const state of ["backoff", "syncing", "connecting"] as const)
      expect(screen({ state }).line, state).toBe("Nothing to show while hera is unreachable");
  });

  // The ruling E19: after an idle purge on a visible page nothing is read
  // again until John touches it, and the list says so, first.
  it("anIdlePageWithNothingHeldSaysThatItIsHidden", async () => {
    const { model, screen } = await shown();
    expect(screen({ idle: true }).line).toBeNull();                        // a snapshot is held: the rows stand
    model.forget();
    expect(screen({ idle: true }).line).toBe("Hidden while this page is idle");
    expect(screen({ idle: true, state: "backoff" }).line).toBe("Hidden while this page is idle");
    expect(screen({ idle: true }).sections).toEqual([]);
  });

  // A conductor's line reads the scanner's last pass off the health snapshot.
  it("aConductorsLineReadsTheScannersLastPassOffTheHealthSnapshot", async () => {
    const { screen } = await shown();
    const health = decodeHealth(parseJson('{"scanner":{"last_pass_at":"2026-11-07T22:19:25.000Z","last_pass_ok":true,"silent_s":40,"hosts_ok":[],"hosts_failed":[]}}'));
    const [conductors] = ofType(screen({ health }).sections, "conductors");
    expect(conductors?.rows[0]?.row.line).toBe("running \u00B7 last scan 40 s ago");
  });

  // What the sidebar's four entries lead to, among the sections drawn.
  it("theSidebarsEntriesLeadToTheSectionsDrawn", async () => {
    const { screen } = await shown();
    expect(FLEET_NAV.map((one) => [one.entry, one.label])).toEqual([["needs", "Needs you"], ["conductors", "Stewards and conductors"], ["topics", "Topics"],
      ["hosts", "Hosts"]]);
    const keys = screen().sections.map(sectionKey);
    expect(FLEET_NAV.map((one) => navSection(one.entry, keys))).toEqual(["needs", "conductors", "topics", "host:hera"]);
    // Under a sort the hosts' sessions are one run; and a section that is not drawn leads nowhere.
    expect(navSection("hosts", screen({ sort: "status" }).sections.map(sectionKey))).toBe("run");
    expect(FLEET_NAV.map((one) => navSection(one.entry, []))).toEqual([null, null, null, null]);
    expect(navSection("hosts", screen({ query: "nix" }).sections.map(sectionKey))).toBeNull();
  });

  // The table's four columns, three of which sort; the heading sorted by says which way, the newest first for the last activity.
  it("theTablesColumnsAreFourAndTheOneSortedBySaysWhichWay", () => {
    expect(FLEET_COLUMNS).toEqual([{ title: "Status", sort: "status" }, { title: "Sessions", sort: null }, { title: "Host", sort: "host" },
      { title: "Last activity", sort: "lastActivity" }]);
    expect(FLEET_SORTS.map((sort) => FLEET_SORTS.map((column) => sortStands(sort, column)))).toEqual([
      ["ascending", "none", "none"], ["none", "ascending", "none"], ["none", "none", "descending"]]);
  });

  // What of the screen outlives its drawing (the ruling E27): a tab's own, made anew for each pairing.
  it("whatTheScreenKeepsBeginsAsAHostsOrderWithNothingSoughtOpenedOrSelected", () => {
    const kept = new FleetKept();
    expect([kept.sort.get(), kept.query.get(), [...kept.openGroups.get()], kept.selection.selected.get()]).toEqual(["host", "", [], null]);
    kept.toggleGroup("hera");
    kept.toggleGroup("clio");
    expect([...kept.openGroups.get()]).toEqual(["hera", "clio"]);
    kept.toggleGroup("hera");
    expect([...kept.openGroups.get()]).toEqual(["clio"]);
    expect(new FleetKept().view).toBe(kept.view);
  });

  // The list is in front but under a side screen in the one column.
  it("theListIsInFrontButUnderASideScreenInTheOneColumn", () => {
    const side = { type: "session", id: IDS.ares } as const;
    expect([fleetListInFront("one", null), fleetListInFront("one", side), fleetListInFront("two", side), fleetListInFront("three", side), fleetListInFront("three", null)])
      .toEqual([true, false, true, true, true]);
  });

  // What the detail beside the list shows of the fleet, by which the list's selection is kept: nothing in the one column, and nothing for a pane.
  it("theDetailBesideTheListShowsASessionAStewardOrATopicFromTwoColumns", () => {
    const session = { type: "session", id: IDS.ares } as const;
    expect([detailBeside("one", session), detailBeside("two", session), detailBeside("three", { type: "steward", name: "nix-steward" }),
      detailBeside("three", { type: "topic", channel: "fleet" }), detailBeside("three", { type: "pane", sessionId: IDS.ares }), detailBeside("three", null)])
      .toEqual([null, session, { type: "steward", name: "nix-steward" }, { type: "topic", channel: "fleet" }, null, null]);
  });

  // What C and P open from the list (S11): the chat of a session or of a
  // steward's session, and a session's pane; nothing for a steward with no
  // session, which has nobody to chat with, for a steward's pane, for a
  // topic, and for what the fleet does not list.
  it("cOpensTheChatOfASessionOrAStewardsSessionAndPASessionsPaneAlone", async () => {
    const { model } = await shown();
    expect(keyChat(model, { type: "session", id: IDS.andoria })).toEqual({ chatSession: IDS.andoria, positron: false, pane: { sessionId: IDS.andoria, host: "andoria-08" } });
    expect(keyChat(model, { type: "steward", name: "nix-steward" })).toEqual({ chatSession: IDS.steward, positron: false, pane: null });
    expect(keyPane(model, { type: "session", id: IDS.positron })).toEqual({ sessionId: IDS.positron, host: "hera" });
    expect([keyPane(model, { type: "steward", name: "nix-steward" }), keyPane(model, { type: "topic", channel: "fleet" }), keyChat(model, { type: "topic", channel: "fleet" }),
      keyChat(model, { type: "session", id: "ffffffff-1790000000" }), keyPane(model, { type: "session", id: "ffffffff-1790000000" }), keyChat(model, { type: "fleet" })])
      .toEqual([null, null, null, null, null, null]);
    const words = await shown("fleet-every-word");
    expect([keyChat(words.model, { type: "steward", name: "quiet-steward" }), keyPane(words.model, { type: "steward", name: "quiet-steward" })]).toEqual([null, null]);
  });
});

// X8 of W4's fix wave (S11, m7; a twin of Q19, the stream's place): in one
// column the frame draws a side screen in the list's place, so Back makes a
// new list in a new scroller, which stands at its top. The selected row is
// then owed its place once: the screen brings it to the centre of the
// scroller, and gives its control the focus where nothing has it, as in
// WebKit, where a tapped button took none. The list is drawn again at every
// tick of the fleet's clock, so the place is spent here, before the row
// moves, and no later drawing pulls the scroller back.
describe("the fix wave of W4: a list made anew returns to its selected row, once (X8)", () => {
  const ARES: FleetRowTarget = { type: "session", id: IDS.ares }, NIX: FleetRowTarget = { type: "steward", name: "nix-steward" };
  const TOPIC: FleetRowTarget = { type: "topic", channel: "fleet" };
  const ROWS: readonly FleetRowTarget[] = [ARES, NIX, TOPIC];
  const drawn = { rows: ROWS, held: true, focusNowhere: false };

  it("aListMadeAnewArrivesAtItsSelectedRowOnce", () => {
    for (const selected of ROWS) {
      const place = new FleetPlace();
      place.made();
      expect(place.step({ ...drawn, selected }), selected.type).toEqual({ type: "arrive", target: selected, focus: false });
      // The place is spent: the drawings that follow, one at each tick, move nothing, whatever is selected by then.
      expect([place.step({ ...drawn, selected }), place.step({ ...drawn, selected: TOPIC }), place.step({ ...drawn, selected: null })], selected.type)
        .toEqual([{ type: "none" }, { type: "none" }, { type: "none" }]);
      // The next list made anew owes it again.
      place.made();
      expect(place.step({ ...drawn, selected }).type, selected.type).toBe("arrive");
    }
    // The row is found as rows are the same: by its kind and its identifier, in another object.
    const place = new FleetPlace();
    place.made();
    expect(place.step({ ...drawn, selected: { type: "session", id: IDS.ares } })).toEqual({ type: "arrive", target: { type: "session", id: IDS.ares }, focus: false });
    // What the page keeps for the list holds one place, the list's own.
    const kept = new FleetKept();
    expect(kept.place).toBeInstanceOf(FleetPlace);
    kept.place.made();
    kept.selection.select(NIX);
    expect(kept.place.step({ ...drawn, selected: kept.selection.selected.get() })).toEqual({ type: "arrive", target: NIX, focus: false });
  });

  it("thePlaceWaitsForTheFirstSnapshot", () => {
    const place = new FleetPlace();
    place.made();
    // Before the first read after the mount, and after a purge, no row is drawn yet: the place stays owed, at every such drawing.
    for (let n = 0; n < 3; n += 1) expect(place.step({ selected: ARES, rows: [], held: false, focusNowhere: true })).toEqual({ type: "wait" });
    expect(place.step({ selected: ARES, rows: ROWS, held: true, focusNowhere: true })).toEqual({ type: "arrive", target: ARES, focus: true });
    expect(place.step({ selected: ARES, rows: ROWS, held: true, focusNowhere: true })).toEqual({ type: "none" });
  });

  it("aRowThatHasGoneSpendsThePlace", () => {
    // A snapshot is held and the selected row is not among the rows: it has gone, or a search hides it. Nothing moves, then or later.
    for (const rows of [[NIX, TOPIC], []] as (readonly FleetRowTarget[])[]) {
      const place = new FleetPlace();
      place.made();
      expect(place.step({ selected: ARES, rows, held: true, focusNowhere: true })).toEqual({ type: "none" });
      expect(place.step({ selected: ARES, rows: ROWS, held: true, focusNowhere: true })).toEqual({ type: "none" });
    }
    // With no row selected nothing is owed either, and a row selected later is not moved to: the key or the press that selects it leaves it where John put it.
    const none = new FleetPlace();
    none.made();
    expect([none.step({ ...drawn, selected: null }), none.step({ selected: null, rows: [], held: false, focusNowhere: true })]).toEqual([{ type: "none" }, { type: "none" }]);
    expect(none.step({ ...drawn, selected: ARES })).toEqual({ type: "none" });
  });

  it("nothingIsOwedWithoutAMount", () => {
    const place = new FleetPlace();
    expect([place.step({ ...drawn, selected: ARES }), place.step({ selected: ARES, rows: [], held: false, focusNowhere: true }), place.step({ ...drawn, selected: null })])
      .toEqual([{ type: "none" }, { type: "none" }, { type: "none" }]);
    // A list made twice before its first drawing owes one place.
    place.made();
    place.made();
    expect([place.step({ ...drawn, selected: ARES }).type, place.step({ ...drawn, selected: ARES }).type]).toEqual(["arrive", "none"]);
  });

  it("theRowTakesTheFocusOnlyWhereNothingHasIt", () => {
    for (const focusNowhere of [true, false]) {
      const place = new FleetPlace();
      place.made();
      expect(place.step({ selected: NIX, rows: ROWS, held: true, focusNowhere })).toEqual({ type: "arrive", target: NIX, focus: focusNowhere });
    }
    // What has the focus is read at the drawing that arrives, not at one that waited.
    const place = new FleetPlace();
    place.made();
    expect(place.step({ selected: NIX, rows: [], held: false, focusNowhere: true })).toEqual({ type: "wait" });
    expect(place.step({ selected: NIX, rows: ROWS, held: true, focusNowhere: false })).toEqual({ type: "arrive", target: NIX, focus: false });
  });

  // Whether the screen is drawn of a snapshot is the screen's own to say: by it the place waits and the selection is kept (FleetSelection.follow).
  it("theScreenSaysWhetherItIsDrawnOfASnapshot", async () => {
    const { model, screen } = await shown();
    expect([screen().held, screen({ query: "no such session" }).held, screen({ query: "no such session" }).keyRows]).toEqual([true, true, []]);
    model.forget();
    expect([screen().held, screen({ idle: true }).held, screen().keyRows]).toEqual([false, false, []]);
  });
});

// W7's Task 26 (W4's parked `the Fleet's list keeps its scroll offset across
// a purge, and with no row selected`): a purge takes the snapshot, the list
// then draws no row, and its scroller, emptied, falls to its top. The place
// keeps where the scroller stood, a number and nothing hera served, and
// gives it back once, at the first drawing of a snapshot again, whether or
// not a row is selected: the list was not made anew, so no row is owed the
// centre. The screen tells the place of each scroll, with whether the list
// is then drawn of a snapshot: what the emptied scroller says is not John's
// place.
describe("the parity pass: the list's place is kept across a purge (Task 26)", () => {
  const ARES: FleetRowTarget = { type: "session", id: IDS.ares }, NIX: FleetRowTarget = { type: "steward", name: "nix-steward" };
  const ROWS: readonly FleetRowTarget[] = [ARES, NIX];
  const held = { rows: ROWS, held: true, focusNowhere: true }, purged = { rows: [], held: false, focusNowhere: true };

  it("theListsPlaceIsKeptAcrossAPurgeWithNoRowSelected", () => {
    for (const selected of [null, ARES]) {
      const of = selected === null ? "no row selected" : "a row selected";
      const place = new FleetPlace();
      // A list long shown, its mount's own place spent at its first drawing.
      place.made();
      place.step({ ...held, selected: null });
      place.scrolled(120, true);
      place.scrolled(640, true);
      // The purge: the list is drawn of no snapshot, and its emptied scroller says that it stands at its top.
      expect(place.step({ ...purged, selected }), of).toEqual({ type: "none" });
      place.scrolled(0, false);
      expect(place.step({ ...purged, selected }), of).toEqual({ type: "none" });
      // The snapshot returns: the scroller is put where John left it, and the selected row is brought nowhere.
      expect(place.step({ ...held, selected }), of).toEqual({ type: "restore", offset: 640 });
    }
    // A list that was never scrolled has no place to give back, and one that stood at its top is put there.
    const still = new FleetPlace();
    still.made();
    expect([still.step({ ...held, selected: null }), still.step({ ...purged, selected: null }), still.step({ ...held, selected: null })])
      .toEqual([{ type: "none" }, { type: "none" }, { type: "none" }]);
    still.scrolled(300, true);
    still.scrolled(0, true);
    expect([still.step({ ...purged, selected: null }), still.step({ ...held, selected: null })]).toEqual([{ type: "none" }, { type: "restore", offset: 0 }]);
    // What the page keeps for the list holds it: a number, and no word of a session.
    const kept = new FleetKept();
    kept.place.made();
    kept.place.step({ ...held, selected: null });
    kept.place.scrolled(77, true);
    kept.place.step({ ...purged, selected: null });
    expect(kept.place.step({ ...held, selected: null })).toEqual({ type: "restore", offset: 77 });
  });

  it("andIsGivenBackOnce", () => {
    const place = new FleetPlace();
    place.made();
    place.step({ ...held, selected: NIX });
    place.scrolled(640, true);
    place.step({ ...purged, selected: NIX });
    expect(place.step({ ...held, selected: NIX })).toEqual({ type: "restore", offset: 640 });
    // The drawings that follow, one at each tick, move nothing: John scrolls on from there.
    expect([place.step({ ...held, selected: NIX }), place.step({ ...held, selected: null })]).toEqual([{ type: "none" }, { type: "none" }]);
    place.scrolled(900, true);
    expect(place.step({ ...held, selected: NIX })).toEqual({ type: "none" });
    // The next purge keeps the newer place, once again.
    place.step({ ...purged, selected: NIX });
    expect([place.step({ ...held, selected: NIX }), place.step({ ...held, selected: NIX })]).toEqual([{ type: "restore", offset: 900 }, { type: "none" }]);
    // A list made anew stands in a new scroller: the old one's place is not its own. Its selected row is owed the centre, as ever, and with none selected nothing moves.
    for (const selected of [NIX, null]) {
      const anew = new FleetPlace();
      anew.made();
      anew.step({ ...held, selected: null });
      anew.scrolled(640, true);
      anew.step({ ...purged, selected });
      anew.made();
      expect(anew.step({ ...purged, selected }), String(selected?.type)).toEqual(selected === null ? { type: "none" } : { type: "wait" });
      expect(anew.step({ ...held, selected }), String(selected?.type)).toEqual(selected === null ? { type: "none" } : { type: "arrive", target: NIX, focus: true });
      expect(anew.step({ ...held, selected }), String(selected?.type)).toEqual({ type: "none" });
    }
  });
});

// One pane over both columns (the README's section of that name): alone the
// Fleet's list ends over the foot band, and beside a detail it runs to the
// window's foot, so a row that stood at the list's foot beside its detail is
// out of the scroller's box once John steps back. The selected row is then
// brought back, in the one drawing that follows the pane's change, and only
// where it is not seen; no other drawing brings anything, whatever is seen.
describe("the selected row is brought back when the list's pane changes its box", () => {
  const session: FleetRowTarget = { type: "session", id: "s-1" }, steward: FleetRowTarget = { type: "steward", name: "nix-steward" };
  it("theSelectedRowThatIsOutOfSightIsBroughtBackOnlyInTheDrawingThatChangedThePane", () => {
    const asked: FleetRowTarget[] = [];
    const sight = (seen: boolean) => (target: FleetRowTarget): boolean => {
      asked.push(target);
      return seen;
    };
    for (const selected of [session, steward]) {
      expect(rowToBringBack(true, selected, sight(false)), selected.type).toEqual(selected);
      expect(rowToBringBack(true, selected, sight(true)), selected.type).toBeNull();
      // A drawing that changed nothing brings nothing, the row out of sight or not: hera's drawings never move the list.
      expect([rowToBringBack(false, selected, sight(false)), rowToBringBack(false, selected, sight(true))], selected.type).toEqual([null, null]);
    }
    // The page is asked what is seen only of the selected row, and only in a drawing that changed the pane.
    expect(asked).toEqual([session, session, steward, steward]);
    // With no row selected nothing is brought, and nothing is asked.
    expect([rowToBringBack(true, null, sight(false)), rowToBringBack(false, null, sight(false))]).toEqual([null, null]);
    expect(asked).toHaveLength(4);
  });

  // The list's pane turns between its two boxes only by John's own act, and
  // its rows then wait the settle time (J117, J139): the first drawing is no
  // turn; a drawing that leaves the pane as it stood, hera's, is none and
  // begins no wait; a turn says so once, and the wait is SETTLE_MS of the
  // page's clock from that drawing, to the last millisecond; a turn back
  // inside the wait begins it anew; and a clock set back ends it.
  it("theRowsWaitTheirSettleTimeFromTheDrawingInWhichTheListsPaneTurned", () => {
    const turn = new ListTurn();
    expect([turn.left(1_000), turn.drew(true, 1_000), turn.left(1_000)]).toEqual([null, false, null]);
    expect([turn.drew(true, 5_000), turn.left(5_000)]).toEqual([false, null]);
    // A row opened: the list goes to its own column.
    expect([turn.drew(false, 10_000), turn.left(10_000), turn.left(10_001), turn.left(10_299)]).toEqual([true, 300, 299, 1]);
    // hera's drawings meanwhile are no turn and move no wait.
    expect([turn.drew(false, 10_100), turn.left(10_100)]).toEqual([false, 200]);
    expect([turn.left(10_300), turn.left(10_100)]).toEqual([null, null]);
    // A step back: both columns again; and a row opened inside that wait begins it anew.
    expect([turn.drew(true, 20_000), turn.left(20_250)]).toEqual([true, 50]);
    expect([turn.drew(false, 20_250), turn.left(20_250), turn.left(20_549), turn.left(20_550)]).toEqual([true, 300, 1, null]);
    // A clock set back inside a wait ends it: no control waits for longer than the settle time.
    expect([turn.drew(true, 30_000), turn.left(29_000), turn.left(30_100)]).toEqual([true, null, null]);
  });
});
