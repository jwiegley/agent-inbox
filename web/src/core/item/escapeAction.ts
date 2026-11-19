// What Reply or Chat does on an item (C1.2, S6.4, S6.9): one action for each
// `via` the app carries, so that no view routes an escape by itself, and a
// menu's Reply never opens the steward's letter sheet. The views only draw
// what it names. The enum of EscapeAction.swift and its two functions,
// carried.
import { hasUnknownValues } from "../wire/item";
import type { Escape, Item } from "../wire/item";

// - letterSheet: a steward's Reply, via `steward-condition`: the sheet of its
//   letters and a condition.
// - textSheet: a Reply via `router-text`: the one-line text sheet, sent as a
//   held Reply (C3.3).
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
// `textSheet` via `router-text`, and `none` for a null or disabled escape, an
// item that holds an unknown value, and any other `via`, `discussion` among
// them, which no item carries (C1.2).
export function replyAction(item: Item): EscapeAction {
  switch (carried(item.escapes.reply, item)?.via) {
    case "steward-condition": return "letterSheet";
    case "router-text": return "textSheet";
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
