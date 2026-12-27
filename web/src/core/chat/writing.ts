// Whether John writes in a chat (the system design's S7.2): while he does,
// the questions pinned over the composer are collapsed, each to its line and
// its bar, so that the messages keep their room (chat/questions.ts). The
// native screen read it off the keyboard; this client decides it here, of
// what the screen says a press or the focus landed on, and a screen draws
// what `drawn` answers and decides nothing.
//
// The parts of a chat's screen a press or the focus can land on:
//
// - composer: the composer's field.
// - bottom: anything else of the chat's pinned bottom, the pinned panels,
//   the chips, Send, what stands under the composer, and what stands over
//   the chat, the confirmation and a pinned question's sheet.
// - listControl: a write control of the list, Undo or Send again under a
//   message of John's.
// - elsewhere: anything else, the list's text and its padding, the bar, and
//   no element at all.
//
// The rules:
//
// - The composer's focus begins writing.
// - The focus going elsewhere ends it, and so does a press elsewhere once
//   the composer has not the focus. While the composer keeps the focus a
//   press elsewhere ends nothing, and the blur decides: on a desktop the
//   blur follows the press, and on a phone a touch on the list, a scroll's
//   or a tap's on a link, leaves the field focused and the keyboard up, and
//   the collapsed panels do not open out under the finger.
// - A focus or a press on the bottom or on a write control of the list
//   changes nothing. While John writes, a press on a pinned option, a chip,
//   Send again or a message's Undo is a press on a control he sees; were
//   writing to end at it, the panels would open out a frame later, the
//   bottom grow and the list move, and the control would have left the
//   pointer before the hand's mouseup: the press would be taken by nothing,
//   and for an Undo the hold's seconds are running.
// - When the composer loses the focus, what took it decides: the bottom, a
//   write control of the list or the composer itself changes nothing, and
//   anything else, or nothing, ends writing, but for a press that is held.
// - While a pointer is down on the bottom or on a write control of the
//   list, neither a blur to elsewhere or to nothing nor a focus elsewhere
//   ends writing: the press caused it. WebKit gives a button no focus at a
//   press: the composer's blur then names nothing, or the list, which can
//   take the focus, and a focus on the list follows, all under the press.
//   At the release nothing ends writing by itself: the next blur, focus or
//   press decides. A pointer that was lifted, or cancelled, is down no
//   longer, and a blur nothing caused, as when the window loses the focus
//   and at Escape's, ends writing.
// - A finger's tap moves the focus only once the finger was lifted: an
//   engine tells a tap on a control that takes no focus, as one that is
//   drawn waiting, as the press, the lift, and then the composer's blur to
//   nothing, or to the list with a focus on it. So a pointer that is lifted
//   from the bottom or from a write control of the list while the composer
//   still has the focus stays noted, as lifted, for TAP_MS by the page's
//   clock: a blur to elsewhere or to nothing and a focus elsewhere inside
//   that time are its tap's own, and end nothing. After that time a blur is
//   no tap's, as when John puts the keyboard away after a tap that moved no
//   focus. A pointer lifted once the composer had lost the focus, as a
//   mouse's is, has caused its blur already and is not noted.
// - One pointer is noted, the last that came down. A lift may be told by no
//   one, as one outside the page: the pointer noted is forgotten at the next
//   press, which is noted in its place, and when the composer takes the
//   focus, through which no held press on a control passes. A pointer noted
//   as lifted is forgotten at the same two.
// - A chat that takes no text has no composer, and is not written in: asked
//   in each drawing, that ends writing.
//
// So after a press on a control of the bottom or the list the panels stay
// collapsed, as while he writes, until John presses or focuses elsewhere.
//
// `changes` moves on whenever writing begins or ends by a press or the
// focus, by which a screen that reads it is drawn again. The end that
// `drawn` itself makes moves nothing: the drawing that asked is the one
// that draws it.
import { Cell } from "../observe";
import { SETTLE_MS } from "../settle";

// A part of a chat's screen, as a press or the focus lands on it.
export type ChatPart = "composer" | "bottom" | "listControl" | "elsewhere";

