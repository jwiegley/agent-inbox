// Presence (CC-16; the design, 7.8): which reports a tab posts, and the one
// voice the tabs of a browser speak with. The throttle is Net/Presence.swift's:
// a test under a Swift test's name is that test translated, from the file its
// block names, with the wire's own keys in place of the Swift properties and
// a moment as milliseconds. The voice across tabs is this client's own; its
// tabs share one lock manager, one channel and one clock, as the tabs of a
// browser do. Every expected value is written out here, never made by the
// code under test.
import { beforeEach, describe, expect, it } from "vitest";
import { canonicalBytes } from "../../../src/core/canonical";
import { presence } from "../../../src/core/net/endpoints";
import type { PresenceBody } from "../../../src/core/net/endpoints";
import { PRESENCE_INTERVAL_MS, PresenceThrottle, PresenceVoice } from "../../../src/core/net/presence";
import type { ChannelPort } from "../../../src/core/ports";
import type { JsonValue } from "../../../src/core/wire/json";
import { TestClock, settle } from "../../support/clock";
import { T0 } from "../../support/keys";
import { TestChannel, TestLocks } from "../../support/locks";

// The body as it goes to hera, byte for byte.
const text = (body: PresenceBody): string => new TextDecoder().decode(canonicalBytes(presence(body).body));

const LEFT = { foreground: false, touched_at: null };

describe("LiveTests.swift", () => {
  it("presenceThrottle", () => {
    const p = new PresenceThrottle(), t = T0;
    expect(p.touched(t)).not.toBeNull();
    expect(p.touched(t + 3_000)).toBeNull();
    expect(p.touched(t + 10_000)).not.toBeNull();
    expect(p.leftForeground()).toEqual({ foreground: false, touched_at: null });
  });
});

describe("LiveContractTests.swift: presence (CC-16)", () => {
  it("theReportsAreCC16sBodies", () => {
    const p = new PresenceThrottle();
    const touch = p.touched(1794090005123);
    expect(touch).toEqual({ foreground: true, touched_at: "2026-11-07T22:20:05.123Z" });
    if (touch === null) throw new Error("the first touch is reported");
    expect(text(touch)).toBe('{"foreground":true,"touched_at":"2026-11-07T22:20:05.123Z"}');
    expect(text(p.leftForeground())).toBe('{"foreground":false,"touched_at":null}');
  });

  it("theTenSecondsRunFromTheLastReport", () => {
    const p = new PresenceThrottle(), t = T0;
    const reported = [0, 3_000, 6_000, 9_999, 10_000, 15_000, 19_999, 20_000].map((after) => p.touched(t + after)?.touched_at ?? null);
    expect(reported).toEqual(["2026-11-07T22:20:05.000Z", null, null, null, "2026-11-07T22:20:15.000Z", null, null, "2026-11-07T22:20:25.000Z"]);
    // A touch every 0.7 s for two minutes: each report comes with the first touch 10 s or more after the one before.
    const q = new PresenceThrottle();
    const times: number[] = [];
    for (let touch = 0; touch <= 171; touch += 1) {
      if (q.touched(t + touch * 700) !== null) times.push(t + touch * 700);
    }
    const gaps = times.slice(1).map((time, index) => time - (times[index] ?? 0));
    expect(times.length).toBe(12);
    expect(gaps.every((gap) => gap >= 10_000 && gap < 10_700)).toBe(true);
    expect(PRESENCE_INTERVAL_MS).toBe(10_000);
  });

  it("leavingTheForegroundLetsTheNextTouchThroughAtOnce", () => {
    const p = new PresenceThrottle(), t = T0;
    expect(p.touched(t)).not.toBeNull();
    expect(p.leftForeground()).toEqual({ foreground: false, touched_at: null });
    expect(p.touched(t + 2_000)?.touched_at).toBe("2026-11-07T22:20:07.000Z");
    expect(p.touched(t + 5_000)).toBeNull();
  });

  it("aTouchDatedBeforeTheLastReportIsReported", () => {
    const p = new PresenceThrottle(), t = T0;
    expect(p.touched(t)).not.toBeNull();
    expect(p.touched(t - 3_600_000)?.touched_at).toBe("2026-11-07T21:20:05.000Z");
    expect(p.touched(t - 3_595_000)).toBeNull();
    expect(p.touched(t - 3_590_000)).not.toBeNull();
  });
});

