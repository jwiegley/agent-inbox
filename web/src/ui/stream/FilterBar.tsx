// The filter's bar (S5.5): while a filter is on, the one line that says what
// it shows and how many rows it hides, so that a filter never hides anything
// silently. The line is the model's, whole, and ends in the word of what a
// press on it does: the bar is one row button, and a press clears the filter.
import type { VNode } from "preact";
import { Button } from "../look/Button";

export interface FilterBarProps {
  // filtered's line: `Filtered: andoria-08 \u00B7 38 hidden (2 blocking) \u00B7 Clear`.
  line: string;
  // Ends the filter.
  onClear: () => void;
}

export function FilterBar({ line, onClear }: FilterBarProps): VNode {
  return (
    <div class="stream-filter-bar" data-testid="filter-bar">
      <Button variants={["row"]} testid="filter-clear" onClick={onClear}>
        {line}
      </Button>
    </div>
  );
}
