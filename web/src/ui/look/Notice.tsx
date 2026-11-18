// The notice line (the look-and-feel addendum, 4.9): one passing line for
// what belongs to no single thing on screen, as the two lines of a link that
// could not be resolved and a refusal with no row to sit on. It is one
// element, in the page from the start, which a reader's software watches:
// the sheet gives it no box while it holds nothing, and does not take it out
// of the page, so that its first line is heard; its tone is its attribute.
// In the list's pane the sheet lays it over the top of the list, where it
// takes no room from the rows: its coming and its going move none.
// What it shows, and for how long, is the board's (core/notice.ts); this
// draws the board's view and keeps nothing.
import type { VNode } from "preact";
import type { NoticeView } from "../../core/notice";

export interface NoticeProps {
  // What the board shows: a text, or none, and its tone.
  view: NoticeView;
  // The line's test id where a screen has its own; `stream-line`, the list's, otherwise.
  testid?: string;
}

export function Notice(props: NoticeProps): VNode {
  return (
    <div class="notice" role="status" data-tone={props.view.tone} data-testid={props.testid ?? "stream-line"}>
      {props.view.text}
    </div>
  );
}
