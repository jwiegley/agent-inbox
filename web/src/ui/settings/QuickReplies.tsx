// The quick replies' editor (the look-and-feel addendum, section 8): a group
// of Settings named `Quick replies`. One row for each reply, a one-line
// field to edit it and three icon buttons that move it up, move it down and
// remove it; at the foot a field with Add; and under them the count against
// 12 and, for a reply that was refused, the line that says why. There is no
// drag: the order is changed by the two buttons.
//
// What is drawn is core's, as one value (the ReplyEditor of
// core/settings/screen.ts): each field's text is the editor's own, so that
// it stands through every drawing, and whether a button waits is the
// editor's too. A row's field tells the editor of each key and commits at
// its `change`, when it is left or takes Return, so that a half-typed edit
// is never judged. Return in the field of a new reply adds it, as Add does:
// the two are a form of that one field, whose submission the page keeps. A
// row is keyed by its place, so a field is the same element whatever reply
// stands in it. Each field is named by its place, the new reply's by its own
// name, and a row's three buttons, named alike on every row, are each
// described by their row's field. A function of its props, which calls no hook.
import type { VNode } from "preact";
import * as L from "../../core/lines";
import type { RepliesDrawn } from "../../core/settings/screen";
import { Button } from "../look/Button";
import type { Busy } from "../look/Button";

export interface QuickRepliesProps {
  // The editor, as core drew it.
  drawn: RepliesDrawn;
  // The text of the field of a new reply changed.
  onTyped: (text: string) => void;
  // Return in that field.
  onEntered: () => void;
  // Add was pressed, by a click of that count.
  onAdd: (clicks: number) => void;
  // The text of the field of the row at a place changed.
  onRowTyped: (index: number, text: string) => void;
  // That field was left, or took Return, holding a text.
  onRowChanged: (index: number, text: string) => void;
  // Move up, or Move down, was pressed on the row at a place, by a click of that count.
  onMove: (index: number, up: boolean, clicks: number) => void;
  // Remove was pressed on the row at a place, by a click of that count.
  onRemove: (index: number, clicks: number) => void;
}

// The id of the group's heading, which names it, and of its status, which says more of the field of a new reply.
const LABEL_ID = "quick-replies-label";
const STATUS_ID = "quick-replies-status";

// The id of the field of the row at a place, by which the row's three buttons say which reply they move or remove:
// the three are named alike on every row, and a field that says more of a button says its text.
function fieldId(index: number): string {
  return "quick-reply-" + String(index);
}

export function QuickReplies({ drawn, onTyped, onEntered, onAdd, onRowTyped, onRowChanged, onMove, onRemove }: QuickRepliesProps): VNode {
  // The rows' wait is their settle time and nothing else (core/settings/screen.ts): its buttons take no press, and are drawn as ready.
  const wait: Busy = drawn.waits && "settling";
  return (
    <section class="setting" role="group" aria-labelledby={LABEL_ID} data-testid="quick-replies">
      <h2 class="label" id={LABEL_ID}>{L.quickReplies}</h2>
      <ul class="settings-replies">
        {drawn.rows.map((row) => (
          <li class="edit-row" key={row.index} data-testid="reply-row" data-index={row.index}>
            <input class="field" type="text" id={fieldId(row.index)} data-testid="reply-field" aria-label={L.quickReplyAt(row.index + 1)} value={row.text}
              onInput={(event) => onRowTyped(row.index, event.currentTarget.value)} onChange={(event) => onRowChanged(row.index, event.currentTarget.value)} />
            {/* The first reply does not move up, nor the last down: that button is disabled, and never waits. */}
            <Button variants={["icon", "quiet"]} icon="up" name={L.moveUp} testid="reply-up" describedBy={fieldId(row.index)} disabled={row.first} busy={!row.first && wait}
              onClick={(event) => onMove(row.index, true, event.detail)} />
            <Button variants={["icon", "quiet"]} icon="down" name={L.moveDown} testid="reply-down" describedBy={fieldId(row.index)} disabled={row.last} busy={!row.last && wait}
              onClick={(event) => onMove(row.index, false, event.detail)} />
            <Button variants={["icon", "quiet"]} icon="close" name={L.remove} testid="reply-remove" describedBy={fieldId(row.index)} busy={wait}
              onClick={(event) => onRemove(row.index, event.detail)} />
          </li>
        ))}
      </ul>
      <form class="edit-row" onSubmit={(event) => {
        event.preventDefault();
        onEntered();
      }}>
        <input class="field" type="text" data-testid="reply-new" aria-label={L.newQuickReply} aria-describedby={STATUS_ID} enterkeyhint="done" value={drawn.fresh}
          onInput={(event) => onTyped(event.currentTarget.value)} />
        <Button testid="reply-add" busy={wait} onClick={(event) => onAdd(event.detail)}>{L.add}</Button>
      </form>
      <div class="settings-status" id={STATUS_ID} role="status" data-testid="reply-status">
        <p class="field-status" data-testid="reply-count">{drawn.count}</p>
        {drawn.line !== null && <p class="field-status" data-tone="danger" data-testid="reply-refused">{drawn.line}</p>}
      </div>
    </section>
  );
}
