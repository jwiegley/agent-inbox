// How a component reads a cell of core/: as a signal, so that reading its
// value in a render is what draws the component again when the cell changes.
import { signal } from "@preact/signals";
import type { ReadonlySignal } from "@preact/signals";
import type { Cell } from "../core/observe";

// The signal of each cell that was asked for one. A cell that nothing holds any more takes its signal with it.
const signals = new WeakMap<object, ReadonlySignal<unknown>>();

// The signal of `cell`: one for each cell, the same one each time, which
// holds the cell's value and follows it for as long as the cell lives.
export function signalOf<T>(cell: Cell<T>): ReadonlySignal<T> {
  const kept = signals.get(cell);
  // Only this function writes the map, and what it keeps under a cell is that cell's own signal.
  if (kept !== undefined) return kept as ReadonlySignal<T>;
  const made = signal(cell.get());
  cell.subscribe((value) => {
    made.value = value;
  });
  signals.set(cell, made);
  return made;
}
