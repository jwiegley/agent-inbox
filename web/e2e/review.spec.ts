// The router review end to end (S12.1; C3.2, C3.5; the design, section 8),
// against the fixture fleet, in both engines: the review as hera serves it,
// pushed over Health by Health's own button; a diff as the one text node of
// its `pre`, whatever markup or Markdown it spells (P1); the approval, which
// names the review's head by its short form, asks first, and is sent only
// after the answer; a hurried second press on the question that Approve
// opens, which approves nothing (W7's Task 40); and a review with an altered
// diff, which offers no approval.
//
// The first test reads hera's own review, which is the conductor
// repository's commits and diffs as they stand on the day: it holds the
// screen to the number of what hera served, and reads no commit, no file's
// name and no diff. The other four draw the wire sample `router`, by
// interception of the review's one read (`alter`): its head is a commit that
// no repository holds, so hera refuses its approval, `unknown_commit`, and
// the approved router copy of the run stays what the setup approved (the
// pre-flight ruling F21: an approval that hera accepts changes the copy for
// the rest of a run). An approval that hera accepts is
// zzzz-review-approve.spec.ts's, of a commit that the fixture fleet makes
// for it (`dev-fleet review`), in the last project alone and behind every
// other file that blocks the service worker; the unit tests hold it in core.
//
// What the file types and leaves, in a project: no typed operation; two
// approvals sent and refused, one of them by a device of the double press's
// own, each of which hera records as refused; the approved copy, the fleet
// and the worker's profile as it found them.
import type { Locator, Page } from "@playwright/test";
import { fixture } from "../test/support/node";
import { expect, pairIn, takeLines, test } from "./fixtures";
import { openHealth } from "./support/appPage";
import { objectOf } from "./support/digest";
import { readEnv } from "./support/env";
import { uniqueName } from "./support/gateway";
import { ACT_WAIT_MS, alter, FRAMES_MS, letPass, member, middleOf, openStream, SETTLE_MS, stopClock, watch, WRITE_ID, WRITE_WAIT_MS } from "./support/page";
import type { Watched } from "./support/page";

// The review's one read, and its approval.
const REVIEW_READ = "**/v1/router";
const REVIEW_PATH = "/v1/router";
const APPROVE_PATH = "/v1/router/approve";
// The head of the sample `router`, and git's short form of it, by which the approval is asked for.
const HEAD = "9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d";
const SHORT = "9e8d7c6";
// The client's question and the name of its act (C3.5), and its line in Approve's place (C11.1 `review_altered`).
const QUESTION = "Approve " + SHORT + "?";
const APPROVE = "Approve";
const ALTERED = "Masked or invisible content in the diff: approve it at hera's terminal.";
// hera's line for a commit that is none since the approved one (C11.1 `unknown_commit`), and the browser's own line in the console for its 422.
const UNKNOWN_COMMIT = "Unknown commit.";
const UNPROCESSABLE_LINE = "Failed to load resource: the server responded with a status of 422 (Unprocessable Content)";
// A diff that spells an element with a handler, and a link as Markdown writes one: shown, each is text.
const HOSTILE_DIFF = "+<img src=x onerror=\"document.title='x'\">\n+[the fixture link](https://example.invalid/review)\n";
// How long the test looks for a request that must not have gone, and for an effect that must not come.
const NOTHING_SENT_MS = 2_000;
// The page's title on every screen but a Positron item's: the word, with hera's count once there is one to show.
// The count stands first since J224 (2026-12-14); until then the title read `Inbox (n)`.
const TITLE = /^(?:\(\d+\) )?Inbox$/;
// How long hera has to answer the review's read, which runs git.
const REVIEW_WAIT_MS = 30_000;
// How long after a press a hurried second one follows it, by the page's clock: inside the settle time of what the
// first press opened (SETTLE_MS), and long enough for the page to have drawn it.
const DOUBLE_PRESS_MS = 150;
// The double press's test pairs a device of its own.
const OWN_DEVICE_MS = 180_000;

// The sample `router`, with `change` made to its file at `index`.
function sampleWith(index: number, change: Record<string, unknown>): Record<string, unknown> {
  const sample = objectOf(JSON.parse(fixture("router")));
  const files: unknown = sample["files"];
  if (!Array.isArray(files)) throw new Error("the sample router lists no files");
  return { ...sample, files: files.map((file: unknown, at) => (at === index ? { ...objectOf(file), ...change } : file)) };
}

// From now on the review that `page` reads is `review`, in the place of hera's own answer.
async function serveReview(page: Page, review: Record<string, unknown>): Promise<void> {
  await alter(page, REVIEW_READ, () => review);
}

// The review, opened as John opens it, from the stream: Health by its entry of the navigation, then Health's own
// button; it is awaited until hera has answered its read. The answers to that read so far.
async function openReview(page: Page, seen: Watched): Promise<{ status: number; json: unknown }[]> {
  await openStream(page);
  await openHealth(page);
  await page.getByTestId("review-open").click();
  await expect(page.getByTestId("review")).toBeVisible();
  await expect.poll(() => seen.responses("GET", REVIEW_PATH).length, { message: "hera answered the review's read", timeout: REVIEW_WAIT_MS }).toBeGreaterThan(0);
  return seen.responses("GET", REVIEW_PATH);
}

