// One row of the stream (S5.2; the look-and-feel addendum, 4.3): an item's,
// for as long as the item is in the stream; a row John has dealt with is not
// drawn (J100; stream/stable.ts). A `li` whose main control is a row button
// of the look, written out as a tag since it says of itself that its row is
// the current one. Line one is the kind's column, the unopened dot's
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
//
// What the row offers without being opened (S5.6; J82) stands after that,
// where its screen hands it in. First a question's options, each a button
// under the option's own words, Yes and No for a yes/no, and after the
// fourth More options, which opens the item: they stand under the row's
// lines and are shown always, so that a tap answers from the list, and Tab
// comes to them in their order right after the row's own control. Then the
// row's own buttons at its end, in the look's place for them, which shows
// them under a pointer that hovers and to the keyboard: the item's own leave
// action, Mark read on a question or a notice and Done for now on a chat,
// Chat, and at their end More, which opens the row's menu, as the browser's
// context menu on the row does; Reply first on the row of a question that
// only his words answer; the menu itself while it is open; and, while
// notices are picked to be marked read together, a notice's checkbox before
// its control. Which buttons those are is core's to say (rowButtons): no
// answer stands at the row's end, so the buttons there never run back over
// the start of the row's first line, where a press opens the row, and no
// answer is offered twice; nor Open, since that press opens it (J253). A
// row that may not be answered from the list has no option button, and says
// why by its marks as it always did. The options under the row of a form answered
// whole (J239) are drawn as any, and are no answers: core names each as what
// it does, `Open the form with 1: Moss green chosen`, and the screen, handed
// its press, has the choice kept and opens the form. Those of the question
// whose answer sends the form (core's `FormAnswers.completes`) are answers,
// named so, and a press is the form's one write (J255).
// The actions and their names are core's (stream/rowActions.ts); what a row
// is handed of them in a drawing is made here (rowControls); and what
// each does is the screen's: the row hands it each press with the way it came,
// by a button of the row's own, by the menu or by a swipe's button, and with
// its click's own count, by which the screen judges whether the press may
// start a write (stream/stillness.ts).
//
// On touch a row is swiped (S5.6), and what holds the touch is the row's
// holder (SwipeRow.tsx): this draws what it is handed of the swipe. The row
// says that it is the one under the finger, which the look's sheet moves by
// the offset its holder writes; while the swipe is full, the name of what
// lifting the finger does stands at the edge the swipe came from; and after
// a release that committed nothing, that edge's buttons stand there, in
// place, each a tap's. The trailing edge's end with More, the row's menu:
// the buttons at a row's end take no touch, so on touch this is the way to
// the menu. A touch that begins on an option button is that button's, and
// swipes nothing (SwipeRow.tsx).
import type { VNode } from "preact";
import { more, moreOptions, notSent, rowHost } from "../../core/lines";
import { markText } from "../../core/stream/row";
import type { RowMark } from "../../core/stream/row";
import { rowActionName, rowButtons, startsWrite } from "../../core/stream/rowActions";
import type { RowAction, RowActions } from "../../core/stream/rowActions";
import type { ScreenRow } from "../../core/stream/screen";
import type { RowPress } from "../../core/stream/stillness";
import { Icon } from "../Icon";
import { Button } from "../look/Button";
import type { Busy } from "../look/Button";
import { Time } from "../look/Time";
import { flag } from "../side/SessionRow";
import { actionCode, actionIcon, RowMenu } from "./RowMenu";

// What a row offers without being opened, and what its screen does with it.
export interface RowControls {
  // The row's actions: its buttons are core's of them (rowButtons), and its menu the menu's.
  actions: RowActions;
  // The row's menu is open.
  menuOpen: boolean;
  // The row's writes wait: one it started is under way, true, or the row has
  // only just come to its place in the list (stream/stillness.ts),
  // `settling`. Its controls that start one take no press; they are drawn
  // waiting for a write under way, and as ready while they only settle
  // (Button.tsx, `Busy`).
  busy: Busy;
  // Whether the row's notice is picked, while notices are picked and the row is one's; null otherwise.
  picked: boolean | null;
  // An action of the row, by a button, by the menu or by a swipe, and how the press came.
  onAct: (itemId: string, action: RowAction, press: RowPress) => void;
  // The row's menu is asked for, or asked to shut: by More, with the button
  // pressed, or by the context menu on the row, with none.
  onMenu: (itemId: string, opener: EventTarget | null) => void;
  // The row's notice is picked, or let go.
  onPick: (itemId: string, picked: boolean) => void;
}

// What the stream's screen knows, in a drawing, that a row's controls are
// made of, besides the actions the list drew the row with (the row's
// `actions`): core's rows, which say whether a row's writes wait
// (stream/rowWrites.ts); the id of the item whose row's menu stands open,
// null for none; and the notices picked, null while none are picked.
export interface RowsDrawn {
  writes: { waits: (itemId: string) => boolean; settles?: (itemId: string) => boolean };
  menuId: string | null;
  picked: ReadonlySet<string> | null;
}

