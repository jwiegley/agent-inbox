// The acceptance run's summary (W7, Task 44; the plan's Review Focus 5 and its
// decisions 15 and 18). scripts/acceptance.sh runs the six suites the
// switch-over rests on and leaves what each said in one directory; this file
// reads that directory and says whether the run was whole. A run is recorded
// only where its summary is `green`, and `green` is each of these at once:
//
// 1. The six steps are all there, each with status 0.
// 2. Each of the two pytest suites has a test that passed and none that
//    failed, by pytest's own count, the last line of its log (COUNTED,
//    below): pytest exits 0 however many of its tests skipped themselves.
// 3. The end-to-end run's projects are exactly the four, each with a test
//    that passed and none that failed.
// 4. No row of test/PARITY.md is left with every one of its end-to-end tests
//    skipped, or absent, in every project.
// 5. In `chromium-desktop` the specs that sort last ran in their place (ORDER,
//    below).
// 6. The tree was one commit's from the run's start to its end, with nothing
//    changed and nothing untracked at either: the end-to-end step builds its
//    own bundle long after the run began, so a commit or an edit made under
//    the run gives a bundle of another tree.
// 7. No process of the run and no state directory was left.
// 8. The fixture fleet's loop was alive when the run ended.
//
// What is read, and nothing else of a run: `steps`, `commit` and `dirty`,
// `commit-after` and `dirty-after`, and `left`, which the script writes;
// `pytest.log` and `pytest-hera.log`, for their last lines;
// `report.json`, which Playwright's JSON reporter writes;
// `loop`, which the run's teardown writes before it stops anything
// (leaveForAcceptance of e2e/global-teardown.ts), and whether that teardown
// left its `run.json` beside it; and test/PARITY.md. A file that is not there
// is never read as good. The breaker is no member of the summary: a breaker
// tripped at the run's end fails `theBreakerReadsNotTrippedAtTheRunsEnd` of
// e2e/zzzzz-gateway-log.spec.ts, which is then one of the failed.
//
//   node scripts/acceptance-summary.mjs <out directory>
//
// writes `summary.json` there, prints the summary's table, and exits 0 where
// the run is green, 1 where it is not, and 2 where nothing was summarized.
//
// Node's own modules and nothing else, as scripts/stamp.mjs is.
import { readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Playwright's JSON report, as far as it is read: a suite for each file, the
// suites of its groups nested in it, a spec for each test's title, and in a
// spec one test for each project, with a result for each time it ran.
/** @typedef {{ status?: string, startTime?: string }} ReportResult */
/** @typedef {{ projectName: string, results: ReportResult[] }} ReportTest */
/** @typedef {{ title: string, file: string, tests: ReportTest[] }} ReportSpec */
/** @typedef {{ title: string, file: string, specs: ReportSpec[], suites?: ReportSuite[] }} ReportSuite */
/** @typedef {{ suites: ReportSuite[] }} PlaywrightJson */

/** @typedef {{ row: string, e2e: { file: string, title: string }[] }} ParityRow */
/**
 * @typedef {{ steps: Record<string, number>, logs: Record<string, string | null>, report: PlaywrightJson | null, parity: ParityRow[],
 *   commit: string | null, commitAfter: string | null, dirty: string, dirtyAfter: string, left: string, loop: string | null }} Input
 */
/** @typedef {{ passed: number, failed: number, skipped: number }} Counts */
/** @typedef {{ project: string, file: string, title: string }} FailedTest */
/**
 * @typedef {{ steps: Record<string, number>, pytest: Record<string, Counts | null>, projects: Record<string, Counts>, failed: FailedTest[],
 *   paritySkipped: string[], order: string | null, dirty: boolean, left: boolean, loopAlive: boolean, green: boolean }} Summary
 */
/** @typedef {{ project: string, file: string, title: string, status: "passed" | "failed" | "skipped", started: number | null }} RanTest */

// The six steps of scripts/acceptance.sh, in the order it runs them.
/** @type {readonly string[]} */
export const STEPS = Object.freeze(["vitest", "build", "pytest", "pytest-hera", "ha", "e2e"]);

// The steps that are pytest's, whose logs end with pytest's own count of
// what it ran: the gateway's suite, and its tests marked hera, which skip
// themselves where the conductor's repository, the store's approved copy or
// a capability of the router copy is not there (gateway/tests/helpers.py).
/** @type {readonly string[]} */
const COUNTED = Object.freeze(["pytest", "pytest-hera"]);

// The four projects of playwright.config.ts, in its order: the last of them
// is the one whose order of files is read.
/** @type {readonly string[]} */
export const PROJECTS = Object.freeze(["webkit-phone", "chromium-phone", "webkit-desktop", "chromium-desktop"]);
const LAST_PROJECT = "chromium-desktop";

// The configuration's `testDir`: a report names a file from it, and the
// summary names it from web/, as test/PARITY.md does and as a run of the one
// file takes it (`npm run e2e -- e2e/<file> --project=<project>`).
const TEST_DIR = "e2e";

// The specs that allow the service worker over their pages, by the line
// `test.use({ pageWorker: "allow" })`. Playwright runs them in a worker
// process of their own behind every file of their project that blocks it
// (web/README.md, "No service worker over a test's page"), so they are no
// part of the order among the blocking files. test/acceptance.test.ts holds
// this list to the specs as they stand.
/** @type {readonly string[]} */
export const ALLOWING = Object.freeze([
  "e2e/harness-app.spec.ts", "e2e/install.spec.ts", "e2e/look.spec.ts", "e2e/offline.spec.ts", "e2e/policy.spec.ts", "e2e/push.spec.ts",
  "e2e/spikes/s4-policy.spec.ts", "e2e/update.spec.ts", "e2e/worker.spec.ts", "e2e/zzzzz-gateway-log.spec.ts",
]);

// The file a whole run ends with: it reads the gateway's log and the breaker
// once every other file is through, and allows the service worker so as to
// run behind the others that do.
export const LAST = "e2e/zzzzz-gateway-log.spec.ts";

// ---------------------------------------------------------------------------
// The report's tests

/**
 * Every test of the report as each project ran it. A test counts by its last
 * result: `passed`; `skipped`, as does a test with no result, which never
 * ran; and anything else as failed, which is Playwright's `failed`,
 * `timedOut` and `interrupted`, and a result with no status or one that is
 * none of Playwright's, which is no pass. It started when its first result
 * did.
 * @param {PlaywrightJson | null} report
 * @returns {RanTest[]}
 */
function testsOf(report) {
  /** @type {RanTest[]} */
  const tests = [];
  /** @type {(suite: ReportSuite) => void} */
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        const results = test.results ?? [];
        const last = results[results.length - 1];
        const began = Date.parse(String(results[0]?.startTime));
        tests.push({
          project: test.projectName, file: TEST_DIR + "/" + spec.file, title: spec.title,
          status: last === undefined || last.status === "skipped" ? "skipped" : last.status === "passed" ? "passed" : "failed",
          started: Number.isNaN(began) ? null : began,
        });
      }
    }
    for (const inner of suite.suites ?? []) walk(inner);
  };
  for (const suite of report?.suites ?? []) walk(suite);
  return tests;
}

