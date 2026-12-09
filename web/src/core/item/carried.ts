// His words follow a question that a session asks again.
//
// A session's own call can end while its question is still on his screen:
// the session was answered at its terminal, or gave the call up, and asks
// the same question in a new call. hera makes a new item of the new call,
// and the old one stands in the list for up to a round of her reader. A
// Reply he sends to the old one meanwhile is one to a call that is over:
// hera types nothing and says `That question changed or was answered
// locally. No input sent.`, and the flow puts his words back into the old
// item's sheet, with that line, as after any refusal (C3.3). But the old
// item then leaves the list, and the question he meant stands as another
// row, with an empty field.
//
// So, as the screen comes to a question that only his words answer and that
// has no draft: the words of a Reply that came back with a line, kept for
// another item that the same session asked with the same words and that has
// left the stream, are that question's now, line and all (the lead's word of
// 2026-12-08: such a Reply "reads as that, keeps his words in the field, and
// leaves him on the new question's row and not on a dead screen"). A draft
// he only typed, which has no line, stays where he typed it; so does one of
// a question that still stands, of another session's, or of other words: an
// answer to one question is none to another.
import type { Item } from "../wire/item";
import { takesWords } from "./replyText";

// What is read of a kept draft here: its sheet's form, the line under it, and whether its item is a Positron item.
export interface KeptWords { form: string; line: string | null; positron: boolean }

// The id of the item whose kept words are `to`'s to take, or null: `drafts` are the flow's, by item id, and `stored`
// gives the newest snapshot the session has of an item, in the stream or out of it.
export function carriedFrom(drafts: ReadonlyMap<string, KeptWords>, stored: (id: string) => Item | null, to: Item): string | null {
  if (!takesWords(to) || to.stream === null || to.positron || to.withheld || to.asker.session_id === null || drafts.has(to.id)) return null;
  for (const [id, draft] of drafts) {
    if (id === to.id || draft.form !== "reply" || draft.line === null || draft.positron) continue;
    const from = stored(id);
    if (from === null || from.stream !== null || from.withheld || from.positron) continue;
    if (from.asker.session_id === to.asker.session_id && from.asker.host === to.asker.host && from.ask !== null && from.ask === to.ask) return id;
  }
  return null;
}
