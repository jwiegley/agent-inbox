// A device whose clock is off hera's, in a browser (the lead's word of
// 2026-12-04; src/core/net/herasClock.ts). hera stamps a hold's end with her
// clock, and the page timed the strip's Undo and its line by its own: on a
// device 8 s ahead the Undo of a 5 s hold was gone as the 202 arrived, on one
// 20 s ahead the line was gone too, long before hera said what became of the
// answer, and on one behind the Undo stood, with its bar full, after hera
// had let the hold go. The page now measures hera's clock at each sync and
// reads her times by it.
//
// Each case shifts the page's own clock, `Date.now`, in every document of a
// device of its own, from before its first script: by +8 s, by +20 s and by
// -8 s, each inside the minute within which hera takes what a device signs,
// so that the device pairs, syncs and answers as any other. A poll declared
// for dev-prose is answered on its screen under the hold of 5 s, and every
// state of the strip from the press to hera's receipt is recorded with the
// page's own steady time (`performance.now`, which the shift does not
// touch). Whatever the shift:
// - the Undo is offered from the press and for the hold's length, 5 s less
//   the round trip, and up to the flow's tick of 1 s more;
// - its bar runs the hold's length: nearly whole at the first drawing after
//   hera's 202, and about half 2.5 s on;
// - the strip is never empty between the press and hera's receipt: at the
//   hold's end the line stands without its Undo until `\u2713 Recorded`;
// - and hera records the answer, typed once into the pane.
//
// The pane of dev-prose is typed its line by hera alone.
import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { declaredPoll, KEEP, keepRecorded, PROSE } from "./support/appPage";
import { ownDevice } from "./support/chat";
import { typedIn } from "./support/fleet";
import { HOLD_S, open, option, RECORDED_WAIT_MS, rowOf } from "./support/page";

// hera's line for an answer that it recorded (C11), and the strip's line of the answer in its hold.
const RECORDED = "\u2713 Recorded", ANSWERED = "Answered " + KEEP + " \u00B7 " + PROSE;
const HOLD_MS = HOLD_S * 1_000;
// How long after the hold's end the Undo may still stand: the flow looks once a second (TICK_MS of src/main.tsx), and the page draws after it.
const TICK_SLACK_MS = 1_500;
// How much of the hold may be gone when the Undo is first drawn: the answer's round trip to hera, and the drawing.
const TRIP_SLACK_MS = 1_000;
// A test of one shift: the pairing, the poll, the hold and the receipt.
const CLOCK_TEST_MS = 240_000;
// The name, on the page's window, of what the recorder keeps.
const STATES = "e2eClockStrip";

// One state of the strip: when it was first seen, by the page's steady time; its line, empty while the strip shows none; whether it offers Undo; and
// how much of its bar is left, of 1, null while it draws no bar.
interface StripState { at: number; line: string; undo: boolean; bar: number | null }

// In every document of `context`, from before its first script: the clock that the page reads is `ms` ahead of the browser's.
async function shiftClock(context: BrowserContext, ms: number): Promise<void> {
  await context.addInitScript((by) => {
    const real = Date.now.bind(Date);
    Date.now = () => real() + by;
  }, ms);
}

// In the page: every state of the strip from now on, in order (StripState). A state is one more when its line or its Undo changes, and its bar is
// read at every change of the page, so that the record holds the bar as it runs.
function recordInPage(name: string): void {
  const seen: StripState[] = [];
  Reflect.set(window, name, seen);
  const note = (): void => {
    const strip = document.querySelector('[data-testid="strip"]');
    const line = strip?.querySelector('[data-testid="strip-line"]')?.textContent ?? "";
    const undo = (strip?.querySelector('[data-testid="strip-undo"]') ?? null) !== null;
    const progress = strip?.querySelector("progress") ?? null;
    const bar = progress === null || !(progress.max > 0) ? null : progress.value / progress.max;
    const last = seen.at(-1);
    if (last === undefined || last.line !== line || last.undo !== undo || last.bar !== bar) seen.push({ at: performance.now(), line, undo, bar });
  };
  new MutationObserver(note).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["value", "max"] });
  window.setInterval(note, 50);
  note();
}
const statesOf = (page: Page): Promise<StripState[]> => page.evaluate((name) => [...(Reflect.get(window, name) as StripState[])], STATES);

