// A chat whose session stands in a question (CC-170). While hera's reader
// reads a call pending in a session, that session's chat of the direct
// route carries the mark `A question is open in the session: answer it
// first` and its Chat is disabled with that line; a message to it, and a
// Send again, hera refuses. When the call is over the mark comes off. So
// the mark comes and goes while a chat is listed and while it is open, by
// no act of his, each time its session asks and is answered.
//
// The page draws a chat with a mark as one that takes no text, under the
// mark's line (chat/model.ts, `paneLine`). What this mark asks beside:
// - the chat's row stays the row it was, in its place, and reads as it
//   read: the mark is no reason to answer at a terminal, the question it
//   speaks of is a row of its own, and a row that left and came back with
//   every question would move the list twice by no press of his (J117);
// - a message's Send again is not offered while it stands, since hera
//   would refuse it;
// - what he typed stays his: a draft in the composer is kept through the
//   mark's coming and going, neither cleared nor sent.
import type { Item } from "../wire/item";

// hera's line for the mark (the gateway's `vocab.CHAT_UNDER_QUESTION`): the wire's value, compared whole.
export const CHAT_UNDER_QUESTION = "A question is open in the session: answer it first";

// Whether `item` is a chat that hera marks so.
export function underQuestion(item: Item): boolean {
  return item.kind === "chat" && item.marks.needs_pane === CHAT_UNDER_QUESTION;
}
