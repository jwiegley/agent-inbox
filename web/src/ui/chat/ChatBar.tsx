// The chat's bar (the system design's S7.2; the look-and-feel addendum, 3.2
// and 4.7; the design, 7.8 and D14): the way back, the screen's title, the
// inspector's button where the page offers the inspector, the pane of the
// chat's session where it has one, the chat's own address as an anchor,
// which opens the chat in a tab of its own, and More. That tab is a page of
// its own, with its own model of the chat (7.8).
//
// More opens the chat's menu (the parity pass's Task 24), which holds Copy
// id, the chat's own id, and before it Flag, where the chat's session can be
// flagged from it (J272): the bottom has a Flag beside Done for now alone,
// and none under a composer that holds his words. The native chat's menu
// holds one entry, Open in New Window, which stands on this bar as the
// anchor; the menu repeats nothing of the bar. It never offers Not a
// question: hera takes no such mark for a chat (C3.3), and a chat leaves the
// stream with Done for now. Whether the menu is open is core's record's to
// say (chat/over.ts), and Copy id takes the focus as the menu opens, by its
// mark here: it starts no write, so a key that reaches the menu before John
// has looked at it writes nothing.
//
// The title is made by core and is never a Positron chat's own (C1.6): it
// goes where the page's title goes. The anchor's address is this page's own,
// made from the chat's tag by the routes' one function, and the tab it opens
// is handed no opener.
//
// It is a function of its props and keeps nothing.
import type { ComponentChildren, VNode } from "preact";
import { routePath } from "../../core/app/routes";
import * as L from "../../core/lines";
import { Icon } from "../Icon";
import { Button } from "../look/Button";
import type { Busy } from "../look/Button";

export interface ChatBarProps {
  // The screen's title: a line of core's, or a title made by core.
  title: string;
  // The chat's own tag, which its route names.
  tag: string;
  // The way back: the browser's own Back, or the stream where this entry is the page's first.
  onBack: () => void;
  // Opens the pane of the chat's session; null for a chat with no pane session.
  onPane: (() => void) | null;
  // The button that shows and hides the inspector, which the page draws where it offers the inspector; nothing elsewhere.
  inspector?: ComponentChildren;
  // The freshness line as a bar's end holds it, its dot and one word (J116), which the page draws for a chat's page in one column; nothing elsewhere.
  status?: ComponentChildren;
  // Whether the chat's menu is open.
  menuOpen: boolean;
  // More is pressed: the menu opens, or shuts.
  onMenu: (event: MouseEvent) => void;
  // The menu's Copy id.
  onCopyId: () => void;
  // The menu's Flag (J272); null or left out where the chat offers none. And whether it waits, as the bottom's controls that start a write do.
  onFlag?: (() => void) | null;
  flagBusy?: Busy;
}

export function ChatBar({ title, tag, onBack, onPane, inspector, status, menuOpen, onMenu, onCopyId, onFlag = null, flagBusy }: ChatBarProps): VNode {
  // An accessible name is a line of core's, handed to its attribute as a variable.
  const newWindow = L.openInNewWindow;
  return (
    <header class="bar" data-testid="chat-bar" data-menu={menuOpen ? "true" : undefined}>
      <Button variants={["icon", "quiet"]} icon="back" name={L.inbox} testid="chat-back" onClick={onBack} />
      <h1 class="bar-title" data-testid="chat-title">{title}</h1>
      <div class="bar-actions">
        {status}
        {inspector}
        {onPane !== null && <Button variants={["icon", "quiet"]} icon="pane" name={L.pane} testid="chat-pane" onClick={onPane} />}
        <a class="btn btn--icon btn--quiet" data-testid="chat-new-window" href={routePath({ name: "item", tag })} target="_blank" rel="noopener" aria-label={newWindow} title={newWindow}>
          <Icon name="window" />
        </a>
        <Button variants={["icon", "quiet"]} menu="opener" icon="more" name={L.more} testid="chat-more" expanded={menuOpen} onClick={onMenu} />
      </div>
      {menuOpen && (
        <div class="menu" role="menu" aria-label={L.more}>
          {onFlag !== null && <Button variants={["row"]} menu="item" testid="chat-menu-flag" busy={flagBusy} onClick={onFlag}>{L.flagAction}</Button>}
          <Button variants={["row"]} menu="item" testid="chat-menu-copy" data={{ focus: "true" }} onClick={onCopyId}>{L.copyIdAction}</Button>
        </div>
      )}
    </header>
  );
}
