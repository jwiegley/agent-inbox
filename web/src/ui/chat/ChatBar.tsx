// The chat's bar (the system design's S7.2; the look-and-feel addendum, 3.2;
// the design, 7.8 and D14): the way back, the screen's title, the
// inspector's button where the page offers the inspector, the pane of the
// chat's session where it has one, and the chat's own address as an anchor,
// which opens the chat in a tab of its own. That tab is a page of its own,
// with its own model of the chat (7.8).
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
}

export function ChatBar({ title, tag, onBack, onPane, inspector }: ChatBarProps): VNode {
  // An accessible name is a line of core's, handed to its attribute as a variable.
  const newWindow = L.openInNewWindow;
  return (
    <header class="bar" data-testid="chat-bar">
      <Button variants={["icon", "quiet"]} icon="back" name={L.inbox} testid="chat-back" onClick={onBack} />
      <h1 class="bar-title" data-testid="chat-title">{title}</h1>
      <div class="bar-actions">
        {inspector}
        {onPane !== null && <Button variants={["icon", "quiet"]} icon="pane" name={L.pane} testid="chat-pane" onClick={onPane} />}
        <a class="btn btn--icon btn--quiet" data-testid="chat-new-window" href={routePath({ name: "item", tag })} target="_blank" rel="noopener" aria-label={newWindow}>
          <Icon name="window" />
        </a>
      </div>
    </header>
  );
}
