// The Fleet's sections, its three sorts, its search, and the rows the keys
// move over (C3.7's sections, S10.1, S11), over C3.7's example fleet and the
// fleet of every status word. Every expected value is written out here or
// read off a sample: `fleet-full` has ares-pipeline and nix-steward's session
// waiting on John, the director's session, a Positron session at work on
// hera, one on andoria-08 and one on clio, which is unreachable;
// `fleet-every-word` has twelve sessions, one for each word, one of a status
// no build lists (`napping`, titled w-new) and two stopped, and a steward
// with no session.
import { describe, expect, it } from "vitest";
import { chatAndPane, keyRowTarget, keyRows, makeSections, matching, others, rowNamed, run, sameTarget, sessionsDrawn, sortOffered,
  sortTitle, sorted, targetOf } from "../../../src/core/side/sections";
import type { FleetRowTarget, FleetSections, FleetSort } from "../../../src/core/side/sections";
import { shownKey } from "../../../src/core/side/shown";
import type { FleetShown } from "../../../src/core/side/shown";
import { decodeFleetSnapshot } from "../../../src/core/wire/fleet";
import type { FleetSession } from "../../../src/core/wire/fleet";
import type { JsonValue } from "../../../src/core/wire/json";
import { IDS, fleetBody, fleetFull, fleetFullApart, fleetWords } from "../../support/fleetSamples";

// The ids and the titles of some sessions, in their order.
const ids = (sessions: readonly FleetSession[]) => sessions.map((x) => x.id);
const titles = (sessions: readonly FleetSession[]) => sessions.map((x) => x.title);

// A session's row, by its id.
const session = (id: string): FleetRowTarget => ({ type: "session", id });

// The rows of the two samples that the Swift cases name.
const ARES = session(IDS.ares), STEWARD = session(IDS.steward);
const NIX: FleetRowTarget = { type: "steward", name: "nix-steward" };

// Sections that hold nothing.
const NOTHING: FleetSections = { needsYou: [], conductors: [], topics: [], hosts: [] };
// The table's three orders (S11), as its headers stand.
const FLEET_SORTS: readonly FleetSort[] = ["host", "status", "lastActivity"];

