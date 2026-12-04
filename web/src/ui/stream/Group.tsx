// An unreachable host's row at the end of its section (S4.8, S5.1; the
// look-and-feel addendum, 4.3): a row button with the disclosure's icon,
// which says whether it is open, over its items' rows while it is. Its line
// is core's (stream/screen.ts); the rows inside it are drawn by the screen
// and handed in. It is shut until John opens it, and keeps nothing itself.
//
// A group of what was (core/stream/stable.ts; John's word of 2026-12-03:
// what he sees does not change under him) is the same row with the line it
// had, still his to open and shut, the rows inside it rows of what was; and
// the line that says what became of it stands over the row's end and takes
// no room (stream.css, .row-stale), as on an item's row of what was. It
// carries its key (`data-was-key`), by which the screen lets it go where
// its going moves nothing a pointer rests on (J147; StreamScreen.tsx's
// sweep): whole, with the rows inside it.
import type { ComponentChildren, VNode } from "preact";
import type { ScreenRow } from "../../core/stream/screen";
import { Button } from "../look/Button";

export interface GroupProps {
  group: Extract<ScreenRow, { type: "group" }>;
  // Opens the group whose opening is kept under this key (the group's `opens`), or shuts it.
  onToggle: (key: string) => void;
  // The group's rows, which are drawn while it is open.
  children?: ComponentChildren;
}

export function Group({ group, onToggle, children }: GroupProps): VNode {
  const toggle = (): void => onToggle(group.opens);
  const lineId = "group-was-" + group.key;
  return (
    <li class="stream-group" data-was={group.stale === null ? undefined : "true"} data-was-key={group.stale === null ? undefined : group.key}>
      <Button variants={["row"]} icon="disclose" expanded={group.open} testid="group" data={group.open ? { host: group.host, open: "true" } : { host: group.host }} onClick={toggle}
        describedBy={group.stale === null ? undefined : lineId}>
        {group.line}
      </Button>
      {group.stale !== null && <span class="row-stale" id={lineId} data-testid="group-stale">{group.stale}</span>}
      {group.open && <ul class="stream-rows">{children}</ul>}
    </li>
  );
}
