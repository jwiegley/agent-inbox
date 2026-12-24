// What a row of the Fleet shows (S10.1 to S10.5; C3.7's ages and grey, C3.8's
// words, C11.10's lines): a session's row with its last line, a conductor's,
// a topic's, and a host's line, over C3.7's example fleet and the fleet of
// every status word. Every expected value is written out here or read off a
// sample: `fleet-full`'s `at` is T0, 14:20:05 in Los Angeles; hera was listed
// 4 s before it and is read every 10 s, andoria-08 53 s before it and every
// 60 s, and clio, which is unreachable since 12:14, at 12:13:02. A clock is
// three numbers of milliseconds, a stamp the wire's own string, and a read
// the on-screen read's answer for one session as the decoder gives it.
import { describe, expect, it } from "vitest";
import { clockOld, clockRan, heldIsGrey } from "../../../src/core/side/clock";
import type { FleetClock } from "../../../src/core/side/clock";
import { conductorRow, hostLine, sessionRow, statusDot, topicRow } from "../../../src/core/side/rows";
import type { ConductorRow, FleetRow, TopicRow } from "../../../src/core/side/rows";
import { STATUS_PRECEDENCE, decodeSessionsRead } from "../../../src/core/wire/fleet";
import type { Conductor, FleetHost, FleetSession, FleetSource, FleetSources, FleetTopic, SessionRead, StewardStatus } from "../../../src/core/wire/fleet";
import { AT, IDS, fleetFull, fleetWords, readsBody } from "../../support/fleetSamples";
import { T0 } from "../../support/keys";

const LA = "America/Los_Angeles";

// A device that read the snapshot this moment, its clock on hera's.
const now: FleetClock = { atMs: T0, readAtMs: T0, nowMs: T0 };

// The clock of a device that read the snapshot `ranS` seconds ago by its own count, its own clock `offS` seconds off hera's.
function clock(ranS: number = 0, offS: number = 0): FleetClock {
  const readAtMs = T0 + offS * 1000;
  return { atMs: T0, readAtMs, nowMs: readAtMs + ranS * 1000 };
}

// What the sample `fleet-reads` holds of a session, as a read of `at` serves it.
const read = (id: string, at?: string) => decodeSessionsRead(readsBody([id], at)).sessions[0]!;

// A read's answer for the session `id`, with what `given` names and nothing else.
function answer(id: string, given: Partial<SessionRead>): SessionRead {
  return { id, said: null, said_at: null, doing: null, as_of: null, ...given };
}

// A stamp of the samples' day.
const on = (time: string): string => "2026-11-07T" + time + ".000Z";

const fleet = fleetFull();

// The row of the session at `index` of `fleet-full`, changed by `edit`, under
// its own host as the snapshot lists it.
function rowOf(index: number, p: { read?: SessionRead; readAt?: string; clock?: FleetClock; edit?: Partial<FleetSession> } = {}): FleetRow {
  const session = { ...fleet.sessions[index]!, ...p.edit };
  return sessionRow({ session, host: fleet.hosts.find((h) => h.host === session.host) ?? null, read: p.read ?? null, readAt: p.readAt ?? null,
    clock: p.clock ?? now, timeZone: LA });
}

// A source read every `period_s` seconds, last at `as_of`.
const source = (period_s: number, as_of: string | null): FleetSource => ({ period_s, as_of, truncated: null });

// A snapshot's sources when none of the four could be read.
const NO_SOURCES: FleetSources = { conductors: null, stewards: null, channels: null, mail_doctor: null };

// The scanner's last pass in the health snapshot, 40 s before `fleet-full`'s `at`.
const SCAN = "2026-11-07T22:19:25.000Z";

const SAID = 'said 14:08 "I compared the two migration files. File (1) only renames columns; file (2) also rewrites the archive index."';
const STEWARD_LINE = "tick 15 \u00B7 open 6 \u00B7 active 2 \u00B7 last post 19m ago";

// John's J272 of 2026-12-23: "it shows up with a tiny little flag emoji [...] in the list of active sessions. Even if it's paused or blocked, I know
// that I'm the one who marked it flagged".
describe("a flagged session on its row of the Fleet", () => {
  const AT = "2026-11-07T22:02:00.000Z";

  it("bearsTheMarkWhateverItsStateAndEverythingElseOfTheRowStandsAsItStood", () => {
    for (const edit of [{}, { status: "idle", goal: { state: "paused", since: null, wait: null } }, { status: "working", goal: { state: "blocked", since: null, wait: null } }] as Partial<FleetSession>[]) {
      const plain = rowOf(0, { edit }), marked = rowOf(0, { edit: { ...edit, flagged_at: AT } });
      expect([plain.flagged, plain.flaggedLine, marked.flagged, marked.flaggedLine]).toEqual([false, null, true, "Flagged 14:02. Kept out of the Inbox until it goes on, or you write to it in its chat."]);
      expect({ ...marked, flagged: false, flaggedLine: null, accessibilityLabel: "" }).toEqual({ ...plain, accessibilityLabel: "" });
      expect([plain.accessibilityLabel.includes("Flagged"), marked.accessibilityLabel.replace("Flagged, ", "")]).toEqual([false, plain.accessibilityLabel]);
    }
  });

  // From his press the page knows it, and the snapshot up to 10 s later: the mark is there, and since when is not yet known.
  it("bearsItBeforeTheSnapshotSaysSo", () => {
    const session = fleet.sessions[0]!;
    const early = sessionRow({ session, host: null, read: null, readAt: null, clock: now, timeZone: LA, flagged: true });
    expect([early.flagged, early.flaggedLine, early.accessibilityLabel.includes("Flagged, ")]).toEqual([true, null, true]);
    // Of another day, its day stands before the time, as a goal's does.
    expect(rowOf(0, { edit: { flagged_at: "2026-11-05T22:02:00.000Z" } }).flaggedLine).toBe("Flagged 5 Nov 14:02. Kept out of the Inbox until it goes on, or you write to it in its chat.");
  });
});