// What the row of an item is handed of its controls in a drawing (S5.6):
// what it offers without being opened, of the item it is drawn from, a
// grouped row's as its unreachable host's; whether its menu is the one open;
// whether its writes wait, which core's rows say and nothing else does, so
// that a row's buttons are never drawn live while a write of the row is
// under way or the row has just come to its place or to a new version; a
// notice's pick; and the screen's three hands. Plain code, so that a test
// draws a row with the very controls the screen gives it (the screens'
// review, U18).
export function rowControls(row: Extract<ScreenRow, { type: "item" }>, drawn: RowsDrawn, hands: Pick<RowControls, "onAct" | "onMenu" | "onPick">): RowControls {
  return {
    actions: row.actions, menuOpen: row.itemId === drawn.menuId, busy: drawn.writes.settles?.(row.itemId) === true ? "settling" : drawn.writes.waits(row.itemId),
    picked: drawn.picked !== null && row.item.kind === "notice" ? drawn.picked.has(row.itemId) : null,
    onAct: hands.onAct, onMenu: hands.onMenu, onPick: hands.onPick,
  };
}

// What a row draws of a swipe on it, and the touch's own events, which its
// holder takes (SwipeRow.tsx).
export interface RowSwipe {
  // A finger is swiping the row.
  swiping: boolean;
  // The edge the swipe came from, while something stands there; null while nothing does.
  edge: "leading" | "trailing" | null;
  // The name of what lifting the finger does, while the swipe is full; null
  // with an edge named, that edge's buttons stand there.
  label: string | null;
  onPointerDown: (event: PointerEvent) => void;
  onPointerMove: (event: PointerEvent) => void;
  onPointerUp: (event: PointerEvent) => void;
  onPointerCancel: (event: PointerEvent) => void;
  // A tap on one of the edge's buttons, with the count of its click.
  onAct: (action: RowAction, clicks: number) => void;
}

