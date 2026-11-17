// What must not compile (7.6 item 4; W2's Review Focus 1): an answer takes
// the version that was shown, a Shown<Item>, which the copies alone make. The
// file test/types/shown.typetest.ts hands the function that takes one a
// stored item, an object that only looks like a shown version and a copy of
// one, each under an expectation that the line errs. The file is compiled
// with the project and never run. An expectation whose line compiles after
// all is itself an error (TS2578), so the compile fails the day one of the
// three is let through; and the three are counted, so that one taken out
// whole, its line with it, is missed too.
import { describe, expect, it } from "vitest";
import { nodePath, readText, run, webRoot } from "../support/node";

describe("what must not compile", () => {
  // The compile is judged before the count, so that a line which errs with no
  // expectation over it fails here on the compiler's own words.
  it("aStoredItemIsNoArgumentOfAnAnswer", () => {
    const done = run(nodePath, ["node_modules/typescript/bin/tsc", "--noEmit"], { cwd: webRoot });
    expect(done.stdout + done.stderr).toBe("");                     // an expectation that no longer errs fails the compile
    expect(done.status).toBe(0);
    expect(readText("test/types/shown.typetest.ts").split("@ts-expect-error").length - 1).toBe(3);
  }, 180000);
});
