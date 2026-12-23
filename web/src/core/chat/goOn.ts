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
//
// Since J210 a reply made in a chat that stands in the pass is such a going
// on too (`repliesPark`): the message parks its chat as hera takes it, and
// the screen goes on once that very write was taken. An option of a pinned
// question answered there goes on once the flow has taken the answer
// (`answerTaken`); it is an answer to an item, and parks nothing.
import type { HistoryState } from "../app/routes";
import type { FlowResult } from "../item/answerFlow";

// Where going on from a chat leads, by what its entry's state holds: `back`
// where the chat was pushed over an item's screen (`from` is `item`), and
// `pass` otherwise, the next item of the pass the item's screen walks.
export function goesOn(state: HistoryState): "back" | "pass" {
  return state.from === "item" ? "back" : "pass";
}

// Whether a reply John makes in the chat parks it and takes the screen on
// (J210, his choice of 2026-12-09: "Everything moves on, Send too"; his
// J206: "I never want to be held waiting while transmission is going on,
// especially when that transmission work almost always succeeds. If it
// doesn't succeed, then it can return back to the inbox as something I need
// to review"): where the chat stands in the pass, opened from its row or
// come to by the pass. hera puts the chat down as she takes the message
// (C3.4, CC-180), and brings it back as a row at the session's reply, or
// where the message did not reach its session; his Undo of the message,
// from the strip of the screen that follows, has her put the chat back as it
// stood (CC-181), and his words go to its composer. A chat pushed over an
// item's screen is as it was: he opened it to write, its way back is the
// item, and nothing parks and nothing goes on by itself.
export function repliesPark(state: HistoryState): boolean {
  return goesOn(state) === "pass";
}

// Whether the flow has taken an answer, so that the screen of a chat in the
// pass goes on from a pinned question's option (J210): held by hera or kept
// by the outbox. A refusal and an uncertain answer leave him in the chat
// with their line, and so does a press that answered nothing (null).
export function answerTaken(result: FlowResult | null): boolean {
  return result !== null && (result.type === "held" || result.type === "queued");
}

// What a leaving reads of a chat's model: the clock of the chat's bottom,
// and its three held writes, Done for now or Mark read, Not a question, and
// Flag, which leaves the chat with everything of its session (J272).
export interface Leaving {
  still: { waits: () => boolean };
  leave: () => Promise<unknown>;
  notAQuestion: () => Promise<unknown>;
  flag: () => Promise<unknown>;
}

// Leaves the chat by the write `how` names, and goes on at once (`goOn`);
// it says whether it did. While the bottom's controls wait nothing is
// written and nothing goes on, whatever a screen drew.
export function leaveAndGoOn(chat: Leaving, how: "leave" | "notAQuestion" | "flag", goOn: () => void): boolean {
  if (chat.still.waits()) return false;
  void chat[how]();
  goOn();
  return true;
}

// Does `then` once `asked` has resolved true, and only while `shown` says
// that the screen still shows the chat the press was made on: asked then,
// not at the press.
export async function thenIfStillShown(asked: Promise<boolean>, shown: () => boolean, then: () => void): Promise<void> {
  if ((await asked) && shown()) then();
}
