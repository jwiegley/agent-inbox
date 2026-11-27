// The port ledger's check (W7, Tasks 1 and 43; the plan's decision 1). test/PORT-LEDGER.md
// has one row for each Swift test file, and a row that reads `done` says that
// every `@Test` of its file has a web test of its name or a reason. This tool
// reads the names: the Swift tests as they stand (test/ledger/swift-tests.json,
// written by `snapshot`), the titles of the web tests in a row's files, and the
// map of exceptions (test/ledger/map.json), and says what is not accounted for.
// The UI tests are held by file: the ledger's second table has one row for each
// file of the snapshot's `ui`, with its number of tests and the specs that stand
// for it. test/ledger.test.ts holds the tree to it: no finding, for any file.
//
//   node scripts/ledger.mjs snapshot                  writes test/ledger/swift-tests.json
//   node scripts/ledger.mjs report [<Swift file> ...]  the findings, by file
//
// Node's own modules and nothing else, as scripts/stamp.mjs is.
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** @typedef {{ file: string, tests: number, counterparts: string[], state: string, note: string }} LedgerRow */
/** @typedef {{ file: string, tests: number, specs: string[], note: string }} UiRow */
/** @typedef {{ commit: string, core: Record<string, string[]>, ui: Record<string, number> }} Snapshot */
/** @typedef {{ as: string[] } | { none: string }} MapEntry */
/** @typedef {Record<string, Record<string, MapEntry>>} LedgerMap */
/** @typedef {{ rule: string, file: string, test: string | null, says: string }} Finding */
/** @typedef {{ snapshot: Snapshot, rows: LedgerRow[], ui: UiRow[], map: LedgerMap, titlesOf(path: string): string[] | null }} Checked */

// From the repository's root: the Swift package's tests, and the app's UI tests.
const CORE_TESTS = "app/AgentInboxCore/Tests/AgentInboxCoreTests";
const UI_TESTS = "app/AgentInboxUITests";
// From web/.
const SNAPSHOT = "test/ledger/swift-tests.json";
const MAP = "test/ledger/map.json";
const LEDGER = "test/PORT-LEDGER.md";

// The rules of `check`, in the order a file's findings are given, and no other.
/** @type {readonly string[]} */
export const RULES = Object.freeze([
  "no-row", "stale-row", "count", "state", "counterpart-missing", "unaccounted", "map-target", "map-reason", "map-stale", "state-none",
  "ui-no-row", "ui-count", "ui-spec-missing",
]);
// The plan's decision 2. `part`, a row that still owed a test, left this list when Task 43 closed the ledger.
const STATES = ["done", "none"];
// What a `none` of the map must at least hold to be a reason.
const REASON_AT_LEAST = 20;
// The entry of a file's map that stands for each of its tests that has none of its own.
const EVERY = "*";

// ---------------------------------------------------------------------------
// The Swift tests' names

/**
 * The index after the brackets that open at `from`, or `from` where none
 * opens there. A string between them is passed over whole, so a bracket in a
 * test's name in words closes nothing.
 * @param {string} text
 * @param {number} from
 * @returns {number}
 */