// A session's goal on its row (John's word of 2026-12-06: "show a goal's Blocked or Paused state on the Fleet screen's rows too"): the row keeps
// its status's own word, and where the goal decides how the session reads (side/goal.ts) carries the goal's word and tone as a mark, which its
// control says after its word; and the goal's state for its detail, whatever it is, with since when.
describe("a session's goal on its row of the Fleet", () => {
  const SINCE = "2026-11-07T21:02:00.000Z";
  const with_ = (index: number, state: string | null, edit: Partial<FleetSession> = {}): FleetRow => rowOf(index, { edit: { goal: state === null ? null : { state, since: SINCE, wait: null }, ...edit } });

  it("theRowKeepsItsStatussWordAndBearsTheGoalsMarkWhereTheGoalDecides", () => {
    const blocked = with_(4, "blocked");
    expect([blocked.status, blocked.word, blocked.dot, blocked.goalMark]).toEqual(["working", "Working", rowOf(4).dot, { state: "blocked", word: "Goal blocked", tone: "danger" }]);
    expect([with_(4, "paused").goalMark, with_(4, "budget_limited").goalMark]).toEqual([{ state: "paused", word: "Goal paused", tone: "attention" }, { state: "budget_limited", word: "Goal over budget", tone: "attention" }]);
    // A goal that does not decide leaves no mark: active, complete, a state this build does not know, and none at all.
    expect(["active", "complete", "something-new", null].map((state) => with_(4, state).goalMark)).toEqual([null, null, null, null]);
    // A session in error: a blocked goal is marked still, and one that only waits is not.
    expect([with_(4, "blocked", { status: "error" }).goalMark?.word, with_(4, "paused", { status: "error" }).goalMark, with_(4, "budget_limited", { status: "error" }).goalMark]).toEqual(["Goal blocked", null, null]);
    // A session that is itself paused and whose goal is paused reads `Paused` once, as its status, and `Goal paused` as its mark.
    expect([with_(4, "paused", { status: "paused" }).word, with_(4, "paused", { status: "paused" }).goalMark?.word]).toEqual(["Paused", "Goal paused"]);
    // Nothing else of the row is another for its goal.
    const plain = rowOf(4), marked = with_(4, "blocked");
    expect({ ...marked, goal: null, goalMark: null, goalLine: null, accessibilityLabel: "" }).toEqual({ ...plain, accessibilityLabel: "" });
  });

  it("theRowsControlSaysTheGoalsMarkAfterItsWordAndNothingOfAGoalThatDoesNotDecide", () => {
    expect(rowOf(4).accessibilityLabel).toBe("Working, ledger-semantics, on andoria-08, background workflow running, 1 minute ago");
    expect(with_(4, "blocked").accessibilityLabel).toBe("Working, Goal blocked, ledger-semantics, on andoria-08, background workflow running, 1 minute ago");
    expect(with_(4, "budget_limited").accessibilityLabel).toBe("Working, Goal over budget, ledger-semantics, on andoria-08, background workflow running, 1 minute ago");
    expect(with_(4, "active").accessibilityLabel).toBe(rowOf(4).accessibilityLabel);
  });

  it("theRowCarriesItsGoalsLineForTheDetailWhateverTheStateAndNoneForNoGoal", () => {
    expect(with_(4, "blocked").goalLine).toEqual({ state: "blocked", word: "Blocked", tone: "danger", since: SINCE, sinceText: "since 13:02", wait: null });
    expect(["active", "paused", "budget_limited", "complete", "something-new"].map((state) => { const line = with_(4, state).goalLine; return [line?.word, line?.tone]; }))
      .toEqual([["Active", null], ["Paused", "attention"], ["Budget limited", "attention"], ["Complete", null], ["something-new", null]]);
    expect([with_(4, null).goalLine, rowOf(4).goalLine]).toEqual([null, null]);
    // The line is the goal's own, whatever the status: a session in error whose goal is paused has no mark, and its detail says the goal.
    expect([with_(4, "paused", { status: "error" }).goalMark, with_(4, "paused", { status: "error" }).goalLine?.word]).toEqual([null, "Paused"]);
    // Since when is read by the device's clock, in the screen's zone: of an earlier day with its date.
    const earlier = rowOf(4, { edit: { goal: { state: "blocked", since: "2026-11-05T19:30:00.000Z", wait: null } } }).goalLine;
    expect([earlier?.since, earlier?.sinceText]).toEqual(["2026-11-05T19:30:00.000Z", "since 5 Nov 11:30"]);
    expect(rowOf(4, { edit: { goal: { state: "blocked", since: null, wait: null } } }).goalLine).toEqual({ state: "blocked", word: "Blocked", tone: "danger", since: null, sinceText: null, wait: null });
  });

  // CC-153: a session whose goal is active and has a wait scheduled bears `Goal waiting` in the attention's tone, and its detail's line says
  // until when; one whose goal has failed bears `Goal failed` in the danger's. The wait is read by the device's clock.
  it("aGoalThatWaitsByItsOwnScheduleAndOneThatHasFailedAreMarkedAndSaid", () => {
    const wait = { until: "2026-11-07T23:00:00.000Z", next_check: null };
    const waiting = rowOf(4, { edit: { goal: { state: "active", since: SINCE, wait } } });
    expect([waiting.word, waiting.goalMark, waiting.goalLine]).toEqual(["Working", { state: "waiting", word: "Goal waiting", tone: "attention" },
      { state: "active", word: "Active", tone: "attention", since: null, sinceText: null, wait: { until: wait.until, text: "waiting until 15:00" } }]);
    expect(waiting.accessibilityLabel).toBe("Working, Goal waiting, ledger-semantics, on andoria-08, background workflow running, 1 minute ago");
    // An hour on by the device's clock, hera serving the wait still: it has ended, and the mark stands.
    const later = rowOf(4, { clock: clock(3_600), edit: { goal: { state: "active", since: SINCE, wait } } });
    expect([later.goalMark?.word, later.goalLine?.wait?.text]).toEqual(["Goal waiting", "wait ended 15:00"]);
    // In error the wait leaves no mark, and the detail says it.
    const inError = rowOf(4, { edit: { status: "error", goal: { state: "active", since: SINCE, wait } } });
    expect([inError.goalMark, inError.goalLine?.wait?.text]).toEqual([null, "waiting until 15:00"]);
    const failed = with_(4, "failed");
    expect([failed.goalMark, failed.goalLine?.word, failed.goalLine?.tone, failed.goalLine?.sinceText]).toEqual([{ state: "failed", word: "Goal failed", tone: "danger" }, "Failed", "danger", "since 13:02"]);
    expect(with_(4, "failed", { status: "error" }).goalMark?.word).toBe("Goal failed");
  });
});

