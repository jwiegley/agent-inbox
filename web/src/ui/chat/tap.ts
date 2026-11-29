// The listener of a control that sends in a chat (the design, 7.7 point 3):
// Send, a chip, a quick reply, Send again, and the two keys that send. A
// message, a chip's word and a Send again each name the newest agent message
// the chat's list had drawn when John tapped, so the record of what was drawn
// (core/chat/drawn.ts) is read in the tap's own event, first, before the act
// does anything and before anything is waited for: by then the list may draw
// a message he had not read.
//
// This file alone, of the components, takes the record's value, and it waits
// for nothing: test/policy/scan.ts holds it to both (scanTap), by word, so
// that neither a promise nor a word for one is written here, in a comment
// either.
import type { DrawnList, ShownAtTap } from "../../core/chat/drawn";

// The listener of a control that sends: at the tap it takes what `drawn`
// says the list had drawn, and hands it to `act`, which sends with it. The
// value names the chat whose list the record is of, beside the message, and
// the act hands it on as it is: the chat's model sends under no tap of
// another chat's record (core/chat/model.ts). It is null for a chat that was
// not listed, which takes no send (7.7 point 6): the act is handed that too,
// and says so on the screen.
export function atTap(drawn: DrawnList, act: (tap: ShownAtTap | null) => void): () => void {
  return () => {
    const tap = drawn.takeAtTap();
    act(tap);
  };
}
