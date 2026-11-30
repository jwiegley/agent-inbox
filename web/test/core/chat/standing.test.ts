// The refusals of a chat's send that do not end by themselves (John's item
// of 2026-11-30: a send hera refuses must say so by the field, and a switch
// that stands must say so before he types). This client's own cases: the
// native screen keeps no such record, and no Swift test names one.
import { describe, expect, it } from "vitest";
import { StandingRefusals } from "../../../src/core/chat/standing";
import type { Health, Writes } from "../../../src/core/wire/health";
import type { Refusal } from "../../../src/core/wire/refusal";
import { unreadableRefusal } from "../../../src/core/wire/refusal";
import { HEALTH } from "../../support/session";

// hera's lines for the three switches, as C11.1 has them, and the page's own for a switch read from the health alone.
const DRIFT = "Answers paused on conductor until you approve the refresh.", KILLED = "Answers paused on hera.";
const TRIPPED = "Answers paused: too many in a short time. Reset it at hera's terminal: agent-inbox breaker reset.";
const OWN_KILLED = "Answers paused on hera";

// hera's refusal with `code` and `reason`, naming `args`.
function refusal(code: string, reason: string, args: Record<string, string> = {}): Refusal {
  return { error: { code, reason, args, retry_after_s: null }, winner: null, receipt: null };
}

// The sample health with the keys of `over` in place of its writes' own.
const WRITES: Writes = { enabled: true, kill_switch: false, breaker: { tripped: false, since: null, cause: null }, paused: [] };
const health = (over: Partial<Writes> = {}): Health => ({ ...HEALTH, writes: { ...WRITES, ...over } });
const pausedPath = (path: string): Writes["paused"][number] => ({ path, cause: "router_drift", since: "2026-11-07T22:00:00.000Z" });

// A record over a health the test sets.
function bench(first: Health | null = health()): { standing: StandingRefusals; set: (next: Health | null) => void } {
  let now = first;
  return { standing: new StandingRefusals(() => now), set: (next) => { now = next; } };
}

