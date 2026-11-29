// A session's pane (S6.9, C3.2): its reads, one at a time and 2 s apart,
// what a read that fails leaves, what forgetting drops, and what is drawn of
// its text. Groups of tests, each named for where its tests come from: a
// Swift file's tests translated, each under its Swift name, then the plan's
// own.
//
// Where the web test differs from the Swift's, each for a rule of the web's:
// - hera's answers are scripted, one for each read in its order, and a read
//   that hera is slow to answer is a rule that answers when the test says so,
//   where the Swift holds a gate of its transport.
// - A run ends by its signal, where the Swift cancels a task or has its
//   sleep throw; and a wait is the test's clock, moved by hand, so that a
//   wait of 2 s is a read that goes at 2,000 ms and not at 1,999, where the
//   Swift lists the durations its sleep was handed.
// - The call is the answer flow's (`call`), which alone reads what a failed
//   call means, where the Swift's model catches its client's errors. So a
//   429 that brought no body of C0.6's is not hera's word, and is read with
//   a proxy's other answers (`aProxysAnswerShowsTheOfflineLine`), where the
//   Swift waits a second for it.
// - The time of a capture is the wire's own string.
// - The offline line is the connection's, handed in: the model has no line
//   of its own for a device that never synced.
// - The session is the samples' `ares`, where the Swift's contract tests
//   name a session of their own.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7", the ellipsis "\u2026" and a drawn control character "\uFFFD".
import { describe, expect, it } from "vitest";
import { PANE_DRAW_COLUMNS, PANE_DRAW_LINES, PANE_EVERY_MS, PaneModel, paneDrawn, staysAtFoot } from "../../../src/core/side/pane";
import type { PaneState } from "../../../src/core/side/pane";
import { settle } from "../../support/clock";
import type { TestClock } from "../../support/clock";
import { OFFLINE_LINE, fleetFixture } from "../../support/fleetFixture";
import type { FleetFixture } from "../../support/fleetFixture";
import { AT, IDS, paneBody } from "../../support/fleetSamples";
import { refusal } from "../../support/pages";
import type { Answer, ScriptedFetch, SentRequest } from "../../support/scriptedFetch";

const PATH = "/v1/sessions/" + IDS.ares + "/pane";
// hera's line for a session whose host it cannot reach, as the Swift's tests script it.
const UNREACHABLE = "andoria-08 unreachable: answer when it is back.";
// A model that holds nothing: before its first read, and after a forgetting that no failed read came before.
const NOTHING: PaneState = { text: null, capturedAt: null, line: null };
// The page a proxy answers with for a gateway it could not reach.
const PROXY_PAGE = "<html><body>502 Bad Gateway</body></html>";

// What hera's answer to a held read is given as.
type Given = { status: number; json: unknown };

// A pane's model for the session `sessionId`, over the fleet's fixture: its
// scripted gateway, its clock, and its flow, whose `call` is the model's, as
// the session wires it. `path` is the pane's own, `reads` how many reads of
// it the gateway has met, and `faults` what the model handed its `onFault`.
interface PaneFixture extends Pick<FleetFixture, "f" | "clock" | "flow"> { pane: PaneModel; path: string; reads: () => number; faults: unknown[] }

async function paneFixture(sessionId: string = IDS.ares): Promise<PaneFixture> {
  const { f, clock, flow } = await fleetFixture(), faults: unknown[] = [];
  const pane = new PaneModel({ call: (endpoint) => flow.call(endpoint), sessionId, sleep: clock.sleep, offlineLine: () => OFFLINE_LINE,
    onFault: (error) => faults.push(error) });
  const path = "/v1/sessions/" + sessionId + "/pane";
  return { f, clock, flow, pane, path, reads: () => f.requests.filter((r) => r.path === path).length, faults };
}

// hera's answers to the reads of `path`, one for each in its order; a read past the last is answered as the last was.
function inOrder(f: ScriptedFetch, path: string, answers: readonly Answer[]): void {
  let next = 0;
  f.on("GET", path, () => {
    const answer = answers[Math.min(next, answers.length - 1)];
    next += 1;
    if (answer === undefined) throw new Error("no answer was scripted");
    return answer;
  });
}

// A pane of `ares` that holds `text`, captured at `capturedAt`.
function served(text: string, capturedAt: string = AT): Given {
  return { status: 200, json: paneBody(IDS.ares, text, capturedAt) };
}

