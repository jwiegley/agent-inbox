// One row of the stream (S5.2; the look-and-feel addendum, 4.3): an item's,
// or the row kept after its item left. A `li` whose main control is a row
// button of the look, written out as a tag since it says of itself that its
// row is the current one. Line one is the kind's column, the unopened dot's
// place, the kind's tag and the `!` of a risky item, then the title, the host
// after its middle dot and, at the far end, the age; line two is the row's line, which
// the sheet cuts to two lines; then the marks, and why the row is dimmed.
// The words are core's (stream/screen.ts, stream/row.ts); where each part
// stands is stream.css's, and how it looks base.css's. It is a function of
// its props and keeps nothing.
//
// A reader of the page hears the control's name, which is the row whole as
// row.ts spells it, and then its state, from the element the control names
// as its description.
import type { VNode } from "preact";
import { rowHost } from "../../core/lines";
import type { Run } from "../../core/stream/local";
import { markText } from "../../core/stream/row";
import type { RowMark } from "../../core/stream/row";
import type { ScreenRow } from "../../core/stream/screen";
import { Icon } from "../Icon";
import { Time } from "../look/Time";

export interface RowProps {
  row: Extract<ScreenRow, { type: "item" | "departing" }>;
  // The run the row stands in, a group's rows in their group's.
  run: Run;
  // The item's kind as hera sent it; null where the page holds no snapshot of the item.
  kind: string | null;
  // The wire time the row's age is counted from; null where the page holds no snapshot of the item.
  since: string | null;
  // The detail shows this row's item.
  selected: boolean;
  // A link brought the page to this row (the addendum, section 6).
  arrived: boolean;
  // A kept row has read its reason for its time, and fades before it goes.
  fading: boolean;
  // The zone the age's exact form is read in.
  timeZone: string;
  onOpen: (itemId: string) => void;
}

// A state's attribute: `true` while it holds, and no attribute otherwise.
function flag(on: boolean): "true" | undefined {
  return on ? "true" : undefined;
}

// One mark. A deadline is in the attention's colour with the clock before
// its time, which is drawn as the look's icon and not as the character of
// the mark's own line; every other mark is its words.
function Mark({ mark }: { mark: RowMark }): VNode {
  if (mark.kind === "deadline") {
    return (
      <span class="row-mark" data-tone="attention" data-testid="row-mark">
        <Icon name="clock" size="tag" />
        {mark.when}
      </span>
    );
  }
  return <span class="row-mark" data-testid="row-mark">{markText(mark)}</span>;
}

export function Row(props: RowProps): VNode {
  const { row, run } = props;
  const shown = row.row;
  // A kept row reads why its item left, as hera wrote it, where it was given a reason.
  const line = row.type === "departing" && row.reason !== "" ? row.reason : shown.line;
  const state = row.type === "item" ? row.state : null;
  const stateId = "row-state-" + row.itemId;
  const open = (): void => props.onOpen(row.itemId);
  return (
    <li
      class="row"
      data-testid="row"
      data-item={row.itemId}
      data-kind={props.kind ?? undefined}
      data-run={run}
      data-unopened={flag(shown.unopened)}
      data-dimmed={flag(shown.dimmed !== null)}
      data-selected={flag(props.selected)}
      data-arrived={flag(props.arrived)}
      data-departing={flag(props.fading)}
    >
      <button
        type="button"
        class="btn btn--row"
        data-testid="row-open"
        aria-label={shown.accessibilityLabel}
        aria-describedby={state === null ? undefined : stateId}
        aria-current={flag(props.selected)}
        onClick={open}
      >
        <span class="btn-label stream-row">
          <span class="stream-row-kind">
            <span class="stream-row-dot">{shown.unopened && <span class="row-dot" data-testid="row-dot" aria-hidden="true" />}</span>
            <span class="tag tag--kind" data-testid="row-kind">{shown.kindLabel}</span>
            {shown.bang && <span class="row-mark" data-tone="danger" data-testid="row-bang" aria-hidden="true">!</span>}
          </span>
          <span class="stream-row-head">
            <span class="row-name" data-testid="row-title">{shown.title}</span>
            <span class="row-host" data-testid="row-host">{rowHost(shown.host)}</span>
            <span class="row-age">
              {props.since === null
                ? <span data-testid="row-age">{shown.age}</span>
                : <Time at={props.since} text={shown.age} timeZone={props.timeZone} testid="row-age" />}
            </span>
          </span>
          {line !== null && <span class="row-line" data-testid="row-line">{line}</span>}
          {(shown.marks.length > 0 || shown.dimmed !== null) && (
            <span class="stream-row-marks">
              {shown.marks.map((mark) => <Mark key={mark.kind} mark={mark} />)}
              {shown.dimmed !== null && <span class="row-mark" data-testid="row-dim">{shown.dimmed}</span>}
            </span>
          )}
        </span>
      </button>
      {state !== null && <span class="vh" id={stateId}>{state}</span>}
    </li>
  );
}