describe("FleetSectionsTests.swift", () => {
  // The plan's lines, then the Swift's on the fleet of every word, on a
  // session whose listing gives no activity, and on a fleet with no session,
  // host or topic, which the Swift has as an older gateway's: no such
  // snapshot decodes here, so its lists are emptied in a snapshot that did.
  it("theSectionsAreC37s", () => {
    const s = makeSections(fleetFull());
    expect(s.needsYou.map((x) => x.id)).toEqual([IDS.steward, IDS.ares]);                 // 14:11 before 14:08: the newest activity first (J94)
    expect(s.conductors.map((c) => c.name)).toEqual(["director", "nix-steward"]);
    expect(s.topics.map((t) => t.channel)).toEqual(["fleet", "nix-config"]);
    expect(s.hosts.map((h) => [h.name, h.sessions.map((x) => x.id), h.stopped.length]))
      .toEqual([["hera", [IDS.positron], 0], ["andoria-08", [IDS.andoria], 0], ["clio", [IDS.clio], 0]]);
    expect(s.hosts.map((h) => h.host)).toEqual(fleetFull().hosts);

    const w = makeSections(fleetWords());
    expect([titles(w.needsYou), titles(w.hosts[0]!.stopped)]).toEqual([["w-needs"], ["w-stopped", "w-queued"]]);
    // A steward's session that no Conductor's session_id names stays under its host; a status this build does not know too.
    expect(titles(w.hosts[0]!.sessions)).toEqual(["w-error", "w-limited", "w-paused", "w-stale", "w-working", "w-idle", "w-ops", "w-new"]);
    expect([titles(w.hosts[1]!.sessions), w.conductors.map((c) => c.name)]).toEqual([["w-far"], ["quiet-steward"]]);
    const none = fleetFull();
    none.sessions[0]!.last_activity_at = null;
    expect(ids(makeSections(none).needsYou)).toEqual([IDS.steward, IDS.ares]);
    const bare = makeSections({ ...fleetFull(), sessions: [], hosts: [], topics: [] });
    expect([bare.needsYou, bare.topics, bare.hosts, bare.conductors.length]).toEqual([[], [], [], 2]);
  });

  // The plan's lines, then the Swift's: the status order over the fleet of
  // every word, the newest activity first, and the given order kept by host.
  it("theSortsAndTheSearch", () => {
    const s = makeSections(fleetFull());
    expect(FLEET_SORTS.map(sortTitle)).toEqual(["Host", "Status", "Last activity"]);
    expect(run(s, "host")).toBeNull();
    expect(run(s, "status")!.map((x) => x.id)).toEqual([IDS.clio, IDS.positron, IDS.andoria]);
    expect(run(s, "lastActivity")!.map((x) => x.id)).toEqual([IDS.positron, IDS.andoria, IDS.clio]);
    // In the sample that is the hosts' own order too. With andoria-08's session the newest the two are apart:
    // the run by last activity is not the order the hosts give, nor the one by status.
    const apart = makeSections(fleetFullApart());
    expect(ids(others(apart))).toEqual([IDS.positron, IDS.andoria, IDS.clio]);
    expect(ids(run(apart, "lastActivity")!)).toEqual([IDS.andoria, IDS.positron, IDS.clio]);
    expect(ids(run(apart, "status")!)).toEqual([IDS.clio, IDS.positron, IDS.andoria]);
    expect(sessionsDrawn(s, "host").map((x) => x.id)).toEqual([IDS.steward, IDS.ares, IDS.positron, IDS.andoria, IDS.clio]);
    const nix = matching(s, "  NIX ");
    expect([nix.needsYou.map((x) => x.id), nix.conductors.map((c) => c.name), nix.topics.map((t) => t.channel), nix.hosts]).toEqual([[IDS.steward], ["nix-steward"], ["nix-config"], []]);
    const working = matching(s, "working");                                               // by the word, and by no reason
    expect([working.needsYou, working.conductors, working.hosts.map((h) => h.name)]).toEqual([[], [], ["hera", "andoria-08"]]);
    expect(matching(s, "waiting on you").needsYou).toEqual([]);
    expect(matching(s, "   ")).toEqual(s);

    const all = others(makeSections(fleetWords()));
    expect(titles(sorted("status", all)))
      .toEqual(["w-far", "w-error", "w-limited", "w-paused", "w-stale", "w-working", "w-idle", "w-ops", "w-new", "w-stopped", "w-queued"]);
    expect(sorted("lastActivity", all)[0]!.title).toBe("w-error");
    expect(sorted("host", all)).toEqual(all);
    const found = matching(s, "NIX");
    expect([found.conductors.map((c) => c.name), found.topics.map((t) => t.channel), ids(found.needsYou)]).toEqual([["nix-steward"], ["nix-config"], [IDS.steward]]);
    expect(ids(working.hosts.flatMap((h) => h.sessions))).toEqual([IDS.positron, IDS.andoria]);
    expect(matching(s, "")).toEqual(makeSections(fleetFull()));
  });

  // The search's bounds. A conductor is kept by its topic as by its name,
  // here by the topic alone; a session by its title, its host and its word,
  // and not by its reason's text.
  it("theSearchReadsAConductorsTopicAndNoSessionsReason", () => {
    const full = makeSections(fleetFull());
    const config = matching(full, "config");
    expect([config.conductors.map((c) => c.name), config.topics.map((t) => t.channel)]).toEqual([["nix-steward"], ["nix-config"]]);
    expect([config.needsYou, config.hosts]).toEqual([[], []]);
    expect(fleetFull().sessions.filter((x) => x.reason.text.includes("waiting"))).toHaveLength(2);
    expect(matching(full, "waiting")).toEqual(NOTHING);
    // The word is read: `Needs you` keeps both rows that `1 waiting on you` did not.
    expect(ids(matching(full, "needs you").needsYou)).toEqual([IDS.steward, IDS.ares]);
  });

  // A host with no session, a blank query, a search by host and among the
  // stopped, and a session that has no title.
  it("aHostWithNoSessionKeepsItsSectionAndASearchLeavesItOut", () => {
    const fleet = fleetFull();
    fleet.sessions = fleet.sessions.filter((x) => x.host !== "andoria-08");
    fleet.sessions[1]!.title = null;                                // the Positron session: its row reads its id
    const s = makeSections(fleet);
    expect(s.hosts.map((h) => h.name)).toEqual(["hera", "andoria-08", "clio"]);
    expect([s.hosts[1]!.sessions, s.hosts[1]!.stopped]).toEqual([[], []]);
    expect(ids(others(s))).toEqual([IDS.positron, IDS.clio]);
    expect(matching(s, " \n")).toEqual(s);
    expect(matching(s, " clio ").hosts.map((h) => h.name)).toEqual(["clio"]);
    expect(ids(others(matching(s, "9B8A7C6D")))).toEqual([IDS.positron]);
    const hera = matching(s, "HERA");
    expect([ids(hera.needsYou), hera.hosts.map((h) => h.name)]).toEqual([[IDS.steward, IDS.ares], ["hera"]]);
    expect([hera.conductors, hera.topics]).toEqual([[], []]);       // a conductor by its name and topic, a topic by its channel
    const stopped = matching(makeSections(fleetWords()), "queued");
    expect(stopped.hosts.map((h) => [titles(h.sessions), titles(h.stopped)])).toEqual([[[], ["w-queued"]]]);
    expect(stopped.needsYou).toEqual([]);
    expect(titles(others(matching(makeSections(fleetWords()), "stopped")))).toEqual(["w-stopped", "w-queued"]);
  });

  // A session is never drawn nowhere. A Host row this build cannot read is
  // left out, and its sessions then stand in a section of their own after the
  // hosts', named from the session's own host, with no Host; the sorts, the
  // search and the keys' rows hold them like any other.
  it("theSessionsOfAHostWhoseRowDoesNotReadHaveASectionOfTheirOwn", () => {
    // andoria-08's row is out of its form: `since` may not be null.
    const fleet = decodeFleetSnapshot(fleetBody("fleet-full", (raw) => {
      const andoria = (raw.hosts as { [key: string]: JsonValue }[])[1]!;
      expect(andoria.host).toBe("andoria-08");
      andoria.since = null;
    }));
    expect([fleet.hosts.map((h) => h.host), fleet.sessions.length]).toEqual([["hera", "clio"], 6]);
    const s = makeSections(fleet);
    expect(s.hosts.map((h) => [h.name, h.host?.host ?? null])).toEqual([["hera", "hera"], ["clio", "clio"], ["andoria-08", null]]);
    expect([ids(s.hosts[2]!.sessions), s.hosts[2]!.stopped]).toEqual([[IDS.andoria], []]);
    expect(ids(others(s))).toEqual([IDS.positron, IDS.clio, IDS.andoria]);
    expect(ids(sessionsDrawn(s, "host"))).toEqual([IDS.steward, IDS.ares, IDS.positron, IDS.clio, IDS.andoria]);
    expect(ids(run(s, "status")!)).toEqual([IDS.clio, IDS.positron, IDS.andoria]);
    expect(matching(s, "andoria").hosts.map((h) => h.name)).toEqual(["andoria-08"]);
    expect(ids(others(matching(s, "ledger")))).toEqual([IDS.andoria]);
    expect(keyRows(s, "host", new Set()).at(-1)).toEqual(session(IDS.andoria));
    // Two hosts without a row come in the order of their first sessions, each once; a stopped session stands in its
    // host's stopped group, which opens by the host's name; and a session that needs John is under Needs you alone.
    fleet.hosts = [fleet.hosts[0]!];
    const stopped = { ...fleet.sessions[4]!, id: "7f6e5d4c-1794002401", status: "stopped" };
    const needs = { ...fleet.sessions[4]!, id: "7f6e5d4c-1794002402", host: "vulcan", status: "needs_you" };
    fleet.sessions.push(stopped, needs);
    const two = makeSections(fleet);
    expect([two.hosts.map((h) => h.name), ids(two.hosts[1]!.stopped)]).toEqual([["hera", "andoria-08", "clio"], [stopped.id]]);
    expect([ids(two.needsYou).includes(needs.id), ids(others(two)).includes(needs.id)]).toEqual([true, false]);
    expect(keyRows(two, "host", new Set())).not.toContainEqual(session(stopped.id));
    expect(keyRows(two, "host", new Set(["andoria-08"]))).toContainEqual(session(stopped.id));
    // A snapshot that serves its sessions with no hosts at all still draws every one.
    fleet.hosts = [];
    expect(makeSections(fleet).hosts.map((h) => [h.name, h.host])).toEqual([["hera", null], ["andoria-08", null], ["clio", null]]);
    expect(others(makeSections(fleet))).toHaveLength(4);
  });

  it("aSortKeepsItsTiesAndPutsNoActivityLast", () => {
    const all = others(makeSections(fleetWords()));
    all[0]!.last_activity_at = null;                                // w-error
    all[2]!.last_activity_at = all[1]!.last_activity_at;            // w-paused, as w-limited
    expect(titles(sorted("lastActivity", all)))
      .toEqual(["w-limited", "w-paused", "w-stale", "w-working", "w-idle", "w-ops", "w-new", "w-stopped", "w-queued", "w-far", "w-error"]);
    expect(titles(sorted("status", [...all].reverse())))
      .toEqual(["w-far", "w-error", "w-limited", "w-paused", "w-stale", "w-working", "w-ops", "w-idle", "w-new", "w-queued", "w-stopped"]);
    const tied = fleetFull();
    tied.sessions[0]!.last_activity_at = tied.sessions[3]!.last_activity_at;
    expect(ids(makeSections(tied).needsYou)).toEqual([IDS.ares, IDS.steward]);
  });
});