describe("FleetPresentationTests.swift", () => {
  // The plan's lines, with the dot and the wire time that the coordinator's
  // ruling E6 adds to a row, then the Swift's.
  it("aRowShowsItsWordReasonAgeAndLastLine", () => {
    const s = fleetFull();
    expect(sessionRow({ session: s.sessions[0]!, host: s.hosts[0]!, read: read(IDS.ares), readAt: AT, clock: now, timeZone: LA })).toEqual({
      id: IDS.ares, status: "needs_you", goal: null, goalMark: null, goalLine: null, flagged: false, flaggedLine: null, word: "Needs you", dot: "waiting", title: "ares-pipeline", host: "hera", reason: "1 waiting on you", roleMark: null, last: SAID,
      lastGrey: false, lastAsOf: null, age: "11m", lastActivityAt: "2026-11-07T22:08:10.000Z", asOf: null, grey: false, positron: false,
      accessibilityLabel: "Needs you, ares-pipeline, on hera, 1 waiting on you, 11 minutes ago. " + SAID });
    const working = sessionRow({ session: s.sessions[4]!, host: s.hosts[1]!, read: read(IDS.andoria), readAt: AT, clock: now, timeZone: LA });
    expect([working.word, working.reason, working.last, working.lastGrey, working.age]).toEqual(["Working", "background workflow running", "doing: workflow ledger-check 3/5 \u00B7 6m12s", false, "1m"]);
    const none = sessionRow({ session: s.sessions[1]!, host: s.hosts[0]!, read: null, readAt: null, clock: now, timeZone: LA });
    expect([none.title, none.positron, none.last, none.lastGrey, none.age]).toEqual(["positron-eval-harness", true, null, false, "now"]);

    const said = answer(IDS.ares, { said: "I compared the two migration files.", said_at: on("22:08:09"), as_of: AT });
    const ares = rowOf(0, { read: said, readAt: AT });
    expect([ares.word, ares.title, ares.host, ares.reason]).toEqual(["Needs you", "ares-pipeline", "hera", "1 waiting on you"]);
    expect([ares.age, ares.last, ares.grey, ares.lastGrey, ares.asOf]).toEqual(["11m", 'said 14:08 "I compared the two migration files."', false, false, null]);
    expect(ares.accessibilityLabel).toBe('Needs you, ares-pipeline, on hera, 1 waiting on you, 11 minutes ago. said 14:08 "I compared the two migration files."');
    const doing = answer(IDS.andoria, { said: "Pushed a59751f", doing: "workflow ledger-check 3/5 \u00B7 6m12s", as_of: AT });
    expect([rowOf(4, { read: doing, readAt: AT }).last, rowOf(4).age, rowOf(4).last]).toEqual(["doing: workflow ledger-check 3/5 \u00B7 6m12s", "1m", null]);
    expect([rowOf(1).title, rowOf(1).age, rowOf(2).roleMark, rowOf(3).roleMark]).toEqual(["positron-eval-harness", "now", "director", "steward"]);
    const far = answer(IDS.clio, { said: "Translated chapter 3.", as_of: on("20:13:02") });
    const clio = rowOf(5, { read: far, readAt: AT });
    expect([clio.word, clio.reason, clio.grey, clio.asOf]).toEqual(["Unreachable", "clio unreachable since 12:14", true, "as of 12:13"]);
    expect([clio.age, clio.last, clio.lastGrey]).toEqual(["2h", 'said "Translated chapter 3."', true]);
    expect(clio.accessibilityLabel).toBe('Unreachable, pi-translate, on clio, clio unreachable since 12:14, 2 hours ago. said "Translated chapter 3.". as of 12:13');
    // A session never listed is grey with no time to give; one whose listing gives no activity has no age; one with no title reads its id.
    expect([rowOf(0, { edit: { as_of: null } }).grey, rowOf(0, { edit: { as_of: null } }).asOf]).toEqual([true, null]);
    expect(rowOf(0, { edit: { last_activity_at: null } }).age).toBeNull();
    expect(rowOf(0, { edit: { title: null } }).title).toBe(IDS.ares);
  });

  // A row is judged by its own host's period: hera's sessions by three of
  // hera's 10 s, to the second, and a remote's by three of its 60 s; neither
  // by the other's.
  it("aRowIsGreyByItsOwnHostsPeriod", () => {
    const listed = (index: number, time: string) => rowOf(index, { edit: { as_of: on(time) } });
    expect([listed(0, "22:19:35").grey, listed(0, "22:19:35").asOf]).toEqual([false, null]);
    expect([listed(0, "22:19:34").grey, listed(0, "22:19:34").asOf]).toEqual([true, "as of 14:19"]);
    expect([listed(4, "22:17:05").grey, listed(4, "22:17:05").asOf]).toEqual([false, null]);
    expect([listed(4, "22:17:04").grey, listed(4, "22:17:04").asOf]).toEqual([true, "as of 14:17"]);
  });

  // C1.6: the on-screen read is one of the calls that serve a Positron
  // session's text, and its row shows that line like any other's, said or
  // doing, drawn and spoken.
  it("aPositronSessionsRowShowsItsLastLine", () => {
    const said = answer(IDS.positron, { said: "Scoring run 14 against the held-out set.", said_at: on("22:19:58"), as_of: AT });
    const positron = rowOf(1, { read: said, readAt: AT });
    expect([fleet.sessions[1]!.positron, positron.positron, positron.title]).toEqual([true, true, "positron-eval-harness"]);
    expect([positron.last, positron.lastGrey]).toEqual(['said 14:19 "Scoring run 14 against the held-out set."', false]);
    expect(positron.accessibilityLabel).toBe('Working, positron-eval-harness, on hera, turn running, now. said 14:19 "Scoring run 14 against the held-out set."');
    expect(rowOf(1, { read: { ...said, doing: "agent: score run 14" }, readAt: AT }).last).toBe("doing: agent: score run 14");
  });

  // The plan's lines, on the sample's session of a status no build lists,
  // then the Swift's, on ares-pipeline given that status.
  it("aStatusThisBuildDoesNotKnowShowsItsReasonAlone", () => {
    const w = fleetWords(), napping = w.sessions.find((x) => x.title === "w-new")!;
    const row = sessionRow({ session: napping, host: w.hosts[0]!, read: null, readAt: null, clock: now, timeZone: LA });
    expect([row.word, row.reason]).toEqual([null, "napping until 15:00"]);
    expect(row.accessibilityLabel).toBe("w-new, on hera, napping until 15:00, 10 minutes ago");
    expect([row.status, row.dot]).toEqual(["napping", null]);            // kept as served, and with no word it has no dot to stand beside

    const odd = rowOf(0, { edit: { status: "napping", reason: { code: "napping", text: "napping until 15:00" } } });
    expect([odd.word, odd.reason]).toEqual([null, "napping until 15:00"]);
    expect(odd.accessibilityLabel).toBe("ares-pipeline, on hera, napping until 15:00, 11 minutes ago");
  });

  // Hours of difference between the two clocks change nothing; only the
  // device's own run counts. The Swift's lines, on the rows it reads; the
  // clock's own half stands in clock.test.ts under the plan's own cases.
  it("aDeviceClockHoursOffNeitherGreysNorAges", () => {
    for (const off of [-5 * 3600, 0, 9 * 3600]) {
      const c = clock(0, off), ares = rowOf(0, { clock: c });
      expect([ares.grey, ares.age], String(off)).toEqual([false, "11m"]);
      expect(rowOf(0, { clock: clock(120, off) }).age, String(off)).toBe("13m");
      // The director's last scan and a steward's last post are hera's stamps against the snapshot's `at`, too.
      expect(conductorRow({ conductor: fleet.conductors[0]!, session: fleet.sessions[2]!, host: fleet.hosts[0]!, sources: fleet.sources, scannerLastPassAt: SCAN,
        clock: c, timeZone: LA }).line, String(off)).toBe("running \u00B7 last scan 40 s ago");
      expect(conductorRow({ conductor: fleet.conductors[1]!, session: fleet.sessions[3]!, host: fleet.hosts[0]!, sources: fleet.sources, scannerLastPassAt: SCAN,
        clock: c, timeZone: LA }).line, String(off)).toBe(STEWARD_LINE);
    }
    const back = { atMs: T0, readAtMs: T0, nowMs: T0 - 600_000 };             // the clock set back while the Fleet is open
    expect([clockRan(back), clockOld(back), rowOf(0, { clock: back }).age]).toEqual([0, false, "11m"]);
  });

  // Review Focus 2. The plan's lines, then the Swift's on the clock and on a
  // row; its line on the header stands with the header.
  it("aSnapshotReadNinetySecondsAgoGreysEverything", () => {
    const s = fleetFull(), old = { atMs: T0, readAtMs: T0, nowMs: T0 + 90_001 };
    for (const [i, h] of [[0, 0], [1, 0], [4, 1]] as const) {
      const row = sessionRow({ session: s.sessions[i]!, host: s.hosts[h]!, read: read(s.sessions[i]!.id), readAt: AT, clock: old, timeZone: LA });
      expect([row.grey, row.asOf !== null], row.title).toEqual([true, true]);
      if (row.last !== null) expect(row.lastGrey, row.title).toBe(true);
    }
    expect(sessionRow({ session: s.sessions[0]!, host: s.hosts[0]!, read: null, readAt: null, clock: old, timeZone: LA }).age).toBe("13m");   // 715 s and the 90 s the device counted
    expect(topicRow({ topic: s.topics[1]!, sources: s.sources, clock: old, timeZone: LA })).toMatchObject({ grey: true, asOf: "as of 14:19" });
    expect(conductorRow({ conductor: s.conductors[1]!, session: s.sessions[3]!, host: s.hosts[0]!, sources: s.sources, scannerLastPassAt: null, clock: old, timeZone: LA }).grey).toBe(true);

    expect([clockOld(clock(90)), clockOld(clock(91))]).toEqual([false, true]);
    expect([rowOf(0, { clock: clock(90) }).grey, rowOf(0, { clock: clock(91) }).grey, rowOf(0, { clock: clock(91) }).asOf]).toEqual([false, true, "as of 14:20"]);
  });

  // The plan's lines, then the Swift's: the director without a last pass, a
  // steward's doorbell, its last post, its STATUS and its session each gone.
  it("aConductorsRowIsItsSessionsWordAndItsOwnLine", () => {
    const s = fleetFull();
    const steward = conductorRow({ conductor: s.conductors[1]!, session: s.sessions[3]!, host: s.hosts[0]!, sources: s.sources, scannerLastPassAt: null, clock: now, timeZone: LA });
    expect([steward.name, steward.topic, steward.word, steward.reason, steward.line, steward.grey, steward.isSteward, steward.sessionId])
      .toEqual(["nix-steward", "+nix-config", "Needs you", "1 waiting on you", STEWARD_LINE, false, true, IDS.steward]);
    const director = conductorRow({ conductor: s.conductors[0]!, session: s.sessions[2]!, host: s.hosts[0]!, sources: s.sources,
      scannerLastPassAt: "2026-11-07T22:19:25.000Z", clock: now, timeZone: LA });
    expect([director.word, director.reason, director.line, director.topic, director.isSteward]).toEqual(["Idle", "at its prompt", "running \u00B7 last scan 40 s ago", null, false]);
    const quiet = conductorRow({ conductor: fleetWords().conductors[0]!, session: null, host: null, sources: fleetWords().sources, scannerLastPassAt: null, clock: now, timeZone: LA });
    expect([quiet.topic, quiet.word, quiet.reason, quiet.line, quiet.sessionId]).toEqual(["+quiet", null, null, "not running", null]);

    const make = (conductor: Conductor, session: FleetSession | null, scan: string | null = SCAN): ConductorRow =>
      conductorRow({ conductor, session, host: fleet.hosts[0]!, sources: fleet.sources, scannerLastPassAt: scan, clock: now, timeZone: LA });
    expect(make(fleet.conductors[1]!, fleet.sessions[3]!).accessibilityLabel).toBe("nix-steward, +nix-config, Needs you, 1 waiting on you. " + STEWARD_LINE);
    expect(make(fleet.conductors[0]!, fleet.sessions[2]!, null).line).toBe("running");
    const nix = fleet.conductors[1]!, status = nix.steward!.status!;
    const withStatus = (given: StewardStatus | null): Conductor => ({ ...nix, steward: { ...nix.steward!, status: given } });
    expect(make(withStatus({ ...status, doorbell: "missing" }), null).line).toBe(STEWARD_LINE + " \u00B7 doorbell missing");
    // A doorbell this build does not know shows nothing, and a STATUS without a stamp of its last post says so.
    expect(make(withStatus({ ...status, doorbell: "silenced", last_post_at: null }), null).line).toBe("tick 15 \u00B7 open 6 \u00B7 active 2 \u00B7 last post none");
    expect(make(withStatus(null), null).line).toBe("no STATUS");
    const gone = make({ ...withStatus(null), session_id: null }, null);
    expect([gone.line, gone.word, gone.accessibilityLabel]).toEqual(["not running", null, "nix-steward, +nix-config. not running"]);
  });

  // The fix wave of W4 (X3): a conductor's row has a still form beside its
  // line, the line as it takes room with no age in it, by which a steward's
  // detail keys what stands over its write controls. The drawn line counts
  // its age on; the still form does not move with the clock.
  it("aConductorsStillFormHoldsNoAge", () => {
    const nix = fleet.conductors[1]!, status = nix.steward!.status!;
    const withStatus = (given: StewardStatus | null): Conductor => ({ ...nix, steward: { ...nix.steward!, status: given } });
    const steward = (conductor: Conductor, at: FleetClock): ConductorRow =>
      conductorRow({ conductor, session: fleet.sessions[3]!, host: fleet.hosts[0]!, sources: fleet.sources, scannerLastPassAt: null, clock: at, timeZone: LA });
    // Two clocks a minute apart.
    const first = steward(nix, now), later = steward(nix, clock(60));
    expect([first.line, later.line]).toEqual([STEWARD_LINE, "tick 15 \u00B7 open 6 \u00B7 active 2 \u00B7 last post 20m ago"]);
    expect([first.still, later.still]).toEqual(["[15,6,2,true,false]", "[15,6,2,true,false]"]);
    // A post seconds old, whose age the line counts on at every second.
    const fresh = withStatus({ ...status, last_post_at: on("22:19:55") });
    const seconds = [0, 1, 2, 50, 51].map((ranS) => steward(fresh, clock(ranS)));
    expect(seconds.map((row) => row.line.split(" \u00B7 ").at(-1))).toEqual(["last post 10 s ago", "last post 11 s ago", "last post 12 s ago", "last post 1m ago", "last post 1m ago"]);
    expect(new Set(seconds.map((row) => row.still))).toEqual(new Set(["[15,6,2,true,false]"]));
    // What takes room is in it, each in its own place: the tick, the two counts, whether there is a last post, and the doorbell's words.
    const stills = [withStatus({ ...status, tick: 16 }), withStatus({ ...status, open: 7 }), withStatus({ ...status, active: 3 }), withStatus({ ...status, last_post_at: null }),
      withStatus({ ...status, last_post_at: "yesterday" }), withStatus({ ...status, doorbell: "missing" }), withStatus({ ...status, doorbell: "silenced" })]
      .map((conductor) => steward(conductor, now).still);
    expect(stills).toEqual(["[16,6,2,true,false]", "[15,7,2,true,false]", "[15,6,3,true,false]", "[15,6,2,false,false]", "[15,6,2,false,false]", "[15,6,2,true,true]",
      "[15,6,2,true,false]"]);
    // A steward with no STATUS, and a conductor with no session, read their line, which holds no age.
    expect([steward(withStatus(null), now).still, steward({ ...nix, session_id: null }, clock(60)).still]).toEqual(["no STATUS", "not running"]);
    // The director: whether it runs, and whether the scanner has a last pass; never the pass's age.
    const director = (scan: string | null, at: FleetClock, running: boolean = true): ConductorRow =>
      conductorRow({ conductor: { ...fleet.conductors[0]!, running }, session: fleet.sessions[2]!, host: fleet.hosts[0]!, sources: fleet.sources, scannerLastPassAt: scan,
        clock: at, timeZone: LA });
    expect([director(SCAN, now).line, director(SCAN, clock(1)).line]).toEqual(["running \u00B7 last scan 40 s ago", "running \u00B7 last scan 41 s ago"]);
    expect([director(SCAN, now).still, director(SCAN, clock(1)).still, director(null, now).still, director("yesterday", now).still, director(SCAN, now, false).still])
      .toEqual(["[true,true]", "[true,true]", "[true,false]", "[true,false]", "[false,true]"]);
  });

  // The plan's lines, then the Swift's.
  it("aTopicsRowAndAHostsLine", () => {
    const s = fleetFull();
    expect(topicRow({ topic: s.topics[1]!, sources: s.sources, clock: now, timeZone: LA })).toEqual({ id: "nix-config", name: "+nix-config",
      line: "12 posts in 7 days \u00B7 last 18:48Z \u00B7 3 members", asOf: null, grey: false, steward: "nix-steward",
      accessibilityLabel: "+nix-config. 12 posts in 7 days \u00B7 last 18:48Z \u00B7 3 members" });
    expect(s.hosts.map((h) => hostLine(h, LA))).toEqual(["2 archived", null, "unreachable since 12:14"]);
    expect(hostLine({ ...s.hosts[2]!, archived: 1 }, LA)).toBe("unreachable since 12:14 \u00B7 1 archived");

    const make = (topic: FleetTopic): TopicRow => topicRow({ topic, sources: fleet.sources, clock: now, timeZone: LA });
    expect([make(fleet.topics[0]!).line, make(fleet.topics[0]!).steward]).toEqual(["3 posts in 7 days \u00B7 last 17:02Z \u00B7 0 members", null]);
    expect(make({ ...fleet.topics[0]!, posts_7d: 1, last_post_at: null, subscribers: ["nix-1"] }).line).toBe("1 post in 7 days \u00B7 last post none \u00B7 1 member");
  });

  // The row's last line is grey as the value it shows is: a doing line with
  // its host's listing, a said line with the read that served it, and either
  // once the snapshot is old.
  it("theLastLineGreysWithItsOwnSource", () => {
    const doing = answer(IDS.clio, { doing: "agent: translate chapter 4", as_of: AT });
    expect([rowOf(5, { read: doing, readAt: AT }).lastGrey, rowOf(4, { read: doing, readAt: AT }).lastGrey]).toEqual([true, false]);
    const said = answer(IDS.ares, { said: "Done.", as_of: on("22:17:04") });
    expect([rowOf(0, { read: said, readAt: AT }).lastGrey, rowOf(0, { read: said, readAt: AT }).grey]).toEqual([true, false]);
    expect(rowOf(0, { read: said, readAt: on("22:20:04") }).lastGrey).toBe(false);
    expect(rowOf(0, { read: said, readAt: on("22:20:04"), clock: clock(91) }).lastGrey).toBe(true);
    // With no line there is nothing to grey, and a said line whose read's `at` is not known greys only with the snapshot.
    expect([rowOf(5).lastGrey, rowOf(0, { read: said }).lastGrey, rowOf(0, { read: said, clock: clock(91) }).lastGrey]).toEqual([false, false, true]);
    const none = answer(IDS.ares, {});
    expect([rowOf(0, { read: none, readAt: AT }).last, rowOf(0, { read: none, readAt: AT }).lastGrey]).toEqual([null, false]);
    // A said line is not grey because its row is. A row of andoria-08, which
    // is reachable, as of a listing more than three of its periods old, with
    // a said line read at the on-screen read's own time: the line is fresh on
    // it, with no `as of` of its own.
    const fresh = answer(IDS.andoria, { said: "Back.", as_of: AT });
    const onGrey = rowOf(4, { read: fresh, readAt: AT, edit: { as_of: on("22:17:04") } });
    expect([onGrey.grey, onGrey.asOf, onGrey.lastGrey, onGrey.lastAsOf, onGrey.last]).toEqual([true, "as of 14:17", false, null, 'said "Back."']);
  });

  // A session whose host the snapshot marks unreachable is grey from that
  // snapshot on, however new the host's last listing is; its `as of {time}`
  // is that listing's, and its last line, doing or said, greys with it under
  // that one `as of`, whatever the read behind the line says of its own age.
  // The plan's lines, on clio, then the Swift's, on andoria-08 marked down.
  it("aSessionOfAnUnreachableHostIsGreyAtOnceUnderOneAsOf", () => {
    const s = fleetFull();
    const row = sessionRow({ session: s.sessions[5]!, host: s.hosts[2]!, read: read(IDS.clio), readAt: AT, clock: now, timeZone: LA });
    expect([row.word, row.reason, row.grey, row.asOf, row.last, row.lastGrey, row.lastAsOf, row.age])
      .toEqual(["Unreachable", "clio unreachable since 12:14", true, "as of 12:13", 'said "Translated chapter 3."', true, null, "2h"]);

    // andoria-08's listing is 53 s old, under three of its 60 s: nothing greys by its age.
    const up = fleet.hosts[1]!, down: FleetHost = { ...up, reachable: false, since: on("22:19:40") };
    const under = (host: FleetHost | null, p: { read?: SessionRead; readAt?: string; edit?: Partial<FleetSession> } = {}): FleetRow =>
      sessionRow({ session: { ...fleet.sessions[4]!, ...p.edit }, host, read: p.read ?? null, readAt: p.readAt ?? null, clock: now, timeZone: LA });
    expect([under(up).grey, under(up).asOf]).toEqual([false, null]);
    const alone = under(down);
    expect([alone.grey, alone.asOf, alone.last, alone.lastGrey, alone.lastAsOf]).toEqual([true, "as of 14:19", null, false, null]);
    // A said line whose own read is new, one whose read is older than the
    // listing, and one held 90 s behind the snapshot: each grey with the row,
    // and none with an `as of` of its own.
    const fresh = answer(IDS.andoria, { said: "Pushed a59751f", as_of: AT });
    const earlier = answer(IDS.andoria, { said: "Pushed a59751f", as_of: on("22:10:00") });
    for (const said of [under(down, { read: fresh, readAt: AT }), under(down, { read: earlier, readAt: AT }), under(down, { read: fresh, readAt: on("22:18:00") })]) {
      expect([said.grey, said.asOf, said.lastGrey, said.lastAsOf]).toEqual([true, "as of 14:19", true, null]);
      expect(said.accessibilityLabel.endsWith('said "Pushed a59751f". as of 14:19')).toBe(true);
    }
    // The same reads on the host while it is reachable keep their own rule: the row fresh, the old read's line grey.
    expect(under(up, { read: fresh, readAt: AT }).lastGrey).toBe(false);
    expect(under(up, { read: earlier, readAt: AT }).lastAsOf).toBe("as of 14:10");
    const doing = answer(IDS.andoria, { doing: "workflow ledger-check 3/5 \u00B7 6m12s" });
    for (const line of [under(down, { read: doing, readAt: AT }), under(down, { read: doing, readAt: on("22:18:00") })]) {
      expect([line.grey, line.lastGrey, line.lastAsOf, line.asOf]).toEqual([true, true, null, "as of 14:19"]);
    }
    // A host never listed has no time to give; a host the snapshot does not list is no unreachable one.
    expect([under(down, { edit: { as_of: null } }).grey, under(down, { edit: { as_of: null } }).asOf]).toEqual([true, null]);
    expect(under(null).grey).toBe(false);
    // A conductor's row shows its session's word and reason, and greys with them at once.
    const steward = (host: FleetHost): ConductorRow =>
      conductorRow({ conductor: fleet.conductors[1]!, session: fleet.sessions[3]!, host, sources: fleet.sources, scannerLastPassAt: null, clock: now, timeZone: LA });
    const marked = steward({ ...fleet.hosts[0]!, reachable: false });
    expect([marked.grey, marked.asOf, marked.sourceGrey]).toEqual([true, "as of 14:20", false]);
    expect(steward(fleet.hosts[0]!).grey).toBe(false);
  });

  // A last line, doing or said, whose on-screen read is more than 90 s behind
  // the snapshot is grey, whatever the row is: the model keeps a line while
  // the asks for it fail and once nothing asks for it. Both stamps are
  // hera's. The plan's lines, to the millisecond, then the Swift's.
  it("aLastLineHeldNinetySecondsBehindTheSnapshotIsGrey", () => {
    const s = fleetFull(), behind = "2026-11-07T22:18:34.999Z";
    const doing = sessionRow({ session: s.sessions[4]!, host: s.hosts[1]!, read: read(IDS.andoria, behind), readAt: behind, clock: now, timeZone: LA });
    expect([doing.grey, doing.lastGrey, doing.lastAsOf]).toEqual([false, true, "as of 14:18"]);
    const said = sessionRow({ session: s.sessions[0]!, host: s.hosts[0]!, read: read(IDS.ares, behind), readAt: behind, clock: now, timeZone: LA });
    expect([said.grey, said.lastGrey, said.lastAsOf]).toEqual([false, true, "as of 14:18"]);
    const just = "2026-11-07T22:18:35.000Z";                                  // 90 s exactly: not yet
    expect(sessionRow({ session: s.sessions[0]!, host: s.hosts[0]!, read: read(IDS.ares, just), readAt: just, clock: now, timeZone: LA }).lastGrey).toBe(false);

    expect(heldIsGrey(on("23:20:05"), AT)).toBe(false);                       // a read after the snapshot
    const atNinety = on("22:18:35"), past = on("22:18:34");
    const working = answer(IDS.andoria, { said: "Pushed a59751f", doing: "workflow ledger-check 3/5 \u00B7 6m12s", as_of: past });
    expect([rowOf(4, { read: working, readAt: atNinety }).lastGrey, rowOf(4, { read: working, readAt: past }).lastGrey, rowOf(4, { read: working, readAt: past }).grey])
      .toEqual([false, true, false]);
    expect(rowOf(4, { read: working, readAt: past }).last).toBe("doing: workflow ledger-check 3/5 \u00B7 6m12s");
    const done = answer(IDS.ares, { said: "Done.", as_of: past });
    expect([rowOf(0, { read: done, readAt: atNinety }).lastGrey, rowOf(0, { read: done, readAt: past }).lastGrey, rowOf(0, { read: done, readAt: past }).grey])
      .toEqual([false, true, false]);
    // With the read's `at` not known nothing is judged by it.
    expect([rowOf(4, { read: working }).lastGrey, rowOf(0, { read: done }).lastGrey]).toEqual([false, false]);
  });

  // A last line that is grey says since when, in words and aloud, and not by
  // its colour alone. A said line reads `as of {time}` from the read its
  // `said` comes from, under the line and before the row's own; once, when
  // the row's reads the same.
  it("aGreyLastLineReadsItsOwnAsOf", () => {
    // The said line alone is grey, by its own read: the row is fresh and has no `as of`.
    const said = answer(IDS.ares, { said: "Done.", as_of: on("22:17:04") });
    const alone = rowOf(0, { read: said, readAt: AT });
    expect([alone.lastGrey, alone.grey, alone.asOf, alone.lastAsOf]).toEqual([true, false, null, "as of 14:17"]);
    expect(alone.accessibilityLabel).toBe('Needs you, ares-pipeline, on hera, 1 waiting on you, 11 minutes ago. said "Done.". as of 14:17');
    // A said line that is not grey reads none.
    const fresh = rowOf(0, { read: said, readAt: on("22:20:04") });
    expect([fresh.lastGrey, fresh.lastAsOf, fresh.accessibilityLabel.endsWith('said "Done."')]).toEqual([false, null, true]);
    // The row grey too, by a listing of a reachable host more than three
    // periods old: both, the line's first; and once when they read the same.
    const stale = { as_of: on("22:17:04") };
    const far = answer(IDS.andoria, { said: "Translated chapter 3.", as_of: on("22:10:00") });
    const both = rowOf(4, { read: far, readAt: AT, edit: stale });
    expect([both.lastAsOf, both.asOf]).toEqual(["as of 14:10", "as of 14:17"]);
    expect(both.accessibilityLabel.endsWith('said "Translated chapter 3.". as of 14:10. as of 14:17')).toBe(true);
    const same = rowOf(4, { read: answer(IDS.andoria, { said: "Translated chapter 3.", as_of: on("22:17:04") }), readAt: AT, edit: stale });
    expect([same.lastAsOf, same.asOf]).toEqual([null, "as of 14:17"]);
    expect(same.accessibilityLabel.endsWith('said "Translated chapter 3.". as of 14:17')).toBe(true);
    // clio is unreachable: its row and its line read the listing's `as of` once, whatever the line's own read says.
    const clio = rowOf(5, { read: answer(IDS.clio, { said: "Translated chapter 3.", as_of: on("20:10:00") }), readAt: AT });
    expect([clio.lastAsOf, clio.asOf]).toEqual([null, "as of 12:13"]);
    // Grey with the old snapshot: the said line's own read, then the row's listing.
    const old = rowOf(0, { read: said, readAt: on("22:20:04"), clock: clock(91) });
    expect([old.lastGrey, old.lastAsOf, old.asOf]).toEqual([true, "as of 14:17", "as of 14:20"]);
    // A line held 90 s behind the snapshot: a said line still reads its own
    // read's time, and one whose read gives none, like a doing line, the time
    // of the on-screen read that served it.
    const past = on("22:18:34");
    expect(rowOf(0, { read: said, readAt: past }).lastAsOf).toBe("as of 14:17");
    const undated = answer(IDS.ares, { said: "Done." });
    expect([rowOf(0, { read: undated, readAt: past }).lastAsOf, rowOf(0, { read: undated, readAt: AT }).lastAsOf]).toEqual(["as of 14:18", null]);
    expect(rowOf(0, { read: undated, readAt: AT, clock: clock(91) }).lastAsOf).toBeNull();
    const doing = answer(IDS.andoria, { doing: "agent: check the ledger" });
    const held = rowOf(4, { read: doing, readAt: past });
    expect([held.lastGrey, held.grey, held.lastAsOf]).toEqual([true, false, "as of 14:18"]);
    expect(held.accessibilityLabel.endsWith("doing: agent: check the ledger. as of 14:18")).toBe(true);
    // A doing line grey only as its row is has the row's `as of` and none of its own.
    const listed = rowOf(5, { read: doing, readAt: AT });
    expect([listed.lastGrey, listed.lastAsOf, listed.asOf]).toEqual([true, null, "as of 12:13"]);
    expect([rowOf(4, { read: doing, readAt: AT }).lastAsOf, rowOf(0).lastAsOf]).toEqual([null, null]);
  });

  // A session whose host the snapshot does not list is judged by a remote's period, 60 s.
  it("aSessionWithoutItsHostIsJudgedByARemotesPeriod", () => {
    const unlisted = (time: string): FleetRow =>
      sessionRow({ session: { ...fleet.sessions[0]!, as_of: on(time) }, host: null, read: null, readAt: null, clock: now, timeZone: LA });
    expect([unlisted("22:17:05").grey, unlisted("22:17:04").grey, unlisted("22:17:04").asOf]).toEqual([false, true, "as of 14:17"]);
  });

  it("aRoleMarkIsSpokenBeforeTheAge", () => {
    expect(rowOf(2).accessibilityLabel).toBe("Idle, conductor-director, on hera, at its prompt, director, now");
  });

  // A conductor's and a topic's row is grey by its own source, reads
  // `as of {time}` from it, and says so aloud. The Swift's snapshot without
  // its sources is here one whose four sources are null, as the decoder
  // gives it; its lines on an older gateway's row have no counterpart.
  it("aConductorsAndATopicsRowGreyWithTheirSource", () => {
    const conductor = (index: number, sources: FleetSources, c: FleetClock = now): ConductorRow =>
      conductorRow({ conductor: fleet.conductors[index]!, session: null, host: null, sources, scannerLastPassAt: null, clock: c, timeZone: LA });
    const fresh = source(30, on("22:20:01"));
    // The steward's row follows `stewards` (three periods of 10 s), the director's `conductors` (three of 30 s).
    const stewardsOld: FleetSources = { conductors: fresh, stewards: source(10, on("22:19:34")), channels: fresh, mail_doctor: null };
    expect([conductor(1, stewardsOld).grey, conductor(1, stewardsOld).asOf, conductor(0, stewardsOld).grey]).toEqual([true, "as of 14:19", false]);
    expect(conductor(1, stewardsOld).accessibilityLabel).toBe("nix-steward, +nix-config. " + STEWARD_LINE + ". as of 14:19");
    const conductorsOld: FleetSources = { conductors: source(30, on("22:18:34")), stewards: fresh, channels: fresh, mail_doctor: null };
    expect([conductor(0, conductorsOld).grey, conductor(0, conductorsOld).asOf, conductor(1, conductorsOld).grey]).toEqual([true, "as of 14:18", false]);
    expect([conductor(0, conductorsOld).accessibilityLabel, conductor(0, fleet.sources).asOf]).toEqual(["director. running. as of 14:18", null]);
    // A source never read, or a snapshot without its sources, is grey with no time to give.
    const never: FleetSources = { conductors: source(30, null), stewards: null, channels: source(60, null), mail_doctor: null };
    expect([conductor(0, never).grey, conductor(0, never).asOf, conductor(1, never).grey, conductor(1, NO_SOURCES).grey]).toEqual([true, null, true, true]);
    // A snapshot read more than 90 s ago greys the row, as of its source's last read.
    expect([conductor(1, fleet.sources, clock(91)).grey, conductor(1, fleet.sources, clock(91)).asOf]).toEqual([true, "as of 14:20"]);

    const topic = (sources: FleetSources, c: FleetClock = now): TopicRow => topicRow({ topic: fleet.topics[0]!, sources, clock: c, timeZone: LA });
    const plain = topic(fleet.sources);
    expect([plain.grey, plain.asOf, plain.name, plain.steward]).toEqual([false, null, "+fleet", null]);
    const channelsOld: FleetSources = { conductors: fresh, stewards: fresh, channels: source(60, on("22:17:04")), mail_doctor: null };
    expect([topic(channelsOld).grey, topic(channelsOld).asOf]).toEqual([true, "as of 14:17"]);
    expect(topic(channelsOld).accessibilityLabel).toBe("+fleet. 3 posts in 7 days \u00B7 last 17:02Z \u00B7 0 members. as of 14:17");
    expect([topic(never).grey, topic(never).asOf, topic(NO_SOURCES).grey, topic(fleet.sources, clock(91)).asOf]).toEqual([true, null, true, "as of 14:19"]);
  });

  // A conductor's row shows its session's word and reason, which no other row
  // of the Fleet does, so it is grey by that session's host's listing too, as
  // the session's own row would be, and says since when. The Swift's lines on
  // an older gateway's row have no counterpart.
  it("aConductorsRowGreysWithItsSessionsHostsListing", () => {
    const hera = fleet.hosts[0]!;
    const make = (index: number, asOf: string | null, host: FleetHost | null,
      p: { sources?: FleetSources; clock?: FleetClock; edit?: Partial<Conductor>; without?: boolean } = {}): ConductorRow => {
      const session = { ...fleet.sessions[index === 0 ? 2 : 3]!, as_of: asOf };
      return conductorRow({ conductor: { ...fleet.conductors[index]!, ...p.edit }, session: p.without === true ? null : session, host,
        sources: p.sources ?? fleet.sources, scannerLastPassAt: null, clock: p.clock ?? now, timeZone: LA });
    };
    for (const index of [0, 1]) {
      // hera's listing, three periods of 10 s, to the second.
      expect([make(index, on("22:19:35"), hera).grey, make(index, on("22:19:35"), hera).asOf], String(index)).toEqual([false, null]);
      const stale = make(index, on("22:19:34"), hera);
      expect([stale.grey, stale.asOf, stale.accessibilityLabel.endsWith(". as of 14:19")], String(index)).toEqual([true, "as of 14:19", true]);
      expect([stale.word !== null, stale.reason !== null], String(index)).toEqual([true, true]);
      // The row carries its own source's grey beside the joined one, and the
      // listing's age is none of it. A steward's Purpose, which is TOPIC.md's,
      // greys by that alone.
      expect(stale.sourceGrey, String(index)).toBe(false);
      // A host the snapshot does not list is judged by a remote's period, 60 s.
      expect([make(index, on("22:17:05"), null).grey, make(index, on("22:17:04"), null).grey], String(index)).toEqual([false, true]);
      // A session never listed is grey with no time to give.
      expect([make(index, null, hera).grey, make(index, null, hera).asOf], String(index)).toEqual([true, null]);
      // With no session to show, and for a conductor that names none, the listing greys nothing.
      expect(make(index, on("20:00:00"), hera, { without: true }).grey, String(index)).toBe(false);
      expect(make(index, on("20:00:00"), hera, { edit: { session_id: null } }).grey, String(index)).toBe(false);
    }
    // Its own source and the listing both old: as of the earlier of the two reads, whichever it is.
    const stewards = (time: string): FleetSources => ({ ...fleet.sources, stewards: source(10, on(time)), mail_doctor: null });
    expect(make(1, on("22:18:00"), hera, { sources: stewards("22:19:00") }).asOf).toBe("as of 14:18");
    expect(make(1, on("22:19:00"), hera, { sources: stewards("22:17:00") }).asOf).toBe("as of 14:17");
    expect(make(1, on("22:20:01"), hera, { sources: stewards("22:17:00") }).asOf).toBe("as of 14:17");
    // Its own source old under a fresh listing: grey both ways; and with no session to show, by its source alone.
    const own = make(1, on("22:20:01"), hera, { sources: stewards("22:17:00") });
    expect([own.grey, own.sourceGrey]).toEqual([true, true]);
    const alone = make(1, null, hera, { sources: stewards("22:17:00"), without: true });
    expect([alone.grey, alone.sourceGrey, make(1, null, hera, { without: true }).sourceGrey]).toEqual([true, true, false]);
    // An old snapshot greys both: the earlier again, here the listing's.
    const old = make(1, on("22:19:59"), hera, { clock: clock(91) });
    expect([old.grey, old.sourceGrey, old.asOf]).toEqual([true, true, "as of 14:19"]);
  });

  // A conductor whose session the snapshot does not hold keeps its line and
  // has no word; the director that does not run says so whatever the
  // scanner's last pass.
  it("aConductorWithoutItsSessionHasItsLineAlone", () => {
    const make = (conductor: Conductor, session: FleetSession | null): ConductorRow =>
      conductorRow({ conductor, session, host: fleet.hosts[0]!, sources: fleet.sources, scannerLastPassAt: SCAN, clock: now, timeZone: LA });
    const director = make(fleet.conductors[0]!, null);
    expect([director.word, director.reason, director.line, director.isSteward]).toEqual([null, null, "running \u00B7 last scan 40 s ago", false]);
    expect([director.id, director.sessionId]).toEqual(["director", IDS.director]);
    expect(make({ ...fleet.conductors[0]!, running: false }, fleet.sessions[2]!).line).toBe("not running");
    // A session of a status this build does not know gives its reason and no word.
    const odd = make(fleet.conductors[1]!, { ...fleet.sessions[3]!, status: "napping", reason: { code: "napping", text: "napping until 15:00" } });
    expect([odd.word, odd.reason]).toEqual([null, "napping until 15:00"]);
    expect(odd.accessibilityLabel).toBe("nix-steward, +nix-config, napping until 15:00. " + STEWARD_LINE);
  });
});

