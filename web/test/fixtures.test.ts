// The copied files of test/fixtures: the fifty wire samples of the native
// app's fixtures, and the gateway's two digest fixtures. Each is its source
// byte for byte for as long as the source is in the checkout. The two files
// beside them, canonical_differential.json and digest_differential.json, are
// not copies: the scripts of their names under test/support made them with
// the gateway's own Python (web/README.md), and canonical.test.ts and
// digest.test.ts read them.
import { describe, expect, it } from "vitest";
import { exists, listFiles, readBytes, repoRoot, sha256Hex } from "./support/node";

// Where the copies came from, named from the repository's root.
const SAMPLES = "app/AgentInboxCore/Sources/AgentInboxFixtures/Resources";
const DIGESTS = "gateway/tests/fixtures";

describe("the copied fixtures", () => {
  it("thereAreFiftySamples", () => {
    expect(listFiles("test/fixtures/wire").length).toBe(50);
  });

  // After the archive app/ is gone and the copies stand alone: a copy whose source is not there is compared with nothing.
  it("eachCopyIsItsSourceWhileTheSourceExists", () => {
    const copies: [string, string][] = [
      ...listFiles("test/fixtures/wire").map((name): [string, string] => ["test/fixtures/wire/" + name, SAMPLES + "/" + name]),
      ["test/fixtures/digest/digest_vectors.json", DIGESTS + "/digest_vectors.json"],
      ["test/fixtures/digest/item_d1.json", DIGESTS + "/item_d1.json"],
    ];
    expect(copies.length).toBe(52);
    for (const [copy, from] of copies) {
      const source = repoRoot + "/" + from;
      if (exists(source)) expect(sha256Hex(readBytes(copy)), copy).toBe(sha256Hex(readBytes(source)));
    }
  });
});
