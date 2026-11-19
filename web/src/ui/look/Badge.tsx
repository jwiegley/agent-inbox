// A badge: a count (the look-and-feel addendum, 4.2). It is not drawn at
// zero, and never empty. After the digits it holds the count's unit, which is
// not drawn and is read out, so that what the badge describes is read with a
// count and what it counts.
import type { VNode } from "preact";

export interface BadgeProps {
  // The element's id, by which what the count describes names it (aria-describedby).
  id: string;
  count: number;
  // What is counted, a line of core/lines.ts.
  unit: string;
  // What must be seen, or what is wrong: the fill is the sheet's.
  tone: "attention" | "danger";
  testid?: string;
}

export function Badge(props: BadgeProps): VNode | null {
  // Nothing for 0 or less, and nothing for what is no count at all.
  if (!(props.count > 0)) return null;
  const spoken = " " + props.unit;
  return (
    <span class="badge" id={props.id} data-tone={props.tone} data-testid={props.testid}>
      {props.count}
      <span class="vh">{spoken}</span>
    </span>
  );
}
