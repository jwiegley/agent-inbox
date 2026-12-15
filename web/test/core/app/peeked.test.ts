// The items a hidden page's listener brought (J224; src/core/app/peeked.ts):
// what is kept of each, a Positron item's above all, which of two snapshots
// stands, and the stream's items as they would stand with them.
import { describe, expect, it } from "vitest";
import { PeekedItems } from "../../../src/core/app/peeked";
import { withheldForm } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { NOTICE, POLL, POSITRON, fetchedPositron, sample } from "../../support/session";

// The words the fetched copy of the Positron poll carries (the sample `positron-text`), and the test's own.
const WORDS = ["pos-train", "Retry the shard on gpu-7?", "Retry", "gpu-7", "SHARD CONTEXT WORDS", "rm -rf shard", "TYPED CONDITION", "LIVE LINE WORDS"];

describe("the items a hidden page's listener brought (J224)", () => {
  // C1.6: nothing a hidden page keeps holds a word of a Positron session, whatever the stream carried.
  it("aPositronItemIsKeptWithheldWhateverTheStreamCarriedAndWhateverItSaysOfItself", () => {
    const fetched = fetchedPositron("SHARD CONTEXT WORDS");
    const loud: Item = { ...fetched, command: { text: "rm -rf shard", warning: null, clipped: false },
      answer: fetched.answer === null ? null : { ...fetched.answer, text: "TYPED CONDITION", condition: "TYPED CONDITION" } };
    // One that says it is withheld and carries its words all the same.
    const lying: Item = { ...loud, withheld: true, seq: loud.seq + 1 };
    for (const item of [fetched, loud, lying]) {
      const peeked = new PeekedItems();
      expect(peeked.take(item, null)).toBe(true);
      const kept = peeked.get(item.id);
      expect(kept).toEqual(withheldForm(item));
      expect([kept?.withheld, kept?.ask, kept?.options, kept?.asker.title, kept?.context, kept?.command]).toEqual([true, null, null, null, null, null]);
      const spelt = JSON.stringify([kept, peeked.over(new Map(), () => null)]);
      for (const word of WORDS) expect(spelt.includes(word), word).toBe(false);
      // What it was handed is left as it came: the copy shares nothing with it.
      expect(item.ask).toBe("Retry the shard on gpu-7?");
    }
  });

  it("aPersonalItemIsKeptAsItCameAndTheLaterOfTwoSnapshotsStands", () => {
    const peeked = new PeekedItems();
    const first = sample(POLL, { seq: 2000, rev: 2 }), later = sample(POLL, { seq: 2005, rev: 3, ask: "Asked again?" });
    expect([peeked.size, peeked.get(POLL)]).toEqual([0, null]);
    expect(peeked.take(later, null)).toBe(true);
    expect(peeked.take(first, null), "an earlier snapshot after a later one").toBe(false);
    expect([peeked.get(POLL), peeked.size]).toEqual([later, 1]);
    // And none that is earlier than what the session holds of the item.
    const other = new PeekedItems();
    expect(other.take(first, later)).toBe(false);
    expect(other.take(sample(POLL, { seq: 2005, rev: 3 }), later), "the snapshot the session holds, come again").toBe(true);
    other.clear();
    expect([other.size, other.get(POLL)]).toEqual([0, null]);
  });

  it("theStreamsItemsStandWithEachPeekedOneInItsPlaceOrOutOfIt", () => {
    const held = new Map([[POLL, sample(POLL)], [NOTICE, sample(NOTICE)]]);
    const stored = (id: string): Item | null => held.get(id) ?? null;
    const peeked = new PeekedItems();
    // One that is new, one that changed, and one that left the stream.
    const came = sample(POSITRON, { seq: 3001 }), changed = sample(POLL, { seq: 3002, rev: 7 }), left = sample(NOTICE, { seq: 3003, stream: null, state: "read" });
    for (const item of [came, changed, left]) peeked.take(item, stored(item.id));
    expect(peeked.over(held, stored).map((item) => [item.id, item.rev])).toEqual([[POLL, 7], [POSITRON, came.rev]]);
    expect([...held.keys()], "the session's own items are not touched").toEqual([POLL, NOTICE]);
    // Once the session holds a snapshot as late, the engine's own events having brought it, the peeked one is passed over.
    held.set(POLL, sample(POLL, { seq: 3002, rev: 7, ask: "The engine's copy?" }));
    held.delete(NOTICE);
    held.set(POSITRON, sample(POSITRON, { seq: 3009, rev: 12 }));
    const settled = (id: string): Item | null => (id === NOTICE ? left : held.get(id) ?? null);
    expect(peeked.over(held, settled).map((item) => [item.id, item.rev, item.ask])).toEqual([[POLL, 7, "The engine's copy?"], [POSITRON, 12, null]]);
  });
});
