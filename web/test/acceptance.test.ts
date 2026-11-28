// The acceptance run's summary and its script (W7, Task 44; the plan's Review
// Focus 5 and its decisions 15 and 18). A run is recorded as the parity
// pass's proof only where its summary reads `green`, so each way a run can
// pass and not be whole is a test here: a suite that failed or never ran, a
// project missing or one that skipped everything, a failed test, a row of
// the parity table none of whose tests ran, the last specs out of their
// place, a tree that was not the commit's, a process left behind, and a
// fixture fleet whose loop was dead when the run ended. And, since the fix
// wave's Task 58 (the whole-branch review's L1 and L3): a pytest suite that
// exited 0 with every test skipped, which pytest does, and a tree that was
// the commit's as the run began and another's, or changed, as it ended.
//
// The summary is read off small reports built here in the form Playwright's
// JSON reporter writes. The two programs, scripts/acceptance.sh and the
// summary as a command, are run in a tree of their own with stand-ins for
// `npm`, `git` and the gateway's Python, so that no suite is started here.
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync } from "node:fs";
import { basename, dirname } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ALLOWING, LAST, PROJECTS, parityRows, summarize } from "../scripts/acceptance-summary.mjs";
import type { ParityRow, PlaywrightJson, ReportSuite, Summary } from "../scripts/acceptance-summary.mjs";
import { exists, listFiles, nodePath, readText, removeDir, tempDir, webRoot, writeText } from "./support/node";

// ---------------------------------------------------------------------------
// A run, and its report

// One test as one project ran it: its file under e2e/, the groups it stands
// in, the status of each of its results in order, and when the first of them
// started, in seconds from the run's start.
interface Ran { project: string; file: string; under: string[]; title: string; statuses: string[]; at: number }

const STARTED = Date.parse("2026-11-27T10:00:00.000Z");

// A project's tests in the order a whole run starts them: the files that
// block the service worker by name, the `zz` files last among them, and then
// the files that allow it, the log's last. One test stands two groups deep.
const TESTS: [file: string, title: string, ...under: string[]][] = [
  ["chat-harness.spec.ts", "theHarnessHolds"],
  ["stream.spec.ts", "theFixtureStreamShowsAfterPairing"],
  ["stream.spec.ts", "aRowOpensItsItem", "the rows", "under a pointer"],
  ["zz-steward.spec.ts", "theStewardsQuestionFromMoreToApplied"],
  ["zzzz-notifier.spec.ts", "rows3And4"],
  ["zzzz-restart.spec.ts", "aPairedPageNeverReadsUnpairedAcrossARestart"],
  ["look.spec.ts", "everyScreenFits"],
  ["zzzzz-gateway-log.spec.ts", "theBreakerReadsNotTrippedAtTheRunsEnd"],
];

// A whole run: every test in each of the four projects, one project after
// another, the `zz` files skipped but in `chromium-desktop`.
function whole(): Ran[] {
  return PROJECTS.flatMap((project, p) => TESTS.map(([file, title, ...under], t) => ({
    project, file, under, title, at: p * 1000 + t * 10,
    statuses: [file.startsWith("zz") && project !== "chromium-desktop" ? "skipped" : "passed"],
  })));
}

// The report of a run, as Playwright's JSON reporter writes one: a suite for
// each file, a suite inside it for each group, and in a suite a spec for each
// title in each project, with that project's one test. Playwright 1.64.1
// writes it so (read off a run of two files in two projects). Its type lets
// a spec hold a test for each of several projects, and `merged` writes that
// form.
function report(rans: Ran[], merged = false): PlaywrightJson {
  const files: ReportSuite[] = [];
  const suiteIn = (suites: ReportSuite[], title: string, file: string): ReportSuite => {
    const found = suites.find((suite) => suite.title === title);
    if (found !== undefined) return found;
    const made: ReportSuite = { title, file, specs: [], suites: [] };
    suites.push(made);
    return made;
  };
  for (const ran of rans) {
    let suite = suiteIn(files, ran.file, ran.file);
    for (const group of ran.under) suite = suiteIn(suite.suites ?? [], group, ran.file);
    let spec = merged ? suite.specs.find((one) => one.title === ran.title) : undefined;
    if (spec === undefined) suite.specs.push(spec = { title: ran.title, file: ran.file, tests: [] });
    spec.tests.push({
      projectName: ran.project,
      results: ran.statuses.map((status, at) => ({ status, startTime: new Date(STARTED + (ran.at + at) * 1000).toISOString() })),
    });
  }
  return { suites: files };
}

// The run with `change` made to each test that `which` picks.
function changed(rans: Ran[], which: Partial<Ran>, change: Partial<Ran>): Ran[] {
  const picked = (ran: Ran): boolean => (which.project === undefined || ran.project === which.project)
    && (which.file === undefined || ran.file === which.file) && (which.title === undefined || ran.title === which.title);
  return rans.map((ran) => (picked(ran) ? { ...ran, ...change } : ran));
}

// The run with `file` started, in `project`, five seconds before `other` did.
function startedBefore(rans: Ran[], file: string, other: string, project = "chromium-desktop"): Ran[] {
  const first = Math.min(...rans.filter((ran) => ran.project === project && ran.file === other).map((ran) => ran.at));
  return changed(rans, { project, file }, { at: first - 5 });
}

// ---------------------------------------------------------------------------
// What a whole green run gives the summary, and what the summary says of it

const SIX = ["vitest", "build", "pytest", "pytest-hera", "ha", "e2e"];
const STEPS: Record<string, number> = { vitest: 0, build: 0, pytest: 0, "pytest-hera": 0, ha: 0, e2e: 0 };

// Four rows of a parity table: one held by a test that every project runs,
// one by a test of `chromium-desktop` alone, one by two tests, and one that
// no end-to-end test holds.
const PARITY: ParityRow[] = [
  { row: "T40.1", e2e: [{ file: "e2e/stream.spec.ts", title: "theFixtureStreamShowsAfterPairing" }] },
  { row: "2B.11", e2e: [{ file: "e2e/zz-steward.spec.ts", title: "theStewardsQuestionFromMoreToApplied" }] },
  { row: "2D.4", e2e: [{ file: "e2e/zzzz-notifier.spec.ts", title: "rows3And4" }, { file: "e2e/stream.spec.ts", title: "aRowOpensItsItem" }] },
  { row: "T40.3.2", e2e: [] },
];

