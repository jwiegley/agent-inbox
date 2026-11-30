// An unreachable host's row at the end of its section (S4.8, S5.1; the
// look-and-feel addendum, 4.3): a row button with the disclosure's icon,
// which says whether it is open, over its items' rows while it is. Its line
// is core's (stream/screen.ts); the rows inside it are drawn by the screen
// and handed in. It is shut until John opens it, and keeps nothing itself.
import type { ComponentChildren, VNode } from "preact";
import type { ScreenRow } from "../../core/stream/screen";
import { Button } from "../look/Button";

export interface GroupProps {
  group: Extract<ScreenRow, { type: "group" }>;
  // Opens the group of this key, or shuts it.
  onToggle: (key: string) => void;
  // The group's rows, which are drawn while it is open.
  children?: ComponentChildren;
}

export function Group({ group, onToggle, children }: GroupProps): VNode {
  const toggle = (): void => onToggle(group.key);
  return (
    <li class="stream-group">
      <Button variants={["row"]} icon="disclose" expanded={group.open} testid="group" data={group.open ? { host: group.host, open: "true" } : { host: group.host }} onClick={toggle}>
        {group.line}
      </Button>
      {group.open && <ul class="stream-rows">{children}</ul>}
    </li>
  );
}
