// The refusals of a chat's send that do not end by themselves (John's item
// of 2026-11-30: a send hera refuses must say so by the field, and a switch
// that stands must say so before he types).
import { describe, expect, it } from "vitest";
import { StandingRefusals } from "../../../src/core/chat/standing";
import type { Health, Writes } from "../../../src/core/wire/health";
import type { Refusal } from "../../../src/core/wire/refusal";
import { unreadableRefusal } from "../../../src/core/wire/refusal";
import { HEALTH } from "../../support/session";

// hera's lines for the two switches, as C11.1 has them, and the page's own for a switch read from the health alone.
const KILLED = "Answers paused on hera.";
const TRIPPED = "Answers paused: too many in a short time. Reset it at hera's terminal: agent-inbox breaker reset.";
const OWN_KILLED = "Answers paused on hera";

// hera's refusal with `code` and `reason`, naming `args`.
function refusal(code: string, reason: string, args: Record<string, string> = {}): Refusal {
  return { error: { code, reason, args, retry_after_s: null } };
}

// The sample health with the keys of `over` in place of its writes' own.
const WRITES: Writes = { enabled: true, kill_switch: false, breaker: { tripped: false, since: null, cause: null } };
const health = (over: Partial<Writes> = {}): Health => ({ ...HEALTH, writes: { ...WRITES, ...over } });

// A record over a health the test sets.
function bench(first: Health | null = health()): { standing: StandingRefusals; set: (next: Health | null) => void } {
  let now = first;
  return { standing: new StandingRefusals(() => now), set: (next) => { now = next; } };
}

describe("the refusals of a chat's send that stand", () => {
  it("nothingStandsBeforeHeraHasSaidSo", () => {
    const { standing } = bench();
    expect(standing.reason()).toBeNull();
    expect(bench(null).standing.reason()).toBeNull();
  });

  it("theKillSwitchAndTheBreakerStandAgainstEveryChatFromTheHealthAlone", () => {
    expect(bench(health({ enabled: false, kill_switch: true })).standing.reason()).toBe(OWN_KILLED);
    const tripped = bench(health({ enabled: false, breaker: { tripped: true, since: null, cause: "rate" } })).standing;
    expect(tripped.reason()).toBe(TRIPPED);
    // The kill switch is said first.
    expect(bench(health({ kill_switch: true, breaker: { tripped: true, since: null, cause: null } })).standing.reason()).toBe(OWN_KILLED);
  });

  it("aSwitchsRefusalStandsAgainstEveryChatInHerasOwnWords", () => {
    const { standing, set } = bench();
    standing.note(refusal("writes_disabled", KILLED), 503);
    expect(standing.reason()).toBe(KILLED);
    // The health that then shows the switch keeps hera's line.
    set(health({ enabled: false, kill_switch: true }));
    expect(standing.reason()).toBe(KILLED);
    const { standing: broken } = bench();
    broken.note(refusal("breaker_tripped", TRIPPED), 503);
    expect(broken.reason()).toBe(TRIPPED);
  });

  it("whatWasLearnedGoesOnceHerasWordChanges", () => {
    const { standing, set } = bench();
    standing.note(refusal("breaker_tripped", TRIPPED), 503);
    // The health that shows the breaker tripped changed, and names it: the refusal stands.
    set(health({ breaker: { tripped: true, since: null, cause: "rate" } }));
    expect(standing.reason()).toBe(TRIPPED);
    // The breaker reset: the next send goes.
    set(health());
    expect(standing.reason()).toBeNull();
    // And it stays gone though the health reads again as it did when the refusal was learned.
    expect(standing.reason()).toBeNull();

    // A refusal learned while no health shows its switch stands until the writes change.
    const quiet = bench();
    quiet.standing.note(refusal("breaker_tripped", TRIPPED), 503);
    quiet.set({ ...health(), at: "2026-11-07T23:00:00.000Z" });
    expect(quiet.standing.reason()).toBe(TRIPPED);
    quiet.set(health({ enabled: false }));
    expect(quiet.standing.reason()).toBeNull();

    // The kill switch cleared.
    const cleared = bench(health({ enabled: false, kill_switch: true }));
    cleared.standing.note(refusal("writes_disabled", KILLED), 503);
    cleared.set(health());
    expect(cleared.standing.reason()).toBeNull();
  });

  it("forgetLetsGoOfAllThatWasLearnedAndOfNothingTheHealthShows", () => {
    const { standing, set } = bench();
    standing.note(refusal("breaker_tripped", TRIPPED), 503);
    standing.note(refusal("writes_disabled", KILLED), 503);
    standing.forget();
    expect(standing.reason()).toBeNull();
    set(health({ kill_switch: true }));
    standing.forget();
    expect(standing.reason()).toBe(OWN_KILLED);
  });

  it("noOtherRefusalIsKept", () => {
    const { standing } = bench();
    // Of the message or the moment: another code, another status, and an answer that is not hera's own.
    standing.note(refusal("host_unreachable", "hera unreachable: answer when it is back."), 503);
    standing.note(refusal("target_paused", "Answers to archive-migrate paused after a refusal: check the terminal."), 503);
    standing.note(refusal("session_busy", "Not sent: a menu or a draft is open in the session"), 409);
    standing.note(refusal("writes_disabled", KILLED), 500);
    standing.note(unreadableRefusal(503), 503);
    expect(standing.reason()).toBeNull();
  });
});