export interface RowProps {
  // The row, which says the run hera puts its item in (`run`): a blocking
  // one is told from the others of its section by the look's bar.
  row: Extract<ScreenRow, { type: "item" }>;
  // The item's kind as hera sent it; null where the page holds no snapshot of the item.
  kind: string | null;
  // The wire time the row's age is counted from; null where the page holds no snapshot of the item.
  since: string | null;
  // The row is the selected one: the detail shows its item, or the keys act on it.
  selected: boolean;
  // A link brought the page to this row (the addendum, section 6).
  arrived: boolean;
  // The zone the age's exact form is read in.
  timeZone: string;
  onOpen: (itemId: string) => void;
  // What the row offers without being opened.
  controls?: RowControls;
  // The swipe on the row, where a holder hands one in; a row with no controls takes none.
  swipe?: RowSwipe;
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

// One of the row's own buttons, or one a swipe left at its edge. An answer
// shows the title core gives its button: among the row's options the
// option's own words, and at a swipe's edge its key, or the option whole
// for the one a full swipe commits; it is the look's primary button where
// hera recommends it. Any other act stands back, as an icon of the look's
// alone where it has one, and under its words where it has none, as More
// options is. Each is named by core's name for its action, which for an
// answer says the option whole, its words among them. A press is handed on
// with the count of its click, the event's `detail`.
function ActionButton({ action, busy, swiped, onAct }: { action: RowAction; busy: Busy; swiped?: boolean; onAct: (action: RowAction, clicks: number) => void }): VNode {
  const icon = actionIcon(action);
  const act = (event: MouseEvent): void => onAct(action, event.detail);
  const waits = startsWrite(action) && busy;
  const data = { action: actionCode(action) };
  const testid = swiped === true ? "swipe-action" : "row-action";
  if (action.type === "answer") {
    return (
      <Button variants={action.danger === true ? ["danger"] : action.recommended || action.submit === true ? ["primary"] : []} name={rowActionName(action)} testid={testid} data={data} busy={waits} onClick={act}>
        {action.title}
      </Button>
    );
  }
  if (icon !== undefined) return <Button variants={["icon", "quiet"]} icon={icon} name={rowActionName(action)} testid={testid} data={data} busy={waits} onClick={act} />;
  return (
    <Button variants={["quiet"]} testid={testid} data={data} busy={waits} onClick={act}>
      {rowActionName(action)}
    </Button>
  );
}

// A row of what was (core/stream/stable.ts; John's word of 2026-12-03: what he sees does not change under him): the
// row as it was last drawn, part for part in the same boxes, and inert. Its own control and each option's button
// are disabled where they stood, with the words they had; the buttons at a row's end, its menu and its swipe are
// not drawn, which take no room; and the line that says what became of its item stands where a row's age stands,
// over it, and takes none either (stream.css, .row-stale). It carries no `data-item`: its item's new row, where
// there is one, is the one the list's own readers of a row find by it.
export interface WasRowProps {
  row: Extract<ScreenRow, { type: "was" }>;
  // The item's kind as hera sent it, and the wire time the row's age is counted from, as the row had them.
  kind: string | null;
  since: string | null;
  timeZone: string;
  // Whether the list's rows are being picked: a row then has a checkbox before it, and this one a disabled one in its place.
  picking: boolean;
}

export function WasRow({ row, kind, since, timeZone, picking }: WasRowProps): VNode {
  const shown = row.row, own = rowButtons(row.actions), listed = row.actions.listed, lineId = "row-was-" + row.key;
  return (
    <li class="row" data-testid="row" data-stale={row.stale} data-was={row.itemId} data-was-key={row.key} data-kind={kind ?? undefined} data-run={row.run} data-dimmed="true" data-picking={flag(picking)}
      data-positron={flag(row.item.positron)} data-withheld={flag(!row.whole)} data-held={flag(row.held)}>
      {picking && (
        <label class="stream-pick">
          <input type="checkbox" class="check" aria-label={shown.accessibilityLabel} disabled />
        </label>
      )}
      <button type="button" class="btn btn--row" data-testid="row-open" aria-label={shown.accessibilityLabel} aria-describedby={lineId} disabled>
        <span class="btn-label stream-row">
          <span class="stream-row-kind">
            <span class="stream-row-dot">{shown.unopened && <span class="row-dot" data-testid="row-dot" aria-hidden="true" />}</span>
            <span class="tag tag--kind" data-testid="row-kind">{shown.kindLabel}</span>
            {shown.bang && <span class="row-mark" data-tone="danger" data-testid="row-bang" aria-hidden="true">!</span>}
          </span>
          <span class="stream-row-head">
            <span class="row-name" data-testid="row-title">{shown.title}</span>
            <span class="row-host" data-testid="row-host">{rowHost(shown.host)}</span>
            {shown.notSent && <span class="row-mark row-not-sent" data-tone="danger" data-testid="row-not-sent">{notSent}</span>}
            <span class="row-age">
              {since === null
                ? <span data-testid="row-age">{shown.age}</span>
                : <Time at={since} text={shown.age} timeZone={timeZone} testid="row-age" />}
            </span>
          </span>
          {shown.line !== null && <span class="row-line" data-testid="row-line">{shown.line}</span>}
          {shown.notDelivered !== null && <span class="row-line row-not-delivered" data-testid="row-not-delivered">{shown.notDelivered}</span>}
          {(shown.marks.length > 0 || shown.dimmed !== null) && (
            <span class="stream-row-marks">
              {shown.marks.map((mark) => <Mark key={mark.kind} mark={mark} />)}
              {shown.dimmed !== null && <span class="row-mark" data-testid="row-dim">{shown.dimmed}</span>}
            </span>
          )}
        </span>
      </button>
      <span class="row-stale" id={lineId} data-testid="row-stale">{row.line}</span>
      {own.options.length > 0 && (
        <div class="row-options" data-testid="row-options">
          {own.options.map((action) => (
            <Button key={actionCode(action)} variants={action.type === "answer" && action.danger === true ? ["danger"] : action.type === "answer" && (action.recommended || action.submit === true) ? ["primary"] : []} name={rowActionName(action)}
              testid="row-action" data={{ action: actionCode(action) }} disabled>
              {action.type === "answer" ? action.title : rowActionName(action)}
            </Button>
          ))}
        </div>
      )}
      {listed !== null && (
        <div class="row-listed" data-testid="row-listed">
          <ul class="row-listed-options">
            {listed.labels.map((label, place) => <li key={place} data-testid="row-listed-option">{label}</li>)}
            {listed.more && <li data-testid="row-listed-more">{moreOptions}</li>}
          </ul>
          {listed.reason !== null && <p class="option-reason" data-testid="row-listed-reason">{listed.reason}</p>}
        </div>
      )}
    </li>
  );
}

export function Row(props: RowProps): VNode {
  const { row } = props;
  const shown = row.row;
  const line = shown.line;
  const state = row.state;
  const stateId = "row-state-" + row.itemId;
  const open = (): void => props.onOpen(row.itemId);
  const controls = props.controls;
  // The row's own buttons, as core gives them.
  const own = controls === undefined ? null : rowButtons(controls.actions);
  const swipe = controls === undefined ? undefined : props.swipe;
  const picked = controls?.picked ?? null;
  // A press on one of the row's own buttons, and one on an item of its menu.
  const act = (action: RowAction, clicks: number): void => controls?.onAct(row.itemId, action, { by: "button", clicks });
  const menuAct = (action: RowAction, clicks: number): void => controls?.onAct(row.itemId, action, { by: "menu", clicks });
  // The browser's own menu gives way to the row's.
  const menuAsked = (event: MouseEvent): void => {
    event.preventDefault();
    controls?.onMenu(row.itemId, null);
  };
  return (
    <li
      class="row"
      data-testid="row"
      data-item={row.itemId}
      data-rev={row.item.rev}
      data-kind={props.kind ?? undefined}
      data-run={row.run}
      data-positron={flag(row.positron)}
      data-withheld={flag(!row.whole)}
      data-held={flag(row.held)}
      data-unopened={flag(shown.unopened)}
      data-dimmed={flag(shown.dimmed !== null)}
      data-selected={flag(props.selected)}
      data-arrived={flag(props.arrived)}
      data-picking={flag(picked !== null)}
      data-swiping={flag(swipe?.swiping === true)}
      onContextMenu={controls === undefined ? undefined : menuAsked}
      onPointerDown={swipe?.onPointerDown}
      onPointerMove={swipe?.onPointerMove}
      onPointerUp={swipe?.onPointerUp}
      onPointerCancel={swipe?.onPointerCancel}
    >
      {controls !== undefined && picked !== null && (
        <label class="stream-pick">
          <input type="checkbox" class="check" data-testid="select-box" aria-label={shown.accessibilityLabel} checked={picked}
            onChange={() => controls.onPick(row.itemId, !picked)} />
        </label>
      )}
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
            {shown.notSent && <span class="row-mark row-not-sent" data-tone="danger" data-testid="row-not-sent">{notSent}</span>}
            <span class="row-age">
              {props.since === null
                ? <span data-testid="row-age">{shown.age}</span>
                : <Time at={props.since} text={shown.age} timeZone={props.timeZone} testid="row-age" />}
            </span>
          </span>
          {line !== null && <span class="row-line" data-testid="row-line">{line}</span>}
          {shown.notDelivered !== null && <span class="row-line row-not-delivered" data-testid="row-not-delivered">{shown.notDelivered}</span>}
          {(shown.marks.length > 0 || shown.dimmed !== null) && (
            <span class="stream-row-marks">
              {shown.marks.map((mark) => <Mark key={mark.kind} mark={mark} />)}
              {shown.dimmed !== null && <span class="row-mark" data-testid="row-dim">{shown.dimmed}</span>}
            </span>
          )}
        </span>
      </button>
      {state !== null && <span class="vh" id={stateId}>{state}</span>}
      {controls !== undefined && own !== null && own.options.length > 0 && (
        <div class="row-options" data-testid="row-options">
          {own.options.map((action) => (
            <ActionButton key={actionCode(action)} action={action} busy={controls.busy} onAct={act} />
          ))}
        </div>
      )}
      {controls !== undefined && controls.actions.listed !== null && (
        <div class="row-listed" data-testid="row-listed">
          <ul class="row-listed-options">
            {controls.actions.listed.labels.map((label, place) => <li key={place} data-testid="row-listed-option">{label}</li>)}
            {controls.actions.listed.more && <li data-testid="row-listed-more">{moreOptions}</li>}
          </ul>
          {controls.actions.listed.reason !== null && <p class="option-reason" data-testid="row-listed-reason">{controls.actions.listed.reason}</p>}
        </div>
      )}
      {controls !== undefined && own !== null && (
        <div class="row-actions">
          {own.actions.map((action) => (
            <ActionButton key={actionCode(action)} action={action} busy={controls.busy} onAct={act} />
          ))}
          <Button variants={["icon", "quiet"]} menu="opener" icon="more" name={more} testid="row-more" expanded={controls.menuOpen}
            onClick={(event) => controls.onMenu(row.itemId, event.currentTarget)} />
        </div>
      )}
      {controls !== undefined && swipe !== undefined && swipe.edge !== null && (
        <div class="stream-swipe" data-edge={swipe.edge}>
          {swipe.label !== null && <span class="stream-swipe-label" data-testid="swipe-label">{swipe.label}</span>}
          {swipe.label === null && controls.actions[swipe.edge].map((action) => (
            <ActionButton key={actionCode(action)} action={action} busy={controls.busy} swiped onAct={swipe.onAct} />
          ))}
          {swipe.label === null && swipe.edge === "trailing" && (
            <Button variants={["icon", "quiet"]} menu="opener" icon="more" name={more} testid="swipe-more" expanded={controls.menuOpen} onClick={(event) => controls.onMenu(row.itemId, event.currentTarget)} />
          )}
        </div>
      )}
      {controls !== undefined && controls.menuOpen && <RowMenu actions={controls.actions.menu} busy={controls.busy} onAct={menuAct} />}
    </li>
  );
}
