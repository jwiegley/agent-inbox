// The port ledger's own rule (the foundation plan's Conventions): one row for
// each Swift test file, whose State is `done`, `part` or `none`. A row is
// | file | tests | web counterpart | state | note |.
import { describe, expect, it } from "vitest";
import { readText } from "./support/node";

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