describe("FleetTableTests.swift", () => {
  // A steward's row opens the steward's detail, with a session or without
  // one; the director's its session's detail, and with no session it opens
  // nothing; a role this build does not know is no steward's.
  it("aConductorsRowOpensItsStewardOrItsSession", () => {
    const conductors = fleetFull().conductors;
    expect(conductors.map(targetOf)).toEqual([session(IDS.director), NIX]);
    const director = { ...conductors[0]!, session_id: null }, nix = { ...conductors[1]!, session_id: null };
    expect([targetOf(director), targetOf(nix)]).toEqual([null, NIX]);
    expect(targetOf({ ...nix, role: "warden" })).toBeNull();
  });

  // C11.10's three orders, by their names.
  it("theSortsAreNamedAsTheVocabularyNamesThem", () => {
    expect(FLEET_SORTS.map(sortTitle)).toEqual(["Host", "Status", "Last activity"]);
  });

  // By host the table keeps its sections; by status or by last activity the
  // sessions under the hosts are one run, the stopped ones among them, and
  // Needs you stays above it. The rows on screen are told in the order drawn.
  it("aSortDrawsTheSessionsUnderTheHostsAsOneRun", () => {
    const full = makeSections(fleetFull());
    expect(run(full, "host")).toBeNull();
    expect(ids(run(full, "status")!)).toEqual([IDS.clio, IDS.positron, IDS.andoria]);
    expect(ids(run(full, "lastActivity")!)).toEqual([IDS.positron, IDS.andoria, IDS.clio]);
    // The same with the sample's orders set apart: what is drawn by last activity is the run in that order, under Needs you.
    const apart = makeSections(fleetFullApart());
    expect(ids(sessionsDrawn(apart, "lastActivity"))).toEqual([IDS.steward, IDS.ares, IDS.andoria, IDS.positron, IDS.clio]);
    expect(ids(sessionsDrawn(apart, "host"))).toEqual([IDS.steward, IDS.ares, IDS.positron, IDS.andoria, IDS.clio]);
    expect(ids(sessionsDrawn(full, "host"))).toEqual([IDS.steward, IDS.ares, IDS.positron, IDS.andoria, IDS.clio]);
    expect(ids(sessionsDrawn(full, "status"))).toEqual([IDS.steward, IDS.ares, IDS.clio, IDS.positron, IDS.andoria]);
    const w = makeSections(fleetWords());
    expect(titles(run(w, "status")!))
      .toEqual(["w-far", "w-error", "w-limited", "w-paused", "w-stale", "w-working", "w-idle", "w-ops", "w-new", "w-stopped", "w-queued"]);
    expect(titles(sessionsDrawn(w, "host"))).toEqual(["w-needs", ...titles(others(w))]);
  });

  // The keys move over the rows drawn, top to bottom: Needs you, the
  // conductors that open something, the topics, then the sessions under the
  // hosts, a host's stopped ones only while their group is open, or the
  // sorted run. The plan's lines, then the Swift's.
  it("theKeysMoveOverTheRowsDrawn", () => {
    const rows = keyRows(makeSections(fleetFull()), "host", new Set());
    expect(rows).toEqual([{ type: "session", id: IDS.steward }, { type: "session", id: IDS.ares }, { type: "session", id: IDS.director },
      { type: "steward", name: "nix-steward" }, { type: "topic", channel: "fleet" }, { type: "topic", channel: "nix-config" },
      { type: "session", id: IDS.positron }, { type: "session", id: IDS.andoria }, { type: "session", id: IDS.clio }]);
    expect(keyRowTarget(rows, "next", null)).toEqual(rows[0]);
    expect(keyRowTarget(rows, "next", rows[0]!)).toEqual(rows[1]);
    expect(keyRowTarget(rows, "previous", rows[0]!)).toBeNull();
    expect(keyRowTarget(rows, "next", rows[8]!)).toBeNull();
    expect(keyRowTarget(rows, "open", rows[3]!)).toEqual(rows[3]);
    expect(keyRowTarget(rows, "next", { type: "topic", channel: "gone" })).toEqual(rows[0]);
    expect(keyRowTarget([], "next", null)).toBeNull();

    expect(keyRows(makeSections(fleetFull()), "status", new Set()).slice(-3)).toEqual([session(IDS.clio), session(IDS.positron), session(IDS.andoria)]);
    const w = makeSections(fleetWords());
    const stopped = w.hosts[0]!.stopped.map((x) => session(x.id));
    const closed = keyRows(w, "host", new Set()), open = keyRows(w, "host", new Set(["hera"]));
    const place = (target: FleetRowTarget) => open.findIndex((row) => sameTarget(row, target));
    expect(stopped).toHaveLength(2);
    expect(closed).not.toContainEqual(stopped[0]);
    expect(open).toHaveLength(closed.length + 2);
    // hera's stopped rows stand after hera's others and before clio's.
    expect(place(stopped[0]!)).toBe(place(session(w.hosts[0]!.sessions.at(-1)!.id)) + 1);
    expect(place(stopped[1]!)).toBe(place(session(w.hosts[1]!.sessions[0]!.id)) - 1);
    // The sorted run holds the stopped ones whether or not a group is open.
    expect(keyRows(w, "status", new Set()).slice(-2)).toEqual(stopped);
    // quiet-steward has no session, and its row still opens its detail.
    expect(closed).toContainEqual({ type: "steward", name: "quiet-steward" });
  });

  // A session that needs John and is the director's own is drawn twice, under
  // Needs you and as the director's row: the keys come to it once, at its
  // first row, so that J never turns back on itself.
  it("aRowDrawnTwiceIsKeyedOnce", () => {
    const fleet = fleetFull();
    fleet.sessions.find((x) => x.id === IDS.director)!.status = "needs_you";
    const rows = keyRows(makeSections(fleet), "host", new Set());
    expect(rows.filter((row) => sameTarget(row, session(IDS.director)))).toHaveLength(1);
    expect(new Set(rows.map(shownKey)).size).toBe(rows.length);
    expect(rows.slice(0, 4)).toEqual([session(IDS.director), STEWARD, ARES, NIX]);       // the director's, 14:19, the newest (J94), at its first place and not again
    // The walk is bounded: a J that wrapped at the last row would otherwise never end.
    let selected: FleetRowTarget | null = null;
    const walked: FleetRowTarget[] = [];
    for (let step = 0; step <= rows.length; step++) {
      const next = keyRowTarget(rows, "next", selected);
      if (next === null) break;
      walked.push(next);
      selected = next;
    }
    expect(walked).toEqual(rows);
  });

  // J and K step the selection, and stop at either end; with none selected,
  // or one the table no longer draws, each goes to the first row. Return or O
  // opens the selected row, and the first with none selected. The Swift's
  // line on any other key has no counterpart: a key here is one of the three.
  it("jAndKStepTheSelectionAndOOpensIt", () => {
    const rows = keyRows(makeSections(fleetFull()), "host", new Set());
    expect([keyRowTarget(rows, "next", null), keyRowTarget(rows, "previous", null), keyRowTarget(rows, "open", null)]).toEqual([STEWARD, STEWARD, STEWARD]);
    expect([keyRowTarget(rows, "next", STEWARD), keyRowTarget(rows, "previous", ARES)]).toEqual([ARES, STEWARD]);
    expect(keyRowTarget(rows, "open", ARES)).toEqual(ARES);
    expect([keyRowTarget(rows, "previous", STEWARD), keyRowTarget(rows, "next", session(IDS.clio))]).toEqual([null, null]);
    expect([keyRowTarget(rows, "next", session("gone")), keyRowTarget(rows, "open", { type: "topic", channel: "gone" })]).toEqual([STEWARD, STEWARD]);
    const none = keyRows(matching(makeSections(fleetFull()), "no such row"), "host", new Set());
    expect(none).toEqual([]);
    expect([keyRowTarget(none, "next", null), keyRowTarget(none, "open", ARES)]).toEqual([null, null]);
  });

  // C and P act on what the detail shows on top, a session's detail or a
  // steward's, whatever row is selected; with neither there, on the selected
  // row's session: a session's row, the director's among them, while the
  // table draws it; a steward's row and a topic's name none. The plan's
  // lines, then the Swift's.
  it("cAndPActOnWhatTheDetailShowsElseOnTheSelectedSessionsRow", () => {
    const rows = keyRows(makeSections(fleetFull()), "host", new Set());
    expect(chatAndPane(rows, { type: "topic", channel: "fleet" }, { type: "steward", name: "nix-steward" })).toEqual({ type: "steward", name: "nix-steward" });
    expect(chatAndPane(rows, { type: "session", id: IDS.andoria }, { type: "fleet" })).toEqual({ type: "session", id: IDS.andoria });
    expect(chatAndPane(rows, { type: "session", id: IDS.andoria }, { type: "topic", channel: "fleet" })).toEqual({ type: "session", id: IDS.andoria });
    for (const selected of [{ type: "steward", name: "nix-steward" }, { type: "topic", channel: "fleet" }, null, { type: "session", id: "ffffffff-1794000000" }] as (FleetRowTarget | null)[])
      expect(chatAndPane(rows, selected, null), JSON.stringify(selected)).toBeNull();

    const shownSession: FleetShown = { type: "session", id: IDS.andoria }, shownSteward: FleetShown = { type: "steward", name: "nix-steward" };
    // The detail's own, with the selection elsewhere: on another session's row, a steward's, a topic's and none.
    for (const selected of [ARES, session(IDS.andoria), NIX, { type: "topic", channel: "fleet" }, null] as (FleetRowTarget | null)[]) {
      expect(chatAndPane(rows, selected, shownSession), JSON.stringify(selected)).toEqual(shownSession);
      expect(chatAndPane(rows, selected, shownSteward), JSON.stringify(selected)).toEqual(shownSteward);
    }
    // A session the table no longer draws is still the detail's.
    expect(chatAndPane(rows, null, { type: "session", id: "gone" })).toEqual({ type: "session", id: "gone" });
    // With no session's or steward's detail there, a topic, the Fleet's own or nothing, the selected session's row.
    for (const shown of [{ type: "topic", channel: "fleet" }, { type: "fleet" }, null] as (FleetShown | null)[]) {
      const at = JSON.stringify(shown);
      expect(chatAndPane(rows, ARES, shown), at).toEqual({ type: "session", id: IDS.ares });
      expect(chatAndPane(rows, session(IDS.director), shown), at).toEqual({ type: "session", id: IDS.director });
      expect(chatAndPane(rows, NIX, shown), at).toBeNull();
      expect(chatAndPane(rows, { type: "topic", channel: "fleet" }, shown), at).toBeNull();
      expect(chatAndPane(rows, null, shown), at).toBeNull();
      expect(chatAndPane(rows, session("gone"), shown), at).toBeNull();
    }
  });
});

