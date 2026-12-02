// The parity table's own rules (W7, Task 42; the plan's Review Focus 5).
// test/PARITY.md has one line for each row of the native runbooks
// (app/README.md and gateway/README.md), | Row | Applies | Held by | Note |,
// and a line that names a test says that the test holds the row. Nothing read
// those names until this file: a test renamed, moved to another spec or
// removed would leave its row reading `yes` over nothing. So every entry of
// `Held by`, and every such name in a note, is judged here by file and title
// together: one title may stand in two specs, each holding half, and an entry
// names the spec that has it.
import { describe, expect, it } from "vitest";
import { webTitles } from "../scripts/ledger.mjs";
import { exists, readText, repoRoot } from "./support/node";

const TABLE = "test/PARITY.md";
const HEAD = "| Row | Applies | Held by | Note |";

// `<prefix>.<from>` to `<prefix>.<to>`.
function run(prefix: string, from: number, to: number): string[] {
  return Array.from({ length: to - from + 1 }, (_, at) => prefix + "." + String(from + at));
}

// The rows, in the order of the tables they are read from. `T40`, `2A`, `2B`,
// `2D` and `HO` are the tables of app/README.md's "Runbook"; `FM` its "What
// fixture mode cannot run"; `ML` its "The manual list"; `KM` its "The key
// map" (1 the keys its UI test types; 2 Return, Cmd-Return, Cmd-Shift-Return
// and Escape; 3 a modifier lost; 4 a key after a field was tapped; 5 Full
// Keyboard Access); `D` and `L` its two device tables, `D.27a` where that
// table has it, after `D.27`; `G2B`, `G2C` (0 is its "Step 1"), `G2D` (0 is
// its "Step 1") and `GHO` the four runs of gateway/README.md.
const IDS: readonly string[] = [
  "T40.1", "T40.2", ...run("T40.3", 1, 4),
  ...run("2A", 1, 13), ...run("2B", 1, 17), ...run("2D", 1, 15), ...run("HO", 1, 6),
  ...run("FM", 1, 10), ...run("ML", 1, 11), ...run("KM", 1, 5),
  ...run("D", 1, 27), "D.27a", ...run("D", 28, 44), ...run("L", 1, 28),
  ...run("G2B", 1, 9), ...run("G2C", 0, 16), ...run("G2D", 0, 9), ...run("GHO", 1, 7),
];

interface Row { id: string; applies: string; held: string[]; note: string }

// What a cell names between backticks.
function inBackticks(cell: string): string[] {
  return [...cell.matchAll(/`([^`]+)`/g)].map((found) => String(found[1]));
}

// The table's lines: each begins with a bar and an id in backticks. No cell
// holds a bar of its own.
function parse(text: string): Row[] {
  return text.split("\n").filter((line) => line.startsWith("| `")).map((line) => {
    const cells = line.split("|").slice(1, -1).map((cell) => cell.trim());
    const held = cells[2] ?? "";
    return {
      id: (cells[0] ?? "").replace(/^`(.*)`$/, "$1"),
      applies: cells[1] ?? "",
      held: held === "-" ? [] : held.split("; ").map((entry) => entry.replace(/^`(.*)`$/, "$1")),
      note: cells.slice(3).join("|"),
    };
  });
}

// The ids of John's own rows that can hold something: the first cell of each
// line of the tables under web/README.md's "John's rows", but for a row that
// is struck, which nobody runs.
function johnsRows(readme: string): Set<string> {
  const from = readme.indexOf("\n## John's rows\n");
  const end = readme.indexOf("\n## ", from + 1);
  const section = from === -1 ? "" : readme.slice(from, end === -1 ? readme.length : end);
  const ids = new Set<string>();
  for (const line of section.split("\n")) {
    const cells = line.split("|").slice(1, -1).map((cell) => cell.trim());
    const id = cells[0] ?? "";
    if (/^J[A-Z0-9]*(?:\.\d+)?$/.test(id) && !cells.some((cell) => cell.startsWith("Struck"))) ids.add(id);
  }
  return ids;
}

const A_TEST = /^((?:e2e|test)\/[A-Za-z0-9_.\/-]+\.(?:spec|test)\.ts)#(.+)$/;
const A_GATEWAY_FILE = /^gateway\/tests\/test_[a-z0-9_]+\.py$/;
const JOHNS = /^john:(.+)$/;