/**
 * ORDER. Null when, in `chromium-desktop`, among the files that block the
 * service worker the files whose names begin `zz` started after every other
 * and in the order of their names, and the log's file (LAST) started after
 * every other file of the project; else the first file, in the order the
 * files started, that started before a file it must follow, and the log's
 * file where the project ran and never started it. A file started when the
 * first of its tests did. Null too where the project ran nothing, which the
 * projects' counts say.
 * @param {RanTest[]} tests
 * @returns {string | null}
 */
function outOfPlace(tests) {
  /** @type {Map<string, number>} */
  const first = new Map();
  for (const test of tests) {
    if (test.project === LAST_PROJECT && test.started !== null) first.set(test.file, Math.min(first.get(test.file) ?? Infinity, test.started));
  }
  if (first.size === 0) return null;
  if (!first.has(LAST)) return LAST;
  const files = [...first.entries()].sort((one, other) => one[1] - other[1]).map(([file]) => file);
  /** @type {(file: string) => boolean} */
  const blocks = (file) => !ALLOWING.includes(file);
  /** @type {(file: string) => boolean} */
  const sortsLast = (file) => file.slice(file.lastIndexOf("/") + 1).startsWith("zz");
  for (const [at, file] of files.entries()) {
    const later = files.slice(at + 1);
    if (file === LAST) {
      if (later.length > 0) return file;
    } else if (blocks(file) && sortsLast(file) && later.some((other) => blocks(other) && (!sortsLast(other) || other < file))) return file;
  }
  return null;
}

