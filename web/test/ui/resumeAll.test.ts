// Resume all as the page draws it (John's J266 of 2026-12-22: "One press resumes every blocked or paused goal, on all hosts, except those with a
// question waiting for you."): the one button, in the page whether or not it is offered, so that its room is kept; the summary with it in its head,
// and its lines with what a press came to; and the Fleet's head, which says what its own press came to in the room of its one line. Vitest runs
// without a DOM: the drawings are functions of their props, and what the two screens hand them is read from their text. Which goals a press takes is
// core/side/quickSays.ts's and the session's, and that nothing moves in a browser is e2e/glance-links.spec.ts's.
import { describe, expect, it } from "vitest";
import { glance, whyText } from "../../src/core/stream/glance";
import type { FleetRow } from "../../src/core/side/rows";
import { FleetHeader } from "../../src/ui/side/FleetHeader";
import { ResumeAll } from "../../src/ui/side/ResumeAll";
import { GlanceDrawn } from "../../src/ui/stream/FleetGlance";
import { expectDecls } from "../support/css";
import { readText } from "../support/node";
import { all, byTestId, expand, textOf, withId } from "../support/vnode";
import type { El } from "../support/vnode";

const press = (el: El): void => (el.props["onClick"] as () => void)();

const row = (id: string, title: string, goal: string | null): FleetRow =>
  ({ id, title, status: "idle", word: "Idle", host: "hera", grey: false, roleMark: null, goal: goal === null ? null : { state: goal, since: "2026-12-22T22:47:00.000Z", wait: null } } as FleetRow);
const SEEN = glance([row("a", "atlas", "paused"), row("b", "borealis", "blocked"), row("c", "corvus", null)], new Map([["a", "pi"], ["b", "pi"], ["c", "pi"]]), whyText({ why_question: null }));

describe("the button Resume all (J266)", () => {
  it("isInThePageOfferedOrNotUnderItsWholeNameAndTakesAPressOnlyWhereItIsOffered", () => {
    let presses = 0;
    const drawn = (offered: boolean): El => byTestId(expand(ResumeAll({ offered, onPress: () => { presses += 1; } })), "resume-all");
    const offered = drawn(true), not = drawn(false);
    expect([offered.tag, offered.props["type"], textOf(offered), offered.props["aria-label"], offered.props["disabled"]]).toEqual(["button", "button", "Resume all", "Resume all goals", false]);
    press(offered);
    expect(presses).toBe(1);
    // Not offered, it is the same button, which no press, no key and no reader's software comes to: its words keep their room, undrawn.
    expect([not.tag, textOf(not), not.props["class"] === offered.props["class"], not.props["disabled"]]).toEqual(["button", "Resume all", true, true]);
    expectDecls(readText("src/styles/stream.css"), ".resume-all:disabled", { "visibility": "hidden" });
  });

  it("standsInTheSummarysHeadBesideItsCountsAndEachLineSaysWhatItsOwnPressCameTo", () => {
    const done: string[] = [];
    const drawn = (offered: boolean): El[] => expand(GlanceDrawn({ seen: SEEN, offered, wordOf: (id) => (id === "b" ? "Sent" : null), onPress: (line, act) => void done.push(act.kind + " " + line.id),
      onResumeAll: () => void done.push("all") })) as El[];
    for (const offered of [true, false]) {
      const [section] = drawn(offered) as [El], [head, lines] = section.children as [El, El];
      // The head's two parts, the button at its end; the lines after it, the same with the button and without.
      expect((head.children as El[]).map((part) => part.props["data-testid"])).toEqual(["fleet-glance-head", "resume-all"]);
      expect([textOf(byTestId([head], "fleet-glance-head")), byTestId([head], "resume-all").props["disabled"]]).toEqual(["1 blocked \u00B7 1 waiting \u00B7 1 at rest", !offered]);
      expect(lines.tag).toBe("ul");
      expect(all([lines], (el) => el.props["data-testid"] === "resume-all")).toEqual([]);
      expect(withId([lines], "fleet-glance-said").map(textOf), "the line without a link has no room for one").toEqual(["Sent", ""]);
    }
    press(byTestId(drawn(true), "resume-all"));
    withId(drawn(true), "fleet-glance-link").forEach(press);
    expect(done).toEqual(["all", "resume b", "why b", "resume a", "why a"]);
  });

  it("standsAtTheEndOfTheFleetsOwnLineWhichSaysWhatItsPressCameToForItsTime", () => {
    let presses = 0;
    const drawn = (offered: boolean, said: string | null, line: string | null): El[] => expand(FleetHeader({ header: "hera 4", line, query: "", onQuery: () => undefined,
      resume: { offered, said, onPress: () => { presses += 1; } } })) as El[];
    const at = (offered: boolean, said: string | null, line: string | null): unknown => {
      const under = drawn(offered, said, line)[1]!, [room, button] = under.children as [El, El];
      return [under.props["class"], room.props["role"], textOf(room), button.props["data-testid"], button.props["disabled"]];
    };
    // The room and the button are there always, the room a status from the start: what comes into it is heard, and moves nothing.
    expect(at(false, null, null)).toEqual(["fleet-under", "status", "", "resume-all", true]);
    expect(at(true, null, null)).toEqual(["fleet-under", "status", "", "resume-all", false]);
    expect(at(true, null, "Offline")).toEqual(["fleet-under", "status", "Offline", "resume-all", false]);
    expect(at(false, "Resuming 5 goals\u2026", "Offline")).toEqual(["fleet-under", "status", "Resuming 5 goals\u2026", "resume-all", true]);
    press(byTestId(drawn(true, null, null), "resume-all"));
    expect(presses).toBe(1);
  });
});