describe("the plan's own cases", () => {
  // Review Focus 1: the word is a map of the served status and of nothing
  // else, and the reason is hera's text whatever it holds.
  it("theWordIsAMapOfTheServedStatusAndTheReasonIsShownAsItStands", () => {
    const s = fleetFull(), base = s.sessions[0]!;
    const row = (session: FleetSession) => sessionRow({ session, host: s.hosts[0]!, read: null, readAt: null, clock: now, timeZone: LA });
    for (const text of ["1 waiting on you", "napping until 15:00", "", "<b>menu</b> open & waiting", "  two  spaces  ", "caf\u00E9 \u2014 r\u00E9sum\u00E9"]) {
      const drawn = row({ ...base, reason: { code: "anything", text } });
      expect(drawn.reason, JSON.stringify(text)).toBe(text);                  // hera's text, whatever it holds: never trimmed, mapped or mended
      expect(drawn.word).toBe("Needs you");                                   // the status decides the word; the reason never does
    }
    // A status and a reason that disagree are each shown as served: the client reconciles nothing.
    const odd = row({ ...base, status: "idle" });
    expect([odd.word, odd.reason]).toEqual(["Idle", "1 waiting on you"]);
    // The reason's code changes nothing that is drawn.
    expect(row({ ...base, reason: { code: "menu_open", text: "x" } })).toEqual(row({ ...base, reason: { code: "zzz", text: "x" } }));
    // Every session of the fleet of every word, in its order: the word its status has, and hera's own reason beside it.
    const w = fleetWords();
    const all = w.sessions.map((session) => sessionRow({ session, host: w.hosts.find((h) => h.host === session.host) ?? null, read: null, readAt: null, clock: now, timeZone: LA }));
    expect(all.map((one) => one.word)).toEqual(["Needs you", "Error", "Limited", "Paused", "Stale", "Working", "Idle", "Idle", null, "Stopped", "Stopped", "Unreachable"]);
    expect(all.map((one) => one.reason)).toEqual(w.sessions.map((session) => session.reason.text));
    expect(all.map((one) => one.status)).toEqual(w.sessions.map((session) => session.status));
  });

  // The coordinator's ruling E6: the look's dot beside a word, one of its
  // five, by the served status, and none for a status outside the nine. No
  // status gives the solid `running` dot.
  it("aStatusHasItsDotAndAStatusOutsideTheNineHasNone", () => {
    const table: [string, string | null][] = [["unreachable", "waiting"], ["needs_you", "waiting"], ["error", "error"], ["limited", "waiting"], ["paused", "idle"],
      ["stale", "waiting"], ["working", "working"], ["idle", "idle"], ["stopped", "idle"], ["napping", null], ["", null], ["Working", null], ["running", null]];
    expect(table.map(([status]) => [status, statusDot(status)])).toEqual(table);
    expect(table.slice(0, 9).map(([status]) => status)).toEqual(STATUS_PRECEDENCE);   // the nine, each once
    // A row hands the dot of its session's status on, and a conductor's row
    // its session's, with none where it has no session to show.
    expect([rowOf(0).dot, rowOf(1).dot, rowOf(2).dot, rowOf(5).dot, rowOf(0, { edit: { status: "error" } }).dot]).toEqual(["waiting", "working", "idle", "waiting", "error"]);
    const conductor = (session: FleetSession | null, edit: Partial<Conductor> = {}): ConductorRow =>
      conductorRow({ conductor: { ...fleet.conductors[1]!, ...edit }, session, host: fleet.hosts[0]!, sources: fleet.sources, scannerLastPassAt: null, clock: now, timeZone: LA });
    expect([conductor(fleet.sessions[3]!).dot, conductor(null).dot, conductor(fleet.sessions[3]!, { session_id: null }).dot]).toEqual(["waiting", null, null]);
    expect(conductor({ ...fleet.sessions[3]!, status: "napping" }).dot).toBeNull();
  });

  // The wire time of a session's last activity goes on as served, for the
  // element that draws the age, whatever the age reads; null with none.
  it("aRowHandsOnTheWireTimeOfItsLastActivity", () => {
    expect([rowOf(4).lastActivityAt, rowOf(4, { clock: clock(3600) }).lastActivityAt, rowOf(4, { edit: { last_activity_at: null } }).lastActivityAt])
      .toEqual(["2026-11-07T22:19:01.000Z", "2026-11-07T22:19:01.000Z", null]);
  });

  // A said line whose read gives no `as_of` reads the on-screen read's time
  // only while that read is what greys it. Grey with an old snapshot alone,
  // under a read a minute behind the snapshot and so not held, it has no time
  // of its own, and the row's `as of` stands under it. The Swift's line on
  // this has the read at the snapshot's own minute, where the two would read
  // the same.
  it("anUndatedSaidLineGreyOnlyWithTheSnapshotHasNoAsOfOfItsOwn", () => {
    const undated = answer(IDS.ares, { said: "Done." });
    const old = rowOf(0, { read: undated, readAt: on("22:19:05"), clock: clock(91) });
    expect([old.lastGrey, old.lastAsOf, old.asOf]).toEqual([true, null, "as of 14:20"]);
    expect(old.accessibilityLabel.endsWith('said "Done.". as of 14:20')).toBe(true);
    const fresh = rowOf(0, { read: undated, readAt: on("22:19:05") });
    expect([fresh.lastGrey, fresh.lastAsOf, fresh.asOf]).toEqual([false, null, null]);
  });

  // A conductor's session counts only while the Conductor names one: a
  // session handed with a Conductor that has no `session_id` gives no word,
  // no reason and no grey of its listing.
  it("aConductorThatNamesNoSessionShowsNoneHandedToIt", () => {
    const gone = conductorRow({ conductor: { ...fleet.conductors[1]!, session_id: null }, session: { ...fleet.sessions[3]!, as_of: on("20:00:00") },
      host: fleet.hosts[0]!, sources: fleet.sources, scannerLastPassAt: null, clock: now, timeZone: LA });
    expect(gone).toEqual({ id: "nix-steward", name: "nix-steward", topic: "+nix-config", word: null, dot: null, reason: null, line: "not running", still: "not running",
      asOf: null, grey: false, sourceGrey: false, sessionId: null, isSteward: true, accessibilityLabel: "nix-steward, +nix-config. not running" });
    // A steward-role Conductor served without its own fields has no STATUS to read.
    const bare = conductorRow({ conductor: { ...fleet.conductors[1]!, steward: null }, session: null, host: null, sources: fleet.sources, scannerLastPassAt: SCAN,
      clock: now, timeZone: LA });
    expect(bare.line).toBe("no STATUS");
  });

  // No decoded stamp is anything but a wire time. One that is none, planted
  // here, gives its line without a time, and no age.
  it("aStampThatIsNoWireTimeGivesItsLineWithoutATime", () => {
    const said = answer(IDS.ares, { said: "Done.", said_at: "yesterday", as_of: AT });
    expect(rowOf(0, { read: said, readAt: AT }).last).toBe('said "Done."');
    expect([rowOf(0, { edit: { last_activity_at: "yesterday" } }).age, rowOf(0, { edit: { last_activity_at: "yesterday" } }).lastActivityAt]).toEqual([null, "yesterday"]);
    expect(topicRow({ topic: { ...fleet.topics[1]!, last_post_at: "yesterday" }, sources: fleet.sources, clock: now, timeZone: LA }).line)
      .toBe("12 posts in 7 days \u00B7 last post none \u00B7 3 members");
    const nix = fleet.conductors[1]!;
    const undated: Conductor = { ...nix, steward: { ...nix.steward!, status: { ...nix.steward!.status!, last_post_at: "yesterday" } } };
    expect(conductorRow({ conductor: undated, session: null, host: null, sources: fleet.sources, scannerLastPassAt: null, clock: now, timeZone: LA }).line)
      .toBe("tick 15 \u00B7 open 6 \u00B7 active 2 \u00B7 last post none");
    expect(conductorRow({ conductor: fleet.conductors[0]!, session: null, host: null, sources: fleet.sources, scannerLastPassAt: "yesterday", clock: now, timeZone: LA }).line)
      .toBe("running");
    // A host that is unreachable since no moment a wire time names has no time to say, and says its archived sessions alone.
    expect([hostLine({ ...fleet.hosts[2]!, since: "yesterday" }, LA), hostLine({ ...fleet.hosts[2]!, since: "yesterday", archived: 3 }, LA)]).toEqual([null, "3 archived"]);
  });

  // The times of a row are read in the zone handed in; a topic's newest post keeps its own UTC form in any.
  it("aRowsTimesAreInTheZoneGivenAndATopicsInUtc", () => {
    const said = answer(IDS.clio, { said: "Translated chapter 3.", said_at: on("20:05:40"), as_of: on("20:13:00") });
    const utc = sessionRow({ session: fleet.sessions[5]!, host: fleet.hosts[2]!, read: said, readAt: AT, clock: now, timeZone: "UTC" });
    expect([utc.asOf, utc.last]).toEqual(["as of 20:13", 'said 20:05 "Translated chapter 3."']);
    expect(hostLine(fleet.hosts[2]!, "UTC")).toBe("unreachable since 20:14");
    expect(topicRow({ topic: fleet.topics[1]!, sources: fleet.sources, clock: now, timeZone: "Asia/Tokyo" }).line).toBe("12 posts in 7 days \u00B7 last 18:48Z \u00B7 3 members");
  });
});
