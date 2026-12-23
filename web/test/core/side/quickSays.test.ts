// What came of each line he sent a session at one press (core/side/quickSays.ts), and Resume all, which presses every line's own Resume
// (John's J266 of 2026-12-22: "One press resumes every blocked or paused goal, on all hosts, except those with a question waiting for you.").
// That a press reaches hera is `InboxSession.quickSay`'s (test/core/app/sessionQuickSay.test.ts), and which sessions ask is the session's
// (sessionResumeAll.test.ts); what the three places draw of it is test/ui's, and what it comes to in a browser e2e/glance-links.spec.ts.
import { beforeEach, describe, expect, it } from "vitest";
import { QuickSays } from "../../../src/core/side/quickSays";
import { glance, GLANCE_SAID_MS } from "../../../src/core/stream/glance";
import type { GlanceAct, GlanceLine } from "../../../src/core/stream/glance";
import type { FleetRow } from "../../../src/core/side/rows";
import { settle } from "../../support/clock";

const NONE: ReadonlySet<string> = new Set();
// The summary's lines of `sessions`, each Pi's by its id: its goal's state, since when, and whether its row is as of an old listing.
interface Of { goal: string | null; since?: string; status?: string; tool?: string; old?: boolean; role?: string; flagged?: boolean }
function lines(sessions: Record<string, Of>): GlanceLine[] {
  const rows = Object.entries(sessions).map(([id, of]) => ({ id, title: "title of " + id, status: of.status ?? "idle", word: "Idle", host: "hera", grey: of.old === true, roleMark: of.role ?? null, flagged: of.flagged === true,
    goal: of.goal === null ? null : { state: of.goal, since: of.since ?? "2026-12-22T22:47:00.000Z", wait: null } }) as FleetRow);
  return glance(rows, new Map(Object.entries(sessions).map(([id, of]) => [id, of.tool ?? "pi"]))).lines;
}
const ids = (all: readonly GlanceLine[]): string[] => all.map((line) => line.id).sort();