// hera's 429, with the wait it names, or none.
function limited(retryAfterS: number | null): Answer {
  return { status: 429, json: { error: { code: "rate_limited", reason: "Too many requests: wait " + String(retryAfterS ?? 1) + " s.", args: {},
    retry_after_s: retryAfterS } } };
}

// The next read goes `ms` after the last one's answer, and not a millisecond sooner.
async function nextReadAfter(clock: TestClock, reads: () => number, ms: number): Promise<void> {
  const before = reads();
  await clock.advance(ms - 1);
  expect(reads()).toBe(before);
  await clock.advance(1);
  expect(reads()).toBe(before + 1);
}

// The key a request was signed with, as its Signature-Input names it.
function keyId(sent: SentRequest): string | null {
  return /keyid="([^"]+)"/.exec(sent.headers["signature-input"] ?? "")?.[1] ?? null;
}

describe("SideModelsContractTests.swift", () => {
  // A new model has nothing. The plan's lines, then the Swift's: the pane is
  // read at once and again 2 s after each answer, every read a signed GET of
  // the session's pane with no query and no body, and the text and the time
  // shown are the last read's.
  it("thePaneIsReadAtOnceAndThenEveryTwoSeconds", async () => {
    const { f, clock, pane, reads } = await paneFixture();
    expect(pane.state.get()).toEqual(NOTHING);
    f.on("GET", PATH, { status: 200, json: paneBody(IDS.ares) });
    const stop = new AbortController(), run = pane.run(stop.signal); await settle();
    expect(reads()).toBe(1);
    expect(pane.state.get()).toEqual({ text: "$ make test\nok  42 tests", capturedAt: AT, line: null });
    await clock.advance(1_999); expect(reads()).toBe(1);
    await clock.advance(1); expect(reads()).toBe(2);
    await clock.advance(2_000); expect(reads()).toBe(3);
    stop.abort(); await run;
    await clock.advance(10_000);
    expect([reads(), clock.pending]).toEqual([3, 0]);

    const s = await paneFixture();
    inOrder(s.f, PATH, [served("one", "2026-11-07T22:20:05.000Z"), served("two", "2026-11-07T22:20:07.000Z"), served("three", "2026-11-07T22:20:09.000Z")]);
    const end = new AbortController(), second = s.pane.run(end.signal); await settle();
    expect(s.pane.state.get()).toEqual({ text: "one", capturedAt: "2026-11-07T22:20:05.000Z", line: null });
    await nextReadAfter(s.clock, s.reads, PANE_EVERY_MS);
    await nextReadAfter(s.clock, s.reads, PANE_EVERY_MS);
    expect(s.pane.state.get()).toEqual({ text: "three", capturedAt: "2026-11-07T22:20:09.000Z", line: null });
    end.abort(); await second;
    expect(s.f.requests.map((r) => [r.path, r.method, r.query, r.body.length, keyId(r)])).toEqual(
      Array.from({ length: 3 }, () => [PATH, "GET", "", 0, "7c1e2b9a40d3.sig"]));
  });

  // The pane's text is kept as hera sent it (C0.4): spaces, tabs, blank
  // lines, a trailing LF and Markdown's own characters stay as they are.
  it("thePaneTextIsKeptAsSent", async () => {
    const text = "  $ make test\t(ok)\n\n*not bold* [a](b) `code` \\ \" \u00e9 \u2192 \u65e5\u672c  \n";
    const { f, pane } = await paneFixture();
    f.on("GET", PATH, served(text));
    const stop = new AbortController(), run = pane.run(stop.signal); await settle();
    expect(pane.state.get().text).toBe(text);
    stop.abort(); await run;
  });

  // A refusal other than 429 shows hera's reason as it stands and leaves the
  // last text and its time where they were; the next read that works takes
  // the line away and replaces the text. Each wait stays 2 s.
  it("aRefusalKeepsTheLastTextAndShowsItsReasonUntilAReadWorks", async () => {
    const { f, clock, pane, reads } = await paneFixture();
    inOrder(f, PATH, [served("A", "2026-11-07T22:20:05.000Z"), { status: 503, json: refusal("host_unreachable", UNREACHABLE) },
      { status: 404, json: refusal("not_found", "Item not found.") }, served("B", "2026-11-07T22:20:11.000Z")]);
    const stop = new AbortController(), run = pane.run(stop.signal); await settle();
    expect(pane.state.get()).toEqual({ text: "A", capturedAt: "2026-11-07T22:20:05.000Z", line: null });
    await nextReadAfter(clock, reads, PANE_EVERY_MS);
    expect(pane.state.get()).toEqual({ text: "A", capturedAt: "2026-11-07T22:20:05.000Z", line: UNREACHABLE });
    await nextReadAfter(clock, reads, PANE_EVERY_MS);
    expect(pane.state.get()).toEqual({ text: "A", capturedAt: "2026-11-07T22:20:05.000Z", line: "Item not found." });
    await nextReadAfter(clock, reads, PANE_EVERY_MS);
    expect(pane.state.get()).toEqual({ text: "B", capturedAt: "2026-11-07T22:20:11.000Z", line: null });
    await nextReadAfter(clock, reads, PANE_EVERY_MS);
    stop.abort(); await run;
  });

  // A 429 is hera pacing the reads (C3.2). The plan's lines, then the
  // Swift's: the next read waits `retry_after_s`, a second without it and
  // never less than a second, and the 429 changes neither the text nor the
  // line, the line of an earlier failure included, and sets nothing. The
  // Swift's 429 with a body that is no refusal is not hera's own here, and
  // stands with a proxy's answers (`aProxysAnswerShowsTheOfflineLine`).
  it("aRateLimitWaitsForRetryAfterAndChangesNothingShown", async () => {
    const { f, clock, pane, reads } = await paneFixture();
    f.on("GET", PATH, { status: 200, json: paneBody(IDS.ares) });
    const stop = new AbortController(); void pane.run(stop.signal); await settle();
    f.on("GET", PATH, { status: 429, json: { error: { code: "rate_limited", reason: "Too many requests: wait 5 s.", args: null, retry_after_s: 5 } } });
    await clock.advance(2_000);
    expect([reads(), pane.state.get().text, pane.state.get().line]).toEqual([2, "$ make test\nok  42 tests", null]);
    await clock.advance(4_999); expect(reads()).toBe(2);
    await clock.advance(1); expect(reads()).toBe(3);
    stop.abort();

    const s = await paneFixture();
    inOrder(s.f, PATH, [served("A"), limited(7), limited(null), limited(0), { status: 503, json: refusal("host_unreachable", UNREACHABLE) }, limited(3),
      served("A")]);
    const end = new AbortController(), second = s.pane.run(end.signal); await settle();
    const first = s.pane.state.get();
    let sets = 0;
    s.pane.state.subscribe(() => { sets += 1; });
    for (const waitMs of [PANE_EVERY_MS, 7_000, 1_000]) {                                  // each wait is the one the read before it asked for
      await nextReadAfter(s.clock, s.reads, waitMs);
      expect([s.pane.state.get() === first, sets]).toEqual([true, 0]);
    }
    await nextReadAfter(s.clock, s.reads, 1_000);                                           // a wait of 0 s is a second
    expect([s.pane.state.get(), sets]).toEqual([{ text: "A", capturedAt: AT, line: UNREACHABLE }, 1]);
    const refused = s.pane.state.get();
    await nextReadAfter(s.clock, s.reads, PANE_EVERY_MS);                                   // a refusal waits the 2 s
    expect([s.pane.state.get() === refused, sets]).toEqual([true, 1]);                    // the 429 after it leaves its line
    await nextReadAfter(s.clock, s.reads, 3_000);
    expect(s.pane.state.get().line).toBeNull();
    end.abort(); await second;
  });

  // A read that no answer comes back from shows the offline line and keeps
  // the text; the next read that works takes the line away.
  it("aReadNoListenerAnswersShowsTheOfflineLine", async () => {
    const { f, clock, pane, reads } = await paneFixture();
    inOrder(f, PATH, [served("A"), { fail: true }, served("B")]);
    const stop = new AbortController(), run = pane.run(stop.signal); await settle();
    await nextReadAfter(clock, reads, PANE_EVERY_MS);
    expect(pane.state.get()).toEqual({ text: "A", capturedAt: AT, line: OFFLINE_LINE });
    await nextReadAfter(clock, reads, PANE_EVERY_MS);
    expect(pane.state.get()).toEqual({ text: "B", capturedAt: AT, line: null });
    stop.abort(); await run;
  });

  // A 2xx that is no pane is no answer that could be read: the offline line, and the text stays.
  it("aPaneThatCannotBeReadShowsTheOfflineLine", async () => {
    const { f, clock, pane, reads } = await paneFixture();
    inOrder(f, PATH, [served("A"), { status: 200, json: { session_id: "x", text: null } }]);
    const stop = new AbortController(), run = pane.run(stop.signal); await settle();
    await nextReadAfter(clock, reads, PANE_EVERY_MS);
    expect(pane.state.get()).toEqual({ text: "A", capturedAt: AT, line: OFFLINE_LINE });
    stop.abort(); await run;
  });

  // `forgetText()` drops the text and its time. The line stays: it holds no text of the pane's.
  it("forgettingDropsTheTextAndItsTime", async () => {
    const { f, clock, pane, reads } = await paneFixture();
    inOrder(f, PATH, [served("secret"), { status: 503, json: refusal("host_unreachable", UNREACHABLE) }]);
    const run = pane.run(new AbortController().signal); await settle();
    await nextReadAfter(clock, reads, PANE_EVERY_MS);
    expect(pane.state.get()).toEqual({ text: "secret", capturedAt: AT, line: UNREACHABLE });
    pane.forgetText();
    expect(pane.state.get()).toEqual({ text: null, capturedAt: null, line: UNREACHABLE });
    await run;
  });

  // A run that waits when `forgetText()` comes ends there, with no read
  // after it and no timer left: nothing brings the text back while the page
  // may not show it.
  it("forgettingWhileAWaitEndsTheRun", async () => {
    const { f, clock, pane, reads } = await paneFixture();
    inOrder(f, PATH, [served("first"), served("never read")]);
    const run = pane.run(new AbortController().signal); await settle();
    expect([pane.state.get().text, clock.pending]).toEqual(["first", 1]);                 // the run's own wait
    pane.forgetText();
    await run;
    expect([pane.state.get(), clock.pending]).toEqual([NOTHING, 0]);
    await clock.advance(10_000);
    expect([reads(), pane.state.get()]).toEqual([1, NOTHING]);
  });

  // The screen runs the pane again when the page may show text again: a new run reads at once and fills the text.
  it("aNewRunReadsAgainAfterForgetting", async () => {
    const { f, pane, reads } = await paneFixture();
    inOrder(f, PATH, [served("first"), served("again", "2026-11-07T22:20:09.000Z")]);
    const first = pane.run(new AbortController().signal); await settle();
    pane.forgetText();
    expect(pane.state.get().text).toBeNull();
    await first;
    const stop = new AbortController(), again = pane.run(stop.signal); await settle();
    expect([pane.state.get(), reads()]).toEqual([{ text: "again", capturedAt: "2026-11-07T22:20:09.000Z", line: null }, 2]);
    stop.abort(); await again;
  });

  // A read on its way when `forgetText()` comes is dropped when it arrives,
  // and the run ends without a wait. The plan's lines, with the Swift's count
  // of the waits: none.
  it("aReadOnItsWayWhenTheTextIsForgottenIsDropped", async () => {
    const { f, clock, pane, reads } = await paneFixture();
    let answer!: (a: Given) => void;
    f.on("GET", PATH, () => new Promise<Given>((resolve) => { answer = resolve; }));
    const run = pane.run(new AbortController().signal); await settle();
    pane.forgetText();
    answer({ status: 200, json: paneBody(IDS.ares, "POSITRON PANE TEXT") }); await run;
    expect(pane.state.get()).toEqual({ text: null, capturedAt: null, line: null });
    expect(clock.pending).toBe(0);
    await clock.advance(10_000);
    expect(reads()).toBe(1);                                                                // the run ended with the forgetting
  });

  // A newer run takes over from an older one: the older run's reply, which
  // comes last, does not replace the newer's, and the older run ends without
  // a wait, so that two runs never keep reading.
  it("aNewerRunTakesOverFromAnOlderOne", async () => {
    const { f, clock, pane, reads } = await paneFixture();
    let answerOlder!: (a: Given) => void;
    let met = 0;
    f.on("GET", PATH, () => {
      met += 1;
      return met === 1 ? new Promise<Given>((resolve) => { answerOlder = resolve; }) : served(met === 2 ? "new" : "newer", "2026-11-07T22:20:09.000Z");
    });
    const older = pane.run(new AbortController().signal); await settle();
    expect(reads()).toBe(1);
    const stop = new AbortController(), newer = pane.run(stop.signal); await settle();
    expect(pane.state.get().text).toBe("new");
    answerOlder(served("old", "2026-11-07T22:20:05.000Z"));
    await older;
    expect(pane.state.get()).toEqual({ text: "new", capturedAt: "2026-11-07T22:20:09.000Z", line: null });
    expect([reads(), clock.pending]).toEqual([2, 1]);                                      // one wait, the newer run's
    await nextReadAfter(clock, reads, PANE_EVERY_MS);                                       // and one run reads on
    expect(pane.state.get().text).toBe("newer");
    stop.abort(); await newer;
    expect(clock.pending).toBe(0);
  });

  // A run ends when its signal aborts: a reply that comes after changes nothing, and no wait or read follows.
  it("aCancelledRunChangesNothingAndReadsNoMore", async () => {
    const { f, clock, pane, reads } = await paneFixture();
    let answer!: (a: Given) => void;
    f.on("GET", PATH, () => new Promise<Given>((resolve) => { answer = resolve; }));
    const stop = new AbortController(), run = pane.run(stop.signal); await settle();
    stop.abort();
    answer(served("late")); await run;
    expect([pane.state.get(), clock.pending]).toEqual([NOTHING, 0]);
    await clock.advance(10_000);
    expect([reads(), pane.state.get()]).toEqual([1, NOTHING]);
  });

  // A run whose signal had aborted before it began reads nothing, a first wait or none.
  it("aRunCancelledBeforeItStartsReadsNothing", async () => {
    const { f, clock, pane, reads } = await paneFixture();
    f.on("GET", PATH, served("never"));
    const stop = new AbortController();
    stop.abort();
    await pane.run(stop.signal);
    await pane.run(stop.signal, 1_000);
    await clock.advance(10_000);
    expect([pane.state.get(), reads(), clock.pending]).toEqual([NOTHING, 0, 0]);
  });
});

