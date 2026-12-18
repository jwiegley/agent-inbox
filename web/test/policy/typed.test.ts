// The reading of what a fixture pane was typed (e2e/support/typed.ts; the
// pre-flight ruling A8): the end-to-end specs' checks of a session's pane
// rest on it, and must hold in a whole run, in which a pane has long been
// typed more lines than it shows.
import { describe, expect, it } from "vitest";
import { OTHER_WORDS, PANE_TYPED_LINES, SAME_WORDS_MOST, oneMoreTyped, repeats, typedLines } from "../../e2e/support/typed";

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
    // Nothing typed into a pane whose every typed line is the one looked for: a fresh fleet's pane after one answer, after three, and a full one.
    const same = (lines: number): string[] => Array.from({ length: lines }, () => "> Keep");
    expect(oneMoreTyped(same(1), same(1), "> Keep")).toBe(false);
    expect(oneMoreTyped(same(3), same(3), "> Keep")).toBe(false);
    expect(oneMoreTyped(same(18), same(18), "> Keep")).toBe(false);
    // And the same panes typed one line more, while they have room.
    expect(oneMoreTyped(same(1), same(2), "> Keep")).toBe(true);
    expect(oneMoreTyped(same(3), same(4), "> Keep")).toBe(true);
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

  // The one case the reading tells wrongly, a full pane that shows the awaited words alone, and the run of 2026-12-17 that came to it:
  // thirteen files of the suite on one fleet, whose tests typed `> Keep` into dev-prose's pane with no other words between. A pane as
  // the fleet's program draws one: the newest PANE_TYPED_LINES of what it was typed.
  describe("a pane that is typed the same words over and over", () => {
    const KEEP = "> Keep", OTHER = "> " + OTHER_WORDS;
    const shown = (all: readonly string[]): string[] => all.slice(-PANE_TYPED_LINES);
    // A run: each test types its lines of `> Keep`, one at a time, each read as a spec reads it (the lines before, then one line more);
    // before each test, where `guarded`, a pane whose newest lines repeat is typed the line of other words. What each check was told.
    function run(tests: readonly number[], guarded: boolean, first: readonly string[] = []): boolean[] {
      const all = [...first], told: boolean[] = [];
      for (const lines of tests) {
        if (guarded && repeats(shown(all))) all.push(OTHER);
        for (let typed = 0; typed < lines; typed += 1) {
          const before = shown(all);
          all.push(KEEP);
          told.push(oneMoreTyped(before, shown(all), KEEP));
        }
      }
      return told;
    }

    it("isToldWronglyOnceItShowsThoseWordsAloneWhichIsWhatTheRunCameTo", () => {
      // Twelve tests of two answers each, after a line of other words: the nineteenth `> Keep` on finds a pane that reads the same
      // after it as before, and every check from there is red.
      const told = run(Array.from({ length: 12 }, () => 2), false, ["> Let go"]);
      expect([told.slice(0, PANE_TYPED_LINES).every((one) => one), told.slice(PANE_TYPED_LINES)]).toEqual([true, Array.from({ length: 6 }, () => false)]);
    });

    it("repeatsOnceItsNewestLinesAreAllTheSameWordsAndNotBefore", () => {
      const same = (lines: number): string[] => Array.from({ length: lines }, () => KEEP);
      expect([repeats([]), repeats(same(SAME_WORDS_MOST - 1)), repeats(same(SAME_WORDS_MOST)), repeats(same(PANE_TYPED_LINES))]).toEqual([false, false, true, true]);
      // A line of other words among the newest, at their start or at their end, and it does not; behind them, and it does.
      expect(repeats(["> Let go", ...same(SAME_WORDS_MOST - 1)])).toBe(false);
      expect(repeats([...same(SAME_WORDS_MOST), "> Let go"])).toBe(false);
      expect(repeats(["> Let go", ...same(SAME_WORDS_MOST)])).toBe(true);
      // The line of other words is no line a spec awaits, and a pane that was just typed it does not repeat.
      expect([["Keep", "Let go", "Retry it"].includes(OTHER_WORDS), repeats([...same(PANE_TYPED_LINES - 1), OTHER])]).toEqual([false, false]);
      expect(typedLines(["\u23FA A response.", "", KEEP, "", OTHER, ""].join("\n"))).toEqual([KEEP, OTHER]);
      // Another bound is the caller's to name; none is no rule.
      expect([repeats(same(3), 3), repeats(same(2), 3), repeats(same(3), 0)]).toEqual([true, false, false]);
    });

    it("withALineOfOtherWordsTypedBeforeATestWhereItRepeatsEveryCheckIsToldRight", () => {
      // The same run, guarded: every check is told right, however long the run.
      expect(run(Array.from({ length: 12 }, () => 2), true, ["> Let go"]).every((one) => one)).toBe(true);
      expect(run(Array.from({ length: 200 }, () => 1), true).every((one) => one)).toBe(true);
      // A test may type as many lines of the same words as the pane shows beyond the bound, whatever stood before it: in a pane of
      // those words alone, and in one whose line of other words is its oldest, about to leave.
      const most = PANE_TYPED_LINES - SAME_WORDS_MOST;
      for (const lines of [1, 2, 3, most]) {
        expect(run(Array.from({ length: 60 }, () => lines), true).every((one) => one), String(lines)).toBe(true);
        expect(run(Array.from({ length: 60 }, () => lines), true, ["> Let go", ...Array.from({ length: SAME_WORDS_MOST - 1 }, () => KEEP)]).every((one) => one), String(lines)).toBe(true);
      }
      // Runs of tests that type from none to that many, in every order of a fixed walk: none is told wrongly.
      let seed = 7;
      const next = (): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % (most + 1); };
      for (let walk = 0; walk < 50; walk += 1) expect(run(Array.from({ length: 80 }, next), true).every((one) => one), "walk " + String(walk)).toBe(true);
      // And beyond that many in one test the pane can come to show those words alone: the bound is what the guard holds.
      expect(run(Array.from({ length: 6 }, () => PANE_TYPED_LINES + 1), true).every((one) => one)).toBe(false);
    });
  });
});
