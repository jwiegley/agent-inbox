// What the router review's screen decides beside its model (S12.1; C3.2,
// C3.5; the design, section 8; the pre-flight's F2, F9, F12 and F13): where
// the review stands, on Health's route under its own word; that it is read
// only while the page may show text; what the screen draws of the model's
// view, a commit by its short form and its age, the files as hera sent them,
// and at the foot Approve for the head, or the line of an altered review in
// its place, or nothing; and the question asked before an approval, whose
// act takes nothing for a settle time after it opens, approves the head it
// asked about once, and goes when the review no longer offers that head.
// This client's own cases: the native view kept its question and its
// `sending` flag in the view itself.
//
// The model is the real one, over a scripted gateway and the answer flow, as
// the session wires it. The clock is the tests' own, moved by hand;
// SETTLE_MS is read by its name. T0 is 2026-11-07T22:20:05.000Z.
import { describe, expect, it } from "vitest";
import { ApproveAsked, reviewInFront, reviewScreen, showReview } from "../../../src/core/health/reviewScreen";
import * as L from "../../../src/core/lines";
import { SETTLE_MS } from "../../../src/core/settle";
import { ReviewModel } from "../../../src/core/side/review";
import type { ReviewView } from "../../../src/core/side/review";
import { settle } from "../../support/clock";
import { OFFLINE_LINE, fleetFixture } from "../../support/fleetFixture";
import { T0 } from "../../support/keys";
import { fixture } from "../../support/node";
import { refusal } from "../../support/pages";
import { withoutWriteId } from "../../support/scriptedFetch";
import type { Answer, ScriptedFetch } from "../../support/scriptedFetch";

const ROUTER = "/v1/router", APPROVE = "/v1/router/approve";
// The sample's commits: the head, the one approved, and the one it lists.
const HEAD = "9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d", APPROVED = "5c7dd70579944159c140abf02bf4e6a3dbaa33d7", LISTED = "2f9b1d6e4a8c0357e1b9d4f6a2c8e0b5d7f3a1c9";
// A head that a later read of the review gives.
const LATER = "4a5b6c7d8e9f0a1b2c3d4e5f60718293a4b5c6d7";
const STALE = "The review changed: look again.";

// A view that holds nothing: before the first read, and after a forgetting.
const NOTHING: ReviewView = { loaded: false, commits: [], files: [], head: null, approved: null, altered: false, approvable: null, line: null, approving: false };

// The page's clock as a case moves it, by hand: it starts at T0.
class HandClock {
  #time = T0;
  readonly now = (): number => this.#time;
  // Moves the time `ms` on.
  advance(ms: number): void {
    this.#time += ms;
  }
}

// hera's answer of `GET /v1/router`: the sample `router`, with `over` in its place where given.
function routerReply(over: Record<string, unknown> = {}): Answer {
  return { status: 200, json: { ...(JSON.parse(fixture("router")) as Record<string, unknown>), ...over } };
}

// The sample's review once its head has been approved: nothing is left to approve.
function approvedReply(): Answer {
  return routerReply({ approved: { commit: HEAD, approved_at: "2026-11-07T22:20:05.000Z", approved_by: "device:7c1e2b9a40d3" }, commits: [], files: [] });
}

// A review's model over a scripted gateway and the flow, as the session
// wires it: hera answers each read with the next of `gets` and each approval
// with the next of `posts`, and a call past the last scripted with 500 and no
// body of hera's. `faults` is what the model, and a record made with
// `fault`, handed on.
interface Fixture { f: ScriptedFetch; gets: Answer[]; posts: (Answer | Promise<Answer>)[]; model: ReviewModel; faults: unknown[]; fault: (error: unknown) => void }
async function reviewFixture(): Promise<Fixture> {
  const { f, flow } = await fleetFixture(), faults: unknown[] = [], gets: Answer[] = [], posts: (Answer | Promise<Answer>)[] = [];
  const past: Answer = { status: 500, text: "the case scripts no further answer" };
  f.on("GET", ROUTER, () => gets.shift() ?? past);
  f.on("POST", APPROVE, () => posts.shift() ?? past);
  const fault = (error: unknown): void => void faults.push(error);
  const model = new ReviewModel({ call: (endpoint) => flow.call(endpoint), offlineLine: () => OFFLINE_LINE, onFault: fault });
  return { f, gets, posts, model, faults, fault };
}

