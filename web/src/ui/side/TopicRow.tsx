// A topic's row of the Fleet (S10.5; the look-and-feel addendum, 4.8): one
// row of the look's table, of one cell. It draws a TopicRow as core made it
// (core/side/rows.ts) and works out nothing itself: `+{channel}`, the line
// of its posts, its newest post and its members, and `as of` while it is
// grey. The row is a row button of the look, written out as a tag, since it
// says of itself that its row is the current one; a reader of the page hears
// its name, which is the row whole as core spells it. It is a function of
// its props and keeps nothing.
import type { VNode } from "preact";
import type { TopicRow as TopicRowShown } from "../../core/side/rows";
import type { FleetRowTarget } from "../../core/side/sections";
import { shownKey } from "../../core/side/shown";
import { flag, waitsOpen } from "./SessionRow";

export interface TopicRowProps {
  row: TopicRowShown;
  // The row is the selected one, which the keys act on.
  selected: boolean;
  // Opens the row: the topic's screen.
  onOpen: (target: FleetRowTarget) => void;
  // The list's rows wait their settle time: the row's control takes no press, but the selected row's (SessionRow's `waitsOpen`).
  settling?: boolean;
}

export function TopicRow({ row, selected, onOpen, settling }: TopicRowProps): VNode {
  const target: FleetRowTarget = { type: "topic", channel: row.id };
  const waits = waitsOpen(settling, selected);
  const open = (): void => onOpen(target);
  return (
    <tr data-testid="topic-row" data-row={shownKey(target)} data-topic={row.id} data-grey={flag(row.grey)} data-selected={flag(selected)}>
      <td class="fleet-cell--session">
        <button type="button" class="btn btn--row" data-testid="row-open" aria-label={row.accessibilityLabel} aria-current={flag(selected)} disabled={waits ? true : undefined} aria-busy={flag(waits)}
          data-settling={flag(waits)} onClick={open}>
          <span class="btn-label fleet-lines">
            <span class="row-name" data-testid="topic-name">{row.name}</span>
            <span class="row-line" data-testid="topic-line">{row.line}</span>
            {row.asOf !== null && <span class="row-mark" data-testid="topic-as-of">{row.asOf}</span>}
          </span>
        </button>
      </td>
    </tr>
  );
}
