// The word by which the list asks for an item's field (J189, CC-166): the Reply of the row of a question that only
// John's words answer, and R on that row, open the item's screen with the field of his answer ready. The list says
// which item; the screen that comes to show it takes the word once and gives its field the focus. The client's own.
import { describe, expect, it } from "vitest";
import { FieldAsked } from "../../../src/core/item/fieldAsked";

describe("the list's word for an item's field", () => {
  it("isTakenOnceByTheScreenOfTheItemItNamesAndByNoOther", () => {
    const word = new FieldAsked();
    expect(word.take("qna:2b3b5c56de32")).toBe(false);
    word.ask("qna:2b3b5c56de32");
    // Another item's screen takes nothing of it, and leaves it for the one it names.
    expect(word.take("qna:9f3c0d1e2a4b")).toBe(false);
    expect([word.take("qna:2b3b5c56de32"), word.take("qna:2b3b5c56de32")]).toEqual([true, false]);
    // A later asking names another item: the earlier one is no longer asked for.
    word.ask("qna:2b3b5c56de32");
    word.ask("qna:9f3c0d1e2a4b");
    expect([word.take("qna:2b3b5c56de32"), word.take("qna:9f3c0d1e2a4b")]).toEqual([false, true]);
  });

  it("aWordNeverTakenIsLetGoWhenItsItemIsShownNoLonger", () => {
    const word = new FieldAsked();
    word.ask("qna:2b3b5c56de32");
    // The screen leaves another item: the word stands.
    word.forget("qna:9f3c0d1e2a4b");
    word.forget("qna:2b3b5c56de32");
    expect(word.take("qna:2b3b5c56de32")).toBe(false);
    // A screen that left one item for the one asked for takes the word as ever.
    word.ask("qna:2b3b5c56de32");
    word.forget("qna:9f3c0d1e2a4b");
    expect(word.take("qna:2b3b5c56de32")).toBe(true);
  });

  it("eachAskingIsToldSoThatAScreenAlreadyOnTheItemDrawsAgainAndTakesIt", () => {
    const word = new FieldAsked(), told: number[] = [];
    word.asked.subscribe((count) => void told.push(count));
    word.ask("qna:2b3b5c56de32");
    word.ask("qna:2b3b5c56de32");
    expect(told).toHaveLength(2);
    expect(new Set(told).size).toBe(2);
    expect(word.take("qna:2b3b5c56de32")).toBe(true);
    // Taking it tells no one: nothing is drawn for it.
    expect(told).toHaveLength(2);
  });
});
