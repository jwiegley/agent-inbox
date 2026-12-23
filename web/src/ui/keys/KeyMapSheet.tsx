// The key map's sheet (the design, section 8; S11; the look-and-feel
// addendum, 4.6 and section 7): what `?` opens on every screen, and the
// `Key map` button at Settings' foot where there is no keyboard. It is the
// look's one sheet, of a kind of its own, named `Keys`: a modal dialog,
// under which only Escape reaches the page, which closes it, as the shell's
// close button and the scrim do.
//
// It holds no list of its own (the addendum, section 7). What it draws is
// core's value (keyHelpScreen of core/app/sheets.ts), which is the key map's
// own help, asked of the map at each drawing: for each group its name, in
// the label style; and for each binding its presses, each a `kbd` whose
// text is the key's cap, two presses joined by `then`, and beside them the
// name of what they do. So there is no second list to drift from what the
// one key listener reads. The groups are the map's own too, one for each
// screen it reads keys under and has a heading for, the pane's last, under
// `Pane`: the sheet shows every group whatever screen it was opened from.
//
// Whether it stands is core's record's (AppOver of core/app/over.ts): the
// root draws it while that record says so, and never under the root's cover.
// Both components here are functions of their props that call no hook.
import type { VNode } from "preact";
import { keyHelpScreen } from "../../core/app/sheets";
import type { KeyHelpGroupView } from "../../core/app/sheets";
import * as L from "../../core/lines";
import { Sheet } from "../item/Sheet";

export interface KeyHelpProps {
  // The key help, as core made it.
  groups: readonly KeyHelpGroupView[];
}

// The key help: its groups one under another, each a section under its
// name, whose rows are a list. A row is its keys and then what they do; the
// word between two keys is no key, and stands in no `kbd`.
export function KeyHelp({ groups }: KeyHelpProps): VNode {
  return (
    <div class="key-map" data-testid="key-map">
      {groups.map((group) => (
        <section key={group.group} class="key-group" data-testid="key-group" data-group={group.group}>
          <h3 class="label" data-testid="key-group-title">{group.title}</h3>
          <ul class="key-rows">
            {group.rows.map((row) => (
              <li key={row.id} class="key-row" data-testid="key-row">
                <span class="key-keys" data-testid="key-keys">
                  {row.caps.map((cap, place) => [place > 0 && <span key={"then " + place}>{L.keyThen}</span>, <kbd key={"key " + place}>{cap}</kbd>])}
                </span>
                <span data-testid="key-action">{row.action}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export interface KeyMapSheetProps {
  // hera takes a flag on a session (J272): the help names its key.
  flags: boolean;
  // The control that opened the sheet, which takes the focus back; null for a sheet a key opened, where the browser's own return stands.
  opener: HTMLElement | null;
  // Escape, the scrim and the close button: the sheet is to be closed.
  onClose: () => void;
}

export function KeyMapSheet({ flags, opener, onClose }: KeyMapSheetProps): VNode {
  return (
    <Sheet kind="keys" title={L.keys} opener={opener} onClose={onClose}>
      <KeyHelp groups={keyHelpScreen(flags)} />
    </Sheet>
  );
}