// The same four rows as test/PARITY.md writes them.
const TABLE = [
  "# The parity table", "",
  "| Row | Applies | Held by | Note |", "|---|---|---|---|",
  "| `T40.1` | yes | `e2e/stream.spec.ts#theFixtureStreamShowsAfterPairing`; `test/core/net/client.test.ts#aUnitTestIsNoneOfTheRuns`; `john:J8.8` | a note that names `e2e/stream.spec.ts#aTestTheRowIsNotHeldBy` |",
  "| `2B.11` | part | `e2e/zz-steward.spec.ts#theStewardsQuestionFromMoreToApplied` | what is left is said here |",
  "| `2D.4` | yes | `e2e/zzzz-notifier.spec.ts#rows3And4`; `gateway/tests/test_notify.py`; `e2e/stream.spec.ts#aRowOpensItsItem` | |",
  "| `T40.3.2` | no | - | no Secure Enclave |",
].join("\n") + "\n";

// The router copy's commit that a run is given, and the worktree's HEAD as the stand-in for git says it.
const COMMIT = "01a6eb017f8efa90f23ce33d40b2a11ce0ceebcc";
const HEAD = "0123456789abcdef0123456789abcdef01234567";
// The HEAD of a tree that was committed to under the run.
const MOVED = "89abcdef0123456789abcdef0123456789abcdef";

// What the two pytest steps printed: the last line of each is pytest's own
// count, as `-q` writes it (read off the logs of the first whole run, of
// 2026-11-27), behind the dots of its tests, and for the suite marked hera
// behind the lines that `-rs` gives a skipped test.
const PYTEST_ENDS = "8454 passed, 59 deselected in 724.52s (0:12:04)";
const HERA_ENDS = "50 passed, 9 skipped, 8454 deselected in 253.98s (0:04:13)";
const SKIPPED_BY = "SKIPPED [9] tests/helpers.py:826: the conductor's repository holds no approved copy";
const LOGS: Record<string, string> = {
  pytest: "..............................                                           [100%]\n" + PYTEST_ENDS + "\n",
  "pytest-hera": "s.............ss............sss...........sss..............              [100%]\n"
    + "=========================== short test summary info ============================\n" + SKIPPED_BY + "\n" + HERA_ENDS + "\n",
};

type Input = Parameters<typeof summarize>[0];

function input(over: Partial<Input> = {}): Input {
  return {
    steps: { ...STEPS }, logs: { ...LOGS }, report: report(whole()), parity: PARITY,
    commit: HEAD + "\n", commitAfter: HEAD + "\n", dirty: "", dirtyAfter: "", left: "", loop: "alive 4242\n", ...over,
  };
}

const SKIPPING = { passed: 4, failed: 0, skipped: 4 };
const WHOLE: Summary = {
  steps: STEPS,
  pytest: { pytest: { passed: 8454, failed: 0, skipped: 0 }, "pytest-hera": { passed: 50, failed: 0, skipped: 9 } },
  projects: { "webkit-phone": SKIPPING, "chromium-phone": SKIPPING, "webkit-desktop": SKIPPING, "chromium-desktop": { passed: 8, failed: 0, skipped: 0 } },
  failed: [],
  paritySkipped: [],
  order: null,
  dirty: false,
  left: false,
  loopAlive: true,
  green: true,
};

// ---------------------------------------------------------------------------
// The two programs in a tree of their own

// The stand-ins. Each writes what it was asked into `$STUB/calls`. `npm run
// e2e` leaves what a run's teardown and Playwright's reporter would, where
// the test put one in `$STUB`. The Python fails for the arguments that
// STUB_FAIL holds, says what TMUX was for the suite marked `hera`, and ends
// what it prints for a pytest suite with pytest's count: a whole run's, or
// for the suite marked `hera` the line the test put in `$STUB/hera-ends`.
// git says the worktree's HEAD and its status: each as the run began, and,
// where the test put a `head-after` or a `dirty-after` in `$STUB`, that one
// each time it is asked again.
const NPM = [
  "#!/bin/sh",
  'echo "npm $* [in $(basename "$(pwd)")]" >> "$STUB/calls"',
  'if [ "$1 ${2:-}" = "run e2e" ]; then',
  '  echo "out ${INBOX_ACCEPTANCE_OUT:-} json ${PLAYWRIGHT_JSON_OUTPUT_NAME:-} commit ${AGENT_INBOX_DIALOG_COMMIT:-}" >> "$STUB/calls"',
  '  if [ -f "$STUB/report.json" ]; then cp "$STUB/report.json" "$PLAYWRIGHT_JSON_OUTPUT_NAME"; fi',
  "  for file in run.json loop; do",
  '    if [ -f "$STUB/$file" ]; then cp "$STUB/$file" "$INBOX_ACCEPTANCE_OUT/$file"; fi',
  "  done",
  "fi",
  'echo "npm ran: $*"',
].join("\n") + "\n";
const GIT = [
  "#!/bin/sh",
  'case "$*" in',
  '  "rev-parse HEAD")',
  '    if [ -f "$STUB/asked-head" ] && [ -f "$STUB/head-after" ]; then cat "$STUB/head-after"; else echo ' + HEAD + "; fi",
  '    : > "$STUB/asked-head" ;;',
  '  "status --short")',
  '    if [ -f "$STUB/asked-status" ] && [ -f "$STUB/dirty-after" ]; then cat "$STUB/dirty-after"',
  '    elif [ -f "$STUB/dirty" ]; then cat "$STUB/dirty"; fi',
  '    : > "$STUB/asked-status" ;;',
  "  *) exit 64 ;;",
  "esac",
].join("\n") + "\n";
const PYTHON = [
  "#!/bin/sh",
  'echo "python $* [in $(basename "$(pwd)")]" >> "$STUB/calls"',
  'case "$*" in *"-m hera") echo "TMUX for hera: ${TMUX-unset}" >> "$STUB/calls" ;; esac',
  'echo "python ran: $*"',
  'case "$*" in',
  '  *"-m pytest"*"-m hera") if [ -f "$STUB/hera-ends" ]; then cat "$STUB/hera-ends"; else echo "' + HERA_ENDS + '"; fi ;;',
  '  *"-m pytest"*) echo "' + PYTEST_ENDS + '" ;;',
  "esac",
  'if [ "$*" = "${STUB_FAIL:-}" ]; then exit 1; fi',
].join("\n") + "\n";

