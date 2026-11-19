// signalOf: the signal a component reads a cell through.
import { effect } from "@preact/signals";
import { describe, expect, it } from "vitest";
import { Cell } from "../../src/core/observe";
import { signalOf } from "../../src/ui/cells";

describe("signalOf", () => {
  it("aSignalFollowsItsCell", () => {
    const cell = new Cell<number>(1);
    expect(signalOf(cell).value).toBe(1);

    const seen: number[] = [];
    const end = effect(() => {
      seen.push(signalOf(cell).value);
    });
    expect(seen).toEqual([1]);

    cell.set(2);
    expect(signalOf(cell).value).toBe(2);
    expect(seen).toEqual([1, 2]);
    end();
  });

  it("oneCellHasOneSignal", () => {
    const cell = new Cell<string>("a");
    expect(signalOf(cell)).toBe(signalOf(cell));
    expect(signalOf(new Cell<string>("a"))).not.toBe(signalOf(cell));
  });
});
