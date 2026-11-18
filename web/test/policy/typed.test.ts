// The reading of what a fixture pane was typed (e2e/support/typed.ts; the
// pre-flight ruling A8): the end-to-end specs' checks of a session's pane
// rest on it, and must hold in a whole run, in which a pane has long been
// typed more lines than it shows.
import { describe, expect, it } from "vitest";
import { oneMoreTyped, typedLines } from "../../e2e/support/typed";

describe("what a fixture pane was typed", () => {
  it("theTypedLinesAreThoseThePaneDrawsAsTyped", () => {
    const pane = ["\u23FA The buffered path is faster.", "  A second line of it.", "", "> Keep", "", "> Let go   ", "", "\u2500\u2500\u2500\u2500", "\u276F ", "\u2500\u2500\u2500\u2500", "  footer > not typed"].join("\n");
    expect(typedLines(pane)).toEqual(["> Keep", "> Let go"]);
    expect(typedLines("")).toEqual([]);
  });

  it("oneLineMoreIsToldWhateverThePaneHeldAndHoweverFullItIs", () => {
    // A pane with room: the new line stands after all that stood.
    expect(oneMoreTyped([], ["> Keep"], "> Keep")).toBe(true);
    expect(oneMoreTyped(["> Hold", "> Keep"], ["> Hold", "> Keep", "> Keep"], "> Keep")).toBe(true);
    // A full pane: the oldest line left as the new one came. A count of `> Keep` would read 18 before and 18 after.
    const full = Array.from({ length: 18 }, () => "> Keep");
    const mixed = ["> Let go", ...full.slice(1)];
    expect(oneMoreTyped(mixed, [...mixed.slice(1), "> Keep"], "> Keep")).toBe(true);
    expect(mixed.filter((line) => line === "> Keep").length).toBe([...mixed.slice(1), "> Keep"].filter((line) => line === "> Keep").length - 1);
    const leaving = ["> Keep", "> Hold", ...full.slice(2)];
    expect(oneMoreTyped(leaving, [...leaving.slice(1), "> Keep"], "> Keep")).toBe(true);
    expect(leaving.filter((line) => line === "> Keep").length, "the count a spec once took: the same before and after").toBe([...leaving.slice(1), "> Keep"].filter((line) => line === "> Keep").length);
  });

  it("nothingTypedTwoLinesTypedAndOtherWordsAreEachNo", () => {
    const before = ["> Hold", "> Keep", "> Let go"];
    // Nothing typed, though the pane's last line is the one looked for.
    expect(oneMoreTyped(["> Hold", "> Keep"], ["> Hold", "> Keep"], "> Keep")).toBe(false);
    expect(oneMoreTyped(before, before, "> Keep")).toBe(false);
    // Typed twice, in a pane with room and in a full one.
    expect(oneMoreTyped(before, [...before, "> Keep", "> Keep"], "> Keep")).toBe(false);
    expect(oneMoreTyped(before, [...before.slice(2), "> Keep", "> Keep"], "> Keep")).toBe(false);
    // Another line typed before it, or after it, or in its place.
    expect(oneMoreTyped(before, [...before, "> Hold", "> Keep"], "> Keep")).toBe(false);
    expect(oneMoreTyped(before, [...before, "> Keep", "> Hold"], "> Keep")).toBe(false);
    expect(oneMoreTyped(before, [...before, "> Kept"], "> Keep")).toBe(false);
    // A pane that lost more than its oldest line, or whose earlier lines are others than those that stood.
    expect(oneMoreTyped(before, ["> Let go", "> Keep"], "> Keep")).toBe(false);
    expect(oneMoreTyped(before, ["> Hold", "> Hold", "> Let go", "> Keep"], "> Keep")).toBe(false);
  });
});