function afterArguments(text, from) {
  if (text[from] !== "(") return from;
  let depth = 0;
  for (let i = from; i < text.length; i += 1) {
    const c = text[i];
    if (c === '"') {
      for (i += 1; i < text.length && text[i] !== '"' && text[i] !== "\n"; i += 1) if (text[i] === "\\") i += 1;
    } else if (c === "(") depth += 1;
    else if (c === ")") {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return text.length;
}

/**
 * The tests of a Swift Testing file: the identifier after the `func` that
 * follows each `@Test`, whatever stands between (its arguments, another
 * attribute, a modifier, a line's end), in the file's order.
 * @param {string} text
 * @returns {string[]}
 */
export function swiftTests(text) {
  /** @type {string[]} */
  const names = [];
  const attribute = /@Test\b/g;
  const func = /\bfunc\s+(`[^`\n]+`|[A-Za-z_][A-Za-z0-9_]*)/g;
  while (attribute.exec(text) !== null) {
    func.lastIndex = afterArguments(text, attribute.lastIndex);
    const found = func.exec(text);
    if (found === null) break;
    names.push(String(found[1]).replaceAll("`", ""));
    attribute.lastIndex = func.lastIndex;
  }
  return names;
}

/**
 * How many tests an XCTest file of the UI tests holds: its `func test`.
 * @param {string} text
 * @returns {number}
 */
export function uiTests(text) {
  return (text.match(/\bfunc\s+test/g) ?? []).length;
}

/**
 * The Swift files of a directory, by name, sorted; none where it is not there.
 * @param {string} directory
 * @returns {string[]}
 */
function swiftFiles(directory) {
  if (statSync(directory, { throwIfNoEntry: false })?.isDirectory() !== true) return [];
  return readdirSync(directory, { withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.endsWith(".swift")).map((entry) => entry.name).sort();
}

/**
 * The Swift tests as they stand under a repository's root: each file of the
 * package's tests with its tests' names, and each file of the UI tests with
 * its count. A file that holds no test is in neither. `commit` is the commit
 * that was checked out when they were read, and is empty where git says none.
 * @param {string} repoRoot
 * @returns {Snapshot}
 */
export function takeSnapshot(repoRoot) {
  /** @type {Record<string, string[]>} */
  const core = {};
  for (const name of swiftFiles(join(repoRoot, CORE_TESTS))) {
    const tests = swiftTests(readFileSync(join(repoRoot, CORE_TESTS, name), "utf8"));
    if (tests.length > 0) core[name] = tests;
  }
  /** @type {Record<string, number>} */
  const ui = {};
  for (const name of swiftFiles(join(repoRoot, UI_TESTS))) {
    const count = uiTests(readFileSync(join(repoRoot, UI_TESTS, name), "utf8"));
    if (count > 0) ui[name] = count;
  }
  const head = spawnSync("git", ["-C", repoRoot, "rev-parse", "HEAD"], { encoding: "utf8" });
  return { commit: head.status === 0 ? head.stdout.trim() : "", core, ui };
}

// ---------------------------------------------------------------------------
// The web tests' titles

/**
 * A piece of a TypeScript source: a word, a single mark, a text (a string or
 * a template; `literal` unless a template holds `${`), or anything else that
 * ends an expression (a number, a regular expression).
 * @typedef {{ kind: "word" | "mark" | "text" | "other", value: string, literal: boolean }} Token
 */

// A `/` after one of these words opens a regular expression, as after a mark that ends no expression.
const BEFORE_AN_EXPRESSION = ["return", "typeof", "case", "do", "else", "in", "instanceof", "new", "of", "throw", "void", "delete", "yield", "await"];
const SIMPLE_ESCAPES = new Map([["n", "\n"], ["t", "\t"], ["r", "\r"], ["b", "\b"], ["f", "\f"], ["v", "\v"], ["0", "\0"]]);
const WORD = /[A-Za-z0-9_$]+/y;
const NUMBER = /[0-9A-Za-z_.]+/y;
const FLAGS = /[a-z]*/y;

/**
 * What the escape at `at` (a backslash) stands for, and the index after it.
 * @param {string} text
 * @param {number} at
 * @returns {{ value: string, end: number }}
 */
function escapeAt(text, at) {
  const c = text[at + 1];
  if (c === undefined) return { value: "", end: at + 1 };
  if (c === "\n") return { value: "", end: at + 2 };
  if (c === "x" || c === "u") {
    const digits = (c === "x" ? /^[0-9A-Fa-f]{2}/ : /^(?:[0-9A-Fa-f]{4}|\{[0-9A-Fa-f]{1,6}\})/).exec(text.slice(at + 2, at + 10))?.[0];
    if (digits !== undefined) return { value: String.fromCodePoint(Number.parseInt(digits.replace(/[{}]/g, ""), 16)), end: at + 2 + digits.length };
  }
  return { value: SIMPLE_ESCAPES.get(c) ?? c, end: at + 2 };
}

/**
 * The string that opens at `at` with a single or a double quote.
 * @param {string} text
 * @param {number} at
 * @returns {{ value: string, end: number }}
 */
function quoted(text, at) {
  const quote = text[at];
  let value = "";
  let i = at + 1;
  while (i < text.length && text[i] !== quote && text[i] !== "\n") {
    if (text[i] === "\\") {
      const escaped = escapeAt(text, i);
      value += escaped.value;
      i = escaped.end;
    } else {
      value += text[i];
      i += 1;
    }
  }
  return { value, end: i + 1 };
}

/**
 * The template that opens at `at`. What stands in a `${` is passed over as
 * code, whatever it holds, and makes the template no literal.
 * @param {string} text
 * @param {number} at
 * @returns {{ value: string, literal: boolean, end: number }}
 */
function template(text, at) {
  let value = "";
  let literal = true;
  let i = at + 1;
  while (i < text.length && text[i] !== "`") {
    if (text[i] === "\\") {
      const escaped = escapeAt(text, i);
      value += escaped.value;
      i = escaped.end;
    } else if (text[i] === "$" && text[i + 1] === "{") {
      literal = false;
      i = scan(text, i + 2, true, []);
    } else {
      value += text[i];
      i += 1;
    }
  }
  return { value, literal, end: i + 1 };
}

/**
 * The index after the regular expression that opens at `at`, or -1 where the
 * line ends before it closes: then the `/` was a division after all.
 * @param {string} text
 * @param {number} at
 * @returns {number}
 */
function afterRegex(text, at) {
  let inClass = false;
  for (let i = at + 1; i < text.length && text[i] !== "\n"; i += 1) {
    const c = text[i];
    if (c === "\\") i += 1;
    else if (inClass) inClass = c !== "]";
    else if (c === "[") inClass = true;
    else if (c === "/") {
      FLAGS.lastIndex = i + 1;
      return i + 1 + (FLAGS.exec(text)?.[0] ?? "").length;
    }
  }
  return -1;
}

/**
 * Whether a `/` after this token opens a regular expression and divides nothing.
 * @param {Token | undefined} last
 * @returns {boolean}
 */
function opensARegex(last) {
  if (last === undefined) return true;
  if (last.kind === "mark") return !")]}".includes(last.value);
  return last.kind === "word" && BEFORE_AN_EXPRESSION.includes(last.value);
}

/**
 * The word or the number that begins at `at`.
 * @param {RegExp} sticky
 * @param {string} text
 * @param {number} at
 * @returns {string}
 */
function run(sticky, text, at) {
  sticky.lastIndex = at;
  return sticky.exec(text)?.[0] ?? String(text[at]);
}

/**
 * Reads code from `from` into `out`, without its comments and its spaces. In
 * a template's `${` it stops at the brace that closes it. Returns the index
 * it stopped at.
 * @param {string} text
 * @param {number} from
 * @param {boolean} inTemplate
 * @param {Token[]} out
 * @returns {number}
 */
function scan(text, from, inTemplate, out) {
  let depth = 0;
  let i = from;
  while (i < text.length) {
    const c = String(text[i]);
    const next = text[i + 1];
    const regexEnd = c === "/" && next !== "/" && next !== "*" && opensARegex(out[out.length - 1]) ? afterRegex(text, i) : -1;
    if (c === " " || c === "\n" || c === "\r" || c === "\t") i += 1;
    else if (c === "/" && next === "/") {
      const end = text.indexOf("\n", i);
      i = end === -1 ? text.length : end;
    } else if (c === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end === -1 ? text.length : end + 2;
    } else if (c === '"' || c === "'") {
      const string = quoted(text, i);
      out.push({ kind: "text", value: string.value, literal: true });
      i = string.end;
    } else if (c === "`") {
      const one = template(text, i);
      out.push({ kind: "text", value: one.value, literal: one.literal });
      i = one.end;
    } else if (/[A-Za-z_$]/.test(c)) {
      const word = run(WORD, text, i);
      out.push({ kind: "word", value: word, literal: false });
      i += word.length;
    } else if (/[0-9]/.test(c)) {
      const number = run(NUMBER, text, i);
      out.push({ kind: "other", value: number, literal: false });
      i += number.length;
    } else if (regexEnd !== -1) {
      out.push({ kind: "other", value: "", literal: false });
      i = regexEnd;
    } else {
      if (inTemplate && c === "{") depth += 1;
      if (inTemplate && c === "}") {
        if (depth === 0) return i + 1;
        depth -= 1;
      }
      out.push({ kind: "mark", value: c, literal: false });
      i += 1;
    }
  }
  return i;
}

/**
 * @param {Token | undefined} token
 * @param {string} mark
 * @returns {boolean}
 */
function isMark(token, mark) {
  return token?.kind === "mark" && token.value === mark;
}

/**
 * The index after the bracket that closes the one at `from`.
 * @param {Token[]} tokens
 * @param {number} from
 * @param {string} open
 * @param {string} close
 * @returns {number}
 */
function afterClosing(tokens, from, open, close) {
  let depth = 0;
  for (let i = from; i < tokens.length; i += 1) {
    if (isMark(tokens[i], open)) depth += 1;
    else if (isMark(tokens[i], close)) {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return tokens.length;
}

// What may stand between `it` or `test` and a test's own brackets: a plain
// modifier, or one that takes arguments of its own first (a table, a condition).
const MODIFIERS = ["skip", "fixme"];
const MODIFIERS_WITH_ARGUMENTS = ["each", "runIf"];

/**
 * The index of the bracket that opens a test's own arguments, for the `it` or
 * `test` at `at`; -1 where what follows is no call of a test.
 * @param {Token[]} tokens
 * @param {number} at
 * @returns {number}
 */
function callOfATest(tokens, at) {
  let i = at + 1;
  while (isMark(tokens[i], ".")) {
    const modifier = tokens[i + 1];
    if (modifier?.kind !== "word") return -1;
    i += 2;
    if (MODIFIERS_WITH_ARGUMENTS.includes(modifier.value)) {
      if (isMark(tokens[i], "<")) i = afterClosing(tokens, i, "<", ">");
      if (!isMark(tokens[i], "(")) return -1;
      i = afterClosing(tokens, i, "(", ")");
    } else if (!MODIFIERS.includes(modifier.value)) return -1;
  }
  return isMark(tokens[i], "(") ? i : -1;
}

/**
 * The titles of a test file: the first argument of each call of `it`, `test`,
 * `it.each(...)`, `test.each(...)`, `it.runIf(...)`, `it.skip`, `test.skip`
 * and `test.fixme`, where it is one string literal with no `${`. The source
 * is read as code: a call in a comment, in a string or in a template is none.
 * @param {string} text
 * @returns {string[]}
 */
export function webTitles(text) {
  /** @type {Token[]} */
  const tokens = [];
  scan(text, 0, false, tokens);
  /** @type {string[]} */
  const titles = [];
  tokens.forEach((token, at) => {
    if (token.kind !== "word" || (token.value !== "it" && token.value !== "test") || isMark(tokens[at - 1], ".")) return;
    const open = callOfATest(tokens, at);
    const title = tokens[open + 1];
    const after = tokens[open + 2];
    if (open !== -1 && title?.kind === "text" && title.literal && (isMark(after, ",") || isMark(after, ")"))) titles.push(title.value);
  });
  return titles;
}

// ---------------------------------------------------------------------------
// The ledger's rows

/**
 * What a cell names between backticks.
 * @param {string} cell
 * @returns {string[]}
 */
function inBackticks(cell) {
  return [...cell.matchAll(/`([^`]+)`/g)].map((found) => String(found[1]));
}

/**
 * The rows of test/PORT-LEDGER.md: the table of the package's test files,
 * | file | tests | web counterpart | state | note |, and under the heading
 * `## The UI tests` the table of the UI tests' files, | file | tests | specs |
 * note |. A row is a line that begins with a bar and a name in backticks.
 * @param {string} text
 * @returns {{ core: LedgerRow[], ui: UiRow[] }}
 */
export function parseLedger(text) {
  /** @type {LedgerRow[]} */
  const core = [];
  /** @type {UiRow[]} */
  const ui = [];
  let underTheUiTests = false;
  for (const line of text.split("\n")) {
    if (line.startsWith("## ")) underTheUiTests = line.trim() === "## The UI tests";
    if (!line.startsWith("| `")) continue;
    const cells = line.trimEnd().slice(2, -2).split(" | ");
    const file = inBackticks(cells[0] ?? "")[0] ?? "";
    const tests = /^\d+$/.test(cells[1] ?? "") ? Number(cells[1]) : Number.NaN;
    const names = inBackticks(cells[2] ?? "");
    if (underTheUiTests) ui.push({ file, tests, specs: names, note: cells.slice(3).join(" | ") });
    else core.push({ file, tests, counterparts: names, state: cells[3] ?? "", note: cells.slice(4).join(" | ") });
  }
  return { core, ui };
}

// ---------------------------------------------------------------------------
// The check

/**
 * What accounts for the Swift tests, held against the names. A test is
 * accounted for by a web test of its name in one of its row's files, or by
 * its entry in the map (its own, or its file's `*`): `as` the web tests that
 * hold it under other names, or `none` with the reason. The rules:
 *
 *   no-row               a Swift file with tests and no row (its tests are then not looked at)
 *   stale-row            a row whose Swift file holds no test now (nothing else of the row is looked at)
 *   count                a row's number is not the snapshot's
 *   state                a state other than `done` and `none`
 *   counterpart-missing  a file a row names is not there
 *   unaccounted          a test with no title of its name in the row's files and no entry
 *   map-target           an `as` that names nothing, or a file that is missing or holds no such title
 *   map-reason           a `none` under 20 characters
 *   map-stale            an entry for a Swift file or a test the snapshot does not hold
 *   state-none           a row `none` some test of which is matched by name or has an `as`,
 *                        or a row `done` whose every test is `none`
 *
 * The UI tests are accounted for by file, in the ledger's second table:
 *
 *   ui-no-row            a file of the UI tests with no row
 *   ui-count             a row's number is not the snapshot's; for a row whose file the
 *                        snapshot does not hold, that number is none at all (and nothing
 *                        else of the row is looked at)
 *   ui-spec-missing      a spec a row names is not there
 *
 * The findings are given by Swift file in the snapshot's order, then the rows
 * and the map's files the snapshot does not hold; within a file by rule. The
 * UI tests' follow, by file in the snapshot's order and then the rows it does
 * not hold.
 * @param {Checked} input
 * @returns {Finding[]}
 */
export function check(input) {
  const { snapshot, rows, ui, map, titlesOf } = input;
  /** @type {Finding[]} */
  const findings = [];
  /** @type {(rule: string, file: string, test: string | null, says: string) => void} */
  const find = (rule, file, test, says) => {
    findings.push({ rule, file, test, says });
  };
  /** @type {(file: string, test: string) => MapEntry | undefined} */
  const entryOf = (file, test) => {
    const entries = map[file];
    if (entries === undefined) return undefined;
    return Object.hasOwn(entries, test) ? entries[test] : Object.hasOwn(entries, EVERY) ? entries[EVERY] : undefined;
  };
  /** @type {(entry: MapEntry | undefined) => string[] | undefined} */
  const targetsOf = (entry) => (entry !== undefined && "as" in entry && Array.isArray(entry.as) ? entry.as : undefined);

  // The map's own entries, each read once: its targets or its reason.
  /** @type {(file: string, test: string, entry: MapEntry) => void} */
  const checkEntry = (file, test, entry) => {
    const about = test === EVERY ? null : test;
    const targets = targetsOf(entry);
    if (targets !== undefined) {
      if (targets.length === 0) find("map-target", file, about, "its `as` names no web test");
      for (const target of targets) {
        const at = String(target).indexOf("#");
        const path = at === -1 ? String(target) : String(target).slice(0, at);
        const titles = at === -1 ? null : titlesOf(path);
        if (at === -1) find("map-target", file, about, "`" + String(target) + "` is not of the form <path under web/>#<title>");
        else if (titles === null) find("map-target", file, about, "`" + path + "` is not there");
        else if (!titles.includes(String(target).slice(at + 1))) find("map-target", file, about, "`" + path + "` holds no test titled `" + String(target).slice(at + 1) + "`");
      }
      return;
    }
    const reason = "none" in entry && typeof entry.none === "string" ? entry.none.trim() : "";
    if (reason.length < REASON_AT_LEAST) find("map-reason", file, about, "its `none` gives " + String(reason.length) + " characters of reason, under " + String(REASON_AT_LEAST));
  };

  for (const [file, tests] of Object.entries(snapshot.core)) {
    const row = rows.find((one) => one.file === file);
    const before = findings.length;
    if (row === undefined) find("no-row", file, null, "the file holds " + String(tests.length) + " tests and the ledger has no row for it");
    else {
      if (row.tests !== tests.length) find("count", file, null, "its row counts " + String(row.tests) + " tests and the file holds " + String(tests.length));
      if (!STATES.includes(row.state)) find("state", file, null, "its row's state is `" + row.state + "`, which is none of " + STATES.join(", "));
      /** @type {Set<string>} */
      const titles = new Set();
      for (const path of row.counterparts) {
        const held = titlesOf(path);
        if (held === null) find("counterpart-missing", file, null, "its row names `" + path + "`, which is not there");
        else for (const title of held) titles.add(title);
      }
      let matchedOrAs = false;
      let everyNone = true;
      for (const test of tests) {
        const entry = entryOf(file, test);
        const matched = titles.has(test);
        if (!matched && entry === undefined) find("unaccounted", file, test, "no web test of this name in its row's files, and no entry of the map");
        if (matched || targetsOf(entry) !== undefined) matchedOrAs = true;
        if (matched || entry === undefined || targetsOf(entry) !== undefined) everyNone = false;
      }
      for (const [test, entry] of Object.entries(map[file] ?? {})) {
        if (test === EVERY || tests.includes(test)) checkEntry(file, test, entry);
        else find("map-stale", file, test, "the map has an entry for it and the file holds no test of this name");
      }
      if (row.state === "none" && matchedOrAs) find("state-none", file, null, "its row reads `none` and a test of it has a web test, by its name or by an `as` of the map");
      if (row.state === "done" && tests.length > 0 && everyNone) find("state-none", file, null, "its row reads `done` and every test of it is `none` in the map");
    }
    // Within a file by rule, in the rules' order, whatever order they were found in.
    const ofTheFile = findings.splice(before);
    findings.push(...ofTheFile.sort((a, b) => RULES.indexOf(a.rule) - RULES.indexOf(b.rule)));
  }
  for (const row of rows) {
    if (!Object.hasOwn(snapshot.core, row.file)) find("stale-row", row.file, null, "the ledger has a row for it and the snapshot holds no test of such a file");
  }
  for (const file of Object.keys(map)) {
    if (!Object.hasOwn(snapshot.core, file)) find("map-stale", file, null, "the map names it and the snapshot holds no test of such a file");
  }

  // The UI tests, by file.
  for (const [file, held] of Object.entries(snapshot.ui)) {
    const row = ui.find((one) => one.file === file);
    if (row === undefined) find("ui-no-row", file, null, "the file holds " + String(held) + " UI tests and the ledger's second table has no row for it");
    else {
      if (row.tests !== held) find("ui-count", file, null, "its row counts " + String(row.tests) + " tests and the file holds " + String(held));
      for (const spec of row.specs) {
        if (titlesOf(spec) === null) find("ui-spec-missing", file, null, "its row names `" + spec + "`, which is not there");
      }
    }
  }
  for (const row of ui) {
    if (!Object.hasOwn(snapshot.ui, row.file)) find("ui-count", row.file, null, "its row counts " + String(row.tests) + " tests and the snapshot holds no test of such a file");
  }
  return findings;
}

/**
 * How many findings each file has, by file in order of name. A file with
 * none is not named.
 * @param {Finding[]} findings
 * @returns {Record<string, number>}
 */
function countsByFile(findings) {
  /** @type {Record<string, number>} */
  const counts = {};
  for (const file of [...new Set(findings.map((finding) => finding.file))].sort()) counts[file] = findings.filter((finding) => finding.file === file).length;
  return counts;
}

/**
 * What `check` is given for the tree as committed under web/: the snapshot,
 * the rows of the ledger's two tables, the map, and the titles of a file by its path from web/
 * (null where it is not there). `report` and test/ledger.test.ts both read
 * through here, so that the one says what the other holds.
 * @param {string} webRoot
 * @returns {Checked}
 */
export function committed(webRoot) {
  /** @type {(path: string) => string} */
  const read = (path) => readFileSync(join(webRoot, path), "utf8");
  /** @type {Map<string, string[] | null>} */
  const kept = new Map();
  const ledger = parseLedger(read(LEDGER));
  return {
    snapshot: JSON.parse(read(SNAPSHOT)),
    rows: ledger.core,
    ui: ledger.ui,
    map: JSON.parse(read(MAP)),
    titlesOf(path) {
      if (!kept.has(path)) kept.set(path, statSync(join(webRoot, path), { throwIfNoEntry: false })?.isFile() === true ? webTitles(read(path)) : null);
      return kept.get(path) ?? null;
    },
  };
}

// ---------------------------------------------------------------------------
// The two commands

/**
 * @param {string} webRoot
 * @returns {string}
 */
function writeSnapshot(webRoot) {
  const snapshot = takeSnapshot(resolve(webRoot, ".."));
  mkdirSync(dirname(join(webRoot, SNAPSHOT)), { recursive: true });
  writeFileSync(join(webRoot, SNAPSHOT), JSON.stringify(snapshot, null, 2) + "\n");
  const core = Object.values(snapshot.core);
  const ui = Object.values(snapshot.ui);
  return SNAPSHOT + ": " + String(core.reduce((sum, tests) => sum + tests.length, 0)) + " tests of core in " + String(core.length) + " files, "
    + String(ui.reduce((sum, count) => sum + count, 0)) + " tests of ui in " + String(ui.length) + " files, at " + (snapshot.commit === "" ? "no commit" : snapshot.commit);
}

/**
 * The findings by file, each file with its count; then the count by rule and
 * the totals. A ledger that is closed has no finding line.
 * @param {string} webRoot
 * @param {string[]} files
 * @returns {string}
 */
function report(webRoot, files) {
  const input = committed(webRoot);
  const known = new Set([
    ...Object.keys(input.snapshot.core), ...input.rows.map((row) => row.file), ...Object.keys(input.map),
    ...Object.keys(input.snapshot.ui), ...input.ui.map((row) => row.file),
  ]);
  for (const file of files) if (!known.has(file)) throw new Error("no Swift file of the snapshot, the ledger or the map is named " + file);
  const findings = check(input).filter((finding) => files.length === 0 || files.includes(finding.file));
  const counts = countsByFile(findings);
  /** @type {string[]} */
  const lines = [];
  for (const [file, count] of Object.entries(counts)) {
    lines.push(file + ": " + String(count));
    for (const finding of findings.filter((one) => one.file === file)) lines.push("  " + finding.rule + (finding.test === null ? "" : " " + finding.test) + ": " + finding.says);
  }
  const byRule = RULES.map((rule) => [rule, findings.filter((finding) => finding.rule === rule).length]).filter(([, count]) => count !== 0);
  lines.push("by rule: " + (byRule.length === 0 ? "none" : byRule.map(([rule, count]) => String(rule) + " " + String(count)).join(", ")));
  lines.push("total: " + String(findings.length) + " findings in " + String(Object.keys(counts).length) + " files; unaccounted: "
    + String(findings.filter((finding) => finding.rule === "unaccounted").length));
  return lines.join("\n");
}

const program = process.argv[1];
if (program !== undefined && realpathSync(program) === fileURLToPath(import.meta.url)) {
  const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const [command, ...rest] = process.argv.slice(2);
  try {
    if (command === "snapshot" && rest.length === 0) console.log(writeSnapshot(webRoot));
    else if (command === "report") console.log(report(webRoot, rest));
    else throw new Error("usage: node scripts/ledger.mjs snapshot | report [<Swift file> ...]");
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}