describe("SideModelsTests.swift", () => {
  // The Swift's session and its two answers: the pane, then hera's refusal
  // for a host it cannot reach. The text stays, the line is hera's, and each
  // wait is 2 s.
  it("paneRefreshesEveryTwoSeconds", async () => {
    const session = "c3d4e5f6-1794010000";
    const { f, clock, pane, path, reads } = await paneFixture(session);
    inOrder(f, path, [{ status: 200, json: { session_id: session, text: "$ make test", captured_at: "2026-11-07T22:20:05.000Z", lines: 1 } },
      { status: 503, json: { error: { code: "host_unreachable", reason: UNREACHABLE, args: {}, retry_after_s: null } } }]);
    const stop = new AbortController(), run = pane.run(stop.signal); await settle();
    await nextReadAfter(clock, reads, 2_000);
    expect(pane.state.get()).toEqual({ text: "$ make test", capturedAt: "2026-11-07T22:20:05.000Z", line: UNREACHABLE });
    await nextReadAfter(clock, reads, 2_000);
    stop.abort(); await run;
    expect(PANE_EVERY_MS).toBe(2_000);
  });
});

describe("the plan's own cases", () => {
  // A view that takes the pane over from another waits before its first read.
  it("aFirstWaitComesBeforeTheFirstRead", async () => {
    const { f, clock, pane, reads } = await paneFixture();
    f.on("GET", PATH, { status: 200, json: paneBody(IDS.ares) });
    const stop = new AbortController(), run = pane.run(stop.signal, 1_000); await settle();
    await clock.advance(999); expect([reads(), pane.state.get()]).toEqual([0, NOTHING]);
    await clock.advance(1); expect([reads(), pane.state.get().text]).toEqual([1, "$ make test\nok  42 tests"]);
    await nextReadAfter(clock, reads, PANE_EVERY_MS);                                       // and then the 2 s, as any run
    stop.abort(); await run;

    // A run that ends in its first wait reads nothing; a wait of 0 is no wait.
    const s = await paneFixture();
    s.f.on("GET", PATH, { status: 200, json: paneBody(IDS.ares) });
    const waiting = s.pane.run(new AbortController().signal, 1_000); await settle();
    s.pane.forgetText(); await waiting;
    await s.clock.advance(10_000);
    expect([s.reads(), s.clock.pending]).toEqual([0, 0]);
    const end = new AbortController(), atOnce = s.pane.run(end.signal, 0); await settle();
    expect(s.reads()).toBe(1);
    end.abort(); await atOnce;
  });

  // The pre-flight's ruling E3, the pane's own case (E8 d): what a proxy
  // composed is no word of hera's. Its 502 with a page of its own shows the
  // connection's line, never the device's line for a refusal; and its 429,
  // which brings no body of C0.6's, shows that line too and paces nothing:
  // the next read goes at the 2 s.
  it("aProxysAnswerShowsTheOfflineLine", async () => {
    const { f, clock, pane, reads } = await paneFixture();
    inOrder(f, PATH, [served("A"), { status: 502, text: PROXY_PAGE }, served("B"), { status: 429, text: "slow down" }, served("C")]);
    const stop = new AbortController(), run = pane.run(stop.signal); await settle();
    await nextReadAfter(clock, reads, PANE_EVERY_MS);
    expect(pane.state.get()).toEqual({ text: "A", capturedAt: AT, line: OFFLINE_LINE });
    expect(pane.state.get().line).not.toContain("502");                                    // never `Not sent: hera refused (502)`
    await nextReadAfter(clock, reads, PANE_EVERY_MS);
    expect(pane.state.get()).toEqual({ text: "B", capturedAt: AT, line: null });
    await nextReadAfter(clock, reads, PANE_EVERY_MS);
    expect(pane.state.get()).toEqual({ text: "B", capturedAt: AT, line: OFFLINE_LINE });
    expect(pane.state.get().line).not.toContain("429");
    await nextReadAfter(clock, reads, PANE_EVERY_MS);
    expect(pane.state.get()).toEqual({ text: "C", capturedAt: AT, line: null });
    stop.abort(); await run;
  });

  // W4's pre-flight ruling E24 had a pane whose text holds a lone surrogate
  // as a body the strict reader refuses: the connection's line at every
  // poll, under a hera that is live. W7's Task 26 turns it: the pane's
  // answer alone is read with each lone surrogate as U+FFFD (the `parse` of
  // `pane` in net/endpoints.ts), so the read is kept, the mark in the
  // surrogate's place, with no line.
  it("aPaneWhoseTextHoldsALoneSurrogateIsReadWithAMarkInItsPlace", async () => {
    const { f, clock, pane, reads } = await paneFixture();
    inOrder(f, PATH, [served("A"), served("a\ud800b"), served("ok \ud83d\ude00 \udfff")]);
    const stop = new AbortController(), run = pane.run(stop.signal); await settle();
    await nextReadAfter(clock, reads, PANE_EVERY_MS);
    expect(pane.state.get()).toEqual({ text: "a\uFFFDb", capturedAt: AT, line: null });
    await nextReadAfter(clock, reads, PANE_EVERY_MS);
    expect(pane.state.get()).toEqual({ text: "ok \u{1F600} \uFFFD", capturedAt: AT, line: null });   // a pair stays, and a lone one beside it is marked
    stop.abort(); await run;
  });

  // X6 of the fix wave (m4; C3.2 names the session a pane is of): a reply
  // that hera took the read for, and that names another session than the one
  // asked for, is no answer that could be read. Nothing of it is kept, under
  // any session: the connection's line, the last text of the session's own
  // left in place, and the next read at the 2 s.
  it("aReplyForAnotherSessionIsKeptOfNone", async () => {
    const { f, clock, pane, reads } = await paneFixture();
    const others: Given = { status: 200, json: paneBody(IDS.andoria, "ANOTHER SESSION'S PANE") };
    inOrder(f, PATH, [others, served("A"), others, served("B")]);
    const stop = new AbortController(), run = pane.run(stop.signal); await settle();
    expect(pane.state.get()).toEqual({ text: null, capturedAt: null, line: OFFLINE_LINE });   // the first reply is another's: nothing is held
    await nextReadAfter(clock, reads, PANE_EVERY_MS);
    expect(pane.state.get()).toEqual({ text: "A", capturedAt: AT, line: null });
    await nextReadAfter(clock, reads, PANE_EVERY_MS);
    expect(pane.state.get()).toEqual({ text: "A", capturedAt: AT, line: OFFLINE_LINE });        // the session's own text stays, under the line
    expect(JSON.stringify(pane.state.get())).not.toContain("ANOTHER");
    await nextReadAfter(clock, reads, PANE_EVERY_MS);
    expect(pane.state.get()).toEqual({ text: "B", capturedAt: AT, line: null });
    stop.abort(); await run;
  });

  // The pre-flight's ruling E3: a call that was never sent, and one dropped
  // because the pairing ended, keep nothing, show no line and begin no
  // further read: the run ends there, with no wait.
  it("aCallNeverSentOrDroppedShowsNothingAndReadsNoMore", async () => {
    const unsent = await paneFixture("not a session");                                     // no path is built of such an id
    await unsent.pane.run(new AbortController().signal);
    expect([unsent.pane.state.get(), unsent.f.requests.length, unsent.clock.pending]).toEqual([NOTHING, 0, 0]);

    const { f, flow, clock, pane, reads } = await paneFixture();
    f.on("GET", PATH, served("A"));
    const run = pane.run(new AbortController().signal); await settle();
    const held = pane.state.get();
    flow.close();                                                                           // the pairing ended
    await clock.advance(PANE_EVERY_MS);
    await run;
    expect([pane.state.get() === held, reads(), clock.pending]).toEqual([true, 1, 0]);
    await clock.advance(10_000);
    expect(reads()).toBe(1);
  });

  // The pre-flight's ruling E4: a listener that throws stops neither a
  // read's keeping, nor the run, nor the forgetting. What it threw is handed
  // to `onFault`, and whoever set the state goes on.
  it("aListenerThatThrowsStopsNeitherTheRunNorTheForgetting", async () => {
    const { f, clock, pane, reads, faults } = await paneFixture();
    inOrder(f, PATH, [served("A"), served("B")]);
    const thrown = new Error("a listener's own");
    pane.state.subscribe(() => { throw thrown; });
    const run = pane.run(new AbortController().signal); await settle();
    expect([pane.state.get().text, faults]).toEqual(["A", [thrown]]);
    await nextReadAfter(clock, reads, PANE_EVERY_MS);
    expect([pane.state.get().text, faults.length]).toEqual(["B", 2]);
    expect(() => pane.forgetText()).not.toThrow();
    await run;
    expect([pane.state.get(), faults.length, clock.pending]).toEqual([NOTHING, 3, 0]);
    await clock.advance(10_000);
    expect(reads()).toBe(2);
    pane.forgetText();                                                                      // a forgetting that changes nothing sets nothing
    expect(faults.length).toBe(3);
  });

  // The run never rejects: a wait that fails for a reason of its own, no end
  // of the run's having come, ends the run, and what it threw is handed on.
  it("aWaitThatFailsEndsTheRunAndIsHandedOn", async () => {
    const { f, flow } = await fleetFixture(), faults: unknown[] = [], failed = new Error("no timer could be set");
    const pane = new PaneModel({ call: (endpoint) => flow.call(endpoint), sessionId: IDS.ares, sleep: () => Promise.reject(failed),
      offlineLine: () => OFFLINE_LINE, onFault: (error) => faults.push(error) });
    f.on("GET", PATH, served("A"));
    await pane.run(new AbortController().signal);
    expect([pane.state.get().text, faults, f.requests.length]).toEqual(["A", [failed], 1]);
  });

  it("controlCharactersAreDrawnAsMarksAndNothingIsInterpreted", () => {
    const hostile = "\u001b[31mred\u001b[0m <img src=x onerror=alert(1)>\r\n\u0007bell\u0000nul\u009b2J\u007f\ttab [x](javascript:alert(1)) <script>";
    expect(paneDrawn(hostile)).toEqual({ cut: false,
      text: "\uFFFD[31mred\uFFFD[0m <img src=x onerror=alert(1)>\uFFFD\n\uFFFDbell\uFFFDnul\uFFFD2J\uFFFD\ttab [x](javascript:alert(1)) <script>" });
    expect(paneDrawn("a\ud800b").text).toBe("a\uFFFDb");
    expect(paneDrawn("$ make test\nok  42 tests\n")).toEqual({ text: "$ make test\nok  42 tests\n", cut: false });
    expect(paneDrawn("caf\u00e9 \u{1F642} \u2500\u2500 \u23fa done").text).toBe("caf\u00e9 \u{1F642} \u2500\u2500 \u23fa done");
    expect(paneDrawn("")).toEqual({ text: "", cut: false });
  });

  // Rule 3 at its edges: each control character of the two ranges but LF and
  // TAB, a low surrogate with no high one before it, a high one at a line's
  // end and at the text's; the characters beside the ranges stand.
  it("everyControlCharacterButTheLineEndAndTheTabIsAMark", () => {
    for (let code = 0; code <= 0xa0; code += 1) {
      const kept = code === 0x09 || code === 0x0a || (code >= 0x20 && code <= 0x7e) || code === 0xa0;
      const character = String.fromCharCode(code);
      expect([code, paneDrawn("a" + character + "b")]).toEqual([code, { text: "a" + (kept ? character : "\uFFFD") + "b", cut: false }]);
    }
    expect(paneDrawn("\udc00a\ud83d\n\ud83d").text).toBe("\uFFFDa\uFFFD\n\uFFFD");
    expect(paneDrawn("\ud83d\ud83d\ude42\ude42").text).toBe("\uFFFD\u{1F642}\uFFFD");
  });

  it("aLineOfTwoMillionCharactersIsCutAtTheDrawingAndKeptInTheModel", async () => {
    const { f, pane } = await paneFixture();
    const sent = "first\n" + "x".repeat(2_000_000) + "\nlast";
    const drawn = paneDrawn(sent);
    expect(drawn.cut).toBe(true);
    expect(drawn.text.split("\n").map((line) => line.length)).toEqual([5, 1_001, 4]);
    expect(drawn.text.split("\n")[1]!.endsWith("\u2026")).toBe(true);
    f.on("GET", PATH, { status: 200, json: paneBody(IDS.ares, sent) });
    const stop = new AbortController(); void pane.run(stop.signal); await settle();
    expect(pane.state.get().text!.length).toBe(2_000_011);                                 // the model keeps what hera sent
    stop.abort();
  });

  it("onlyTheLastThousandLinesAreDrawn", () => {
    const drawn = paneDrawn(Array.from({ length: 5_000 }, (_, i) => "line " + i).join("\n"));
    expect([drawn.cut, drawn.text.split("\n").length, drawn.text.startsWith("line 4000\n"), drawn.text.endsWith("line 4999")]).toEqual([true, 1_000, true, true]);
    expect(paneDrawn(Array.from({ length: 1_000 }, (_, i) => "l" + i).join("\n")).cut).toBe(false);
    expect(paneDrawn("\u{1F642}".repeat(1_001)).text).toBe("\u{1F642}".repeat(1_000) + "\u2026");   // code points, never half of one
  });

  // A line ends at LF, so the LF that ends a text's last line begins no line
  // of its own: a thousand lines that each end so are drawn whole, and of a
  // thousand and one the first is left out. A line of exactly a thousand
  // code points is whole, with no ellipsis, a mark counting as the one code
  // point it stands for.
  it("theLineEndOfTheLastLineIsNoLineOfItsOwn", () => {
    const lines = (n: number): string => Array.from({ length: n }, (_, i) => "l" + i + "\n").join("");
    expect(paneDrawn(lines(1_000))).toEqual({ text: lines(1_000), cut: false });
    expect(paneDrawn(lines(1_001))).toEqual({ text: lines(1_001).slice("l0\n".length), cut: true });
    expect(paneDrawn("\n".repeat(1_000))).toEqual({ text: "\n".repeat(1_000), cut: false });
    expect(paneDrawn("\n".repeat(1_001))).toEqual({ text: "\n".repeat(1_000), cut: true });
    expect(paneDrawn("\n" + lines(1_000).slice(0, -1))).toEqual({ text: lines(1_000).slice(0, -1), cut: true });
    expect(paneDrawn("\n")).toEqual({ text: "\n", cut: false });
    const full = "\u0007".repeat(500) + "y".repeat(500);
    expect(paneDrawn(full + "\n" + full + "z\n")).toEqual({ text: "\uFFFD".repeat(500) + "y".repeat(500) + "\n" + "\uFFFD".repeat(500) + "y".repeat(500) + "\u2026\n",
      cut: true });
  });

  it("theDrawingReadsNoMoreThanItDraws", () => {
    const tail = Array.from({ length: 1_000 }, () => "0123456789").join("\n");
    const drawn = paneDrawn("y".repeat(30_000_000) + "\n" + tail);                           // a head of thirty megabytes with no line end
    expect([drawn.cut, drawn.text === tail]).toEqual([true, true]);
    for (const text of ["z".repeat(5_000_000), ("w".repeat(3_000) + "\n").repeat(3_000), "\u001b".repeat(2_000_000)])
      expect(paneDrawn(text).text.length).toBeLessThanOrEqual(PANE_DRAW_LINES * (PANE_DRAW_COLUMNS + 2));
  });

  it("theViewStaysAtTheFootOnlyWhileItWasThere", () => {
    expect(staysAtFoot({ scrollTop: 600, clientHeight: 400, scrollHeight: 1_000 })).toBe(true);
    expect(staysAtFoot({ scrollTop: 598, clientHeight: 400, scrollHeight: 1_000 })).toBe(true);
    expect(staysAtFoot({ scrollTop: 500, clientHeight: 400, scrollHeight: 1_000 })).toBe(false);
  });
});
