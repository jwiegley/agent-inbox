// What must not compile (7.6 item 4; W2's Review Focus 1): an answer takes
// the version that was shown, a Shown<Item>, which the copies alone make. The
// file test/types/shown.typetest.ts hands a stored item, an object that only
// looks like a shown version and a copy of one, each under an expectation
// that the line errs, to a function of its own that takes a shown version,
// and then to each of the real functions that send or keep an answer:
// AnswerFlow's answer, reply, heldChat and write, Outbox.enqueueAnswer and
// InboxSession.swipeAnswer, so that the day one of their signatures is
// loosened the compile fails. The file is compiled with the project and
// never run. An expectation whose line compiles after all is itself an error
// (TS2578), so the compile fails the day one of them is let through; and
// they are counted, three for each of the seven functions, so that one taken
// out whole, its line with it, is missed too.
import { describe, expect, it } from "vitest";
import { nodePath, readText, run, webRoot } from "../support/node";

describe("what must not compile", () => {
  // The compile is judged before the count, so that a line which errs with no
  // expectation over it fails here on the compiler's own words.
  it("aStoredItemIsNoArgumentOfAnAnswer", () => {
    const done = run(nodePath, ["node_modules/typescript/bin/tsc", "--noEmit"], { cwd: webRoot });
    expect(done.stdout + done.stderr).toBe("");                     // an expectation that no longer errs fails the compile
    expect(done.status).toBe(0);
    expect(readText("test/types/shown.typetest.ts").split("@ts-expect-error").length - 1).toBe(21);
  }, 180000);
});
