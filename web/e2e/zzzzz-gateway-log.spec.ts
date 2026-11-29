// What the gateway's log holds once a run is through (the parity pass's
// Task 39; the system design's 12.9, SEC-11), and the breaker's reading at
// the run's end (the plan's decision 18). The file drives nothing: it reads
// `gateway.log` of the run's state directory (support/log.ts), and in its
// one test of the breaker the worker's page, on Health.
//
// It must be the run's last file, since it reads what every other file
// left: so it allows the service worker, as the eight files do that a
// project runs last, in a worker of their own (README.md, "No service worker
// over a test's page"), and its name sorts last among them. Its tests need
// no worker and stage no route. It runs in `chromium-desktop` alone, the
// configuration's last project (`chromiumDesktopIsTheLastProject` of
// zzzz-harness.spec.ts).
//
// Three of its tests hold of any log, a short run's too: no word of a
// Positron session or of a search, no loop that failed and nothing that
// failed to be shaped, and the breaker not tripped. Two read what named
// files left, and fail in a run without them, by name:
// `theHandoversHeldLinesHoldIdsAlone` needs the rows of
// zzz-handover-rows.spec.ts, and `noStartFailedButThePlantedOne` the refused
// gateway.toml of zzzz-harness.spec.ts.
//
// The file is not serial, as the specs that restart the gateway are: each of
// its tests reads for itself, and one that fails must not keep the others,
// the breaker's among them, from saying what they read.
//
// It types nothing, writes nothing to hera and leaves everything as it
// found it.
import { expect, test } from "./fixtures";
import { openHealth } from "./support/appPage";
import { logEvents, logLines, logText } from "./support/log";
import { openStream } from "./support/page";

test.use({ pageWorker: "allow" });

test.beforeEach(() => {
  // The group's line: this file restarts nothing, and reads what the files that do have left.
  test.skip(test.info().project.name !== "chromium-desktop", "restarts the run's one gateway");
});

// The words that no line of the log may hold (the gateway runbook's row 8 of
// "Phase 2B's dashboard run"; C1.6): what a spec declared for `dev-positron`,
// what a spec typed for a Positron item or chat, and what a spec typed into
// a search. Each is looked for in the log's text as it was written, its
// capitals with it: hera logs ids, codes, counts and hashes (logrule.py),
// and a value that is no id and no code by its length and its hash alone,
// so none of these words has a place in any line. Where each comes from is
// said beside it; a spec that declares for `dev-positron` anew, or types
// other words into a search, adds its own here.
const NEVER_LOGGED: readonly string[] = [
  // The session's own title, and its last response's words: the runbook's own two (`grep -c -e dev-positron -e 'fixture evaluation'`).
  "dev-positron", "fixture evaluation",
  // `declare("dev-positron", ...)` of positron.spec.ts and chat-positron.spec.ts (`Retry the fixture shard on lane seven?`, A `Retry it`, B `Skip it`).
  "Retry the fixture shard", "lane seven", "Retry it", "Skip it",
  // Of parity.spec.ts (the parity pass's Task 37) and phase2d.spec.ts: the same poll `on lane nine?`, phase 2D's with each option's consequence.
  "lane nine", "the shard runs again on the same lane", "the shard is left out of the fixture report",
  // Of digest.spec.ts: `Retry the fixture shard?`, which the first entry holds, with A `Retry` and B `Skip`.
  "Retry", "Skip",
  // Of update.spec.ts: `Rebuild the fixture bundle on lane nine?`, A `Rebuild it`, B `Leave it`.
  "Rebuild the fixture bundle", "Rebuild it", "Leave it",
  // Of stream.spec.ts: `Keep the fixture shard as it is?` and `Keep the fixture list's end where it is?`, A `Keep`, B `Let go`.
  "Keep the fixture", "Keep", "Let go",
  // Sent in dev-positron's chat: chat-positron.spec.ts's `Lane seven status, please.`, `The status of lane seven, again.` and
  // `Is lane seven clear?`, and update.spec.ts's `Lane nine can wait for the rebuild.`
  "Lane seven", "Lane nine", "can wait for the rebuild",
  // Typed for a Positron item or chat and never sent: chat-positron.spec.ts's and update.spec.ts's `half a thought about lane ...`,
  // and positron.spec.ts's `a word about the ninth lane, never sent`.
  "half a thought", "the ninth lane",
  // parity.spec.ts: what is typed into the Reply's sheet before a resize, and the marker typed into every text field of the app.
  "kept across a resize", "zqxj-kept-nowhere",
  // Typed into `history-search`: history.spec.ts's `zebra crossing` and `quagga foal`, offline.spec.ts's and worker.spec.ts's `zebra`.
  "zebra", "crossing", "quagga", "foal",
  // history.spec.ts's `fix: 50% of "tests" & more`, as typed and as a query spells it.
  "fix: 50% of", "50%25", "%22tests%22", "& more",
  // keys.spec.ts types one letter there, `j`: a letter is in every line, and is not looked for.
];

