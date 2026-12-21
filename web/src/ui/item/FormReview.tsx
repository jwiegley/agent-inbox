// What a form that the item's screen asks itself holds answered (core's
// item/wholeForm.ts; C8.30; J221, the owner's choice of 2026-12-14: "you tap
// through them with no wait"), drawn under the question the screen asks: each
// other question that has an answer, in order, with what was answered, under
// the line `Your answers`. Until J255 it was the form's review, which listed
// every question after the last and had the one Submit; there is no review
// now (John, 2026-12-21: "I don't even want a "Review" button on any of these
// multi-question forms. Click Send should send"), and his answer to the last
// question without one sends the form. It keeps the review's look, which is
// that of hera's own list of a form's questions in its context: the line in
// bold, then a list whose items bring their own numbers, each answer in bold
// with its question. The names of the file, the component and the test ids
// are the review's still.
//
// An answer he gave on this page is a button of the look's: a press on it
// goes back to its question, which he answers again, and the form goes on
// from there. It is named for a reader of the page by what the press does. An
// answer that the session's dialog already held is said as hera kept it, and
// one that was answered at the terminal, of which she kept nothing, says so;
// neither takes a press. The buttons wait as the screen's controls do
// (`busy`), so that the second tap of a double tap on the question before
// changes nothing here.
//
// Every word is the item's, as hera sent it, or a line of core's. It is a
// function of its props and keeps nothing.
import type { VNode } from "preact";
import type { AnsweredRow } from "../../core/item/wholeForm";
import * as L from "../../core/lines";
import { Button } from "../look/Button";
import type { Busy } from "../look/Button";

export interface FormReviewProps {
  // The form's other questions that have an answer, with what was answered, in order (`ItemView.whole.answers`).
  rows: readonly AnsweredRow[];
  // A write the screen started is under way, or its controls only wait their settle time.
  busy: Busy;
  // A press on his answer to the question of this number, from 1.
  onChange: (question: number) => void;
}

export function FormReview({ rows, busy, onChange }: FormReviewProps): VNode {
  return (
    <section class="item-context form-review" data-testid="form-review">
      <p><strong>{L.yourAnswers}</strong></p>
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
