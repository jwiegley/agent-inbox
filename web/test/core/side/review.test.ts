// The router review's model (S12.1; C3.2, C3.5): what hera lists of the
// conductor's repository since the copy of the router that John approved,
// the one commit this device may approve, and the approval. Groups of tests,
// each named for where its tests come from: a Swift file's tests translated,
// each under its Swift name, then the plan's own.
//
// Where the web test differs from the Swift's, each for a rule of the web's:
// - There is one review, the router's: the builds review is not carried over
//   (the web design, section 8), so the Swift's builds halves have no
//   counterpart, and its `diff` and `diffTruncated` of the model, which are
//   the builds', have none either. A file's own `diff_truncated` is read.
// - hera's answers are scripted, one for each call in its order, as the
//   Swift's transport queues them.
// - The call is the answer flow's (`call`), which alone reads what a failed
//   call means, where the Swift's model catches its client's errors.
// - The offline line is the connection's, handed in: the model has no line
//   of its own for a device that never synced.
// - A web device has one key, so every request is signed with `sig`, and
//   there is no Face ID to log.
// - A commit's time is the wire's own string.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7", and the brackets hera's sanitizer writes around a code point it
// removed are "\u27E8" and "\u27E9".
import { describe, expect, it } from "vitest";
import type { CallResult } from "../../../src/core/item/answerFlow";
import type { Endpoint } from "../../../src/core/net/endpoints";
import { ReviewModel } from "../../../src/core/side/review";
import type { ReviewView } from "../../../src/core/side/review";
import { parseJson } from "../../../src/core/wire/json";
import { decodeRouterReview } from "../../../src/core/wire/review";
import { settle } from "../../support/clock";
import { OFFLINE_LINE, fleetFixture } from "../../support/fleetFixture";
import { fixture } from "../../support/node";
import { refusal } from "../../support/pages";
import { withoutWriteId } from "../../support/scriptedFetch";
import type { Answer, ScriptedFetch, SentRequest } from "../../support/scriptedFetch";

const ROUTER = "/v1/router", APPROVE = "/v1/router/approve";
// The Swift's commits: the newest it lists, the one approved, the second it
// lists, and a head outside the reviewed paths, which no listed commit is.
const NEWEST = "2f9b1d6e4a8c0357e1b9d4f6a2c8e0b5d7f3a1c9", OLDER = "5c7dd70579944159c140abf02bf4e6a3dbaa33d7";
const SECOND = "4a5b6c7d8e9f0a1b2c3d4e5f60718293a4b5c6d7", OUTSIDE = "9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d";
const DEVICE_KEY = "7c1e2b9a40d3.sig";
// hera's lines for two refusals of an approval (C11.1), and for a request it found stale.
const STALE = "The review changed: look again.", ALREADY = "Already approved.";
const CLOCK_OFF = "Request refused: this device's clock is off by more than a minute.";
// The page a proxy answers with for a gateway it could not reach.
const PROXY_PAGE = "<html><body>502 Bad Gateway</body></html>";

// A model that holds nothing: before its first read, and after a forgetting.
const NOTHING: ReviewView = { loaded: false, commits: [], files: [], head: null, approved: null, altered: false, approvable: null, line: null,
  approving: false };

// The Swift's two listed commits, and its two files as the model keeps them: the second file's diff is cut or altered as a case says.
const LISTED = [
  { commit: NEWEST, subject: "fix(discord): route contextual prose questions into source discussions", at: "2026-11-07T21:00:00.000Z" },
  { commit: SECOND, subject: "feat(router): add a second binding", at: "2026-11-07T20:30:00.000Z" },
];
function listedFiles(truncated: boolean, altered: boolean): unknown[] {
  return [
    { path: "director/direct_threads.py", approved_sha256: "a".repeat(64), head_sha256: "b".repeat(64),
      diff: "--- a/director/direct_threads.py\n+++ b/director/direct_threads.py\n@@ -1 +1 @@\n-x = 1\n+x = 2\n", diff_truncated: false, diff_altered: false },
    { path: "director/discord_qna.py", approved_sha256: "c".repeat(64), head_sha256: "d".repeat(64), diff: "  kept as sent\t \n", diff_truncated: truncated,
      diff_altered: altered },
  ];
}

// hera's answer of `GET /v1/router`, the Swift's `routerReply`: the two
// files, the two commits unless `commits` is false, the head NEWEST and the
// approved commit OLDER unless given, null for none approved.
function routerReply(given: { truncated?: boolean; head?: string; approved?: string | null; altered?: boolean; commits?: boolean } = {}): Answer {
  const approved = given.approved === undefined ? OLDER : given.approved;
  return { status: 200, json: {
    approved: approved === null ? null : { commit: approved, approved_at: "2026-11-07T20:00:00.000Z", approved_by: "terminal" },
    head: given.head ?? NEWEST,
    commits: given.commits === false ? [] : LISTED,
    files: listedFiles(given.truncated ?? false, given.altered ?? false),
    drift: { files: false, stores: false },
  } };
}

