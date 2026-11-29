import type { ShownAtTap } from "../../src/core/chat/drawn";
import type { ChatModel } from "../../src/core/chat/model";
import type { Outbox } from "../../src/core/store/outbox";
import type { Item } from "../../src/core/wire/item";
declare const tap: ShownAtTap;
declare function takesTap(tap: ShownAtTap | null): void;
takesTap(tap);
takesTap(null);
// @ts-expect-error an id read from anywhere is no tap (7.7 point 2)
takesTap("m-2004");
// @ts-expect-error nor is an object that only looks like one
takesTap({ shown_message_id: "m-2004" });
// @ts-expect-error nor is a copy of one
takesTap({ ...tap });

// A tap names the chat whose list was drawn (W7's Task 22, the fix wave's m18
// a): the line below reads it, and compiles. An object that names a chat
// beside the message is no tap for that, and the chat a tap names is not to
// be written.
const itsChat: string = tap.chat;
void itsChat;
// @ts-expect-error an object with a chat and a message's id is no tap either
takesTap({ chat: "chat:e6f7a8b9-1794060000", shown_message_id: "m-2004" });
// @ts-expect-error and no one writes the chat of a tap that was taken
tap.chat = "chat:48d63b54-1793914207";

// The functions that send a message, or keep one that is sent later: each
// takes the tap and nothing that only resembles it. Before each three stands
// the same call with the tap itself, which compiles: an expectation is met by
// any error on its line, so without that twin a change to another parameter
// would keep the three satisfied while they held nothing. The id catches a
// parameter widened to take a message's id as well, which is how a send
// would come to name what the model lists; the object and the copy catch one
// loosened to a shape, which the id would not.
declare const model: ChatModel;
declare const outbox: Outbox;
declare const chat: Item;
declare const kept: Omit<Parameters<Outbox["enqueueMessage"]>[1], "tap">;

void model.send(tap);
void model.send(null);
// @ts-expect-error a send takes no id read from anywhere (7.7 point 2)
void model.send("m-2004");
// @ts-expect-error nor an object that only looks like a tap
void model.send({ shown_message_id: "m-2004" });
// @ts-expect-error nor a copy of one
void model.send({ ...tap });

void model.sendQuickReply("Yes", tap);
// @ts-expect-error a chip's word takes no id read from anywhere
void model.sendQuickReply("Yes", "m-2004");
// @ts-expect-error nor an object that only looks like a tap
void model.sendQuickReply("Yes", { shown_message_id: "m-2004" });
// @ts-expect-error nor a copy of one
void model.sendQuickReply("Yes", { ...tap });

void model.resend("8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b", tap);
// @ts-expect-error a Send again takes no id read from anywhere for what it names
void model.resend("8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b", "m-2004");
// @ts-expect-error nor an object that only looks like a tap
void model.resend("8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b", { shown_message_id: "m-2004" });
// @ts-expect-error nor a copy of one
void model.resend("8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b", { ...tap });

void outbox.enqueueMessage(chat, { ...kept, tap });
// @ts-expect-error the outbox keeps no message under an id read from anywhere (7.7 point 4)
void outbox.enqueueMessage(chat, { ...kept, tap: "m-2004" });
// @ts-expect-error nor under an object that only looks like a tap
void outbox.enqueueMessage(chat, { ...kept, tap: { shown_message_id: "m-2004" } });
// @ts-expect-error nor under a copy of one
void outbox.enqueueMessage(chat, { ...kept, tap: { ...tap } });
