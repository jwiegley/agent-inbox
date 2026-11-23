// What a pane's Copy says in the button's place (John's decision J46 of
// 2026-11-22; the contracts' C11.7): `Copied` for COPY_SAID_MS after a copy
// the browser took, `Could not copy.` after one it refused or could not
// make, and `Copy` at every other time. The record is CopySaid of
// core/side/copySaid.ts, which decides the word and its time on the page's
// clock; the screen draws what it says. A copy here is a promise the test
// settles by hand, and the clock one the test moves, back too.
import { describe, expect, it } from "vitest";
import * as L from "../../../src/core/lines";
import { COPY_SAID_MS, CopySaid } from "../../../src/core/side/copySaid";
import { settle } from "../../support/clock";
import { T0 } from "../../support/keys";
import { readText } from "../../support/node";

// A clock a test moves by hand, back too.
class HandClock {
  #time = T0;
  readonly now = (): number => this.#time;
  // Moves the time `ms` on, or back where `ms` is below 0.
  advance(ms: number): void {
    this.#time += ms;
  }
}

// A copy the test settles by hand: the write the record is handed, how often it was run, and the hands that end it.
function aCopy(): { write: () => Promise<boolean>; ran: () => number; took: (taken: boolean) => void; fail: (error: Error) => void } {
  let ran = 0;
  let resolve: (taken: boolean) => void = () => undefined, reject: (error: Error) => void = () => undefined;
  const outcome = new Promise<boolean>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { write: () => ((ran += 1), outcome), ran: () => ran, took: (taken) => resolve(taken), fail: (error) => reject(error) };
}

// A record over a clock, with what it handed on and how often its cell moved.
function record(): { clock: HandClock; said: CopySaid; faults: unknown[]; moves: number[] } {
  const clock = new HandClock(), faults: unknown[] = [], moves: number[] = [];
  const said = new CopySaid(clock.now, (error) => void faults.push(error));
  said.changes.subscribe((value) => void moves.push(value));
  return { clock, said, faults, moves };
}