// For how long after a pointer's lift a blur of the composer, and the focus
// that follows it, are read as that tap's own: the settle time, which is
// what this client gives the second event of one hurried act everywhere
// (settle.ts). An engine moves the focus for a finger's tap at the click it
// makes of the tap, which follows the lift at once.
export const TAP_MS = SETTLE_MS;

// Whether a press on `part` is one on a control John uses while he writes: it keeps him writing through the blur it causes.
function keeps(part: ChatPart | null): boolean {
  return part === "bottom" || part === "listControl";
}

export class Writing {
  // Counts the times writing began or ended by a press or the focus.
  readonly changes = new Cell<number>(0);

  readonly #now: () => number;
  #writing = false;
  // Whether the composer has the focus, as its focus and its blur said.
  #composerFocused = false;
  // The part a pointer is down on; null while none is.
  #down: ChatPart | null = null;
  // The page's clock when a pointer was last lifted from a control while the composer had the focus; null where none is noted so.
  #liftedAt: number | null = null;

  // `now` is the page's clock, in milliseconds since the epoch.
  constructor(now: () => number) {
    this.#now = now;
  }

  // Whether John writes, in a drawing of a chat that takes text from the
  // device or not (`takesText`). A chat that takes none is not written in:
  // writing ends here, and the composer that comes back is not written in
  // until it takes the focus.
  drawn(takesText: boolean): boolean {
    if (!takesText) this.#writing = false;
    return this.#writing;
  }

  // The focus went to `part`: into the composer, John writes, and no
  // pointer is noted any longer, as down or as lifted; elsewhere, he writes
  // no longer, unless a press on the bottom or on a write control of the
  // list caused it; to the bottom or a write control of the list, nothing
  // changes.
  focused(part: ChatPart): void {
    if (part === "composer") {
      this.#composerFocused = true;
      this.#down = null;
      this.#liftedAt = null;
      this.#set(true);
    } else if (part === "elsewhere" && !this.#caused()) {
      this.#set(false);
    }
  }

  // The composer lost the focus, which `to` took, null where nothing did:
  // the rules above say which of these ends writing. A finger that is down on
  // the composer itself takes the focus from it only to give it back by the
  // same tap (ui/textFocus.ts; CC-278), and ends nothing.
  blurred(to: ChatPart | null): void {
    this.#composerFocused = false;
    if (to === null && this.#down === "composer") return;
    if ((to === "elsewhere" || to === null) && !this.#caused()) this.#set(false);
  }

  // A pointer came down on `part`: it is noted, in place of any noted
  // before it, as down or as lifted, until the pointer is lifted, and a
  // press elsewhere ends writing where the composer has not the focus.
  pressed(part: ChatPart): void {
    this.#down = part;
    this.#liftedAt = null;
    if (part === "elsewhere" && !this.#composerFocused) this.#set(false);
  }

  // The pointer was lifted, or cancelled: it is down on nothing. Lifted from
  // the bottom or from a write control of the list while the composer still
  // has the focus, it is noted as lifted now: the blur its tap causes may
  // yet come. A lift is told by the chat's root and by the window both: one
  // told while no pointer is noted as down changes nothing.
  released(): void {
    if (this.#down === null) return;
    this.#liftedAt = keeps(this.#down) && this.#composerFocused ? this.#now() : null;
    this.#down = null;
  }

  // Whether a press on the bottom or on a write control of the list caused
  // the blur or the focus that is told now: a pointer is down there, or one
  // was lifted from there, the composer having the focus still, less than
  // TAP_MS ago. A clock that reads before the lift was set back, and reads
  // no tap's time.
  #caused(): boolean {
    if (keeps(this.#down)) return true;
    if (this.#liftedAt === null) return false;
    const since = this.#now() - this.#liftedAt;
    return since >= 0 && since < TAP_MS;
  }

  #set(writing: boolean): void {
    if (this.#writing === writing) return;
    this.#writing = writing;
    this.changes.set(this.changes.get() + 1);
  }
}
