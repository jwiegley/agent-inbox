// The screen beside the list, once the list shows nothing (J126; John, 2026-12-03, three times: "I'm still seeing an
// entry on the right even when the Inbox has nothing left in it to click on"; the lead's ruling of that day: "The item
// in the right should only ever correspond to an item in the inbox"). The page clears an item's or a chat's screen
// then, after a wait (ui/App.tsx). This record says, drawing by drawing, of the screen in front on an item's route:
//
// - whether the list emptied under it (`had`): the list showed something while a screen of this route stood. The
//   mark is the route's, and passes from the screen in front to the one that takes its place there: the chat that
//   Chat about this pushes over the Inbox's last item comes to the front in the very drawing in which that item's row
//   leaves. It is let go on every other route, so a screen he opens at a list that shows nothing, from Read, the
//   Fleet or a link, begins without it and is his to keep.
// - whether it is a chat he opened to write in and has not yet written from (`unsent`): a chat pushed over an item's
//   screen, by Chat about this or by Chat with the session, is his own open. A session answers in tens of seconds
//   to minutes, the chat is no row meanwhile, and a composer cleared before his first key would leave him no way
//   back to it. It stands until he has sent something in it since it came to the front, and that message is
//   through: no longer in its hold with its Undo, and not waiting in the outbox. After that it is cleared as any
//   screen is; what he is writing in it holds it besides (ui/viewport.ts, `isWriting`), and so does his typing while
//   it lasts, whatever took the field (core/app/typing.ts, `typingStill`).
//
// "Sent" is read from what the flow already shows of his writes: the undo strip names the write it stands for by
// its target, which for a message is its chat (strip.ts), and the outbox says whether a message waits for the chat
// (`messageWaitsFor`). Nothing here is drawn or timed.

// What a drawing shows of the page, as far as this record reads it.
export interface FrontNow {
  // Whether the page stands on an item's route.
  onItemRoute: boolean;
  // The item or chat in front there; null while none is, as once a pass has ended.
  id: string | null;
  // How many items the list shows, under his filter; null before hera's first word.
  showing: number | null;
  // Whether the screen in front was pushed over an item's screen (the entry's `from`): a chat he opened from the item.
  pushedOverAnItem: boolean;
  // The undo strip as it stands: the write it is of, by its target, and whether its Undo is still offered. Null for none.
  strip: { target: string; undoable: boolean } | null;
  // Whether a message of this device's waits in the outbox for the chat in front.
  messageWaits: boolean;
}

export class EmptiedUnder {
  #id: string | null = null;
  #had = false;
  // The chat pushed over an item that is in front: the strip that stood as it came, which is no send of this visit's, and whether he has sent in it since.
  #pushed: { id: string; strip: object | null; sent: boolean } | null = null;

  // Notes a drawing, and says of the screen in front whether the list emptied under it and whether it is a chat he
  // opened and has not yet sent from, or whose message is not yet through.
  drawn(now: FrontNow): { had: boolean; unsent: boolean } {
    if (!now.onItemRoute) {
      this.#id = null;
      this.#had = false;
      this.#pushed = null;
      return { had: false, unsent: false };
    }
    if (this.#id !== now.id) {
      this.#id = now.id;
      // Another screen in front lets go of the chat that was; none in front, for a moment or at a pass's end, keeps what there is.
      if (now.id !== null) this.#pushed = now.pushedOverAnItem ? { id: now.id, strip: now.strip, sent: false } : null;
    }
    if (now.id !== null && (now.showing ?? 0) > 0) this.#had = true;
    const pushed = this.#pushed !== null && this.#pushed.id === now.id ? this.#pushed : null;
    if (pushed === null) return { had: this.#had, unsent: false };
    const his = now.strip !== null && now.strip.target === pushed.id && now.strip !== pushed.strip;
    if (his || now.messageWaits) pushed.sent = true;
    // Through: no Undo is offered for a write to this chat, and nothing waits for it in the outbox.
    const through = pushed.sent && !now.messageWaits && !(his && now.strip !== null && now.strip.undoable);
    return { had: this.#had, unsent: !through };
  }
}