// hera's 200 for an approval of `commit`, the Swift's `approvedReply`.
function approvedReply(commit: string): Answer {
  return { status: 200, json: { commit, approved_at: "2026-11-07T22:20:05.000Z", audit_seq: 906 } };
}

// hera's refusal of that status, code and line.
function refused(status: number, code: string, reason: string): Answer {
  return { status, json: refusal(code, reason) };
}

// No answer comes: the request fails as fetch's does.
const NO_ANSWER: Answer = { fail: true };

// An answer that comes when the case gives it.
interface Held { answer: Promise<Answer>; give(answer: Answer): void }
function held(): Held {
  let give: (answer: Answer) => void = () => undefined;
  const answer = new Promise<Answer>((resolve) => {
    give = resolve;
  });
  return { answer, give };
}

// hera's answers to the review's two calls, one for each in its order: `gets`
// to the reads of the review, `posts` to the approvals. A call past the last
// scripted is answered 500 with no body of hera's, and the cases hold the
// requests sent to their number.
interface Script { gets: (Answer | Promise<Answer>)[]; posts: (Answer | Promise<Answer>)[] }
function script(f: ScriptedFetch): Script {
  const s: Script = { gets: [], posts: [] };
  const next = (queue: (Answer | Promise<Answer>)[]) => (): Answer | Promise<Answer> => queue.shift() ?? { status: 500, text: "the case scripts no further answer" };
  f.on("GET", ROUTER, next(s.gets));
  f.on("POST", APPROVE, next(s.posts));
  return s;
}

// A review's model over the fleet's fixture: its scripted gateway and its
// flow, whose `call` is the model's, as the session wires it. `faults` is
// what the model handed its `onFault`.
interface ReviewFixture { f: ScriptedFetch; hera: Script; model: ReviewModel; faults: unknown[] }
async function reviewFixture(): Promise<ReviewFixture> {
  const { f, flow } = await fleetFixture(), faults: unknown[] = [];
  const model = new ReviewModel({ call: (endpoint) => flow.call(endpoint), offlineLine: () => OFFLINE_LINE, onFault: (error) => faults.push(error) });
  return { f, hera: script(f), model, faults };
}

// Each request sent, as its method and its path.
function sent(f: ScriptedFetch): string[] {
  return f.requests.map((request) => request.method + " " + request.path);
}

// The key a request was signed with, as its Signature-Input names it.
function keyId(request: SentRequest): string | null {
  return /keyid="([^"]+)"/.exec(request.headers["signature-input"] ?? "")?.[1] ?? null;
}

// A request's body as text; "" for none.
function bodyOf(request: SentRequest): string {
  return new TextDecoder().decode(request.body);
}

// The sample `router` as hera's JSON spells it.
const sample = (): Record<string, unknown> => parseJson(fixture("router")) as Record<string, unknown>;