describe("the throttle between tabs (7.8)", () => {
  it("aReportHeardOfBeginsTheTenSecondsAgain", () => {
    const p = new PresenceThrottle(), t = T0;
    expect(p.touched(t)?.touched_at).toBe("2026-11-07T22:20:05.000Z");
    // Another tab reported a touch 4 s on: this tab's 10 s run from that one.
    p.reportedElsewhere(t + 4_000);
    expect(p.touched(t + 10_000)).toBeNull();
    expect(p.touched(t + 13_999)).toBeNull();
    expect(p.touched(t + 14_000)?.touched_at).toBe("2026-11-07T22:20:19.000Z");
    // A tab that has reported nothing itself is held by what it hears of.
    const q = new PresenceThrottle();
    q.reportedElsewhere(t);
    expect(q.touched(t + 9_999)).toBeNull();
    expect(q.touched(t + 10_000)?.touched_at).toBe("2026-11-07T22:20:15.000Z");
    // A moment the wire's form cannot spell is no touch: it throws, and the 10 s stand as they were.
    expect(() => q.touched(t + 20_000.5)).toThrow(RangeError);
    expect(q.touched(t + 19_999)).toBeNull();
  });
});

describe("one voice for the tabs of a browser (7.8)", () => {
  let clock: TestClock;
  let locks: TestLocks;
  let channel: TestChannel;
  // Every report hera took, by the tab that sent it, in order.
  let sent: [string, PresenceBody][];
  // The tabs whose reports get no answer, and the reports lost so.
  let down: Set<string>;
  let lost: [string, PresenceBody][];

  beforeEach(() => {
    clock = new TestClock();
    locks = new TestLocks();
    channel = new TestChannel();
    sent = [];
    down = new Set();
    lost = [];
  });

  // A tab of the browser: its own ports of the one lock manager and the one channel, and the shared clock.
  function tab(name: string, port: ChannelPort = channel.port()): PresenceVoice {
    return new PresenceVoice({
      locks: locks.port(),
      channel: port,
      now: clock.now,
      send: async (body) => {
        if (down.has(name)) {
          lost.push([name, body]);
          throw new Error("no answer at all");
        }
        sent.push([name, body]);
      },
    });
  }

  it("theDeviceIsInFrontWhileAnyTabIsVisible", async () => {
    const a = tab("a"), b = tab("b");
    await a.setVisible(true); await b.setVisible(true);
    expect(locks.held("front")).toEqual({ exclusive: 0, shared: 2 });
    await a.setVisible(false); await settle();
    expect(sent).toEqual([]);                                        // b is still in front: a says nothing
    expect(locks.held("front")).toEqual({ exclusive: 0, shared: 1 });
    await b.setVisible(false); await settle();
    expect(sent).toEqual([["b", { foreground: false, touched_at: null }]]);     // one report, from the last tab to hide
    await a.setVisible(false); await settle();
    expect(sent.length).toBe(1);                                     // hiding again says nothing more
    expect(locks.held("front")).toEqual({ exclusive: 0, shared: 0 });
  });

  it("aTouchIsReportedByItsTabAndTheOthersBeginTheirTenSecondsAgain", async () => {
    const a = tab("a"), b = tab("b");
    await a.setVisible(true); await b.setVisible(true);
    a.touched(); await settle();
    expect(sent).toEqual([["a", { foreground: true, touched_at: "2026-11-07T22:20:05.000Z" }]]);
    await clock.advance(9_999); b.touched(); await settle();
    expect(sent.length).toBe(1);                                     // b heard of a's report: the device reported 9.999 s ago
    await clock.advance(1); b.touched(); await settle();
    expect(sent[1]).toEqual(["b", { foreground: true, touched_at: "2026-11-07T22:20:15.000Z" }]);
    // And a heard of b's in its turn.
    await clock.advance(9_999); a.touched(); await settle();
    expect(sent.length).toBe(2);
    await clock.advance(1); a.touched(); await settle();
    expect(sent.slice(2)).toEqual([["a", { foreground: true, touched_at: "2026-11-07T22:20:25.000Z" }]]);
  });

  it("aHiddenTabReportsNoTouchAndAStoppedOneNothing", async () => {
    // A tab that never was visible: a touch in it reports nothing, and hiding it says nothing.
    const a = tab("a");
    a.touched(); await a.setVisible(false); await settle();
    expect(sent).toEqual([]);
    // Visible, then hidden: the one report of leaving, and no touch after it.
    await a.setVisible(true); await a.setVisible(false); await settle();
    expect(sent).toEqual([["a", LEFT]]);
    a.touched(); await settle();
    expect(sent).toEqual([["a", LEFT]]);
    // Stopped while visible: the lock is free, and no report of leaving is sent.
    let subscribed = 0;
    const inner = channel.port();
    const counted: ChannelPort = {
      post: (message) => { inner.post(message); },
      subscribe: (listener) => {
        subscribed += 1;
        const end = inner.subscribe(listener);
        return () => { subscribed -= 1; end(); };
      },
    };
    const b = tab("b", counted);
    await b.setVisible(true);
    expect([locks.held("front"), subscribed]).toEqual([{ exclusive: 0, shared: 1 }, 1]);
    b.stop(); await settle();
    expect([locks.held("front"), subscribed]).toEqual([{ exclusive: 0, shared: 0 }, 0]);
    expect(sent.length).toBe(1);
    // Nothing moves a stopped voice: no touch, no hiding, no coming back.
    b.touched(); await b.setVisible(false); await b.setVisible(true); b.touched(); b.stop(); await settle();
    expect([sent.length, locks.held("front"), subscribed]).toEqual([1, { exclusive: 0, shared: 0 }, 0]);
    // A send that rejects is dropped, and the next touch, 10 s on, reports.
    const c = tab("c");
    await c.setVisible(true);
    down.add("c");
    c.touched(); await settle();
    expect([lost, sent.length]).toEqual([[["c", { foreground: true, touched_at: "2026-11-07T22:20:05.000Z" }]], 1]);
    down.delete("c");
    await clock.advance(9_999); c.touched(); await settle();
    expect(sent.length).toBe(1);
    await clock.advance(1); c.touched(); await settle();
    expect(sent[1]).toEqual(["c", { foreground: true, touched_at: "2026-11-07T22:20:15.000Z" }]);
    // The report of leaving that gets no answer is dropped too, and the lock let go.
    down.add("c");
    await c.setVisible(false); await settle();
    expect([lost[1], sent.length, locks.held("front")]).toEqual([["c", LEFT], 2, { exclusive: 0, shared: 0 }]);
  });

  it("aTabStoppedOnItsWayToHidingSendsNothing", async () => {
    const a = tab("a");
    await a.setVisible(true);
    const hiding = a.setVisible(false);
    a.stop();
    await hiding; await settle();
    expect([sent, locks.held("front")]).toEqual([[], { exclusive: 0, shared: 0 }]);
  });

  it("aTabStoppedOnItsWayToTheFrontHoldsNothing", async () => {
    // Stopped before its request was made, and stopped while its request waits behind another tab's hold.
    const a = tab("a");
    const showing = a.setVisible(true);
    a.stop();
    await showing; await settle();
    expect(locks.held("front")).toEqual({ exclusive: 0, shared: 0 });
    const b = tab("b");
    let free: () => void = () => {};
    const taken = locks.port().request("front", { mode: "exclusive" }, () => new Promise<void>((resolve) => { free = resolve; }));
    await settle();
    const waiting = b.setVisible(true);
    await settle();
    b.stop();
    free();
    await taken; await waiting; await settle();
    b.touched(); await settle();
    expect([sent, locks.held("front")]).toEqual([[], { exclusive: 0, shared: 0 }]);
  });

  it("aBrowserThatRefusesTheLockLeavesTheTabSilent", async () => {
    const refused = new PresenceVoice({
      locks: { request: () => Promise.reject(new Error("the browser's own")) },
      channel: channel.port(),
      now: clock.now,
      send: async (body) => { sent.push(["refused", body]); },
    });
    await refused.setVisible(true);
    refused.touched();
    await refused.setVisible(false); await settle();
    // Neither a touch nor a leaving: the tab never was in front. And its changes still end.
    await refused.setVisible(true); await refused.setVisible(false); await settle();
    expect(sent).toEqual([]);
  });

  it("aTabsChangesOfVisibilityGoOneAfterAnother", async () => {
    // Hidden before its lock is granted, shown again before the hiding has ended: each change in its turn.
    const a = tab("a");
    void a.setVisible(true); void a.setVisible(false); void a.setVisible(true);
    await a.setVisible(true); await settle();
    expect([sent, locks.held("front")]).toEqual([[["a", LEFT]], { exclusive: 0, shared: 1 }]);
    a.touched(); await settle();
    expect(sent.slice(1)).toEqual([["a", { foreground: true, touched_at: "2026-11-07T22:20:05.000Z" }]]);
    void a.setVisible(false); void a.setVisible(true);
    await a.setVisible(false); await settle();
    expect([sent.slice(2), locks.held("front")]).toEqual([[["a", LEFT], ["a", LEFT]], { exclusive: 0, shared: 0 }]);
    // While the lock is another tab's alone (it is saying that the device left), a tab that comes to the
    // front waits for it, and a touch in it meanwhile is no report: hera hears the leaving first.
    const b = tab("b");
    let free: () => void = () => {};
    const taken = locks.port().request("front", { mode: "exclusive" }, () => new Promise<void>((resolve) => { free = resolve; }));
    await settle();
    let shown = false;
    const showing = b.setVisible(true).then(() => { shown = true; });
    await settle();
    b.touched(); await settle();
    expect([shown, sent.length, locks.held("front")]).toEqual([false, 4, { exclusive: 1, shared: 0 }]);
    free();
    await taken; await showing;
    b.touched(); await settle();
    expect([sent.slice(4), locks.held("front")]).toEqual([[["b", { foreground: true, touched_at: "2026-11-07T22:20:05.000Z" }]], { exclusive: 0, shared: 1 }]);
  });

  it("theFirstTouchAfterATabComesToTheFrontIsReportedAtOnce", async () => {
    // leavingTheForegroundLetsTheNextTouchThroughAtOnce, for a device of several tabs: the leaving is
    // reported by the last tab to hide, and the next touch may come in any of them.
    const a = tab("a"), b = tab("b");
    await a.setVisible(true); await b.setVisible(true);
    a.touched(); await settle();
    await clock.advance(3_000);
    await a.setVisible(false); await b.setVisible(false); await settle();
    expect(sent).toEqual([["a", { foreground: true, touched_at: "2026-11-07T22:20:05.000Z" }], ["b", LEFT]]);
    // hera heard the device leave. a's own report is 4 s old when John touches it again, and the touch is
    // reported all the same: its 10 s ended with the device's leaving, though another tab said so.
    await a.setVisible(true); await b.setVisible(true);
    await clock.advance(1_000); a.touched(); await settle();
    expect(sent.slice(2)).toEqual([["a", { foreground: true, touched_at: "2026-11-07T22:20:09.000Z" }]]);
    // One report for the device: b, in front as well, heard of it, and its 10 s run from it.
    await clock.advance(2_000); b.touched(); await settle();
    expect(sent.length).toBe(3);
    await clock.advance(8_000); b.touched(); await settle();
    expect(sent.slice(3)).toEqual([["b", { foreground: true, touched_at: "2026-11-07T22:20:19.000Z" }]]);
    // A tab cannot know whether the device left while it was hidden, so it begins anew whenever it comes
    // to the front: c, hidden through all of the above, reports its first touch 1 s after b's report.
    const c = tab("c");
    await clock.advance(1_000);
    await c.setVisible(true);
    c.touched(); await settle();
    expect(sent.slice(4)).toEqual([["c", { foreground: true, touched_at: "2026-11-07T22:20:20.000Z" }]]);
    // And the tabs in front go on from that one: a and b heard of it.
    await clock.advance(9_999); a.touched(); b.touched(); await settle();
    expect(sent.length).toBe(5);
  });

  it("theReportsOfATabReachHeraInTheOrderTheyWereMade", async () => {
    // Each report hera was asked to take, and what ends its call: a call stays on its way until the test answers it.
    const asked: PresenceBody[] = [];
    const answers: ((refused: boolean) => void)[] = [];
    const slow = (): PresenceVoice => new PresenceVoice({
      locks: locks.port(),
      channel: channel.port(),
      now: clock.now,
      send: (body) => new Promise<void>((taken, lostOnItsWay) => {
        asked.push(body);
        answers.push((refused) => { if (refused) lostOnItsWay(new Error("no answer at all")); else taken(); });
      }),
    });
    const a = slow();
    await a.setVisible(true);
    a.touched(); await settle();
    expect(asked).toEqual([{ foreground: true, touched_at: "2026-11-07T22:20:05.000Z" }]);
    // The tab hides while its touch is on its way: the leaving, made last, waits for it under the lock,
    // so that it is the last hera hears.
    const hiding = a.setVisible(false);
    await settle();
    expect([asked.length, locks.held("front")]).toEqual([1, { exclusive: 1, shared: 0 }]);
    // A report that fails holds up none after it.
    answers[0]?.(true); await settle();
    expect(asked.slice(1)).toEqual([LEFT]);
    answers[1]?.(false); await hiding;
    expect(locks.held("front")).toEqual({ exclusive: 0, shared: 0 });
    // A report that waits its turn when the voice is stopped is never sent.
    const b = slow();
    await b.setVisible(true);
    b.touched(); await settle();
    await clock.advance(10_000); b.touched(); await settle();
    expect(asked.slice(2)).toEqual([{ foreground: true, touched_at: "2026-11-07T22:20:05.000Z" }]);
    b.stop();
    answers[2]?.(false); await settle();
    expect([asked.length, locks.held("front")]).toEqual([3, { exclusive: 0, shared: 0 }]);
  });

  it("aMessageOfAnyOtherShapeIsIgnored", async () => {
    const b = tab("b"), other = channel.port();
    await b.setVisible(true);
    const strays: JsonValue[] = [
      null, true, 7, "touch", [], ["touch", T0], {}, { t: "touch" }, { at: T0 }, { t: "touch", at: null }, { t: "touch", at: "1794090005000" },
      { t: "touch", at: [T0] }, { t: "touch", at: 0.5 }, { t: "pane", at: T0 }, { t: ["touch"], at: T0 }, { T: "touch", AT: T0 },
    ];
    for (const stray of strays) other.post(stray);
    await settle();
    // Nothing of that began b's 10 s: its touch is reported.
    b.touched(); await settle();
    expect(sent).toEqual([["b", { foreground: true, touched_at: "2026-11-07T22:20:05.000Z" }]]);
    // The one shape it hears, from whichever tab: 5 s on another reports a touch, and b's 10 s run from it.
    await clock.advance(5_000);
    other.post({ t: "touch", at: 1794090010000 });
    await clock.advance(9_999); b.touched(); await settle();
    expect(sent.length).toBe(1);
    await clock.advance(1); b.touched(); await settle();
    expect(sent[1]).toEqual(["b", { foreground: true, touched_at: "2026-11-07T22:20:20.000Z" }]);
  });

  it("theTabThatReportsATouchTellsTheChannelItsMoment", async () => {
    const a = tab("a"), other = channel.port();
    const heard: JsonValue[] = [];
    other.subscribe((message) => { heard.push(message); });
    await a.setVisible(true);
    a.touched(); a.touched(); await settle();
    await clock.advance(3_000); a.touched(); await settle();
    // One message for the one report; a touch the throttle held back, and the leaving, tell nobody.
    await a.setVisible(false); await settle();
    expect(heard).toEqual([{ t: "touch", at: 1794090005000 }]);
    expect(sent).toEqual([["a", { foreground: true, touched_at: "2026-11-07T22:20:05.000Z" }], ["a", LEFT]]);
  });
});
