// The editor of the Why link's question in Settings (John, 2026-12-09, J200:
// "This is the text for the "why" question, although it should be
// customizable in the Settings"): what its field holds at each drawing, what
// a text he leaves in it comes to, and the way back to the build's own
// question. The rule of the text itself is settings/rules.ts's
// (`whyQuestionKept`), held by its own cases.
import { describe, expect, it } from "vitest";
import { WhyEditor } from "../../../src/core/settings/why";
import { WHY_TEXT } from "../../../src/core/stream/glance";
import { settle } from "../../support/clock";

// An editor, with what it saved and what it handed on as a fault.
function editorOf(save?: (question: string | null) => Promise<void>): { editor: WhyEditor; saved: (string | null)[]; faults: unknown[] } {
  const saved: (string | null)[] = [], faults: unknown[] = [];
  const editor = new WhyEditor({
    save: (question) => {
      saved.push(question);
      return save === undefined ? Promise.resolve() : save(question);
    },
    onFault: (error) => void faults.push(error),
  });
  return { editor, saved, faults };
}

describe("the Why question's editor (J200)", () => {
  it("theFieldHoldsTheBuildsOwnQuestionUntilHeHasWrittenOne", () => {
    const { editor, saved } = editorOf();
    expect(editor.drawn(null)).toEqual({ text: WHY_TEXT, own: false });
    expect(editor.drawn("What stops you?")).toEqual({ text: "What stops you?", own: true });
    // A drawing writes nothing.
    expect(saved).toEqual([]);
  });

  it("whatHeTypesStandsInTheFieldThroughEveryDrawingAndIsKeptTrimmedWhenHeLeavesIt", () => {
    const { editor, saved } = editorOf();
    editor.drawn(null);
    const before = editor.changes.get();
    editor.typed("  What st");
    expect(editor.changes.get(), "the screen is told of each key").toBe(before + 1);
    expect([editor.drawn(null), editor.drawn(null)]).toEqual([{ text: "  What st", own: true }, { text: "  What st", own: true }]);
    // Another tab's change of the setting does not take the text from under his hands.
    expect(editor.drawn("Another tab's").text).toBe("  What st");
    expect(saved, "a key writes nothing").toEqual([]);
    expect(editor.changed("  What stops you?\nAnd what do you need? \n")).toBe(true);
    expect(saved).toEqual(["What stops you?\nAnd what do you need?"]);
    // The field then holds what the settings hold.
    expect(editor.drawn("What stops you?\nAnd what do you need?")).toEqual({ text: "What stops you?\nAnd what do you need?", own: true });
  });

  it("aBlankTextLeftInTheFieldIsTheBuildsOwnQuestionAgain", () => {
    const { editor, saved } = editorOf();
    editor.drawn("What stops you?");
    editor.typed("");
    // While the field is empty the way back is still there to press, a question of his being kept.
    expect(editor.drawn("What stops you?")).toEqual({ text: "", own: true });
    expect(editor.changed("  \n ")).toBe(true);
    expect(saved).toEqual([null]);
    expect(editor.drawn(null)).toEqual({ text: WHY_TEXT, own: false });
    // With none of his kept, a blank text writes nothing, and the field holds the build's own again.
    editor.typed(" ");
    expect(editor.drawn(null)).toEqual({ text: " ", own: false });
    const before = editor.changes.get();
    expect(editor.changed(" ")).toBe(false);
    expect(editor.changes.get(), "the screen is told, so that the field is drawn again").toBe(before + 1);
    expect([saved, editor.drawn(null)]).toEqual([[null], { text: WHY_TEXT, own: false }]);
  });

  it("aTextThatComesToWhatIsKeptWritesNothing", () => {
    const { editor, saved } = editorOf();
    editor.drawn("What stops you?");
    editor.typed(" What stops you?  ");
    expect(editor.changed(" What stops you?  ")).toBe(false);
    expect([saved, editor.drawn("What stops you?")]).toEqual([[], { text: "What stops you?", own: true }]);
    // The build's own text, typed out, is no question of his.
    editor.drawn(null);
    editor.typed(WHY_TEXT + " ");
    expect(editor.drawn(null)).toEqual({ text: WHY_TEXT + " ", own: false });
    expect(editor.changed(WHY_TEXT + " ")).toBe(false);
    expect(saved).toEqual([]);
  });

  it("aTextOverFiveHundredCharactersIsKeptCutThere", () => {
    const { editor, saved } = editorOf();
    editor.drawn(null);
    expect(editor.changed("x".repeat(600))).toBe(true);
    expect(saved).toEqual(["x".repeat(500)]);
  });

  it("useTheDefaultGivesTheBuildsOwnQuestionBackAndDropsWhatWasTyped", () => {
    const { editor, saved } = editorOf();
    editor.drawn("What stops you?");
    editor.typed("What st");
    expect(editor.reset()).toBe(true);
    expect(saved).toEqual([null]);
    expect(editor.drawn(null)).toEqual({ text: WHY_TEXT, own: false });
    // With none of his kept: what was typed goes, and nothing is written.
    editor.typed("Half a qu");
    expect(editor.drawn(null)).toEqual({ text: "Half a qu", own: true });
    const before = editor.changes.get();
    expect(editor.reset()).toBe(false);
    expect([saved, editor.drawn(null), editor.changes.get()]).toEqual([[null], { text: WHY_TEXT, own: false }, before + 1]);
    // And with nothing typed either, a press does nothing at all.
    expect(editor.reset()).toBe(false);
    expect([saved, editor.changes.get()]).toEqual([[null], before + 1]);
  });

  it("whatStandsTypedWhenTheScreenGoesIsKeptAsIfHeHadLeftTheField", () => {
    const { editor, saved } = editorOf();
    editor.drawn(null);
    expect(editor.left(), "nothing typed, nothing kept").toBe(false);
    editor.typed("What stops you? ");
    expect(editor.left()).toBe(true);
    expect(saved).toEqual(["What stops you?"]);
    // Once kept it is typed no more: a second going writes nothing.
    editor.drawn("What stops you?");
    expect(editor.left()).toBe(false);
    expect(saved).toEqual(["What stops you?"]);
  });

  it("aTextLeftBeforeAnyDrawingIsJudgedAgainstNoQuestionOfHis", () => {
    const { editor, saved } = editorOf();
    expect(editor.changed(" ")).toBe(false);
    expect(editor.changed("What stops you?")).toBe(true);
    // What it kept is what it then judges against, until the next drawing says what the settings hold.
    expect(editor.changed("What stops you? ")).toBe(false);
    expect(editor.changed(" ")).toBe(true);
    expect(saved).toEqual(["What stops you?", null]);
  });

  it("aSaveThatFailsAndAListenerThatThrowsAreHandedOnAndStopNothing", async () => {
    const failed = new Error("the settings could not be written");
    const { editor, saved, faults } = editorOf(() => Promise.reject(failed));
    editor.drawn(null);
    expect(editor.changed("What stops you?")).toBe(true);
    await settle();
    expect([saved, faults]).toEqual([["What stops you?"], [failed]]);
    const thrown = new Error("a listener threw");
    editor.changes.subscribe(() => { throw thrown; });
    editor.typed("x");
    expect(faults).toEqual([failed, thrown]);
    expect(editor.drawn(null).text).toBe("x");
    // With no hand for faults nothing is thrown to the caller either.
    const bare = new WhyEditor({ save: () => Promise.reject(failed) });
    bare.changes.subscribe(() => { throw thrown; });
    expect(() => bare.typed("x")).not.toThrow();
    expect(bare.changed("x")).toBe(true);
    await settle();
  });
});
