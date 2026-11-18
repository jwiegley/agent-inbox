// What a row's press is made on, and where it goes (the design, 7.6 item 4;
// the screens' review, U4, U5 and U16): the version of the row as it is
// drawn, made at the press by copies that are not kept. The tests are this
// plan's own, over the wire samples.
import { describe, expect, it } from "vitest";
import { digestOfItem } from "../../../src/core/digest";
import { ItemCopies } from "../../../src/core/item/copies";
import { rowVersion } from "../../../src/core/stream/rowWrites";
import { decodeItem } from "../../../src/core/wire/item";
import type { Item, ItemOption } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { fixture } from "../../support/node";

// A decoded sample, with the keys of `overrides` in place of its own.
function item(name: string, overrides: Partial<Item> = {}): Item {
  return { ...decodeItem(parseJson(fixture(name))), ...overrides };
}

describe("the version a row's press is made on (U5, U16)", () => {
  // The stream's screen kept one ItemCopies for as long as it stood, and let
  // a version go only at the next press: a Positron row's fetched title, ask
  // and options stayed in the page through the cover and the idle purge.
  // Each press now has its own copies, which nothing keeps.
  it("aRowsVersionIsMadeAnewAtEachPressAndFrozenOnNoneBeforeIt", async () => {
    const v1 = item("c17-poll");
    const v2: Item = { ...v1, rev: v1.rev + 1, ask: "Drop the staging tables too?", display_digest: "a".repeat(64) };
    const first = rowVersion(v1);
    // It is the item as drawn: a copy of its own, whose digest is the words' own.
    expect(first.item).toEqual(v1);
    expect(first.item).not.toBe(v1);
    expect(await digestOfItem(first.item)).toBe(v1.display_digest);
    // The row was drawn anew from a newer version: the press is made on that, never on the one an earlier press was made on,
    // which copies that are kept would hold to (the item screen's rule, S6.8).
    expect(rowVersion(v2).item.ask).toBe("Drop the staging tables too?");
    const kept = new ItemCopies();
    kept.show(v1);
    expect(kept.show(v2).item.ask).toBe(v1.ask);
    // And each press has its own.
    expect(rowVersion(v1)).not.toBe(first);
  });

  it("aPositronRowsVersionCarriesItsTextToTheFlowAndIsKeptByNothingHere", () => {
    const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
    const withheld = item("c17-positron");
    const fetched: Item = { ...withheld, withheld: false, ask: text.ask, options: text.options, asker: { ...withheld.asker, title: text.title } };
    const shown = rowVersion(fetched);
    expect([shown.item.ask, shown.item.asker.title]).toEqual(["Retry the shard on gpu-7?", "pos-train"]);
    // The module holds no copies between two presses: the version of the withheld form, asked for next, is that form's own.
    expect(rowVersion(withheld).item.ask).toBeNull();
  });
});
