// What Reply or Chat does on an item (C1.2, S6.4, S6.9): one action for each
// `via` the app carries, so that no view routes an escape by itself, and a
// menu's Reply never opens the steward's letter sheet. The views only draw
// what it names. And which Undo takes a chat's screen back to the item it
// was opened over (S6.6, C3.3). The enum of EscapeAction.swift, its two
// functions and its HeldChatReturn, carried; and what an item's screen
// pushes for a chat it asked hera for (`chatPush`), which natively was
// ChatOpening's push.
import { needsThePaneForNow } from "../lines";
import { hasUnknownValues } from "../wire/item";
import type { Escape, Item } from "../wire/item";
import type { UndoOutcome } from "./answerFlow";

// - letterSheet: a steward's Reply, via `steward-condition`: the sheet of its
//   letters and a condition.
// - textSheet: a Reply via `router-text`, or via `native-text`, a typed
//   answer into a session's own question (C8.19): the one-line text sheet,
//   sent as a held Reply (C3.3).
// - openChat: a Chat via `conductor` or `discussion`: the session's chat,
//   opened by an unheld Chat (C3.4).
// - heldChat: Chat about this, via `router-chat`: a held Chat (C3.3).
// - noThenChatSheet: No, then chat, via `no-then-chat`: the one-line text
//   sheet, sent as a held Chat with John's text (C3.3).
// - ownChat: Chat on a chat: the chat itself.
// - none: the escape is null or disabled, its `via` is one the app does not
//   carry for it, or the item holds a value this build does not know.
export type EscapeAction = "letterSheet" | "textSheet" | "openChat" | "heldChat" | "noThenChatSheet" | "ownChat" | "none";

// `escape` when it is enabled on an item whose every value this build knows; else null.
function carried(escape: Escape | null, item: Item): Escape | null {
  return escape !== null && escape.enabled && !hasUnknownValues(item) ? escape : null;
}

// What Reply does on `item`: `letterSheet` via `steward-condition`,
// `textSheet` via `router-text` or `native-text`, and `none` for a null or disabled escape, an
// item that holds an unknown value, and any other `via`, `discussion` among
// them, which no item carries (C1.2).
export function replyAction(item: Item): EscapeAction {
  switch (carried(item.escapes.reply, item)?.via) {
    case "steward-condition": return "letterSheet";
    case "router-text":
    case "native-text": return "textSheet";
    default: return "none";
  }
}

// What Chat does on `item`: on a chat, `ownChat`; else `openChat` via
// `conductor` or `discussion`, `heldChat` via `router-chat`,
// `noThenChatSheet` via `no-then-chat`, and `none` for a null or disabled
// escape, an item that holds an unknown value, and any other `via`.
export function chatAction(item: Item): EscapeAction {
  const escape = carried(item.escapes.chat, item);
  if (escape === null) return "none";
  if (item.kind === "chat") return "ownChat";
  switch (escape.via) {
    case "conductor":
    case "discussion": return "openChat";
    case "router-chat": return "heldChat";
    case "no-then-chat": return "noThenChatSheet";
    default: return "none";
  }
}

// The chat a held Chat on an item opened over that item's screen (S6.6,
// C3.3): Chat about this, or No, then chat, asked from the item's screen,
// whose 202 named `chatId`. The chat's screen keeps it from when it is
// opened, so that the Undo of that held Chat takes the screen back to the
// item, whichever item of the pass it is, and no other Undo does.
export interface HeldChatReturn {
  // The item the held Chat was asked on, the item screen's item at the time.
  itemId: string;
  // The chat hera's 202 named, which was opened over the item's screen.
  chatId: string;
}

// Whether the Undo of the write to `target`, asked on the screen of the chat
// `chatId`, takes the screen back to the item beneath it: only when that
// chat's screen was opened by a held Chat, `opened`, on `target` itself, an
// item's screen still lies beneath the chat (`itemScreenBeneath`), and the
// Undo took effect or waits for its 202 or a sync (`outcome` is `undone` or
// `waiting`). After `Too late to undo: already sent.`, or an Undo that undid
// nothing, the held Chat goes ahead in the chat, which stays. The Undo of
// another write leaves the screen as it is: one to that item or to any
// other, as a Reply held on an earlier item under a chat opened unheld; one
// to the chat itself, a message of it; and the Undo of a pinned question's
// held Chat in its own session's chat, which opened nothing over an item
// (`opened` is null).
export function heldChatReturns(opened: HeldChatReturn | null,
  p: { target: string; chatId: string; itemScreenBeneath: boolean; outcome: UndoOutcome }): boolean {
  if (p.outcome.type !== "undone" && p.outcome.type !== "waiting") return false;
  if (opened === null || !p.itemScreenBeneath || p.target === p.chatId) return false;
  return opened.itemId === p.target && opened.chatId === p.chatId;
}

// What an item's screen pushes for a chat it asked hera for: the entry's
// state, which names the chat and says that an item's screen lies beneath
// it (`from`), so that going on from the chat comes back to that item
// (S5.7); and what the session keeps as the held Chat that pushed the chat.
export type ChatPush = { state: { v: 1; item_id: string; from: "item" }; pushed: HeldChatReturn | null };

// The push of the chat `chatId`, which hera opened or holds for the item
// `itemId`: by Chat on the item, held (`held`: Chat about this, or No, then
// chat) or not, or by its menu's Chat with the session. hera's answer has
// been waited for, so the push is made only while the item's screen still
// shows that item (`shownId`, null once its pass has ended or the screen has
// gone), no screen pushed over the item covers it (`covered`), and the page
// may show Positron text (`shows`): a chat is never opened over what John
// has turned to meanwhile, nor on a hidden or an idle page, where it would
// read Positron text after the purge (C1.6). Null where nothing is pushed.
//
// Only a held Chat is kept as the chat's opener, so that its Undo, and no
// other, takes the chat's screen back to the item (heldChatReturns); a chat
// opened unheld keeps none, and lets go of an earlier one.
export function chatPush(p: { itemId: string; chatId: string; held: boolean; shownId: string | null; covered: boolean; shows: boolean }): ChatPush | null {
  if (!p.shows || p.covered || p.shownId !== p.itemId) return null;
  return { state: { v: 1, item_id: p.chatId, from: "item" }, pushed: p.held ? { itemId: p.itemId, chatId: p.chatId } : null };
}

// Where `item` is answered when the inbox cannot answer it, in one line:
// hera's own, which the item carries where hera could not deliver an answer
// to it (`marks.needs_pane`, `Answer at the terminal: <title> on <host>`);
// else the page's line of the same words, of the item's own session and
// host, a Positron item's session unnamed as hera leaves it (C1.6).
export function atTheTerminal(item: Item): string {
  const served = item.marks.needs_pane;
  if (served !== null && served !== "") return served;
  return needsThePaneForNow(item.positron ? null : item.asker.title, item.asker.host);
}