describe("the plan's own cases", () => {
  it("theFleetOfEveryWordStandsUnderItsHostWithItsStoppedOnesApart", () => {
    const s = makeSections(fleetWords());
    expect(s.needsYou.map((x) => x.title)).toEqual(["w-needs"]);
    expect(s.hosts[0]!.sessions.map((x) => x.title)).toEqual(["w-error", "w-limited", "w-paused", "w-stale", "w-working", "w-idle", "w-ops", "w-new"]);
    expect(s.hosts[0]!.stopped.map((x) => x.title)).toEqual(["w-stopped", "w-queued"]);
    expect(sorted("status", others(s)).map((x) => x.title))
      .toEqual(["w-far", "w-error", "w-limited", "w-paused", "w-stale", "w-working", "w-idle", "w-ops", "w-new", "w-stopped", "w-queued"]);
  });

  it("aStoppedGroupsRowsAreKeyedOnlyWhileItIsOpen", () => {
    const w = makeSections(fleetWords());
    const titles = (open: string[]) => keyRows(w, "host", new Set(open)).filter((r) => r.type === "session").length;
    expect([titles([]), titles(["hera"])]).toEqual([10, 12]);                             // w-stopped and w-queued join once hera's group is open
    expect(keyRows(w, "status", new Set()).filter((r) => r.type === "session")).toHaveLength(12);   // a sorted run draws them among the others
  });

  // The sessions under the hosts come host by host in the hosts' order, each
  // host's stopped ones after its others.
  it("theSessionsUnderTheHostsComeHostByHostEachWithItsStoppedOnesLast", () => {
    expect(titles(others(makeSections(fleetWords()))))
      .toEqual(["w-error", "w-limited", "w-paused", "w-stale", "w-working", "w-idle", "w-ops", "w-new", "w-stopped", "w-queued", "w-far"]);
    expect(ids(others(makeSections(fleetFull())))).toEqual([IDS.positron, IDS.andoria, IDS.clio]);
    expect(others({ needsYou: makeSections(fleetFull()).needsYou, conductors: [], topics: [], hosts: [] })).toEqual([]);
  });

  // The Swift's `theSortMenuIsOfferedOnlyWhereItSorts`, by the layout alone:
  // every fleet this client reads serves its sessions.
  it("theSortIsOfferedOnlyBesideADetail", () => { expect((["one", "two", "three"] as const).map(sortOffered)).toEqual([false, true, true]); });

  // The search compares with the word the lines give a status, and a status
  // outside the nine has none: its session is found by its title and its
  // host, and by neither its status as served nor its reason.
  it("aStatusThisBuildDoesNotKnowIsSearchedByNoWord", () => {
    const w = makeSections(fleetWords());
    expect(fleetWords().sessions.filter((x) => x.status === "napping" && x.reason.text.includes("napping"))).toHaveLength(1);
    expect(matching(w, "napping")).toEqual(NOTHING);
    expect(titles(others(matching(w, "W-NEW")))).toEqual(["w-new"]);
    // A status as served is no word either: `needs_you` reads `Needs you`.
    expect(matching(w, "needs_you")).toEqual(NOTHING);
    expect(titles(matching(w, "needs you").needsYou)).toEqual(["w-needs"]);
    // A steward with no session is found by its name and by its topic.
    expect([matching(w, "quiet-st").conductors.map((c) => c.name), matching(w, "QUIET").conductors.map((c) => c.name)]).toEqual([["quiet-steward"], ["quiet-steward"]]);
  });

  // A sort gives a list of its own and leaves the one it was given as it
  // stood, a frozen one among them; so do the sections, whose lists are not
  // the snapshot's.
  it("aSortLeavesWhatItWasGivenAsItWas", () => {
    const snapshot = fleetWords(), s = makeSections(snapshot);
    const given = Object.freeze(others(s)), before = titles(given);
    for (const sort of FLEET_SORTS) {
      const out = sorted(sort, given);
      expect(out, sort).not.toBe(given);
      expect(out, sort).toHaveLength(given.length);
    }
    expect(titles(given)).toEqual(before);
    expect([s.conductors, s.topics]).toEqual([snapshot.conductors, snapshot.topics]);
    expect([s.conductors === snapshot.conductors, s.topics === snapshot.topics]).toEqual([false, false]);
    const order = ids(snapshot.sessions);
    sessionsDrawn(s, "lastActivity");
    keyRows(s, "status", new Set());
    expect(ids(snapshot.sessions)).toEqual(order);
  });

  // A stamp that is no wire time, planted here since no decoded one is, is
  // read as no activity: last by the newest first, and last among those that
  // need John.
  it("aStampThatIsNoWireTimeSortsAsNoActivity", () => {
    const all = others(makeSections(fleetFull()));
    all[0]!.last_activity_at = "yesterday";                         // the Positron session, the newest of the three
    expect(ids(sorted("lastActivity", all))).toEqual([IDS.andoria, IDS.clio, IDS.positron]);
    const fleet = fleetFull();
    fleet.sessions[0]!.last_activity_at = "yesterday";
    expect(ids(makeSections(fleet).needsYou)).toEqual([IDS.steward, IDS.ares]);
    // Two with none keep the snapshot's order.
    fleet.sessions[3]!.last_activity_at = null;
    expect(ids(makeSections(fleet).needsYou)).toEqual([IDS.ares, IDS.steward]);
  });

  // Two rows are the same by their kind and their identifier, and no row is
  // the same as none: a session and a steward of one spelling are two rows.
  it("aRowIsTheSameByItsKindAndItsIdentifier", () => {
    expect(sameTarget(null, null)).toBe(true);
    expect([sameTarget(ARES, null), sameTarget(null, ARES)]).toEqual([false, false]);
    expect([sameTarget(ARES, session(IDS.ares)), sameTarget(STEWARD, ARES)]).toEqual([true, false]);
    expect(sameTarget(NIX, { type: "steward", name: "nix-steward" })).toBe(true);
    expect([sameTarget(NIX, { type: "topic", channel: "nix-steward" }), sameTarget(NIX, session("nix-steward"))]).toEqual([false, false]);
    expect(sameTarget({ type: "topic", channel: "fleet" }, { type: "topic", channel: "fleet" })).toBe(true);
  });

  // X7 of W4's fix wave: the row a control of the list stands in is found by
  // the name its row says of itself (`data-row`, shownKey's), among the rows
  // the keys move over; a name no row has, and none, find no row. It is by
  // this that a row which takes the focus takes the selection.
  it("aRowIsFoundByItsName", () => {
    const rows = keyRows(makeSections(fleetFull()), "host", new Set());
    for (const row of rows) expect(rowNamed(rows, shownKey(row)), shownKey(row)).toBe(row);
    expect([rowNamed(rows, "session:" + IDS.ares), rowNamed(rows, "steward:nix-steward"), rowNamed(rows, "topic:fleet")]).toEqual([ARES, NIX, { type: "topic", channel: "fleet" }]);
    // A session and a steward of one spelling are two names; a bare identifier is no row's name.
    expect([rowNamed(rows, "session:nix-steward"), rowNamed(rows, "topic:nix-steward"), rowNamed(rows, IDS.ares), rowNamed(rows, "nix-steward")]).toEqual([null, null, null, null]);
    expect([rowNamed(rows, "session:ffffffff-1794000000"), rowNamed(rows, ""), rowNamed(rows, null), rowNamed([], "session:" + IDS.ares)]).toEqual([null, null, null, null]);
  });

  // A conductor that leads nowhere has no row among the keys', and the rows
  // of a search are the rows it kept.
  it("theKeysRowsAreTheRowsThatOpenSomething", () => {
    const fleet = fleetFull();
    fleet.conductors[0]!.session_id = null;                         // the director, its session archived
    const s = makeSections(fleet);
    // The director's session is then no Conductor's, and stands under its host.
    expect(ids(s.hosts[0]!.sessions)).toEqual([IDS.positron, IDS.director]);
    expect(keyRows(s, "host", new Set())).toEqual([STEWARD, ARES, NIX, { type: "topic", channel: "fleet" }, { type: "topic", channel: "nix-config" },
      session(IDS.positron), session(IDS.director), session(IDS.andoria), session(IDS.clio)]);
    expect(keyRows(matching(s, "nix"), "status", new Set())).toEqual([STEWARD, NIX, { type: "topic", channel: "nix-config" }]);
  });
});
