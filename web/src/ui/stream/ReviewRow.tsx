// The outbox's row at the head of the questions (S9.5; the design, 7.5): the
// answers too old to go by themselves, which wait for John to review them.
// Its line is core's (stream/screen.ts). What its control opens is the
// review's own sheet, whose screen hands in `onReview`. Once no answer waits
// the row stays as it was drawn, its control off, until the list is drawn
// anew (J91).
import type { VNode } from "preact";
import type { ScreenRow } from "../../core/stream/screen";
import { Button } from "../look/Button";

export interface ReviewRowProps {
  row: Extract<ScreenRow, { type: "review" }>;
  onReview?: () => void;
}

export function ReviewRow({ row, onReview }: ReviewRowProps): VNode {
  return (
    <li class="stream-group">
      <Button variants={["row"]} testid={row.closed ? "review-row-closed" : "review-row"} disabled={row.closed} onClick={onReview}>
        {row.line}
      </Button>
    </li>
  );
}