// A fixture whose model has read the sample: its head may be approved.
async function loaded(): Promise<Fixture> {
  const fx = await reviewFixture();
  fx.gets.push(routerReply());
  await fx.model.load();
  expect(fx.model.view.get().approvable).toBe(HEAD);
  return fx;
}

// Each request sent, as its method and its path.
function sent(f: ScriptedFetch): string[] {
  return f.requests.map((request) => request.method + " " + request.path);
}

// The bodies of the approvals sent, as text: what each says beside its own `write_id` (C3.1), which it must name.
function approvals(f: ScriptedFetch): string[] {
  return f.requests.filter((request) => request.path === APPROVE).map((request) => withoutWriteId(new TextDecoder().decode(request.body)));
}

describe("where the review stands (the design, section 8; the pre-flight's F2 and F9)", () => {
  it("theReviewIsInFrontOnHealthsRouteUnderItsOwnWordAlone", () => {
    expect(reviewInFront("health", { v: 1, view: "review" })).toBe(true);
    // Health itself, and Health under another screen's word.
    expect([reviewInFront("health", { v: 1 }), reviewInFront("health", { v: 1, view: "pane" }), reviewInFront("health", { v: 1, view: "session" })]).toEqual([false, false, false]);
    // The word on any other route names nothing: the review is pushed over Health alone.
    for (const route of ["stream", "item", "history", "fleet", "settings", "pair"] as const) expect(reviewInFront(route, { v: 1, view: "review" }), route).toBe(false);
  });
});

describe("the review is read while the page may show text (the design, 7.3; C1.6)", () => {
  it("aShownReviewIsReadAndAHiddenPagesIsNot", async () => {
    const fx = await reviewFixture();
    showReview(fx.model, false);
    await settle();
    expect([sent(fx.f), fx.model.view.get()]).toEqual([[], NOTHING]);
    fx.gets.push(routerReply());
    showReview(fx.model, true);
    await settle();
    expect(sent(fx.f)).toEqual(["GET " + ROUTER]);
    expect([fx.model.view.get().loaded, fx.model.view.get().approvable]).toEqual([true, HEAD]);
  });
});

