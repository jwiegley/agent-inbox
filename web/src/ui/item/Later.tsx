// A screen a later plan fills (the plan's reading 9): the two screens that
// are pushed over an item or a chat, the pane of the session that asks it and
// that session itself (W4). Until then each shows its heading and the way
// back, and no other word. It stands where the item's screen stands, with
// the item's bar in its own form: the way back, then the heading as the
// bar's title. A chat, whose item opens at the item's route, has its own
// screen (ui/chat/ChatScreen.tsx).
//
// It is a function of its props and keeps nothing.
import type { ComponentChildren, VNode } from "preact";
import { Button } from "../look/Button";

export interface LaterProps {
  // Which screen it stands for.
  view: "pane" | "session";
  // The screen's heading: a line of core's, or a title made by core.
  heading: string;
  // The name of the way back: a line of core's.
  back: string;
  onBack: () => void;
  // What the frame pins under the bar of the one pane under 700; nothing beside a list.
  pinned?: ComponentChildren;
}

export function Later({ view, heading, back, onBack, pinned }: LaterProps): VNode {
  return (
    <div class="item" data-testid="later" data-view={view}>
      <header class="bar">
        <Button variants={["icon", "quiet"]} icon="back" name={back} testid="later-back" onClick={onBack} />
        <h1 class="bar-title" data-testid="later-heading">{heading}</h1>
      </header>
      {pinned}
      <div class="scroll scroll--last" />
    </div>
  );
}