// The approvals that the context sent so far, each as its path.
function approvals(seen: Watched): string[] {
  return seen.paths("POST").filter((path) => path === APPROVE_PATH);
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("theReviewReadsAsHeraServesIt", async ({ page, profile }) => {
  const seen = watch(profile.context);
  const [served] = (await openReview(page, seen)).slice(-1);
  // hera answers the read with the review: a refusal here means that git could not read the repository, and is the run's to report.
  expect(served?.status, "hera's answer to GET /v1/router").toBe(200);
  const commits: unknown = member(served?.json, "commits"), files: unknown = member(served?.json, "files");
  if (!Array.isArray(commits) || !Array.isArray(files)) throw new Error("hera's review lists no commits or no files");
  // As many commits and files as hera served, and no line of a read that failed.
  await expect(page.getByTestId("review-commit")).toHaveCount(commits.length, { timeout: ACT_WAIT_MS });
  await expect(page.getByTestId("review-file")).toHaveCount(files.length);
  await expect(page.getByTestId("review-line")).toHaveCount(0);
  // It stands over Health, at Health's own path, and its way back shows Health again.
  expect(new URL(page.url()).pathname).toBe("/health");
  await page.getByTestId("review-back").click();
  await expect(page.getByTestId("review")).toHaveCount(0);
  await expect(page.getByTestId("health")).toBeVisible();
});

test("eachDiffIsOneTextNode", async ({ page, profile, guard }) => {
  const seen = watch(profile.context);
  await serveReview(page, sampleWith(0, { diff: HOSTILE_DIFF }));
  await openReview(page, seen);
  const diff = page.getByTestId("review-diff").first();
  await expect(diff).toBeVisible({ timeout: ACT_WAIT_MS });
  await expect(page).toHaveTitle(TITLE);

  // The `pre` holds the string as hera's answer spelt it, as one text node, and no element.
  const TEXT_NODE = 3;
  expect(await diff.evaluate((pre) => ({ text: pre.textContent, elements: pre.childElementCount, nodes: pre.childNodes.length, kind: pre.firstChild?.nodeType ?? null })))
    .toEqual({ text: HOSTILE_DIFF, elements: 0, nodes: 1, kind: TEXT_NODE });
  await expect(page.getByTestId("review-file").locator("img, a")).toHaveCount(0);
  // Nothing that it spells ran or was asked for: the title is the app's own still, and the guard holds nothing.
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(await page.title(), "the page's title, which the diff's handler would have set").toMatch(TITLE);
  expect({ ...guard }).toEqual({ violations: [], foreign: [], errors: [], console: [] });
});

test("approveNamesTheHeadAndSendsItOnlyAfterTheAnswer", async ({ page, profile, guard }) => {
  const seen = watch(profile.context);
  await serveReview(page, sampleWith(0, {}));
  await openReview(page, seen);
  const review = page.getByTestId("review"), approve = page.getByTestId("review-approve");
  const asked = page.getByTestId("review-confirm-question"), confirm = page.getByTestId("confirm-approve");
  // The review offers its head, and no other commit.
  await expect(review).toHaveAttribute("data-approvable", SHORT);
  await expect(approve).toHaveText(APPROVE);

  // Approve asks first, by the head's short form, and Cancel sends nothing.
  await approve.click();
  await expect(asked).toHaveText(QUESTION);
  await expect(confirm).toHaveText(APPROVE);
  await page.getByTestId("confirm-cancel").click();
  await expect(asked).toHaveCount(0);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(approvals(seen), "Cancel approved nothing").toEqual([]);

  // Confirmed, the approval is sent once, for the head whole; hera, which knows no such commit, refuses it, and the review shows her line.
  await approve.click();
  await expect(asked).toHaveText(QUESTION);
  await confirm.click();
  await expect.poll(() => seen.responses("POST", APPROVE_PATH), { timeout: WRITE_WAIT_MS })
    .toEqual([{ status: 422, json: expect.objectContaining({ error: expect.objectContaining({ code: "unknown_commit", reason: UNKNOWN_COMMIT }) }) }]);
  expect(seen.bodies("POST", APPROVE_PATH)).toEqual([{ commit: HEAD, write_id: expect.stringMatching(WRITE_ID) }]);
  await expect(page.getByTestId("review-line")).toHaveText(UNKNOWN_COMMIT);
  await expect(asked).toHaveCount(0);
  expect(approvals(seen)).toEqual([APPROVE_PATH]);
  // After the attempt the review was read again (C3.5), and still offers its head.
  await expect.poll(() => seen.responses("GET", REVIEW_PATH).length, { timeout: REVIEW_WAIT_MS }).toBeGreaterThan(1);
  await expect(approve).toBeEnabled();
  // hera's 422 is the test's own doing.
  await expect.poll(() => guard.console, "the browser's line for hera's 422").toContain(UNPROCESSABLE_LINE);
  expect(takeLines(guard, UNPROCESSABLE_LINE)).toBe(1);
});

// A double press on Approve (W7's Task 40; what W5's fix wave parked for a browser: the settle time of the question
// before an approval, ApproveAsked of src/core/health/reviewScreen.ts over the one record of src/core/app/asked.ts,
// proved in Vitest alone until now). The question opens in John's press, and its act, which approves, comes to
// stand under a hand that pressed a moment before. On a device of the test's own, whose clock is the test's, with
// the sample's head offered: under the page's stopped clock Approve is pressed, and 150 ms of that clock later,
// inside the question's wait, the question's act is pressed where it stands: nothing is sent, the question stands,
// and its act is drawn waiting; so too a millisecond short of the wait's end. Once the wait has had its time one
// press there sends the approval, once, which hera, which knows no such commit, refuses once. A finger's tap in
// the phone projects and a mouse's click in the desktop ones.
test("aDoublePressOnApproveSendsOne", async ({ fresh, guard }, info) => {
  test.setTimeout(OWN_DEVICE_MS);
  const touch = info.project.name.endsWith("-phone");
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("review"));
  await serveReview(page, sampleWith(0, {}));
  await openReview(page, seen);
  const approve = page.getByTestId("review-approve");
  const asked = page.getByTestId("review-confirm-question"), confirm = page.getByTestId("confirm-approve");
  await expect(page.getByTestId("review")).toHaveAttribute("data-approvable", SHORT);
  await expect(approve).toBeEnabled();
  // A press at the middle of `control`, brought into view first, whatever state it is drawn in: a finger's on a phone, a mouse's click elsewhere.
  const pressAt = async (control: Locator): Promise<void> => {
    await control.scrollIntoViewIfNeeded();
    const at = await middleOf(control);
    if (touch) await page.touchscreen.tap(at.x, at.y);
    else await page.mouse.click(at.x, at.y);
  };
  // The question's act is drawn waiting: disabled, and saying that it is busy.
  const drawnWaiting = async (when: string): Promise<void> => {
    await expect(confirm, when).toBeDisabled();
    await expect(confirm, when).toHaveAttribute("aria-busy", "true");
  };

  // The page's clock stands from here on: the question's wait begins with the press that opens it, and none of it passes unasked.
  await stopClock(page);
  await pressAt(approve);
  await letPass(page, DOUBLE_PRESS_MS);
  await expect(asked).toHaveText(QUESTION);
  await expect(confirm).toHaveText(APPROVE);
  await drawnWaiting("the question's act, 150 ms after the press that opened it");
  // The second press, on the question's act: nothing is sent, and the question stands.
  await pressAt(confirm);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(approvals(seen), "the second press of a double press, on the question's act").toEqual([]);
  await expect(asked).toHaveText(QUESTION);
  // And a millisecond short of the wait's end.
  await letPass(page, SETTLE_MS - DOUBLE_PRESS_MS - 1);
  await drawnWaiting("the question's act, a millisecond short of its wait's end");
  await pressAt(confirm);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(approvals(seen), "a press a millisecond short of the wait's end").toEqual([]);
  await expect(asked).toHaveText(QUESTION);

  // Once the wait has had its time, one press there sends the one approval, for the head whole, which hera refuses once.
  await letPass(page, 1 + FRAMES_MS);
  await expect(confirm).toBeEnabled();
  await page.clock.resume();
  await pressAt(confirm);
  await expect.poll(() => seen.responses("POST", APPROVE_PATH), { timeout: WRITE_WAIT_MS })
    .toEqual([{ status: 422, json: expect.objectContaining({ error: expect.objectContaining({ code: "unknown_commit", reason: UNKNOWN_COMMIT }) }) }]);
  expect(seen.bodies("POST", APPROVE_PATH)).toEqual([{ commit: HEAD, write_id: expect.stringMatching(WRITE_ID) }]);
  await expect(page.getByTestId("review-line")).toHaveText(UNKNOWN_COMMIT);
  await expect(asked).toHaveCount(0);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(approvals(seen), "the one approval, and none after it").toEqual([APPROVE_PATH]);
  // hera's 422 is the test's own doing.
  await expect.poll(() => guard.console, "the browser's line for hera's 422").toContain(UNPROCESSABLE_LINE);
  expect(takeLines(guard, UNPROCESSABLE_LINE)).toBe(1);
});

test("anAlteredReviewOffersNoApprove", async ({ page, profile }) => {
  const seen = watch(profile.context);
  await serveReview(page, sampleWith(1, { diff_altered: true }));
  await openReview(page, seen);
  // In Approve's place, the line that says who approves such a review; the file that is altered says so.
  await expect(page.getByTestId("review-altered")).toHaveText(ALTERED);
  await expect(page.getByTestId("review-approve")).toHaveCount(0);
  await expect(page.getByTestId("review")).not.toHaveAttribute("data-approvable");
  await expect(page.locator('[data-testid="review-file"][data-altered="true"]')).toHaveCount(1);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(approvals(seen), "nothing was approved").toEqual([]);
});