// What is wrong with each name of the table, one line a name: `<row>: <name>:
// <what>`. An entry of `Held by` is one of the three forms and nothing else;
// in a note, whatever stands in backticks and begins as one of them is judged
// in the same way, and a test file may be named there without a title.
function findings(text: string): string[] {
  const titles = new Map<string, string[] | null>();
  const titlesOf = (path: string): string[] | null => {
    if (!titles.has(path)) titles.set(path, exists(path) ? webTitles(readText(path)) : null);
    return titles.get(path) ?? null;
  };
  const johns = johnsRows(readText("README.md"));
  const wrong = (name: string, inANote: boolean): string | null => {
    const test = A_TEST.exec(name);
    if (test !== null) {
      const path = String(test[1]), found = titlesOf(path);
      if (found === null) return "no file " + path;
      return found.includes(String(test[2])) ? null : "no test of that title in " + path;
    }
    if (name.startsWith("gateway/tests/")) return A_GATEWAY_FILE.test(name) && exists(repoRoot + "/" + name) ? null : "no such file of the gateway's tests";
    const john = JOHNS.exec(name);
    if (john !== null) return johns.has(String(john[1])) ? null : "no row of John's that can be run begins with that id";
    if (inANote && /^(?:e2e|test)\/[A-Za-z0-9_.\/-]+\.(?:spec|test)\.ts$/.test(name)) return exists(name) ? null : "no such file";
    return "not one of the forms `e2e/<file>#<title>`, `test/<file>#<title>`, `gateway/tests/<file>` and `john:<id>`";
  };
  const found: string[] = [];
  for (const row of parse(text)) {
    for (const entry of row.held) {
      const says = wrong(entry, false);
      if (says !== null) found.push(row.id + ": " + entry + ": " + says);
    }
    for (const name of inBackticks(row.note)) {
      if (!/^(?:e2e\/|test\/|gateway\/tests\/|john:)/.test(name)) continue;
      const says = wrong(name, true);
      if (says !== null) found.push(row.id + ": " + name + " (in the note): " + says);
    }
  }
  return found;
}

