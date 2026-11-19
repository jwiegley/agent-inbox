// The line of a stream with nothing left (S5.7; the design, 7.4; the
// look-and-feel addendum, 4.15): one short sentence in the place of the
// rows. Its words are core's (stream/screen.ts), which gives them only once
// a sync has ended on a stream that holds nothing.
import type { VNode } from "preact";

export interface EndLineProps {
  // streamClear's line.
  line: string;
}

export function EndLine({ line }: EndLineProps): VNode {
  return <p class="empty" data-testid="stream-clear">{line}</p>;
}