// pytest's last line: its counts, each a number and a word, and the time it
// took. With `-q`, as the script runs it, the line stands bare; without, it
// stands between rules of `=`.
const PYTEST_ENDS = /^=* ?([0-9]+ [a-z]+(?:, [0-9]+ [a-z]+)*) in [0-9.]+s(?: \([0-9:]+\))? ?=*$/;

/**
 * What a pytest suite ran, from what it printed: the counts of its last
 * line, the last that holds a character. `failed` is the tests that failed
 * and those that could not be set up or collected (pytest's `error` and
 * `errors`); what pytest counts beside the three (deselected, xfailed,
 * warnings) is none of them. Null where there is no log or where its last
 * line is not pytest's count: nothing is then known of what ran.
 * @param {string | null | undefined} log
 * @returns {Counts | null}
 */
function pytestCounts(log) {
  const last = (log ?? "").split("\n").filter(holdsALine).at(-1);
  const found = last === undefined ? null : PYTEST_ENDS.exec(last);
  if (found === null) return null;
  const counts = { passed: 0, failed: 0, skipped: 0 };
  for (const one of String(found[1]).split(", ")) {
    const [number, word] = one.split(" ");
    if (word === "passed") counts.passed += Number(number);
    else if (word === "skipped") counts.skipped += Number(number);
    else if (word === "failed" || word === "error" || word === "errors") counts.failed += Number(number);
  }
  return counts;
}

// The whole of what `git rev-parse HEAD` prints: a commit's id and a line feed.
const A_COMMIT = /^[0-9a-f]{40,64}\n$/;

/**
 * Whether a file of the out directory holds a line: a character that is no
 * white space.
 * @param {string} text
 * @returns {boolean}
 */
function holdsALine(text) {
  return /\S/.test(text);
}

/**
 * What a run was, from what it left.
 * @param {Input} input
 * @returns {Summary}
 */
