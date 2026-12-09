// The chat of any session (the system design's S7.8; C3.4): `POST /v1/chats`
// opens the chat with a session of hera's catalog, or makes it now. An item's
// menu and the conductors' list open theirs alike. `SessionChat.open` of
// SessionChat.swift, carried, and the title a chat's screen has before
// anything of it is loaded (RowPresentation.swift).
import { unsentLine } from "../item/answerFlow";
import type { AnswerFlow } from "../item/answerFlow";
import * as L from "../lines";
import { startChat } from "../net/endpoints";

// What asking for a session's chat came to: the chat's id and no line, or no chat and the line to show.
export interface SessionChatOpened { chatId: string | null; line: string | null }

// The same, with whether hera made the chat at this asking: false for one that was there already, and for none.
export interface SessionChatMade extends SessionChatOpened { created: boolean }

// Asks hera for the chat of the session `sessionId`, and gives its id with
// no line. The call types nothing, is not held, and answers `created` false
// for a chat that exists, so that repeating it costs nothing.
//
// The call is the flow's (`call`), which alone reads what a failed call
// means. No chat comes with the line to show:
// - a refusal, hera's own or one that brought no body of hera's: its
//   `error.reason` as it stands, as `chat_unavailable` for a session the
//   catalog does not list;
// - no answer that could be read, one hera gave in a form this build cannot
//   read among them: `offlineLine()`, the connection's line (C11.7);
// - a call that was never sent, as for a session id out of form: `Answer in
//   the pane.`, or the flow's line for one the journal kept from being
//   signed (`unsentLine`);
// - a pairing that has ended: `This device was revoked.`
export async function openSessionChat(flow: Pick<AnswerFlow, "call">, sessionId: string, offlineLine: () => string): Promise<SessionChatOpened> {
  const { chatId, line } = await makeSessionChat(flow, sessionId, offlineLine);
  return { chatId, line };
}

// The same asking, for a caller that must know whether the chat is of its own making: a press of the fleet's summary, which leaves no chat
// it made standing empty (`InboxSession.quickSay`).
export async function makeSessionChat(flow: Pick<AnswerFlow, "call">, sessionId: string, offlineLine: () => string): Promise<SessionChatMade> {
  const reply = await flow.call(() => startChat(sessionId));
  switch (reply.type) {
    case "accepted": return { chatId: reply.value.chat_id, line: null, created: reply.value.created };
    case "refused": return { chatId: null, line: reply.refusal.error.reason, created: false };
    case "unsent": return { chatId: null, line: unsentLine(reply, L.answerInThePane), created: false };
    case "dropped": return { chatId: null, line: L.deviceRevoked, created: false };
    case "lost":
    case "unreadable": return { chatId: null, line: offlineLine(), created: false };
  }
}

// The title of a chat's screen before anything of the chat is loaded: a
// fixed line, never the chat's id. `Positron item` for a chat a Positron item
// asked for, else `Chat`, the kind as it is spoken.
export function titleBeforeLoading(positron: boolean): string {
  return positron ? L.positronItem : L.kindSpoken("chat");
}
