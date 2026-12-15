// The review of a form that the item's screen asks itself (core's
// item/wholeForm.ts; C8.30; J221, the owner's choice of 2026-12-14: "you tap
// through them with no wait, and one Submit sends them all"): every question
// of the form, in order, each with what was answered, under the line that
// says how many there are. It stands where hera's own review of a form lists
// the same in its context, and in that look: the line in bold, then a list
// whose items bring their own numbers, each answer in bold with its
// question.
//
// An answer he gave on this page is a button of the look's: a press on it
// goes back to its question, which he answers again, and that returns to the
// review. It is named for a reader of the page by what the press does. An
// answer that the session's dialog already held is said as hera kept it, and
// one that was answered at the terminal, of which she kept nothing, says so;
// neither takes a press. The buttons wait as the screen's controls do
// (`busy`), so that the second tap of a double tap on the form's last
// question changes nothing here.
//
// Every word is the item's, as hera sent it, or a line of core's. It is a
// function of its props and keeps nothing.
import type { VNode } from "preact";
import type { ReviewRow } from "../../core/item/wholeForm";
import * as L from "../../core/lines";
import { Button } from "../look/Button";
import type { Busy } from "../look/Button";

export interface FormReviewProps {
  // The form's questions with what was answered, in order (`ItemView.whole.review`).
  rows: readonly ReviewRow[];
  // A write the screen started is under way, or its controls only wait their settle time.
  busy: Busy;
  // A press on his answer to the question of this number, from 1.
  onChange: (question: number) => void;
}

export function FormReview({ rows, busy, onChange }: FormReviewProps): VNode {
  return (
    <section class="item-context form-review" data-testid="form-review">
      <p><strong>{L.allQuestions(rows.length)}</strong></p>
      <ul class="form-review-list" data-numbered="true">
        {rows.map((row) => (
          <li key={row.number} class="form-review-row" data-testid="review-row" data-question={String(row.number)} data-his={row.his ? "true" : "false"}>
            <span class="form-review-ask" data-testid="review-ask">{L.reviewQuestion(row.number, row.ask)}</span>
            {row.his && row.said !== null && (
              <Button variants={["quiet"]} testid="review-answer" name={L.changeAnswer(row.number, row.said)} busy={busy} data={{ question: String(row.number) }}
                onClick={() => onChange(row.number)}>{row.said}</Button>
            )}
            {!row.his && row.said !== null && <strong data-testid="review-kept">{row.said}</strong>}
            {!row.his && row.said === null && <em data-testid="review-kept">{L.answeredAtTheTerminal}</em>}
          </li>
        ))}
      </ul>
    </section>
  );
}
