// The poll of a message's suggested replies (CC-234; John's J264 and J265 of 2026-12-22): hera's item of a session's
// newest message that tells him the exact words to send, one option for each reply (`Send: <its text>`) and
// `Stay blocked`, answered at one tap from its row and its screen as any question is. His own words sit behind
// `Submit custom response` (J265, the coordinator's addendum: "His own words sit behind "Submit custom response"
// (CC-226's box, with Cancel) for a reply only he can give"): the bar offers that control in the place of its Reply,
// and it opens the sheet of his words, whose Send is the item's Reply and whose Cancel closes it with his text kept.
//
// The item is hera's by the id of its call: `native.tool_use_id` begins SUGGESTED, as the gateway's own rule knows
// it (`suggested.REPLY_CALL`, `shape.suggestedask.is_suggested`).
import type { Item } from "../wire/item";

export const SUGGESTED = "suggested-reply:";

// Whether `item` is the poll of a message's suggested replies.
export function isSuggestedPoll(item: Item): boolean {
  return item.native.tool_use_id?.startsWith(SUGGESTED) === true;
}

// Whether the bar of `item` offers his own words as `Submit custom response`: a poll of suggested replies whose Reply
// hera has enabled for his words typed by the gateway (C8.19's `native-text`).
export function customReply(item: Item): boolean {
  const reply = item.escapes.reply;
  return isSuggestedPoll(item) && reply !== null && reply.enabled && reply.via === "native-text";
}