for (const [shiftMs, named] of [[8_000, "8 s ahead"], [20_000, "20 s ahead"], [-8_000, "8 s behind"]] as const) {
  test("onADeviceWhoseClockIs " + named + " theUndoRunsTheHoldsLengthAndTheLineStandsUntilTheReceipt", async ({ fresh }, info) => {
    test.setTimeout(CLOCK_TEST_MS);
    await shiftClock(fresh, shiftMs);
    const id = declaredPoll("Keep the fixture clock " + named + " for " + info.project.name + "?");
    const { page } = await ownDevice(fresh, HOLD_S);
    // The shift is the page's: its clock differs from the test's by it, to within the time the two readings take.
    expect(Math.abs(await page.evaluate(() => Date.now()) - Date.now() - shiftMs), "the page's clock is shifted").toBeLessThan(2_000);
    await open(page, rowOf(page, id));
    const typed = typedIn(PROSE);
    await page.evaluate(recordInPage, STATES);

    await option(page, "A").click();
    await keepRecorded(page, typed, HOLD_MS + TICK_SLACK_MS + RECORDED_WAIT_MS);
    const states = await statesOf(page);
    const from = states.findIndex((state) => state.line !== ""), to = states.findIndex((state) => state.line === RECORDED);
    expect([from >= 0, to > from], "the strip showed the answer, and then hera's receipt: " + JSON.stringify(states)).toEqual([true, true]);
    const hold = states.slice(from, to), began = hold[0]!.at;
    const said = JSON.stringify(hold.map((state) => [Math.round(state.at - began), state.line, state.undo, state.bar === null ? null : Math.round(state.bar * 100)]));

    // Never empty, and never another line, between the press and the receipt.
    expect(hold.filter((state) => state.line !== ANSWERED), "every line of the strip before the receipt: " + said).toEqual([]);
    // The Undo: from the first drawing of the answer's line that hera's 202 could reach, for the hold's length.
    const offered = hold.filter((state) => state.undo);
    expect(offered.length, "the Undo is offered: " + said).toBeGreaterThan(0);
    const first = offered[0]!.at - began, gone = hold.find((state) => state.at > offered.at(-1)!.at)?.at ?? states[to]!.at;
    expect(first, "the Undo is there from the press: " + said).toBeLessThan(TRIP_SLACK_MS);
    expect(gone - began, "the Undo stands for the hold's length: " + said).toBeGreaterThan(HOLD_MS - TRIP_SLACK_MS);
    expect(gone - began, "and goes at the hold's end: " + said).toBeLessThan(HOLD_MS + TICK_SLACK_MS);
    // Its bar: nearly whole when hera's 202 has named the hold's end, and about half 2.5 s after the press.
    const bars = offered.filter((state): state is StripState & { bar: number } => state.bar !== null);
    const early = bars.filter((state) => state.at - began < TRIP_SLACK_MS), middle = bars.filter((state) => Math.abs(state.at - began - HOLD_MS / 2) <= 250);
    expect([early.length > 0, middle.length > 0], "the bar was drawn early and at the hold's middle: " + said).toEqual([true, true]);
    expect(Math.min(...early.map((state) => state.bar)), "the bar begins nearly whole: " + said).toBeGreaterThan(1 - (TRIP_SLACK_MS + 250) / HOLD_MS);
    for (const state of middle) {
      expect(state.bar, "the bar at the hold's middle, not above: " + said).toBeLessThan(0.5 + (TRIP_SLACK_MS / 2 + 250) / HOLD_MS);
      expect(state.bar, "the bar at the hold's middle, not below: " + said).toBeGreaterThan(0.5 - (TRIP_SLACK_MS + 250) / HOLD_MS);
    }
  });
}