describe("the parity table (W7, Task 42)", () => {
  it("everyIdHasOneRow", () => {
    expect(IDS.length).toBe(199);
    const text = readText(TABLE);
    expect(text.split("\n").filter((line) => line === HEAD).length, "the one table's head").toBe(1);
    expect(parse(text).map((row) => row.id)).toEqual(IDS);
  });

  it("everyHeldByNamesSomethingThatExists", () => {
    const rows = parse(readText(TABLE));
    // The table names tests, files of the gateway's and rows of John's, each more than once, or this test reads nothing.
    for (const form of [/^e2e\//, /^test\//, /^gateway\/tests\//, /^john:/])
      expect(rows.filter((row) => row.held.some((entry) => form.test(entry))).length, String(form)).toBeGreaterThan(1);
    expect(findings(readText(TABLE))).toEqual([]);
  });

  it("aRowThatAppliesIsHeldBySomething", () => {
    for (const row of parse(readText(TABLE))) {
      expect(["yes", "part", "no"], row.id).toContain(row.applies);
      // A row that applies is held by a test, and not by John's own row alone.
      if (row.applies === "yes") expect(row.held.filter((entry) => !JOHNS.test(entry)), row.id).not.toEqual([]);
      // What is held of a row in part is named, and the note says what is left.
      if (row.applies === "part") expect([row.held.length > 0, row.note !== ""], row.id).toEqual([true, true]);
      // A row that does not apply says why.
      if (row.applies === "no") expect(row.note, row.id).not.toBe("");
    }
  });

  // The fix wave's Task 58, from the whole-branch review's L2, L4, E11, E14
  // and seat E2a's answer 3, and from chunk D's list: the rows that read more
  // than a test held, and the two acts of John's that no row of his named.
  // Each is held here to what it now names, so that the table does not go
  // back to saying it by a later hand.
  it("theRowsTheReviewFoundNarrowerThanTheirWordsSayOnlyWhatIsHeld", () => {
    const rows = new Map(parse(readText(TABLE)).map((row) => [row.id, row]));
    const row = (id: string): Row => {
      const found = rows.get(id);
      if (found === undefined) throw new Error("no row " + id);
      return found;
    };
    // L2, under J91 (2026-12-01): the web client's list holds no arrival and has no pill, so the two rows do not apply to it; an arrival under a
    // pointer, and one while the list is scrolled away, each has a case of its own, which holds that it comes at the list's end.
    const pointer = "e2e/stream.spec.ts#anArrivalWhileAPointerIsDownComesAtTheEndAndNothingHoldsIt";
    const scrolled = "e2e/stream.spec.ts#anArrivalWhileTheListIsScrolledComesAtTheEndAndTheListStandsWhereItStood";
    expect([row("FM.1").applies, row("FM.1").held], "FM.1").toEqual(["no", [pointer, scrolled]]);
    expect([row("FM.2").applies, row("FM.2").held], "FM.2").toEqual(["no", [pointer, scrolled]]);
    for (const id of ["FM.1", "FM.2"]) expect(row(id).note, id).toContain("J91");
    // J100 (2026-12-02): a row whose item leaves under a pointer is gone at once; it is not kept reading its reason until it fades, as the native row is.
    expect([row("FM.3").applies, row("FM.3").note.includes("J100"), row("FM.3").note.includes("not kept reading")], "FM.3").toEqual(["part", true, true]);
    expect(row("D.34").held.slice(0, 2), "D.34").toEqual([pointer, scrolled]);
    // L4: a row narrower than the native one reads `part`, and its note names what no browser does.
    expect([row("D.36").applies, row("D.36").held], "D.36").toEqual(["part", ["e2e/parity.spec.ts#aLinkIsUnderlined"]]);
    expect(row("D.36").note, "D.36").toContain("no test reads the underline of a message's link");
    expect([row("D.43").applies, row("D.43").held], "D.43").toEqual([
      "part", ["e2e/parity.spec.ts#escapeGoesBackAtEveryWidth", "test/core/side/keys.test.ts#escapeIsBackWhereverTheEntryOnTopWasPushed"],
    ]);
    expect(row("D.43").note, "D.43").toContain("no browser presses Escape on a steward's detail or on a topic");
    // E11: step 1 as it now stands, which hides its page past hera's 20 s for a card.
    expect(row("G2C.0").held, "G2C.0").toEqual(["e2e/zzzz-notifier.spec.ts#step1TheNotifierIsOnForThePhoneAndPostsNothingForWhatStood"]);
    expect(row("G2C.0").note, "G2C.0").toContain("hidden for 30 s");
    // E14: row 14 reads the refused call's notice; the phone's own line alone is left to the gateway.
    expect(row("G2C.14").applies, "G2C.14").toBe("part");
    for (const says of ["`Notification answer refused: secret`", "`Notification answer refused: user`", "`Not sent: hera refused the answer`"])
      expect(row("G2C.14").note, "G2C.14").toContain(says);
    expect(row("G2C.14").note, "G2C.14").not.toContain("notice's word are read by no page test");
    // Seat E2a's answer 3: the case's first branch is row 6's own again.
    expect(row("2A.6").applies, "2A.6").toBe("part");
    expect(row("2A.6").note, "2A.6").toContain("proves nothing that `e2e/dialog.spec.ts#row6NoThenChat` does not");
  });

  // Chunk D's list (the ledger's entry of 2026-11-27 07:45): two acts of
  // John's own that no id named. Each has its row under "John's rows", and
  // the rows of the table that left it to nothing name that row.
  it("voiceControlAndTheIconsBadgeAreRowsOfJohns", () => {
    const johns = johnsRows(readText("README.md"));
    expect([johns.has("JD.15"), johns.has("JD.16")]).toEqual([true, true]);
    const rows = parse(readText(TABLE));
    const naming = (id: string): string[] => rows.filter((row) => row.held.includes("john:" + id)).map((row) => row.id);
    expect(naming("JD.15"), "Voice Control itself").toEqual(["FM.10", "ML.5", "D.12"]);
    expect(naming("JD.16"), "the installed app's badge on its icon").toEqual(["L.16"]);
    // And no note of the table says any longer that an act of his has no row.
    for (const row of rows) expect(row.note, row.id).not.toMatch(/no row of (?:John's|his)/);
  });

  it("aRenamedTestIsFound", () => {
    const text = readText(TABLE);
    const first = parse(text)[0];
    const entry = first?.held[0] ?? "";
    const named = A_TEST.exec(entry);
    expect(named, "the first row's first entry names a test").not.toBeNull();
    const path = String(named?.[1]), title = String(named?.[2]);
    // One letter of the title changed, in the one place: the row is named, with the entry as it now reads.
    const renamed = path + "#" + title.slice(0, -1) + (title.endsWith("x") ? "y" : "x");
    expect(findings(text.replace("`" + entry + "`", "`" + renamed + "`"))).toEqual([String(first?.id) + ": " + renamed + ": no test of that title in " + path]);
    // And the title as it stands, under a spec that has no test of it: an entry is a file and a title together.
    const moved = "e2e/smoke.spec.ts#" + title;
    expect(path).not.toBe("e2e/smoke.spec.ts");
    expect(findings(text.replace("`" + entry + "`", "`" + moved + "`"))).toEqual([String(first?.id) + ": " + moved + ": no test of that title in e2e/smoke.spec.ts"]);
  });
});
