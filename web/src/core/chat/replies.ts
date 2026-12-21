// John's own quick replies over a chat's composer (the look-and-feel
// addendum, section 8): the list he keeps in his settings, one for every
// chat, drawn as a strip of chips directly above the composer. A tap sends
// the reply as his message, as a chip of the chat's own does, and at once:
// his press confirms whatever hera would ask of it, a command or a steward's
// control, and no question is drawn (J253; ChatModel.sendOwnReply). This says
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
// hold, and for as long as a message of his waits in the outbox, which the
// list does not show and the model's view says (`queued`); while the
// bottom's controls wait (still.ts); and while the chat takes no text, one
// that needs the pane and one that is not listed (the design, 7.3 and 7.7
// point 6). The words stand meanwhile: a strip that takes no tap is drawn
// so, and not taken away, so that nothing moves.
//
// But while a switch of hera's stands against the chat's sends
// (chat/standing.ts), which is no wait and ends by nothing he does in the
// chat, neither strip is drawn: John's own and the chat's own (`ownReplies`,
// `chipsDrawn`; J141 as the lead applied it on 2026-12-04: a control he
// cannot use is not drawn). The reason's coming and going is a move of the
// chat's bottom, which the model holds its controls for (`ChatModel`'s
// face).
//
// The chat's own chips, hera's words, wait by the same rule where it bears
// on them (`chipsWait`): while the bottom's controls wait, while a send is
// on its way, through its hold, by the one function that says the list
// shows one (`showsAHold` of entries.ts), which the model's own chip send
// asks too, and while a message of John's waits in the outbox. hera keeps
// its chips offered until the session's next message and refuses no second
// message, so nothing else would hold a second tap: not while his first
// word is in its hold, and not while it waits for hera to be heard, after
// which hera would take both.
//
// The words of the strip are John's to change, in Settings, which may stand
// in another tab while a chat stands in this one. A change of the list that
// reaches a standing chat changes the words where they stood: that is a
// move of the chat's bottom, which the screen has the chat's model told of
// (`watchOwnReplies`, `ChatModel.ownRepliesChanged`).
import type { Cell } from "../observe";
import type { Settings } from "../store/settings";
import { showsAHold } from "./entries";
import type { ChatView } from "./model";

// The strip as a screen draws it: its words, in the list's order, whether its
// chips take no tap, and whether they take none only because the bottom's
// controls wait their settle time (`settling`): then they are drawn as ready.
export interface OwnReplies { words: string[]; disabled: boolean; settling: boolean }

// The strip of John's own quick replies, `list`, in a drawing of `view`.
// `pinnedOffersOptions` says whether a panel pinned over the composer
// offers options, and `sending` whether a write of the bottom's own is
// under way.
export function ownReplies(view: ChatView, pinnedOffersOptions: boolean, list: readonly string[], sending: boolean): OwnReplies {
  const drawn = view.quickReplies.length === 0 && !pinnedOffersOptions && list.length > 0 && view.standing === null;
  const held = view.draft !== "" || sending || showsAHold(view.entries) || view.queued || view.bottom.type === "needsPane" || !view.listed;
  return { words: drawn ? [...list] : [], disabled: drawn && (held || view.waits), settling: drawn && view.waits && !held };
}

// The chat's own chips as a drawing of `view` has them, hera's words in her
// order: none while a switch of hera's stands against the chat's sends,
// under which a chip's word would go nowhere (the head of this file).
export function chipsDrawn(view: ChatView): readonly string[] {
  return view.standing === null ? view.quickReplies : [];
}

// Whether the chat's own chips, in a drawing of `view`, take no tap and are
// drawn waiting: the bottom's controls wait, a write of the bottom's own is
// under way (`sending`), the list shows a message of John's in its hold, or
// a message of his waits in the outbox.
export function chipsWait(view: ChatView, sending: boolean): boolean {
  return view.waits || chipsHeld(view, sending);
}

// Whether the chat's own chips wait only because the bottom's controls wait
// their settle time, and nothing else of `chipsWait` holds them: they are
// then drawn as ready (ui/look/Button.tsx, `settling`).
export function chipsSettle(view: ChatView, sending: boolean): boolean {
  return view.waits && !chipsHeld(view, sending);
}

// Whether something other than the bottom's settle time holds the chat's own chips (`chipsWait`).
function chipsHeld(view: ChatView, sending: boolean): boolean {
  return sending || showsAHold(view.entries) || view.queued;
}

// Tells `changed` each time `settings`, the session's, come to hold another
// list of John's own quick replies than they held when last looked at:
// other words, more or fewer of them, or another order. The settings are
// set whole for any change of any of them, and one that leaves the list as
// it was tells nothing. The function returned ends the watch.
export function watchOwnReplies(settings: Cell<Settings>, changed: () => void): () => void {
  let last = settings.get().quick_replies;
  return settings.subscribe((now) => {
    const list = now.quick_replies;
    const same = list.length === last.length && list.every((word, at) => word === last[at]);
    last = list;
    if (!same) changed();
  });
}
