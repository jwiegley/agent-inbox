import { describe, expect, it } from "vitest";
import { glance, glanceActs, glanceColour, glanceHead, glanceStays, glanceWord, whyText, GOAL_RESUME, WHY_TEXT } from "../../../src/core/stream/glance";
import type { FleetRow } from "../../../src/core/side/rows";
import { expectDecls } from "../../support/css";
import { readText } from "../../support/node";

const row = (id: string, title: string, status: string, roleMark: string | null = null): FleetRow =>
  ({ id, title, status, word: status, host: "hera", grey: false, roleMark, goal: null } as FleetRow);

// What the rule reads of a row: its status, the Fleet's word for it, and its goal's state where hera serves one.
const WORDS: Record<string, string> = { working: "Working", idle: "Idle", needs_you: "Needs you", error: "Error", paused: "Paused", limited: "Limited" };
const of = (status: string, goal?: string | null, wait: boolean = false): Pick<FleetRow, "status" | "goal" | "word"> =>
  ({ status, word: WORDS[status] ?? null, goal: goal === undefined || goal === null ? null
    : { state: goal, since: "2026-12-04T19:27:00.000Z", wait: wait ? { until: "2026-12-06T23:00:00.000Z", next_check: null } : null } });

describe("the fleet at a glance (J158)", () => {
  // John, 2026-12-09 (J201): "and then a new item appears in the inbox, do not change the view of the items with their
  // statuses ... Only when I have clicked a newly appearing inbox item should my view on the right change".
  it("besideTheListTheSummaryComesAtAClearInboxAndStaysThoughItemsComeUntilHeOpensSomething", () => {
    const at = (clear: boolean, onStream = true, wide = true) => ({ wide, onStream, clear });
    // It comes only at a clear list, on the stream's own route, beside the list.
    expect([glanceStays(false, at(true)), glanceStays(false, at(false)), glanceStays(false, at(true, false)), glanceStays(false, at(true, true, false))])
      .toEqual([true, false, false, false]);
    // Once there, an item's coming to the list does not take it away.
    expect(glanceStays(true, at(false))).toBe(true);
    // His opening of an item, or of any other screen, does; and so does one column, where the list has it.
    expect([glanceStays(true, at(false, false)), glanceStays(true, at(true, false)), glanceStays(true, at(false, true, false))]).toEqual([false, false, false]);
    // Back on the stream's route beside a list that still holds items, it is not there until the list reads clear again.
    let held = glanceStays(false, at(true));
    for (const step of [at(false), at(false, false), at(false), at(false), at(true), at(false)]) held = glanceStays(held, step);
    expect(held).toBe(true);
    held = glanceStays(true, at(false, false));
    expect([held, glanceStays(held, at(false))]).toEqual([false, false]);
  });

  // John, 2026-12-09 (J198, J199): "for all of the blocked and the paused I would like there to be two links next to the
  // session name. One is the resume link to send the goal resume command, and the other is a Y link which sends that
  // question I told you asking why are you blocked or paused and what can I do to help you continue work on the goal".
  it("aPausedAndABlockedPiSessionsLineHaveTheTwoLinksResumeAndWhyAndNoOtherLineHasAny", () => {
    for (const state of ["paused", "blocked"] as const) {
      expect(glanceActs(of("idle", state), "pi"), state).toEqual([
        { kind: "resume", text: "/goal-resume", asCommand: true, label: "Resume", says: "Resume the goal" },
        { kind: "why", text: "Why are you blocked, or paused? What is needed and how can I help you to continue?", asCommand: false, label: "Why",
          says: "Ask why it is " + state },
      ]);
    }
    // J200, his own text for the question, the same of a paused goal and of a blocked one; and another where one is given, as a setting gives it.
    expect([GOAL_RESUME, WHY_TEXT]).toEqual(["/goal-resume", "Why are you blocked, or paused? What is needed and how can I help you to continue?"]);
    expect(glanceActs(of("idle", "blocked"), "pi", "What stops you?").map((act) => act.text)).toEqual(["/goal-resume", "What stops you?"]);
    // No session that is not Pi's, whatever its goal says; and a tool the fleet does not name.
    for (const tool of ["claude", "codex", "Pi", "", null]) for (const goal of ["paused", "blocked"]) expect(glanceActs(of("idle", goal), tool), tool + " " + goal).toEqual([]);
    // No other word of a goal, and no line with no goal: failed, out of budget, waiting, active, complete.
    for (const goal of ["failed", "budget_limited", "active", "complete", "something-new", null]) expect(glanceActs(of("idle", goal), "pi"), String(goal)).toEqual([]);
    expect(glanceActs(of("idle", "active", true), "pi")).toEqual([]);
    // The line he reads decides: a paused goal under an error reads Error, and has no link; a blocked one reads Blocked whatever the status.
    expect(glanceActs(of("error", "paused"), "pi")).toEqual([]);
    expect(glanceActs(of("error", "blocked"), "pi").map((act) => act.kind)).toEqual(["resume", "why"]);
  });

  it("aLineHasItsLinksOnlyForASessionWhoseToolIsNamedAndNoneForARowOfAnOldListing", () => {
    const goal = { state: "paused", since: "2026-12-04T19:27:00.000Z", wait: null };
    const paused = { ...row("1", "atlas", "idle"), goal } as FleetRow, old = { ...row("2", "old", "idle"), goal, grey: true } as FleetRow;
    expect(glance([paused, old]).lines.map((line) => line.acts)).toEqual([[], []]);
    expect(glance([paused, old], new Map([["1", "pi"], ["2", "pi"]])).lines.map((line) => [line.title, line.acts.map((act) => act.kind)]))
      .toEqual([["atlas", ["resume", "why"]], ["old", []]]);
    expect(glance([paused], new Map([["1", "claude"]])).lines[0]?.acts).toEqual([]);
  });

  // John's J272: the flag stands beside the session's name "even if it's paused or blocked", and J276: "it should not have "Resume" or "Why" buttons next to it".
  it("aFlaggedSessionsLineSaysSoWhateverItsStateKeepsItsPlaceAndItsWordAndHasNoLinks", () => {
    const goal = { state: "blocked", since: "2026-12-04T19:27:00.000Z", wait: null }, tools = new Map([["1", "pi"], ["2", "pi"]]);
    const rows = (flagged: boolean): FleetRow[] => [{ ...row("1", "atlas", "idle"), goal, flagged }, { ...row("2", "borealis", "working"), flagged: false }] as FleetRow[];
    const plain = glance(rows(false), tools), marked = glance(rows(true), tools);
    expect(marked.lines.map((line) => [line.id, line.flagged])).toEqual([["1", true], ["2", false]]);
    expect(plain.lines[0]?.acts.map((act) => act.kind)).toEqual(["resume", "why"]);
    expect(marked).toEqual({ ...plain, lines: plain.lines.map((line) => (line.id === "1" ? { ...line, flagged: true, acts: [] } : line)) });
  });

  // J200: "This is the text for the "why" question, although it should be customizable in the Settings".
  it("theWhyLinksQuestionIsTheSettingsWhereHeHasWrittenOneAndTheBuildsOwnWhereHeHasNot", () => {
    expect(whyText({ why_question: null })).toBe("Why are you blocked, or paused? What is needed and how can I help you to continue?");
    expect(whyText({ why_question: "What stops you?" })).toBe("What stops you?");
    const goal = { state: "blocked", since: "2026-12-04T19:27:00.000Z", wait: null };
    const blocked = { ...row("1", "atlas", "idle"), goal } as FleetRow, tools = new Map([["1", "pi"]]);
    expect(glance([blocked], tools, whyText({ why_question: "What stops you?" })).lines[0]?.acts.map((act) => [act.kind, act.text, act.asCommand]))
      .toEqual([["resume", "/goal-resume", true], ["why", "What stops you?", false]]);
    expect(glance([blocked], tools, whyText({ why_question: null })).lines[0]?.acts[1]?.text).toBe(WHY_TEXT);
    // The summary reads it of the device's settings at each drawing, so that a change in Settings is the next press's text.
    const screen = readText("src/ui/stream/FleetGlance.tsx");
    expect(screen).toContain("  const why = whyText(signalOf(session.settings).value);\n  const nowMs = now(), seen = glanceOfFleet(fleet, nowMs, timeZone, why);\n  if (seen === null");
  });

  // Seen in a browser on 2026-12-09, on the first form: the line's word of a press stood between the links and the line's own word, a title cut
  // by its ellipsis gave it its room, and the links moved left by as much under the finger that had just pressed one. The screen's drawing and
  // its sheet, read from their text; that nothing moves is e2e/glance-links.spec.ts's to hold, in a browser.
  it("whatALineSaysOfAPressStandsInTheRoomOfItsWordAndHostAndIsAStatusFromTheLinesFirstDrawing", () => {
    const screen = readText("src/ui/stream/FleetGlance.tsx"), sheet = readText("src/styles/stream.css");
    // The word and the host stand in the line's end, and what the line says of a press with them, after both.
    expect(screen).toMatch(/<span class="glance-end" data-said=\{word === null \? undefined : ""\}>\n\s+<span class="glance-word">[\s\S]+?<span class="glance-host">\{line\.host\}<\/span>[\s\S]+?<span class="glance-said" /);
    // A status, there with the links before any press, empty: a reader's software hears what comes into one that is there.
    expect(screen).toContain('{(line.acts.length > 0 || word !== null) && <span class="glance-said" data-testid="fleet-glance-said" role="status" title={word ?? undefined}>{word}</span>}');
    expect(screen.match(/class="glance-said"/g)).toHaveLength(1);
    // It is laid over the end's own room and takes none of the line's; the word and the host keep theirs, undrawn, while it says anything.
    expectDecls(sheet, ".glance-end", { "flex": "1 0 auto", "display": "flex", "gap": "var(--s-3)", "position": "relative" });
    expectDecls(sheet, ".glance-said", { "position": "absolute", "inset": "0", "overflow": "hidden", "text-overflow": "ellipsis" });
    for (const part of ["word", "host"]) expectDecls(sheet, ".glance-end[data-said] > .glance-" + part, { "visibility": "hidden" });
    // A link is the line's own text: no padding, border or size of its own makes a line with links higher than one without.
    expectDecls(sheet, ".glance-link", { "flex": "none", "margin": "0", "padding": "0", "border": "0", "font": "inherit" });
  });

  it("gives each of the nine statuses its colour, and grey to one it does not know", () => {
    // Each as before, the rule now reading the row: with no goal served, the status alone decides.
    expect(glanceColour(of("working"))).toBe("green");
    for (const status of ["needs_you", "limited", "paused", "stale", "unreachable"]) expect(glanceColour(of(status))).toBe("yellow");
    expect(glanceColour(of("error"))).toBe("red");
    for (const status of ["idle", "stopped", "something-new", ""]) expect(glanceColour(of(status))).toBe("grey");
  });

  // John, 2026-12-04: "I can see very clearly that tron-dsv41f is blocked (the pi-goal-x status reports it as such).
  // Why is it showing up with a green icon and Working?"
  it("aGoalThatReadsBlockedIsRedWhateverTheStatusSaysAndItsWordIsBlocked", () => {
    for (const status of ["working", "idle", "needs_you", "stopped", "limited", "error", "something-new"]) {
      expect(glanceColour(of(status, "blocked")), status).toBe("red");
      expect(glanceWord(of(status, "blocked")), status).toBe("Blocked");
    }
  });

  it("aGoalThatIsPausedOrOutOfItsBudgetIsYellowWithItsOwnWordUnlessTheStatusIsRed", () => {
    for (const [goal, word] of [["paused", "Paused"], ["budget_limited", "Budget limited"]] as const) {
      for (const status of ["working", "idle", "stopped", "needs_you", "something-new"]) {
        expect(glanceColour(of(status, goal)), goal + " over " + status).toBe("yellow");
        expect(glanceWord(of(status, goal)), goal + " over " + status).toBe(word);
      }
      // An error is the worse news: the line stays red, and says the status's word.
      expect([glanceColour(of("error", goal)), glanceWord(of("error", goal))], goal + " over error").toEqual(["red", "Error"]);
    }
  });

  it("anyOtherStateOfAGoalAndNoGoalAtAllLeaveTheStatusToDecide", () => {
    for (const goal of ["active", "complete", "something-new", "", "BLOCKED", null]) {
      expect([glanceColour(of("working", goal)), glanceWord(of("working", goal))], String(goal)).toEqual(["green", "Working"]);
      expect([glanceColour(of("idle", goal)), glanceWord(of("idle", goal))], String(goal)).toEqual(["grey", "Idle"]);
      expect([glanceColour(of("needs_you", goal)), glanceWord(of("needs_you", goal))], String(goal)).toEqual(["yellow", "Needs you"]);
      expect([glanceColour(of("error", goal)), glanceWord(of("error", goal))], String(goal)).toEqual(["red", "Error"]);
    }
    // A status with no word of the Fleet's has none here either.
    expect(glanceWord(of("something-new"))).toBeNull();
  });

  // John's choice of 2026-12-06, "Scheduled wait shows yellow" (CC-153): a session whose goal is active and has a wait scheduled is at rest by
  // its own plan, and its line is yellow and says Waiting, whatever its status but an error's. And a goal that has failed, Claude Code's word, is
  // red and says Failed, as a blocked one.
  it("anActiveGoalWithAWaitScheduledIsYellowAndSaysWaitingAndAFailedGoalIsRed", () => {
    for (const status of ["working", "idle", "stopped", "needs_you", "paused", "something-new"]) {
      expect([glanceColour(of(status, "active", true)), glanceWord(of(status, "active", true))], status).toEqual(["yellow", "Waiting"]);
      expect([glanceColour(of(status, "failed")), glanceWord(of(status, "failed"))], status).toEqual(["red", "Failed"]);
    }
    // An active goal that waits for nothing decides nothing, as before.
    expect([glanceColour(of("working", "active")), glanceWord(of("working", "active")), glanceColour(of("idle", "active")), glanceWord(of("idle", "active"))]).toEqual(["green", "Working", "grey", "Idle"]);
    // In error the session stays red and says Error over a wait, as over a pause; a failed goal says Failed there too, as a blocked one says Blocked.
    expect([glanceColour(of("error", "active", true)), glanceWord(of("error", "active", true))]).toEqual(["red", "Error"]);
    expect([glanceColour(of("error", "failed")), glanceWord(of("error", "failed"))]).toEqual(["red", "Failed"]);
    // A wait is read of an active goal alone: a blocked, a paused and a complete goal say what they said.
    expect([glanceWord(of("working", "blocked", true)), glanceWord(of("working", "paused", true)), glanceWord(of("working", "complete", true)), glanceColour(of("working", "complete", true))])
      .toEqual(["Blocked", "Paused", "Working", "green"]);
  });

  it("aLineStandsWhereItsGoalPutsItAndTheHeadCountsItThere", () => {
    const blocked: FleetRow = { ...row("1", "tron", "working"), word: "Working", goal: { state: "blocked", since: null, wait: null } };
    const paused: FleetRow = { ...row("2", "apollo", "idle"), word: "Idle", goal: { state: "paused", since: null, wait: null } };
    const seen = glance([row("3", "zeus", "working"), paused, row("4", "hera", "error"), blocked, row("5", "ares", "idle")]);
    expect(seen.lines.map((line) => [line.colour, line.title, line.word])).toEqual([
      ["red", "hera", "error"], ["red", "tron", "Blocked"], ["yellow", "apollo", "Paused"], ["green", "zeus", "working"], ["grey", "ares", "idle"]]);
    expect(glanceHead(seen.counts)).toBe("2 blocked \u00B7 1 waiting \u00B7 1 working \u00B7 1 at rest");
  });

  it("stands red first, then yellow, green and grey, each by title", () => {
    const seen = glance([row("1", "b", "idle"), row("2", "a", "idle"), row("3", "z", "working"), row("4", "y", "needs_you"), row("5", "x", "error")]);
    expect(seen.lines.map((line) => line.title)).toEqual(["x", "y", "z", "a", "b"]);
    expect(seen.lines.map((line) => line.colour)).toEqual(["red", "yellow", "green", "grey", "grey"]);
  });

  // The fleet's model reads its snapshot only while a view of the fleet is shown (side/fleetModel.ts). The first form
  // counted as none: it drew nothing on a page that had shown no Fleet since its load, which is every fresh open of
  // an empty Inbox (523c4d26, 2026-12-04). The screen's wiring, read from its text; that the model reads while a
  // view is shown is its own cases' (test/core/side), and what it comes to in a browser is e2e/glance.spec.ts.
  it("is a view of the fleet while it stands, so that its snapshot is read and kept current", () => {
    const screen = readText("src/ui/stream/FleetGlance.tsx");
    expect(screen).toContain('const THE_FLEET: FleetShown = { type: "fleet" };');
    expect(screen).toContain("  useEffect(() => {\n    void fleet.show(THE_FLEET);\n    return () => fleet.hide(THE_FLEET);\n  }, [fleet]);");
    // The effect stands before the drawing that draws nothing: a summary with no snapshot yet is the one that must ask for it.
    expect(screen.indexOf("fleet.show(THE_FLEET)")).toBeLessThan(screen.indexOf("if (seen === null || seen.lines.length === 0) return null;"));
    // And it asks for no row's lines: those are the Fleet's own list's.
    expect(screen).not.toContain("rowsShown");
  });

  it("gives no line to a conductor's session, the director's and a steward's among them, and counts none (J160)", () => {
    const seen = glance([row("1", "worker", "working"), row("2", "conductor-director", "needs_you", "director"),
      row("3", "conductor-nix-steward", "working", "steward"), row("4", "conductor-other", "idle", "conductor")]);
    expect(seen.lines.map((line) => line.title)).toEqual(["worker"]);
    expect(glanceHead(seen.counts)).toBe("1 working");
  });

  it("says in its head how many bear each colour, a colour with none left out", () => {
    expect(glanceHead(glance([row("1", "a", "working"), row("2", "b", "idle"), row("3", "c", "idle")]).counts)).toBe("1 working \u00B7 2 at rest");
    expect(glanceHead(glance([]).counts)).toBe("");
  });
});
