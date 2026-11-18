import type { InboxSession } from "../../src/core/app/session";
import type { AnswerFlow } from "../../src/core/item/answerFlow";
import type { Shown } from "../../src/core/item/copies";
import type { Outbox } from "../../src/core/store/outbox";
import type { Item } from "../../src/core/wire/item";
declare const stored: Item;
declare const shown: Shown<Item>;
declare function takesShown(version: Shown<Item>): void;
takesShown(shown);
// @ts-expect-error a stored item is no shown version (7.6 item 4)
takesShown(stored);
// @ts-expect-error nor is an object that only looks like one
takesShown({ item: stored });
// @ts-expect-error nor is a copy of one
takesShown({ ...shown });

// The functions that send, or keep what is sent later: each takes the
// version shown and nothing that only resembles it. Before each three stands
// the same call with the version itself, which compiles: an expectation is
// met by any error on its line, so without that twin a change to another
// parameter would keep the three satisfied while they held nothing. The bare
// item catches a parameter widened to take an item as well; the object and
// the copy catch one loosened to a shape, which the bare item would not.
declare const flow: AnswerFlow;
declare const outbox: Outbox;
declare const session: InboxSession;
declare const sent: Parameters<Outbox["enqueueAnswer"]>[1];

void flow.answer(shown, "a", null, "screen");
// @ts-expect-error an answer takes no stored item
void flow.answer(stored, "a", null, "screen");
// @ts-expect-error nor an object that only looks like a shown version
void flow.answer({ item: stored }, "a", null, "screen");
// @ts-expect-error nor a copy of one
void flow.answer({ ...shown }, "a", null, "screen");

void flow.reply(shown, "text");
// @ts-expect-error a Reply takes no stored item
void flow.reply(stored, "text");
// @ts-expect-error nor an object that only looks like a shown version
void flow.reply({ item: stored }, "text");
// @ts-expect-error nor a copy of one
void flow.reply({ ...shown }, "text");

void flow.heldChat(shown, null, false);
// @ts-expect-error a held Chat takes no stored item
void flow.heldChat(stored, null, false);
// @ts-expect-error nor an object that only looks like a shown version
void flow.heldChat({ item: stored }, null, false);
// @ts-expect-error nor a copy of one
void flow.heldChat({ ...shown }, null, false);

void flow.write({ type: "drop" }, shown);
// @ts-expect-error a Drop, as any other write, takes no stored item
void flow.write({ type: "drop" }, stored);
// @ts-expect-error nor an object that only looks like a shown version
void flow.write({ type: "drop" }, { item: stored });
// @ts-expect-error nor a copy of one
void flow.write({ type: "drop" }, { ...shown });

void outbox.enqueueAnswer(shown, sent);
// @ts-expect-error the outbox keeps no answer to a stored item
void outbox.enqueueAnswer(stored, sent);
// @ts-expect-error nor to an object that only looks like a shown version
void outbox.enqueueAnswer({ item: stored }, sent);
// @ts-expect-error nor to a copy of one
void outbox.enqueueAnswer({ ...shown }, sent);

void session.swipeAnswer(shown, "a", false);
// @ts-expect-error a swipe answers no stored item
void session.swipeAnswer(stored, "a", false);
// @ts-expect-error nor an object that only looks like a shown version
void session.swipeAnswer({ item: stored }, "a", false);
// @ts-expect-error nor a copy of one
void session.swipeAnswer({ ...shown }, "a", false);
