// A session's row of the Fleet (S10.1 to S10.4; the look-and-feel addendum,
// 4.2 and 4.8): one row of the look's table. It draws a FleetRow as core
// made it (core/side/rows.ts) and works out nothing itself: the word in the
// look's tag with the dot core gives its status, and no tag for a status
// this build does not know; the title with its role's mark; hera's reason as
// it stands; what the session does or last said; each `as of`; the host; and
// the age, as the look's time; and, where the session's goal decides how it
// reads, the goal's word as a mark after the title, the status's own word
// standing as it stood; and last on that line the flag of a session he has
// flagged (J272). It is a function of its props and keeps nothing.
//
// The row's control is the cell that holds its title and its lines, a row
// button of the look written out as a tag, since it says of itself that its
// row is the current one. A reader of the page hears the control's name,
// which is the row whole as core spells it; the row element takes none.
//
// What is grey says so twice and never by a colour alone: the row and its
// last line each by their attribute, which the sheet draws muted, and by the
// words of when they were read.
import type { VNode } from "preact";
import * as L from "../../core/lines";
import type { GoalLine } from "../../core/side/goal";
import type { FleetRow, StatusDot } from "../../core/side/rows";
import type { FleetRowTarget } from "../../core/side/sections";
import { shownKey } from "../../core/side/shown";
import { Time } from "../look/Time";

// A state's attribute: `true` while it holds, and no attribute otherwise.
// The one such function of the page's components: each of them that writes
// a state as `data-<name>="true"` or as an ARIA attribute takes it from
// here (W7's Task 27).
export function flag(on: boolean): "true" | undefined {
  return on ? "true" : undefined;
}

// A status word of the fleet (4.2): the look's tag with its dot before the
// word. The dot says nothing to a reader of the page: the word is the
// meaning.
export function WordTag({ word, dot, testid }: { word: string; dot: StatusDot | null; testid: string }): VNode {
  return (
    <span class="tag" data-dot={dot ?? undefined} data-testid={testid}>
      <span class="tag-dot" aria-hidden="true" />
      {word}
    </span>
  );
}

// A session's goal in its detail and in the inspector (John's word of
// 2026-12-06; core/side/goal.ts): one line, `Goal: ` and the state's word in
// the look's tag, in the tone of what the goal says where it says anything;
// and after it, as the look's time, since when the state stands, where the
// record says, or, of an active goal with a wait scheduled, until when it
// waits. Words alone: nothing of it takes a press. Its parts' test ids are
// `testid` and that with `-word`, and with `-since` or `-wait`.
export function GoalLineDrawn({ line, timeZone, testid }: { line: GoalLine; timeZone: string; testid: string }): VNode {
  return (
    <p class="side-goal row-mark" data-testid={testid} data-goal={line.state}>
      <span>{L.goalLabel}</span>
      <span class="tag" data-tone={line.tone ?? undefined} data-testid={testid + "-word"}>{line.word}</span>
      {/* The time's text begins with a space of its own (core's `afterAWord`): the sheet's gap draws the room, and the space is for a reader's
          software and for a copy of the line, in which the word and the time would else run together. */}
      {line.since !== null && line.sinceText !== null && <Time at={line.since} text={L.afterAWord(line.sinceText)} timeZone={timeZone} testid={testid + "-since"} />}
      {/* The wait, of an active goal that has one: `Goal: Active, waiting until 15:00`. The comma is the text's, for a reader's software and
          for a copy of the line; beside the word's tag it is not drawn. */}
      {line.wait !== null && <span class="vh">{L.goalThen}</span>}
      {line.wait !== null && <Time at={line.wait.until} text={L.afterAWord(line.wait.text)} timeZone={timeZone} testid={testid + "-wait"} />}
    </p>
  );
}

export interface SessionRowProps {
  row: FleetRow;
  // The row is the selected one, which the keys act on.
  selected: boolean;
  // The zone the age's exact form is read in.
  timeZone: string;
  // Opens the row: its session's detail.
  onOpen: (target: FleetRowTarget) => void;
  // The list's rows wait their settle time (FleetList's `settling`): the row's control takes no press, but the selected row's (`waitsOpen`).
  settling?: boolean;
}