export function summarize(input) {
  const tests = testsOf(input.report);
  /** @type {Record<string, Counts>} */
  const projects = {};
  for (const test of tests) {
    const counts = projects[test.project] ?? (projects[test.project] = { passed: 0, failed: 0, skipped: 0 });
    counts[test.status] += 1;
  }
  // The failed in the order they started, one that never started last.
  const failed = tests.filter((test) => test.status === "failed").sort((one, other) => (one.started ?? Infinity) - (other.started ?? Infinity))
    .map((test) => ({ project: test.project, file: test.file, title: test.title }));
  // A row's test is judged by its file and its title together: one title may stand in two specs.
  const ran = new Set(tests.filter((test) => test.status !== "skipped").map((test) => test.file + "#" + test.title));
  const paritySkipped = input.parity.filter((row) => row.e2e.length > 0 && !row.e2e.some((held) => ran.has(held.file + "#" + held.title))).map((row) => row.row);
  const order = outOfPlace(tests);
  /** @type {Record<string, Counts | null>} */
  const pytest = {};
  for (const name of COUNTED) pytest[name] = pytestCounts(input.logs[name]);
  // The tree as the run began and as it ended: a status with a line at either end, a HEAD that was not read at
  // either, and two HEADs that are not the one commit, are each a tree that was not the commit's throughout.
  const oneCommit = input.commit !== null && A_COMMIT.test(input.commit) && input.commitAfter === input.commit;
  const dirty = holdsALine(input.dirty) || holdsALine(input.dirtyAfter) || !oneCommit;
  const left = holdsALine(input.left);
  // The teardown's two values are `alive <pid>` and `gone <pid>`, each with a line feed: no other text is read as alive.
  const loopAlive = input.loop !== null && /^alive [0-9]+\n$/.test(input.loop);
  const names = Object.keys(projects);
  // A suite, a pytest step's or a project, ran whole where a test of it passed and none failed.
  /** @type {(counts: Counts | null | undefined) => boolean} */
  const whole = (counts) => counts !== undefined && counts !== null && counts.passed > 0 && counts.failed === 0;
  const green = STEPS.every((name) => input.steps[name] === 0)
    && COUNTED.every((name) => whole(pytest[name]))
    && names.length === PROJECTS.length && PROJECTS.every((name) => whole(projects[name]))
    && paritySkipped.length === 0 && order === null && !dirty && !left && loopAlive;
  return { steps: { ...input.steps }, pytest, projects, failed, paritySkipped, order, dirty, left, loopAlive, green };
}

// ---------------------------------------------------------------------------
// The parity table

/**
 * The rows of test/PARITY.md, | Row | Applies | Held by | Note |, each with
 * the tests of an end-to-end run among its `Held by`, `e2e/<file>#<title>`.
 * A row is a line that begins with a bar and an id in backticks; a test of
 * the unit suite, a file of the gateway's tests, a row of John's and a name
 * in a note are none of a run's. test/parity.test.ts holds each name of the
 * table to a test that exists.
 * @param {string} text
 * @returns {ParityRow[]}
 */
