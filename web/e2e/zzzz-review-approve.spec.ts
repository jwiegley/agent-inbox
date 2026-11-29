// A change of the router reviewed and approved from the page for real (the
// parity pass's Task 39; S12.1; C3.2, C3.5; the design, section 8), in the
// last project alone. review.spec.ts shows an approval as hera's refusal, of
// a head that no repository holds; here the fixture fleet makes a commit of
// its own for the review to show (`dev-fleet review`, `reviewChange` of
// support/fleet.ts: one comment at the end of one file, on what is approved,
// in development's stand-in for the conductor's repository), and the page's
// Approve is one that hera accepts: the review shows that commit and its
// diff, the approval names its head whole and is answered 200, the review
// read again offers nothing to approve, Health names the new copy, and an
// answer then goes through it.
//
// It sorts behind every other file that blocks the service worker because
// an approval that hera accepts changes the approved router copy for the
// rest of the run (the pre-flight ruling F21): from here on the run's
// gateway answers through the copy of the commit that this file approved,
// which is the copy the setup approved with one comment more. And it runs
// in `chromium-desktop` alone, serial, as the specs that restart the gateway
// do (README.md, "The specs that restart the gateway"), though it restarts
// nothing: the fleet makes its change once, and one engine approves it.
//
// What the file types and leaves. One approval that hera accepted, which
// its audit records. One typed operation: dev-menu's menu answered, option
// 1, in its pane. It leaves the approved copy at the fleet's commit, the
// stand-in for the conductor's repository under the state directory, and
// dev-menu with its menu answered.
import { expect, test } from "./fixtures";
import { openHealth, syncNow } from "./support/appPage";
import { readEnv } from "./support/env";
import { openForm, paneHolds, reviewChange, STRICT_TAKEN } from "./support/fleet";
import { ACT_WAIT_MS, openItem, openStream, option, RECORDED_WAIT_MS, watch, WRITE_ID, WRITE_WAIT_MS } from "./support/page";

test.describe.configure({ mode: "serial" });

test.beforeEach(() => {
  // The group's line: this file restarts nothing, and changes the approved copy for whatever runs behind it.
  test.skip(test.info().project.name !== "chromium-desktop", "restarts the run's one gateway");
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// The review's one read, and its approval.
const REVIEW_PATH = "/v1/router";
const APPROVE_PATH = "/v1/router/approve";
// The session whose question is answered through the copy that was approved.
const MENU = "dev-menu";
// The file that the fleet's change touches (gateway/agent_inbox/devfleet/review.py, FILE).
const CHANGED_FILE = "director/notify_discord.py";
// The name of the client's act (C3.5), and hera's line for an answer that it recorded (C11).
const APPROVE = "Approve";
const RECORDED = "\u2713 Recorded";
// How many characters of a commit the client shows (git's short form).
const SHORT = 7;
// How long hera has to answer the review's read, which runs git, and how long Health has to name a copy just approved.
const REVIEW_WAIT_MS = 30_000;
const COPY_WAIT_MS = 30_000;
// The whole test: the review read twice, the approval, Health, a question paged and its answer recorded.
const APPROVE_TEST_MS = 240_000;
// A text node, as the DOM numbers its kinds.
const TEXT_NODE = 3;

test("aChangeIsReviewedAndApprovedAndAnswersGoOn", async ({ page, profile }) => {
  test.setTimeout(APPROVE_TEST_MS);
  const seen = watch(profile.context);
  const reads = (): number => seen.responses("GET", REVIEW_PATH).length;
  const made = reviewChange();
  expect(made.file, "the file that the fleet's change touches").toBe(CHANGED_FILE);
  expect(made.parent, "the change stands on what is approved").toBe(made.base);
  const short = made.head.slice(0, SHORT);

  // The review, from Health: the fleet's commit, and for its file a diff that holds the added line.
  await openStream(page);
  await openHealth(page);
  await page.getByTestId("review-open").click();
  const review = page.getByTestId("review");
  await expect(review).toBeVisible();
  await expect.poll(reads, { message: "hera answered the review's read", timeout: REVIEW_WAIT_MS }).toBeGreaterThan(0);
  expect(seen.responses("GET", REVIEW_PATH).map((answer) => answer.status), "hera's answer to GET /v1/router").toEqual([200]);
  await expect(page.locator('[data-testid="review-commit"][data-commit="' + made.head + '"]'), "the commit that the fleet made").toBeVisible({ timeout: ACT_WAIT_MS });
  const diff = page.locator('[data-testid="review-file"][data-path="' + made.file + '"]').getByTestId("review-diff");
  await expect(diff, "the diff of " + made.file).toBeVisible();
  const drawn = await diff.evaluate((pre) => ({ text: pre.textContent ?? "", elements: pre.childElementCount, nodes: pre.childNodes.length, kind: pre.firstChild?.nodeType ?? null }));
  expect([drawn.elements, drawn.nodes, drawn.kind], "the diff is one text node, and no element").toEqual([0, 1, TEXT_NODE]);
  expect(drawn.text.split("\n"), "the diff holds the line that the change added").toContain("+" + made.line);

  // Approve asks first, by the head's seven characters; confirmed, the approval is sent once, for the head whole, and hera accepts it.
  await expect(review).toHaveAttribute("data-approvable", short);
  const approve = page.getByTestId("review-approve");
  await expect(approve).toHaveText(APPROVE);
  const before = reads();
  await approve.click();
  await expect(page.getByTestId("review-confirm-question")).toHaveText(APPROVE + " " + short + "?");
  await page.getByTestId("confirm-approve").click();
  await expect.poll(() => seen.responses("POST", APPROVE_PATH), { message: "hera's answer to the approval", timeout: WRITE_WAIT_MS })
    .toEqual([{ status: 200, json: expect.objectContaining({ commit: made.head }) }]);
  expect(seen.bodies("POST", APPROVE_PATH), "the one approval, for the head whole").toEqual([{ commit: made.head, write_id: expect.stringMatching(WRITE_ID) }]);

  // The review is read again (C3.5), and offers nothing to approve: what is approved is its head.
  await expect.poll(reads, { message: "the review was read again after the approval", timeout: REVIEW_WAIT_MS }).toBeGreaterThan(before);
  await expect(approve).toHaveCount(0);
  await expect(review).not.toHaveAttribute("data-approvable");
  await expect(page.getByTestId("review-line"), "no line of a refusal").toHaveCount(0);

  // Health names the copy that was approved, by those seven characters, once a sync has brought hera's health.
  await page.getByTestId("review-back").click();
  await expect(page.getByTestId("health")).toBeVisible();
  await syncNow(page);
  const copy = page.locator('[data-testid="health-section"][data-section="router"] [data-testid="health-row"][data-row="commit"] [data-testid="health-value"]');
  await expect(copy, "Health's Router copy").toHaveText(short, { timeout: COPY_WAIT_MS });

  // The copy approved from the page runs: dev-menu's menu, asked anew, takes option 1, and hera records it.
  openForm(MENU);
  await openStream(page);
  await openItem(page, MENU);
  const answers = seen.responses("POST", "/answer").length;
  await option(page, "1").click();
  await expect.poll(() => seen.responses("POST", "/answer").slice(answers).map((answer) => answer.status), { message: "hera took the answer", timeout: WRITE_WAIT_MS }).toEqual([202]);
  await expect(page.getByTestId("strip-line")).toHaveText(RECORDED, { timeout: RECORDED_WAIT_MS });
  await paneHolds(MENU, STRICT_TAKEN);
});
