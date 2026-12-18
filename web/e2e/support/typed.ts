// What a fixture pane was typed, read so that a check holds however full the
// pane is and whatever was typed into it before (the pre-flight ruling A8).
//
// A session's pane of the fleet that takes prose (dev-prose, dev-positron)
// draws every line it was typed from its top, each as `> ` and the line,
// under the session's own response, and it shows only what fits: some
// eighteen typed lines, of which the oldest leaves as each new one comes.
// One fleet serves a whole run, whose specs type more lines than that into
// each of the two panes, many of them the same words (`> Keep`). So a check
// never counts how often a line stands in a pane: a count stops rising once
// an older line of the same words has left. It reads the pane's typed lines
// before its test acts, and asks whether the pane then shows exactly one
// line more, the test's own, after them.
//
// One case that reading tells wrongly, and tells as no (oneMoreTyped): a
// full pane whose every typed line is the awaited one reads the same after
// one line more. "No run comes to it, since the specs type other words
// between", this file said, and on 2026-12-17 a run came to it: thirteen
// files of the suite on one fleet typed `> Keep` into dev-prose's pane some
// eighteen times with no other words between, and from there every check of
// a `> Keep` went red, eleven tests in a desktop project, in files that pass
// alone (tab-icon, notify-here, push). So the state is kept from the panes:
// before each test, a pane whose newest SAME_WORDS_MOST typed lines are all
// the same words is typed a line of other words (`repeats`; fleet.ts,
// `otherWordsWhereAPaneRepeats`; the fixture `otherWords` of fixtures.ts).
// The line is typed into the pane alone, as tmux types one: the session's
// program draws it and nothing else, no record of the session holds it, and
// hera reads no such pane but to show it. No check is changed by it: a test
// reads its pane's typed lines after it, that line among them.
//
// Plain code, with no browser and no fleet, so that a unit test holds it
// (test/policy/typed.test.ts).

// The lines that a pane's text shows as typed into its session, oldest first, each as the pane draws it.
export function typedLines(pane: string): string[] {
  return pane.split("\n").map((line) => line.trimEnd()).filter((line) => line.startsWith("> "));
}

// The last line that a pane shows as typed into its session; undefined where it shows none.
export function lastTyped(pane: string): string | undefined {
  return pane.split("\n").filter((line) => line.startsWith("> ")).at(-1);
}

// Whether `now` is `before` with exactly one line typed after it, `line`: the
// pane has changed, the last of `now` is `line`, and the lines before it are
// the last lines of `before`, all of them or all but the oldest, which a full
// pane lets go as the new line comes. Two lines typed, a line of other words,
// and a pane that was typed nothing are each no.
//
// A pane that reads as it read before was typed nothing, whatever its lines:
// without that, a pane whose every typed line is `line` already (a fresh
// fleet's, after one answer of the same words) would read as typed once
// before anything was typed. It leaves one case told wrongly, and told as
// no: a full pane whose every line is `line` reads the same after one more,
// so that a check there goes red and none passes unheld. No test begins in
// reach of it, a line of other words being typed first where a pane repeats
// (`repeats`, below; the head of this file).
export function oneMoreTyped(before: readonly string[], now: readonly string[], line: string): boolean {
  if (now.at(-1) !== line) return false;
  if (now.length === before.length && now.every((one, at) => one === before[at])) return false;
  const kept = now.slice(0, -1), left = before.length - kept.length;
  if (left < 0 || left > 1) return false;
  return kept.every((one, at) => one === before[left + at]);
}

// How many typed lines a pane of the fleet that takes prose shows: some eighteen (the head of this file).
export const PANE_TYPED_LINES = 18;

// How many of a pane's newest typed lines may be the same words as a test begins: at that many, a line of other words is typed
// first (`repeats`). So a test begins with a line of other words among the newest SAME_WORDS_MOST its pane shows, and may type
// PANE_TYPED_LINES less that many lines of the same words before the pane could show those words alone.
export const SAME_WORDS_MOST = 9;

// The words of that line, which no spec types and hera never does: the pane draws it as `> ` and these.
export const OTHER_WORDS = "other words, typed by the suite between two tests";

// Whether the newest `most` typed lines of a pane are all the same words: a pane that shows fewer typed lines does not repeat.
export function repeats(typed: readonly string[], most: number = SAME_WORDS_MOST): boolean {
  const newest = typed.slice(-most);
  return most > 0 && newest.length === most && newest.every((line) => line === newest[0]);
}
