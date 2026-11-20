// Where a chat goes on to (the system design's S5.7 and S7.2): what Next,
// Done for now and the keys that go on do once John is done with a chat for
// the moment. `goOn()` of ChatView.swift, carried; what differs is said
// here.
//
// A chat is an item, drawn in the item's screen's place and standing in the
// pass that screen walks. So going on is one of two things, and the entry's
// own state says which (`goesOn`): the way back, where the chat was pushed
// over an item's screen, whose item is then on screen again; and else the
// pass's next item, which the item's screen's model comes to, and whose end
// is that screen's end line. No entry of the history is written for either.
//
// The leaving of a chat is a held write of its model's and then the going
// on, at once: the strip offers the write's Undo on the screen that follows.
// The model takes no leaving while the bottom's controls wait (still.ts), so
// neither does the going on (`leaveAndGoOn`): a press that wrote nothing
// must not pass the chat.
//
// What follows a wait, the going on after a send and the way back after an
// Undo, is done only while the screen still shows the chat the press was
// made on (`thenIfStillShown`): by then the pass may show another.
import type { HistoryState } from "../app/routes";

// Where going on from a chat leads, by what its entry's state holds: `back`
// where the chat was pushed over an item's screen (`from` is `item`), and
// `pass` otherwise, the next item of the pass the item's screen walks.
export function goesOn(state: HistoryState): "back" | "pass" {
  return state.from === "item" ? "back" : "pass";
}

// What a leaving reads of a chat's model: the clock of the chat's bottom,
// and its two held writes, Done for now or Mark read, and Not a question.
export interface Leaving {
  still: { waits: () => boolean };
  leave: () => Promise<unknown>;
  notAQuestion: () => Promise<unknown>;
}

// Leaves the chat by the write `how` names, and goes on at once (`goOn`);
// it says whether it did. While the bottom's controls wait nothing is
// written and nothing goes on, whatever a screen drew.
export function leaveAndGoOn(chat: Leaving, how: "leave" | "notAQuestion", goOn: () => void): boolean {
  if (chat.still.waits()) return false;
  void (how === "leave" ? chat.leave() : chat.notAQuestion());
  goOn();
  return true;
}

// Does `then` once `asked` has resolved true, and only while `shown` says
// that the screen still shows the chat the press was made on: asked then,
// not at the press.
export async function thenIfStillShown(asked: Promise<boolean>, shown: () => boolean, then: () => void): Promise<void> {
  if ((await asked) && shown()) then();
}
