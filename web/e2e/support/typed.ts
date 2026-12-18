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

// How many typed lines of one word a pane may show as a test begins before it is started again (`oneWordOnly`):
// well under the eighteen or so that a pane shows, so that no test of the suite's fills the pane with one word.
export const ONE_WORD_MOST = 8;

// Whether a pane's typed lines, `typed`, are ONE_WORD_MOST or more and all the same words. Such a pane is on its
// way to the one state that oneMoreTyped cannot tell, a full pane whose every line is the line looked for, which
// reads the same after one more: a file of the suite that types `> Keep` and nothing else comes to it by itself
// when its cases run several times over in one run (seen 2026-12-18: e2e/tab-icon.spec.ts under --repeat-each=8,
// green three times and red from the fourth, at the first check of dev-prose's pane after its eighteenth
// `> Keep`). A pane that shows so is started again before each test, and before the test acts (oneWordPanesAnew
// of fleet.ts, which the fixtures call), and never by a reading of it.
export function oneWordOnly(typed: readonly string[]): boolean {
  return typed.length >= ONE_WORD_MOST && typed.every((line) => line === typed[0]);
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
// so that a check there goes red and none passes unheld. No run comes to
// it by its tests' sum: a pane of the fleet's that shows ONE_WORD_MOST
// lines of one word is started again before the next test (oneWordOnly),
// so that one test would have to type some ten lines of that word itself
// (until 2026-12-18 this said that the specs type other words between,
// which the files of a short run, and one file repeated, do not).
export function oneMoreTyped(before: readonly string[], now: readonly string[], line: string): boolean {
  if (now.at(-1) !== line) return false;
  if (now.length === before.length && now.every((one, at) => one === before[at])) return false;
  const kept = now.slice(0, -1), left = before.length - kept.length;
  if (left < 0 || left > 1) return false;
  return kept.every((one, at) => one === before[left + at]);
}