describe("SideModelsContractTests.swift", () => {
  // Before the first load there is nothing: no commit, no file, no head,
  // nothing approved, altered or to approve, and no line.
  it("aReviewStartsEmpty", async () => {
    const { f, model } = await reviewFixture();
    const view = model.view.get();
    expect(view.commits.length === 0 && view.files.length === 0 && view.line === null).toBe(true);
    expect(view.head === null && view.approved === null && !view.altered && view.approvable === null).toBe(true);
    expect(view).toEqual(NOTHING);
    expect(f.requests).toEqual([]);
  });

  // The review lists the commits as hera gave them and the files with their
  // diffs, hashes and flags, all as sent. Nothing is cut at the model: each
  // file says whether its diff is.
  it("theRouterReviewListsCommitsAndFiles", async () => {
    const { f, hera, model } = await reviewFixture();
    hera.gets.push(routerReply({ truncated: true }));
    await model.load();
    const view = model.view.get();
    expect(view.commits).toEqual([
      { commit: NEWEST, subject: "fix(discord): route contextual prose questions into source discussions", at: "2026-11-07T21:00:00.000Z" },
      { commit: "4a5b6c7d8e9f0a1b2c3d4e5f60718293a4b5c6d7", subject: "feat(router): add a second binding", at: "2026-11-07T20:30:00.000Z" },
    ]);
    expect(view.files).toEqual([
      { path: "director/direct_threads.py", approved_sha256: "a".repeat(64), head_sha256: "b".repeat(64),
        diff: "--- a/director/direct_threads.py\n+++ b/director/direct_threads.py\n@@ -1 +1 @@\n-x = 1\n+x = 2\n", diff_truncated: false, diff_altered: false },
      { path: "director/discord_qna.py", approved_sha256: "c".repeat(64), head_sha256: "d".repeat(64), diff: "  kept as sent\t \n", diff_truncated: true,
        diff_altered: false },
    ]);
    expect(view.line).toBeNull();
    expect([view.head, view.approved, view.altered, view.approvable]).toEqual([NEWEST, OLDER, false, NEWEST]);
    expect([view.loaded, view.approving]).toEqual([true, false]);
    expect(sent(f)).toEqual(["GET /v1/router"]);
    expect(f.requests.every((request) => keyId(request) === DEVICE_KEY)).toBe(true);
    expect([f.requests[0]?.query, bodyOf(f.requests[0]!)]).toEqual(["", ""]);
  });

  // A load replaces what was listed; one that fails leaves it and shows the
  // reason, or the offline line; one that works takes the line away.
  it("aFailedLoadLeavesTheReviewAndShowsWhy", async () => {
    const { hera, model } = await reviewFixture();
    hera.gets.push(routerReply(), refused(401, "signature_stale", CLOCK_OFF), NO_ANSWER,
      { status: 200, json: { approved: null, head: null, commits: [], files: [], drift: { files: false, stores: false } } });
    await model.load();
    let view = model.view.get();
    expect([view.commits.length, view.files.length, view.line]).toEqual([2, 2, null]);
    await model.load();
    view = model.view.get();
    expect([view.commits.length, view.files.length, view.line]).toEqual([2, 2, CLOCK_OFF]);
    expect(view.approvable).toBe(NEWEST);
    await model.load();
    view = model.view.get();
    expect([view.commits.length, view.line]).toEqual([2, OFFLINE_LINE]);
    await model.load();
    view = model.view.get();
    expect([view.commits, view.files, view.line]).toEqual([[], [], null]);
    expect([view.head, view.approved, view.approvable]).toEqual([null, null, null]);
    expect(view).toEqual({ ...NOTHING, loaded: true });
  });

  // The device approves the review's head and nothing else (C3.5): a head
  // outside the reviewed paths, which no listed commit is, is the one
  // offered, and still is when the review lists no commit at all, since
  // approving it is what clears the review. Nothing is offered before the
  // first approval, which is the terminal's, nor once the head is the
  // approved commit.
  it("theHeadIsWhatThePhoneApprovesNotTheNewestListedCommit", async () => {
    const { f, hera, model } = await reviewFixture();
    hera.gets.push(routerReply({ head: OUTSIDE }), routerReply({ head: OUTSIDE, commits: false }), routerReply({ head: OUTSIDE, approved: null, commits: false }),
      routerReply({ head: OLDER, commits: false }));
    await model.load();
    expect([model.view.get().commits[0]?.commit, model.view.get().approvable]).toEqual([NEWEST, OUTSIDE]);
    await model.load();
    expect([model.view.get().commits, model.view.get().approvable]).toEqual([[], OUTSIDE]);
    await model.load();
    expect([model.view.get().approved, model.view.get().approvable]).toEqual([null, null]);
    await model.load();
    expect([model.view.get().head, model.view.get().approved, model.view.get().approvable]).toEqual([OLDER, OLDER, null]);
    // Nothing to approve: nothing is sent.
    expect(await model.approve(OLDER)).toBe(false);
    expect(sent(f)).toEqual(["GET /v1/router", "GET /v1/router", "GET /v1/router", "GET /v1/router"]);
  });

  // A file one side lacks, an optional copy file the head adds or drops,
  // comes with null for that side's hash (C3.2), and changes nothing of what
  // the device may approve: the review lists it with its diff as hera sent
  // it, the head is offered and its approval goes, as with any file; and
  // while such a file's diff is altered nothing is offered, as with any file.
  it("aFileOneSideLacksIsListedAndApprovedAsAnyOther", async () => {
    const reply = (altered: boolean): Answer => ({ status: 200, json: {
      approved: { commit: OLDER, approved_at: "2026-11-07T20:00:00.000Z", approved_by: "terminal" },
      head: NEWEST, commits: [],
      files: [
        { path: "director/command_judge.py", approved_sha256: null, head_sha256: "b".repeat(64),
          diff: "--- /dev/null\n+++ b/director/command_judge.py\n@@ -0,0 +1 @@\n+x = 1\n", diff_truncated: false, diff_altered: altered },
        { path: "director/turn_reader.py", approved_sha256: "c".repeat(64), head_sha256: null,
          diff: "--- a/director/turn_reader.py\n+++ /dev/null\n@@ -1 +0,0 @@\n-x = 1\n", diff_truncated: false, diff_altered: false }],
      drift: { files: false, stores: false },
    } });
    const { f, hera, model } = await reviewFixture();
    hera.gets.push(reply(false), reply(true));
    hera.posts.push(approvedReply(NEWEST));
    await model.load();
    expect(model.view.get().files).toEqual([
      { path: "director/command_judge.py", approved_sha256: null, head_sha256: "b".repeat(64),
        diff: "--- /dev/null\n+++ b/director/command_judge.py\n@@ -0,0 +1 @@\n+x = 1\n", diff_truncated: false, diff_altered: false },
      { path: "director/turn_reader.py", approved_sha256: "c".repeat(64), head_sha256: null,
        diff: "--- a/director/turn_reader.py\n+++ /dev/null\n@@ -1 +0,0 @@\n-x = 1\n", diff_truncated: false, diff_altered: false },
    ]);
    expect([model.view.get().line, model.view.get().altered, model.view.get().approvable]).toEqual([null, false, NEWEST]);
    expect(await model.approve(NEWEST)).toBe(true);
    expect(sent(f)).toEqual(["GET /v1/router", "POST /v1/router/approve", "GET /v1/router"]);
    // Read again with the added file's diff altered: nothing is offered, and nothing more is sent.
    const view = model.view.get();
    expect([view.files.length, view.altered, view.approvable, view.line]).toEqual([2, true, null, null]);
    expect(await model.approve(NEWEST)).toBe(false);
    expect(f.requests.length).toBe(3);
  });

  // While a diff of the review is altered, nothing is offered to approve,
  // whichever file's it is. Only hera's terminal approves it.
  it("anAlteredReviewOffersNothingToApprove", async () => {
    const { f, hera, model } = await reviewFixture();
    hera.gets.push(routerReply({ altered: true }));
    await model.load();
    const view = model.view.get();
    expect([view.altered, view.files.map((file) => file.diff_altered), view.approvable]).toEqual([true, [false, true], null]);
    expect(await model.approve(NEWEST)).toBe(false);
    expect(f.requests.length).toBe(1);
  });

  // The review goes to its own call and no other, and is read again after an approval.
  it("eachReviewReadsItsOwnCall", async () => {
    const { f, hera, model } = await reviewFixture();
    hera.gets.push(routerReply(), routerReply({ head: NEWEST, approved: NEWEST, commits: false }));
    hera.posts.push(approvedReply(NEWEST));
    await model.load();
    expect(await model.approve(NEWEST)).toBe(true);
    expect(f.requests.map((request) => request.path)).toEqual(["/v1/router", "/v1/router/approve", "/v1/router"]);
    expect([model.view.get().commits, model.view.get().approvable, model.view.get().line]).toEqual([[], null, null]);
  });

  // An approval is a POST with the head alone, signed with `sig` (C3.5); the
  // review is read again after it. Since W7's Task 8 (John's decision J54)
  // the approval's body names one key more than the Swift's, its own
  // `write_id` (C3.1), which this case holds it to and reads the rest beside.
  it("approvingSendsTheHeadSignedWithSigAndReadsTheReviewAgain", async () => {
    const { f, hera, model } = await reviewFixture();
    hera.gets.push(routerReply({ head: OUTSIDE }), routerReply({ head: OUTSIDE, approved: OUTSIDE, commits: false }));
    hera.posts.push(approvedReply(OUTSIDE));
    await model.load();
    expect(await model.approve(OUTSIDE)).toBe(true);
    expect(f.requests.map((request) => request.method)).toEqual(["GET", "POST", "GET"]);
    expect([bodyOf(f.requests[0]!), withoutWriteId(bodyOf(f.requests[1]!)), bodyOf(f.requests[2]!)])
      .toEqual(["", '{"commit":"9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d"}', ""]);
    expect(f.requests.map(keyId)).toEqual([DEVICE_KEY, DEVICE_KEY, DEVICE_KEY]);
    const view = model.view.get();
    expect([view.commits, view.approved, view.approvable, view.line]).toEqual([[], OUTSIDE, null, null]);
  });

  // The head John confirmed goes only while it is still the one to approve:
  // a review read again meanwhile with a new head sends nothing, so that
  // John never approves a commit he was not asked about.
  it("onlyTheConfirmedHeadGoes", async () => {
    const { f, hera, model } = await reviewFixture();
    hera.gets.push(routerReply({ head: OUTSIDE }));
    await model.load();
    expect(await model.approve(NEWEST)).toBe(false);
    expect([f.requests.length, model.view.get().approvable]).toEqual([1, OUTSIDE]);
  });

  // A refusal of an approval shows hera's reason as it stands and says no,
  // and the review is read again at once, so that a stale review offers its
  // new head; an approval that works takes the line away.
  it("aRefusedApprovalShowsWhyAndReadsTheReviewAgain", async () => {
    const { f, hera, model } = await reviewFixture();
    hera.gets.push(routerReply(), routerReply({ head: OUTSIDE }), routerReply({ head: OUTSIDE, altered: true }));
    hera.posts.push(refused(409, "review_stale", "The review changed: look again."),
      refused(422, "review_altered", "Masked or invisible content in the diff: approve it at hera's terminal."));
    await model.load();
    expect([await model.approve(NEWEST), model.view.get().line]).toEqual([false, "The review changed: look again."]);
    expect(model.view.get().approvable).toBe(OUTSIDE);
    expect([await model.approve(OUTSIDE), model.view.get().line]).toEqual([false, "Masked or invisible content in the diff: approve it at hera's terminal."]);
    expect([model.view.get().altered, model.view.get().approvable]).toEqual([true, null]);
    hera.gets.push(routerReply());
    await model.load();
    hera.posts.push(refused(409, "already_approved", "Already approved."));
    hera.gets.push(routerReply());
    expect([await model.approve(NEWEST), model.view.get().line]).toEqual([false, "Already approved."]);
    // No answer, to the approval or to the read after it: the offline line, and the review as it was.
    hera.posts.push(NO_ANSWER);
    hera.gets.push(NO_ANSWER);
    expect([await model.approve(NEWEST), model.view.get().line, model.view.get().commits.length]).toEqual([false, OFFLINE_LINE, 2]);
    hera.posts.push(approvedReply(NEWEST));
    hera.gets.push(routerReply({ approved: NEWEST, commits: false }));
    expect([await model.approve(NEWEST), model.view.get().line, model.view.get().approvable]).toEqual([true, null, null]);
    expect(sent(f).filter((request) => request.startsWith("POST")).length).toBe(5);
    expect(sent(f).length).toBe(12);
  });

  // An approval hera took, whose 2xx body cannot be read, was taken all the
  // same: it says yes and shows no line, the line of an approval before it
  // gone. Only a body that cannot be read after a 2xx counts so: a refusal
  // still says no. The Swift's second such body is its builds review's, and
  // stands here as the router's.
  it("anApprovalHeraTookWithABodyThatCannotBeReadSaysYes", async () => {
    const { f, hera, model } = await reviewFixture();
    hera.gets.push(routerReply(), routerReply(), routerReply(), routerReply());
    hera.posts.push(refused(409, "already_approved", ALREADY), { status: 200, text: "not json" }, { status: 200, json: { commit: 7 } });
    await model.load();
    expect([await model.approve(NEWEST), model.view.get().line]).toEqual([false, ALREADY]);
    expect([await model.approve(NEWEST), model.view.get().line]).toEqual([true, null]);
    expect([await model.approve(NEWEST), model.view.get().line]).toEqual([true, null]);
    expect(sent(f)).toEqual(["GET /v1/router", "POST /v1/router/approve", "GET /v1/router", "POST /v1/router/approve", "GET /v1/router",
      "POST /v1/router/approve", "GET /v1/router"]);
  });
});