// Whether a row's open control waits its settle time: the list's rows do
// (`settling`), the list's pane having just turned between its two boxes,
// and the row is not the selected one, whose control his own press was made
// on, or whose detail he has just stepped back from: a second press there
// opens what the first opened. A control that waits is as the look's button
// is while it waits (ui/look/Button.tsx): disabled, so that a press gives no
// click, saying that it is busy, and bearing `data-settling`, by which the
// sheet draws it as it draws it ready, since nothing dims, and the page's
// root says of a press on it that it was not taken
// (core/app/waitingPress.ts).
export function waitsOpen(settling: boolean | undefined, selected: boolean): boolean {
  return settling === true && !selected;
}

export function SessionRow({ row, selected, timeZone, onOpen, settling }: SessionRowProps): VNode {
  const target: FleetRowTarget = { type: "session", id: row.id };
  const waits = waitsOpen(settling, selected);
  const open = (): void => onOpen(target);
  return (
    <tr
      data-testid="session-row"
      data-row={shownKey(target)}
      data-session={row.id}
      data-status={row.status}
      data-grey={flag(row.grey)}
      data-positron={flag(row.positron)}
      data-selected={flag(selected)}
    >
      <td class="fleet-cell--status">{row.word !== null && <WordTag word={row.word} dot={row.dot} testid="session-word" />}</td>
      <td class="fleet-cell--session">
        <button type="button" class="btn btn--row" data-testid="row-open" aria-label={row.accessibilityLabel} aria-current={flag(selected)} disabled={waits ? true : undefined} aria-busy={flag(waits)}
          data-settling={flag(waits)} onClick={open}>
          <span class="btn-label fleet-lines">
            <span class="fleet-name">
              <span class="row-name" data-testid="session-title">{row.title}</span>
              {row.roleMark !== null && <span class="row-mark" data-testid="session-mark">{row.roleMark}</span>}
              {/* The goal's word where the goal decides how the session reads (core's goalMark), the last part of the name's line: it comes and goes
                  with the goal, and what stood before it on the line stands where it stood, the title giving way; the line is as tall with it as
                  without (side.css). It is the row's words, in the row's one control, and a control of nothing itself. */}
              {row.goalMark !== null && <span class="tag fleet-goal" data-tone={row.goalMark.tone} data-testid="session-goal" data-goal={row.goalMark.state}>{row.goalMark.word}</span>}
              {/* And last the flag he has set on the session (J272), whatever its state: a picture, which the row's name says in a word. */}
              {row.flagged && <span class="fleet-flag" data-testid="session-flag" aria-hidden="true">{L.flagMark}</span>}
            </span>
            <span class="row-line" data-testid="session-reason">{row.reason}</span>
            {/* The room of the last line is the row's always, two lines of it, with the line or without: the line comes with the on-screen read's
                answer, some time after the row, and changes as the session goes on, and a row that grew by it moved every row under it (John's word
                of 2026-12-02: when an update comes things jump around). */}
            <span class="fleet-last-room">
              {row.last !== null && (
                <span class={row.lastGrey ? "fleet-last row-host" : "fleet-last"} data-testid="session-last" data-grey={flag(row.lastGrey)}>
                  <span class="row-line">{row.last}</span>
                </span>
              )}
            </span>
            {row.lastAsOf !== null && <span class="row-mark" data-testid="session-last-as-of">{row.lastAsOf}</span>}
            {row.asOf !== null && <span class="row-mark" data-testid="session-as-of">{row.asOf}</span>}
          </span>
        </button>
      </td>
      <td class="fleet-cell--host row-host" data-testid="session-host">{row.host}</td>
      <td class="fleet-cell--age row-age">
        {row.age !== null && row.lastActivityAt !== null && <Time at={row.lastActivityAt} text={row.age} timeZone={timeZone} testid="session-age" />}
      </td>
    </tr>
  );
}