export function parityRows(text) {
  return text.split("\n").filter((line) => line.startsWith("| `")).map((line) => {
    const cells = line.split("|").slice(1, -1).map((cell) => cell.trim());
    /** @type {{ file: string, title: string }[]} */
    const e2e = [];
    for (const found of (cells[2] ?? "").matchAll(/`(e2e\/[A-Za-z0-9_.\/-]+\.spec\.ts)#([^`]+)`/g)) e2e.push({ file: String(found[1]), title: String(found[2]) });
    return { row: (cells[0] ?? "").replace(/^`(.*)`$/, "$1"), e2e };
  });
}

// ---------------------------------------------------------------------------
// The command

/**
 * The summary as the command prints it: each step with its status, each
 * pytest suite and each project with its counts, each failed test by its
 * project, its file and its title, and the summary's other members by their
 * names.
 * @param {Summary} summary
 * @returns {string}
 */
export function table(summary) {
  /** @type {(names: readonly string[], more: string[]) => string[]} */
  const known = (names, more) => [...names, ...more.filter((name) => !names.includes(name)).sort()];
  /** @type {(cells: string[][]) => string[]} */
  const aligned = (cells) => {
    const widths = (cells[0] ?? []).map((_, at) => Math.max(...cells.map((row) => String(row[at]).length)));
    return cells.map((row) => row.map((cell, at) => (at === 0 ? cell.padEnd(widths[at] ?? 0) : cell.padStart(widths[at] ?? 0))).join("  ").trimEnd());
  };
  const steps = known(STEPS, Object.keys(summary.steps)).map((name) => [name, String(summary.steps[name] ?? "missing")]);
  const projects = known(PROJECTS, Object.keys(summary.projects)).map((name) => {
    const counts = summary.projects[name];
    return counts === undefined ? [name, "missing", "", ""] : [name, String(counts.passed), String(counts.failed), String(counts.skipped)];
  });
  const suites = known(COUNTED, Object.keys(summary.pytest)).map((name) => {
    const counts = summary.pytest[name];
    return counts === undefined || counts === null ? [name, "no count", "", ""] : [name, String(counts.passed), String(counts.failed), String(counts.skipped)];
  });
  return [
    ...aligned([["step", "status"], ...steps]), "",
    ...aligned([["suite", "passed", "failed", "skipped"], ...suites]), "",
    ...aligned([["project", "passed", "failed", "skipped"], ...projects]), "",
    ...(summary.failed.length === 0 ? ["failed: none"] : summary.failed.map((test) => "failed: " + test.project + " " + test.file + "#" + test.title)),
    "paritySkipped: " + (summary.paritySkipped.length === 0 ? "none" : summary.paritySkipped.join(", ")),
    "order: " + String(summary.order),
    "dirty: " + String(summary.dirty),
    "left: " + String(summary.left),
    "loopAlive: " + String(summary.loopAlive),
    "green: " + String(summary.green),
  ].join("\n");
}

/**
 * Whether a file is there.
 * @param {string} path
 * @returns {boolean}
 */
function isThere(path) {
  return statSync(path, { throwIfNoEntry: false })?.isFile() === true;
}

/**
 * The text of a file, or null where there is none.
 * @param {string} path
 * @returns {string | null}
 */
function textOf(path) {
  return isThere(path) ? readFileSync(path, "utf8") : null;
}

/**
 * What the out directory holds for `summarize`. `steps` is a line for each
 * step, `<name> <status>`, and `logs` what each pytest step printed. A
 * report that is not there, or that is no report, is null, as is a log or a
 * commit that is not there. `dirty`, `dirty-after` or `left` that was not
 * written reads as a line, and `left` gains a line where the teardown left
 * no `run.json`: no process of the run could then be looked for.
 * @param {string} out
 * @param {string} webRoot
 * @returns {Input}
 */
function gathered(out, webRoot) {
  /** @type {Record<string, number>} */
  const steps = {};
  for (const line of (textOf(join(out, "steps")) ?? "").split("\n")) {
    const found = /^([a-z0-9-]+) ([0-9]+)$/.exec(line);
    if (found !== null) steps[String(found[1])] = Number(found[2]);
  }
  /** @type {PlaywrightJson | null} */
  let report = null;
  try {
    const read = JSON.parse(textOf(join(out, "report.json")) ?? "null");
    if (typeof read === "object" && read !== null && Array.isArray(read.suites)) report = read;
  } catch {
    // A report cut short is no report.
  }
  const parity = parityRows(readFileSync(join(webRoot, "test/PARITY.md"), "utf8"));
  /** @type {Record<string, string | null>} */
  const logs = {};
  for (const name of COUNTED) logs[name] = textOf(join(out, name + ".log"));
  return {
    steps, logs, report, parity,
    commit: textOf(join(out, "commit")),
    commitAfter: textOf(join(out, "commit-after")),
    dirty: textOf(join(out, "dirty")) ?? "dirty: not written\n",
    dirtyAfter: textOf(join(out, "dirty-after")) ?? "dirty-after: not written\n",
    left: (textOf(join(out, "left")) ?? "left: not written\n") + (isThere(join(out, "run.json")) ? "" : "run.json: not left by the teardown\n"),
    loop: textOf(join(out, "loop")),
  };
}

const program = process.argv[1];
if (program !== undefined && realpathSync(program) === fileURLToPath(import.meta.url)) {
  const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const args = process.argv.slice(2);
  const out = args.length === 1 ? resolve(String(args[0])) : "";
  if (out === "" || statSync(out, { throwIfNoEntry: false })?.isDirectory() !== true) {
    console.error("usage: node scripts/acceptance-summary.mjs <out directory>");
    process.exitCode = 2;
  } else {
    try {
      const summary = summarize(gathered(out, webRoot));
      writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
      console.log(table(summary));
      process.exitCode = summary.green ? 0 : 1;
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 2;
    }
  }
}
