// The files of test/fixtures: the forty-eight wire samples (taken from the native
// app's fixtures before its archive, tag native-final), and the copies of the
// gateway's two digest fixtures, each its source byte for byte. The two files
// beside them, canonical_differential.json and digest_differential.json, are
// not copies: the scripts of their names under test/support made them with
// the gateway's own Python (web/README.md), and canonical.test.ts and
// digest.test.ts read them.
//
// test/fixtures/web holds the wire samples that are the web client's own: a
// shape the gateway serves that none of the forty-eight holds. pi-goal-draft.json
// is Pi's goal draft as `shape_card` of gateway/agent_inbox/shape/cards.py
// makes it of the snapshot of gateway/tests/test_cards.py's PI_GOAL (the
// pane's rows 1, 2 and 3, of which 2, `Continue chatting`, is an escape): a
// routine yes/no whose options are keyed 1 and 3. Its digest is the
// gateway's display_digest of it.
import { describe, expect, it } from "vitest";
import { digestOfItem } from "../src/core/digest";
import { decodeItem, hasUnknownValues } from "../src/core/wire/item";
import { parseJson } from "../src/core/wire/json";
import { listFiles, readBytes, repoRoot, sha256Hex, webSample } from "./support/node";

// Where the copies came from, named from the repository's root.
const DIGESTS = "gateway/tests/fixtures";

describe("the copied fixtures", () => {
  it("thereAreFortyEightSamples", () => {
    expect(listFiles("test/fixtures/wire").length).toBe(48);
  });

  it("eachCopyIsItsSourceWhileTheSourceExists", () => {
    const copies: [string, string][] = [
      ["test/fixtures/digest/digest_vectors.json", DIGESTS + "/digest_vectors.json"],
      ["test/fixtures/digest/item_d1.json", DIGESTS + "/item_d1.json"],
    ];
    expect(copies.length).toBe(2);
    for (const [copy, from] of copies) {
      const source = repoRoot + "/" + from;
      expect(sha256Hex(readBytes(copy)), copy).toBe(sha256Hex(readBytes(source)));
    }
  });

  // The web client's own sample is ASCII, reads whole, and carries the digest of its own document.
  it("theGoalDraftIsARoutineYesNoKeyedOneAndThree", async () => {
    expect(listFiles("test/fixtures/web")).toEqual(["pi-goal-draft.json"]);
    expect([...readBytes("test/fixtures/web/pi-goal-draft.json")].every((byte) => byte === 0x0a || (byte >= 0x20 && byte <= 0x7e))).toBe(true);
    const draft = decodeItem(parseJson(webSample("pi-goal-draft")));
    expect([draft.kind, draft.source, draft.asker.tool, draft.risk.level, draft.marks.needs_pane, hasUnknownValues(draft)]).toEqual(
      ["yesno", "goal-draft", "pi", "routine", null, false]);
    expect((draft.options ?? []).map((option) => [option.key, option.label, option.enabled])).toEqual(
      [["1", "Confirm \u2014 create this goal now \u2605", true], ["3", "Cancel \u2014 discard this draft", true]]);
    expect(await digestOfItem(draft)).toBe(draft.display_digest);
  });
});
