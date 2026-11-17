// Cell<T>: a value and its listeners.
import { describe, expect, it } from "vitest";
import { Cell } from "../../src/core/observe";

describe("Cell", () => {
  it("aCellTellsItsListenersOnlyOfAChange", () => {
    const cell = new Cell<number>(1);
    const told: number[] = [];
    cell.subscribe((value) => told.push(value));

    cell.set(1);
    expect(told).toEqual([]);
    cell.set(2);
    expect(told).toEqual([2]);
    expect(cell.get()).toBe(2);

    // Object.is decides: NaN to NaN is no change, and 0 to -0 is one.
    cell.set(NaN);
    expect(told.length).toBe(2);
    cell.set(NaN);
    expect(told.length).toBe(2);
    cell.set(0);
    expect(told.length).toBe(3);
    cell.set(-0);
    expect(told.length).toBe(4);
    expect(Object.is(told[3], -0)).toBe(true);
    expect(Object.is(cell.get(), -0)).toBe(true);
  });

  it("subscribeDoesNotCallAtOnceAndItsReturnEndsIt", () => {
    const cell = new Cell<string>("a");
    const told: string[] = [];
    const end = cell.subscribe((value) => told.push(value));
    expect(told).toEqual([]);

    cell.set("b");
    expect(told).toEqual(["b"]);
    end();
    cell.set("c");
    expect(told).toEqual(["b"]);
    expect(cell.get()).toBe("c");
    end();                                                     // ending twice is harmless
    cell.set("d");
    expect(told).toEqual(["b"]);
  });

  it("aListenerThatUnsubscribesWhileToldDoesNotStopTheOthers", () => {
    const cell = new Cell<number>(0);
    const told: string[] = [];
    cell.subscribe((value) => told.push("first " + value));
    const end = cell.subscribe((value) => {
      told.push("second " + value);
      end();
    });
    cell.subscribe((value) => told.push("third " + value));

    cell.set(1);
    expect(told).toEqual(["first 1", "second 1", "third 1"]);
    cell.set(2);
    expect(told).toEqual(["first 1", "second 1", "third 1", "first 2", "third 2"]);
  });

  // The closing wave's S1: one listener's error keeps no other from the value.
  it("aListenerThatThrowsDoesNotKeepTheOthersFromTheValue", () => {
    const cell = new Cell<number>(0);
    const told: string[] = [];
    cell.subscribe((value) => told.push("first " + value));
    cell.subscribe(() => { throw new Error("second"); });
    cell.subscribe(() => { throw new Error("third"); });
    cell.subscribe((value) => told.push("fourth " + value));
    // Every listener is told, and then the setter learns of the first error.
    expect(() => cell.set(1)).toThrow("second");
    expect(told).toEqual(["first 1", "fourth 1"]);
    expect(cell.get()).toBe(1);
  });
});