describe("the refusals of a chat's send that stand", () => {
  it("nothingStandsBeforeHeraHasSaidSo", () => {
    const { standing } = bench();
    expect([standing.reason("conductor"), standing.reason("discussion"), standing.reason(null)]).toEqual([null, null, null]);
    expect(bench(null).standing.reason("conductor")).toBeNull();
  });

  it("aPausedPathStandsAgainstItsRoutesChatsOnceASendWasRefused", () => {
    const { standing } = bench();
    standing.note(refusal("router_drift", DRIFT, { path: "conductor" }), 503, "conductor");
    // hera's own line, for the chats of that route alone.
    expect([standing.reason("conductor"), standing.reason("discussion"), standing.reason(null)]).toEqual([DRIFT, null, null]);
    // The path is the refusal's own, and the chat's route where the refusal names none.
    const unnamed = bench().standing;
    unnamed.note(refusal("router_drift", DRIFT), 503, "discussion");
    expect([unnamed.reason("discussion"), unnamed.reason("conductor")]).toEqual([DRIFT, null]);
    const routeless = bench().standing;
    routeless.note(refusal("router_drift", DRIFT), 503, null);
    expect(routeless.reason(null)).toBeNull();
  });

  it("aPausedPathInTheHealthAloneStandsAgainstNoChat", () => {
    // Whether a chat's message takes the paused path is hera's to say, by a refusal.
    const { standing } = bench(health({ paused: [pausedPath("conductor")] }));
    expect(standing.reason("conductor")).toBeNull();
  });

  it("theKillSwitchAndTheBreakerStandAgainstEveryChatFromTheHealthAlone", () => {
    expect(bench(health({ enabled: false, kill_switch: true })).standing.reason("conductor")).toBe(OWN_KILLED);
    expect(bench(health({ enabled: false, kill_switch: true })).standing.reason(null)).toBe(OWN_KILLED);
    const tripped = bench(health({ enabled: false, breaker: { tripped: true, since: null, cause: "rate" } })).standing;
    expect([tripped.reason("discussion"), tripped.reason(null)]).toEqual([TRIPPED, TRIPPED]);
    // The kill switch is said first.
    expect(bench(health({ kill_switch: true, breaker: { tripped: true, since: null, cause: null } })).standing.reason("conductor")).toBe(OWN_KILLED);
  });

  it("aSwitchsRefusalStandsAgainstEveryChatInHerasOwnWords", () => {
    const { standing, set } = bench();
    standing.note(refusal("writes_disabled", KILLED), 503, "conductor");
    expect([standing.reason("conductor"), standing.reason("discussion"), standing.reason(null)]).toEqual([KILLED, KILLED, KILLED]);
    // The health that then shows the switch keeps hera's line.
    set(health({ enabled: false, kill_switch: true }));
    expect(standing.reason(null)).toBe(KILLED);
    const { standing: broken } = bench();
    broken.note(refusal("breaker_tripped", TRIPPED), 503, null);
    expect(broken.reason("conductor")).toBe(TRIPPED);
  });

  it("whatWasLearnedGoesOnceHerasWordChanges", () => {
    const { standing, set } = bench();
    standing.note(refusal("router_drift", DRIFT, { path: "conductor" }), 503, "conductor");
    // The health that shows the path paused changed, and names it: the refusal stands.
    set(health({ paused: [pausedPath("conductor")] }));
    expect(standing.reason("conductor")).toBe(DRIFT);
    // The path resumed: the next send goes.
    set(health());
    expect(standing.reason("conductor")).toBeNull();
    // And it stays gone though the health reads again as it did when the refusal was learned.
    expect(standing.reason("conductor")).toBeNull();

    // A refusal learned while no health shows its path stands until the writes or the router's copy change.
    const quiet = bench();
    quiet.standing.note(refusal("router_drift", DRIFT, { path: "conductor" }), 503, "conductor");
    quiet.set({ ...health(), at: "2026-11-07T23:00:00.000Z" });
    expect(quiet.standing.reason("conductor")).toBe(DRIFT);
    quiet.set({ ...health(), router_copy: HEALTH.router_copy === null ? null : { ...HEALTH.router_copy, commits_since: HEALTH.router_copy.commits_since + 1 } });
    expect(quiet.standing.reason("conductor")).toBe(HEALTH.router_copy === null ? DRIFT : null);

    // The kill switch cleared.
    const cleared = bench(health({ enabled: false, kill_switch: true }));
    cleared.standing.note(refusal("writes_disabled", KILLED), 503, null);
    cleared.set(health());
    expect(cleared.standing.reason("conductor")).toBeNull();
  });

  it("forgetLetsGoOfAllThatWasLearnedAndOfNothingTheHealthShows", () => {
    const { standing, set } = bench();
    standing.note(refusal("router_drift", DRIFT, { path: "conductor" }), 503, "conductor");
    standing.note(refusal("writes_disabled", KILLED), 503, "conductor");
    standing.forget();
    expect(standing.reason("conductor")).toBeNull();
    set(health({ kill_switch: true }));
    standing.forget();
    expect(standing.reason("conductor")).toBe(OWN_KILLED);
  });

  it("noOtherRefusalIsKept", () => {
    const { standing } = bench();
    // Of the message or the moment: another code, another status, and an answer that is not hera's own.
    standing.note(refusal("host_unreachable", "hera unreachable: answer when it is back."), 503, "conductor");
    standing.note(refusal("target_paused", "Answers to archive-migrate paused after a refusal: check the terminal."), 503, "conductor");
    standing.note(refusal("session_busy", "Not sent: a menu or a draft is open in the session"), 409, "conductor");
    standing.note(refusal("router_drift", DRIFT, { path: "conductor" }), 500, "conductor");
    standing.note(unreadableRefusal(503), 503, "conductor");
    expect(standing.reason("conductor")).toBeNull();
  });
});
