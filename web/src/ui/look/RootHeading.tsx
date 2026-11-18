// The heading of a root's screen (the look-and-feel addendum, section 11):
// the root's name in the display treatment and, where the heading carries
// counts or a host, the rest after it in its own case. The capitals are the
// sheet's alone, so the heading's text is the name, a space and the rest, as
// lines.ts gives them, for a reader of the page and for a copy. It is the
// element a change of root takes the focus to (3.1), by its id. In the
// list's pane the sheet keeps it to one line, its name whole and the rest
// cut at its end, so that a change of the counts moves no row.
import type { VNode } from "preact";

export interface RootHeadingProps {
  // The root's name, a line of core/lines.ts.
  name: string;
  // What follows the name in the heading's line; nothing is drawn for none, and for an empty one.
  rest?: string | null;
  // The heading's test id, where a screen has its own; `root-title` otherwise.
  testid?: string;
}

export function RootHeading(props: RootHeadingProps): VNode {
  const rest = typeof props.rest === "string" && props.rest !== "" ? " " + props.rest : null;
  return (
    <h1 class="root-title" id="root-title" tabindex={-1} data-testid={props.testid ?? "root-title"}>
      <span class="display">{props.name}</span>
      {rest !== null && <span class="root-title-rest">{rest}</span>}
    </h1>
  );
}
