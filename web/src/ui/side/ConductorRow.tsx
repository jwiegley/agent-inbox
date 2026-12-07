// The director's or a steward's row of the Fleet (S10.5; the look-and-feel
// addendum, 4.2 and 4.8): one row of the look's table, of one cell. It draws
// a ConductorRow as core made it (core/side/rows.ts) and works out nothing
// itself: the name and a steward's topic; the word of its session in the
// look's tag, with hera's reason as it stands, where it has a session; its
// line; and `as of` while it is grey. It is a function of its props and
// keeps nothing.
//
// A row that opens something is a row button of the look, written out as a
// tag, since it says of itself that its row is the current one; a reader of
// the page hears its name, which is the row whole as core spells it. A row
// that opens nothing, a director's with no session, is its words and no
// control. The list holds no control that starts a write: a steward's
// Digest stands on the steward's own detail.
import type { VNode } from "preact";
import type { ConductorRow as ConductorRowShown } from "../../core/side/rows";
import type { FleetRowTarget } from "../../core/side/sections";
import { shownKey } from "../../core/side/shown";
import { flag, waitsOpen, WordTag } from "./SessionRow";

export interface ConductorRowProps {
  row: ConductorRowShown;
  // What the row opens: its session's detail or its steward's; null for a row that opens nothing.
  target: FleetRowTarget | null;
  // The row is the selected one, which the keys act on.
  selected: boolean;
  onOpen: (target: FleetRowTarget) => void;
  // The list's rows wait their settle time: the row's control takes no press, but the selected row's (SessionRow's `waitsOpen`).
  settling?: boolean;
}

export function ConductorRow({ row, target, selected, onOpen, settling }: ConductorRowProps): VNode {
  const waits = waitsOpen(settling, selected);
  const lines = (
    <span class="btn-label fleet-lines">
      <span class="fleet-name">
        <span class="row-name" data-testid="conductor-name">{row.name}</span>
        {row.topic !== null && <span class="row-mark" data-testid="conductor-topic">{row.topic}</span>}
      </span>
      {(row.word !== null || row.reason !== null) && (
        <span class="fleet-status">
          {row.word !== null && <WordTag word={row.word} dot={row.dot} testid="conductor-word" />}
          {row.reason !== null && <span class="row-line" data-testid="conductor-reason">{row.reason}</span>}
        </span>
      )}
      <span class="row-line" data-testid="conductor-line">{row.line}</span>
      {row.asOf !== null && <span class="row-mark" data-testid="conductor-as-of">{row.asOf}</span>}
    </span>
  );
  return (
    <tr
      data-testid="conductor-row"
      data-row={target === null ? undefined : shownKey(target)}
      data-conductor={row.name}
      data-grey={flag(row.grey)}
      data-selected={flag(selected)}
    >
      <td class="fleet-cell--session">
        {target === null ? <div class="fleet-plain">{lines}</div> : (
          <button type="button" class="btn btn--row" data-testid="row-open" aria-label={row.accessibilityLabel} aria-current={flag(selected)} disabled={waits ? true : undefined} aria-busy={flag(waits)}
            data-settling={flag(waits)} onClick={() => onOpen(target)}>
            {lines}
          </button>
        )}
      </td>
    </tr>
  );
}
