// A time (the look-and-feel addendum, 5): every time, age and date a screen
// draws is this one element. Its `datetime` is the wire time as the gateway
// served it; its text is the caller's own words, a clock time, an age or a
// day, as lines.ts and the screen compose them; and its title is the moment's
// exact form in the reader's zone, so that a pointer can ask when exactly.
// The numerals keep their columns by the sheet's rule for the element. It is
// a function of its props and keeps nothing: an age that grows is drawn again
// by its screen.
import type { VNode } from "preact";
import { exactTitle } from "../../core/exactTime";
import { parseWireTime } from "../../core/wire/time";

export interface TimeProps {
  // The wire time, as served: 2026-11-07T22:20:05.123Z.
  at: string;
  // What is shown.
  text: string;
  // The zone the exact form is read in: the browser's.
  timeZone: string;
  testid?: string;
}

export function Time(props: TimeProps): VNode {
  const moment = parseWireTime(props.at);
  // What is no wire time has no exact form, and no title is made up for it.
  const exact = moment === null ? undefined : exactTitle(moment, props.timeZone);
  return (
    <time datetime={props.at} title={exact} data-testid={props.testid}>
      {props.text}
    </time>
  );
}