describe("the plan's own cases", () => {
  // A diff is text (P1, S12.1): the model keeps it as `JSON.parse` gave it,
  // markup, a link and the sanitizer's own brackets among it, and nothing
  // here reads it as anything else.
  it("aDiffIsKeptByteForByteAsHeraSentIt", async () => {
    const { hera, model } = await reviewFixture();
    const hostile = '+<img src=x onerror="alert(1)">\n+[x](javascript:alert(1))\n+\u27E8U+202E\u27E9';
    hera.gets.push({ status: 200, json: { ...JSON.parse(fixture("router")), files: [{ path: "a.py", approved_sha256: null,
      head_sha256: "ab".repeat(32), diff: hostile, diff_truncated: false, diff_altered: false }] } });
    await model.load();
    expect(model.view.get().files[0]!.diff).toBe(hostile);
  });

  // The review's half of `SideModelsTests.conductorsAndReviews`, whose name
  // stands once, with its Conductors' half, in test/core/wire/fleet.test.ts.
  // The Swift reads its fake gateway's review, which is the sample `router`:
  // it lists a commit, its head is one it does not list, and the approval of
  // that head is taken.
  it("theSamplesReviewOffersItsHeadAndTheApprovalIsTaken", async () => {
    const { f, hera, model } = await reviewFixture();
    hera.gets.push({ status: 200, json: sample() }, { status: 200, json: { ...sample(), approved: { commit: OUTSIDE, approved_at: "2026-11-07T22:20:05.000Z",
      approved_by: "device:7c1e2b9a40d3" }, commits: [], files: [] } });
    hera.posts.push(approvedReply(OUTSIDE));
    await model.load();
    const view = model.view.get();
    expect(view.commits.map((commit) => commit.subject)).toEqual(["fix(discord): route contextual prose questions into source discussions"]);
    expect(view.files.map((file) => file.path)).toEqual(["director/command_judge.py", "director/turn_reader.py"]);
    expect([view.head, view.approved, view.approvable, view.commits[0]?.commit]).toEqual([OUTSIDE, OLDER, OUTSIDE, NEWEST]);
    expect(await model.approve(OUTSIDE)).toBe(true);
    expect(withoutWriteId(bodyOf(f.requests[1]!))).toBe('{"commit":"' + OUTSIDE + '"}');
    expect(model.view.get()).toEqual({ loaded: true, commits: [], files: [], head: OUTSIDE, approved: OUTSIDE, altered: false, approvable: null, line: null,
      approving: false });
  });

  // What is offered is the head while there is a head, an approved commit,
  // the two differ and no file's diff is altered; and `loaded` says that
  // hera's review was read, whatever a later read came to.
  it("theViewSaysWhatWasReadAndWhatMayBeApproved", async () => {
    const { hera, model } = await reviewFixture();
    hera.gets.push(refused(401, "signature_stale", CLOCK_OFF), routerReply({ head: OUTSIDE }), NO_ANSWER);
    await model.load();
    // A first read that failed: the line, and nothing read.
    expect(model.view.get()).toEqual({ ...NOTHING, line: CLOCK_OFF });
    await model.load();
    expect(model.view.get()).toEqual({ loaded: true, commits: LISTED, files: listedFiles(false, false), head: OUTSIDE, approved: OLDER, altered: false,
      approvable: OUTSIDE, line: null, approving: false });
    await model.load();
    expect([model.view.get().loaded, model.view.get().approvable, model.view.get().line]).toEqual([true, OUTSIDE, OFFLINE_LINE]);
  });

  // What a failed call means is the flow's reading. An answer something
  // between the page and hera composed, a proxy's 502 or its 403, is no word
  // of hera's, and a 200 that is no review cannot be read: each shows the
  // connection's line, never the page's own for a refusal, and what was
  // loaded stays. So does an approval a proxy answered: it says no, and the
  // review is read again.
  it("aProxysAnswerShowsTheOfflineLine", async () => {
    const { f, hera, model } = await reviewFixture();
    hera.gets.push(routerReply(), { status: 502, text: PROXY_PAGE }, routerReply(), { status: 403, text: PROXY_PAGE }, routerReply(),
      { status: 200, json: { head: 7 } }, routerReply());
    await model.load();
    for (let read = 0; read < 3; read += 1) {
      await model.load();
      expect([model.view.get().line, model.view.get().commits.length, model.view.get().approvable], String(read)).toEqual([OFFLINE_LINE, 2, NEWEST]);
      await model.load();
      expect(model.view.get().line, String(read)).toBeNull();
    }
    hera.posts.push({ status: 502, text: PROXY_PAGE }, { status: 403, text: PROXY_PAGE });
    hera.gets.push(routerReply(), routerReply());
    expect([await model.approve(NEWEST), model.view.get().line, model.view.get().approvable]).toEqual([false, OFFLINE_LINE, NEWEST]);
    expect([await model.approve(NEWEST), model.view.get().line]).toEqual([false, OFFLINE_LINE]);
    expect(sent(f).slice(-4)).toEqual(["POST /v1/router/approve", "GET /v1/router", "POST /v1/router/approve", "GET /v1/router"]);
    expect(JSON.stringify(model.view.get())).not.toContain("502");
  });

  // A call that was never sent, and one whose pairing ended, keep nothing,
  // show no line and begin no further read: the view is the one it was, and
  // an approval so answered says no and reads no review after it.
  it("aCallNeverSentOrDroppedChangesNothingAndReadsNothingMore", async () => {
    const review = decodeRouterReview(parseJson(fixture("router")));
    const asked: string[] = [];
    const answers: CallResult<unknown>[] = [{ type: "accepted", value: review }];
    const model = new ReviewModel({
      call: <R>(endpoint: () => Endpoint<R>): Promise<CallResult<R>> => {
        const built = endpoint();
        asked.push(built.method + " " + built.path);
        const answer = answers.shift();
        if (answer === undefined) throw new Error("the case scripts no further answer");
        return Promise.resolve(answer as CallResult<R>);
      },
      offlineLine: () => OFFLINE_LINE,
    });
    await model.load();
    const loaded = model.view.get();
    expect([loaded.loaded, loaded.approvable]).toEqual([true, OUTSIDE]);
    const sets: ReviewView[] = [];
    model.view.subscribe((view) => sets.push(view));
    answers.push({ type: "unsent" }, { type: "dropped" });
    await model.load();
    await model.load();
    expect(model.view.get()).toBe(loaded);
    expect(sets).toEqual([]);
    for (const answer of [{ type: "unsent" }, { type: "unsent", cause: "journal" }, { type: "dropped" }] as const) {
      answers.push(answer);
      expect(await model.approve(OUTSIDE), JSON.stringify(answer)).toBe(false);
      expect(model.view.get(), JSON.stringify(answer)).toEqual(loaded);
    }
    // Each approval was asked, and no read followed any of them.
    expect(asked).toEqual(["GET /v1/router", "GET /v1/router", "GET /v1/router", "POST /v1/router/approve", "POST /v1/router/approve", "POST /v1/router/approve"]);
    // The view said the approval was out, and then that it was not: nothing else of it changed.
    expect(sets.map((view) => view.approving)).toEqual([true, false, true, false, true, false]);
    expect(sets.every((view) => view.line === null && view.approvable === OUTSIDE)).toBe(true);
  });

  // Approve's wait (the stillness of a control that starts a write): while
  // an approval is out, its call or the read after it, the view says so, and
  // a second approval sends nothing.
  it("aSecondApprovalWhileOneIsOutSendsNothing", async () => {
    const { f, hera, model } = await reviewFixture();
    const post = held(), read = held();
    hera.gets.push(routerReply(), read.answer);
    hera.posts.push(post.answer);
    await model.load();
    expect(model.view.get().approving).toBe(false);
    const first = model.approve(NEWEST);
    await settle();
    expect([model.view.get().approving, model.view.get().approvable]).toEqual([true, NEWEST]);
    expect(await model.approve(NEWEST)).toBe(false);
    expect(sent(f)).toEqual(["GET /v1/router", "POST /v1/router/approve"]);
    post.give(approvedReply(NEWEST));
    await settle();
    // hera took it, and the review is being read again: the wait lasts until that read has ended.
    expect(sent(f)).toEqual(["GET /v1/router", "POST /v1/router/approve", "GET /v1/router"]);
    expect(model.view.get().approving).toBe(true);
    expect(await model.approve(NEWEST)).toBe(false);
    read.give(routerReply({ head: OUTSIDE, approved: NEWEST }));
    expect(await first).toBe(true);
    expect([model.view.get().approving, model.view.get().approved, model.view.get().approvable]).toEqual([false, NEWEST, OUTSIDE]);
    expect(f.requests.length).toBe(3);
    // The next head is approved as the first was.
    hera.posts.push(approvedReply(OUTSIDE));
    hera.gets.push(routerReply({ head: OUTSIDE, approved: OUTSIDE, commits: false }));
    expect(await model.approve(OUTSIDE)).toBe(true);
    expect(model.view.get().approving).toBe(false);
  });

  // The view is set whole, once for each change: once by a load, and by an
  // approval once when it goes out and once when the read after it has
  // ended, the refusal's line and the review read again together.
  it("theViewIsSetOnceForEachChange", async () => {
    const { hera, model } = await reviewFixture();
    const sets: ReviewView[] = [];
    model.view.subscribe((view) => sets.push(view));
    hera.gets.push(routerReply(), routerReply({ head: OUTSIDE }));
    hera.posts.push(refused(409, "review_stale", STALE));
    await model.load();
    expect(sets.length).toBe(1);
    expect(await model.approve(NEWEST)).toBe(false);
    expect(sets.slice(1).map((view) => [view.approving, view.head, view.line])).toEqual([[true, NEWEST, null], [false, OUTSIDE, STALE]]);
    // A view that was read stays what it was.
    expect([sets[0]?.head, sets[0]?.approving, sets[0]?.line]).toEqual([NEWEST, false, null]);
  });

  // Everything hera served goes at a forgetting, the line too, and a reply
  // that arrives after it is kept of nothing: of a read, and of an approval,
  // which then begins no read and still says whether hera took it.
  it("forgettingDropsTheReviewAndALateReplyIsKeptOfNothing", async () => {
    const { f, hera, model } = await reviewFixture();
    hera.gets.push(routerReply(), refused(401, "signature_stale", CLOCK_OFF));
    await model.load();
    await model.load();
    expect([model.view.get().loaded, model.view.get().line]).toEqual([true, CLOCK_OFF]);
    model.forget();
    expect(model.view.get()).toEqual(NOTHING);
    // A read on its way at the forgetting.
    const read = held();
    hera.gets.push(read.answer);
    const loading = model.load();
    await settle();
    model.forget();
    read.give(routerReply());
    await loading;
    expect(model.view.get()).toEqual(NOTHING);
    // An approval on its way at the forgetting.
    const post = held();
    hera.gets.push(routerReply());
    hera.posts.push(post.answer);
    await model.load();
    const approving = model.approve(NEWEST);
    await settle();
    expect(model.view.get().approving).toBe(true);
    model.forget();
    expect(model.view.get()).toEqual(NOTHING);
    const before = f.requests.length;
    post.give(approvedReply(NEWEST));
    expect(await approving).toBe(true);
    expect([f.requests.length, model.view.get()]).toEqual([before, NOTHING]);
    // The model reads again when it is asked to, and approves again.
    hera.gets.push(routerReply({ head: OUTSIDE }), routerReply({ head: OUTSIDE, approved: OUTSIDE, commits: false }));
    hera.posts.push(approvedReply(OUTSIDE));
    await model.load();
    expect([model.view.get().loaded, model.view.get().approvable, model.view.get().approving]).toEqual([true, OUTSIDE, false]);
    expect(await model.approve(OUTSIDE)).toBe(true);
  });

  // A refusal that arrives after a forgetting shows no line either.
  it("aRefusalThatArrivesAfterAForgettingShowsNoLine", async () => {
    const { hera, model } = await reviewFixture();
    const read = held(), post = held();
    hera.gets.push(routerReply(), read.answer);
    hera.posts.push(post.answer);
    await model.load();
    const loading = model.load();
    await settle();
    const approving = model.approve(NEWEST);
    await settle();
    model.forget();
    read.give(refused(401, "signature_stale", CLOCK_OFF));
    post.give(refused(409, "already_approved", ALREADY));
    await loading;
    expect(await approving).toBe(false);
    expect(model.view.get()).toEqual(NOTHING);
  });

  // Of two reads, the reply of the one asked first changes nothing once the
  // other's has been taken: the review shown is never an older one than was
  // shown before.
  it("aReplyOfAnEarlierReadNeverReplacesALaterOnes", async () => {
    const { hera, model } = await reviewFixture();
    const earlier = held(), later = held();
    hera.gets.push(earlier.answer, later.answer);
    const first = model.load();
    await settle();
    const second = model.load();
    await settle();
    later.give(routerReply({ head: OUTSIDE }));
    await second;
    expect(model.view.get().head).toBe(OUTSIDE);
    earlier.give(routerReply({ head: NEWEST }));
    await first;
    expect([model.view.get().head, model.view.get().approvable]).toEqual([OUTSIDE, OUTSIDE]);
    // An earlier read that failed late takes nothing away either.
    const failing = held(), working = held();
    hera.gets.push(failing.answer, working.answer);
    const third = model.load();
    await settle();
    const fourth = model.load();
    await settle();
    working.give(routerReply({ head: OUTSIDE }));
    await fourth;
    failing.give(NO_ANSWER);
    await third;
    expect(model.view.get().line).toBeNull();
  });

  // A listener of the view that throws stops nothing: the read is kept, the
  // approval says what hera did, the forgetting forgets, and each throw is
  // handed to `onFault`. An `onFault` that throws in its turn stops nothing
  // either.
  it("aListenerThatThrowsStopsNothing", async () => {
    const { hera, model, faults } = await reviewFixture();
    const thrown = new Error("a listener threw");
    model.view.subscribe(() => {
      throw thrown;
    });
    hera.gets.push(routerReply(), routerReply({ approved: NEWEST, commits: false }));
    hera.posts.push(approvedReply(NEWEST));
    await model.load();
    expect([model.view.get().approvable, faults]).toEqual([NEWEST, [thrown]]);
    expect(await model.approve(NEWEST)).toBe(true);
    expect([model.view.get().approved, model.view.get().approving, faults.length]).toEqual([NEWEST, false, 3]);
    expect(() => model.forget()).not.toThrow();
    expect([model.view.get(), faults.length]).toEqual([NOTHING, 4]);
    const { f, flow } = await fleetFixture();
    const loud = new ReviewModel({ call: (endpoint) => flow.call(endpoint), offlineLine: () => OFFLINE_LINE, onFault: () => {
      throw new Error("onFault threw");
    } });
    script(f).gets.push(routerReply());
    loud.view.subscribe(() => {
      throw thrown;
    });
    await loud.load();
    expect(loud.view.get().approvable).toBe(NEWEST);
    expect(() => loud.forget()).not.toThrow();
    expect(loud.view.get()).toEqual(NOTHING);
  });
});
