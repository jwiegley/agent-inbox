// The notice line (the look-and-feel addendum, 4.9): one passing line for
// what belongs to no single thing on screen, as the two lines of a link that
// could not be resolved and a refusal with no row to sit on. It is one
// element, in the page from the start, which a reader's software watches:
// the sheet gives it no box while it holds nothing, and does not take it out
// of the page, so that its first line is heard; its tone is its attribute.
// The frame draws it in the foot band (Frame.tsx; J95), whose room is
// there always: its coming and its going move nothing. Until J95 the sheet
// laid it over the top of a pane's scroller. A finger's tap on it ends at it
// (tapEnds.ts, `tapTaken`, the undo strip's rule too): the notice holds no
// control, and no click comes of a tap on it, for anything. WebKit gave the
// click of a tap within a finger's reach of the notice's edge to a row
// near it, which opened (e2e/stream.spec.ts,
// aPressOnTheNoticeReachesNoRow). A touch that can no longer be ended, a
// scroll's of a notice of many lines, is left alone.
// What it shows, and for how long, is the board's (core/notice.ts); this
// draws the board's view and keeps nothing.
import type { VNode } from "preact";
import type { NoticeView } from "../../core/notice";
import { tapTaken } from "./tapEnds";

export interface NoticeProps {
  // What the board shows: a text, or none, and its tone.
  view: NoticeView;
  // The line's test id where a screen has its own; `stream-line`, the list's, otherwise.
  testid?: string;
}

export function Notice(props: NoticeProps): VNode {
  return (
    <div class="notice" role="status" data-tone={props.view.tone} data-testid={props.testid ?? "stream-line"} onTouchEnd={tapTaken}>
      {props.view.text}
    </div>
  );
}
