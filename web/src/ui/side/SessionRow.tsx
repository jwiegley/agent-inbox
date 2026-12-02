// A session's row of the Fleet (S10.1 to S10.4; the look-and-feel addendum,
// 4.2 and 4.8): one row of the look's table. It draws a FleetRow as core
// made it (core/side/rows.ts) and works out nothing itself: the word in the
// look's tag with the dot core gives its status, and no tag for a status
// this build does not know; the title with its role's mark; hera's reason as
// it stands; what the session does or last said; each `as of`; the host; and
// the age, as the look's time. It is a function of its props and keeps
// nothing.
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
import type { FleetRow, StatusDot } from "../../core/side/rows";
import type { FleetRowTarget } from "../../core/side/sections";
import { shownKey } from "../../core/side/shown";
import { Time } from "../look/Time";

// A state's attribute: `true` while it holds, and no attribute otherwise.
// The one such function of the page's components: each of them that writes
// a state as `data-<name>="true"` or as an ARIA attribute takes it from
// here (W7's Task 27; eleven of them had it written out).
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

export interface SessionRowProps {
  row: FleetRow;
  // The row is the selected one, which the keys act on.
  selected: boolean;
  // The zone the age's exact form is read in.
  timeZone: string;
  // Opens the row: its session's detail.
  onOpen: (target: FleetRowTarget) => void;
}

export function SessionRow({ row, selected, timeZone, onOpen }: SessionRowProps): VNode {
  const target: FleetRowTarget = { type: "session", id: row.id };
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
        <button type="button" class="btn btn--row" data-testid="row-open" aria-label={row.accessibilityLabel} aria-current={flag(selected)} onClick={open}>
          <span class="btn-label fleet-lines">
            <span class="fleet-name">
              <span class="row-name" data-testid="session-title">{row.title}</span>
              {row.roleMark !== null && <span class="row-mark" data-testid="session-mark">{row.roleMark}</span>}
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
