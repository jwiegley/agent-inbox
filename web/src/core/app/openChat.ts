// The one opener of a chat that is asked for from a list (S6.9, S7.8, S11;
// C3.3, C3.4): a row of the stream, an item's screen, a row of the History,
// and the Fleet's list with its details and the palette's conductors. Each
// had a copy of its own of the same steps; this is those steps, once.
// Natively it was `RootView.open`'s unheld opening, one function for every
// list.
//
// What it does: asks hera for the chat; says the line where none comes, on
// the page's notice; tells the session of a Chat opened on an item, which
// counts as a correction; and has the chat's tag of the session, by
// which its path is written. What it does not do is push: whether the chat
// still arrives once hera has been waited for is each list's own to judge,
// by where the page stands then, and so is what a held Chat's return
// becomes at that push. A held Chat, which types into a session and is held
// with its Undo, is no call of this kind: it is the item's model's.
//
// Nothing here is kept, and nothing is stored.
import type { AnswerFlow } from "../item/answerFlow";
import type { FleetModel } from "../side/fleetModel";
import type { Item } from "../wire/item";
import type { InboxSession } from "./session";

// What the opener reads of the session: the flow, which opens an item's
// chat; the fleet's model, which opens a session's and asks hera once at a
// time for one session; the passing line, the page's notice; the word that
// Chat was opened on an item; and the tag an item's path is written with.
export type ChatAsker = Pick<InboxSession, "line" | "chatOpenedOn" | "tagOf"> & { flow: Pick<AnswerFlow, "openChat">; fleet: Pick<FleetModel, "openChat"> };

// What is asked for, and from where.
//
// - item: the item whose Chat it is, as the list drew it; null where none is
//   named, as on the Fleet.
// - sessionId: the session to chat with, where the chat asked for is a
//   session's own (C3.4): a row of the Fleet, a detail, a conductor of the
//   palette, and an item's menu's Chat with the session. Null with an item
//   whose own Chat is asked for (C3.3), and for a target of the Fleet that
//   has no session to chat with.
// - from: the list that asks. The opener does the same for every list, and
//   judges nothing by it: it names the asker at the call.
export interface ChatAsked { item: Item | null; sessionId: string | null; from: "stream" | "item" | "history" | "fleet" }

// What the asking came to: the chat's id with its tag and no line, or no
// chat and the line that was said, null where there is none to say.
export type ChatFromList = { chatId: string; tag: string; line: null } | { chatId: null; tag: null; line: string | null };

// Opens the chat `asked` names, and gives its id and its tag; or no chat,
// with the line it has put on the session's passing line, the page's
// notice.
//
// - With an item and no session, hera opens the item's own chat with
//   nothing typed, through the flow, which reads a failed call in its one
//   place and refuses, before anything is sent, an item whose Chat is no
//   such call (`openChat` of item/answerFlow.ts).
// - Otherwise hera is asked for the session's chat through the fleet's
//   model, which asks nothing for no session and says that there is none to
//   chat with (`openChat` of side/fleetModel.ts).
//
// A refusal's line is hera's as it stands, and nothing else is asked. Once
// hera has opened the chat, a Chat asked on an item is a correction of
// John's answer to that item, which the session is told (S5.6), whichever
// list asked: a row of the stream's as the item's screen and a row of the
// History, as natively; the Fleet names no item. The chat's tag is then had
// of the session (`tagOf`): where none can be had the line is the session's
// for it, as it is given, hera's own for a read refused for its rate and
// else that the item opens when hera answers.
//
// Each of the two waits may last seconds. The caller judges only after them
// whether the chat is still pushed.
export async function openChatFromList(session: ChatAsker, asked: ChatAsked): Promise<ChatFromList> {
  const none = (line: string | null): ChatFromList => {
    if (line !== null) session.line.set(line);
    return { chatId: null, tag: null, line };
  };
  const { item, sessionId } = asked;
  let chatId: string;
  if (item !== null && sessionId === null) {
    const opened = await session.flow.openChat(item);
    if (opened.type === "refused") return none(opened.line);
    chatId = opened.chatId;
  } else {
    const opened = await session.fleet.openChat(sessionId);
    if (opened.chatId === null) return none(opened.line);
    chatId = opened.chatId;
  }
  if (item !== null) void session.chatOpenedOn(item.id);
  const found = await session.tagOf(chatId);
  return found.tag === null ? none(found.line) : { chatId, tag: found.tag, line: null };
}
