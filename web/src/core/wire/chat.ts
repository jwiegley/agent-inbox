// A page of a chat's messages, the answer of `GET /v1/chats/{chat_id}/messages`
// (C3.2): the messages newest first, with the text set, and whether older
// ones remain. It is the one source of a Positron chat's messages (C1.6), and
// how a chat is filled after a resync; the messages it holds live in memory
// and reach no store (the design, 7.3).
import { DecodeError, arr, asObject, bool, under } from "./decode";
import { decodeChatMessage } from "./events";
import type { ChatMessage } from "./events";
import type { JsonValue } from "./json";

export interface MessagesPage {
  // In the answer's order. A message that cannot be read is null and costs the others nothing.
  messages: (ChatMessage | null)[];
  // True while the chat holds messages placed before the oldest of these.
  more: boolean;
}

// The page that `raw` spells, `path` being the place of `raw` in its document.
// Each message is read by itself under its place in `messages`, as the rows on
// screen are (writes.ts): one that cannot be read is null and the rest are
// kept. A page that is no page throws a DecodeError that names the place and
// never the value, which can be a Positron chat's text.
export function decodeMessagesPage(raw: JsonValue, path: string = ""): MessagesPage {
  const answer = asObject(raw, path);
  const at = under(path, "messages");
  return {
    messages: arr(answer, "messages", path).map((member, index) => {
      try {
        return decodeChatMessage(member, at + "[" + index + "]");
      } catch (error) {
        if (error instanceof DecodeError) return null;
        throw error;
      }
    }),
    more: bool(answer, "more", path),
  };
}
