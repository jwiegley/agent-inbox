// The decision log (J172), in the place of Read's rows: under each day's
// heading one line an answered item, with when it left, who asked, the
// question's first line, what was answered, and a mark where hera approved
// it by herself. Lines only: nothing here takes a press, so a line that
// comes or goes changes no control under a pointer. What each line says is
// core's (core/history/decisions.ts); a line is one line, and what does not
// fit is cut by the sheet (history.css). A function of its props, which
// calls no hook.
import type { VNode } from "preact";
import { decisionCounts } from "../../core/history/decisions";
import type { DecisionDay } from "../../core/history/decisions";
import * as L from "../../core/lines";
import { Time } from "../look/Time";
import { flag } from "../side/SessionRow";

export interface DecisionLogProps {
  days: DecisionDay[];
  // The zone a day's exact form is read in.
  timeZone: string;
  // A log with no line says nothing of it: more of the history is on its way or to be asked for, or Read lists no row (core's `quietLog`).
  quiet: boolean;
}

export function DecisionLog({ days, timeZone, quiet }: DecisionLogProps): VNode {
  const counts = decisionCounts(days);
  return (
    <div class="decisions" data-testid="decision-log">
      {counts.answers > 0 && <p class="decision-count" data-testid="decision-count" data-auto={flag(counts.auto > 0)}>{L.decisionSummary(counts.auto, counts.answers)}</p>}
      {days.length === 0 && !quiet && <p class="empty" data-testid="decision-none">{L.noDecisionsYet}</p>}
      {days.map((day) => (
        <section key={day.startMs} data-testid="decision-day">
          <h2 class="run-head label">
            <Time at={day.at} text={day.title} timeZone={timeZone} />
          </h2>
          <ul class="decision-lines">
            {day.lines.map((line) => (
              <li class="decision" key={line.id} data-testid="decision-line" data-auto={flag(line.auto)}>
                <span class="decision-time">{line.time}</span>
                <span class="decision-title">{line.title}</span>
                <span class="decision-ask">{line.ask}</span>
                <span class="decision-answer">
                  {line.auto && <span class="vh">{L.decisionAutoSpoken}</span>}
                  {line.answer}
                </span>
                {line.auto && <span class="tag" data-tone="attention" data-testid="decision-auto" aria-hidden="true">{L.decisionAuto}</span>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
