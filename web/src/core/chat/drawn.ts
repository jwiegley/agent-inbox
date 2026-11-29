// What the chat's list drew, and the tap that names it (the design's 7.7,
// points 1 to 3 and 6; C3.4, CC-74). A message, a chip's word and a Send
// again each name the newest agent message that the list had on screen when
// John tapped, so that hera types his words only under the question he had
// read. `ChatModel.shownMessageId(in:)` of ChatModel.swift, carried; the
// record and the tap's type are this client's own.
//
// The list component hands the record the entries it drew after each render
// of it that reached the DOM (`commit`), and whether the chat was listed. A
// tap takes its value from the record, at once (`takeAtTap`): a message that
// joined the model since the last render was not on screen, John did not read
// it, and it is not named. A chat that is not listed gives no tap, and so
// takes no send.
//
// What a tap took is a ShownAtTap, and this file alone makes one. A send
// takes a ShownAtTap, so an id read from the model or from a store does not
// compile as what a message names.
//
// A record is one chat's, said when it is made, and the tap taken of it
// names that chat beside the message. The chat's model sends only under a
// tap of its own chat (model.ts): a record of one chat that a screen handed
// to the model of another sends nothing, so that no message goes under a
// question of another chat's, however the screen keeps the two.
import { isAgentMessageId } from "../wire/ids";
import type { ChatEntry } from "./entries";

// What a tap took of the record. The class has a private member, so that no
// object literal and no spread of one is a ShownAtTap, and it is not exported
// as a value, so that nothing outside this file constructs one; a cast to the
// type anywhere else is a finding of the scan `tap-cast`, and this file needs
// none. The member is declared only: an instance holds `chat`, the id of the
// chat whose list was drawn, which is the device's own and goes in no
// request, and `shown_message_id`, under the key's wire name, with an id or
// null and never without it (7.7 point 5); and nothing else.
class TapBox {
  private declare readonly tapBrand: true;
  readonly chat: string;
  readonly shown_message_id: string | null;

  constructor(chat: string, shownMessageId: string | null) {
    this.chat = chat;
    this.shown_message_id = shownMessageId;
    Object.freeze(this);
  }
}

export type ShownAtTap = TapBox;

// What a chat that lists `entries` shows, as a message's and a Send again's
// `shown_message_id` say it: the `message_id` of the newest agent message
// listed, the last entry that is a message `from` `agent`, or null when there
// is none. A divider, a line of other input, John's own message and one from
// a sender this build does not know are no agent's message. The entries are
// read as given, in their order, which is the list's (`at`, then `seq`). An
// id out of the field's form, `m-` and a seq, is not named, null: hera would
// refuse the whole message as `malformed`; no older message is named in its
// place, since it is not the one John read last.
export function newestAgentMessageId(entries: readonly ChatEntry[]): string | null {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    if (entry === undefined || entry.type !== "message" || entry.message.from !== "agent") continue;
    return isAgentMessageId(entry.message.message_id) ? entry.message.message_id : null;
  }
  return null;
}

// What a tap on a chat that lists `entries` would name, as a text to compare
// and nothing else: the chat's model judges a move of its bottom by it
// (model.ts), read here by the very function a tap names a message by, so
// that the two never part. It is no message's `shown_message_id`: it has no
// id's form, so that hera would refuse a request that carried it as
// `malformed`; a send is handed the tap's value, which only the record below
// makes.
export function newestAgentFace(entries: readonly ChatEntry[]): string {
  const id = newestAgentMessageId(entries);
  return id === null ? "none" : "agent:" + id;
}

// The record of what one chat's list last committed to the DOM (7.7 point 2).
export class DrawnList {
  // The id of the chat whose list the record is of.
  readonly #chat: string;
  // The entries last committed, in a list of the record's own.
  #entries: readonly ChatEntry[] = [];
  // Whether the chat was listed at that commit.
  #listed = false;

  // A record for the list of the chat `chat`, by its id, with nothing committed yet.
  constructor(chat: string) {
    this.#chat = chat;
  }

  // Whether the last commit was of a chat that was listed; false before any commit.
  get listed(): boolean {
    return this.#listed;
  }

  // How many entries the last commit held; 0 before any.
  get count(): number {
    return this.#entries.length;
  }

  // Notes what was drawn. The list component calls it after each render of
  // it that reached the DOM, with the entries it drew and whether the chat
  // was listed. The record keeps a copy of the list, so that nothing that
  // changes the model's list afterwards changes what the record says was
  // drawn.
  commit(entries: readonly ChatEntry[], listed: boolean): void {
    this.#entries = entries.slice();
    this.#listed = listed;
  }

  // What a tap names, taken at the tap, before anything is waited for (7.7
  // point 3): the record's chat, and the newest agent message among the
  // entries last committed, or none when they hold none, in a value that
  // nothing changes afterwards. Null while the last commit was not of a
  // listed chat, and before any commit: such a chat takes no send (7.7
  // point 6).
  takeAtTap(): ShownAtTap | null {
    return this.#listed ? new TapBox(this.#chat, newestAgentMessageId(this.#entries)) : null;
  }
}