describe("Resume all (J266)", () => {
  let nowMs: number, sent: [string, string, boolean][], says: QuickSays, notSent: [string[], string][];
  // What hera answers each press, by the session's id: nothing until `answer` gives its line, null for one she took.
  let waiting: Map<string, (line: string | null) => void>, lost: Set<string>;
  const answer = async (line: string | null, ...of: string[]): Promise<void> => {
    for (const id of of.length > 0 ? of : [...waiting.keys()]) {
      waiting.get(id)?.(line);
      waiting.delete(id);
    }
    await settle();
  };
  beforeEach(() => {
    nowMs = 1_800_000_000_000;
    sent = [];
    notSent = [];
    waiting = new Map();
    lost = new Set();
    says = new QuickSays({
      now: () => nowMs, lost: () => "Offline",
      say: (id, text, asCommand) => {
        sent.push([id, text, asCommand]);
        return lost.has(id) ? Promise.reject(new Error("no answer")) : new Promise((resolve) => waiting.set(id, resolve));
      },
      notSent: (those, why) => void notSent.push([ids(those), why]),
    });
  });
  const ready = (all: readonly GlanceLine[], asking: ReadonlySet<string> = NONE): string[] => ids(says.resumable(all, asking, nowMs));

  it("takesEachLineThatHasAResumeOfItsOwnAndNoSessionWithAQuestionThatWaitsForHim", () => {
    const all = lines({ a: { goal: "paused" }, b: { goal: "blocked" }, c: { goal: "blocked", status: "needs_you" },
      // None of these has the link (glance.test.ts): another tool's, another state's, a paused goal under an error, an old listing's, and a conductor's has no line.
      d: { goal: "paused", tool: "claude" }, e: { goal: "failed" }, f: { goal: "budget_limited" }, g: { goal: "active" }, h: { goal: null }, i: { goal: "paused", status: "error" },
      j: { goal: "paused", old: true }, k: { goal: "paused", role: "steward" } });
    expect(ready(all)).toEqual(["a", "b", "c"]);
    expect(ready(all, new Set(["b", "h", "elsewhere"]))).toEqual(["a", "c"]);
    expect(ready(all, new Set(["a", "b", "c"]))).toEqual([]);
    expect(ready(lines({ d: { goal: null } }))).toEqual([]);
  });

  // The answer he has just given is with its session, whose goal reads stopped until hera resumes it at that turn's end (CC-234): a Resume sent into
  // that work is refused, and each refusal would be a row of his Inbox.
  it("aSessionAtWorkIsLeftOutUntilItsTurnHasEndedAndItsOwnLinksTakeAPressAsBefore", () => {
    const at = (status: string): GlanceLine[] => lines({ a: { goal: "paused", status }, b: { goal: "blocked", status }, c: { goal: "blocked" } });
    expect(ready(at("working"))).toEqual(["c"]);
    for (const line of at("working")) expect(line.acts.map((act) => says.takes(line, act, nowMs)), line.id).toEqual([true, true]);
    expect(ready(at("idle"))).toEqual(["a", "b", "c"]);
  });

  // John's J272: a flagged session is his to deal with at the computer, and one press for all is no word on it; its own link is, and clears the flag.
  it("aFlaggedSessionIsLeftOutAndItsOwnLinksTakeAPress", () => {
    const all = lines({ a: { goal: "paused", flagged: true }, b: { goal: "blocked", flagged: true }, c: { goal: "blocked" } });
    expect(ready(all)).toEqual(["c"]);
    for (const line of all) expect(line.acts.map((act) => says.takes(line, act, nowMs)), line.id).toEqual([true, true]);
  });

  it("onePressSendsEachItsOwnResumeOnceInTheSameInstantAndASecondSendsNothing", async () => {
    const all = lines({ a: { goal: "paused" }, b: { goal: "blocked" }, c: { goal: "blocked" } });
    says.resumeAll(says.resumable(all, new Set(["b"]), nowMs));
    // In the very turn of the press, in the lines' order: each line says that its own is on its way.
    expect(sent).toEqual([["c", "/goal-resume", true], ["a", "/goal-resume", true]]);
    expect([says.wordOf("a", nowMs), says.wordOf("b", nowMs), says.wordOf("c", nowMs)]).toEqual(["Sending\u2026", null, "Sending\u2026"]);
    expect(ready(all)).toEqual(["b"]);
    // hera took them: the lines say so, and nothing is sent twice, while they say so.
    await answer(null);
    expect([says.wordOf("a", nowMs), says.wordOf("c", nowMs)]).toEqual(["Sent", "Sent"]);
    says.resumeAll(says.resumable(all, new Set(["b"]), nowMs));
    const taken = nowMs, a = all.find((line) => line.id === "a")!;
    nowMs = taken + GLANCE_SAID_MS;
    expect([says.wordOf("a", nowMs), says.takes(a, a.acts[0]!, nowMs)]).toEqual(["Sent", false]);
    // The lines' time over they say nothing and their own links take a press again. Resume all leaves them for two minutes: a goal on another host,
    // which hera reads every 30 s, may go on already, and one that does not hera says herself after her three tries.
    nowMs += 1;
    expect([says.wordOf("a", nowMs), says.takes(a, a.acts[0]!, nowMs), ready(all, new Set(["b"]))]).toEqual([null, true, []]);
    nowMs = taken + 120_000;
    says.resumeAll(says.resumable(all, new Set(["b"]), nowMs));
    expect(sent).toHaveLength(2);
    // Goals that stand stopped still after that are his to resume again.
    nowMs += 1;
    expect(ready(all, new Set(["b"]))).toEqual(["a", "c"]);
  });

  // While hera is slow: a press is two calls, each given 15 s.
  it("aWordOnItsWayStandsUntilHeraAnswersItAndItsTimeRunsFromHerAnswer", async () => {
    const all = lines({ a: { goal: "paused" }, b: { goal: "blocked" } }), a = all.find((line) => line.id === "a")!;
    says.resumeAll(says.resumable(all, NONE, nowMs));
    nowMs += 28_000;
    expect([says.wordOf("a", nowMs), says.wordOf("b", nowMs), says.allWord(nowMs)]).toEqual(["Sending\u2026", "Sending\u2026", "Resuming 2 goals\u2026"]);
    expect([ready(all), a.acts.map((act) => says.takes(a, act, nowMs))]).toEqual([[], [false, false]]);
    says.resumeAll(says.resumable(all, NONE, nowMs));
    expect(sent).toHaveLength(2);
    // Answered at last, each says so for its whole time, a refusal as well as a success, and the one line too.
    await answer(null, "a");
    await answer("Chat with this session at its terminal for now.", "b");
    const answered = nowMs;
    for (nowMs of [answered, answered + GLANCE_SAID_MS])
      expect([says.wordOf("a", nowMs), says.wordOf("b", nowMs), says.allWord(nowMs)]).toEqual(["Sent", "Chat with this session at its terminal for now.", "Resume sent to 1 of 2 goals"]);
    nowMs = answered + GLANCE_SAID_MS + 1;
    expect([says.wordOf("a", nowMs), says.wordOf("b", nowMs), says.allWord(nowMs), ready(all)]).toEqual([null, null, null, ["b"]]);
    // And the two minutes of the one that hera took run from her taking.
    nowMs = answered + 120_000;
    expect(ready(all)).toEqual(["b"]);
    nowMs += 1;
    expect(ready(all)).toEqual(["a", "b"]);
  });

  it("aGoalThatHasStoppedAgainSinceThePressIsResumedAgain", async () => {
    const before = lines({ a: { goal: "paused" }, b: { goal: "blocked" } });
    says.resumeAll(says.resumable(before, NONE, nowMs));
    // On its way nothing more goes, whatever the goal says meanwhile.
    expect(ready(lines({ a: { goal: "paused", since: "2026-12-22T22:59:00.000Z" }, b: { goal: "blocked" } }))).toEqual([]);
    await answer(null);
    nowMs += 5_000;
    // It went on and stopped anew: another moment, or another state. One that says what it said is left.
    expect(ready(lines({ a: { goal: "paused", since: "2026-12-22T22:59:00.000Z" }, b: { goal: "blocked" } }))).toEqual(["a"]);
    expect(ready(lines({ a: { goal: "blocked" }, b: { goal: "blocked" } }))).toEqual(["a"]);
    expect(ready(before)).toEqual([]);
  });

  it("aLinksOwnPressCountsAndIsJudgedAsBefore", async () => {
    const all = lines({ a: { goal: "paused" }, b: { goal: "blocked" } }), a = all.find((line) => line.id === "a")!, [resume, why] = a.acts as [GlanceAct, GlanceAct];
    void says.say(a, resume);
    expect([ready(all), says.takes(a, resume, nowMs), says.takes(a, why, nowMs)]).toEqual([["b"], false, false]);
    await answer(null);
    // Taken: the same link takes none while the line says so, and the other does.
    expect([says.takes(a, resume, nowMs), says.takes(a, why, nowMs)]).toEqual([false, true]);
    void says.say(a, why);
    await answer(null);
    // The question that he has written anew in Settings since is another line than the one just sent (J200).
    expect([says.takes(a, why, nowMs), says.takes(a, { ...why, text: "What stops you?" }, nowMs)]).toEqual([false, true]);
    // Asked why since, it is one just resumed all the same: its own link takes a press, and Resume all leaves it, until that time is over.
    expect([says.wordOf("a", nowMs), says.takes(a, resume, nowMs), ready(all)]).toEqual(["Sent", true, ["b"]]);
    expect(sent).toEqual([["a", "/goal-resume", true], ["a", why.text, false]]);
    nowMs += 120_001;
    expect(ready(all)).toEqual(["a", "b"]);
    // One that he has only asked why is no goal resumed.
    void says.say(a, why);
    await answer(null);
    expect(ready(all)).toEqual(["a", "b"]);
    // hera's reason, or no answer at all, stands on the line, and a new press is taken at once.
    void says.say(a, resume);
    await answer("A question is open in the session: answer it first.");
    expect([says.wordOf("a", nowMs), says.takes(a, resume, nowMs), notSent]).toEqual(["A question is open in the session: answer it first.", true, []]);
    lost.add("a");
    expect(await says.say(a, resume)).toBe("Offline");
    expect([says.wordOf("a", nowMs), ready(all)]).toEqual(["Offline", ["a", "b"]]);
  });

  // Of a press made where no line of the summary says what came of it, the Fleet's head and the palette: what the head says of it, in one line that goes
  // by itself, and what did not go, told apart to where a message that did not go is said.
  it("whatAPressFromTheFleetDidIsSaidInOneLineThatLeavesAndAFailureIsToldApart", async () => {
    const all = lines({ a: { goal: "paused" }, b: { goal: "blocked" }, c: { goal: "blocked" } });
    expect(says.allWord(nowMs)).toBeNull();
    says.resumeAll(says.resumable(all, NONE, nowMs));
    expect(says.allWord(nowMs)).toBe("Resuming 3 goals\u2026");
    await answer(null, "a");
    expect([says.allWord(nowMs), notSent]).toEqual(["Resuming 3 goals\u2026", []]);
    await answer("Chat with this session at its terminal for now.", "b");
    expect([says.allWord(nowMs), notSent], "each is still to be answered").toEqual(["Resuming 3 goals\u2026", []]);
    await answer(null, "c");
    expect([says.allWord(nowMs), notSent]).toEqual(["Resume sent to 2 of 3 goals", [[["b"], "Chat with this session at its terminal for now."]]]);
    nowMs += GLANCE_SAID_MS;
    expect(says.allWord(nowMs)).toBe("Resume sent to 2 of 3 goals");
    nowMs += 1;
    expect(says.allWord(nowMs)).toBeNull();
    // One goal alone; and where none went the head says nothing: that is told apart.
    nowMs += 120_000;
    says.resumeAll(says.resumable(all, new Set(["b", "c"]), nowMs));
    expect(says.allWord(nowMs)).toBe("Resuming 1 goal\u2026");
    await answer(null);
    expect(says.allWord(nowMs)).toBe("Resume sent to 1 goal");
    nowMs += 120_001;
    lost.add("a");
    says.resumeAll(says.resumable(all, new Set(["b", "c"]), nowMs));
    await settle();
    expect([says.allWord(nowMs), notSent.at(-1)]).toEqual([null, [["a"], "Offline"]]);
    // A press with nothing to resume is none.
    const pressed = sent.length;
    says.resumeAll([]);
    expect([sent.length, says.allWord(nowMs)]).toEqual([pressed, null]);
  });

  it("thoseThatDidNotGoForOneReasonAreToldOnceTogether", async () => {
    lost.add("a").add("c");
    says.resumeAll(says.resumable(lines({ a: { goal: "paused" }, b: { goal: "blocked" }, c: { goal: "blocked" } }), NONE, nowMs));
    await answer("Chat with this session at its terminal for now.", "b");
    expect(notSent.sort()).toEqual([[["a", "c"], "Offline"], [["b"], "Chat with this session at its terminal for now."]]);
  });

  // The summary's own button: its lines say what came of each, a reason of hera's among it, and so no other place does.
  it("pressedWhereTheLinesStandEachSaysItselfWhatCameOfIt", async () => {
    const all = lines({ a: { goal: "paused" }, b: { goal: "blocked" } });
    const went = says.resumeEach(says.resumable(all, NONE, nowMs));
    expect([went.map(({ line }) => line.id), sent.map(([id]) => id), says.wordOf("a", nowMs), says.wordOf("b", nowMs)]).toEqual([["b", "a"], ["b", "a"], "Sending\u2026", "Sending\u2026"]);
    await answer("Chat with this session at its terminal for now.", "a");
    await answer(null, "b");
    expect([says.wordOf("a", nowMs), says.wordOf("b", nowMs), says.allWord(nowMs), notSent]).toEqual(["Chat with this session at its terminal for now.", "Sent", null, []]);
  });

  // A second press before the first is answered has the one line from then on: a late answer of the first counts for nothing in it.
  it("theOneLineIsTheLastPresss", async () => {
    says.resumeAll(says.resumable(lines({ a: { goal: "paused" }, b: { goal: "blocked" } }), NONE, nowMs));
    nowMs += 1_000;
    says.resumeAll(says.resumable(lines({ c: { goal: "paused" } }), NONE, nowMs));
    expect(says.allWord(nowMs)).toBe("Resuming 1 goal\u2026");
    await answer(null, "a", "b");
    expect(says.allWord(nowMs)).toBe("Resuming 1 goal\u2026");
    await answer(null, "c");
    expect(says.allWord(nowMs)).toBe("Resume sent to 1 goal");
  });

  it("aPressIsToldToWhoeverDrawsIt", async () => {
    const all = lines({ a: { goal: "paused" }, b: { goal: "blocked" } });
    let lineChanges = 0, headChanges = 0;
    says.said.subscribe(() => { lineChanges += 1; });
    says.all.subscribe(() => { headChanges += 1; });
    says.resumeAll(says.resumable(all, NONE, nowMs));
    const atOnce = [lineChanges, headChanges];
    await answer(null);
    expect([atOnce.every((n) => n > 0), lineChanges > atOnce[0]!, headChanges > atOnce[1]!]).toEqual([true, true, true]);
  });
});
