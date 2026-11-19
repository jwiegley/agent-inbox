// John's own quick replies over a chat's composer (the look-and-feel
// addendum, section 8): the list he keeps in his settings, one for every
// chat, drawn as a strip of chips directly above the composer. A tap sends
// the reply as his message, as a chip of the chat's own does. This says
// when the strip is drawn and when its chips take no tap; a screen draws
// what it gives, and decides nothing.
//
// The strip never stands in place of, or beside, a question's own answers:
// not while the chat shows chips of its own, hera's words for the newest
// agent message's question, and not while a panel pinned over the composer
// offers options. So one tap cannot be taken for the answer to a question
// on screen. With an empty list nothing is drawn.
//
// Its chips take no tap while the composer holds text, whose control is
// Send; while a send is on its way, from its tap, which the screen says,
// through its hold, which the chat's list shows as John's message in its
// hold; while the bottom's controls wait (still.ts); and while the chat
// takes no text, one that needs the pane and one that is not listed (the
// design, 7.3 and 7.7 point 6). The words stand meanwhile: a strip that
// takes no tap is drawn so, and not taken away, so that nothing moves.
import type { ChatView } from "./model";

// The strip as a screen draws it: its words, in the list's order, and whether its chips take no tap.
export interface OwnReplies { words: string[]; disabled: boolean }

// Whether the chat's list shows a message of John's in its hold.
function showsAHold(view: ChatView): boolean {
  return view.entries.some((entry) => entry.type === "message" && entry.message.from === "john" && entry.message.delivery?.state === "in_hold");
}

// The strip of John's own quick replies, `list`, in a drawing of `view`.
// `pinnedOffersOptions` says whether a panel pinned over the composer
// offers options, and `sending` whether a write of the bottom's own is
// under way.
export function ownReplies(view: ChatView, pinnedOffersOptions: boolean, list: readonly string[], sending: boolean): OwnReplies {
  const drawn = view.quickReplies.length === 0 && !pinnedOffersOptions;
  const disabled = view.draft !== "" || sending || showsAHold(view) || view.waits || view.bottom.type === "needsPane" || !view.listed;
  return { words: drawn ? [...list] : [], disabled: drawn && list.length > 0 && disabled };
}