describe("what the review's screen draws (S12.1; C3.2, C3.5)", () => {
  it("theSamplesReviewIsItsCommitsItsFilesAndApproveForItsHead", async () => {
    const { model } = await loaded();
    const view = model.view.get(), screen = reviewScreen(view, T0);
    expect([screen.title, screen.line, screen.approvable]).toEqual(["Router copy", null, "9e8d7c6"]);
    expect(screen.title).toBe(L.routerCopy);
    // A commit: its subject as hera sent it, git's short form, and the row's age, an hour and twenty minutes after it was made.
    expect(screen.commits).toEqual([{ commit: LISTED, subject: "fix(discord): route contextual prose questions into source discussions", short: "2f9b1d6",
      at: "2026-11-07T21:00:00.000Z", age: "1h" }]);
    // The files are the model's own, each diff the very string hera's answer spelt.
    expect(screen.files).toBe(view.files);
    expect(screen.files.map((file) => [file.path, file.diff_truncated, file.diff_altered])).toEqual([["director/command_judge.py", false, false], ["director/turn_reader.py", false, false]]);
    expect(screen.files[0]!.diff).toBe((JSON.parse(fixture("router")) as { files: { diff: string }[] }).files[0]!.diff);
    expect(screen.foot).toEqual({ type: "approve", waits: false });
  });

  it("aModelThatHoldsNothingDrawsTheTitleAndNothingElse", () => {
    expect(reviewScreen(NOTHING, T0)).toEqual({ title: "Router copy", line: null, approvable: null, commits: [], files: [], foot: null });
  });

  it("theFootIsApproveForTheHeadElseTheLineOfAnAlteredReviewElseWhyNothingCanBeApprovedHere", () => {
    const foot = (over: Partial<ReviewView>): unknown => reviewScreen({ ...NOTHING, loaded: true, head: HEAD, approved: APPROVED, ...over }, T0).foot;
    expect(foot({ approvable: HEAD })).toEqual({ type: "approve", waits: false });
    // While an approval is out Approve is drawn waiting.
    expect(foot({ approvable: HEAD, approving: true })).toEqual({ type: "approve", waits: true });
    // An altered review offers no Approve from a device (C3.5): hera's own line for it stands in Approve's place, before any approval is sent.
    expect(foot({ altered: true })).toEqual({ type: "altered", line: "Masked or invisible content in the diff: approve it at hera's terminal." });
    expect(foot({ altered: true })).toEqual({ type: "altered", line: L.reviewAltered });
    // Before the first approval, which no device makes: where it is made, with the command of the gateway's own notice of an unapproved copy. Until
    // 2026-12-04 the foot was empty there and at the approved head, a screen with no control and no word of why.
    // The command names the head he has just read, by its whole id as the review holds it (the gateway's README: `agent-inbox approve-router
    // <commit>`, approved by its id): what he approves at the terminal is what the review showed him, not whatever the head has become by then.
    expect(HEAD).toMatch(/^[0-9a-f]{40}$/);
    expect(foot({ approved: null })).toEqual({ type: "first", line: "No copy is approved yet. The first approval is made at hera's terminal: agent-inbox approve-router " + HEAD });
    expect(foot({ approved: null })).toEqual({ type: "first", line: L.reviewFirstApproval(HEAD) });
    // Where the review holds no head, the command stands without one, as the gateway's own notice of an unapproved copy has it.
    expect(foot({ approved: null, head: null })).toEqual({ type: "first", line: "No copy is approved yet. The first approval is made at hera's terminal: agent-inbox approve-router" });
    expect([L.reviewFirstApproval(null), L.reviewFirstApproval("9e8d7c6")]).toEqual(["No copy is approved yet. The first approval is made at hera's terminal: agent-inbox approve-router", "No copy is approved yet. The first approval is made at hera's terminal: agent-inbox approve-router 9e8d7c6"]);
    // At the approved head: that there is nothing to approve.
    expect(foot({ head: APPROVED })).toEqual({ type: "nothing", line: "Nothing to approve." });
    // An altered diff is said first, before a first approval too: its line is a warning, and names the terminal as well.
    expect(foot({ approved: null, altered: true })).toEqual({ type: "altered", line: L.reviewAltered });
    // A review that is not read yet, and one with no head, say nothing; nor does a head that differs and that the model does not offer.
    expect([foot({ loaded: false, approved: null }), foot({ loaded: false, head: APPROVED }), foot({ head: null }), foot({ loaded: false, head: null, approved: null }), foot({})])
      .toEqual([null, null, null, null, null]);
    // What is said on the screen is the head's first seven characters, and nothing while none is offered.
    const said = (over: Partial<ReviewView>): unknown => reviewScreen({ ...NOTHING, loaded: true, ...over }, T0).approvable;
    expect([said({ approvable: HEAD }), said({ altered: true }), said({})]).toEqual(["9e8d7c6", null, null]);
  });

  it("theModelsLineIsShownAsItStands", () => {
    expect(reviewScreen({ ...NOTHING, line: STALE }, T0).line).toBe(STALE);
    expect(reviewScreen({ ...NOTHING, line: OFFLINE_LINE }, T0).line).toBe(OFFLINE_LINE);
  });

  it("aCommitsAgeIsTheRowsShortAgeAtTheDrawingsNow", () => {
    const at = "2026-11-07T21:00:00.000Z", made = Date.parse(at);
    const age = (nowMs: number): unknown => reviewScreen({ ...NOTHING, loaded: true, commits: [{ commit: LISTED, subject: "s", at }] }, nowMs).commits[0]!.age;
    expect([age(made + 59_000), age(made + 11 * 60_000), age(made + 3 * 3_600_000), age(made + 2 * 86_400_000)]).toEqual(["now", "11m", "3h", "2d"]);
    // A commit made after the page's clock reads is no time old.
    expect(age(made - 60_000)).toBe("now");
    // The commits keep hera's order, newest first, each with its own short form.
    const two = reviewScreen({ ...NOTHING, loaded: true, commits: [{ commit: LISTED, subject: "one", at }, { commit: LATER, subject: "two", at }] }, T0).commits;
    expect(two.map((commit) => [commit.subject, commit.short, commit.commit])).toEqual([["one", "2f9b1d6", LISTED], ["two", "4a5b6c7", LATER]]);
  });
});