// The events of a loop that ended, of a unit that hera could not shape and of a fleet source that could not be read.
const FAILURES: readonly string[] = ["server.loop_failed", "shape.failed", "fleet.refresh_failed"];
// The line that hera logs once for a message whose turn the director held before its send (C8.4), and the least
// number of them that zzz-handover-rows.spec.ts leaves: its rows 2 and 4.
const HANDOVER_HELD = "handover.held";
const HELD_LEAST = 2;
// The longest value of such a line: an id, a kind or a time.
const ID_MOST = 80;
// The line of a gateway that could not start, and the error's class in the one that zzzz-harness.spec.ts plants: a
// gateway.toml with a key that is not listed, which hera refuses as a value that is wrong (cli.py, `_config_refused`).
const START_FAILED = "server.failed";
const REFUSED_FILE = "valueerror";
// The breaker's reading while it is not tripped (C11.7), in Health's section of the writes.
const NOT_TRIPPED = /^not tripped/;
const BREAKER_ROW = '[data-testid="health-section"][data-section="writes"] [data-testid="health-row"][data-row="breaker"]';

test("theLogHoldsNoWordOfAPositronSessionOrOfASearch", () => {
  const log = logText();
  expect(log.length, "the gateway has logged").toBeGreaterThan(0);
  expect(NEVER_LOGGED.filter((word) => log.includes(word)), "the words that the log holds").toEqual([]);
});

test("noLoopFailedAndNothingFailedToShape", () => {
  const failed = logLines().filter((line) => typeof line.event === "string" && FAILURES.includes(line.event));
  expect(failed, "the lines of a loop, a shaping or a fleet source that failed").toEqual([]);
});

test("theHandoversHeldLinesHoldIdsAlone", () => {
  const held = logEvents(HANDOVER_HELD);
  expect(held.length, "the lines " + HANDOVER_HELD + ", the rows of zzz-handover-rows.spec.ts having run").toBeGreaterThanOrEqual(HELD_LEAST);
  // Every value of each line is its time, the event's name, or an id or a kind: a short string with no space in it.
  const wordy = held.flatMap((line) => Object.entries(line)
    .filter(([, value]) => typeof value !== "string" || value.length > ID_MOST || /\s/.test(value))
    .map(([key, value]) => key + " = " + JSON.stringify(value)));
  expect(wordy, "the values of the " + HANDOVER_HELD + " lines that are no id").toEqual([]);
});

test("theBreakerReadsNotTrippedAtTheRunsEnd", async ({ page }) => {
  await openStream(page);
  await openHealth(page);
  const breaker = page.locator(BREAKER_ROW);
  await expect(breaker.getByTestId("health-value"), "the breaker's reading at the run's end").toHaveText(NOT_TRIPPED);
  await expect(breaker.getByTestId("health-note"), "no note of where a tripped breaker is reset").toHaveCount(0);
});

test("noStartFailedButThePlantedOne", () => {
  const failed = logEvents(START_FAILED);
  expect(failed.map((line) => [line.event, line.error]), "the starts that failed: the refused gateway.toml of zzzz-harness.spec.ts, and no other").toEqual([[START_FAILED, REFUSED_FILE]]);
});
