// The sample `chat-messages` for the chat's tests: the messages of one chat as
// the JSON holds them, for a scripted answer, and the same decoded as the
// client reads them. The sample's `messages` are fourteen messages of three
// chats (the discussion chat `chat:48d63b54-1793914207`, the prose chat
// `chat:0a1b2c3d-1794000000` and the handover chat
// `chat:e6f7a8b9-1794060000`). And the tap of a chat whose list drew given
// messages, which is what a test's send names.
import { DrawnList } from "../../src/core/chat/drawn";
import type { ShownAtTap } from "../../src/core/chat/drawn";
import { chatEntries } from "../../src/core/chat/entries";
import { decodeChatMessage } from "../../src/core/wire/events";
import type { ChatMessage } from "../../src/core/wire/events";
import { parseJson } from "../../src/core/wire/json";
import type { JsonObject } from "../../src/core/wire/json";
import { fixture } from "./node";

// The sample's messages of the chat `chatId` as the JSON holds them, in the sample's order.
export function rawMessagesOf(chatId: string): unknown[] {
  const sample = parseJson(fixture("chat-messages")) as { messages: JsonObject[] };
  return sample.messages.filter((message) => message["chat_id"] === chatId);
}

// The same messages as the client reads them, in the sample's order.
export function messagesOf(chatId: string): ChatMessage[] {
  return (rawMessagesOf(chatId) as JsonObject[]).map((message) => decodeChatMessage(message));
}

// The handover chat's four, in the order a chat lists them, which is the
// sample's: `m-2001` (agent, 21:50:00Z), `m-2002` (agent, 22:05:00Z), John's
// `8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b` (22:05:02Z, `held_unsent`, with Send
// again, its line `Held: nothing sent`) and `m-2004` (agent, 22:05:12Z).
export const handover: ChatMessage[] = messagesOf("chat:e6f7a8b9-1794060000");

// The tap of a chat whose list drew `messages`: a record that committed their
// entries (`chatEntries(messages, "UTC")`) as listed, and the value a tap
// takes of it. What a test's send names, where the Swift's read its model's
// `entries` (the design, 7.7 point 2). The record is the chat's whose
// messages they are, by the first of them, and the handover chat's where
// there is none, unless `chat` says whose: a model sends only under a tap of
// its own chat's record.
export function tapOf(messages: readonly ChatMessage[], chat: string = messages[0]?.chat_id ?? "chat:e6f7a8b9-1794060000"): ShownAtTap {
  const drawn = new DrawnList(chat);
  drawn.commit(chatEntries(messages, "UTC"), true);
  const tap = drawn.takeAtTap();
  if (tap === null) throw new Error("a listed chat gives a tap");
  return tap;
}