describe("the question before an approval (C3.5; the pre-flight's F12 and F13)", () => {
  it("approveAsksByTheHeadsFirstSevenAndItsActTakesNothingForASettleTime", async () => {
    const clock = new HandClock(), fx = await loaded(), opener = { name: "the Approve button" };
    const asked = new ApproveAsked<typeof opener>(fx.model, clock.now, fx.fault);
    expect([asked.drawn(false), asked.covers(), asked.waits(), asked.waitsFor(), asked.confirm()]).toEqual([null, false, false, null, false]);
    expect(asked.ask(opener)).toBe(true);
    // The question stands from the tap itself, in the lines' words, and its act waits.
    expect(asked.drawn(false)).toEqual({ head: HEAD, question: "Approve 9e8d7c6?", action: "Approve", waits: true, opener });
    expect([asked.drawn(false)!.question, asked.drawn(false)!.action]).toEqual([L.approveCommit(L.shortCommit(HEAD)), L.approve]);
    expect([asked.covers(), asked.waits(), asked.waitsFor(), asked.changes.get()]).toEqual([true, true, SETTLE_MS, 1]);
    // A press made in the wait approves nothing, and the question stands.
    expect(asked.confirm()).toBe(false);
    clock.advance(SETTLE_MS - 1);
    expect([asked.drawn(false)!.waits, asked.waitsFor(), asked.confirm()]).toEqual([true, 1, false]);
    await settle();
    expect([sent(fx.f), asked.covers()]).toEqual([["GET " + ROUTER], true]);
    clock.advance(1);
    expect([asked.drawn(false)!.waits, asked.waits(), asked.waitsFor()]).toEqual([false, false, null]);
  });

  it("confirmApprovesTheHeadAskedAboutOnceAndTheReviewIsReadAgain", async () => {
    const clock = new HandClock(), fx = await loaded(), asked = new ApproveAsked<object>(fx.model, clock.now, fx.fault);
    asked.ask(null);
    clock.advance(SETTLE_MS);
    fx.posts.push({ status: 200, json: { commit: HEAD, approved_at: "2026-11-07T22:20:05.000Z", audit_seq: 906 } });
    fx.gets.push(approvedReply());
    expect(asked.confirm()).toBe(true);
    // The question has closed in the press itself, and Approve waits from then: a second press finds nothing asked.
    expect([asked.drawn(false), asked.covers(), fx.model.view.get().approving]).toEqual([null, false, true]);
    expect(reviewScreen(fx.model.view.get(), clock.now()).foot).toEqual({ type: "approve", waits: true });
    expect(asked.confirm()).toBe(false);
    await settle();
    // One approval, of the head the question named, and then the review read again.
    expect(sent(fx.f)).toEqual(["GET " + ROUTER, "POST " + APPROVE, "GET " + ROUTER]);
    expect(approvals(fx.f)).toEqual([JSON.stringify({ commit: HEAD })]);
    const after = reviewScreen(fx.model.view.get(), clock.now());
    // The head is the approved one now: nothing to approve, said in Approve's place.
    expect([after.approvable, after.foot, after.line, fx.model.view.get().approved]).toEqual([null, { type: "nothing", line: "Nothing to approve." }, null, HEAD]);
    // With nothing offered nothing is asked.
    expect([asked.ask(null), asked.drawn(false)]).toEqual([false, null]);
    expect(fx.faults).toEqual([]);
  });

  it("whileAnApprovalIsOutNothingIsAskedAndNoSecondApprovalIsSent", async () => {
    const clock = new HandClock(), fx = await loaded(), asked = new ApproveAsked<object>(fx.model, clock.now, fx.fault);
    let give: (answer: Answer) => void = () => undefined;
    fx.posts.push(new Promise<Answer>((resolve) => {
      give = resolve;
    }));
    asked.ask(null);
    clock.advance(SETTLE_MS);
    expect(asked.confirm()).toBe(true);
    await settle();
    expect(fx.model.view.get().approving).toBe(true);
    // Approve is drawn waiting, and a press on it asks nothing.
    clock.advance(10 * SETTLE_MS);
    expect([asked.ask(null), asked.drawn(false), asked.confirm()]).toEqual([false, null, false]);
    // hera refuses: its line is shown as it stands, over the review read again, and Approve is offered for the head it now has.
    fx.gets.push(routerReply({ head: LATER }));
    give({ status: 409, json: refusal("review_changed", STALE) });
    await settle();
    expect(approvals(fx.f)).toHaveLength(1);
    const after = reviewScreen(fx.model.view.get(), clock.now());
    expect([after.line, after.approvable, after.foot]).toEqual([STALE, "4a5b6c7", { type: "approve", waits: false }]);
    expect(asked.ask(null)).toBe(true);
    expect(asked.drawn(false)!.question).toBe("Approve 4a5b6c7?");
  });

  it("cancelClosesTheQuestionAndSendsNothing", async () => {
    const clock = new HandClock(), fx = await loaded(), asked = new ApproveAsked<object>(fx.model, clock.now, fx.fault);
    expect(asked.cancel()).toBe(false);
    asked.ask(null);
    // Cancel never waits.
    expect(asked.cancel()).toBe(true);
    expect([asked.drawn(false), asked.covers(), asked.confirm(), asked.changes.get()]).toEqual([null, false, false, 2]);
    await settle();
    expect(sent(fx.f)).toEqual(["GET " + ROUTER]);
    // Asked again, the wait begins anew.
    clock.advance(10 * SETTLE_MS);
    asked.ask(null);
    expect([asked.drawn(false)!.waits, asked.waitsFor()]).toEqual([true, SETTLE_MS]);
  });

  it("aReviewThatNoLongerOffersTheHeadAskedAboutClosesTheQuestion", async () => {
    const clock = new HandClock(), fx = await loaded(), asked = new ApproveAsked<object>(fx.model, clock.now, fx.fault);
    asked.ask(null);
    clock.advance(SETTLE_MS);
    // A read that gives the same head leaves the question as it stands.
    fx.gets.push(routerReply());
    await fx.model.load();
    expect([asked.covers(), asked.drawn(false)!.head, asked.changes.get()]).toEqual([true, HEAD, 1]);
    // A read that gives another head: John was asked about a commit that is the head no longer, and the question goes with nothing sent.
    fx.gets.push(routerReply({ head: LATER }));
    await fx.model.load();
    expect([asked.covers(), asked.drawn(false), asked.confirm(), asked.changes.get()]).toEqual([false, null, false, 2]);
    // A purge forgets the review, and the question it asked.
    asked.ask(null);
    expect(asked.drawn(false)!.head).toBe(LATER);
    fx.model.forget();
    expect([asked.covers(), asked.drawn(false), asked.confirm()]).toEqual([false, null, false]);
    await settle();
    expect(approvals(fx.f)).toEqual([]);
  });

  it("underTheCoverTheQuestionIsLetGoForGood", async () => {
    const clock = new HandClock(), fx = await loaded(), asked = new ApproveAsked<object>(fx.model, clock.now, fx.fault);
    asked.ask(null);
    clock.advance(SETTLE_MS);
    // The drawing that covers the root draws none; and none stands again, unasked, when the page is shown.
    expect(asked.drawn(true)).toBeNull();
    expect([asked.drawn(false), asked.covers(), asked.confirm()]).toEqual([null, false, false]);
    await settle();
    expect(approvals(fx.f)).toEqual([]);
  });

  it("aScreenThatHasGoneAsksNothingAndHearsNoChangeOfTheReview", async () => {
    const clock = new HandClock(), fx = await loaded();
    // The listeners the record keeps on the model's view, which outlives every screen: counted through the view's own subscribe.
    let listening = 0;
    const view = fx.model.view, subscribe = view.subscribe.bind(view);
    view.subscribe = (listener) => {
      listening += 1;
      const end = subscribe(listener);
      return () => {
        listening -= 1;
        end();
      };
    };
    const asked = new ApproveAsked<object>(fx.model, clock.now, fx.fault);
    expect(listening).toBe(1);
    asked.ask(null);
    asked.gone();
    expect([asked.drawn(false), asked.covers(), asked.confirm(), asked.ask(null), listening]).toEqual([null, false, false, false, 0]);
    const changes = asked.changes.get();
    fx.model.forget();
    expect(asked.changes.get()).toBe(changes);
    await settle();
    expect(approvals(fx.f)).toEqual([]);
  });

  it("aListenerThatThrowsStopsNeitherTheQuestionNorTheModel", async () => {
    const clock = new HandClock(), fx = await loaded(), asked = new ApproveAsked<object>(fx.model, clock.now, fx.fault);
    const thrown = new Error("a listener of the question threw");
    asked.changes.subscribe(() => {
      throw thrown;
    });
    expect(asked.ask(null)).toBe(true);
    expect([asked.covers(), fx.faults]).toEqual([true, [thrown]]);
    // The forgetting goes on though the question's listener throws as it closes.
    fx.model.forget();
    expect([asked.covers(), fx.model.view.get(), fx.faults]).toEqual([false, NOTHING, [thrown, thrown]]);
  });
});