const made: string[] = [];

afterEach(() => {
  for (const dir of made.splice(0)) removeDir(dir);
});

// A worktree's shape with nothing of the project in it but the two programs
// and a parity table of four rows: `web/scripts`, `web/test/PARITY.md`,
// `gateway/.venv/bin/python`, `homeassistant/tests`, and `bin` with the
// stand-ins. Removed after the test.
function tree(): string {
  const root = tempDir("inbox-acceptance-");
  made.push(root);
  mkdirSync(root + "/web/scripts", { recursive: true });
  for (const program of ["acceptance.sh", "acceptance-summary.mjs"]) copyFileSync(webRoot + "/scripts/" + program, root + "/web/scripts/" + program);
  writeText(root + "/web/test/PARITY.md", TABLE);
  mkdirSync(root + "/homeassistant/tests", { recursive: true });
  mkdirSync(root + "/stub");
  for (const [path, text] of [["bin/npm", NPM], ["bin/git", GIT], ["gateway/.venv/bin/python", PYTHON]] as const) {
    writeText(root + "/" + path, text);
    chmodSync(root + "/" + path, 0o755);
  }
  return root;
}

interface Done { status: number | null; stdout: string; stderr: string }

// A program run to its end with an environment of the test's own making:
// the stand-ins first on the path, and nothing of the caller's, whose
// AGENT_INBOX_DIALOG_COMMIT is set when this suite is itself a step of an
// acceptance run.
function started(root: string, program: string, args: string[], env: Record<string, string>): Done {
  const done = spawnSync(program, args, {
    cwd: root,
    env: { PATH: [root + "/bin", dirname(nodePath), "/usr/bin", "/bin"].join(":"), STUB: root + "/stub", ...env },
    encoding: "utf8",
  });
  if (done.error !== undefined) throw done.error;
  return { status: done.status, stdout: done.stdout, stderr: done.stderr };
}

function script(root: string, env: Record<string, string>): Done {
  return started(root, "/bin/sh", [root + "/web/scripts/acceptance.sh"], env);
}

function command(root: string, args: string[]): Done {
  return started(root, nodePath, [root + "/web/scripts/acceptance-summary.mjs", ...args], {});
}

// What the script wrote into its out directory under `name`.
function wrote(root: string, name: string): string {
  return readText(root + "/web/acceptance-out/" + name);
}

// A line of `left` for a state directory under /tmp is another run's on
// this machine, which no test here can keep away: the script names it, as
// it should, and such a run is not green.
function strays(left: string): string[] {
  return left.split("\n").filter((line) => line.startsWith("/tmp/aiw-"));
}

// The process id of a process that has ended.
function ended(): number {
  const done = spawnSync("/bin/sh", ["-c", "exit 0"]);
  if (done.error !== undefined) throw done.error;
  return done.pid;
}

