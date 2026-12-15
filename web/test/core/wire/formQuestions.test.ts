// A form that says all its questions (C1.2, C8.30; J221): what the decoder
// keeps of `form.questions`, what the withheld form and the cache keep of it
// (C1.6; the forms' design, A7), read from the gateway's own vector file.
// Every expected value is written out here or is the file's, never made by
// the code under test.
import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { Cache, cachedForm } from "../../../src/core/store/cache";
import { openDb, requested } from "../../../src/core/store/db";
import { DecodeError } from "../../../src/core/wire/decode";
import { decodeItem, hasUnknownValues, keptForm, withheldForm } from "../../../src/core/wire/item";
import type { JsonObject } from "../../../src/core/wire/json";
import { formItem, formVector, questionWords } from "../../support/formVectors";

const COUNTS = { unread: 1, blocking: 1, rest: 0, badge: 1, check: 0, unreachable: {} };

describe("form.questions on the wire (C1.2, C8.30)", () => {
  it("everyFieldOfAQuestionIsKeptAsItCame", () => {
    const pi = formItem("pi", "whole");
    expect(pi.form).toEqual({ step: 2, steps: 3, review: false, questions: [
      { ask: "Which basket for the picnic?", context: "Before the picnic:\n\nTwo small things.\n\nIt rides on the bicycle.",
        options: [
          { key: "1", label: "Wicker", description: null, recommended: false, enabled: true, disabled_reason: null },
          { key: "2", label: "Canvas", description: "Folds flat.", recommended: false, enabled: true, disabled_reason: null }],
        select: null, typed: false, risk: "routine", done: true, answered: "Wicker" },
      { ask: "Shall I drop the old list of guests?", context: "Before the picnic:\n\nTwo small things.",
        options: [
          { key: "1", label: "Keep it", description: "For next year.", recommended: false, enabled: true, disabled_reason: null },
          { key: "2", label: "Drop it", description: null, recommended: false, enabled: true, disabled_reason: null }],
        select: null, typed: true, risk: "protected", done: false, answered: null },
    ] });
    // An event serves the same questions with no context.
    expect(formItem("pi", "event").form?.questions?.map((question) => question.context)).toEqual([null, null]);
    const claude = formItem("claude", "whole");
    expect(claude.form?.questions?.map((question) => [question.select, question.typed, question.options.length])).toEqual([[null, true, 3], ["many", false, 3], [null, true, 10]]);
    expect(hasUnknownValues(claude)).toBe(false);
  });

  it("aFormWithoutTheKeyReadsAsNull", () => {
    // An older gateway, and an item stored before the key was served: the three keys alone.
    const older = formVector("claude").event;
    const form = older["form"] as JsonObject;
    delete form["questions"];
    expect(decodeItem(older).form).toEqual({ step: 1, steps: 4, review: false, questions: null });
    // And one served as null: a router card's, a review's, a withheld item's.
    expect(formItem("positron", "event").form).toEqual({ step: 1, steps: 4, review: false, questions: null });
  });

  it("aQuestionOutOfItsFormDoesNotDecodeAndIsNamedByItsPlace", () => {
    const bad = formVector("pi").event;
    const questions = (bad["form"] as JsonObject)["questions"] as JsonObject[];
    delete questions[1]?.["typed"];
    let thrown: unknown;
    try { decodeItem(bad); } catch (error) { thrown = error; }
    expect(thrown).toBeInstanceOf(DecodeError);
    expect((thrown as DecodeError).message).toContain("form.questions[1].typed");
    expect((thrown as DecodeError).message).not.toContain("guests");
  });
});

describe("a Positron form's questions on the device (C1.6; A7)", () => {
  it("theWithheldFormHoldsNoQuestion", () => {
    const vector = formVector("positron"), whole = decodeItem(vector.whole);
    expect(whole.form?.questions?.length).toBe(3);
    const withheld = withheldForm(whole);
    expect(withheld.form).toEqual({ step: 1, steps: 4, review: false, questions: null });
    const text = JSON.stringify(withheld);
    for (const word of questionWords(vector.whole)) expect(text.includes(word), word).toBe(false);
    // The item it was given is left as it was.
    expect(whole.form?.questions?.[0]?.ask).toBe("Which paint for the garden shed?");
    // And so the form in which a list keeps an item it was handed with its text.
    expect(keptForm(whole).form?.questions).toBeNull();
  });

  it("theCacheStoresNoWordOfAPositronFormsQuestions", async () => {
    const vector = formVector("positron"), whole = decodeItem(vector.whole);
    expect(cachedForm(whole)?.form).toEqual({ step: 1, steps: 4, review: false, questions: null });
    // Written by a page that served the item with its text, as a gateway that did not withhold would: nothing of a question reaches the store.
    const db = await openDb(new IDBFactory());
    const cache = new Cache(db);
    const written = await cache.applyPage({ items: [whole], next: whole.seq, counts: COUNTS, health: null, roster: [], syncedAt: null }, await cache.stand());
    expect(written.written).toBe(true);
    const stored = JSON.stringify(await requested(db.transaction("cache").objectStore("cache").getAll()));
    expect(stored).toContain(whole.id);
    for (const word of questionWords(vector.whole)) expect(stored.includes(word), word).toBe(false);
  });

  it("aPersonalFormIsCachedWithItsQuestionsAndNoContextOfOne", () => {
    const vector = formVector("claude"), whole = decodeItem(vector.whole);
    expect(whole.form?.questions?.every((question) => question.context !== null)).toBe(true);
    const kept = cachedForm(whole);
    expect(kept?.form?.questions?.map((question) => [question.ask, question.context])).toEqual(
      [["Which paint for the garden shed?", null], ["Which tools go in the crate?", null], ["Which shelf takes the jars?", null]]);
    // The item handed in keeps its contexts.
    expect(whole.form?.questions?.every((question) => question.context !== null)).toBe(true);
  });
});
