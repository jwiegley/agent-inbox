// What the device itself knows of the stream's items, beside what hera
// serves: the marks of its own writes and of what John has opened (S5.2, S6.5,
// S9.5). LocalState of StreamModel.swift, carried, with the run hera puts an
// item in and the section of the page the item shows in.
import type { FormDraft } from "../item/wholeForm";
import type { Item } from "../wire/item";

// The two runs hera sorts the stream's items into, an item's `stream` (S5.1;
// C1.1). The page is no longer laid out by them (J82): a row keeps its run
// as a mark, the bar of a blocking one, and the filter's bar and the outbox
// count by it.
export type Run = "blocking" | "rest";

// The three sections of the Inbox page (J82), by what an item is: the
// questions, which have options to answer by; the chats; and the notices,
// with every item of another kind.
export type Section = "questions" | "chats" | "notices";

// The sections in the page's order.
export const SECTIONS: readonly Section[] = ["questions", "chats", "notices"];

export interface LocalState {
  // The items with a write in flight: their rows leave the stream at once,
  // at John's press, until a snapshot settles them (S6.5; J100).
  sending: ReadonlySet<string>;
  // The items whose answer waits in the outbox (S9.5). The list draws no
  // row of one: John has answered it (J100; stable.ts).
  queued: ReadonlySet<string>;
  // The number of the outbox's answers too old to go by themselves, which
  // wait under the review line, notSentReview's (S9.5).
  notSent: number;
  // The items John has opened, whose rows lose the unopened dot (S5.2).
  opened: ReadonlySet<string>;
  // For an item in `sending`, the line its answer bar reads, as the write on
  // its way gives it: `Sending {key}` for an answer, the write's own line
  // without its Undo for any other.
  sendingLines: ReadonlyMap<string, string>;
  // For an item in `queued` whose answer waits under the review line, the line
  // its answer bar reads, `Answer 1, given 14:02 offline`.
  reviewLines: ReadonlyMap<string, string>;
  // The items an answer of his to which did not go, hera's refusal or a call
  // she never had, and which he has neither opened nor answered since: the
  // row each came back as bears `Not sent` (row.ts; the flow's `returned`).
  returned: ReadonlySet<string>;
  // The forms that say all their questions and are answered a step at a
  // time all the same, for the rest of the session, hera having refused the
  // one write of their answers as a body she cannot read (the flow's
  // `stepwise`; item/wholeForm.ts). Left out while there is none.
  stepwise?: ReadonlySet<string>;
  // What he has answered of the forms answered whole, the page's draft that a form's own screen keeps and draws
  // (item/wholeForm.ts): the row of such a form reads the next question he has not answered (J251; `rowStep`), and
  // whether his answer to it sends the form (J255; `completes`). It is the session's own record, read live at each
  // drawing and never copied: it changes with no new state here, and the stream's screen draws again at each change
  // of it (`FormAnswers.draft`). Left out where no row reads it, and the row then reads the form's step.
  forms?: FormDraft;
  // The sessions whose chat a press of the fleet's summary is writing into
  // now (J198; `InboxSession.quickSay`), by the session's id: such a chat is
  // no row of the Inbox while the press's calls are out (model.ts, `arrange`).
  quiet: ReadonlySet<string>;
  // The sessions a flag of his is on its way to (J272; the flow's `flagging`): nothing such a session asks or says is a row, what comes of it
  // meanwhile among it. Left out while there is none.
  flagging?: ReadonlySet<string>;
  // hera takes a flag on a session (health's `session_flags`): Flag is offered (`offersFlag`). Left out where she does not, an earlier gateway.
  flags?: true;
}

// A device with no marks of its own. A state made from it by a spread shares
// its counts, so they are frozen with it: a caller that means to count makes
// its own.
export const NO_MARKS: LocalState = Object.freeze({
  sending: new Set<string>(),
  queued: new Set<string>(),
  notSent: 0,
  opened: new Set<string>(),
  sendingLines: new Map<string, string>(),
  reviewLines: new Map<string, string>(),
  returned: new Set<string>(),
  quiet: new Set<string>(),
});

// The run of the item: `rest` for a run this build does not know, so that a
// newer gateway's item is counted with the others and never as blocking
// (C0.2); and for an item in no run, which the stream does not list.
export function runOf(item: Item): Run {
  return item.stream === "blocking" ? "blocking" : "rest";
}

// Whether the session of `item` can be flagged from it as John's to deal with
// at the computer (J272): hera has the flag, the item is in the stream, a
// session asks it which is no conductor's and no steward's, whose flag hera
// refuses (C8.31's `not_flaggable`), and the session is not flagged yet. The
// one rule for whether Flag is offered, on a row, on an item's screen, on a
// chat's and by S.
export function offersFlag(item: Item, local: LocalState): boolean {
  const asker = item.asker;
  return local.flags === true && item.stream !== null && asker.session_id !== null && asker.conductor === null && asker.steward === null && asker.flagged !== true;
}

// Whether no button of the page answers `item`, his to deal with at the
// computer (J274: "no buttons pressed in the UI should send anything"): its
// session is flagged, by hera's stamp, under a hera that has the flag. One
// gone back to before it could not take the flag off, and a stamp left there
// hides nothing. The one rule for it, of the answer bar and of a row's
// buttons, swipes and keys; hera refuses what a page sends all the same.
export function isFlagged(item: Item, local: LocalState): boolean {
  return local.flags === true && item.asker.flagged === true;
}

// The section the item shows in, by its `kind` as hera counts it for the
// sections' headers (C2.6): `poll` and `yesno` are questions, `chat` is a
// chat, and every other kind stands with the notices, a kind this build does
// not know among them, so that a newer gateway's item still shows and is
// never hidden (C0.2).
export function sectionOf(item: Item): Section {
  if (item.kind === "poll" || item.kind === "yesno") return "questions";
  return item.kind === "chat" ? "chats" : "notices";
}
