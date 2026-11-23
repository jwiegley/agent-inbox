// One row of the history (S5.4; the look-and-feel addendum, 4.3): an item
// that left the stream. A `li` whose main control is a row button of the
// look, written out as a tag since it says of itself that its row is the
// current one: the kind's tag, the asker's title, the host after its middle
// dot and, under them, hera's reason as it was sent, which the sheet cuts to
// two lines. The words are core's (historyRow of core/history/screen.ts);
// where each part stands is history.css's, and how it looks base.css's. It
// is a function of its props and keeps nothing, and works out nothing: a
// Positron item's row is its withheld snapshot's, and fetches nothing.
//
// What the row offers (S5.4) stands after that control, in the row, as real
// buttons that are always shown: Mark unread, Chat and `Undo D-3`, each
// under core's name for it. A phone has no pointer that hovers and the
// History's rows have no swipe, so they are not the look's hidden buttons
// of a row's end. Each starts a write, and is drawn waiting while core says
// the row's writes wait; what each does is the screen's, which is handed
// the press with the way it came and its click's own count, by which core
// judges whether the press may start a write (stream/stillness.ts), and the
// button pressed, which takes the focus back from the question an undo asks.
import type { VNode } from "preact";
import type { HistoryRowAction, HistoryRowView } from "../../core/history/screen";
import type { RowPress } from "../../core/stream/stillness";
import { Button } from "../look/Button";

export interface HistoryRowProps {
  // The row, as core made it.
  row: HistoryRowView;
  // The row is the selected one: the keys act on it.
  selected: boolean;
  // The row's writes wait: one it started is under way, or the row has just come to its place.
  busy: boolean;
  // The row's own control: its item's screen is opened.
  onOpen: (itemId: string) => void;
  // An action of the row, how the press came, and the button pressed.
  onAct: (itemId: string, action: HistoryRowAction, press: RowPress, opener: EventTarget | null) => void;
}

// A state's attribute: `true` while it holds, and no attribute otherwise.
function flag(on: boolean): "true" | undefined {
  return on ? "true" : undefined;
}

export function HistoryRow({ row, selected, busy, onOpen, onAct }: HistoryRowProps): VNode {
  return (
    <li class="row" data-testid="history-row" data-item={row.id} data-kind={row.kind} data-positron={flag(row.positron)} data-selected={flag(selected)}>
      <button type="button" class="btn btn--row" data-testid="row-open" aria-current={flag(selected)} onClick={() => onOpen(row.id)}>
        <span class="btn-label history-row">
          <span class="tag tag--kind" data-testid="history-kind">{row.kindLabel}</span>
          <span class="history-row-head">
            <span class="row-name" data-testid="history-row-title">{row.title}</span>
            <span class="row-host" data-testid="history-row-host">{row.host}</span>
          </span>
          {row.reason !== null && <span class="row-line" data-testid="history-reason">{row.reason}</span>}
        </span>
      </button>
      {row.actions.length > 0 && (
        <div class="history-actions">
          {row.actions.map((one) => (
            <Button key={one.code} variants={["quiet"]} testid="history-action" data={{ action: one.code }} busy={busy}
              onClick={(event) => onAct(row.id, one, { by: "button", clicks: event.detail }, event.currentTarget)}>
              {one.name}
            </Button>
          ))}
        </div>
      )}
    </li>
  );
}
