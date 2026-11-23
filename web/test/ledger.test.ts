// The port ledger's own rule (the foundation plan's Conventions): one row for
// each Swift test file, whose State is `done`, `part` or `none`. A row is
// | file | tests | web counterpart | state | note |.
import { describe, expect, it } from "vitest";
import { check, committed, owedBy, parseLedger, RULES, swiftTests, takeSnapshot, uiTests, webTitles } from "../scripts/ledger.mjs";
import type { Finding, LedgerRow, Snapshot } from "../scripts/ledger.mjs";
import { exists, readText, repoRoot, webRoot } from "./support/node";

type Checked = Parameters<typeof check>[0];

interface Row { file: string; tests: string; state: string; note: string }

function rows(): Row[] {
  return readText("test/PORT-LEDGER.md").split("\n").filter((line) => line.startsWith("| `")).map((line) => {
    const cells = line.slice(2, -2).split(" | ");
    return { file: cells[0] ?? "", tests: cells[1] ?? "", state: cells[3] ?? "", note: cells.slice(4).join(" | ") };
  });
}

describe("the port ledger", () => {
  it("everyRowNamesASwiftTestFileOnceWithAStateOfTheThree", () => {
    const all = rows();
    expect(all.length).toBeGreaterThan(40);
    for (const row of all) {
      expect(row.file, row.file).toMatch(/^`[A-Za-z0-9]+Tests\.swift`$/);
      expect(row.tests, row.file).toMatch(/^\d+$/);
      expect(["done", "part", "none"], row.file).toContain(row.state);
      expect(row.note, row.file).not.toBe("");
    }
    expect(new Set(all.map((row) => row.file)).size).toBe(all.length);
  });

  // The coordinator's ruling on the parked finding of Task 11: nothing of
  // PairingContractTests.swift is owed, so its row is `done`, as the
  // definition gives, whatever the task's brief gave the row.
  it("theRowOfThePairingContractTestsReadsDone", () => {
    const row = rows().find((one) => one.file === "`PairingContractTests.swift`");
    expect(row?.state).toBe("done");
    expect(row?.note).toContain("Nothing of this file is owed");
    expect(row?.note).not.toMatch(/it reads `part`|the coordinator's to settle/);
  });
});

// The ledger held name by name (W7, Task 1; the plan's decision 1). A row
// that reads `done` says every `@Test` of its file has a web test of its
// name, and until this task nothing read the names. scripts/ledger.mjs does:
// test/ledger/swift-tests.json holds the Swift tests' names as they stand, a
// name is accounted for by a web test of its title in its row's files or by
// an entry of test/ledger/map.json, and test/ledger/owed.json counts what
// each file still owes, which this file holds to the number in both
// directions until Task 43 closes the last and removes the count.
const REASON = "The terminal's act, by the design's 5.5: no web test.";

function base(): Checked {
  const titles: Record<string, string[]> = { "test/a.test.ts": ["one", "two"], "test/b.test.ts": ["held"] };
  return {
    snapshot: { commit: "", core: { "ATests.swift": ["one", "two"] }, ui: {} },
    rows: [{ file: "ATests.swift", tests: 2, counterparts: ["test/a.test.ts"], state: "done", note: "a note" }],
    map: {},
    titlesOf: (path) => titles[path] ?? null,
  };
}

function rowOf(input: Checked, change: Partial<LedgerRow>): LedgerRow[] {
  return input.rows.map((row) => ({ ...row, ...change }));
}

function rulesOf(findings: Finding[]): string[] {
  return findings.map((finding) => finding.rule);
}

// The findings of the committed inputs, one line each, by file.
function listed(findings: Finding[]): string[] {
  return findings.map((finding) => finding.file + ": " + finding.rule + (finding.test === null ? "" : " " + finding.test) + ": " + finding.says);
}

describe("the ledger's check (W7, Task 1)", () => {
  it("swiftTestsReadsEveryFormOfTheAttribute", () => {
    const text = [
      "@Test func plain() {}",
      '@Test("a name") func named() throws {}',
      "@Test(arguments: [(1, 2)])",
      "func given(a: Int, b: Int) {}",
      "func helper() {}",
    ].join("\n");
    expect(swiftTests(text)).toEqual(["plain", "named", "given"]);
    // The forms the Swift files hold beside those: a trait, an attribute and a
    // modifier between, and a name in words that holds a bracket and `func`.
    const others = [
      "    @Test(.timeLimit(.minutes(1))) func timed() async throws {}",
      "    @MainActor @Test func onTheMainActor() {}",
      "    @Test(arguments: AttachTerminal.shells)",
      "    nonisolated func givenAShell(shell: AttachTerminal.Shell) async throws {}",
      '    @Test("the func of a ) bracket") func inWords() {}',
      "    private func notATest() {}",
    ].join("\n");
    expect(swiftTests(others)).toEqual(["timed", "onTheMainActor", "givenAShell", "inWords"]);
    expect(swiftTests("func helper() {}\n")).toEqual([]);
    expect(uiTests("    func testOne() {}\n    func testTwo() throws {}\n    func helper() {}\n")).toBe(2);
  });

  it("webTitlesReadsALiteralFirstArgumentAndNothingElse", () => {
    const text = [
      'it("double", () => {});',
      "it('single', () => {});",
      "test(`backtick`, () => {});",
      "it(`a ${name} template`, () => {});",
      'it.each([1, 2])("each %i", (n) => {});',
      "const text = 'it(\"lookAlike\", () => {})';",
    ].join("\n");
    expect(webTitles(text)).toEqual(["double", "single", "backtick", "each %i"]);
    // The other forms of a call, as the tests of this tree write them.
    const forms = [
      'it.skip("skipped", () => {});',
      'test.skip("skippedToo", () => {});',
      'test.fixme("owed", () => {});',
      'test.each(ROWS)("eachRow: $name", (row) => {});',
      'it.each<Held>(["a", "b"])("eachTyped (%s)", (at) => {});',
      'it.runIf(ON_MAC)("onAMac", () => {});',
      'it(\n  "onTheNextLine",\n  () => {},\n);',
      'it("an escape \\u00B7 and a quote \\" kept", () => {});',
    ].join("\n");
    expect(webTitles(forms)).toEqual([
      "skipped", "skippedToo", "owed", "eachRow: $name", "eachTyped (%s)", "onAMac", "onTheNextLine", "an escape \u00B7 and a quote \" kept",
    ]);
    // And what is no title: a call in a comment or in a template; a method of
    // the name, here of a regular expression whose backtick opens no template
    // (or the test after them all would be lost in it); a first argument that
    // is not one literal; and a call that is no test's.
    const none = [
      '// it("inAComment", () => {});',
      '/* test("inABlockComment", () => {}); */',
      'const drawn = `it("inATemplate", () => ${body})`;',
      'expect(/`/.test("aMethodOfTheName")).toBe(true);',
      'const it = items[0]; show(it); other.it("aMethod");',
      'it("joined" + name, () => {});',
      "it(name, () => {});",
      'test.describe("aGroup", () => {});',
      'test.skip(project !== "chromium-desktop", "a reason");',
      'test.step("aStep", async () => {});',
    ].join("\n");
    expect(webTitles(none)).toEqual([]);
    expect(webTitles(none + '\nit("afterThemAll", () => {});')).toEqual(["afterThemAll"]);
  });

  it("parseLedgerReadsTheRowsOfBothTables", () => {
    const text = [
      "# The port ledger",
      "",
      "| Swift test file | Tests | Web counterpart | State | Note |",
      "|---|---|---|---|---|",
      "| `ATests.swift` | 2 | `test/a.test.ts`, `test/b.test.ts` | done | A note | with a bar. |",
      "| `BTests.swift` | 13 | (none) | none | Native only. |",
      "",
      "A paragraph with `a.swift` | in it.",
    ];
    expect(parseLedger(text.join("\n"))).toEqual({
      core: [
        { file: "ATests.swift", tests: 2, counterparts: ["test/a.test.ts", "test/b.test.ts"], state: "done", note: "A note | with a bar." },
        { file: "BTests.swift", tests: 13, counterparts: [], state: "none", note: "Native only." },
      ],
      ui: [],
    });
    const ui = [
      "",
      "## The UI tests",
      "",
      "| Swift UI test file | Tests | Specs | Note |",
      "|---|---|---|---|",
      "| `StreamUITests.swift` | 8 | `e2e/stream.spec.ts`, `e2e/parity.spec.ts` | By file. |",
      "| `MacUITests.swift` | 13 | (none) | The Mac's own. |",
    ];
    const both = parseLedger(text.concat(ui).join("\n"));
    expect(both.core.map((row) => row.file)).toEqual(["ATests.swift", "BTests.swift"]);
    expect(both.ui).toEqual([
      { file: "StreamUITests.swift", tests: 8, specs: ["e2e/stream.spec.ts", "e2e/parity.spec.ts"], note: "By file." },
      { file: "MacUITests.swift", tests: 13, specs: [], note: "The Mac's own." },
    ]);
  });

  it("checkFindsEachRule", () => {
    expect(check(base())).toEqual([]);
    const planted: [rule: string, input: Checked, file: string, test: string | null][] = [
      ["no-row", { ...base(), snapshot: { commit: "", core: { "ATests.swift": ["one", "two"], "BTests.swift": ["x", "y"] }, ui: {} } }, "BTests.swift", null],
      ["stale-row", { ...base(), rows: [...base().rows, { file: "GoneTests.swift", tests: 4, counterparts: ["test/gone.test.ts"], state: "half", note: "n" }] },
        "GoneTests.swift", null],
      ["count", { ...base(), rows: rowOf(base(), { tests: 3 }) }, "ATests.swift", null],
      ["state", { ...base(), rows: rowOf(base(), { state: "half" }) }, "ATests.swift", null],
      ["counterpart-missing", { ...base(), rows: rowOf(base(), { counterparts: ["test/a.test.ts", "test/gone.test.ts"] }) }, "ATests.swift", null],
      ["unaccounted", { ...base(), titlesOf: (path) => (path === "test/a.test.ts" ? ["one"] : null) }, "ATests.swift", "two"],
      ["map-target", { ...base(), map: { "ATests.swift": { two: { as: ["test/b.test.ts#held", "test/b.test.ts#notHeld"] } } } }, "ATests.swift", "two"],
      ["map-target", { ...base(), map: { "ATests.swift": { two: { as: ["test/gone.test.ts#held"] } } } }, "ATests.swift", "two"],
      ["map-reason", { ...base(), map: { "ATests.swift": { two: { none: "The terminal's act" } } } }, "ATests.swift", "two"],
      ["map-stale", { ...base(), map: { "ATests.swift": { three: { none: REASON } } } }, "ATests.swift", "three"],
      ["map-stale", { ...base(), map: { "GoneTests.swift": { "*": { none: REASON } } } }, "GoneTests.swift", null],
      ["state-none", { ...base(), rows: rowOf(base(), { state: "none", counterparts: [] }),
        map: { "ATests.swift": { "*": { none: REASON }, two: { as: ["test/b.test.ts#held"] } } } }, "ATests.swift", null],
      ["state-none", { ...base(), rows: rowOf(base(), { counterparts: [] }), map: { "ATests.swift": { "*": { none: REASON } } } }, "ATests.swift", null],
    ];
    for (const [rule, input, file, test] of planted) {
      const findings = check(input);
      expect(rulesOf(findings), rule).toEqual([rule]);
      expect([findings[0]?.file, findings[0]?.test], rule).toEqual([file, test]);
      expect(findings[0]?.says, rule).not.toBe("");
    }
    // Ten rules, each planted, and no other.
    expect([...new Set(planted.map(([rule]) => rule))]).toEqual([...RULES]);
    expect(RULES).toHaveLength(10);
  });

  it("aTestIsAccountedForByItsNameInTheRowsFilesOrByTheMap", () => {
    const input: Checked = {
      ...base(),
      snapshot: { commit: "", core: { "ATests.swift": ["one", "two", "three"] }, ui: {} },
      rows: rowOf(base(), { tests: 3 }),
      titlesOf: (path) => (path === "test/a.test.ts" ? ["one"] : path === "test/b.test.ts" ? ["held"] : null),
      map: { "ATests.swift": { two: { as: ["test/b.test.ts#held"] }, "*": { none: REASON } } },
    };
    expect(check(input)).toEqual([]);
    const withoutTheStar = check({ ...input, map: { "ATests.swift": { two: { as: ["test/b.test.ts#held"] } } } });
    expect(rulesOf(withoutTheStar)).toEqual(["unaccounted"]);
    expect([withoutTheStar[0]?.file, withoutTheStar[0]?.test]).toEqual(["ATests.swift", "three"]);
    // A title in a file the row does not name accounts for nothing: `held` is b's, and the row names a alone.
    const heldElsewhere = check({ ...input, snapshot: { commit: "", core: { "ATests.swift": ["one", "two", "held"] }, ui: {} }, map: { "ATests.swift": { two: { as: ["test/b.test.ts#held"] } } } });
    expect([rulesOf(heldElsewhere), heldElsewhere[0]?.test]).toEqual([["unaccounted"], "held"]);
  });

  it("theSnapshotIsTheSwiftFilesAsTheyStand", () => {
    if (!exists(repoRoot + "/app/AgentInboxCore/Tests")) return;
    const kept = JSON.parse(readText("test/ledger/swift-tests.json")) as Snapshot;
    const now = takeSnapshot(repoRoot);
    expect(Object.keys(now.core)).toEqual(Object.keys(kept.core));
    for (const file of Object.keys(now.core)) expect(now.core[file], file).toEqual(kept.core[file]);
    expect(now.ui).toEqual(kept.ui);
    expect(Object.keys(kept).sort()).toEqual(["commit", "core", "ui"]);
    expect(kept.commit).toMatch(/^[0-9a-f]{40}$/);
  }, 60000);

  it("everySwiftTestIsAccountedFor", () => {
    const owed = JSON.parse(readText("test/ledger/owed.json")) as Record<string, number>;
    const findings = check(committed(webRoot));
    const found = owedBy(findings);
    const off = [...new Set([...Object.keys(owed), ...Object.keys(found)])].sort().filter((file) => (owed[file] ?? 0) !== (found[file] ?? 0));
    expect(off.flatMap((file) => [
      file + ": test/ledger/owed.json holds it to " + String(owed[file] ?? 0) + " and it has " + String(found[file] ?? 0),
      ...listed(findings.filter((finding) => finding.file === file)),
    ])).toEqual([]);
    // No entry of 0: a file that owes nothing is not named.
    expect(Object.entries(owed).filter(([, count]) => !(Number.isInteger(count) && count > 0))).toEqual([]);
  }, 60000);

  it("aTestTakenOutOfTheMapIsFound", () => {
    const input = committed(webRoot);
    const before = check(input);
    const clean = Object.keys(input.snapshot.core).find((file) => !before.some((finding) => finding.file === file));
    const name = clean === undefined ? undefined : input.snapshot.core[clean]?.[0];
    if (clean === undefined || name === undefined) throw new Error("no Swift file of the snapshot is without a finding");
    // The name arrives in the Swift file and in its row's count, and nowhere else.
    const after = check({
      ...input,
      snapshot: { ...input.snapshot, core: { ...input.snapshot.core, [clean]: [...(input.snapshot.core[clean] ?? []), name + "Again"] } },
      rows: input.rows.map((row) => (row.file === clean ? { ...row, tests: row.tests + 1 } : row)),
    });
    expect(after).toHaveLength(before.length + 1);
    const more = after.filter((finding) => !listed(before).includes(listed([finding])[0] ?? ""));
    expect(more).toEqual([{ rule: "unaccounted", file: clean, test: name + "Again", says: more[0]?.says }]);
  }, 60000);
});