describe("the acceptance run's summary (W7, Task 44)", () => {
  it("aWholeGreenRunIsGreen", () => {
    expect(summarize(input())).toEqual(WHOLE);
    // And the same run where each spec holds every project's test.
    expect(summarize(input({ report: report(whole(), true) }))).toEqual(WHOLE);
  });

  it("aRunWithoutFourProjectsIsNotGreen", () => {
    // The two WebKit projects absent: what ran passed, and the run is not whole.
    const chromiumAlone = whole().filter((ran) => !ran.project.startsWith("webkit-"));
    expect(summarize(input({ report: report(chromiumAlone) }))).toEqual({
      ...WHOLE, projects: { "chromium-phone": SKIPPING, "chromium-desktop": { passed: 8, failed: 0, skipped: 0 } }, green: false,
    });
    // One of the four there, and every test of it skipped.
    const oneSkipped = changed(whole(), { project: "webkit-desktop" }, { statuses: ["skipped"] });
    expect(summarize(input({ report: report(oneSkipped) }))).toEqual({
      ...WHOLE, projects: { ...WHOLE.projects, "webkit-desktop": { passed: 0, failed: 0, skipped: 8 } }, green: false,
    });
    // A fifth beside the four: the projects are exactly the four.
    const fifth = [...whole(), { project: "firefox-desktop", file: "stream.spec.ts", under: [], title: "theFixtureStreamShowsAfterPairing", statuses: ["passed"], at: 5000 }];
    expect(summarize(input({ report: report(fifth) }))).toEqual({
      ...WHOLE, projects: { ...WHOLE.projects, "firefox-desktop": { passed: 1, failed: 0, skipped: 0 } }, green: false,
    });
  });

  it("anyFailedStepIsNotGreen", () => {
    expect(Object.keys(STEPS)).toEqual(SIX);
    for (const name of SIX) {
      const failed = { ...STEPS, [name]: 1 };
      expect(summarize(input({ steps: failed })), name + " failed").toEqual({ ...WHOLE, steps: failed, green: false });
      const missing = Object.fromEntries(Object.entries(STEPS).filter(([step]) => step !== name));
      expect(summarize(input({ steps: missing })), name + " missing").toEqual({ ...WHOLE, steps: missing, green: false });
    }
    // No report: no project ran, and no row of the table was held by anything that did.
    expect(summarize(input({ report: null }))).toEqual({ ...WHOLE, projects: {}, paritySkipped: ["T40.1", "2B.11", "2D.4"], green: false });
  });

  it("aFailedOrTimedOutTestIsNamed", () => {
    let rans = whole();
    rans = changed(rans, { project: "webkit-phone", title: "aRowOpensItsItem" }, { statuses: ["failed"] });
    rans = changed(rans, { project: "chromium-phone", file: "chat-harness.spec.ts" }, { statuses: ["timedOut"] });
    rans = changed(rans, { project: "chromium-desktop", file: "look.spec.ts" }, { statuses: ["interrupted"] });
    // A test counts by its last result: one that failed and then passed has passed, and the other way about has failed.
    rans = changed(rans, { project: "webkit-desktop", title: "theFixtureStreamShowsAfterPairing" }, { statuses: ["failed", "passed"] });
    rans = changed(rans, { project: "webkit-desktop", file: "look.spec.ts" }, { statuses: ["passed", "failed"] });
    // A test with no result never ran, which is skipped; a status that is none of Playwright's is no pass.
    rans = changed(rans, { project: "chromium-desktop", file: "zzzz-restart.spec.ts" }, { statuses: [] });
    rans = changed(rans, { project: "chromium-desktop", file: "chat-harness.spec.ts" }, { statuses: ["crashed"] });
    expect(summarize(input({ report: report(rans) }))).toEqual({
      ...WHOLE,
      projects: {
        "webkit-phone": { passed: 3, failed: 1, skipped: 4 },
        "chromium-phone": { passed: 3, failed: 1, skipped: 4 },
        "webkit-desktop": { passed: 3, failed: 1, skipped: 4 },
        "chromium-desktop": { passed: 5, failed: 2, skipped: 1 },
      },
      // In the order they started, each by the path a run of it alone takes.
      failed: [
        { project: "webkit-phone", file: "e2e/stream.spec.ts", title: "aRowOpensItsItem" },
        { project: "chromium-phone", file: "e2e/chat-harness.spec.ts", title: "theHarnessHolds" },
        { project: "webkit-desktop", file: "e2e/look.spec.ts", title: "everyScreenFits" },
        { project: "chromium-desktop", file: "e2e/chat-harness.spec.ts", title: "theHarnessHolds" },
        { project: "chromium-desktop", file: "e2e/look.spec.ts", title: "everyScreenFits" },
      ],
      green: false,
    });
  });

  it("aParityRowWhoseTestsAllSkippedIsNotGreen", () => {
    // 2B.11's one test is skipped in three projects of a whole run and passes in the fourth. Skipped there too, nothing held the row.
    const skipped = changed(whole(), { project: "chromium-desktop", file: "zz-steward.spec.ts" }, { statuses: ["skipped"] });
    expect(summarize(input({ report: report(skipped) }))).toEqual({
      ...WHOLE, projects: { ...WHOLE.projects, "chromium-desktop": { passed: 7, failed: 0, skipped: 1 } }, paritySkipped: ["2B.11"], green: false,
    });
    // 2D.4 has two tests: with one skipped everywhere the other still held it.
    const oneOfTwo = changed(whole(), { file: "zzzz-notifier.spec.ts" }, { statuses: ["skipped"] });
    expect(summarize(input({ report: report(oneOfTwo) })).paritySkipped).toEqual([]);
    // A test that ran and failed was not skipped: it is one of the failed, and its row is not named twice.
    const failed = changed(whole(), { project: "chromium-desktop", file: "zz-steward.spec.ts" }, { statuses: ["failed"] });
    expect(summarize(input({ report: report(failed) })).paritySkipped).toEqual([]);
    // A test that the report does not have, and a title that ran in another file than the row names: absent, both.
    const parity = [
      ...PARITY,
      { row: "L.3", e2e: [{ file: "e2e/stream.spec.ts", title: "aTestThatNoProjectRan" }] },
      { row: "L.4", e2e: [{ file: "e2e/zz-steward.spec.ts", title: "theFixtureStreamShowsAfterPairing" }] },
    ];
    expect(summarize(input({ parity }))).toEqual({ ...WHOLE, paritySkipped: ["L.3", "L.4"], green: false });
  });

  // The order as the pre-flight rulings give it: in `chromium-desktop`,
  // among the files that block the service worker the `zz` files started
  // after every other and in the order of their names; and the log's file,
  // which allows it, started last of all.
  it("theLastSpecsMustHaveRunLastAndInOrder", () => {
    const out = (rans: Ran[]): Summary => summarize(input({ report: report(rans) }));
    // The whole run's own order: look.spec.ts, which allows the worker, started after the `zz` files that block it, and is in its place.
    expect(out(whole()).order).toBeNull();
    expect(out(startedBefore(whole(), "zzzz-notifier.spec.ts", "stream.spec.ts"))).toEqual({ ...WHOLE, order: "e2e/zzzz-notifier.spec.ts", green: false });
    expect(out(startedBefore(whole(), "zzzzz-gateway-log.spec.ts", "zzzz-restart.spec.ts"))).toEqual({ ...WHOLE, order: "e2e/zzzzz-gateway-log.spec.ts", green: false });
    // Two `zz` files that block the worker, the later name first.
    expect(out(startedBefore(whole(), "zzzz-restart.spec.ts", "zzzz-notifier.spec.ts"))).toEqual({ ...WHOLE, order: "e2e/zzzz-restart.spec.ts", green: false });
    // Among the files that allow the worker the log's is not the last.
    expect(out(startedBefore(whole(), "zzzzz-gateway-log.spec.ts", "look.spec.ts"))).toEqual({ ...WHOLE, order: "e2e/zzzzz-gateway-log.spec.ts", green: false });
    // The log's file behind every other that allows the worker, and a file that blocks it still to come: it read a run that was not through.
    let early = changed(whole(), { project: "chromium-desktop", file: "look.spec.ts" }, { at: 3043 });
    early = changed(early, { project: "chromium-desktop", file: "zzzzz-gateway-log.spec.ts" }, { at: 3046 });
    expect(out(early).order).toBe("e2e/zzzzz-gateway-log.spec.ts");
    // A file that blocks the worker and started behind the `zz` files: the first of them is out of its place.
    expect(out(startedBefore(whole(), "zz-steward.spec.ts", "chat-harness.spec.ts")).order).toBe("e2e/zz-steward.spec.ts");
    // A run whose last project never came to the log's file did not end with it.
    const noLog = whole().filter((ran) => !(ran.project === "chromium-desktop" && ran.file === "zzzzz-gateway-log.spec.ts"));
    expect(out(noLog).order).toBe("e2e/zzzzz-gateway-log.spec.ts");
    // The order is the last project's: in another, where the `zz` files skip, it is not read.
    expect(out(startedBefore(whole(), "zzzz-notifier.spec.ts", "stream.spec.ts", "webkit-phone"))).toEqual(WHOLE);
  });

  it("aDirtyTreeOrAProcessLeftIsNotGreen", () => {
    expect(summarize(input({ dirty: " M web/README.md\n" }))).toEqual({ ...WHOLE, dirty: true, green: false });
    expect(summarize(input({ dirty: "?? web/e2e/planted.txt\n" }))).toEqual({ ...WHOLE, dirty: true, green: false });
    expect(summarize(input({ left: "servePid 4242\n" }))).toEqual({ ...WHOLE, left: true, green: false });
    expect(summarize(input({ left: "/tmp/aiw-Ab12Cd\n" }))).toEqual({ ...WHOLE, left: true, green: false });
    // Nothing but line ends is no line.
    expect(summarize(input({ dirty: "\n", left: "\n" }))).toEqual(WHOLE);
  });

  // The whole-branch review's L3. The script reads the worktree's HEAD and its
  // status as a run begins and again as it ends, hours later: the end-to-end
  // step builds its own bundle, so a commit or an edit made under the run
  // gives a bundle of another tree than the one the record would name.
  it("aTreeThatChangedUnderTheRunIsNotGreen", () => {
    // A commit made under the run: the tree is clean at both ends, and is not the one tree.
    expect(summarize(input({ commitAfter: MOVED + "\n" }))).toEqual({ ...WHOLE, dirty: true, green: false });
    // An edit made under the run, and a file left by it.
    expect(summarize(input({ dirtyAfter: " M web/src/main.tsx\n" }))).toEqual({ ...WHOLE, dirty: true, green: false });
    expect(summarize(input({ dirtyAfter: "?? web/e2e/planted.txt\n" }))).toEqual({ ...WHOLE, dirty: true, green: false });
    // A HEAD that was not read at either end, or that is no commit's id, names no tree: two of them alike are not one commit.
    const unread: [commit: string | null, commitAfter: string | null][] = [
      [null, HEAD + "\n"], [HEAD + "\n", null], [null, null], ["", ""], ["\n", "\n"], ["HEAD\n", "HEAD\n"], [HEAD, HEAD], [HEAD + "\n" + HEAD + "\n", HEAD + "\n" + HEAD + "\n"],
    ];
    for (const [commit, commitAfter] of unread)
      expect(summarize(input({ commit, commitAfter })), JSON.stringify([commit, commitAfter])).toEqual({ ...WHOLE, dirty: true, green: false });
  });

  // The whole-branch review's L1. pytest exits 0 however many of its tests
  // skipped themselves, and the tests marked hera skip where the conductor's
  // repository is absent, where the store holds no approved copy, and where
  // the router copy lacks a capability: so a step's status says nothing of
  // what ran. The summary carries pytest's own count, the last line of each
  // of the two logs, and holds each suite as a project is held.
  it("aPytestSuiteThatPassedNothingIsNotGreen", () => {
    // A whole run carries the two numbers of the suite marked hera, and the other suite's.
    expect(summarize(input()).pytest).toEqual({ pytest: { passed: 8454, failed: 0, skipped: 0 }, "pytest-hera": { passed: 50, failed: 0, skipped: 9 } });
    const withHera = (log: string | null): Summary => summarize(input({ logs: { ...LOGS, "pytest-hera": log } }));
    const heras = (counts: Summary["pytest"][string]): Summary => ({ ...WHOLE, pytest: { ...WHOLE.pytest, "pytest-hera": counts }, green: false });
    // Every test of the suite skipped itself, and the step's status was 0.
    const allSkipped = "sssssssssssssssssssssssssssssssssssssssssssssssssssssssssss              [100%]\n59 skipped, 8454 deselected in 3.10s\n";
    expect(input().steps["pytest-hera"]).toBe(0);
    expect(withHera(allSkipped)).toEqual(heras({ passed: 0, failed: 0, skipped: 59 }));
    // A test that failed and one that could not be set up are both failed, whatever the status said.
    expect(withHera("1 failed, 48 passed, 9 skipped, 8454 deselected, 2 errors in 9.00s\n")).toEqual(heras({ passed: 48, failed: 3, skipped: 9 }));
    expect(withHera("49 passed, 9 skipped, 8454 deselected, 1 error in 9.00s\n")).toEqual(heras({ passed: 49, failed: 1, skipped: 9 }));
    // What pytest counts beside the three is none of them.
    expect(withHera("50 passed, 9 skipped, 8454 deselected, 1 xfailed, 2 warnings in 254.01s (0:04:14)\n").pytest["pytest-hera"]).toEqual({ passed: 50, failed: 0, skipped: 9 });
    // The line as pytest writes it without `-q`, and line ends behind it.
    expect(withHera("====== 50 passed, 9 skipped, 8454 deselected in 253.98s (0:04:13) ======\n\n")).toEqual(WHOLE);
    // No log, an empty one, and one whose last line is not pytest's count: no count is read, which is not a suite that passed.
    const noCount = [null, "", "\n", "python ran: -m pytest\n", HERA_ENDS + "\nTraceback (most recent call last):\n", "no tests ran in 0.12s\n", "50 passed\n", "50 passed, 9 skipped in a while\n"];
    for (const log of noCount) expect(withHera(log), JSON.stringify(log)).toEqual(heras(null));
    // The other suite is held in the same way.
    expect(summarize(input({ logs: { ...LOGS, pytest: "3 skipped, 59 deselected in 0.40s\n" } }))).toEqual({
      ...WHOLE, pytest: { ...WHOLE.pytest, pytest: { passed: 0, failed: 0, skipped: 3 } }, green: false,
    });
    expect(summarize(input({ logs: { "pytest-hera": LOGS["pytest-hera"] ?? null } }))).toEqual({ ...WHOLE, pytest: { ...WHOLE.pytest, pytest: null }, green: false });
  });

  it("aRunWhoseLoopDiedIsNotGreen", () => {
    expect(summarize(input({ loop: "alive 4242\n" }))).toEqual(WHOLE);
    // The teardown's other value, no file, and what an earlier form of the file could have held.
    for (const loop of ["gone 4242\n", null, "S", ""])
      expect(summarize(input({ loop })), JSON.stringify(loop)).toEqual({ ...WHOLE, loopAlive: false, green: false });
    // Exactly `alive <digits>` and a line feed: nothing near it is read as alive.
    for (const loop of ["alive 4242", "alive \n", "alive 4242\n\n", "alive 4242\nalive 4243\n", " alive 4242\n", "alive 4242 \n", "alive -1\n", "gone 0\n"])
      expect(summarize(input({ loop })).loopAlive, JSON.stringify(loop)).toBe(false);
  });

  // The summary holds two facts of the run's configuration by name. Each is
  // held here to where it is decided: a project renamed, or a spec that came
  // to allow the service worker, fails this test and not an acceptance run.
  it("theSummaryNamesTheProjectsAndTheFilesThatAllowTheWorkerAsTheRunHasThem", () => {
    expect(PROJECTS).toEqual(["webkit-phone", "chromium-phone", "webkit-desktop", "chromium-desktop"]);
    expect([...readText("playwright.config.ts").matchAll(/^ {4}\{ name: "([a-z-]+)", use: /gm)].map((found) => found[1])).toEqual(PROJECTS);
    const asking = listFiles("e2e").filter((file) => file.endsWith(".spec.ts") && /^test\.use\(\{ pageWorker: "allow" \}\);$/m.test(readText("e2e/" + file)));
    expect(asking.map((file) => "e2e/" + file)).toEqual([...ALLOWING].sort());
    expect(LAST).toBe("e2e/zzzzz-gateway-log.spec.ts");
    // The last file is one of them, and by its name the last of them.
    expect([...ALLOWING].sort().at(-1)).toBe(LAST);
  });

  it("theParityTablesRowsAreReadWithTheTestsOfARunThatHoldThem", () => {
    // A test of the unit suite, a file of the gateway's, a row of John's and a name in a note are none of a run's.
    expect(parityRows(TABLE)).toEqual(PARITY);
    // The table as it stands: every row, most of them held by a test of a run, each such test a spec under e2e/ and a title.
    const rows = parityRows(readText("test/PARITY.md"));
    expect(rows.length).toBe(199);
    expect(rows.filter((row) => row.e2e.length > 0).length).toBeGreaterThan(100);
    for (const row of rows) for (const held of row.e2e) {
      expect(held.file, row.row).toMatch(/^e2e\/[A-Za-z0-9_.\/-]+\.spec\.ts$/);
      expect(held.title, row.row).toMatch(/^[A-Za-z0-9]+$/);
    }
  });
});

describe("the acceptance run's two programs (W7, Task 44)", () => {
  // The out directory of a whole green run, as the script leaves it for the summary.
  function leave(out: string): void {
    writeText(out + "/steps", SIX.map((name) => name + " 0\n").join(""));
    for (const [name, log] of Object.entries(LOGS)) writeText(out + "/" + name + ".log", log);
    writeText(out + "/report.json", JSON.stringify(report(whole())));
    writeText(out + "/commit", HEAD + "\n");
    writeText(out + "/commit-after", HEAD + "\n");
    writeText(out + "/dirty", "");
    writeText(out + "/dirty-after", "");
    writeText(out + "/left", "");
    writeText(out + "/loop", "alive 4242\n");
    writeText(out + "/run.json", "{}\n");
  }

  it("theCommandWritesTheSummaryAndExitsZeroOnlyWhenGreen", () => {
    const root = tree(), out = root + "/out";
    const summary = (): unknown => JSON.parse(readText(out + "/summary.json"));
    leave(out);
    const green = command(root, [out]);
    expect(green.stderr).toBe("");
    expect(green.stdout).toContain("\ngreen: true\n");
    expect(green.status).toBe(0);
    expect(summary()).toEqual(WHOLE);
    // The table names each step with its status and each project with its three counts.
    for (const name of SIX) expect(green.stdout).toMatch(new RegExp("^" + name + " +0$", "m"));
    expect(green.stdout).toMatch(/^chromium-desktop +8 +0 +0$/m);
    expect(green.stdout).toMatch(/^webkit-phone +4 +0 +4$/m);
    // And each pytest suite with its own three.
    expect(green.stdout).toMatch(/^pytest +8454 +0 +0$/m);
    expect(green.stdout).toMatch(/^pytest-hera +50 +0 +9$/m);

    // The suite marked hera with every test skipped, its step's status 0 (L1); and with no log of it.
    writeText(out + "/pytest-hera.log", "59 skipped, 8454 deselected in 3.10s\n");
    expect(readText(out + "/steps")).toContain("pytest-hera 0\n");
    const skipped = command(root, [out]);
    expect(skipped.stdout).toContain("\ngreen: false\n");
    expect(skipped.stdout).toMatch(/^pytest-hera +0 +0 +59$/m);
    expect(skipped.status).toBe(1);
    expect(summary()).toEqual({ ...WHOLE, pytest: { ...WHOLE.pytest, "pytest-hera": { passed: 0, failed: 0, skipped: 59 } }, green: false });
    removeDir(out + "/pytest-hera.log");
    const noLog = command(root, [out]);
    expect(noLog.stdout).toMatch(/^pytest-hera +no count$/m);
    expect(noLog.status).toBe(1);
    expect(summary()).toEqual({ ...WHOLE, pytest: { ...WHOLE.pytest, "pytest-hera": null }, green: false });

    // A commit that differs at the run's end, and one that was not read then (L3).
    leave(out);
    writeText(out + "/commit-after", MOVED + "\n");
    expect(command(root, [out]).status).toBe(1);
    expect(summary()).toEqual({ ...WHOLE, dirty: true, green: false });
    removeDir(out + "/commit-after");
    expect(command(root, [out]).status).toBe(1);
    expect(summary()).toEqual({ ...WHOLE, dirty: true, green: false });
    // And a tree that was clean as the run began and is not as it ends, or whose status was not read then.
    leave(out);
    writeText(out + "/dirty-after", " M web/src/main.tsx\n");
    expect(command(root, [out]).status).toBe(1);
    expect(summary()).toEqual({ ...WHOLE, dirty: true, green: false });
    removeDir(out + "/dirty-after");
    expect(command(root, [out]).status).toBe(1);
    expect(summary()).toEqual({ ...WHOLE, dirty: true, green: false });
    leave(out);

    // No `run.json`: the teardown named no process, so none could be looked for.
    removeDir(out + "/run.json");
    const noRun = command(root, [out]);
    expect(noRun.stdout).toContain("\ngreen: false\n");
    expect(noRun.status).toBe(1);
    expect(summary()).toEqual({ ...WHOLE, left: true, green: false });

    // No `loop`.
    leave(out);
    removeDir(out + "/loop");
    expect(command(root, [out]).status).toBe(1);
    expect(summary()).toEqual({ ...WHOLE, loopAlive: false, green: false });

    // No report, and one that is no JSON.
    leave(out);
    removeDir(out + "/report.json");
    expect(command(root, [out]).status).toBe(1);
    expect(summary()).toEqual({ ...WHOLE, projects: {}, paritySkipped: ["T40.1", "2B.11", "2D.4"], green: false });
    writeText(out + "/report.json", "{\"suites\": [");
    expect(command(root, [out]).status).toBe(1);
    expect(summary()).toEqual({ ...WHOLE, projects: {}, paritySkipped: ["T40.1", "2B.11", "2D.4"], green: false });

    // No `dirty` and no `left`: what was not written is not read as clean.
    leave(out);
    removeDir(out + "/dirty");
    removeDir(out + "/left");
    expect(command(root, [out]).status).toBe(1);
    expect(summary()).toEqual({ ...WHOLE, dirty: true, left: true, green: false });

    // A failed test is printed by its project, its file and its title.
    leave(out);
    writeText(out + "/report.json", JSON.stringify(report(changed(whole(), { project: "webkit-phone", title: "aRowOpensItsItem" }, { statuses: ["timedOut"] }))));
    const failed = command(root, [out]);
    expect(failed.status).toBe(1);
    expect(failed.stdout).toContain("\nfailed: webkit-phone e2e/stream.spec.ts#aRowOpensItsItem\n");

    // No directory named, and one that is not there: nothing is summarized.
    for (const args of [[], [root + "/no-such-directory"], [out, out]]) {
      const refused = command(root, args);
      expect(refused.status, args.join(" ")).toBe(2);
      expect(refused.stdout, args.join(" ")).toBe("");
      expect(refused.stderr, args.join(" ")).toContain("usage: node scripts/acceptance-summary.mjs <out directory>");
    }
  });

  it("theScriptRefusesWithoutTheRouterCopysCommitAndWithoutWebKit", () => {
    const root = tree(), kept = root + "/web/acceptance-out/kept";
    writeText(kept, "kept\n");
    const refusals: [env: Record<string, string>, says: string][] = [
      [{}, "AGENT_INBOX_DIALOG_COMMIT"],
      [{ AGENT_INBOX_DIALOG_COMMIT: "" }, "AGENT_INBOX_DIALOG_COMMIT"],
      [{ AGENT_INBOX_DIALOG_COMMIT: COMMIT, INBOX_E2E_NO_WEBKIT: "1" }, "INBOX_E2E_NO_WEBKIT"],
      [{ AGENT_INBOX_DIALOG_COMMIT: COMMIT, INBOX_E2E_NO_WEBKIT: "" }, "INBOX_E2E_NO_WEBKIT"],
    ];
    for (const [env, says] of refusals) {
      const done = script(root, env);
      expect(done.status, JSON.stringify(env)).toBe(2);
      expect(done.stderr, JSON.stringify(env)).toContain(says);
      expect(done.stdout, JSON.stringify(env)).toBe("");
      // Nothing was run, and the last run's directory stands as it was.
      expect(exists(root + "/stub/calls"), JSON.stringify(env)).toBe(false);
      expect(readText(kept), JSON.stringify(env)).toBe("kept\n");
    }
  });

  it("theScriptRunsTheSixStepsAndLeavesWhatTheSummaryReads", () => {
    const root = tree(), stub = root + "/stub", out = root + "/web/acceptance-out";
    writeText(out + "/stale", "of an earlier run\n");
    writeText(stub + "/report.json", JSON.stringify(report(whole())));
    writeText(stub + "/run.json", JSON.stringify({ servePid: ended(), loopPid: ended(), pushPid: 0, haPid: null }) + "\n");
    writeText(stub + "/loop", "alive 4242\n");
    const done = script(root, { AGENT_INBOX_DIALOG_COMMIT: COMMIT, TMUX: "/tmp/a-socket-of-the-callers,1,0" });

    expect(done.stderr).toBe("");
    // Each step by its own command, from its own directory, and the run's two variables given to the end-to-end step alone.
    expect(readText(stub + "/calls").split("\n")).toEqual([
      "npm test [in web]",
      "npm run build [in web]",
      "python -m pytest -W error -q -rs -m not hera [in gateway]",
      "python -m pytest -W error -q -rs -m hera [in gateway]",
      "TMUX for hera: unset",
      "python -I -m unittest discover -s homeassistant/tests -q [in " + basename(root) + "]",
      "npm run e2e -- --reporter=list,json [in web]",
      "out " + out + " json " + out + "/report.json commit " + COMMIT,
      "",
    ]);
    expect(exists(out + "/stale")).toBe(false);
    // The tree as the run began and as it ended, and the router copy's commit that the run was given.
    expect(wrote(root, "commit")).toBe(HEAD + "\n");
    expect(wrote(root, "dirty")).toBe("");
    expect(wrote(root, "commit-after")).toBe(HEAD + "\n");
    expect(wrote(root, "dirty-after")).toBe("");
    expect(wrote(root, "dialog-commit")).toBe(COMMIT + "\n");
    expect(wrote(root, "steps")).toBe("vitest 0\nbuild 0\npytest 0\npytest-hera 0\nha 0\ne2e 0\n");
    expect(wrote(root, "vitest.log")).toBe("npm ran: test\n");
    expect(wrote(root, "pytest.log")).toBe("python ran: -m pytest -W error -q -rs -m not hera\n" + PYTEST_ENDS + "\n");
    expect(wrote(root, "pytest-hera.log")).toBe("python ran: -m pytest -W error -q -rs -m hera\n" + HERA_ENDS + "\n");
    expect(wrote(root, "e2e.log")).toBe("npm ran: run e2e -- --reporter=list,json\n");
    // The load before the steps and after them.
    expect(wrote(root, "load").split("\n").map((line) => /load average/.test(line))).toEqual([true, true, false]);
    // No process that the run's file names is left: both had ended, and 0 and null name none.
    const left = wrote(root, "left");
    expect(left.split("\n").filter((line) => line !== "" && !strays(left).includes(line))).toEqual([]);
    const green = strays(left).length === 0;
    expect(JSON.parse(wrote(root, "summary.json"))).toEqual({ ...WHOLE, left: !green, green });
    expect(done.stdout).toContain("\ngreen: " + String(green) + "\n");
    expect(done.status).toBe(green ? 0 : 1);
  });

  it("theScriptRunsEveryStepPastAFailedOneAndNamesWhatARunLeft", () => {
    const root = tree(), stub = root + "/stub";
    const gone = ended();
    writeText(stub + "/report.json", JSON.stringify(report(whole())));
    // The serve and the fake Home Assistant still there, by this test's own process; the loop and the push service gone. No `loop` was left.
    writeText(stub + "/run.json", JSON.stringify({ origin: "http://127.0.0.1:1", servePid: process.pid, loopPid: gone, pushPid: gone, haPid: process.pid, haPort: 2 }) + "\n");
    writeText(stub + "/dirty", " M web/README.md\n");
    const done = script(root, { AGENT_INBOX_DIALOG_COMMIT: COMMIT, STUB_FAIL: "-m pytest -W error -q -rs -m hera" });

    expect(done.stderr).toBe("");
    expect(wrote(root, "steps")).toBe("vitest 0\nbuild 0\npytest 0\npytest-hera 1\nha 0\ne2e 0\n");
    expect(readText(stub + "/calls").split("\n").filter((line) => /^(?:npm|python) /.test(line)).length).toBe(6);
    expect(wrote(root, "dirty")).toBe(" M web/README.md\n");
    expect(wrote(root, "dirty-after")).toBe(" M web/README.md\n");
    const left = wrote(root, "left");
    expect(left.split("\n").filter((line) => line !== "" && !strays(left).includes(line))).toEqual(["servePid " + String(process.pid), "haPid " + String(process.pid)]);
    // Nothing is written in the place of the file the teardown did not leave.
    expect(exists(root + "/web/acceptance-out/loop")).toBe(false);
    expect(JSON.parse(wrote(root, "summary.json"))).toEqual({
      ...WHOLE, steps: { ...STEPS, "pytest-hera": 1 }, dirty: true, left: true, loopAlive: false, green: false,
    });
    expect(done.stdout).toContain("\ngreen: false\n");
    expect(done.status).toBe(1);

    // And a run whose teardown left nothing at all: no process could be looked for, which is not green.
    removeDir(stub + "/run.json");
    removeDir(stub + "/dirty");
    expect(script(root, { AGENT_INBOX_DIALOG_COMMIT: COMMIT }).status).toBe(1);
    expect(exists(root + "/web/acceptance-out/run.json")).toBe(false);
    expect(JSON.parse(wrote(root, "summary.json"))).toEqual({ ...WHOLE, left: true, loopAlive: false, green: false });
  });

  // L3: the tree is read as the run begins and again as it ends, and the
  // out directory says both. The stand-in for git gives another HEAD, or
  // another status, the second time it is asked.
  it("theScriptReadsTheTreeAgainAtTheRunsEndAndATreeThatChangedIsNotGreen", () => {
    const root = tree(), stub = root + "/stub";
    const leaves = (): void => {
      removeDir(stub);
      writeText(stub + "/report.json", JSON.stringify(report(whole())));
      writeText(stub + "/run.json", JSON.stringify({ servePid: ended(), loopPid: ended(), pushPid: 0, haPid: null }) + "\n");
      writeText(stub + "/loop", "alive 4242\n");
    };
    // A commit made under the run.
    leaves();
    writeText(stub + "/head-after", MOVED + "\n");
    const moved = script(root, { AGENT_INBOX_DIALOG_COMMIT: COMMIT });
    expect(moved.stderr).toBe("");
    expect([wrote(root, "commit"), wrote(root, "commit-after")]).toEqual([HEAD + "\n", MOVED + "\n"]);
    expect([wrote(root, "dirty"), wrote(root, "dirty-after")]).toEqual(["", ""]);
    expect(wrote(root, "dialog-commit")).toBe(COMMIT + "\n");
    expect(wrote(root, "steps")).toBe("vitest 0\nbuild 0\npytest 0\npytest-hera 0\nha 0\ne2e 0\n");
    expect(JSON.parse(wrote(root, "summary.json"))).toEqual({ ...WHOLE, dirty: true, left: strays(wrote(root, "left")).length > 0, green: false });
    expect(moved.stdout).toContain("\ndirty: true\n");
    expect(moved.stdout).toContain("\ngreen: false\n");
    expect(moved.status).toBe(1);

    // An edit made under the run: the tree was clean as it began.
    leaves();
    writeText(stub + "/dirty-after", " M web/src/main.tsx\n");
    const edited = script(root, { AGENT_INBOX_DIALOG_COMMIT: COMMIT });
    expect([wrote(root, "commit"), wrote(root, "commit-after")]).toEqual([HEAD + "\n", HEAD + "\n"]);
    expect([wrote(root, "dirty"), wrote(root, "dirty-after")]).toEqual(["", " M web/src/main.tsx\n"]);
    expect(JSON.parse(wrote(root, "summary.json"))).toEqual({ ...WHOLE, dirty: true, left: strays(wrote(root, "left")).length > 0, green: false });
    expect(edited.status).toBe(1);
  });

  // L1, through the script: the suite marked hera exits 0 with every test
  // skipped, and the run is not green; the two suites are run with `-rs`,
  // so that the log says which tests skipped and why.
  it("theScriptsRunWhoseHeraSuiteSkippedEveryTestIsNotGreen", () => {
    const root = tree(), stub = root + "/stub";
    writeText(stub + "/report.json", JSON.stringify(report(whole())));
    writeText(stub + "/run.json", JSON.stringify({ servePid: ended(), loopPid: ended(), pushPid: 0, haPid: null }) + "\n");
    writeText(stub + "/loop", "alive 4242\n");
    writeText(stub + "/hera-ends", SKIPPED_BY + "\n59 skipped, 8454 deselected in 3.10s\n");
    const done = script(root, { AGENT_INBOX_DIALOG_COMMIT: COMMIT });
    expect(done.stderr).toBe("");
    expect(wrote(root, "steps")).toBe("vitest 0\nbuild 0\npytest 0\npytest-hera 0\nha 0\ne2e 0\n");
    expect(wrote(root, "pytest-hera.log")).toBe("python ran: -m pytest -W error -q -rs -m hera\n" + SKIPPED_BY + "\n59 skipped, 8454 deselected in 3.10s\n");
    expect(JSON.parse(wrote(root, "summary.json"))).toEqual({
      ...WHOLE, pytest: { ...WHOLE.pytest, "pytest-hera": { passed: 0, failed: 0, skipped: 59 } }, left: strays(wrote(root, "left")).length > 0, green: false,
    });
    expect(done.stdout).toContain("\ngreen: false\n");
    expect(done.status).toBe(1);
  });
});