describe("what a pane's Copy says (J46; C11.7)", () => {
  it("theWordsAreJohnsAndTheTimeIsTwoSeconds", () => {
    expect([L.copy, L.copied, L.couldNotCopy, COPY_SAID_MS]).toEqual(["Copy", "Copied", "Could not copy.", 2_000]);
  });

  it("aCopyTheBrowserTookSaysCopiedForTwoSeconds", async () => {
    const { clock, said, moves } = record(), copy = aCopy();
    expect([said.label(), said.saysFor()]).toEqual(["Copy", null]);
    const done = said.copy(copy.write);
    // Asked, and not yet answered: the write was run once, and nothing is said.
    expect([copy.ran(), said.label(), said.saysFor(), moves]).toEqual([1, "Copy", null, []]);
    clock.advance(300);
    copy.took(true);
    await done;
    // The word is said from the outcome, not from the press, and the cell moved once for it.
    expect([said.label(), said.saysFor(), moves]).toEqual(["Copied", COPY_SAID_MS, [1]]);
    clock.advance(1);
    expect([said.label(), said.saysFor()]).toEqual(["Copied", COPY_SAID_MS - 1]);
    clock.advance(COPY_SAID_MS - 2);
    expect([said.label(), said.saysFor()]).toEqual(["Copied", 1]);
    // At its time the button reads Copy again, with no move of the cell: the screen draws again by `saysFor`.
    clock.advance(1);
    expect([said.label(), said.saysFor(), moves]).toEqual(["Copy", null, [1]]);
    clock.advance(60_000);
    expect([said.label(), said.saysFor()]).toEqual(["Copy", null]);
  });

  it("aCopyTheBrowserRefusedSaysCouldNotCopy", async () => {
    // The port's answer for a browser that gave no clipboard or refused the write.
    const refused = record(), no = aCopy();
    const first = refused.said.copy(no.write);
    no.took(false);
    await first;
    expect([refused.said.label(), refused.said.saysFor(), refused.moves]).toEqual(["Could not copy.", COPY_SAID_MS, [1]]);
    refused.clock.advance(COPY_SAID_MS - 1);
    expect(refused.said.label()).toBe("Could not copy.");
    refused.clock.advance(1);
    expect(refused.said.label()).toBe("Copy");
    // A write that rejects is a copy that could not be made: the same word, and nothing is handed on as a fault or thrown to the press.
    const rejected = record(), broken = aCopy();
    const second = rejected.said.copy(broken.write);
    broken.fail(new Error("the clipboard threw"));
    await second;
    expect([rejected.said.label(), rejected.said.saysFor(), rejected.moves, rejected.faults]).toEqual(["Could not copy.", COPY_SAID_MS, [1], []]);
    // And so is one that throws before it gives a promise.
    const thrown = record();
    await thrown.said.copy(() => {
      throw new Error("no clipboard at all");
    });
    expect([thrown.said.label(), thrown.faults]).toEqual(["Could not copy.", []]);
  });

  it("onlyTheLatestCopySpeaks", async () => {
    const { clock, said, moves } = record(), earlier = aCopy(), later = aCopy();
    const first = said.copy(earlier.write), second = said.copy(later.write);
    expect([earlier.ran(), later.ran()]).toEqual([1, 1]);
    // The later one is answered first, and speaks.
    later.took(true);
    await second;
    expect([said.label(), moves]).toEqual(["Copied", [1]]);
    clock.advance(500);
    // The earlier one's refusal comes last: it is dropped, and neither the word nor its time changes.
    earlier.took(false);
    await first;
    expect([said.label(), said.saysFor(), moves]).toEqual(["Copied", COPY_SAID_MS - 500, [1]]);
    // A word that stands is replaced by the next copy's outcome, whose time begins anew; while that copy is out the word stands.
    const third = aCopy();
    const asked = said.copy(third.write);
    clock.advance(500);
    expect(said.label()).toBe("Copied");
    third.took(false);
    await asked;
    expect([said.label(), said.saysFor(), moves]).toEqual(["Could not copy.", COPY_SAID_MS, [1, 2]]);
  });

  it("aClockSetBackSaysCopy", async () => {
    const { clock, said } = record(), copy = aCopy();
    const done = said.copy(copy.write);
    copy.took(true);
    await done;
    expect(said.label()).toBe("Copied");
    // Before the time the word came, the record says nothing, and waits for nothing.
    clock.advance(-1);
    expect([said.label(), said.saysFor()]).toEqual(["Copy", null]);
    // And the word does not come back when the clock reaches that time again.
    clock.advance(1);
    expect([said.label(), said.saysFor()]).toEqual(["Copy", null]);
    clock.advance(500);
    expect(said.label()).toBe("Copy");
  });

  it("nothingIsSaidOnceTheScreenWent", async () => {
    // A copy that was out when the screen went: its outcome is kept by nobody.
    const { said, moves } = record(), out = aCopy();
    const done = said.copy(out.write);
    said.gone();
    out.took(true);
    await done;
    expect([said.label(), said.saysFor(), moves]).toEqual(["Copy", null, []]);
    // A word that stood is forgotten at once.
    const standing = record(), copy = aCopy();
    const first = standing.said.copy(copy.write);
    copy.took(true);
    await first;
    expect(standing.said.label()).toBe("Copied");
    standing.said.gone();
    expect([standing.said.label(), standing.said.saysFor()]).toEqual(["Copy", null]);
    // And a copy asked of a record that went says nothing either.
    const late = aCopy();
    const second = standing.said.copy(late.write);
    late.took(true);
    await second;
    expect([standing.said.label(), standing.moves]).toEqual(["Copy", [1]]);
  });

  it("aListenerThatThrowsStopsNothing", async () => {
    const { said, faults } = record(), thrown = new Error("a listener threw"), copy = aCopy();
    said.changes.subscribe(() => {
      throw thrown;
    });
    const done = said.copy(copy.write);
    copy.took(true);
    await expect(done).resolves.toBeUndefined();
    // The throw was handed on, once, and the word is said all the same.
    expect([faults, said.label(), said.saysFor()]).toEqual([[thrown], "Copied", COPY_SAID_MS]);
    // With no hand to take a fault nothing is thrown to whoever pressed; nor where that hand throws in turn.
    for (const onFault of [undefined, (): void => {
      throw new Error("the hand threw");
    }]) {
      const quiet = new CopySaid(() => T0, onFault), again = aCopy();
      quiet.changes.subscribe(() => {
        throw thrown;
      });
      const asked = quiet.copy(again.write);
      again.took(false);
      await expect(asked).resolves.toBeUndefined();
      expect(quiet.label()).toBe("Could not copy.");
    }
    await settle();
  });

  it("theRecordHoldsNoTextAndNoStore", () => {
    // Memory only: the record is handed a write to run and never the text it copies.
    const source = readText("src/core/side/copySaid.ts");
    expect(source).not.toMatch(/from "\.\.\/store|indexedDB|localStorage|sessionStorage/);
    expect(source.match(/^import .*$/gm)).toEqual(['import * as L from "../lines";', 'import { Cell } from "../observe";']);
  });
});
