// John's answers, from the tap to their outcome (S6.5 to S6.8, S9.5, C3.1,
// C3.3, C11.2): the hold and its Undo, the strip, and the device's own marks
// of what is on its way and what waits. It carries an
// answer, a Reply, a held Chat, the other held writes of an item (Mark read,
// Not a question, More, Drop, a batch of notices read), a chat's Done for
// now, a steward's Digest, the history's Mark unread and `D-n undo`, their
// Undo and the outbox's sends, of answers and of the messages that wait for
// a chat.
//
// Every answer is held on hera for `holdMs()`, read at each tap, so that the
// setting reaches it (S6.6). The strip shows the device's line at the tap,
// then hera's: the 202's `receipt.text`, a refusal's `error.reason` or a
// dropped hold's `reason.text`, as they stand (C11.0). An outcome or a
// refusal shows for 2 s.
//
// The digest an answer carries is the digest of the version John was shown,
// computed here from that version's own document (the design, 7.6): `answer`
// takes a Shown<Item>, which only the screen's copies make, and digests no
// other object. The digest hera served is never read here, and never sent.
//
// An item is `sending` from the tap until its write settles: an answer, a
// Reply and a held Chat until its receipt reaches a final state, a Mark read,
// a Not a question and a batch read until its hold is applied, cancelled or
// dropped (C2.3), and either until hera refuses it. Each write on its way is
// tracked by itself, so that one write on an item never settles another's: a
// Mark read on an item whose answer is on its way leaves the answer's mark
// and its receipt's tracking alone. A second answer to an item that is
// sending or queued is refused, since hera takes one answer to an item.
//
// A write settles once, by whichever comes first of what can settle it:
// hera's answer to its call or to its Undo, its hold's end, or its answer's
// final receipt. An answer to a steward's question settles on `sent`, and the
// flow then watches for the receipt the steward's turn leaves, and shows that
// line for 2 s when a sync brings it, as it shows a card's. The strip offers
// Undo only for a write that can still be undone, and no longer once its
// Undo is under way. An answer whose Undo John asked for before a 202 that
// never came back, one whose 2xx could not be read, and a lost answer that
// may not wait in the outbox, may be held on hera all the same: the hold
// hera reported while its call was out, or else a later sync, decides it.
//
// A Reply and a held Chat are answers to this machinery, each under its
// message id, held and undone, tracked and settled by its receipt as an
// answer is, but neither ever waits in the outbox, whatever its item's risk
// (C3.3, "A Reply's and a held Chat's text in the app"; S9.5). The text John
// wrote, a Reply's or a No, then chat's, stays in its item's sheet draft
// (`sheetDrafts`) until hera takes it, and comes back there on an Undo, a
// dropped hold or a refused receipt, so that it is never lost. It goes again
// under the same message id only while the digest and the text are the ones
// it was sent with and hera has bound no 202 to that id, so that hera replays
// a call it took whose answer was lost, and under a new id otherwise. A
// personal item's text is mirrored to the store of drafts under the item's
// id, so that it outlives the page; a message id and a Positron item's draft
// live in memory only, and a Positron item's draft goes at the purge
// (`forgetPositronDrafts`; C1.6). So does a Positron item's title from the
// lines the device composed with it while it held the item's text
// (`withholdPositronTitles`).
//
// What a failed call means: only one that got no answer of hera's may have
// reached hera. One that was never sent, its target refused or its request
// never built or signed, is refused at once: nothing is queued and nothing is
// marked uncertain. And only hera's own word is a refusal (the design, 7.5
// and section 4): two proxies stand between the page and hera, and what one
// of them answers outside 2xx brings no body of C0.6's, so no code
// (`isHerasOwn`). Such an answer of 500 or more is the proxy's word that the
// call got no answer of hera's, which may have taken it all the same: it is
// read as a call that got no answer (`call`). One under 500 came from a proxy
// that did not pass the request on: the write is refused, with the device's
// own line, but nothing is concluded from it about the item or the hold, so
// no entry leaves the outbox for it and no Undo is said done or too late.
//
// A call whose id the journal could not keep is never signed (the design,
// 5.5; net/client.ts), so it too was never sent: its line is `Store could
// not be read.` wherever the call is read (`unsentLine`), and nothing is
// queued. An entry of the outbox whose send ended so stays, the mark that
// send wrote on it taken off again, since nothing of it reached hera, and
// its flush goes on to the entries after it.
//
// The outbox is a database, so what it holds is read after each write the
// flow makes to it, in one reading of one transaction (`readOutbox`), and
// the flow's writes to it go one after another, in the order asked.
// Everything from a tap up to its line on the strip waits for nothing: the
// checks, the marks and the strip are done before the tap's first wait, so
// that the line shows in the frame of the tap.
//
// The outbox's answers go under the lock `outbox`, held exclusively, so that
// of all the tabs of the browser one sends an entry (the design, 7.5, 7.8):
// the flush, and John's Send under the review, each wait for the lock, and
// read the outbox afresh once they hold it. An entry is signed when it is
// sent and not before, and goes under its own id with its own `given_at`,
// hold and digest, so that hera takes every send of it for the same answer
// (C3.1). The marks say what the outbox held when the flow last read it
// (`refreshQueued`); the flush, the review's send and its discard each end
// by reading it again.
//
// Every tab of the browser is the one device, with the one outbox, and a
// tab knows only its own writes. So what another tab may have done is never
// guessed at in the answer's favour: a hold is an answer's only where its
// item's answer names it under the answer's own id, never by the hold alone;
// a write that is no answer takes no hold it got no 202 for, since a hold
// names no write, but a Digest's, of which hera keeps one for a steward, on
// the chat of that steward's session (`places`);
// an answer queued at the tap is undone only where its entry was taken out
// with no send of it tried, and is otherwise one hera may hold; and a write
// whose entry has left the outbox another way is let go (`holdsChanged`,
// `undo`, `letGoOfTheGone`). The outbox itself lists the entries of this
// device alone (store/outbox.ts).
//
// Whether a send of an entry was tried is a mark on its record in the store,
// which whoever sends the entry writes, holding the lock, before the POST,
// and without which no POST is made (`send`). An Undo therefore decides at
// the tap, in the one transaction that takes the entry out, and waits for no
// lock: an entry taken unmarked was sent by no window, and none will send
// it, since its mark can no longer be written; an entry gone or marked may
// have reached hera. Waiting for the lock instead would leave the entry in
// the store while another window's flush went on to send it. A live answer
// whose call got no answer is put into the outbox with that mark (`lost`):
// its first call may have reached hera, which answers a second POST of its
// id with the first's result (C3.1), so nothing the store says of its entry
// ever has an Undo of it called undone. And the mark of a send whose id the
// journal refused is taken off again, holding the lock, where it stood on
// that send alone (`untried`): that send reached no one.
//
// The flow's part in a chat (the design, 7.5, 7.7 point 4; C2.3, C3.4,
// C1.6). A chat sends its own messages, by `call`, and hands the flow the
// 202 of each (`track`), so that the strip, the Undo and the hold's end are
// the flow's for every write. A message that waits in the outbox is the
// flow's to send, in the flush, with the message its entry names as shown,
// which is the value of its tap and no other, whatever its chat lists by
// then. Text that comes back, on an Undo, on hera's refusal, when a
// message's 600 s are over or when its chat turns Positron, goes to the
// chat's open composer (`chatOpened`), else to the chat's stored draft where
// it may be stored and the store takes it, else it is kept here, in memory,
// for the composer the chat opens next (`takeTextsBack`). What is kept so of
// a Positron chat, the words of an undone message among them (J47), is
// memory of the page alone: it goes at every purge of Positron text
// (`forgetPositronDrafts`) and when the pairing ends. A text that comes
// back out of the outbox comes with its message id, so that the same text
// sent again goes under it and is a replay to hera of a send that arrived
// unseen (C3.1); a stored draft keeps no id, so a message a send of which
// was tried never moves to one by its age: it waits in the outbox for its
// chat's composer.
//
// Two windows and an Undo (the design, 7.8; W7's decision 9, built by
// default, pending John's Q31). The Undo of a message is one window's, and
// the chat's composer may be open in another, where the stored draft the
// words went to here is what that composer's next write replaces. So each
// text an Undo puts back through the flow (`putTextBack`) is told to the
// browser's other windows on the channel, `{"t":"undone","chat":...,
// "message":...}`, by the chat's id and the message's; and where the words
// went to a personal chat's stored draft the message carries them too, as
// `text`. That is the one message of the channel that holds text: in the
// browser only, written to no store by the window that hears it, and never
// a Positron chat's, whose telling is the two ids alone (C1.6). The flow
// that hears one hands it to the chat's open composer (`chatOpened`), and
// with none open does nothing: the words are in the stored draft. An Undo
// whose words a chat's model takes itself while no screen draws it, and so
// writes to the stored draft with no `putTextBack`, is told in the same way,
// by that model (`tellUndone`; chat/model.ts, `undone`).
//
// Who says a chat is Positron's when a message of it is sent or put back
// (C3.4: nothing goes to a Positron chat from the outbox; C1.6: nothing of
// one is stored): the flow asks `heldAsPositron`, which the session answers
// from the newest snapshot it holds, of an item out of the stream too. That
// closes the race the outbox's own transactions cannot, a chat that left
// the stream, which the cache keeps no record of. The outbox's own check,
// against the cache's record inside its transaction, orders a move to a
// stored draft against the cache's write of a chat's first Positron
// snapshot. Where the flow writes a draft itself, it asks last, with no
// wait between the answer and the write.
//
// The flow belongs to one pairing. Once it is closed (`close`), it refuses
// every write with C11.1's `device_revoked` line before anything is signed,
// sends and keeps nothing, and drops every reply that comes back for a call
// made before.
import { digestDocument, digestOf, formDigestDocument, sameServedDigest, servedDigestDiffers } from "../digest";
import * as L from "../lines";
import { GatewayError } from "../net/client";
import type { GatewayClient } from "../net/client";
import { answer as answerCall, answerBody, cancelHold, chatDone, drop as dropCall, flagItem, formAnswerBody, heldChat as heldChatCall, heldChatBody, markRead, markReadBatch,
  more as moreCall, openChat as openChatCall, postMessage, readItem, redeliver as redeliverCall, reply as replyCall, replyBody, typeDigest,
  undoDecision } from "../net/endpoints";
import type { AnswerParts, AnswerPath, Endpoint, FormParts } from "../net/endpoints";
import { Cell } from "../observe";
import { LOCK_OUTBOX } from "../ports";
import type { ChannelPort, LockPort } from "../ports";
import { JournalError } from "../security/journal";
import type { DraftStore } from "../store/drafts";
import { OutboxRefused, goesByItself } from "../store/outbox";
import type { MessageMove, Outbox, OutboxEntry, OutboxRefusal } from "../store/outbox";
import type { Hold } from "../wire/events";
import { newUuid, shortId } from "../wire/ids";
import { hasUnknownValues, withheldForm } from "../wire/item";
import type { Answer, Escape, Item, Receipt } from "../wire/item";
import type { JsonValue } from "../wire/json";
import { isHerasOwn } from "../wire/refusal";
import type { Refusal } from "../wire/refusal";
import { formatWireTime, parseWireTime } from "../wire/time";
import type { HoldAccepted } from "../wire/writes";
import { deviceCanAct } from "./canAct";
import { answerKey, answerLabel, chosenOf, labelOfKey, severalKey, takesSeveral } from "./several";
import { ItemCopies } from "./copies";
import type { Shown } from "./copies";
import { atTheTerminal, chatAction, replyAction } from "./escapeAction";
import { walkEnded } from "./goalReview";
import { DROPPED_WITH, notDelivered } from "./notDelivered";
import { conditionRefusal, looksLikeCommand, replyRefusal, replyRefusalOn } from "./replyText";
import type { SheetDraft, SheetForm } from "./sheetDraft";
import { AFTER_HOLD_MS, OUTCOME_MS, stripRests, withoutUndo } from "./strip";
import { DIRECT_BODY_MAX, answersWhole, directBytes, directForm, fits, fitsDirect, isBridged, readsBridgeFirst, sameForm, tapsDirect, wholeQuestions } from "./wholeForm";
import type { DialogAnswer, Submission } from "./wholeForm";
import type { Strip, StripTone } from "./strip";

// What became of a tap (S6.5, S6.6, S9.5).
// - held: hera took the write and holds it for its Undo window under `holdId` (C3.1).
// - queued: the answer waits in the outbox until hera answers (S9.5).
// - refused: nothing is held, and `line` is why: the device's own line
//   (C11.1) or hera's `error.reason`, as it stands.
// - uncertain: the device cannot tell what hera holds. hera's 2xx could not
//   be read, or its call got no answer and the answer may not wait in the
//   outbox, or John asked to undo it before a 202 that never came. There is
//   no Undo to offer, a sync settles it, and `line` says so. Also hera's
//   replay of a Reply or a held Chat whose receipt is final and does not put
//   the text back, as `recorded`, `unconfirmed` or `uncertain`: nothing is
//   held to undo, the text may be in the pane, and `line` is the receipt's.
//
// A refusal of hera's own of a form's one write (`answerForm`) says besides
// what she refused it as, `code`, her `error.code`, and where the refusal is
// of one answer the number of its question, from 1, `question`
// (`error.args.question`; C8.30): by these the form's screen knows whether
// his answers stand and at which question it opens again. Neither is there
// for any other write, nor for a refusal of the device's own.
export type FlowResult = { type: "held"; holdId: string } | { type: "queued" } | { type: "refused"; line: string; code?: string; question?: number }
  | { type: "uncertain"; line: string };

// What became of John's Undo.
// - undone: hera dropped the write, or the answer left the outbox with no window having sent it.
// - waiting: it will be dropped once its 202 comes back or a sync shows its hold.
// - refused: hera or the connection refused it, and `line` is the strip's, as `Too late to undo: already sent.`
// - nothing: there was nothing to undo.
export type UndoOutcome = { type: "undone" } | { type: "waiting" } | { type: "refused"; line: string } | { type: "nothing" };

// What became of a held Chat, Chat about this or No, then chat (C3.3): the
// tap's result; the session's chat that hera's 202 names, which the page
// opens at once, null for anything but a 202 that is held; and whether hera
// asks first whether the text goes as a command (C11.1's `confirm_command`),
// whose Yes sends it again as one under the same message id.
export interface HeldChat { result: FlowResult; chatId: string | null; asksCommand: boolean }

// What became of a Chat that types nothing (C3.3, via `conductor` or
// `discussion`): the chat hera names, or why there is none, the device's own
// line or hera's `error.reason` as it stands.
export type OpenedChat = { type: "opened"; chatId: string } | { type: "refused"; line: string };
// What an act of a not-delivered notice came to (C8.21): hera took it, and names the question and the state it is now in; or a refusal's line.
export type Redelivery = { type: "done"; itemId: string; state: string } | { type: "refused"; line: string };

// A held write other than an answer (S6.6, C3.3, C3.4). `readBatch`, `done`,
// `digest`, `unread`, `undoDecision` and `flag` name what they act on; the
// others act on the item `write` is given.
// - read: Mark read.
// - noise: Not a question, which marks the item read as noise.
// - more: a steward question's More.
// - drop: a steward question's Drop, once John has confirmed it.
// - readBatch: notices marked read together under one hold and one Undo; the caller names at most 200.
// - done: a chat's Done for now. It names the chat's own item, so that its
//   line can be worded again for the chat withheld at a purge; the chat is
//   no version shown, and the write carries no digest.
// - digest: a steward's Digest (S10.6), which has hera type `digest` into
//   the steward's session. It names the steward, acts on no item, and
//   carries nothing of a version shown. `sessionId` is the id of the
//   steward's session as the fleet's snapshot names it (C3.2's conductor),
//   whose chat hera's hold of the Digest names (C3.4): by it a Digest whose
//   202 was lost knows its hold (`places`). Null where the snapshot names
//   none: such a Digest is known by the hold its 202 names alone.
// - unread: Mark unread, from the history (S5.4). It names the item as the
//   history holds it, a snapshot and no version shown, so that its line can
//   be worded again for the item withheld at a purge; the write carries no
//   digest, and makes no item `sending`: the item stays in the history until
//   its hold is applied.
// - undoDecision: `D-n undo` of a steward's decision, once John has
//   confirmed it (S5.4, C3.4), which has hera type it into the steward's
//   session. It names the steward and the decision, and the item whose
//   answer led to the decision, which the strip names until hera's 202 does;
//   it carries nothing of a version shown.
// - flag: the flag on the session that asks the item (J272, CC-249), which
//   is then John's to deal with at the computer. It names the item he
//   pressed it on, a question, a notice or a chat, so that its line can be
//   worded again for the item withheld at a purge; it carries no digest.
//   From the press nothing of that session is a row: it marks every item of
//   the session in the stream (`FlowDeps.ofSession`), and names the session
//   itself (`FlowMarks.flagging`), for what the session asks meanwhile.
export type WriteOp = { type: "read" } | { type: "noise" } | { type: "more" } | { type: "drop" } | { type: "readBatch"; ids: string[] }
  | { type: "done"; chat: Item } | { type: "digest"; steward: string; sessionId: string | null } | { type: "unread"; item: Item }
  | { type: "undoDecision"; itemId: string; steward: string; decision: string } | { type: "flag"; item: Item };

// What an open chat's composer is handed (`chatOpened`): a text of John's
// that comes back to it, the line that goes under it, null for none, and the
// message id the text waited in the outbox under, null for a text that comes
// back from a hold undone, whose id hera has bound.
export type TakeBack = (text: string, line: string | null, id: string | null) => void;

// What an open chat's composer is told when another window of the browser
// says that John undid there the message `messageId` of the chat
// (`chatOpened`): `text` is its words, where that window's flow wrote them
// to the chat's stored draft, and null where the telling is the two ids
// alone, a Positron chat's and one whose words have another place.
export type UndoneElsewhere = (messageId: string, text: string | null) => void;

// An open chat's composer, as the flow holds it.
interface Composer { takeBack: TakeBack; undoneElsewhere: UndoneElsewhere | null }

// What became of a text the flow was to put into a chat's stored draft
// (`toStoredDraft`): the store took it; the chat is held as Positron, and
// nothing took it; or it has another place, an open composer's or the
// flow's own memory, and for a closed flow none.
type DraftWrite = "stored" | "positron" | "elsewhere";

// A text the flow keeps for the composer a chat opens next
// (`takeTextsBack`), with the message id it waited in the outbox under: null
// for a text that came back from a hold undone, whose id hera has bound, and
// which no draft may keep, a Positron chat's, or the store of drafts did not
// take.
export interface TextBack { text: string; id: string | null }

// A text as the flow keeps it, with whether it is a Positron chat's, said
// when it is kept: a purge of Positron text takes those, and leaves a
// personal chat's, which is kept only because the store refused its write.
interface KeptText extends TextBack { positron: boolean }

// The device's own marks of its writes (stream/local.ts takes them as they
// are): the items with a write on its way and the line each one's bar reads,
// the items whose answer waits in the outbox, the line of each that waits
// for John's review, and how many of those there are.
export interface FlowMarks { sending: ReadonlySet<string>; queued: ReadonlySet<string>; sendingLines: ReadonlyMap<string, string>;
  reviewLines: ReadonlyMap<string, string>; notSent: number;
  // The items an answer of his to which did not go, and which he has neither opened nor answered since (`returned`, below).
  returned: ReadonlySet<string>;
  // The forms that say all their questions and are answered a step at a time all the same, for the rest of the session: hera refused the one
  // write of their answers as a body she cannot read (`answerForm`). Left out while there is none.
  stepwise?: ReadonlySet<string>;
  // The sessions a flag of his is on its way to (J272), by their ids, from his press to hera's word that the flag stands. Left out while there is none.
  flagging?: ReadonlySet<string> }

// What the flow is given. `holdMs` and `offline` are read at every tap;
// `arriving` is asked before a tap is taken, and gives what the tap waits
// for where the page is still on its way to hera, null where it waits for
// nothing: a flow given none waits for nothing (`#arriving`); `now`
// stamps `given_at` and times the strip; `timeZone` is the zone of the clock
// times its lines show; `deviceId` is this device's, which a hold it placed
// names, and with null the flow takes no hold a frame reports for a
// Digest's own, the one write that is known by a hold alone (`places`);
// `newId` makes an answer's id
// and a message's, a new UUID unless given; `drafts` keeps the text of a
// personal item's sheet under the item's id; `onUndo` is told of each write
// an Undo takes, at the tap and before anything waits: its answer's id, a
// Reply's or a held Chat's message id, null for any other write, and what
// the write is to, as the strip names it; `onItemChanged` is told of each
// item to which hera refused a write with 409 `item_changed`, an answer of
// the outbox's among them, so that whoever shows the item reads it again;
// `onFault` is handed what a listener of the flow's cells, `onUndo`, a
// chat's composer or the cancel of a tracked hold threw: a fault of the
// page's own, which never unwinds a write (`publish`); `heldAsPositron`
// says whether the session holds the chat as a Positron chat, by the newest
// snapshot it has of it, in the stream or out of it: a flow given none holds
// no chat as Positron, and where it rejects, the flush, the move or the put
// back that asked ends there, with nothing of that chat sent or stored;
// `channel` is this tab's port on the channel between the browser's tabs, on
// which an Undo's text put back here is told to the other windows and theirs
// is heard: a flow given none tells no one and hears nothing. `onDevice`
// puts a time of hera's on the device's clock, as the engine measured the
// two (net/herasClock.ts): every time of hers that the flow compares with
// `now`, a hold's `due_at` and a sync's `server_time`, is read through it
// (`#heras`), so that a device whose clock is off hera's times its Undo and
// its strip by her hold all the same. Left out, her times are taken as the
// device's own, as they were before the page measured. `ofSession` gives the
// items in the stream that a session asks, as the device holds them, which a
// flag on it takes out of the list with the one he pressed it on (J272);
// left out, that one alone.
export interface FlowDeps { client: Pick<GatewayClient, "call">; outbox: Outbox; drafts: DraftStore; locks: LockPort; holdMs: () => number;
  offline: () => boolean; arriving?: () => Promise<void> | null; now: () => number; onDevice?: (herasMs: number) => number; timeZone: string;
  // The page's sleep, by which an answer's second try is bounded and a door's 429 is waited out (`again`); without it neither is timed, and no 429 is waited.
  sleep?: (ms: number) => Promise<void>;
  deviceId: string | null; newId?: () => string;
  onUndo?: (answerId: string | null, target: string) => void; onItemChanged?: (itemId: string) => void; onFault?: (error: unknown) => void;
  heldAsPositron?: (chatId: string) => Promise<boolean>; channel?: ChannelPort; ofSession?: (sessionId: string) => readonly Item[] }

// The receipt states an answer settles in (C1.2): every state after `sending`.
// Since J90 they include `retrying` and `undelivered` (C8.21): an answer that
// could not be delivered is hera's to keep and to try again, so the device's
// write is over, its mark and its Undo with it, and the receipt's line passes
// once; what becomes of the answer afterwards is the item's own to say, on
// its row and its screen, by the receipt hera serves then.
const FINAL_RECEIPTS: ReadonlySet<string> = new Set(["recorded", "awaiting_confirmation", "unconfirmed", "uncertain", "refused", "sent", "applied",
  "not_applied", "dropped", "cancelled", "retrying", "undelivered"]);

// How long after an answer's request began a sync must have been served for
// its item, shown without that answer, to say hera never took it: a sync
// served sooner may come before hera took a slow request. The bound compares
// hera's `server_time`, put on the device's clock (`#heras`), with the
// request's start by that clock: on a device whose clock is behind hera's
// the bound would else be shorter by as much, and an answer that hera was
// still taking would read as one she never took.
//
// And how long a write with no `due_at` to go by, one whose 202 has not come
// or never will, stays in its window by the device's clock alone
// (`inWindow`): a call gives up after 15 s and hera's longest hold is 10 s
// (C3.1), so whatever hera made of the request is over well within it.
const LOST_BOUND_MS = 60_000;

// How long past that minute hera must have been heard on the stream, by the
// device's clock, for the stream's silence about an answer to say she never
// took it (`streamHeard`): the way of a frame from hera to the page, and
// more.
export const HEARD_MARGIN_MS = 5_000;

// An answer's one more try (`again`; the lead's ruling of 2026-12-05, on
// John's Confirm that never reached its session). A call that got no reply
// is made again only within RESEND_WITHIN_MS of the press, so that the
// second try is the same press and no answer sent later; that try is given
// up after RESEND_TRY_MS; and a door's 429 is waited out only where hera
// names RESEND_WAIT_MOST_S or less.
export const RESEND_WITHIN_MS = 5_000;
export const RESEND_TRY_MS = 5_000;
export const RESEND_WAIT_MOST_S = 5;
// The status with which hera's door and her handler refuse a device for its rate (C3.1).
const TOO_MANY_REQUESTS = 429;

// The line of an Undo that hera could not be asked, or whose answer waits
// for a sync: C11.7's `Offline`, in its bare form, since the flow is told
// whether hera is heard (`offline`) and not when it last was.
const OFFLINE_LINE = L.offline(null);

// How long past the end of a flag's hold hera is heard before the session's
// items are taken to stand as she has served them (`#letFlagsGo`): her frames
// of them follow the frame of that end at once. In doubt they show: a
// question that stays hidden is hidden in silence.
export const FLAG_HEARD_MS = 5_000;

// The statuses with which hera refuses an entry of the outbox for itself, its
// item or its body, and for good: the entry leaves the outbox, where the
// refusal is hera's own, with its code. Any other refusal keeps it.
const ITEM_REFUSALS: ReadonlySet<number> = new Set([400, 404, 409, 413, 422]);

// Whether `refusal`, of `status`, is hera's own word on the entry, the
// answer or the message itself, after which hera holds no answer and no
// message under its id: hera's own refusal, with its code, of a status of
// ITEM_REFUSALS. Whatever the name says, such a
// refusal does bind something: its record binds the id to what was refused
// (C3.1, "The first record binds"), so that the same request may go again
// under the id, and another under it is `idempotency_mismatch`. Any other
// refusal is no word on the entry itself: a proxy's, and hera's own that it
// raises before it looks the id up (its switches' 503, the signature's 401,
// the rate's 429), under which an earlier send may be bound all the same.
// Of these, one that hera records binds the id in the same way, a switch's
// 503 among them: the same request goes again under it. The outbox's entry
// leaves only on the first kind, and a chat's model keeps a text with its
// id through every refusal of the second.
export function bindsNothing(refusal: Refusal, status: number): boolean {
  return isHerasOwn(refusal) && ITEM_REFUSALS.has(status);
}

// The receipt states that put a sent text back into its sheet (C3.3): a
// refusal, a drop, and a cancel, which is an Undo.
const TEXT_BACK: ReadonlySet<string> = new Set(["refused", "dropped", "cancelled"]);

// The ops a hold names (C2.3) whose write settles by its answer's receipt:
// an answer, and a Reply and a held Chat, which hera records as answers
// under their message ids (C3.3). Any other write settles by its hold's end.
const BY_RECEIPT: ReadonlySet<string> = new Set(["answer", "reply", "chat"]);

// The op a batch read's hold names (C2.3).
const BATCH_OP = "read-batch";

// The op of the write the flow tracks for a hold a chat placed, of a message
// or of its Send again (`track`), whatever word hera's 202 gives it: such a
// write settles by its hold's end.
const MESSAGE_OP = "message";

// The op a Digest's hold names (C2.3), and what the id of a session's own
// chat begins with (C0.5): hera's hold of a Digest names the chat of the
// steward's session, `chat:` and the session's id (C3.4).
const DIGEST_OP = "digest";
const CHAT_OF = "chat:";

// How many ends of holds that named no write of the flow's are kept, the
// newest of them, once nothing waits for a 202 (`keepEarlyEnd`): the hold of
// a message a chat sent itself is tracked only when its 202 is in hand
// (`track`), and its end may have come before that.
const ENDS_KEPT = 32;

const NO_FLOW_MARKS: FlowMarks = { sending: new Set(), queued: new Set(), sendingLines: new Map(), reviewLines: new Map(), notSent: 0,
  returned: new Set() };

// The `{title}` of the strip's lines: the asker's title as hera sent it,
// `Positron item` while a Positron item's text is withheld, and the item's id
// when the item gives no title. A personal item cut to its withheld form
// keeps its title.
export function stripTitle(item: Item): string {
  return item.withheld && item.positron ? L.positronItem : item.asker.title ?? item.id;
}

// The `{title}` of a Reply's and a held Chat's held line (C11.0, C11.2): the
// asker's title, null for a withheld Positron item and for an item whose
// asker has none, whose line then names no title.
export function shownTitle(item: Item): string | null {
  return item.withheld && item.positron ? null : item.asker.title;
}

// The line `compose` words for `item`, as it reads once Positron text is
// purged (C1.6): for a Positron item whose text the device holds, the line of
// its withheld form, which names no title of it; null for any other item,
// whose line stands.
function withheldLineOf(item: Item, compose: (of: Item) => string): string | null {
  return item.positron && !item.withheld ? compose(withheldForm(item)) : null;
}

// Why an escape of `item` is not the call's that was asked of it (C1.2): its
// `reason` when hera disabled it with one, else where the item is answered
// (atTheTerminal).
function notCarried(item: Item, escape: Escape | null): string {
  return escape !== null && !escape.enabled && escape.reason !== null ? escape.reason : atTheTerminal(item);
}

// The answer `path` a text of `form` is recorded under (C3.3).
function answerPathOf(form: SheetForm): string {
  return form === "reply" ? "text" : "chat";
}

// The sheet `item` takes text in: a Reply's via `router-text` or `native-text`, else a No, then chat's; null for neither.
function textFormOf(item: Item): SheetForm | null {
  if (item.escapes.reply?.via === "router-text" || item.escapes.reply?.via === "native-text") return "reply";
  return item.escapes.chat?.via === "no-then-chat" ? "noThenChat" : null;
}

// The receipts that say an answer took effect, each state with the codes this build knows of it (C11.2): `recorded`
// and `applied` with no code; a steward's `applied` with its DECISIONS.md line; and a Pi session's goal draft,
// whose `recorded` says by its code what the dialog's row did (C8.23): a goal made, a goal changed, the draft kept
// open for more chat, the draft discarded. A receipt's words are hera's, served with it, and are shown whatever its
// code; but the tone of a success is given to these alone. A code that a later gateway adds under one of these
// states may say that something else happened, as `refused` with `not_done` says of a goal draft's Confirm that
// its tool then refused: it reads in hera's words, in no tone, until this list knows it.
const SUCCEEDED: ReadonlyMap<string, readonly (string | null)[]> = new Map([
  ["recorded", [null, "goal_created", "goal_changed", "draft_kept", "draft_discarded"]],
  ["applied", [null, "recorded"]],
]);

// The strip's tone for a receipt (S6.5): by its state, and for a success by its code too (SUCCEEDED).
function toneOf(receipt: Receipt): StripTone {
  const state = receipt.state;
  if (isChosenStep(receipt) || SUCCEEDED.get(state)?.includes(receipt.code) === true) return "success";
  // A goal draft's Confirm that pi-goal-x then refused (C8.23): the keys were sent and no goal was made or changed, and its line sends John to the session.
  if (state === "refused" && receipt.code === "not_done") return "warning";
  // An answer that was not delivered (C8.21) is said as a warning, kept and tried again or given up on: it is John's to know of.
  return state === "unconfirmed" || state === "uncertain" || state === "retrying" || state === "undelivered" ? "warning" : "neutral";
}

// `receipt`, the receipt of the answer that `item` holds, as the strip says it. hera's line of an answer of one
// option that she keeps and tries again names the option by its key (C8.21's `retrying`); where the item holds
// that option's label the line names it by the label, as the strip named the answer in its hold
// (`L.retryingSaid`). Every other receipt is hers as sent: one of his own words, which took no option; a form's,
// whose step is no one option's of the item; and one whose item holds no label, a Positron item's withheld.
function saidByLabel(item: Item, receipt: Receipt): Receipt {
  // An answer of several options is named in her line by its keys, joined, and by their labels, joined, in that place (item/several.ts).
  const answer = item.answer, key = answer === null ? null : answerKey(answer);
  if (receipt.state !== "retrying" || receipt.text === null || answer === null || key === null || answer.text !== null || item.form !== null) return receipt;
  const label = answerLabel(item, answer);
  return { ...receipt, text: L.retryingSaid(receipt.text, key, label) };
}

// Whether `receipt` is of one question of a session's own call of several,
// chosen in its dialog (C8.18): `sent` with the code `chosen`. It is final
// as it stands: the item is open again at the form's next step, and no
// later receipt of that answer is to come, as one is after a steward's
// `sent`.
function isChosenStep(receipt: Receipt): boolean {
  return receipt.state === "sent" && receipt.code === "chosen";
}

// hera's word of how far the sending of an answer has come, where `receipt` has one: `sending`, under a code, with
// words. An answer that she delivers a step at a time says so at each step: one Confirm of a task list's whole
// review has her turn every page at the terminal, `Confirming: page 4 of 18` under `turning`, up to 59 times and
// some twenty seconds long (CC-176). The words are hers and are shown under whatever code they come, as a
// receipt's are; the `sending` of every other answer has no code, and is the page's own `Sending {key}` as before.
function progressOf(receipt: Receipt): string | null {
  return receipt.state === "sending" && receipt.code !== null && receipt.text !== null && receipt.text !== "" ? receipt.text : null;
}

// The codes of a `sent` that is final as it stands, hera having seen what
// her keys did and not what came of it: a row of a Claude session's
// rate-limit options menu taken, the menu seen gone (C8.24's `menu_closed`;
// John's J149); and pi-warden's approval dialog answered Yes, the dialog
// seen gone while the command that it let through has not finished
// (`dialog_closed`; John's word of 2026-12-04 on pi-warden's approvals).
const SENT_FOR_GOOD: readonly (string | null)[] = ["menu_closed", "dialog_closed"];

// Whether `receipt` is a `sent` that is final as it stands, with no later
// receipt of its answer to come: a form's chosen step, and a menu's row or
// a dialog's Yes taken and its box seen gone (SENT_FOR_GOOD), of which hera
// says that it was sent and never that it was recorded. Only the first
// reads as a success (`toneOf`): the others are said in her words and in no
// tone.
function isSentForGood(receipt: Receipt): boolean {
  return isChosenStep(receipt) || (receipt.state === "sent" && SENT_FOR_GOOD.includes(receipt.code));
}

// Whether an answer to `item` may wait in the outbox: routine, and not a Positron item's (S9.5); and no answer to a question that takes
// several of its options (CC-179), since an entry of the outbox holds one option's key and would be sent as one. Such an answer is refused
// while hera is out of reach, and one whose call got no reply is tried once more under its own id, with the same body, or is uncertain.
function mayWait(item: Item): boolean {
  return item.risk.level === "routine" && !item.positron && !takesSeveral(item);
}

// What a refusal of the outbox's flush can name, each as one text: a host, a
// session, a write path, or one entry alone.
const hostScope = (host: string): string => "host " + host;
const sessionScope = (sessionId: string): string => "session " + sessionId;
const pathScope = (path: string): string => "path " + path;
const entryScope = (entryId: string): string => "entry " + entryId;
// And the chat a message goes to: a chat's messages go in their order, so one that stays keeps the later ones of its chat behind it.
const chatScope = (chatId: string): string => "chat " + chatId;

// The write path (C10.1's `writes.paused[].path`) an answer to `target`
// takes, by the family of its id: the router's for a router card, the
// conductor's for a steward's question and for a declared poll (C3.3). null
// for any other id.
function writePath(target: string): string | null {
  if (target.startsWith("qna:")) return "router";
  return target.startsWith("stq:") || target.startsWith("ask:") ? "conductor" : null;
}

// The text hera's refusal gives under `key` of its `args`, or null.
function namedBy(refusal: Refusal, key: string): string | null {
  const args = refusal.error.args;
  if (args === null || typeof args !== "object" || Array.isArray(args)) return null;
  const named = args[key];
  return typeof named === "string" ? named : null;
}

// A write of the flow's, from the tap until it can no longer be undone and its hold has settled.
class TrackedWrite {
  // The items it makes `sending`; none for an answer queued at the tap, nor for a More, a Digest, a Mark unread or a `D-n undo`.
  readonly marks: readonly string[];
  // The answer's id, for an answer, and the message id, for a Reply or a held
  // Chat, which hera records as its answer's id (C3.3): null for any other
  // write, and for a Reply or a held Chat until the digest it goes with is
  // computed, which decides the id.
  answerId: string | null;
  // The answer's option key, for an answer: the bar's `Sending {key}` while it is on its way.
  readonly key: string | null;
  // The op its hold names (C2.3).
  readonly op: string;
  // What the strip names for it: the item or a batch's first notice at the tap, then the 202's `target` (C3.1).
  target: string;
  // For a Digest, the steward it was pressed for, which `target` names only
  // until the 202 names the chat of the steward's session in its place; null
  // for any other write.
  steward: string | null = null;
  // For a Digest whose op named its steward's session, the chat of that
  // session, which hera's hold of the Digest names (C3.4): the one thing by
  // which a hold it got no 202 for can be known as its own (`places`). Null
  // for a Digest whose op named none, and for any other write.
  chat: string | null = null;
  // For a write that is sent once while it is out, the word it is known
  // by: `unread:<item id>` for a Mark unread, `undo:<steward>:<decision>`
  // for a `D-n undo`, and `more:<item id>` and `drop:<item id>` for a
  // steward question's More and Drop, of which the Drop marks its item
  // besides; null for every other write. A Digest keeps its own `steward`.
  again: string | null = null;
  // hera's hold and its end, once the 202 is back: the end as the device's clock will read it (`#heras`).
  holdId: string | null = null;
  dueAtMs: number | null = null;
  // For an answer in the outbox: its id there, and until when Undo takes it back.
  outboxId: string | null = null;
  queuedUntilMs: number | null = null;
  // John asked to undo it, and that is not settled yet: the Undo is under way.
  undoRequested = false;
  // The line a second answer to its item is refused with while it is on its
  // way: the device's at the tap, then the 202's `receipt.text`.
  line = "";
  // What its line reads once Positron text is purged, for a write whose line
  // the device composed with the title of a Positron item it had fetched
  // (`withheldLineOf`); null for any other. Once the line is this one, it
  // stays so (C1.6).
  withheldLine: string | null = null;
  // What an answer is named by where the strip says that it did not go; null for a write that is no answer.
  named: Named | null = null;
  // hera's last word of how far the sending of an answer has come (`progressOf`), which the bar of its item says in the place of
  // `Sending {key}`; null until she has said one.
  progress: string | null = null;
  // Whether the device's line stands through the hold, hera's held line not
  // taking its place: a form's step, whose line says which step it is,
  // where hera's says `Answered` as of a final answer (C8.18); and an
  // answer whose line names its option by the label, where hera's names
  // the key (the owner's word of 2026-12-02).
  ownLine = false;
  // hera may hold it under a hold the device has not learned, and a sync
  // decides it: its Undo was asked before a 202 that did not come back or
  // could not be read, or it is a lost answer that may not wait.
  holdUnknown = false;
  // For a write waiting for the reply to its call: the hold hera has
  // meanwhile reported for it, by the item's answer under its answer id for
  // an answer, a Reply and a held Chat, and by the hold on its steward's
  // chat for a Digest (`places`); never for any other write. A call that
  // then gets no answer takes it at once.
  heldBeforeReply: { holdId: string; dueAtMs: number | null } | null = null;
  // When its request began, by the device's clock; null for an answer queued
  // at the tap, which never left the device.
  requestedAtMs: number | null = null;
  // Sent from the outbox, by a flush or from the review: its Undo takes its entry out of the outbox too.
  fromOutbox = false;
  // For a Reply or a No, then chat: the draft it sent, which goes back into
  // its item's sheet on an Undo, a dropped hold or a receipt that puts it
  // back, and goes for good on any other end (C3.3); null once it has, once
  // the purge has taken a Positron item's (C1.6), and for Chat about this,
  // which carries no text.
  sheet: SheetDraft | null = null;
  // Why hera, which took it, does not hold it: its hold was cancelled or
  // dropped, `Not sent \u00B7 Send` or the drop's reason, so that a 202 that
  // comes back after is not reported held; null while it may be.
  notPlaced: string | null = null;
  // For a Reply or a held Chat: how many purges of Positron text the flow
  // had made at its tap, and whether the text it sends is a Positron item's
  // there, by its item or by the draft kept for it. A purge that comes
  // before its call is over is a purge inside the tap: what the tap then
  // keeps of Positron text, the purge did not take (C1.6; `purgedSince`).
  purgesAtTap = 0;
  positronText = false;
  // For the hold of a chat's message or of its Send again, which the flow
  // tracks and did not place as an item's write (`track`): what runs once
  // when the hold ends cancelled on an Undo, null once it has run; and
  // whether its chat is a Positron chat, by the chat it was tracked with or
  // by what the flow has learned of it since, which words its line once
  // Positron text is purged. Null for any other write.
  message: { onCancel: (() => void) | null; positron: boolean } | null = null;
  // For a flag, the session it flags (J272); null for any other write. And when its hold ended applied, by the device's clock, or fell due where a
  // resync passed that end over: the write is over then, with nothing to undo, and its items stay on their way until hera's word of them has come
  // (`#letFlagsGo`). Null before. And whether the items that a hidden page hears have said that it is over (`marksPeeked`).
  session: string | null = null;
  overAtMs: number | null = null;
  peekedOver = false;

  // An answer unless `op` says otherwise.
  constructor(marks: readonly string[], answerId: string | null, key: string | null, target: string, op: string = "answer") {
    this.marks = marks;
    this.answerId = answerId;
    this.key = key;
    this.target = target;
    this.op = op;
  }

  // Whether it settles by its answer's receipt: an answer, a Reply or a held Chat. Any other write settles by its hold's end.
  get byReceipt(): boolean {
    return BY_RECEIPT.has(this.op);
  }

  // Whether hera may hold it under a hold the device has not been told of
  // while its call is out: no 202 yet, nor waiting for a sync, and not an
  // answer queued at the tap; a lost answer under the Queued strip is.
  get mayBeHeldUnseen(): boolean {
    return this.holdId === null && !this.holdUnknown && this.requestedAtMs !== null;
  }

  // On its way to hera, with no 202 yet: an answer whose 202 will not come, and which waits for a sync, is not.
  get awaitsAcceptance(): boolean {
    return this.holdId === null && this.outboxId === null && !this.holdUnknown;
  }

  // Whether Undo can still take it back at `nowMs`: a queued answer while
  // its strip shows, a hold before its `due_at`, and a write with no
  // `due_at`, whose 202 has not come back or never will, for 60 s from its
  // request by the device's clock (LOST_BOUND_MS). Past that minute no hold
  // of hera's for it can still wait, so it is out of its window whether or
  // not a sync ever says what became of it: a write whose Undo waits for a
  // sync that a live stream never brings holds nothing back for longer.
  inWindow(nowMs: number): boolean {
    if (this.outboxId !== null) return this.queuedUntilMs !== null && nowMs < this.queuedUntilMs;
    if (this.dueAtMs !== null) return nowMs < this.dueAtMs;
    return this.requestedAtMs === null || nowMs < this.requestedAtMs + LOST_BOUND_MS;
  }

  // Whether `hold`, a held hold the flow has not learned is its own, can be
  // this write's: only for a Digest that knows the chat of its steward's
  // session, of a hold of the op `digest` on that chat, placed by `deviceId`,
  // this device. hera keeps one held Digest for a steward (C3.4): a Digest
  // asked while one waits is answered with that hold, so the held Digest of
  // this device on that chat is the one hold this Digest's call can have
  // been given.
  //
  // Never for any other write. A hold names no write, and every window of
  // the browser is this device (the design, 7.8), so a hold of a write's op
  // on its item, placed by this device, may be the hold of the same write
  // John made in another window, which a lost write must neither adopt nor
  // cancel. An answer, a Reply and a held Chat learn their hold from their
  // item's answer, which names the answer id beside the hold
  // (`itemsChanged`); a Mark read, a Not a question, a More, a Drop, a batch
  // read, a Done for now, a Mark unread, a `D-n undo` and a Digest that
  // names no session are each known by the hold their 202 names alone.
  places(hold: Hold, deviceId: string | null): boolean {
    return this.chat !== null && hold.op === DIGEST_OP && hold.device_id === deviceId && hold.target === this.chat;
  }
}

// What a call came to.
// - accepted: hera's answer, read.
// - refused: an answer outside 2xx: hera's own refusal, with its code, or one under 500 that brought no body of C0.6's, with none.
// - unreadable: hera answered 2xx, and its body could not be read as the call's answer: hera took the write.
// - lost: no answer of hera's came: none at all, or one of 500 or more that brought no body of C0.6's. The request may or may not have reached hera.
// - unsent: nothing was sent: the target was refused, or the request could
//   not be built or signed, or, with the `cause` `journal`, the journal could
//   not keep the id the call signs under, and so nothing was signed.
// - dropped: the pairing ended, before the call or before its reply, which is then shown, kept and sent on nowhere.
export type CallResult<R> = { type: "accepted"; value: R } | { type: "refused"; status: number; refusal: Refusal } | { type: "unreadable" } | { type: "lost" }
  | Unsent | { type: "dropped" };

// A call that was never sent, and why where the reason is the journal's.
export interface Unsent { type: "unsent"; cause?: "journal" }

// hera's own line for the call that `reply` is of: her refusal's
// `error.reason`, as it stands (C0.6). Null for every other reply: one that
// was accepted, a refusal that something between the page and hera composed,
// and a call that was lost, unreadable, unsent or dropped, of which hera
// said nothing. What stands in its place is the reader's to say, the
// connection's line for a read (`failedLine(reply) ?? offlineLine()`). The
// one reader of that line, beside `call`, the one place a failed call is
// read: the history's pages and its search, the Fleet and the router review
// each wrote it out.
export function failedLine(reply: CallResult<unknown>): string | null {
  return reply.type === "refused" && isHerasOwn(reply.refusal) ? reply.refusal.error.reason : null;
}

// The line of a call that was never sent: `Store could not be read.` where
// the journal could not keep its id (the design, 5.5), else `otherwise`, the
// line of whoever reads the call for a request that could not be built or
// signed.
export function unsentLine(reply: Unsent, otherwise: string): string {
  return reply.cause === "journal" ? L.storeCouldNotBeRead : otherwise;
}

// What the outbox held when it was last read: its answers, those of them
// that wait for John's review, and its messages.
interface Waiting { answers: readonly OutboxEntry[]; review: readonly OutboxEntry[]; messages: readonly OutboxEntry[] }

// The outbox as a flow holds it before its first reading, and once its pairing has ended.
const NOTHING_WAITS: Waiting = { answers: [], review: [], messages: [] };

// A tap that ended before its first wait, in an outcome there and then.
type Done = { type: "done"; result: FlowResult };

// What a tap came to before its first wait: an outcome there and then; an
// answer on its way into the outbox; or a write begun, with the document its
// digest is of and what its body says beside the digest.
type Tap = Done | { type: "entering"; entered: Promise<FlowResult> }
  | { type: "begun"; write: TrackedWrite; covered: JsonValue; parts: AnswerParts };

// What came of reading a question of Pi's question bridge whole, for a tap on its row (`#readBridge`): the copy that the tap answers; the line
// that says why there is none, which is on no strip yet; or neither, the pairing having ended.
type BridgeRead = { type: "read"; shown: Shown<Item> } | { type: "refused"; line: string } | { type: "dropped" };

// What the tap of a form's Submit came to before its first wait (`answerForm`): an outcome there and then, or a write
// begun, with the two documents its digests are of, the display's and the form's, and what its body says beside them.
type FormTap = Done | { type: "begun"; write: TrackedWrite; covered: JsonValue; form: JsonValue; parts: FormParts };

// A tap that is not taken yet: the device has nothing against it, hera is
// not heard, and the page is on its way to her. It is taken once `until`
// has ended, as it then stands (`#arrived`).
interface Waits { type: "waits"; until: Promise<void> }

// A tap that waits so, while it waits: the items its write would mark, and the line they are drawn with meanwhile; whether his Undo ended the
// wait, with nothing sent; and what ends it then at once (`#arrived`).
interface Arriving { marks: readonly string[]; line: string; undone: boolean; end: () => void }

// An answer's tap that waits so, as the strip says it (`#arrived`): what the answer is named by, and what its tap comes to where his Undo ends the wait.
// `reads`, where the tap has something to read of hera before it can be taken, is that read: it goes once the page has arrived, inside the same wait.
interface WaitSaid<T> { named: Named; undone: () => T; reads?: () => Promise<void> }

// What the tap of a Reply or a held Chat came to before its first wait: an
// outcome there and then; or a write begun, with the document its digest is
// of and the hold its setting gave at the tap.
type DialogTap = { type: "done"; result: FlowResult } | { type: "begun"; write: TrackedWrite; covered: JsonValue; holdMs: number };

// What such a tap is asked with (`dialogTap`, which says what each is).
interface DialogAsked { item: Item; op: "reply" | "chat"; kept: { text: string; form: SheetForm } | null; escape: string | null;
  line: (of: Item) => string; unfit: string | null }

// What a Reply's or a held Chat's call came to: the tap's result, hera's 202
// when it took the write and holds it, and hera's `error.code` when it
// refused it.
interface DialogOutcome { result: FlowResult; accepted: HoldAccepted | null; code: string | null }

// What the tap of a write other than an answer came to before its first
// wait: an outcome there and then; or a write begun, with what builds its
// call from the digest of `covered`, the document a Drop is bound to, null
// for a write that carries no digest.
type WriteTap = { type: "done"; result: FlowResult }
  | { type: "begun"; write: TrackedWrite; covered: JsonValue | null; call: (digest: string | null) => Endpoint<HoldAccepted> };

// The items that the write `op` on `item` marks from its tap (`writeTap`):
// the notices of a batch, the chat left, the item marked read or dropped,
// and of a flag the item he pressed it on and then every other that its
// session has in the stream, as `ofSession` gives them; none for any other,
// which marks none.
function marksOf(op: WriteOp, item: Item | null, ofSession: FlowDeps["ofSession"]): string[] {
  switch (op.type) {
    case "readBatch": return [...op.ids];
    case "done": return [op.chat.id];
    case "read": case "noise": case "drop": return item === null ? [] : [item.id];
    case "flag": return [...new Set([op.item.id, ...(op.item.asker.session_id === null ? [] : ofSession?.(op.item.asker.session_id) ?? []).map((one) => one.id)])];
    default: return [];
  }
}

// Whether `items`, what a session has in the stream, all bear hera's stamp of a flag on it (C8.31): none for a session that asks nothing now.
function stampedAll(items: readonly Item[]): boolean {
  return items.length > 0 && items.every((item) => item.asker.flagged === true);
}

// What sending one entry of the outbox came to: its outcome; whether a flush
// may go on to the next entry; and the scope hera's refusal named, which the
// flush then passes over, or null.
interface Sent { result: FlowResult; goOn: boolean; passOver: string | null }

const QUEUED: FlowResult = { type: "queued" };
// A write whose request could not be built, its digest not computed: never sent, and for no cause of the journal's.
const NOT_BUILT: Unsent = { type: "unsent" };
const UNDONE: UndoOutcome = { type: "undone" };
const WAITING: UndoOutcome = { type: "waiting" };
const NOTHING: UndoOutcome = { type: "nothing" };

// What a message of the channel tells of an Undo in another window: the
// chat and the message it names and, where it carries them, the words;
// `{"t":"undone","chat":...,"message":...}` with or without `text`. null for
// a message of any other shape: the channel is every tab's, for whatever
// the tabs tell each other.
function undoneTold(message: JsonValue): { chat: string; message: string; text: string | null } | null {
  if (typeof message !== "object" || message === null || Array.isArray(message) || message["t"] !== "undone") return null;
  const chat = message["chat"], id = message["message"], text = message["text"];
  if (typeof chat !== "string" || typeof id !== "string" || (text !== undefined && typeof text !== "string")) return null;
  return { chat, message: id, text: text ?? null };
}

function refused(line: string): { type: "refused"; line: string } {
  return { type: "refused", line };
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const member of a) if (!b.has(member)) return false;
  return true;
}

function sameMap(a: ReadonlyMap<string, string>, b: ReadonlyMap<string, string>): boolean {
  if (a.size !== b.size) return false;
  for (const [key, value] of a) if (b.get(key) !== value) return false;
  return true;
}

const NO_IDS: ReadonlySet<string> = new Set();

function sameMarks(a: FlowMarks, b: FlowMarks): boolean {
  return sameSet(a.sending, b.sending) && sameSet(a.queued, b.queued) && sameMap(a.sendingLines, b.sendingLines)
    && sameMap(a.reviewLines, b.reviewLines) && a.notSent === b.notSent && sameSet(a.returned, b.returned)
    && sameSet(a.stepwise ?? NO_IDS, b.stepwise ?? NO_IDS) && sameSet(a.flagging ?? NO_IDS, b.flagging ?? NO_IDS);
}

function sameDraft(a: SheetDraft | undefined, b: SheetDraft | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return a.form === b.form && a.text === b.text && a.messageId === b.messageId && a.digest === b.digest && a.line === b.line && a.positron === b.positron;
}

function sameDrafts(a: ReadonlyMap<string, SheetDraft>, b: ReadonlyMap<string, SheetDraft>): boolean {
  if (a.size !== b.size) return false;
  for (const [itemId, draft] of a) if (!sameDraft(draft, b.get(itemId))) return false;
  return true;
}

function sameStrip(a: Strip | null, b: Strip | null): boolean {
  if (a === null || b === null) return a === b;
  return a.text === b.text && a.undoable === b.undoable && a.tone === b.tone && a.target === b.target && a.untilMs === b.untilMs && a.holdId === b.holdId
    && a.opens === b.opens && a.sinceMs === b.sinceMs && a.shut === b.shut;
}

// What an answer is named by on the line that says it did not go (`showNotSent`): the option as the strip said it and the item's title, and both
// as they read once Positron text is purged, null where they stand (C1.6).
interface Named { said: string; title: string; withheld: { said: string; title: string } | null }

// What the answer `key` to `item` is named by, as its held line names it: the option by its label as the strip says it, its key where it has
// none, and the item's title; and both as they read of the item withheld, for a Positron item whose text the device holds.
function namedOf(item: Item, key: string, several: readonly string[] | null = null): Named {
  const said = (of: Item): string => L.optionSaid(key, labelOfKey(of, key, several));
  return { said: said(item), title: stripTitle(item),
    withheld: item.positron && !item.withheld ? { said: said(withheldForm(item)), title: stripTitle(withheldForm(item)) } : null };
}

// What a write that is no answer of an option's is named by on those lines: `said`, the word for it, and the title of its item, or of its chat.
function namedAs(said: string, item: Item): Named {
  return { said, title: stripTitle(item), withheld: item.positron && !item.withheld ? { said, title: stripTitle(withheldForm(item)) } : null };
}

// What the one write of a form's answers to `item` is named by there: `answers`, and the item's title (the forms' design, A5).
function namedForm(item: Item): Named {
  return namedAs(L.formAnswers, item);
}

// What the strip says of an answer that went nowhere, by what names it, where its item closed with it and so has no row to say it: `item` as the
// sync that brought the answer's `receipt` shows it (CC-236). hera's refusal is said in her own line; an answer dropped from its hold as its
// question ended is said as one that did not go is, with the reason the item gives. Null for any other: the item is in the list and its row says
// it, or what came of the answer needs no word.
function ofItsClose(item: Item, receipt: Receipt): ((said: string, title: string) => string) | null {
  const line = receipt.text, reason = item.reason;
  if (item.stream !== null) return null;
  if (receipt.state === "refused" && line !== null) return (said, title) => L.answerRefused(said, title, line);
  if (receipt.state !== "dropped" || reason === null || !DROPPED_WITH.has(reason.code)) return null;
  return (said, title) => L.answerNotSent(said, title, reason.text);
}

// The number of the question that hera's refusal of a form's write names, from 1 (`error.args.question`; C8.30); null where it names none.
function questionNamed(refusal: Refusal): number | null {
  const args = refusal.error.args;
  if (args === null || typeof args !== "object" || Array.isArray(args)) return null;
  const named = args["question"];
  return typeof named === "number" && Number.isInteger(named) && named >= 1 ? named : null;
}

// A line that says an answer did not go, which waits for the strip: what it reads of the names it is given, and the answer's item and names.
// `shut` is set, and only then present, for a line with nothing to open, as hera's of a walk that stopped, whose item is closed (`showStopped`): the
// strip's line has no control.
interface NotSent { target: string; named: Named; compose: (said: string, title: string) => string; shut?: true }

export class AnswerFlow {
  // The line about John's latest write, or null.
  readonly strip = new Cell<Strip | null>(null);
  // The device's marks of its writes. Each of the three cells is set whole, once for a change.
  readonly marks = new Cell<FlowMarks>(NO_FLOW_MARKS);
  // The text John left unsent in each item's Reply or No, then chat sheet, by
  // item id (C3.3, S9.5). A personal item's text is mirrored to the store of
  // drafts under the item's id, so that it outlives the page; its message id,
  // and a Positron item's draft, live in memory only (C1.6).
  readonly sheetDrafts = new Cell<ReadonlyMap<string, SheetDraft>>(new Map());
  // The ids of this device's messages that wait in the outbox, as the flow
  // last read it: a chat's `Queued` line stands while its message's id is
  // here. Set whole, once for a change, as the other cells are.
  readonly waitingMessages = new Cell<ReadonlySet<string>>(new Set());
  // The stewards a Digest of this flow's is out for (`digestOut`): on its
  // way to hera, in its hold, or its call lost less than a minute ago. No
  // second Digest is begun for one of them, and the screen that offers a
  // steward's Digest draws it waiting meanwhile. Set whole, once for a
  // change, as the other cells are; a tick is a change, so a Digest whose
  // hold's end the stream never told leaves at the first tick at or after
  // its `due_at`, and one whose call was lost, undone or not, at the first
  // tick 60 s or more after its request, whether or not a sync came.
  readonly digests = new Cell<ReadonlySet<string>>(new Set());

  readonly #deps: FlowDeps;
  // The writes that can still be undone or are waiting for their hold to settle, oldest first.
  #writes: TrackedWrite[] = [];
  // The writes whose items are `sending`, oldest first, each by itself.
  #onTheirWay: TrackedWrite[] = [];
  // The answers whose hold hera dropped while a newer write's Undo had the strip (`ended`; CC-236): over, with nothing said of them yet. Whether that
  // is to be said the item says, which comes after the hold's end with the answer's receipt (`itemsChanged`, `ofItsClose`): it is watched until then
  // (`itemsToWatch`).
  #droppedBehind: TrackedWrite[] = [];
  // The strip as it stands, and the write whose own line it shows, null while it shows an outcome or a refusal.
  #shown: Strip | null = null;
  #stripOwner: TrackedWrite | null = null;
  // The tap whose wait for the page's arrival the strip says, with its Undo (`#arrived`); null while the strip is any other line's, or empty.
  #stripArriving: Arriving | null = null;
  // What the strip reads once Positron text is purged, null for a strip whose
  // line names no title of a Positron item the device had fetched.
  #shownWithheld: string | null = null;
  // The items an answer of his to which did not go, hera's refusal or a call
  // she never had, and which he has neither opened nor answered since: the
  // marks name them, and the row each came back as says `Not sent`
  // (stream/row.ts). The strip's line of such an answer goes at his next
  // act, 600 ms on at the soonest, and a man answering fast acts before he
  // has read it; the row's own word stands until he opens the item
  // (`reopened`) or writes to it again (`begin`). Until the pairing ends
  // otherwise: an item that has left the list has no row to say it.
  readonly #returned = new Set<string>();
  // And of an item so marked, what its own screen is yet to say, or says
  // now: `Your earlier answer was not sent.` (lines.ts; the lead's ruling of
  // 2026-12-05). In one column his pass comes to the item with no row in
  // sight, and the row's word went with the opening: without the screen's
  // he cannot tell whether he answered it. The item stands here from the
  // moment its answer is known not to have gone until he writes to it again
  // (`begin`) or leaves the screen that said so (`leftNotSent`); an opening
  // takes nothing from it. Named in no mark: the screen's model reads it as
  // it comes to an item (`earlierNotSent`), and every change of it but his
  // leaving comes with a change of the marks.
  readonly #toSay = new Set<string>();
  // The lines that wait to say an answer did not go, in their order (`showNotSent`), and the one of them that stands in the strip now.
  #owed: NotSent[] = [];
  #standing: NotSent | null = null;
  // The line kept in the strip past its write's hold, and that write (`keepLine`); null while the strip holds none.
  #keptLine: { strip: Strip; write: TrackedWrite } | null = null;
  // The ends of holds that named no write of the flow's when they came, by
  // hold id, the newest last: with a short hold the stream can bring a
  // hold's end before the 202 that names it, to the write that waits for
  // that 202 or to the chat whose model then hands it over (`track`). Every
  // one is kept while a write waits for its 202 or a message of the outbox
  // is on its way, and the newest 32 otherwise (`keepEarlyEnd`).
  readonly #earlyEnds = new Map<string, Hold>();
  // The holds the flow has learned are its own, from a 202 or by taking one
  // for a write whose hold it did not know: a later write never takes one of
  // them for its own, as a lagging stream could have it do.
  readonly #ownHolds = new Set<string>();
  // The answers of this device's that settled on the receipt `sent`, a
  // steward's letter typed and not yet applied (C1.2), by answer id, each
  // with its item's id. Memory only, ids alone.
  readonly #awaitingSteward = new Map<string, string>();
  // What the outbox held when the flow last read it.
  #waiting: Waiting = NOTHING_WAITS;
  // The forms hera refused a whole answer to as a body she cannot read: each is answered a step at a time from then on (`answerForm`).
  readonly #stepwise = new Set<string>();
  // The items whose answer, queued at the tap, is on its way into the outbox.
  readonly #entering = new Set<string>();
  // The taps that wait for the page's arrival at hera (`#arrived`), in the order they were made.
  readonly #arrivals = new Set<Arriving>();
  // The flow's writes to the outbox, each after the one before.
  #outboxTail: Promise<void> = Promise.resolve();
  // The answers John undid, by answer id: none of them ever goes from the
  // outbox, should the store have kept its entry at the Undo. Memory only,
  // ids alone, for the pairing's life.
  readonly #undone = new Set<string>();
  // The host and the session of each item whose answer this flow put into
  // the outbox, as its tap's version named them, by item id: the scopes a
  // flush's refusal can name. Memory only, ids alone; of an entry an earlier
  // visit or another tab left, the flow knows neither.
  readonly #askers = new Map<string, { host: string; sessionId: string | null }>();
  // Until when no flush sends, after a refusal that asked the device to wait (`retry_after_s`); null for no wait.
  #retryNotBeforeMs: number | null = null;
  // The sheet drafts as they stand, by item id: `sheetDrafts` is set from them.
  readonly #drafts = new Map<string, SheetDraft>();
  // The message ids of Replies and held Chats hera has bound, as a 202 or an
  // item's answer showed: a draft under one of them goes again under a new
  // id (C3.1).
  readonly #bound = new Set<string>();
  // The message id of each item's Chat about this that hera has not bound,
  // with the digest it was written against, by item id: it keeps no draft,
  // but goes again under the same id while the item's digest is unchanged
  // (C3.3). Memory only: an id, never text.
  readonly #unsentChats = new Map<string, { messageId: string; digest: string }>();
  // Each Positron item's sheet draft that hera took on a call whose answer
  // was lost, by item id, out of the sheet and in memory only, until its
  // receipt is final: it comes back when hera refuses or drops it, since a
  // Positron item's text cannot be read back from its answer, and goes when
  // hera records it, and at the purge either way (C1.6).
  readonly #taken = new Map<string, SheetDraft>();
  // The answer ids whose text the flow has put back into a sheet, so that a
  // text John cleared after it came back does not come back again.
  readonly #restored = new Set<string>();
  // The looks into the store of drafts that are out, each under its item's
  // id and its form (`sheetDraft`). A draft kept or dropped for the item
  // meanwhile ends its looks, so that what the store held before never
  // replaces what John did since.
  readonly #looks = new Map<string, { itemId: string }>();
  // How many purges of Positron text the flow has made
  // (`forgetPositronDrafts`): the purge's epoch for what the flow itself
  // reads and sets across a wait (C1.6), as the session's text cache has one.
  #purges = 0;
  // The composer of each chat a screen has open, by chat id (`chatOpened`).
  readonly #composers = new Map<string, Composer>();
  // The texts kept for the composer a chat opens next, by chat id, oldest
  // first, in memory only (`takeTextsBack`), each with its message id and
  // with whether it is a Positron chat's. Those go at a purge of Positron
  // text (the plan's decision 8; J47), as they do at a reload; a personal
  // chat's stay.
  readonly #textsBack = new Map<string, KeptText[]>();
  // The ids of the outbox's messages whose POST is out, each until what came
  // back for it has been dealt with (`sendMessage`).
  readonly #messagesOut = new Set<string>();
  // Of those, the ids the cache's write took out of the outbox meanwhile,
  // their chat Positron's now: each is set aside until its call returns,
  // since only hera's answer says whether the message was sent (C3.4).
  readonly #turnedWhileOut = new Set<string>();
  // The ids of the outbox's messages hera took that the outbox no longer
  // held then, and that the flow had not been handed as removed: each is
  // dropped when it is handed over, never given back as not sent.
  readonly #heraTook = new Set<string>();
  // The holds of chat messages the flow tracked that hera applied, by id:
  // hera may drop one of them yet, when its applier finds that the message
  // may not go (C2.3), and the strip then says the drop's reason. An id
  // leaves when its drop is told. Memory only, ids alone.
  readonly #appliedMessageHolds = new Set<string>();
  // The messages past their 600 s that the flow left in the outbox, by id,
  // each with its chat: a send of it was tried, so no stored draft may take
  // it, or the store could not move it. Each waits for its chat's composer,
  // and the readings pass over it, so that no lock is asked for on its
  // account at every tick.
  readonly #leftWaiting = new Map<string, string>();
  // Whether a move of expired messages that a reading began is under way: one at a time.
  #movingExpired = false;
  // What is told once the change under way has been published: the cancels
  // of tracked holds, which are a chat's own code and may ask the flow for
  // more (`changing`).
  readonly #after: (() => void)[] = [];
  #closed = false;
  // What ends the flow's listening on the channel between the tabs.
  readonly #unhear: () => void;

  constructor(deps: FlowDeps) {
    this.#deps = deps;
    this.#unhear = deps.channel?.subscribe((message) => this.#heard(message)) ?? (() => undefined);
  }

  // Takes out of the outbox what is not this device's, as a window still on
  // a pairing that another window replaced may have left there, then reads
  // it: the items queued and those waiting for review, an earlier visit's
  // among them. A store that cannot be written is read all the same; what is
  // not this device's is never listed, so it is never sent either way.
  start(): Promise<void> {
    return this.#inOutbox(() => this.#deps.outbox.removeOthers(), () => undefined);
  }

  // The items whose snapshots the flow must be shown at each sync though no
  // write marks them as `sending`: each item with a sheet draft, so that a
  // sync showing that hera took its text, or that the item is a Positron item
  // now, reaches the draft; each Chat about this whose message id the flow
  // keeps unbound, so that a sync showing hera took one binds it; each
  // Positron item whose draft hera took on a lost call; each steward's
  // question whose answer of this device's is `sent` and not yet applied; and
  // each item whose answer waits in the outbox, or under the Queued strip, so
  // that the item's frame, which alone names a hold under its answer's id
  // (`holdsChanged`), reaches a lost answer that hera holds all the same, and
  // a sync showing that the item is a Positron item now reaches its entry;
  // and each chat with a message in a hold the flow tracks, so that a sync
  // showing that the chat is a Positron chat now reaches the hold, whose
  // line the next purge then words as the chat withheld (`track`); and each
  // item whose answer hera dropped with nothing said of it yet, which the
  // item decides (`#droppedBehind`).
  // Whoever feeds `itemsChanged` feeds their snapshots beside those of the
  // items in `sending`.
  get itemsToWatch(): ReadonlySet<string> {
    return new Set([...this.#drafts.keys(), ...this.#unsentChats.keys(), ...this.#taken.keys(), ...this.#awaitingSteward.values(),
      ...this.#waiting.answers.map((entry) => entry.target), ...this.#writes.flatMap((write) => (write.outboxId === null ? [] : write.marks)),
      ...this.#writes.flatMap((write) => (write.message === null ? [] : [write.target])), ...this.#droppedBehind.flatMap((write) => write.marks)]);
  }

  // Answers the version `shown` with the option `key`, and `condition` for a
  // steward's, under a new answer id unless `answerId` gives one.
  //
  // The device refuses, before anything is sent and in this order: a closed
  // flow, with no strip (`This device was revoked.`); an item that holds a
  // value this build does not know (`Answer in the pane.`, checked before
  // the item's risk is read, so that an unknown risk level is never taken for
  // routine); a risky or protected item from a swipe (C11.1's `risky_path`);
  // an item the device cannot act on, or has no document to digest (`Answer
  // in the pane.`); a condition hera would refuse, with the line that says
  // why (`conditionRefusal`); and an item whose answer waits in the outbox,
  // or that has a write on its way, with that answer's or that write's line
  // and no strip.
  //
  // A tap made while hera is not heard yet and the page is on its way to
  // her, as in a document's first moments, waits for the page's arrival
  // once the device has nothing against it, and is then judged anew, as
  // follows (`#arrived`).
  //
  // While hera cannot be reached, a routine answer to an item that is not
  // Positron's goes to the outbox, with the same version, and the strip reads
  // `Queued: sends when hera answers` with Undo for 2 s; any other is refused
  // with C11.1's `risky_outbox` line, and nothing is kept; and one the outbox
  // does not take because an answer to its item waits there is refused with
  // that answer's line (`queue`). Otherwise the strip reads `Answered {key}
  // \u00B7 {title} \u00B7 Undo` at once, the item is `sending`, and the answer
  // goes with `given_at` now, `hold_ms` and the digest of the version's
  // document.
  //
  // hera's refusal shows its `error.reason` for 2 s, and the item leaves
  // `sending`. A call that gets no answer goes to the outbox under the same
  // answer id and `given_at`, when the answer may wait there, so that a 202
  // lost on its way back is replayed, never doubled; any other is uncertain
  // until a sync settles it. A 2xx that cannot be read settles uncertain.
  // When John asked to undo it before a 202 that never came, it does not wait
  // in the outbox: hera may hold it, so the Undo waits for a sync.
  //
  // An answer of several options (`several`; CC-179, J202): the keys he checked, in the options' order, for a question that takes
  // several (item/several.ts). `key` is then those keys joined, by which every line here says the answer and its write is
  // carried, and the body names the keys themselves (`choices`). It is refused, with nothing sent, for a question that takes one
  // option, as an answer of one is for a question that takes several; with no key, or one that is no enabled option of the
  // version; and while hera is out of reach, since such an answer does not wait in the outbox.
  async answer(shown: Shown<Item>, key: string, condition: string | null, path: AnswerPath, answerId?: string, several?: readonly string[]): Promise<FlowResult> {
    const taken = await this.#tapOf<Tap>(shown, { key, several: several ?? null, line: L.sending(key), named: namedOf(shown.item, key, several ?? null) },
      (version) => this.#tap(version, key, condition, path, answerId, true, several), (version) => this.#tap(version, key, condition, path, answerId, false, several));
    const tap = taken.tap;
    if (tap.type === "done") return tap.result;
    if (tap.type === "entering") return tap.entered;
    const { write, covered, parts } = tap;
    shown = taken.shown;
    const item = shown.item;

    let digest: string;
    try {
      digest = await digestOf(covered);
    } catch {
      return this.#changing(() => this.#unsent(write, NOT_BUILT));
    }
    const send = (signal?: AbortSignal): Promise<CallResult<HoldAccepted>> => this.call(() => answerCall(item.id, answerBody(parts, digest), parts.answer_id), signal);
    const reply = await this.#again(write, item, await send(), send);
    switch (reply.type) {
      case "accepted": {
        const undoNow = this.#changing(() => this.#accept(write, reply.value));
        if (undoNow) await this.#cancel(write);
        return { type: "held", holdId: reply.value.hold_id };
      }
      case "refused": {
        const line = reply.refusal.error.reason;
        const result = this.#changing(() => {
          this.#end(write);
          // The strip said the answer was on its way, and the screen went on from its item at the press: that it did not go is said plainly,
          // and its row says so when it is back.
          if (!write.undoRequested) this.#showNotSent(write, (said, title) => L.answerNotSent(said, title, line), true);
          return refused(line);
        });
        this.#tellIfChanged(reply, item.id);
        return result;
      }
      case "unreadable":
        return this.#changing(() => this.#unreadable(write));
      case "lost":
        if (write.undoRequested) return this.#changing(() => this.#awaitSync(write, OFFLINE_LINE, "neutral"));
        return this.#lost(write, shown, parts);
      case "unsent":
        return this.#changing(() => this.#unsent(write, reply));
      case "dropped":
        return this.#changing(() => {
          this.#end(write);
          return refused(L.deviceRevoked);
        });
    }
  }

  // One more try of an answer's call, where one more can make the press the
  // answer (the lead's ruling of 2026-12-05): what the first try came to,
  // `first`, or what the second came to. The second goes under the same
  // answer id and `given_at`, `outbox` false, signed anew: hera takes it
  // where she never had the first, and replays the first's 202 where she
  // had it and its reply was lost, acting once either way and counting one
  // answer (C3.1, CC-18; the gateway's `_answer`, `_replay` and
  // `held_to_its_first_record`, which lets a write refused before go on
  // under its id). Once, and never where John asked to undo the answer
  // meanwhile, or a sync has settled it.
  //
  // - A call that got no reply, of an answer that may not wait in the
  //   outbox: at once, where the first try ended within RESEND_WITHIN_MS of
  //   the press, and given up after RESEND_TRY_MS. A connection that the
  //   proxy had just closed takes no POST and the browser sends none again
  //   by itself; the next one goes on a connection of its own. An answer
  //   that may wait goes to the outbox instead, as before (`lost`).
  // - hera's 429 that names a wait of RESEND_WAIT_MOST_S or less, as her
  //   door's rate does: after that wait. Any other refusal is said at once:
  //   a signature the clock put out of its minute, a replayed nonce and a
  //   bad signature are not mended by a second try.
  //
  // Meanwhile the strip says which, in the hold's form and with its Undo
  // (`answerSendingAgain`, `answerWaitingToSend`), and the write's own line
  // is back in it before the reply is read.
  async #again(write: TrackedWrite, item: Item, first: CallResult<HoldAccepted>, send: (signal?: AbortSignal) => Promise<CallResult<HoldAccepted>>,
    waits: boolean = mayWait(item)): Promise<CallResult<HoldAccepted>> {
    const sleep = this.#deps.sleep;
    const mayGo = (): boolean => !this.#closed && !write.undoRequested && this.#isTracked(write);
    if (!mayGo()) return first;
    let second: Promise<CallResult<HoldAccepted>>;
    if (first.type === "lost") {
      if (waits || write.requestedAtMs === null || this.#deps.now() - write.requestedAtMs > RESEND_WITHIN_MS) return first;
      this.#changing(() => this.#sayOfItsWay(write, L.answerSendingAgain));
      const given = new AbortController();
      let over = false;
      if (sleep !== undefined) void sleep(RESEND_TRY_MS).then(() => { if (!over) given.abort(); }, () => undefined);
      second = send(given.signal).finally(() => { over = true; });
    } else if (first.type === "refused" && first.status === TOO_MANY_REQUESTS && sleep !== undefined) {
      const waitS = first.refusal.error.retry_after_s;
      if (waitS === null || waitS <= 0 || waitS > RESEND_WAIT_MOST_S) return first;
      this.#changing(() => this.#sayOfItsWay(write, L.answerWaitingToSend));
      await sleep(waitS * 1000);
      // He undid it meanwhile: hera never had it, and the refusal ends it with nothing said (`answer`).
      if (!mayGo()) return first;
      second = send();
    } else {
      return first;
    }
    const reply = await second;
    this.#changing(() => this.#sayItsOwnLine(write));
    return reply;
  }

  // While `write`, an answer, is tried once more: the strip, where it is the write's own and offers its Undo, says so in `compose`'s words of the
  // option and the title its line names; and its own line again (`sayItsOwnLine`).
  #sayOfItsWay(write: TrackedWrite, compose: (said: string, title: string) => string): void {
    const shown = this.#shown, named = write.named;
    if (this.#stripOwner !== write || shown === null || !shown.undoable || named === null) return;
    this.#show({ ...shown, text: compose(named.said, named.title) }, write, named.withheld === null ? null : compose(named.withheld.said, named.withheld.title));
  }

  #sayItsOwnLine(write: TrackedWrite): void {
    const shown = this.#shown;
    if (this.#stripOwner === write && shown !== null && shown.undoable && shown.text !== write.line) this.#show({ ...shown, text: write.line }, write);
  }

  // A form answered whole (C8.30; J221)

  // Answers every question of the form that the version `shown` is, from the
  // step it stands at to its last, in one write (J221, the owner's choice of
  // 2026-12-14: "one Submit sends them all in the background while you go on
  // to the next item, with one Undo for the whole form"): `answers`, one for
  // each of those questions in order, by `path`, `screen` for his press on
  // Submit and `keyboard` for Return. One answer's id, one hold and one Undo;
  // hera types the answers into the session's dialog once the hold is due,
  // a question at a time, and says how far she has come (`progressed`).
  //
  // The write is bound twice: to the display digest of the version, as every
  // answer is, and to the form's own digest, of every question and option he
  // saw (`formDigestDocument`), with the step the answers begin at (`from`).
  //
  // The device refuses, before anything is sent and in an answer's order
  // (`answer`): a closed flow; an item that holds a value this build does not
  // know, or that the device cannot act on (`Answer in the pane.`); an item
  // that is no form answered whole, or answers that are not one for each
  // question from its step, each fitting its question (`fits`), with the
  // line that the questions changed; an item whose answer waits in the
  // outbox or that has a write on its way, with that write's line and no
  // strip. A tap made while the page is on its way to hera waits for its
  // arrival, as an answer's does. And while hera cannot be reached it is
  // refused with C11.1's `risky_outbox` line, whatever the form's risk:
  // such a write never waits in the outbox, whose entry holds one option's
  // key.
  //
  // Otherwise the strip reads `Submitting answers \u00B7 {title} \u00B7 Undo` at
  // once, the device's own line, which stands through the hold, and the item
  // is `sending` under `Sending answers`. hera's refusal ends the write, and
  // the strip says that the answers were not sent and why; the result says
  // her code, and the question her refusal names where it is of one answer.
  // A refusal as `malformed` that names no question is a gateway that does
  // not take the write, as after a rollback (A4): the item is answered a
  // step at a time from then on (`marks.stepwise`). A call that got no
  // reply is tried once more under the same id, as an answer that may not
  // wait is (`again`), and is then uncertain until a sync settles it.
  async answerForm(shown: Shown<Item>, answers: Submission, path: "screen" | "keyboard", answerId?: string): Promise<FlowResult> {
    const { tap, shown: version } = await this.#tapOf<FormTap>(shown, { key: L.formAnswers, several: null, line: L.sending(L.formAnswers), named: namedForm(shown.item) },
      (of) => this.#formTap(of, answers, path, answerId, true), (of) => this.#formTap(of, answers, path, answerId, false));
    if (tap.type === "done") return tap.result;
    const { write, covered, form, parts } = tap, item = version.item;

    let digest: string, formDigest: string;
    try {
      [digest, formDigest] = await Promise.all([digestOf(covered), digestOf(form)]);
    } catch {
      return this.#changing(() => this.#unsent(write, NOT_BUILT));
    }
    const send = (signal?: AbortSignal): Promise<CallResult<HoldAccepted>> =>
      this.call(() => answerCall(item.id, formAnswerBody(parts, digest, formDigest), parts.answer_id), signal);
    const reply = await this.#again(write, item, await send(), send, false);
    switch (reply.type) {
      case "accepted": {
        const undoNow = this.#changing(() => this.#accept(write, reply.value));
        if (undoNow) await this.#cancel(write);
        return { type: "held", holdId: reply.value.hold_id };
      }
      case "refused": {
        const line = reply.refusal.error.reason, code = reply.refusal.error.code, question = questionNamed(reply.refusal);
        const result = this.#changing((): FlowResult => {
          this.#end(write);
          // hera does not take the write at all: the form is answered a step at a time from here on.
          if (!isBridged(item) && isHerasOwn(reply.refusal) && code === "malformed" && question === null) this.#stepwise.add(item.id);
          if (!write.undoRequested) this.#showNotSent(write, (name, title) => L.answerNotSent(name, title, line), true);
          return { type: "refused", line, ...(isHerasOwn(reply.refusal) ? { code } : {}), ...(question === null ? {} : { question }) };
        });
        this.#tellIfChanged(reply, item.id);
        return result;
      }
      case "unreadable":
        return this.#changing(() => this.#unreadable(write));
      case "lost":
        if (write.undoRequested) return this.#changing(() => this.#awaitSync(write, OFFLINE_LINE, "neutral"));
        return this.#changing(() => this.#lostUncertain(write));
      case "unsent":
        return this.#changing(() => this.#unsent(write, reply));
      case "dropped":
        return this.#changing(() => {
          this.#end(write);
          return refused(L.deviceRevoked);
        });
    }
  }

  // The tap of a form's Submit, up to its line on the strip: `answerForm` says in which order.
  #formTap(shown: Shown<Item>, answers: Submission, path: "screen" | "keyboard", answerId: string | undefined, wait: false): FormTap;
  #formTap(shown: Shown<Item>, answers: Submission, path: "screen" | "keyboard", answerId: string | undefined, wait: true): FormTap | Waits;
  #formTap(shown: Shown<Item>, answers: Submission, path: "screen" | "keyboard", answerId: string | undefined, wait: boolean): FormTap | Waits {
    const item = shown.item;
    const done = (result: FlowResult): FormTap => ({ type: "done", result });
    if (this.#closed) return done(refused(L.deviceRevoked));
    if (hasUnknownValues(item)) return done(this.#refuse(L.answerInThePane, item.id));
    const covered = deviceCanAct(item) ? digestDocument(item) : null;
    if (covered === null) return done(this.#refuse(L.answerInThePane, item.id));
    const form = item.direct ?? formDigestDocument(item), from = item.form?.step ?? 0;
    if (form === null) return done(this.#refuse(L.formChanged, item.id));
    // Of a series of Pi's question bridge, his answers are the bridge's own write, as its editor's are (CC-246).
    const plain = "direct" in answers ? [] : answers, given: DialogAnswer[] = [];
    const direct = "direct" in answers ? answers.direct : item.direct === undefined ? null : directForm(item.direct, plain);
    if (direct !== null) {
      if (!item.direct || direct.opening !== item.direct.opening || !fitsDirect(item.direct, direct.answers)) return done(this.#refuse(L.formChanged, item.id));
    } else {
      const asked = wholeQuestions(item)?.slice(from - 1) ?? [];
      asked.forEach((question, at) => { const answer = plain[at]; if (answer !== undefined && fits(question, answer)) given.push(answer); });
      if (asked.length === 0 || plain.length !== asked.length || given.length !== asked.length) return done(this.#refuse(L.formChanged, item.id));
    }
    const waits = this.#queuedLine(item.id);
    if (waits !== null) return done(refused(waits));
    const first = this.#onTheirWay.find((write) => write.marks.includes(item.id)) ?? this.#arrivingAt(item.id);
    if (first !== undefined) return done(refused(first.line));
    const until = wait ? this.#arriving() : null;
    if (until !== null) return { type: "waits", until };
    // Such a write never waits in the outbox, whose entry holds one option's key: it is his to give when hera is heard.
    if (this.#deps.offline()) return done(this.#refuse(L.riskyOutbox, item.id));

    const parts: FormParts = { answer_id: answerId ?? this.#newId(), given_at: formatWireTime(this.#deps.now()),
      hold_ms: item.direct ? Math.max(3000, this.#deps.holdMs()) : this.#deps.holdMs(), path, from,
      ...(direct === null ? {} : { direct: structuredClone(direct) }), answers: given.map((answer) => ("choices" in answer ? { choices: [...answer.choices] } : answer)) };
    if (parts.direct && directBytes(parts.direct, parts.hold_ms) > DIRECT_BODY_MAX)
      return done(this.#refuse(L.direct.size(directBytes(parts.direct, parts.hold_ms)), item.id));
    const line = (of: Item): string => L.submittingAnswers(stripTitle(of));
    const write = new TrackedWrite([item.id], parts.answer_id, L.formAnswers, item.id);
    // The device's line stands through the hold: it is hera's own for this write, with the title as the strip says it.
    write.ownLine = true;
    write.withheldLine = withheldLineOf(item, line);
    write.named = namedForm(item);
    this.#begin(write, line(item));
    return { type: "begun", write, covered, form, parts };
  }

  // Reply and held Chat (C3.3, "A Reply's and a held Chat's text in the app"; S9.5)

  // Sends John's `text` as a Reply to the version `shown`, which the router
  // types into the question's free-text row once its hold is due (C3.3). A
  // Reply never waits in the outbox, whatever the item's risk.
  //
  // The device refuses, before anything is sent and in this order: a closed
  // flow (`This device was revoked.`); an item that holds a value this build
  // does not know (`Answer in the pane.`); an item whose Reply is not enabled
  // via `router-text` or `native-text`, with the escape's `reason` when hera disabled it with
  // one, else where the item is answered, so that a steward's letter, whose
  // condition travels on the answer call, never goes by this one; an item
  // the device cannot act on or digest (`Answer in the pane.`); a text
  // `replyRefusalOn` refuses, a typed answer into a session's own question
  // by its own limit of 500 (C8.19), his own words on a poll of suggested
  // replies as a chat's message (CC-239), any other by a Reply's 2,000; an item whose answer waits in the outbox, or that
  // has a write on its way, with that write's line; and, while hera cannot
  // be reached, `Not sent \u00B7 Send`. Every refusal but the first keeps the
  // text in `sheetDrafts` with its line, and none shows on the strip: the
  // line is the sheet's.
  //
  // Otherwise the strip reads `Replied \u00B7 {title} \u00B7 Undo` at once and the
  // item is `sending`. The Reply goes under the kept draft's message id while
  // that draft's digest is this version's, its text is the one sent and hera
  // has bound no 202 to it, else under a new one. Its write is an answer to
  // the flow's machinery under that id, and carries the draft, which leaves
  // `sheetDrafts` and the store at the 202. hera's refusal keeps the draft
  // under the same id with its `error.reason`, since a refusal binds
  // nothing; a call that gets no answer keeps it with `Not sent \u00B7 Send` and
  // ends, so that John sends it again under the same id and hera replays one
  // it took; and when John asked to undo it meanwhile, its Undo waits for a
  // sync, as an answer's does. A 2xx that cannot be read settles uncertain
  // and drops the draft, as a 202 does. An Undo, a dropped hold and a receipt
  // `refused` put the text back as an unsent draft under a new id;
  // `unconfirmed`, `uncertain` and `recorded` do not, since the text may have
  // been entered. A 202 whose hold was dropped as it came, as by an Undo
  // John asked for during the call, and hera's replay whose receipt is
  // final, are not held: refused, with `Not sent \u00B7 Send`, the drop's reason
  // or the receipt's text, where the text is back in the sheet; and for a
  // replay whose final receipt does not put it back, uncertain with the
  // receipt's text, on which the sheet closes without saying the Reply was
  // placed.
  //
  // A purge of Positron text that comes while the tap waits for its digest
  // finds no draft of this Reply to forget. Where the text is a Positron
  // item's, the Reply then goes under its message id and carries no draft,
  // and none is set: a lost call, a refusal or an Undo puts nothing back, as
  // after a purge that came once the call was out (C1.6).
  async reply(shown: Shown<Item>, text: string): Promise<FlowResult> {
    const item = shown.item;
    const kept = { text, form: "reply" } as const;
    const escape = replyAction(item) === "textSheet" ? null : notCarried(item, item.escapes.reply);
    const tap = await this.#dialogArrived({ item, op: "reply", kept, escape, line: (of) => L.replied(shownTitle(of)), unfit: replyRefusalOn(item, text) });
    if (tap.type === "done") return tap.result;
    const { write, covered, holdMs } = tap;
    const digest = await this.#digest(covered);
    if (this.#closed) return refused(L.deviceRevoked);
    if (digest === null) return this.#changing(() => this.#undigested(write, item, kept));
    const going = this.#sendingDraft(text, item, "reply", digest);
    const draft = this.#changing(() => this.#carry(write, going));
    const body = replyBody({ message_id: going.messageId, text, hold_ms: holdMs }, digest);
    return (await this.#sendDialog(write, going.messageId, () => replyCall(item.id, body, going.messageId), draft)).result;
  }

  // Places a held Chat on the version `shown` (C3.3): Chat about this, via
  // `router-chat`, with `text` null, which the router chooses once its hold
  // is due; or No, then chat, via `no-then-chat`, with John's `text`, which
  // says what the agent should do differently, after the dialog's No.
  // Neither ever waits in the outbox, whatever the item's risk, and neither
  // has a swipe path.
  //
  // The device refuses as a Reply is refused (`reply`), in the same order,
  // but for the escape: an item whose Chat is not enabled via `router-chat`
  // or `no-then-chat`, or a `text` that does not fit its via, a text for
  // `router-chat`, is refused with the escape's `reason` when hera disabled
  // it with one, else where the item is answered; and only a No, then chat's
  // text is judged by `replyRefusal`. A text given is kept in `sheetDrafts`,
  // of the form `noThenChat`, as a Reply's is, on every refusal but a closed
  // flow's, whatever the item's via now is, and goes under the same message
  // id while it is unbound. Chat about this keeps no draft, but keeps its
  // message id for the item, and goes again under it while the item's digest
  // is unchanged and no 202 has bound it, so that hera replays one it took.
  //
  // Otherwise the strip reads `Chat \u00B7 {title} \u00B7 Undo` or `No, then chat
  // \u00B7 {title} \u00B7 Undo` at once, and the write, of op `chat`, is held,
  // undone, tracked and settled as a Reply's: its 202 gives `chatId`, the
  // session's chat, unless it is not held, as a Reply's may not be, when it
  // names none. hera's refusal shows its `error.reason`, and for 422
  // `confirm_command` asks first (`asksCommand`), its text and message id
  // kept, so that the Yes goes again as a command under the same id, the
  // strip reading `Not sent \u00B7 Send` meanwhile, never the question. A call
  // that gets no answer is refused with `Not sent \u00B7 Send`, unless John
  // asked to undo it meanwhile, when its Undo waits for a sync. `as_command`
  // is true only for a No, then chat's text that a session's composer would
  // take as a command (`looksLikeCommand`), and only when `asCommand` says
  // John confirmed it.
  async heldChat(shown: Shown<Item>, text: string | null, asCommand: boolean): Promise<HeldChat> {
    const item = shown.item;
    const noThenChat = item.escapes.chat?.via === "no-then-chat";
    const action = chatAction(item), carried = action === "heldChat" || action === "noThenChatSheet";
    const escape = carried ? (!noThenChat && text !== null ? atTheTerminal(item) : null) : notCarried(item, item.escapes.chat);
    const kept = text === null ? null : { text, form: "noThenChat" } as const;
    const line = (of: Item): string => (noThenChat ? L.noThenChatHeld(shownTitle(of)) : L.chatHeld(shownTitle(of)));
    const notHeld = (result: FlowResult): HeldChat => ({ result, chatId: null, asksCommand: false });
    const tap = await this.#dialogArrived({ item, op: "chat", kept, escape, line, unfit: noThenChat ? replyRefusal(text ?? "") : null });
    if (tap.type === "done") return notHeld(tap.result);
    const { write, covered, holdMs } = tap;
    const digest = await this.#digest(covered);
    if (this.#closed) return notHeld(refused(L.deviceRevoked));
    if (digest === null) return notHeld(this.#changing(() => this.#undigested(write, item, kept)));
    const going = noThenChat ? this.#sendingDraft(text ?? "", item, "noThenChat", digest) : null;
    const draft = going === null ? null : this.#changing(() => this.#carry(write, going));
    const messageId = going?.messageId ?? this.#unsentChatId(item.id, digest);
    write.answerId = messageId;
    const command = noThenChat && asCommand && text !== null && looksLikeCommand(text);
    const body = heldChatBody({ message_id: messageId, text: noThenChat ? text : null, as_command: command, hold_ms: holdMs }, digest);
    const outcome = await this.#sendDialog(write, messageId, () => heldChatCall(item.id, body, messageId), draft);
    return { result: outcome.result, chatId: outcome.accepted?.chat_id ?? null, asksCommand: outcome.code === "confirm_command" };
  }

  // Opens the chat that `item`'s Chat names where it types nothing (C3.3):
  // via `conductor` or `discussion`, and a chat's own. Nothing is typed, so
  // nothing is held: there is no hold, no Undo, no strip and no mark, and the
  // line of a refusal is the screen's that asked. An item whose Chat is not
  // such a one is refused before anything is sent, with the escape's `reason`
  // when hera disabled it with one, else where the item is answered. hera's
  // refusal is its `error.reason`, as it stands; a call that gets no answer,
  // or one that cannot be read, is `Offline`.
  async openChat(item: Item): Promise<OpenedChat> {
    if (this.#closed) return refused(L.deviceRevoked);
    const action = chatAction(item);
    if (action !== "openChat" && action !== "ownChat") return refused(notCarried(item, item.escapes.chat));
    const reply = await this.call(() => openChatCall(item.id));
    switch (reply.type) {
      case "accepted":
        return { type: "opened", chatId: reply.value.chat_id };
      case "refused":
        return refused(reply.refusal.error.reason);
      case "unreadable":
      case "lost":
        return refused(OFFLINE_LINE);
      case "unsent":
        return refused(unsentLine(reply, L.answerInThePane));
      case "dropped":
        return refused(L.deviceRevoked);
    }
  }

  // An act of the notice of an answer that was not delivered (C8.21; J90):
  // `redeliver`, Try again, has hera keep the same answer and try it anew;
  // `reanswer`, Answer differently, opens the question again. Each is John's
  // own press on the notice, and types nothing by itself: nothing is held,
  // so there is no hold, no Undo, no strip and no mark, and the line of a
  // refusal is the screen's that asked, as an opened chat's is. An item
  // that is no such notice is refused before anything is sent. hera's
  // refusal is its `error.reason`, as it stands: `item_changed` where the
  // question is undelivered no more, `not_found` for a notice that has gone;
  // a call that gets no answer, or one that cannot be read, is `Offline`.
  async redeliver(notice: Item, act: "redeliver" | "reanswer"): Promise<Redelivery> {
    if (this.#closed) return refused(L.deviceRevoked);
    if (notice.kind !== "notice" || notice.notice_action !== "undelivered" || hasUnknownValues(notice)) return refused(L.answerInThePane);
    const reply = await this.call(() => redeliverCall(notice.id, act));
    switch (reply.type) {
      case "accepted":
        return { type: "done", itemId: reply.value.item_id, state: reply.value.state };
      case "refused":
        return refused(reply.refusal.error.reason);
      case "unreadable":
      case "lost":
        return refused(OFFLINE_LINE);
      case "unsent":
        return refused(unsentLine(reply, L.answerInThePane));
      case "dropped":
        return refused(L.deviceRevoked);
    }
  }

  // The text John left unsent in `item`'s sheet of `form`, null for none
  // (C3.3, S9.5): the draft the flow keeps.
  //
  // For an item it keeps none for, that is not a Positron item and that no
  // write marks, the flow looks for a text left by an earlier visit, and
  // gives null meanwhile: the draft is in `sheetDrafts` once the look has
  // ended, kept from then on as any draft, under a new message id. That is
  // the text of this device's answer of the form's path (`text` for a Reply,
  // `chat` for a No, then chat) whose receipt says hera refused, dropped or
  // cancelled it, once for an answer id, with the receipt's `text` as its
  // line; or the words of the answer of a question that came back, its
  // answer not delivered (`#undelivered`; CC-167), once for an answer id and
  // with no line; or the store's draft of an item whose sheet is of `form`
  // and that holds no answer, one whose receipt puts the text back, or one
  // that came back. Where both are there, the store's text is preferred, as
  // John's latest.
  sheetDraft(item: Item, form: SheetForm): SheetDraft | null {
    const kept = this.#drafts.get(item.id);
    if (kept !== undefined) return kept.form === form ? kept : null;
    if (!this.#closed && !item.positron && !this.#isMarked(item.id)) void this.#look(item, form);
    return null;
  }

  // Keeps `text` as John types it into `item`'s sheet of `form`. A text that
  // differs from the kept draft's goes under a new message id, since the
  // kept one stands for the text it was written with: hera may have bound it
  // to that text on a call whose answer was lost. An empty `text` drops the
  // draft and the store's copy. A personal item's text is mirrored to the
  // store of drafts; a Positron item's never is.
  keepTyping(text: string, item: Item, form: SheetForm): void {
    if (this.#closed) return;
    this.#changing(() => {
      if (text === "") {
        this.#dropDraft(item.id);
        return;
      }
      const kept = this.#drafts.get(item.id);
      if (kept !== undefined && kept.form === form && kept.text === text) return;
      const from = kept !== undefined && kept.form === form ? kept : this.#newDraft(text, item, form);
      this.#setDraft({ ...from, text, messageId: from.text === text ? from.messageId : this.#newId(), positron: from.positron || item.positron }, item.id);
    });
  }

  // The Reply's words kept for the item `from` become `to`'s (item/carried.ts, which says when): under a new
  // message id and against no digest, since they have been sent to `to` in no version, with the line they came back
  // with; `from` keeps none, in memory or in the store. It says whether it did: not while a write marks either
  // item, where `to` has a draft already, or for a Positron item's words, which are moved nowhere.
  adoptDraft(from: string, to: Item): boolean {
    if (this.#closed) return false;
    return this.#changing(() => {
      const draft = this.#drafts.get(from);
      if (draft === undefined || draft.form !== "reply" || draft.positron || to.positron || this.#drafts.has(to.id) || this.#isMarked(from) || this.#isMarked(to.id)) return false;
      this.#dropDraft(from);
      this.#setDraft({ ...draft, messageId: this.#newId(), digest: "", positron: false }, to.id);
      return true;
    });
  }

  // Clears the line under the field of `itemId`'s sheet, keeping its text and
  // its message id: the line repeats a question the sheet asks by itself,
  // `Send as a command?`, and would stay under the field however John closed
  // it. An item with no draft is left as it is.
  clearSheetLine(itemId: string): void {
    this.#changing(() => {
      const draft = this.#drafts.get(itemId);
      if (draft !== undefined && draft.line !== null) this.#setDraft({ ...draft, line: null }, itemId);
    });
  }

  // The purge of Positron text (C1.6): every Positron item's draft goes, the
  // draft hera took of one on a lost call, and the text a write on a Positron
  // item carries, so that an Undo or a refused receipt after it puts no
  // Positron text back. It is counted, so that what a tap begun before it
  // sets after it is not kept either: the draft of an item its read finds
  // Positron (`readItemAgain`) and the draft its call would carry (`carry`).
  //
  // Of a chat's messages (John's J40 of 2026-11-18, his J47 of 2026-11-22
  // and the plan's decision 8). The words in an open composer are the
  // composer's, and a purge leaves them there. A message on its way is left
  // to its own end: the hold of a message still puts its text back on an
  // Undo (`track`), and a message of the outbox whose chat turned while its
  // call was out is given back as before (`sendMessage`). But what the flow
  // itself keeps of a Positron chat for the composer the chat opens next
  // (`takeTextsBack`) goes: it is memory of the page alone, lost at a hidden
  // page as at a reload. A personal chat's text, kept only because the store refused its
  // write, stays. `turned` is what the cache's writes took out of the outbox
  // for chats that turned Positron and no change has handed the flow yet,
  // which the session hands in with its purge: each is taken as at any
  // hand-over (`setAsideTurned`), and those no call is out for go with the
  // purge, kept for no composer and said on no strip. What a purge takes of
  // a chat besides is hera's text: the title in the flow's lines
  // (`withholdPositronTitles`).
  forgetPositronDrafts(turned: readonly OutboxEntry[] = []): void {
    this.#changing(() => {
      this.#purges += 1;
      for (const write of [...this.#writes, ...this.#onTheirWay]) if (write.sheet?.positron === true) write.sheet = null;
      for (const [itemId, draft] of [...this.#drafts]) if (draft.positron) this.#drafts.delete(itemId);
      this.#taken.clear();
      if (!this.#closed) for (const chatId of this.#setAsideTurned(turned).keys()) this.#turnPositron(chatId);
      for (const [chatId, kept] of [...this.#textsBack]) {
        const personal = kept.filter((one) => !one.positron);
        if (personal.length === 0) this.#textsBack.delete(chatId);
        else if (personal.length !== kept.length) this.#textsBack.set(chatId, personal);
      }
    });
  }

  // The purge of Positron text, for the flow's own lines (C1.6): each line
  // the device composed with the title of a Positron item whose text it held
  // reads from now on as the line of that item withheld, `Positron item` in
  // the title's place, or no title in a Reply's and a held Chat's (C11.0).
  // That is the line a second answer to the item is refused with, the bar's
  // line of the write on its way, and the strip's text where the strip shows
  // such a line; the strip keeps its Undo and its time. A line withheld stays
  // so, whatever hera's 202 reads after it.
  withholdPositronTitles(): void {
    this.#changing(() => {
      for (const write of new Set([...this.#writes, ...this.#onTheirWay, ...this.#droppedBehind])) {
        if (write.withheldLine !== null) write.line = write.withheldLine;
        if (write.named !== null && write.named.withheld !== null) write.named = { ...write.named.withheld, withheld: null };
      }
      const withheld = (owed: NotSent): NotSent => (owed.named.withheld === null ? owed : { ...owed, named: { ...owed.named.withheld, withheld: null } });
      this.#owed = this.#owed.map(withheld);
      if (this.#standing !== null) this.#standing = withheld(this.#standing);
      if (this.#shown !== null && this.#shownWithheld !== null) this.#shown = { ...this.#shown, text: this.#shownWithheld };
    });
  }

  // A chat's part (the design, 7.5, 7.7 point 4; C2.3, C3.4, C1.6)

  // Whether the pairing has ended (`close`).
  get closed(): boolean {
    return this.#closed;
  }

  // The hold a write takes now, in milliseconds: the setting's, read at the
  // tap, for a chat's own writes.
  holdMs(): number {
    return this.#deps.holdMs();
  }

  // Tracks the hold of a write the flow did not send: `accepted`, hera's 202
  // for a message to `chat` or for its Send again, once a chat's model has
  // it in hand. The strip reads `Message to {title} \u00B7 Undo` until the
  // hold's `due_at`, the flow's `undo` reaches it, and `holdsChanged` settles
  // it, as for a write of the flow's own; the hold is the flow's from the
  // 202 on, and is never taken from a hold's frame. An end of the hold that
  // the stream brought before the 202 was handed here, as it does of a hold
  // of 0 s, settles it at once, as it would have after: a hold that has
  // applied offers no Undo and shows nothing (`keepEarlyEnd`). `onCancel`
  // runs once, when the hold ends cancelled on John's Undo: by hera's answer
  // to the DELETE, its 404 among them, which says hera holds nothing of it,
  // or by the hold's end, whichever comes first. A hold hera drops calls nothing,
  // before it applied or after: the strip shows the drop's reason for 2 s,
  // and the message stays in its chat as its delivery says (C2.3). A replay
  // whose hold hera keeps no longer (`due_at` null) is over: there is
  // nothing to undo, and the line shows for 2 s. What `onCancel` throws is
  // handed to `onFault`.
  //
  // The line names the chat's title as an item's does, and reads as the
  // chat withheld once Positron text is purged: the title is hera's text.
  // The message's text is John's own, and a purge leaves the hold as it is,
  // `onCancel` with it (`forgetPositronDrafts`). The chat is a Positron chat
  // by `chat` as handed here, or by a sync that shows it so while the hold
  // is tracked (`itemsToWatch`).
  track(accepted: HoldAccepted, chat: Item, onCancel: () => void): void {
    const line = (of: Item): string => L.messageTo(stripTitle(of));
    this.#trackMessage(accepted, line(chat), withheldLineOf(chat, line), chat.positron, onCancel, true);
  }

  // A message of John's to `chat` did not go, as `why` says, once he had left
  // the chat, whose composer and its line would have told him (chat/model.ts,
  // `stays`; CC-236). It is said as an answer that did not go is
  // (`showNotSent`): in the danger's tone, naming the chat, for no set time,
  // behind a newer write's live Undo, with the control that opens the chat,
  // where his words are. The line names no word of the message, and reads as
  // the chat withheld once Positron text is purged. `back` is the message's
  // text under its id where no composer of the chat is open to take it and no
  // store may, a Positron chat's: it is kept for the one that opens next
  // (`takeTextsBack`). Nothing is said or kept of a flow that is closed.
  messageNotSent(chat: Item, why: string, back: TextBack | null): void {
    if (this.#closed) return;
    if (back !== null) this.#keepFor(chat.id, back, true);
    this.#changing(() => {
      this.#letGoNotSent(chat.id);
      this.#owed.push({ target: chat.id, named: namedAs(L.chatMessage, chat), compose: (said, title) => L.answerNotSent(said, title, why) });
      this.#showOwed();
    });
  }

  // What one press sends several sessions, Resume all's Resume (John's J266
  // of 2026-12-22), did not go to one, as `why` says, or to several for that
  // one reason. It is said as a message that did not go is
  // (`messageNotSent`), but with no control: no chat of his was opened for
  // it, and the goal stands in the Fleet with its Resume. `said` names what
  // was sent, and `to` whom: the session's title, or how many they are,
  // under the id by which a later word of the same takes the line's place.
  // A Positron session's title reads withheld once Positron text is purged.
  pressNotSent(said: string, to: { id: string; title: string; positron: boolean }, why: string): void {
    if (this.#closed) return;
    const named: Named = { said, title: to.title, withheld: to.positron ? { said, title: L.positronItem } : null };
    this.#changing(() => this.#showStopped(to.id, (sent, title) => L.answerNotSent(sent, title, why), named));
  }

  // A screen has the chat `chatId` open: `takeBack` is its composer, which
  // takes every text of the chat that comes back from now on, and the
  // function returned ends that. A text is handed over with the line that
  // goes under it and with the message id it waited in the outbox under,
  // null for a text that comes back from a hold undone. What `takeBack`
  // throws is handed to `onFault`, and the text counts as handed over.
  //
  // A message past its 600 s that the flow left in the outbox for want of
  // this composer goes back to it now (`moveExpiredMessages`). What the flow
  // kept for the chat while none was open is the chat's to ask for
  // (`takeTextsBack`). A closed flow takes no composer.
  //
  // `undoneElsewhere`, where the composer gives one, is told of each message
  // of the chat that another window of the browser says John undid there,
  // with the words where that window sent them (`heard`). What it throws is
  // handed to `onFault`.
  chatOpened(chatId: string, takeBack: TakeBack, undoneElsewhere: UndoneElsewhere | null = null): () => void {
    if (this.#closed) return () => undefined;
    this.#composers.set(chatId, { takeBack, undoneElsewhere });
    let waits = false;
    for (const [id, chat] of [...this.#leftWaiting]) {
      if (chat !== chatId) continue;
      this.#leftWaiting.delete(id);
      waits = true;
    }
    if (waits) void this.moveExpiredMessages(this.#deps.now()).catch(() => undefined);
    return () => {
      if (this.#composers.get(chatId)?.takeBack === takeBack) this.#composers.delete(chatId);
    };
  }

  // Puts `text` back into the chat `chatId`, as on the Undo of a message's
  // hold: an open chat's composer takes it, with `line`; else, when
  // `storable` and the chat is not held as Positron, its stored draft takes
  // it, before what the draft keeps, on a line of its own. It comes back
  // with no message id: hera has bound the one it went under. Where the
  // store does not take the draft's write, the text is kept in memory for
  // the composer the chat opens next (`takeTextsBack`), so that a store that
  // cannot write loses none of John's words.
  //
  // A text that is not `storable`, a Positron chat's, reaches no store
  // (C1.6). With no composer of the chat open it is kept here, in memory,
  // for the composer the chat opens next, and handed out once (John's J47:
  // the Undo of a message sent in a Positron chat, pressed after its screen
  // closed, loses none of his words). It is kept as a Positron chat's: a
  // purge of Positron text takes it, and so do the flow's close and a reload
  // (`forgetPositronDrafts`). So is one that is `storable` by its caller,
  // whose chat the session holds as Positron by now, as where a chat turned
  // Positron inside the hold of a message the outbox sent: no draft may keep
  // it, and it goes to the composer that opened while the store was read,
  // else into this memory, as a Positron chat's (`moveBack` does the same).
  // A closed flow writes nothing and keeps nothing.
  //
  // `messageId` is the id of the message whose hold was undone, where the
  // caller knows it: once the text has its place, the Undo is told to the
  // browser's other windows by the two ids (`tellUndone`), and by the words
  // too only where the stored draft took them, since the composer of the
  // chat that another window has open would write that draft over at its
  // next key. A Positron chat's words, kept here in memory, and words an
  // open composer or this memory took, are never told. With no id nothing
  // is told, and a closed flow tells nothing.
  async putTextBack(text: string, chatId: string, line: string | null, storable: boolean, messageId: string | null = null): Promise<void> {
    if (this.#closed) return;
    let stored = false;
    if (!this.#handTo(chatId, text, line, null)) {
      if (!storable) {
        this.#keepFor(chatId, { text, id: null }, true);
      } else {
        const write = await this.#toStoredDraft(text, chatId, line, null);
        stored = write === "stored";
        if (write === "positron" && !this.#closed && !this.#handTo(chatId, text, line, null)) this.#keepFor(chatId, { text, id: null }, true);
      }
    }
    if (messageId !== null) this.tellUndone(chatId, messageId, stored ? text : null);
  }

  // The texts the flow keeps for the chat `chatId`, no composer of which was
  // open to take them, oldest first, each with the message id it waited in
  // the outbox under, and each handed out once: the chat's model takes them
  // as it loads, with `Not sent \u00B7 Send`. One with no id came back from
  // a hold undone, and no draft may keep it, a Positron chat's, or the store
  // of drafts did not take it (`putTextBack`).
  takeTextsBack(chatId: string): TextBack[] {
    const kept = this.#textsBack.get(chatId) ?? [];
    this.#textsBack.delete(chatId);
    return kept.map(({ text, id }) => ({ text, id }));
  }

  // Whether the flow keeps words of John's for the next composer of a
  // Positron chat (`takeTextsBack`): memory of the page alone, which a
  // reload would drop, as it would the text in a Positron chat's composer.
  // Whoever judges what a reload loses counts them with those (the
  // session's `loses` and `positronDraftHeld`). Asking takes nothing.
  keepsPositronWords(): boolean {
    for (const kept of this.#textsBack.values()) if (kept.some((one) => one.positron)) return true;
    return false;
  }

  // Moves each message of the outbox that no longer goes by itself at
  // `nowMs`, 600 s old or older or dated more than 600 s ahead, back to its
  // chat with `Not sent \u00B7 Send`, under the lock `outbox` (the design, 7.5:
  // "an older message returns to its composer"): into the chat's open
  // composer, with its id, and out of the outbox; else into the chat's
  // stored draft, in the outbox's one transaction. A message a send of which
  // was tried stays in the outbox while no composer of its chat is open,
  // since a stored draft keeps no id and hera may hold the message: it goes
  // back when the chat opens (`chatOpened`). One whose chat is held as
  // Positron goes back in memory only (C1.6). The flow's reading of the
  // outbox at each tick asks for this by itself, once at a time
  // (`refreshQueued`).
  async moveExpiredMessages(nowMs: number): Promise<void> {
    if (this.#closed) return;
    try {
      await this.#underTheLock(async () => {
        if (this.#closed) return;
        let expired: OutboxEntry[];
        try {
          expired = await this.#deps.outbox.expiredMessages(nowMs);
        } catch {
          return;
        }
        for (const entry of expired) {
          if (this.#closed) return;
          if (entry.text === null) await this.#leave(entry.id);
          else await this.#moveBack(entry, entry.text, L.notSentSend, false);
        }
      });
    } finally {
      await this.#inOutbox(async () => {}, () => undefined);
    }
  }

  // The entries the cache's write of a chat's first Positron snapshot took
  // out of the outbox (C1.6, C3.4), as whoever writes through the cache
  // hands them on after its writes. Each chat's texts go back to its
  // composer in memory, oldest first, with `Not sent \u00B7 Send`, which also
  // shows on the strip for 2 s unless a newer write's Undo strip is live.
  // Nothing is sent again by itself, and nothing reaches a stored draft. An
  // entry whose POST is out is set aside: hera's 202 keeps it sent, and a
  // refusal or no answer gives its text back, once (`sendMessage`); one hera
  // took before it was handed over is dropped. The holds the flow tracks
  // for messages to those chats are Positron chats' from now on. A closed
  // flow takes the entries and keeps none. Entries that a purge of Positron
  // text finds not yet handed over go with it (`forgetPositronDrafts`).
  messagesTurnedPositron(entries: readonly OutboxEntry[]): void {
    if (this.#closed) return;
    const byChat = this.#setAsideTurned(entries);
    if (byChat.size === 0) return;
    this.#changing(() => {
      for (const chatId of byChat.keys()) this.#turnPositron(chatId);
    });
    for (const [chatId, texts] of byChat) this.#giveBack(texts, chatId);
  }

  // Takes `entries`, messages the cache's write took out of the outbox for
  // chats that turned Positron, as the flow is handed them, and gives the
  // texts of those that are free to go back to their composer, by chat,
  // oldest first; a chat all of whose messages are spoken for is there with
  // none. One whose POST is out is set aside until its call returns
  // (`sendMessage`), one hera took before it was handed over is dropped,
  // and none of them waits for a composer in the outbox any longer.
  #setAsideTurned(entries: readonly OutboxEntry[]): Map<string, TextBack[]> {
    const byChat = new Map<string, TextBack[]>();
    for (const entry of entries) {
      if (entry.kind !== "message") continue;
      this.#leftWaiting.delete(entry.id);
      const texts = byChat.get(entry.target) ?? [];
      byChat.set(entry.target, texts);
      if (this.#heraTook.delete(entry.id) || entry.text === null) continue;
      if (this.#messagesOut.has(entry.id)) this.#turnedWhileOut.add(entry.id);
      else texts.push({ text: entry.text, id: entry.id });
    }
    return byChat;
  }

  // Other writes (S6.6, C3.3)

  // Makes the write `op`: Mark read, Not a question, More, Drop, a batch
  // of notices read, a chat's Done for now, a steward's Digest, Mark unread
  // or `D-n undo`, on the version `shown`, which a batch, a Done for now, a
  // Digest, a Mark unread and a `D-n undo` do not need: each names what it
  // acts on. A Done for now makes its chat `sending`, so that the chat's row
  // leaves at once, as a Mark read's does, and its strip reads
  // `Done for now \u00B7 {title} \u00B7 Undo`. A Digest marks no item, and
  // its strip reads `Digest \u00B7 {steward} \u00B7 Undo`. Neither does a
  // Mark unread, whose strip reads `Marked unread \u00B7 {title} \u00B7 Undo`,
  // without its title where none shows, nor a `D-n undo`, whose strip reads
  // `{D-n} undo \u00B7 {steward} \u00B7 Undo`.
  //
  // A closed flow refuses with `This device was revoked.` and no strip. A
  // Digest for a steward for which one of this flow's is out, on its way or
  // in its hold (`digests`), is refused with that one's line, and the strip
  // stays as it is: one Undo is the whole of a Digest. So is a second Mark
  // unread of an item, a second `D-n undo` of one steward's one decision,
  // and a second More or a second Drop of an item, while this flow's first
  // is out: hera would place a second hold, and one Undo takes back only the
  // latest. While hera cannot be
  // reached the write is refused with `Offline`. An op that
  // needs the item it acts on and is given none, and a Drop, which is bound
  // to the version shown, of an item the device cannot act on or digest, are
  // refused with `Answer in the pane.` Otherwise the strip shows the write's
  // line at once, with Undo, and Mark read, Not a question and a batch read
  // make their items `sending`. A Drop goes with the digest of the version's
  // document and `confirmed` true: John has confirmed it.
  //
  // hera's refusal shows its `error.reason`, and a call that gets no answer
  // shows `Offline`, for 2 s either way: nothing about a write is silent.
  // When John asked to undo the write before a reply that never came, hera
  // may hold it all the same: the Undo waits for a sync, as an answer's does.
  // No hold a frame reports is taken for such a write, whose own it cannot
  // be known to be (`places`): a sync served a minute on lets go of it. The
  // one exception is a Digest that names its steward's session: hera may
  // hold it under the one hold it keeps for that steward's chat, so one
  // whose call got no answer stays tracked for that hold, asked to be undone
  // or not; and where a frame has reported that hold already, it takes the
  // hold with what is known of its end, which may leave it over at once,
  // with the end's own line or none in the place of `Offline`
  // (`lostDigest`). A 2xx that cannot be read settles uncertain. A write
  // that was never sent is refused at once.
  async write(op: WriteOp, shown: Shown<Item> | null): Promise<FlowResult> {
    const item = shown?.item ?? null;
    let tap = this.#changing(() => this.#writeTap(op, item, true));
    if (tap.type === "waits") tap = await this.#arrived(tap.until, marksOf(op, item, this.#deps.ofSession), L.sending(null), () => this.#writeTap(op, item, false));
    if (tap.type === "done") return tap.result;
    const { write, covered, call } = tap;
    const target = write.target;
    const digest = covered === null ? null : await this.#digest(covered);
    if (covered !== null && digest === null) return this.#changing(() => this.#unsent(write, NOT_BUILT));
    const reply = await this.call(() => call(digest));
    switch (reply.type) {
      case "accepted": {
        const undoNow = this.#changing(() => this.#accept(write, reply.value));
        if (undoNow) await this.#cancel(write);
        return { type: "held", holdId: reply.value.hold_id };
      }
      case "refused": {
        const line = reply.refusal.error.reason;
        const result = this.#changing(() => {
          this.#end(write);
          return write.undoRequested ? refused(line) : this.#refuse(line, target);
        });
        // A batch is a write to no one item.
        if (shown !== null && op.type !== "readBatch") this.#tellIfChanged(reply, shown.item.id);
        return result;
      }
      case "unreadable":
        return this.#changing(() => this.#unreadable(write));
      case "lost":
        return this.#changing(() => {
          // hera may have taken it: an Undo John asked for meanwhile waits for a sync, as an answer's does.
          if (write.undoRequested) return this.#awaitSync(write, OFFLINE_LINE, "neutral");
          // A Digest that knows its steward's chat is known by the one hold hera keeps there, should hera have taken it.
          if (write.chat !== null) return this.#lostDigest(write);
          this.#end(write);
          return this.#refuse(OFFLINE_LINE, target);
        });
      case "unsent":
        return this.#changing(() => this.#unsent(write, reply));
      case "dropped":
        return this.#changing(() => {
          this.#end(write);
          return refused(L.deviceRevoked);
        });
    }
  }

  // Undo (S6.6, C3.3)

  // Undoes the newest write that can still be undone: a hold before its
  // `due_at`, with `DELETE /v1/holds/{id}`, or, when its 202 has not come
  // back, as soon as it does; or an answer queued while hera could not be
  // reached, which is taken out of the outbox. Once hera has dropped the
  // hold, its items leave `sending`, and the text a Reply or a No, then chat
  // carried is back in its sheet as an unsent draft, under a new message id.
  // hera's refusal shows its `error.reason`, which for a hold already applied
  // is `Too late to undo: already sent.` An Undo that did not reach hera, or
  // that hera refused for itself, leaves the hold standing: the strip offers
  // it again until the hold is due (`cancel`).
  //
  // The strip stops offering Undo at the tap. While a write's Undo is under
  // way, that write keeps Undo's place, so that a second tap before it is
  // settled undoes nothing older. A queued answer the store cannot remove
  // keeps its write, its strip and Undo, so that John can take it back again.
  // A lost answer under the Queued strip may be held on hera: it leaves the
  // outbox, and its Undo waits for a sync, its item `sending` again.
  //
  // An answer queued at the tap is undone only when this window took its
  // entry out of the outbox with no send of it tried. Every window of the
  // browser sends the outbox's entries (the design, 7.5, 7.8): where the
  // entry was gone, another window has sent it, and where it carried the
  // mark of a send tried, a send of it is under way or was lost with the
  // entry kept. Either way hera may hold the answer, so it is never said
  // undone: its item is `sending`, and its Undo waits for the sync that names
  // its hold, as a lost answer's does. The Undo waits for no lock: a flush of
  // another entry that holds it neither delays the Undo nor is left to go on
  // to this one.
  //
  // An answer John undoes is remembered as undone, and the entry of one sent
  // from the outbox leaves the outbox at the tap: no flush and no Send under
  // the review ever sends an entry under an undone answer's id, should the
  // store keep it.
  async undo(): Promise<UndoOutcome> {
    if (this.#closed) return NOTHING;
    // The Undo of an answer whose tap waits for the page's arrival still (`#arrived`): the wait ends here with nothing sent and nothing kept,
    // its item his to answer again.
    const waiting = this.#stripArriving;
    if (waiting !== null && this.#shown?.undoable === true && this.#arrivals.has(waiting)) {
      const target = this.#shown.target;
      this.#changing(() => {
        waiting.undone = true;
        this.#arrivals.delete(waiting);
        this.#clearStrip();
      });
      waiting.end();
      try {
        this.#deps.onUndo?.(null, target);
      } catch (error) {
        this.#fault(error);
      }
      return UNDONE;
    }
    const nowMs = this.#deps.now();
    // The write whose Undo the strip offers, which is not the newest once a
    // refusal has taken a newer write's strip, else the newest that can still
    // be undone.
    const owner = this.#stripOwner;
    const offered = this.#shown?.undoable === true && owner !== null && this.#isTracked(owner) && owner.inWindow(nowMs) ? owner : null;
    const write = offered ?? this.#newest((one) => one.undoRequested || one.inWindow(nowMs));
    if (write === null || write.undoRequested) return NOTHING;
    write.undoRequested = true;
    if (write.answerId !== null) this.#undone.add(write.answerId);
    try {
      this.#deps.onUndo?.(write.answerId, write.target);
    } catch (error) {
      // The Undo is asked, and goes on to hera whatever its listener threw.
      this.#fault(error);
    }

    const outboxId = write.outboxId;
    if (outboxId !== null && write.requestedAtMs === null) {
      // Queued at the tap: this window never sent it, but another may have,
      // or may be sending it now. It is undone only when its entry was taken
      // out with no send of it tried: nobody sent it, and nobody will.
      let unsent = false;
      return this.#inOutbox(async () => {
        unsent = await this.#deps.outbox.take(outboxId);
      }, (asked) => {
        if (this.#closed) return NOTHING;
        if (!asked) {
          write.undoRequested = false;
          return refused(L.queued);
        }
        // A write the store refused at its tap is tracked no longer: nothing of it was ever kept, so hera holds nothing of it.
        if (unsent || !this.#isTracked(write)) {
          this.#forget(write);
          return UNDONE;
        }
        this.#mayBeHeld(write);
        return WAITING;
      });
    }
    if (outboxId !== null) {
      // A live answer whose call was lost: hera may hold it. It leaves the
      // outbox, and its Undo waits for a sync, its item `sending` again.
      this.#changing(() => {
        write.outboxId = null;
        write.queuedUntilMs = null;
        this.#onTheirWay.push(write);
        this.#awaitSync(write, OFFLINE_LINE, "neutral");
      });
      await this.#inOutbox(() => this.#deps.outbox.remove(outboxId), () => undefined);
      return WAITING;
    }
    this.#changing(() => {
      if (this.#stripOwner === write) this.#clearStrip();
    });
    // An answer on its way from the outbox: its entry leaves the outbox now, whatever comes back for it.
    const left = write.fromOutbox && write.answerId !== null ? this.#leave(write.answerId) : null;
    // Without its 202 the write has no hold to name yet: the 202 sends the DELETE.
    const outcome = await this.#cancel(write);
    if (left !== null) await left;
    return outcome;
  }

  // Takes back his flag on the session `sessionId` that its hold keeps still (J272), whatever write the strip offers to undo: what `Unflag` on the
  // session's own screen does first (`InboxSession.setFlag`). Nothing where there is none, as once the hold is over.
  async undoFlag(sessionId: string): Promise<void> {
    const nowMs = this.#deps.now(), write = this.#writes.find((one) => one.session === sessionId && !one.undoRequested && one.inWindow(nowMs));
    if (this.#closed || write === undefined) return;
    write.undoRequested = true;
    this.#changing(() => {
      if (this.#stripOwner === write) this.#clearStrip();
    });
    await this.#cancel(write);
  }

  // The marks by which a hidden page tells its rows at `nowMs`, `items` being those it holds with what its listener brought (the session's `peek`): the
  // flow's own, without each flag of his that is over (J272). It hears hera's items, and no hold and no sync, so what says that is her stamp on every
  // item of the session, or the FLAG_HEARD_MS past the hold's due time. From then on her stamps say what is no row, and their going what is one again.
  // `marks` keeps the flag until the page is shown and her sync has come: the page's own list holds the items as they were when it was hidden.
  marksPeeked(items: readonly Item[], nowMs: number): FlowMarks {
    for (const write of this.#onTheirWay)
      if (write.session !== null && (stampedAll(items.filter((item) => item.asker.session_id === write.session)) || (write.dueAtMs !== null && nowMs >= write.dueAtMs + FLAG_HEARD_MS)))
        write.peekedOver = true;
    return this.#marksNow((write) => !write.peekedOver);
  }

  // What a sync shows of the flow's answers. The feed is the snapshot of
  // every item in `sending` and of `itemsToWatch` after each change, changed
  // or not, in the stream or out of it. `serverTime` is hera's `server_time`
  // on the page that brought the device to hera's head, so that `items` shows
  // all hera held when it served that page; null for an earlier page of a
  // catch-up, a frame of the stream, or a feed with no page.
  //
  // Each answer in `sending` whose receipt, matched by its answer id, has
  // reached a final state settles: the item leaves `sending`, and the strip
  // shows the receipt's text for 2 s, in its tone, unless a newer write's
  // Undo strip is live.
  //
  // An answer whose hold the device does not know learns its fate from its
  // item's `answer`, and from nothing else: the item names the hold beside
  // the answer id, where a hold alone could be another window's answer's
  // (`holdsChanged`). One whose Undo waits: held under a hold the item names,
  // its DELETE goes at once; past its hold, it can no longer be undone, the
  // strip says `Too late to undo: already sent.`, and its receipt settles it.
  // A lost answer that may not wait, which John has not asked to undo: a hold
  // the item names is taken as its own with no DELETE, and past its hold its
  // receipt settles it. Either is dropped by an item without that answer, but
  // only when `serverTime` is at least 60 s after its request began, the lost
  // one with C11.1's `risky_outbox` line; and where no page comes, the stream
  // staying live, by the stream's own silence (`streamHeard`). An answer
  // still waiting for the reply to its call keeps the hold its item's
  // `answer` names for it.
  //
  // A sheet draft whose message id an item's answer names was taken by hera
  // though its call came back with no answer: it goes, or, when the receipt
  // puts the text back, comes back under a new id with the receipt's `text`
  // (C3.3). A draft whose item is a Positron item now becomes one, and leaves
  // the store (C1.6). The feed holds the items of `itemsToWatch` for that.
  //
  // An answer that waits in the outbox, whose item is a Positron item now,
  // loses the asker's title its entry was kept under: the entry is titled by
  // its item's id from then on (C1.6). The feed holds the items of
  // `itemsToWatch` for that too.
  //
  // A flag lets go of the session's items once hera's word of them all has
  // come (`#letFlagsGo`).
  //
  // An answer of his whose hold is over, on an item that names an answer of
  // hera's own in its place, is settled by that: she submits a form's
  // review in the very write that took his last question's answer, so no
  // version of the item ever says that his was taken, and the item, back
  // with its button where her submit failed, would stay `sending` and off
  // the list of the page he answered on (CC-269).
  //
  // An answer to a steward's question that settled on `sent` settles a
  // second time when its receipt moves on: the strip shows that receipt's
  // text for 2 s, unless a newer write's Undo strip is live.
  //
  // And an answer of the flow's that hera delivers a step at a time says
  // her word of each step, in the strip and on its item's line
  // (`progressed`).
  itemsChanged(items: readonly Item[], serverTime: string | null): void {
    const serverMs = this.#heras(serverTime);
    this.#changing(() => {
      this.#letFlagsGo(serverMs);
      for (const item of items) {
        for (const write of [...this.#writes])
          if (write.holdUnknown && write.byReceipt && write.marks.includes(item.id)) this.#learn(write, item, serverMs);
        const answer = item.answer;
        if (answer === null) continue;
        const answerId = answer.answer_id, holdId = answer.hold_id;
        if (answerId === null) continue;
        // hera's own submit of the review that followed his last question (C8.18): his answer was taken before she made it.
        if (answer.by === "policy")
          for (const write of [...this.#onTheirWay])
            if (write.byReceipt && write.answerId !== answerId && write.marks.includes(item.id) && !this.#isTracked(write)) this.#stopSending(write);
        if (holdId !== null) {
          const dueAtMs = this.#heras(answer.due_at);
          for (const write of this.#writes)
            if (write.mayBeHeldUnseen && write.byReceipt && write.marks.includes(item.id) && write.answerId === answerId) write.heldBeforeReply = { holdId, dueAtMs };
        }
        const progress = progressOf(answer.receipt);
        if (progress !== null) this.#progressed(item.id, answerId, progress);
        if (!FINAL_RECEIPTS.has(answer.receipt.state)) continue;
        if (this.#onTheirWay.some((write) => write.answerId === answerId && write.marks.includes(item.id)))
          this.#settle(item.id, answerId, saidByLabel(item, answer.receipt), item);
        const behind = this.#droppedBehind.find((write) => write.answerId === answerId);
        if (behind === undefined) continue;
        this.#droppedBehind = this.#droppedBehind.filter((write) => write !== behind);
        this.#showItsClose(behind, item, answer.receipt);
      }
      for (const item of items) {
        this.#learnDraft(item);
        this.#stewardSettled(item);
        this.#withholdQueuedTitle(item);
      }
    });
  }

  // What a live stream says of the answers whose calls got no reply, by
  // bringing nothing. `items` is `itemsChanged`'s feed, and `heardMs` the
  // moment hera was last heard on the stream, by the device's clock, every
  // frame she sent before it applied.
  //
  // A sync's page that shows an item without its answer, served a minute
  // after the request began, says hera never took it (`learn`). But a page
  // comes only as the engine connects. On a stream that stays live an item
  // that hera did not change brings no frame, so nothing let go of such an
  // answer: its write was tracked and its item `sending`, out of the list,
  // until the page was hidden and shown or loaded anew, while hera held
  // nothing and its question stood in its pane (the browser run of
  // 2026-12-05: a goal draft's Confirm whose call was reset, gone from the
  // list for the 300 s measured; John's word of that day, "I selected
  // 'Confirm goal', but this selection never actually happened in the
  // session").
  //
  // The stream says as much as that page. hera sends an item's frame as she
  // takes its answer, and the stream brings her frames in order: so one that
  // was heard LOST_BOUND_MS after the request began, and HEARD_MARGIN_MS
  // more for a frame's way, and has brought the item no answer of this id,
  // says that she never took it; and she takes that request no more, its
  // signature being past its minute by then (C4.3). Both times are the
  // device's own, so no difference between the two clocks is in the minute.
  // Such a write is let go as the page lets it go, with the same line and
  // under the same conditions. One whose item carries its answer was
  // `itemsChanged`'s to settle when the frame that brought it came, and is
  // left to it.
  //
  // So it says of a flag whose hold is over, where the session's items have
  // not come with her stamp (`#letFlagsGo`).
  streamHeard(items: readonly Item[], heardMs: number): void {
    this.#changing(() => {
      this.#letFlagsGo(heardMs);
      for (const item of items) {
        for (const write of [...this.#writes]) {
          if (!write.holdUnknown || !write.byReceipt || !write.marks.includes(item.id)) continue;
          if (item.answer !== null && item.answer.answer_id === write.answerId) continue;
          this.#learn(write, item, heardMs - HEARD_MARGIN_MS);
        }
      }
    });
  }

  // Settles the flow's writes whose holds ended (C2.3). The feed is the holds
  // each change brought, not stored ones. An applied hold can no longer be
  // undone, and its answer's item leaves `sending` when its receipt settles.
  // A cancelled hold clears its strip, and a dropped one shows its
  // `reason.text` for 2 s, unless a newer write's Undo strip is live; either
  // way its item leaves `sending`. A settled write's Undo strip goes with it.
  // The hold of a chat's message that the flow tracks (`track`) settles the
  // same way, its cancel running when it ends cancelled; and hera's drop of
  // one that had applied shows its reason likewise. An end that names no
  // write of the flow's is kept for the 202 that may yet name its hold
  // (`keepEarlyEnd`).
  //
  // A held hold the flow has not learned is its own is never taken for an
  // answer, a Reply or a held Chat, nor kept for one whose call is out: the
  // hold names no answer id, and every window of the browser is this device
  // (the design, 7.8), so it may be the hold of an answer John gave to the
  // item in another window, which a waiting Undo must not cancel and a lost
  // answer must not adopt. Such a write learns its hold from its item's
  // answer, under its own answer id (`itemsChanged`), whose frame hera sends
  // next after the hold's. A cancelled end of a hold kept for a write whose
  // call is out lets go of it.
  //
  // Nor is one taken for any other write but a Digest (`places`): a held
  // hold of a write's op on its item, placed by this device, names no write,
  // and may be the hold of the same write made in another window. So a Mark
  // read, a Not a question, a More, a Drop, a batch read, a Done for now, a
  // Mark unread and a `D-n undo` are each known by the hold their 202 names
  // alone, and one whose call was lost offers no Undo and sends no DELETE.
  //
  // A Digest that names its steward's session learns its hold here: hera
  // keeps one held Digest for a steward (C3.4), so a held hold of `digest`
  // on the chat of that session, placed by this device, is the one its call
  // was given. It is kept while the call is out, and taken once the call has
  // got no answer: its DELETE goes at once where John asked to undo it, and
  // otherwise the strip offers its Undo until the hold is due (`takeHold`).
  // An end of that hold which comes while the call is out names no write
  // yet, and is kept as any such end is: the Digest takes it with the hold,
  // and is then over as that end says, with no Undo (`lostDigest`).
  // Only while the Digest is in its window: a minute after its request no
  // hold of hera's can still be its own, and a hold reported then is a later
  // Digest's. A hold the flow has learned is its own is never taken again
  // for a later write, and other holds the flow did not place are passed
  // over.
  //
  // A sync served at least 60 s after the request of a write that is no
  // answer and whose hold is unknown, `serverTime` as `itemsChanged` takes
  // it, drops it, since no answer on an item says its fate. An answer, a
  // Reply and a held Chat are dropped by what their item says, never by
  // their holds.
  holdsChanged(holds: readonly Hold[], serverTime: string | null): void {
    const serverMs = this.#heras(serverTime);
    const deviceId = this.#deps.deviceId;
    this.#changing(() => {
      for (const hold of holds) {
        const own = this.#writes.find((write) => write.holdId === hold.hold_id);
        if (own !== undefined) {
          this.#ended(own, hold);
        } else if (hold.state === "held") {
          if (this.#ownHolds.has(hold.hold_id)) continue;
          const dueAtMs = this.#heras(hold.due_at), nowMs = this.#deps.now();
          const waiting = this.#writes.find((write) => write.holdUnknown && write.inWindow(nowMs) && write.places(hold, deviceId));
          if (waiting !== undefined) this.#takeHold(waiting, hold.hold_id, dueAtMs);
          else for (const write of this.#writes) if (write.mayBeHeldUnseen && write.places(hold, deviceId)) write.heldBeforeReply = { holdId: hold.hold_id, dueAtMs };
        } else {
          if (hold.state === "cancelled")
            for (const write of this.#writes) if (write.heldBeforeReply?.holdId === hold.hold_id) write.heldBeforeReply = null;
          // A hold that hera drops after it applied: the line kept past it says what is true no longer, and goes; the receipt says the rest.
          if (hold.state === "dropped" && this.#keptLine !== null && this.#keptLine.write.holdId === hold.hold_id && this.#shown === this.#keptLine.strip) this.#clearStrip();
          // The hold of a chat's message that hera drops after it applied: its reason shows, and nothing is called (`track`).
          if (hold.state === "dropped" && this.#appliedMessageHolds.delete(hold.hold_id)) {
            const why = hold.reason?.text ?? null;
            if (why !== null && !this.#undoStripIsLive(null)) this.#showOutcome(why, "neutral", hold.target);
          }
          this.#keepEarlyEnd(hold);
        }
      }
      if (serverMs !== null) {
        this.#dropUnheld(serverMs);
        // The page that reached hera's head brought every stamp she had set with the end of a flag's hold, where that end has been told (J272): the
        // write is tracked no longer.
        for (const write of [...this.#onTheirWay]) if (write.session !== null && !this.#isTracked(write)) this.#stopSending(write);
      }
    });
  }

  // A resync brings the open items and tells no hold's end, one that it passed over among them: told before its items are (`itemsChanged`). The hold of
  // each flag of his is taken to end as it falls due (J272), so that hera's word of the session's items is not awaited for ever (`#letFlagsGo`). An end
  // that the stream still tells takes the place of that.
  holdsMissed(): void {
    for (const write of this.#onTheirWay) if (write.session !== null) write.overAtMs ??= write.dueAtMs ?? this.#deps.now();
  }

  // Ends a strip whose time has come. And lets go of each write that is no
  // answer whose call has ended with its hold unknown, a minute after its
  // request by the device's clock (`dropUnheld`), as a sync served then
  // would: on a live stream that brings no sync page its item would stay
  // `sending`, out of the list, with nothing left that hera could hold.
  //
  // The strip of a held write that settles by its receipt, an answer, a
  // Reply or a held Chat, does not go at its hold's end while the write is
  // tracked still: it keeps its line, without the Undo, until the outcome
  // takes its place, the write is settled with none (`forget`), or
  // AFTER_HOLD_MS have passed (strip.ts), so that the strip is not empty
  // between the hold's end and hera's word of what became of the write. Any
  // other write has no outcome to come, and its strip goes with its hold.
  tick(nowMs: number): void {
    this.#changing(() => {
      const shown = this.#shown, owner = this.#stripOwner;
      if (shown !== null && shown.untilMs !== null && nowMs >= shown.untilMs) {
        if (shown.undoable && shown.holdId !== null && owner !== null && owner.byReceipt && this.#isTracked(owner))
          this.#show({ ...shown, text: withoutUndo(shown.text), undoable: false, untilMs: shown.untilMs + AFTER_HOLD_MS, holdId: null }, owner,
            this.#shownWithheld === null ? null : withoutUndo(this.#shownWithheld));
        else this.#clearStrip();
      }
      this.#dropUnheld(nowMs);
    });
  }

  // John acted, at `nowMs`, somewhere in the page that is not the strip: a
  // click or a key. The line that says an answer did not go stands until
  // then and goes now, unless it still rests: an act made within the rest
  // time of its coming was aimed before he could have read it (strip.ts,
  // `stripRests`). No other line is ended by it.
  acted(nowMs: number): void {
    const shown = this.#shown;
    if (shown === null || shown.opens === undefined || stripRests(shown, nowMs)) return;
    this.#changing(() => this.#clearStrip());
  }

  // John opened the item `itemId`, by its row, by the strip's control, or
  // the item's screen came to it in his pass: he has it before him, and its
  // row says `Not sent` no more (`returned`).
  reopened(itemId: string): void {
    if (this.#returned.has(itemId)) this.#changing(() => void this.#returned.delete(itemId));
  }

  // Whether an answer of his to the item `itemId` did not go, he has not
  // written to it since, and no screen of it has said so and been left
  // (`toSay`): what the item's own screen reads as it comes to the item, and
  // for as long as it shows it.
  earlierNotSent(itemId: string): boolean {
    return this.#toSay.has(itemId);
  }

  // The screen that said so of the item `itemId` shows it no more: he has
  // read it there, and the next screen of it says nothing of that answer.
  // No mark changes, and nothing that is drawn.
  leftNotSent(itemId: string): void {
    this.#toSay.delete(itemId);
  }

  // John pressed the strip's control beside such a line, at `nowMs`: the
  // item it opens, the line gone with the press; null, and nothing done,
  // where the strip is no such line, the line has no control (`shut`) or
  // the line still rests.
  opened(nowMs: number): string | null {
    const shown = this.#shown;
    if (shown === null || shown.opens === undefined || shown.shut === true || stripRests(shown, nowMs)) return null;
    this.#changing(() => this.#clearStrip());
    return shown.opens;
  }

  // The pairing ended: from now on the flow refuses every write with C11.1's
  // `device_revoked` line before anything is signed, sends and keeps nothing,
  // and drops every reply that comes back for a call made before. What it
  // tracked, its marks, its sheet drafts and its strip go at once, and so do
  // the composers it was told of and the texts it kept for them, and it
  // hears the channel no more; the store of drafts is the pairing's to
  // empty, and the flow writes to it no more.
  close(): void {
    this.#changing(() => {
      this.#closed = true;
      this.#owed = [];
      this.#returned.clear();
      this.#toSay.clear();
      this.#writes = [];
      this.#onTheirWay = [];
      this.#droppedBehind = [];
      this.#earlyEnds.clear();
      this.#awaitingSteward.clear();
      this.#entering.clear();
      this.#askers.clear();
      this.#undone.clear();
      this.#drafts.clear();
      this.#taken.clear();
      this.#unsentChats.clear();
      this.#looks.clear();
      this.#composers.clear();
      this.#unhear();
      this.#textsBack.clear();
      this.#turnedWhileOut.clear();
      this.#heraTook.clear();
      this.#appliedMessageHolds.clear();
      this.#leftWaiting.clear();
      this.#after.length = 0;
      this.#waiting = NOTHING_WAITS;
      this.#clearStrip();
    });
  }

  // The outbox (S9.5; the design, 7.5, 7.8)

  // Sends each entry the outbox holds as due, given within 600 s of now
  // either way, oldest first: an answer under its stored id and with its
  // stored `given_at`, hold and digest, and `outbox` true; a chat's message
  // under its stored id, with its stored hold and with the message its entry
  // names as shown, the value of its tap and no other (`sendMessage`). Older
  // answers are not sent: they wait for `sendReviewed`; and an older message
  // goes back to its chat (`moveExpiredMessages`).
  //
  // It runs under the lock `outbox`, held exclusively, and waits for it, so
  // that two tabs flush one after the other and never together, and a tab
  // whose turn comes second sends what the first could not. Holding the lock
  // it reads what is due afresh, and before each entry reads the entry again
  // and passes over one that has gone, and one that is no longer due, its
  // 600 s over while an earlier entry's call was out: the window is judged
  // for each entry as its turn comes, since hera judges no answer's age and
  // each call may take seconds. An entry is signed when it is sent.
  //
  // While an entry is on its way its item is `sending`, and the strip reads
  // `Sending {key}, given {HH:MM} offline`, with Undo, unless a newer write's
  // Undo strip is live; hera's 202 is then taken as a tap's is. A message on
  // its way marks nothing and shows nothing: its hold is tracked once its 202
  // is in hand. An entry
  // leaves the outbox on hera's 202, replayed or not, on a 2xx the device
  // cannot read, and on hera's own refusal of the item or the answer itself
  // (400, 404, 409, 413, 422, with hera's code), whose line shows for 2 s;
  // the flush goes on. A 503 that
  // names a scope, `host_unreachable` its item's host, `target_paused` its
  // item's session and `router_drift` its path, keeps the entry, and the
  // flush passes over it and every later entry in that scope, and goes on;
  // the next flush tries them again. Any other refusal (401, 403, 429, a
  // 5xx), a call that gets no answer, and an answer outside 2xx that is not
  // hera's own, whatever its status, since a proxy's 404 says nothing of the
  // item, keeps every entry and ends the flush, the strip saying, of the last
  // two, that the answer still waits; and no flush sends before
  // `retry_after_s` is over when hera gives one. An entry whose request was
  // never sent, because it could not be
  // built or signed, is kept and passed over. One whose id the journal could
  // not keep was never signed (the design, 5.5): it is kept, the mark this
  // send wrote on it is taken off (`untried`), the strip says `Store could
  // not be read.`, and the flush goes on to the entries after it, each of
  // which asks the journal for its own id; of a chat whose message stayed
  // so, the later messages are passed over, since a chat's messages go in
  // their order. An answer without its
  // key, its path or its digest cannot be sent: it leaves the outbox with
  // nothing shown, so that its item is not queued for ever.
  //
  // An entry is marked in the store as one a send of which was tried before
  // its POST is made, and no POST is made of an entry that could not be
  // marked: one that left the outbox since it was read, as by an Undo in
  // another window, which then says undone, is not sent, and one whose mark
  // the store could not write still waits, the flush ending there.
  //
  // An answer John undid is never sent: its entry leaves the outbox now, if
  // the store lets it. One he undid while it was on its way leaves the
  // outbox whatever came back, or, when the store keeps it, the strip says it
  // still waits, with Undo. An entry whose answer, or another answer to its
  // item, is on its way is passed over. A flush's strip and its outcomes
  // never replace a newer write's live Undo strip.
  async flush(): Promise<void> {
    if (this.#closed) return;
    try {
      const notBeforeMs = this.#retryNotBeforeMs;
      if (notBeforeMs === null || this.#deps.now() >= notBeforeMs) await this.#underTheLock(() => this.#flushDue());
    } finally {
      await this.refreshQueued();
    }
  }

  // The answers waiting for John, 600 s old or older or dated more than
  // 600 s ahead, oldest first, as the outbox holds them now; the marks are
  // brought into step with the same reading. A reading that fails gives the
  // one before it.
  async review(): Promise<OutboxEntry[]> {
    await this.refreshQueued();
    return [...this.#waiting.review];
  }

  // Sends the outbox's answer `id`, whatever its age, as `flush` sends one
  // and under the same lock, on John's tap under `Not sent ({n}) \u00B7 Review`.
  // An id the outbox holds no answer under, a message's among them, and an
  // answer John undid, whose entry then leaves the outbox if the store lets
  // it, are refused with `Nothing to send.`; an answer to an item with an
  // answer on its way, with that answer's line.
  async sendReviewed(id: string): Promise<FlowResult> {
    if (this.#closed) return refused(L.deviceRevoked);
    try {
      return await this.#underTheLock(async () => {
        if (this.#closed) return refused(L.deviceRevoked);
        const entry = await this.#answerEntry(id);
        if (entry === null) return refused(L.nothingToSend);
        if (this.#undone.has(entry.id)) {
          await this.#leave(entry.id);
          return refused(L.nothingToSend);
        }
        const first = this.#onTheirWay.find((write) => write.marks.includes(entry.target));
        if (first !== undefined) return refused(first.line);
        return (await this.#send(entry)).result;
      });
    } finally {
      await this.refreshQueued();
    }
  }

  // Takes the outbox's answer `id` out unsent, on John's Discard under `Not
  // sent ({n}) \u00B7 Review`, so that its item can be answered again. An answer
  // to an item with an answer on its way, as one sent from the review a
  // moment before, stays, since it may reach hera; and a message is no
  // answer.
  async discardReviewed(id: string): Promise<void> {
    if (this.#closed) return;
    const entry = await this.#answerEntry(id);
    if (entry !== null && !this.#onTheirWay.some((write) => write.marks.includes(entry.target))) await this.#leave(entry.id);
    await this.refreshQueued();
  }

  // Reads the outbox again into the marks: the items queued, how many
  // answers are not sent, and each waiting answer's line under the
  // review, `Answer {key}, given {HH:MM} offline`. Another tab may have
  // written to the outbox since the last reading. A reading that fails
  // leaves the marks as they were. The same reading keeps this device's
  // messages that wait (`waitingMessages`), and where it finds one that no
  // longer goes by itself, and that the flow has not left to wait for its
  // chat's composer, a move of the expired messages begins, one at a time
  // (`moveExpiredMessages`): whoever ticks calls this each second, so an
  // older message returns to its chat without a flush.
  refreshQueued(): Promise<void> {
    return this.#inOutbox(async () => {}, () => this.#moveExpiredSoon());
  }

  // Whether a message of this device's to the chat `chatId` waited in the
  // outbox when the flow last read it, whoever put it there: the model the
  // chat has now, one an earlier screen of the chat had, or another window
  // of the browser. A chat's chips send nothing while one does (the chat's
  // model, `queued`): hera keeps a question's chips offered until the
  // session's next message and would take a second word as readily as the
  // first once the outbox sends. It is of the reading `waitingMessages`
  // tells of, and says so already when that cell's listeners are told; a
  // closed flow holds no reading, and says no.
  messageWaitsFor(chatId: string): boolean {
    return this.#waiting.messages.some((entry) => entry.target === chatId);
  }

  // Begins a move of the expired messages where the outbox, as last read,
  // holds one to move, and no move a reading began is under way.
  #moveExpiredSoon(): void {
    if (this.#closed || this.#movingExpired) return;
    const nowMs = this.#deps.now();
    if (!this.#waiting.messages.some((entry) => !goesByItself(entry, nowMs) && !this.#leftWaiting.has(entry.id))) return;
    this.#movingExpired = true;
    void this.moveExpiredMessages(nowMs).catch(() => undefined).then(() => {
      this.#movingExpired = false;
    });
  }

  // What a tap made now waits for before it is taken, null where it waits
  // for nothing, which is nearly always: hera is heard, or is known to be
  // out of reach. In a document's first moments she is neither. The engine
  // has not heard her yet, so `offline` is true; and until 2026-12-04 a tap
  // made then was taken as one made with hera out of reach, an answer queued
  // or refused with `Offline: answer it when hera is reachable.` a moment
  // before hera answered (app/arrival.ts, with what was measured). A tap
  // asks this only once the device has nothing of its own against it, where
  // hera's reach alone is left to judge.
  #arriving(): Promise<void> | null {
    return this.#deps.offline() ? this.#deps.arriving?.() ?? null : null;
  }

  // The tap that waits for the page's arrival on the item `itemId`, if one does.
  #arrivingAt(itemId: string): Arriving | undefined {
    return [...this.#arrivals].find((one) => one.marks.includes(itemId));
  }

  // A tap waits `until` the page has arrived at hera or has given up, a
  // bounded time, and is then taken by `again`, as it then stands: sent
  // where hera is heard, and queued, refused or `Not sent` as a tap made
  // with hera out of reach always was where she is not. Every check of the
  // device's own is made anew, since the wait may have closed the flow or
  // brought another write to the item.
  //
  // While it waits the items of `marks`, which its write would mark, are
  // `sending` under `line`, from the caller's own turn, as a write's are
  // from its tap: the screen that made the tap reads the marks straight
  // after its call and goes on from the item as from any it answered, and
  // no screen offers the item a second answer. The mark is taken away in
  // the same change that takes the tap, so the item is never unmarked
  // between the two. A second tap on the item meanwhile is refused with
  // `line` and no strip, as one on an item with a write on its way is.
  //
  // An answer's tap says that it waits, on the strip, for as long as it
  // does (`waiting`; the lead's ruling of 2026-12-05): `Waiting for hera
  // \u00B7 {label} \u00B7 {title}`, in the hold's form and with its Undo. The
  // screen has gone on from the item at the press, and the strip stood
  // empty until the tap was taken, 5 s at the most, under an item the press
  // was not made on. His Undo ends the wait at once, with nothing sent and
  // nothing kept (`undo`): the tap comes to `waiting.undone`, and `again`
  // is not asked. The line goes as the tap is taken, and what the tap comes
  // to has the strip from then: the write's own line with its Undo, or the
  // line that says the answer did not go. Any other tap that waits, a Reply,
  // a held Chat, a Mark read, says nothing on the strip, as before: there
  // is no write yet to undo, and its screen stays or says its own.
  async #arrived<T>(until: Promise<void>, marks: readonly string[], line: string, again: () => T, waiting?: WaitSaid<T>): Promise<T> {
    let end: () => void = () => undefined;
    const ended = new Promise<void>((resolve) => { end = resolve; });
    const arriving: Arriving = { marks, line, undone: false, end };
    this.#changing(() => {
      this.#arrivals.add(arriving);
      const target = marks[0];
      if (waiting === undefined || target === undefined) return;
      const named = waiting.named;
      this.#show({ text: L.answerWaitingForHera(named.said, named.title), undoable: true, tone: "neutral", target, untilMs: null, holdId: null }, null,
        named.withheld === null ? null : L.answerWaitingForHera(named.withheld.said, named.withheld.title));
      this.#stripArriving = arriving;
    });
    await Promise.race([until, ended]);
    // What the tap has to read before it is taken is read inside the wait, which stands as it stood; a wait that he undid reads nothing.
    if (waiting?.reads !== undefined && !arriving.undone) await Promise.race([waiting.reads(), ended]);
    return this.#changing(() => {
      this.#arrivals.delete(arriving);
      if (this.#stripArriving === arriving) this.#clearStrip();
      return arriving.undone && waiting !== undefined ? waiting.undone() : again();
    });
  }

  // An answer's tap, up to its line on the strip (`answer`, `answerForm`): what it came to, and the version that it answers. That is the one he
  // pressed on, `shown`; but of a question of Pi's question bridge, or a series of them, as a row's copy holds it, without the bridge's block that
  // the digest covers, the item is read whole first, and that copy answered, the version the row drew (`#readBridge`; CC-222, John's J245;
  // CC-246). Up to the strip nothing else waits, but for a tap made while the page is on its way to hera (`#arrived`): `now` makes it at his
  // press, and `then` once the page has arrived. The read of such a tap goes inside that wait (`reads`; CC-236): the row is marked from the press
  // until the answer is, and his Undo ends the read with the wait. Until then the read refused at once with the Offline line. `said` is what the
  // answer is said by: its key and its options, the line that its item waits under, and what names it on the strip.
  async #tapOf<T extends Tap | FormTap>(shown: Shown<Item>, said: { key: string; several: readonly string[] | null; line: string; named: Named },
    now: (version: Shown<Item>) => T | Waits, then: (version: Shown<Item>) => T): Promise<{ tap: T | Done; shown: Shown<Item> }> {
    const item = shown.item, stood = this.#shown;
    let read: BridgeRead = { type: "read", shown }, reads: (() => Promise<void>) | undefined, until: Promise<void> | null = null;
    const done = (result: FlowResult): Done => ({ type: "done", result });
    const version = (): Shown<Item> => (read.type === "read" ? read.shown : shown);
    if (readsBridgeFirst(item)) {
      if (this.#closed) return { tap: done(refused(L.deviceRevoked)), shown };
      const first = this.#onTheirWay.find((write) => write.marks.includes(item.id)) ?? this.#arrivingAt(item.id);
      if (first !== undefined) return { tap: done(refused(first.line)), shown };
      reads = async () => {
        read = await this.#readBridge(shown);
      };
      until = this.#arriving();
      if (until === null) await reads();
    }
    if (until === null) {
      const tap = this.#changing((): T | Done | Waits => (read.type === "read" ? now(read.shown)
        : done(this.#notRead(read, item, said.named, this.#shown === stood || !this.#undoStripIsLive(null)))));
      if (tap.type !== "waits") return { tap, shown: version() };
      until = tap.until;
    }
    const tap = await this.#arrived<T | Done>(until, [item.id], said.line, () => (read.type === "read" ? then(read.shown) : done(this.#notRead(read, item, said.named, false))),
      { named: said.named, undone: () => done(refused(said.line)), reads });
    // The press waited for the page's arrival, its item marked as a write's is, and the screen went on from it meanwhile: a refusal that
    // ends the wait, as of an answer that may not wait while hera is still not heard, is said as any answer that did not go.
    if (tap.type === "done" && tap.result.type === "refused") {
      const line = tap.result.line;
      this.#changing(() => this.#notSentAfterItsWait(item, said.key, line, said.several, said.named));
    }
    return { tap, shown: version() };
  }

  // A Reply's or a held Chat's tap, taken at once or, where it waits for the page's arrival, after it (`#arrived`).
  async #dialogArrived(asked: DialogAsked): Promise<DialogTap> {
    const tap = this.#changing(() => this.#dialogTap(asked, true));
    return tap.type !== "waits" ? tap : this.#arrived(tap.until, [asked.item.id], L.sending(null), () => this.#dialogTap(asked, false));
  }

  // The item of `shown`, a question of Pi's question bridge whose copy lacks the bridge's block (`readsBridgeFirst`), read whole for a tap on
  // one of its options (CC-222), and shown as the version to answer: where hera serves it under the digest of the copy that the row drew, the
  // page's own digest of what came is that digest (C5.1), and one tap answers it (`tapsDirect`) or it is the series that the row's copy says
  // (`sameForm`; CC-246). Else the line that the tap is refused with,
  // nothing sent: offline, or where the read brings no word of hera's, that it waits for hera, since an answer that the bridge binds never
  // waits in the outbox; her own refusal of the read, in her words; and for any other copy, that the question changed, its item told to
  // whoever shows it (`onItemChanged`), so that it is read again. The line is given back and put on no strip here, since the read may come a
  // good while after the tap: what stands there by then, and whether the tap stands at all, is the caller's to judge (`#notRead`; CC-236).
  async #readBridge(shown: Shown<Item>): Promise<BridgeRead> {
    const item = shown.item;
    if (this.#closed) return { type: "dropped" };
    if (this.#deps.offline()) return { type: "refused", line: L.riskyOutbox };
    const reply = await this.call(() => readItem(item.id));
    if (this.#closed || reply.type === "dropped") return { type: "dropped" };
    if (reply.type !== "accepted") return { type: "refused", line: failedLine(reply) ?? L.riskyOutbox };
    const read = reply.value.item;
    let differs: boolean;
    try {
      differs = await servedDigestDiffers(read);
    } catch {
      differs = true;
    }
    if (read.id !== item.id || read.withheld || !sameServedDigest(read, item) || differs || !(tapsDirect(read) || (read.direct !== undefined && sameForm(read, item)))) {
      try {
        this.#deps.onItemChanged?.(item.id);
      } catch {
        // The refusal stands.
      }
      return { type: "refused", line: L.questionChanged };
    }
    return { type: "read", shown: new ItemCopies().show(read) };
  }

  // What the tap on the row of `item` comes to where its question was not read whole, `read` saying why (`#readBridge`): refused, with nothing
  // sent. Of a pairing that ended nothing is said on the strip. Any other line is said for its 2 s where it may be `atOnce`, as a refusal at the
  // tap is; and where it may not, the press having waited for the page's arrival, or another answer's Undo having come to the strip while the
  // question was read, which nothing takes from it, as of an answer that did not go (`#saysNotSent`).
  #notRead(read: Exclude<BridgeRead, { type: "read" }>, item: Item, named: Named, atOnce: boolean): FlowResult {
    if (read.type === "dropped" || this.#closed) return refused(L.deviceRevoked);
    if (atOnce) return this.#refuse(read.line, item.id);
    this.#saysNotSent(item.id, named, read.line);
    return refused(read.line);
  }

  // The tap, up to its line on the strip: `answer` says in which order.
  #tap(shown: Shown<Item>, key: string, condition: string | null, path: AnswerPath, answerId: string | undefined, wait: false, several?: readonly string[]): Tap;
  #tap(shown: Shown<Item>, key: string, condition: string | null, path: AnswerPath, answerId: string | undefined, wait: true, several?: readonly string[]): Tap | Waits;
  #tap(shown: Shown<Item>, key: string, condition: string | null, path: AnswerPath, answerId: string | undefined, wait: boolean, several?: readonly string[]): Tap | Waits {
    const item = shown.item;
    const done = (result: FlowResult): Tap => ({ type: "done", result });
    if (this.#closed) return done(refused(L.deviceRevoked));
    if (hasUnknownValues(item)) return done(this.#refuse(L.answerInThePane, item.id));
    if (path === "swipe" && item.risk.level !== "routine") return done(this.#refuse(L.riskyPath, item.id));
    const covered = deviceCanAct(item) ? digestDocument(item) : null;
    if (covered === null) return done(this.#refuse(L.answerInThePane, item.id));
    const unfit = condition === null ? null : conditionRefusal(condition);
    if (unfit !== null) return done(this.#refuse(unfit, item.id));
    // A question that takes several is answered by its checked options alone, and no other question is (item/several.ts): whatever
    // would send one option to it sends nothing, and says where it is answered. The keys are the version's own enabled options, each once.
    if (takesSeveral(item) && several === undefined) return done(this.#refuse(L.severalOnItsScreen, item.id));
    // Nor does one option answer a form that hera takes whole (item/wholeForm.ts; J221): its questions are asked by its own screen, and one
    // Submit there sends them all. A press or a key that would send it one option from elsewhere sends nothing, and says where it is
    // answered; but a form that hera refused whole is answered a step at a time (`answerForm`), by this very path.
    if (answersWhole(item, this.#stepwise)) return done(this.#refuse(L.formOnItsScreen, item.id));
    if (several !== undefined && (!takesSeveral(item) || several.length === 0 || severalKey(chosenOf(item, several)) !== severalKey(several) || condition !== null))
      return done(this.#refuse(L.severalChanged, item.id));
    const waits = this.#queuedLine(item.id);
    if (waits !== null) return done(refused(waits));
    const first = this.#onTheirWay.find((write) => write.marks.includes(item.id)) ?? this.#arrivingAt(item.id);
    if (first !== undefined) return done(refused(first.line));
    const until = wait ? this.#arriving() : null;
    if (until !== null) return { type: "waits", until };

    const nowMs = this.#deps.now();
    const parts: AnswerParts = { answer_id: answerId ?? this.#newId(), choice: key, condition, given_at: formatWireTime(nowMs),
      hold_ms: this.#deps.holdMs(), outbox: false, path, ...(several === undefined ? {} : { choices: [...several] }) };
    if (this.#deps.offline()) {
      // An answer of several does not wait in the outbox, whose entry holds one option's key (`mayWait`): it is his to give when hera is heard.
      if (!mayWait(item)) return done(this.#refuse(L.riskyOutbox, item.id));
      return { type: "entering", entered: this.#queue(shown, parts) };
    }
    // A form's step says what it is, in the device's own words, which stand through the hold: a question's choice and
    // which question it is of, and a review of one option that it submits (C8.18). Any other answer reads `Answered`.
    // The option is named by its label, as the item given holds it (the owner's word of 2026-12-02; `optionSaid`):
    // a Positron item withheld holds none, and its line names the key.
    const form = item.form, submits = form !== null && form.review && (item.options ?? []).length === 1;
    const said = (of: Item): string => L.optionSaid(key, labelOfKey(of, key, several ?? null));
    const line = (of: Item): string => (form === null || (form.review && !submits) ? L.answered(said(of), stripTitle(of))
      : submits ? L.submittingAnswers(stripTitle(of)) : L.chosenStep(said(of), form.step, form.steps - 1, stripTitle(of)));
    const write = new TrackedWrite([item.id], parts.answer_id, key, item.id);
    // hera's held line names the option by its key: the device's line stands through the hold where it names a label, as a form's step's does.
    write.ownLine = (form !== null && (!form.review || submits)) || said(item) !== key;
    write.withheldLine = withheldLineOf(item, line);
    write.named = namedOf(item, key, several ?? null);
    this.#begin(write, line(item));
    return { type: "begun", write, covered, parts };
  }

  // Keeps the answer in the outbox, hera being out of reach at the tap. The
  // strip says so at once, with Undo for 2 s, and the item is `queued` while
  // the entry is on its way into the store. Should the outbox not take it,
  // the strip says why, with the refusal's own cause: where an answer to the
  // item already waits there, as another window left one since this window
  // last read the outbox, the line of that answer, `Queued: sends when hera
  // answers` or its line under the review, as a second answer is refused at
  // the tap; for any other cause, a store that cannot be written among them,
  // C11.1's `risky_outbox` line, which says to answer when hera is heard.
  #queue(shown: Shown<Item>, parts: AnswerParts): Promise<FlowResult> {
    const item = shown.item;
    const write = this.#showQueued(parts.answer_id, parts.choice, item.id);
    this.#entering.add(item.id);
    let why: OutboxRefusal | null = null;
    const entering = async (): Promise<void> => {
      try {
        // The answer never left the device: no send of it was tried.
        await this.#enter(shown, parts, false);
      } catch (error) {
        if (error instanceof OutboxRefused) why = error.why;
        throw error;
      }
    };
    return this.#inOutbox(entering, (entered) => {
      this.#entering.delete(item.id);
      if (this.#closed) return refused(L.deviceRevoked);
      if (entered) return QUEUED;
      const undoing = write.undoRequested;
      this.#forget(write);
      // The outbox was read again after the refusal, so the answer that waits is known here.
      const line = (why === "cannotAnswer" ? this.#queuedLine(item.id) : null) ?? L.riskyOutbox;
      return undoing ? refused(line) : this.#refuse(line, item.id);
    });
  }

  // `queued`, an answer queued at the tap whose Undo found its entry gone,
  // or marked as one a send of which was tried: a window sent it, or may be
  // sending it, and hera may hold it under its answer id. The write that
  // stood for it under the Queued strip gives way to one on its way, with its
  // request begun now, which no entry of the outbox stands behind: its item
  // is `sending`, its Undo waits for a sync, and the strip says `Offline` for
  // 2 s. The item's answer under that id then names the hold its DELETE goes
  // to, and a sync served a minute on that shows no such answer lets it go
  // (`learn`).
  #mayBeHeld(queued: TrackedWrite): void {
    const write = new TrackedWrite([queued.target], queued.answerId, queued.key, queued.target);
    write.undoRequested = true;
    this.#forget(queued);
    this.#begin(write, L.sending(queued.key), false);
    this.#awaitSync(write, OFFLINE_LINE, "neutral");
  }

  // Shows `Queued: sends when hera answers` for the outbox's answer
  // `answerId` to `target`, with Undo for 2 s, and gives the write that
  // stands for it while that strip shows.
  #showQueued(answerId: string, key: string, target: string): TrackedWrite {
    const untilMs = this.#deps.now() + OUTCOME_MS;
    const write = new TrackedWrite([], answerId, key, target);
    write.outboxId = answerId;
    write.queuedUntilMs = untilMs;
    this.#writes.push(write);
    this.#show({ text: L.queued, undoable: true, tone: "neutral", target, untilMs, holdId: null }, write);
    return write;
  }

  // The call of `write`, a live answer John has not asked to undo, got no
  // answer: hera may hold it all the same. An answer that may wait in the
  // outbox goes there under the same answer id and `given_at`, and the same
  // write keeps it, its request's start and the hold hera reported meanwhile
  // under the Queued strip, its item no longer `sending`. Its entry is put
  // there with the mark of a send tried, which its first call was: hera
  // answers a second POST of the id with the first's result (C3.1), so the
  // entry goes again as any other, and whatever takes it out of the store
  // reads that hera may hold it (`undo`). Any other answer, and one the
  // outbox cannot take, is never kept there: it is uncertain.
  #lost(write: TrackedWrite, shown: Shown<Item>, parts: AnswerParts): Promise<FlowResult> {
    const item = shown.item;
    if (!mayWait(item)) return Promise.resolve(this.#changing(() => this.#lostUncertain(write)));
    return this.#inOutbox(() => this.#enter(shown, parts, true), (entered) => {
      if (this.#closed) return refused(L.deviceRevoked);
      // While the entry went into the store, a sync settled the answer, or
      // John asked to undo it: either way it does not wait to go again.
      const settled = !this.#isTracked(write);
      if ((settled || write.undoRequested) && entered) void this.#inOutbox(() => this.#deps.outbox.remove(parts.answer_id), () => undefined);
      if (settled) return { type: "uncertain", line: L.uncertain };
      if (write.undoRequested) return this.#awaitSync(write, OFFLINE_LINE, "neutral");
      if (!entered) return this.#lostUncertain(write);
      const untilMs = this.#deps.now() + OUTCOME_MS;
      this.#stopSending(write);
      write.outboxId = parts.answer_id;
      write.queuedUntilMs = untilMs;
      if (!this.#undoStripIsLive(write)) this.#show({ text: L.queued, undoable: true, tone: "neutral", target: item.id, untilMs, holdId: null }, write);
      return QUEUED;
    });
  }

  // `write`, a lost answer that may not wait in the outbox: hera may hold it
  // and apply it, so it is neither queued nor refused. It is tracked with its
  // hold unknown, its item stays `sending`, and the strip shows C11.2's
  // uncertain line for 2 s, unless a newer write's Undo strip is live. A hold
  // hera reported while the call was out is taken as its own at once, with no
  // DELETE, since John asked for no Undo; else a sync decides it.
  #lostUncertain(write: TrackedWrite): FlowResult {
    write.holdUnknown = true;
    if (write.heldBeforeReply !== null) this.#takeHold(write, write.heldBeforeReply.holdId, write.heldBeforeReply.dueAtMs);
    if (write.named !== null) this.#showNotSent(write, L.answerNoReply, false);
    else if (!this.#undoStripIsLive(write)) this.#showOutcome(L.uncertain, "warning", write.target);
    return { type: "uncertain", line: L.uncertain };
  }

  // The call of `write`, a Digest that knows the chat of its steward's
  // session and that John has not asked to undo, got no answer: hera may
  // hold it all the same, under the one hold it keeps for a steward's Digest
  // (C3.4). Where no frame reported that hold while the call was out, it
  // stays tracked with its hold unknown, for the frame that names the hold,
  // and the strip says `Offline` for 2 s, the lost call's line, unless
  // another write's Undo strip is live; its steward takes no second Digest
  // while it is in its window, a minute at most (`inWindow`), and the first
  // tick or sync a minute on lets go of it (`dropUnheld`).
  //
  // Where a frame did report it, the Digest takes that hold with what is
  // known of its end (`takeHold`), since a call gives up long after a hold
  // of the default length has ended, and both frames come meanwhile on a
  // live stream. It is held, with its Undo on the strip, only while the hold
  // stands and is before its `due_at`. A hold that has ended settles it as
  // that end settles a write known by its 202: applied, it is over with
  // nothing said; dropped, hera's reason shows for 2 s. A hold that has
  // fallen due with no end known can no longer be undone by the device's
  // clock, and nothing says here what became of it: the write is let go, and
  // the strip says `Offline` for 2 s as for any lost call. Either way the
  // tap's strip, an Undo with no end, does not outlive the call, the steward
  // is free, and the result is the lost call's: nothing is held to undo.
  #lostDigest(write: TrackedWrite): FlowResult {
    write.holdUnknown = true;
    const reported = write.heldBeforeReply;
    if (reported === null) return this.#showUncertain(OFFLINE_LINE, "neutral", write.target, write);
    this.#takeHold(write, reported.holdId, reported.dueAtMs);
    // Its hold has ended, and the end has shown what there is to show.
    if (!this.#isTracked(write)) return { type: "uncertain", line: OFFLINE_LINE };
    if (write.inWindow(this.#deps.now())) return { type: "held", holdId: reported.holdId };
    this.#end(write);
    return this.#showUncertain(OFFLINE_LINE, "neutral", write.target, write);
  }

  // `write` was never sent, as `why` says: it is over, and the strip says for
  // 2 s that the device could not answer it, or that the journal could not
  // keep its id (`unsentLine`), unless John asked to undo it meanwhile.
  #unsent(write: TrackedWrite, why: Unsent): FlowResult {
    const line = unsentLine(why, L.answerInThePane);
    this.#end(write);
    if (write.undoRequested) return refused(line);
    if (write.named === null) return this.#refuse(line, write.target);
    this.#showNotSent(write, (said, title) => L.answerNotSent(said, title, line), true);
    return refused(line);
  }

  // hera answered `write` with a 2xx the device could not read. hera holds
  // it, under a hold the device does not know, so it settles uncertain: no
  // Undo, and C11.2's uncertain line for 2 s. An answer, a Reply and a held
  // Chat stay `sending` until a sync settles them by their receipt, and an
  // Undo John asked for meanwhile waits for that sync; any other write's
  // items leave `sending` at once, since no receipt settles them.
  #unreadable(write: TrackedWrite): FlowResult {
    if (!write.byReceipt) {
      this.#end(write);
      return this.#showUncertain(L.uncertain, "warning", write.target, write);
    }
    if (write.undoRequested) return this.#awaitSync(write, L.uncertain, "warning");
    this.#forget(write);
    return this.#showUncertain(L.uncertain, "warning", write.target, write);
  }

  // John asked to undo `write` before a 202 that did not come back, or could
  // not be read. hera may hold it and apply it, so it is neither queued nor
  // dropped: it stays, its item `sending` and its Undo pending, and the strip
  // shows `line` for 2 s, unless another write's Undo strip is live. A later
  // sync decides it, unless hera reported the hold while the call was out:
  // the write then takes that hold at once, and its DELETE goes. A write
  // that is no answer, which no item's answer settles, is let go a minute
  // after its request at the latest, by a sync or by a tick (`dropUnheld`).
  #awaitSync(write: TrackedWrite, line: string, tone: StripTone): FlowResult {
    write.holdUnknown = true;
    const result = this.#showUncertain(line, tone, write.target, write);
    if (write.heldBeforeReply !== null) this.#takeHold(write, write.heldBeforeReply.holdId, write.heldBeforeReply.dueAtMs);
    return result;
  }

  // hera's 202 for `write`: the hold's id and end, the receipt's text in
  // place of the device's line, the 202's `target`; then what is already
  // known of how the hold ends, a receipt already final (a replay) or a hold
  // that ended before the 202. Says whether the Undo John asked for meanwhile
  // is to be sent now: a hold that ended dropped or cancelled leaves nothing
  // to undo; any other is asked to be dropped, and hera's answer says whether
  // it was, or why not.
  #accept(write: TrackedWrite, accepted: HoldAccepted): boolean {
    const dueAtMs = this.#heras(accepted.due_at);
    const receipt = accepted.receipt;
    if (dueAtMs === null) {
      this.#acceptedLongAgo(write, accepted);
      return false;
    }
    write.holdId = accepted.hold_id;
    write.dueAtMs = dueAtMs;
    write.target = accepted.target;
    this.#ownHolds.add(accepted.hold_id);
    // hera's line takes the device's place, unless a purge has withheld the write's (C1.6), or the write keeps its own (a form's step).
    const heras = receipt === null || write.line === write.withheldLine || write.ownLine ? null : receipt.text;
    if (heras !== null) write.line = heras;
    if (this.#stripOwner === write && this.#shown !== null)
      this.#show({ text: heras ?? this.#shown.text, undoable: true, tone: "neutral", target: accepted.target, untilMs: dueAtMs,
        holdId: accepted.hold_id }, write);
    const early = this.#takeEarlyEnd(accepted.hold_id);
    const itemId = write.marks[0], answerId = write.byReceipt ? write.answerId : null;
    if (receipt !== null && FINAL_RECEIPTS.has(receipt.state) && itemId !== undefined && answerId !== null) this.#settle(itemId, answerId, receipt);
    if (early !== null) this.#ended(write, early);
    return write.undoRequested && early?.state !== "dropped" && early?.state !== "cancelled";
  }

  // hera's replay of `write` whose hold it no longer keeps (`due_at` null):
  // the hold ended long ago, so the write can no longer be undone and shows
  // no countdown. An answer, a Reply and a held Chat settle by their receipt
  // when that is final, and otherwise stay `sending` until a sync settles
  // them; any other write is over, and its items leave `sending`. The strip
  // shows the receipt's text, or the write's own line, as an outcome for
  // 2 s, unless a newer write's Undo strip is live.
  #acceptedLongAgo(write: TrackedWrite, accepted: HoldAccepted): void {
    const receipt = accepted.receipt;
    write.target = accepted.target;
    this.#takeEarlyEnd(accepted.hold_id);
    // hera's line takes the device's place, unless a purge has withheld the write's (C1.6).
    const heras = receipt === null || write.line === write.withheldLine ? null : receipt.text;
    if (heras !== null) write.line = heras;
    const itemId = write.marks[0], answerId = write.byReceipt ? write.answerId : null;
    if (receipt !== null && FINAL_RECEIPTS.has(receipt.state) && itemId !== undefined && answerId !== null) {
      this.#settle(itemId, answerId, receipt);
      return;
    }
    if (write.byReceipt) this.#forget(write);
    else this.#end(write);
    // The device's own line, shown as the outcome, is withheld at a purge as the write's would be.
    if (!this.#undoStripIsLive(null)) this.#showOutcome(write.line, "neutral", accepted.target, heras === null ? write.withheldLine : null);
  }

  // The end kept for the hold `holdId`, which is then kept no longer, or null.
  #takeEarlyEnd(holdId: string): Hold | null {
    const early = this.#earlyEnds.get(holdId) ?? null;
    this.#earlyEnds.delete(holdId);
    this.#trimEarlyEnds();
    return early;
  }

  // Keeps `hold`, an end that names no write the flow tracks, for the 202
  // that may yet name its hold, as the newest of those kept. That 202 is a
  // write's own, or one a chat's model hands over once it has it (`track`):
  // the flow tracks no write for a message a chat sends by `call`, so with a
  // hold of 0 s the end comes first as a rule, at a moment when nothing here
  // waits for a 202. A closed flow keeps none.
  #keepEarlyEnd(hold: Hold): void {
    if (this.#closed) return;
    this.#earlyEnds.delete(hold.hold_id);
    this.#earlyEnds.set(hold.hold_id, hold);
    this.#trimEarlyEnds();
  }

  // Lets go of the oldest ends kept beyond the newest 32, but of none while
  // a 202 is awaited here, which any of them may be the end of.
  #trimEarlyEnds(): void {
    if (this.#keepsEveryEnd()) return;
    for (const holdId of [...this.#earlyEnds.keys()]) {
      if (this.#earlyEnds.size <= ENDS_KEPT) return;
      this.#earlyEnds.delete(holdId);
    }
  }

  // Whether every end that names no write of the flow's is kept: while a
  // write waits for its 202, and while a message of the outbox is on its
  // way, whose hold the flow tracks only once its 202 is in hand.
  #keepsEveryEnd(): boolean {
    return this.#messagesOut.size > 0 || this.#writes.some((write) => write.awaitsAcceptance);
  }

  // Asks hera to drop `write`'s hold, and settles the device's side by its
  // answer. A 2xx says hera dropped it, whether or not its body can be read.
  // hera's own 409, `hold_applied`: the hold took effect, and the write
  // settles as an applied hold's does. hera's own 404, `hold_not_found`: hera
  // holds nothing for it, so no end or receipt will come, and it ends, the
  // text it carried back in its sheet, and the cancel of a chat's tracked
  // hold run. Any other refusal of hera's is of the
  // request itself, and a DELETE that got no answer of hera's may not have
  // reached it, as one a proxy answered did not, whatever the status: the
  // hold stands, and hera types the answer when it is due. So the strip
  // offers the write's Undo again while the hold is in its window
  // (`offerUndoAgain`), under hera's line, or `Offline` where hera said
  // nothing; the hold's end settles it otherwise.
  async #cancel(write: TrackedWrite): Promise<UndoOutcome> {
    const holdId = write.holdId;
    if (holdId === null) return WAITING;
    write.undoRequested = true;
    const reply = await this.call(() => cancelHold(holdId));
    return this.#changing((): UndoOutcome => {
      switch (reply.type) {
        case "accepted":
        case "unreadable":
          this.#cancelled(write);
          return UNDONE;
        case "refused": {
          // A refusal that is not hera's own says nothing of the hold: `Offline`, as for a DELETE that got no answer.
          const heras = isHerasOwn(reply.refusal), line = heras ? reply.refusal.error.reason : OFFLINE_LINE;
          if (heras && reply.status === 409) {
            this.#settleApplied(write);
          } else if (heras && reply.status === 404) {
            this.#end(write);
            this.#dropped(write, L.notSentSend);
            this.#putBackDraft(write, null);
            this.#cancelRuns(write);
          } else {
            write.undoRequested = false;
            this.#offerUndoAgain(write, line);
            return refused(line);
          }
          this.#showLate(line, "neutral", write.target, write);
          return reply.status === 404 ? UNDONE : refused(line);
        }
        case "lost":
        case "unsent": {
          const line = reply.type === "unsent" ? unsentLine(reply, OFFLINE_LINE) : OFFLINE_LINE;
          write.undoRequested = false;
          this.#offerUndoAgain(write, line);
          return refused(line);
        }
        case "dropped":
          return NOTHING;
      }
    });
  }

  // The Undo of `write` did not reach hera, or hera refused it for itself:
  // the hold stands. While the write is tracked, its hold known and in its
  // window, the strip offers its Undo again under `line`, which says why the
  // first did not take, until the hold's `due_at`: a DELETE is safe to
  // repeat, and without the button a phone has no way left to stop the
  // answer. Past the window `line` shows for 2 s with no Undo. Neither
  // replaces another write's live Undo strip. The line names no title, so
  // nothing of it is withheld at a purge.
  #offerUndoAgain(write: TrackedWrite, line: string): void {
    if (this.#undoStripIsLive(write)) return;
    const holdId = write.holdId;
    if (holdId === null || !this.#isTracked(write) || !write.inWindow(this.#deps.now())) {
      this.#showOutcome(line, "neutral", write.target);
      return;
    }
    this.#show({ text: line, undoable: true, tone: "neutral", target: write.target, untilMs: write.dueAtMs, holdId }, write, null);
  }

  // A time of hera's that the flow compares with the device's now, a hold's `due_at` or a sync's `server_time`, on the device's clock (FlowDeps'
  // `onDevice`): null for none, and for a text that is no wire time. It is the flow's one reading of such a time: what it gives is the device's own
  // arithmetic from there on, in `inWindow`, in `tick`, in the strip's `untilMs` and its bar.
  #heras(wireTime: string | null): number | null {
    const moment = wireTime === null ? null : parseWireTime(wireTime);
    const onDevice = this.#deps.onDevice;
    return moment === null || onDevice === undefined ? moment : onDevice(moment);
  }

  // What `item`, as of hera's `serverMs`, says of `write`, an answer whose
  // hold the device does not know: held, past its hold, or not hera's at all,
  // which only a sync served at least 60 s after the request began can say.
  // A lost answer that is let go so, with no Undo asked, shows C11.1's
  // `risky_outbox` line, which says to answer the item when hera is heard,
  // but only where the item carries no answer: one that carries another's,
  // as another window's of this browser, is not John's to answer again, and
  // the write goes with nothing said.
  #learn(write: TrackedWrite, item: Item, serverMs: number | null): void {
    const answer = item.answer;
    if (answer === null || answer.answer_id !== write.answerId) {
      if (serverMs === null || write.requestedAtMs === null || serverMs < write.requestedAtMs + LOST_BOUND_MS) return;
      this.#end(write);
      // What the strip said of it while the device could not tell is over: its item carries another's answer, or the line below takes its place.
      this.#letGoNotSent(write.target);
      if (answer === null && !write.undoRequested) {
        // hera never took it. Of an answer that is said plainly, and where its question stands; any other says C11.1's line, as before.
        const why = item.stream === null ? L.neverReachedHera : L.neverReachedHeraBack;
        if (write.named !== null) this.#showNotSent(write, (said, title) => L.answerNotSent(said, title, why), true);
        else if (!this.#undoStripIsLive(null)) this.#showOutcome(L.riskyOutbox, "neutral", item.id);
      }
      return;
    }
    // hera has the answer after all: the line that said it may not have been sent says so no more.
    this.#letGoNotSent(write.target);
    if (answer.hold_id !== null) {
      this.#takeHold(write, answer.hold_id, this.#heras(answer.due_at));
      return;
    }
    // Past its hold: it can no longer be undone, and its receipt settles it.
    this.#forget(write);
    if (!write.undoRequested) return;
    // The Undo comes too late, and the strip says so. A receipt that is final already settles the answer here.
    if (FINAL_RECEIPTS.has(answer.receipt.state)) {
      this.#settleSheet(write, answer.receipt);
      this.#stopSending(write);
    }
    this.#showOutcome(L.tooLateToUndo, "neutral", item.id);
  }

  // `write`, whose hold the device did not know, learns the hold hera keeps
  // it under, which is the flow's own from now on; a write whose Undo waits
  // is undone at once, as it would have been when its 202 came back. A
  // Digest, whose hold a frame named on the chat of its steward's session,
  // names that chat from now on, as after its 202; and one John has not
  // asked to undo is held as its 202 would have said: the strip offers its
  // Undo until the hold is due, under the Digest's own line, unless the hold
  // is past its window already or another write's Undo strip is live.
  //
  // A write that settles by its hold's end, and not by a receipt, takes what
  // is already known of that end with the hold, as it would with its 202
  // (`accept`): the frame of an end that named no write of the flow's was
  // kept (`keepEarlyEnd`), and no other will come. The write then settles as
  // that end says, at once, and its strip offers no Undo; and the Undo John
  // asked for is sent unless the hold ended dropped or cancelled, which
  // leaves nothing to undo. Of the writes that take a hold here, that is a
  // Digest alone: an answer, a Reply and a held Chat settle by their receipt
  // whatever their hold came to.
  #takeHold(write: TrackedWrite, holdId: string, dueAtMs: number | null): void {
    if (!write.holdUnknown) return;
    write.holdUnknown = false;
    write.holdId = holdId;
    write.dueAtMs = dueAtMs;
    this.#ownHolds.add(holdId);
    if (write.chat !== null) write.target = write.chat;
    const early = write.byReceipt ? null : this.#takeEarlyEnd(holdId);
    if (early !== null) this.#ended(write, early);
    if (write.undoRequested) {
      if (early?.state !== "dropped" && early?.state !== "cancelled") void this.#cancel(write);
    } else if (write.chat !== null && this.#isTracked(write) && write.inWindow(this.#deps.now()) && !this.#undoStripIsLive(write)) {
      this.#show({ text: write.line, undoable: true, tone: "neutral", target: write.target, untilMs: dueAtMs, holdId }, write);
    }
  }

  // Drops each write other than an answer, a Reply or a held Chat whose
  // hold is unknown, one whose Undo waits for a sync or a lost Digest, once
  // it is `atMs`, at least 60 s after its request began: hera holds nothing
  // of it any more, and the drop shows nothing new. `atMs` is the time a
  // sync was served at (`holdsChanged`), or the device's clock at a tick
  // (`tick`), whichever comes first: the request's start is the device's
  // clock's either way, and the minute is the one `inWindow` counts. An
  // answer, a Reply and a held Chat are let go by what their item says
  // alone, on a sync's page (`itemsChanged`) or by a live stream that has
  // brought it no answer (`streamHeard`), never here.
  #dropUnheld(atMs: number): void {
    for (const write of [...this.#writes]) {
      if (!write.holdUnknown || write.byReceipt) continue;
      if (write.requestedAtMs !== null && atMs >= write.requestedAtMs + LOST_BOUND_MS) this.#end(write);
    }
  }

  // `write`'s hold ended as `hold` says, unless the write has settled already.
  #ended(write: TrackedWrite, hold: Hold): void {
    if (!this.#isTracked(write)) return;
    if (hold.state === "applied") {
      this.#settleApplied(write);
    } else if (hold.state === "cancelled") {
      this.#cancelled(write);
    } else if (hold.state === "dropped") {
      const why = hold.reason?.text ?? null;
      this.#end(write);
      this.#dropped(write, why ?? L.notSentSend);
      this.#putBackDraft(write, why);
      if (why !== null && !this.#undoStripIsLive(null)) this.#showOutcome(why, "neutral", hold.target);
      // Behind a newer write's Undo nothing is said here: whether an answer's drop is to be said the item says, by whether it closed and why.
      else if (write.byReceipt) this.#droppedBehind.push(write);
    }
  }

  // `write`'s hold took effect: it can no longer be undone, and the items of
  // a write other than an answer, a Reply or a held Chat leave `sending`;
  // those leave when their receipt settles. The hold of a chat's message is
  // remembered as applied, for the drop hera may still tell of it
  // (`holdsChanged`). A write that has settled already is left as it is.
  //
  // And the strip's line of a write that settles by its receipt stays past
  // the hold (`keepLine`): the write is tracked no more, and its outcome is
  // still to come.
  #settleApplied(write: TrackedWrite): void {
    if (!this.#isTracked(write)) return;
    const strip = write.byReceipt && this.#stripOwner === write ? this.#shown : null, withheld = this.#shownWithheld;
    this.#forget(write);
    if (strip !== null) this.#keepLine(write, strip, withheld);
    // A flag's items stay on their way until her word of them has come: the frame of the hold comes before theirs (`#letFlagsGo`).
    if (write.session !== null) write.overAtMs = this.#deps.now();
    else if (!write.byReceipt) this.#stopSending(write);
    if (write.message !== null && write.holdId !== null) this.#appliedMessageHolds.add(write.holdId);
  }

  // `write` is dropped on hera, on John's Undo: its items leave `sending`,
  // its strip clears, the text it carries goes back into its sheet, and the
  // cancel of a chat's tracked hold runs, once, whether hera's answer to the
  // DELETE or the hold's end says so first.
  #cancelled(write: TrackedWrite): void {
    if (!this.#isTracked(write)) return;
    this.#end(write);
    this.#dropped(write, L.notSentSend);
    this.#putBackDraft(write, null);
    this.#cancelRuns(write);
  }

  // The cancel of `write`, the hold of a chat's message (`track`), runs
  // once the change under way has been published, and never again.
  #cancelRuns(write: TrackedWrite): void {
    const tell = write.message?.onCancel ?? null;
    if (write.message === null || tell === null) return;
    write.message.onCancel = null;
    this.#after.push(tell);
  }

  // `write`'s hold, which hera placed, was dropped or cancelled: it is not
  // placed, `line` saying so when its 202 comes back after, and its message
  // id, a Reply's or a held Chat's, is bound on hera, so that it never goes
  // again, nor stays kept for Chat about this.
  #dropped(write: TrackedWrite, line: string): void {
    if (write.notPlaced === null) write.notPlaced = line;
    const messageId = write.answerId, itemId = write.marks[0];
    if (messageId === null || (write.op !== "reply" && write.op !== "chat")) return;
    this.#bound.add(messageId);
    if (itemId !== undefined && this.#unsentChats.get(itemId)?.messageId === messageId) this.#unsentChats.delete(itemId);
  }

  // The answer `answerId` to `itemId` settled with `receipt`: its writes
  // leave `sending` and can no longer be undone, the text a Reply or a No,
  // then chat carries goes back into its sheet or for good by the receipt's
  // state, and no other write on the item is touched. One that settled on
  // `sent` is watched on for the receipt the steward's turn leaves, but for
  // a form's chosen step, a limit menu's taken row and pi-warden's dialog
  // answered Yes, each final as it stands (`isSentForGood`).
  //
  // A receipt that says hera's walk of a task list's review stopped is not
  // an outcome of 2 s: it is said as the line of an answer that did not
  // go, standing (`showStopped`).
  //
  // Any other line gives way to a newer write's live Undo, and is said no
  // more: the item says what became of its answer, on its row where it is
  // in the list. But of an answer that went nowhere and whose item closed
  // with it, `item` as the sync that brought the receipt shows it, no row is
  // left to say so: that waits behind the Undo, and stands as a stopped
  // walk's line does (`showItsClose`; CC-236).
  #settle(itemId: string, answerId: string, receipt: Receipt, item: Item | null = null): void {
    const settling = this.#onTheirWay.find((write) => write.answerId === answerId);
    for (const write of new Set([...this.#onTheirWay, ...this.#writes])) if (write.answerId === answerId) this.#settleSheet(write, receipt);
    this.#onTheirWay = this.#onTheirWay.filter((write) => write.answerId !== answerId);
    for (const write of this.#writes.filter((one) => one.answerId === answerId)) this.#forget(write);
    if (receipt.state === "sent" && !isSentForGood(receipt)) this.#awaitingSteward.set(answerId, itemId);
    const stopped = walkEnded(receipt);
    if (stopped !== null) {
      this.#showStopped(itemId, () => stopped);
      return;
    }
    if (receipt.text === null) return;
    if (!this.#undoStripIsLive(null)) this.#showOutcome(receipt.text, toneOf(receipt), itemId);
    else if (item !== null && settling !== undefined) this.#showItsClose(settling, item, receipt);
  }

  // The answer `write`, a Reply and a held Chat among them, is over, and its
  // item closed with it, as `item` shows: where it went nowhere, that is said
  // once the strip is free (`ofItsClose`, `showStopped`), after what named it
  // at its tap. One sent from the outbox keeps no name of its own, and is
  // named as the item names its option now; a Reply and a held Chat name no
  // option, and are said by their own words.
  #showItsClose(write: TrackedWrite, item: Item, receipt: Receipt): void {
    const compose = ofItsClose(item, receipt);
    if (compose === null) return;
    const named = write.named ?? (write.key !== null ? namedOf(item, write.key) : namedAs(write.op === "chat" ? L.chatAction : L.reply, item));
    this.#showStopped(item.id, compose, named);
  }

  // hera's word `text` of how far the sending of the answer `answerId` to
  // `itemId` has come (`progressOf`; CC-176), where that answer is a write
  // of the flow's on its way: the bar of the item says it from now, in the
  // place of `Sending {key}` (`marksNow`), and so does the strip, in the
  // place of the write's own line and then of her word before, each for
  // AFTER_HOLD_MS from its coming as the write's line is kept past its hold
  // (`keepLine`): so the strip is never empty while she goes on saying, and
  // is empty that long after a word that nothing followed. The outcome
  // takes the last word's place, as it takes the write's line.
  //
  // She sends the answer, so its hold is over, whatever the device's clock
  // reads and though the frame of the hold's end has not come: a strip that
  // still offers its Undo lets it go as at an applied hold.
  //
  // No word takes the place of a line that is not this write's: another
  // write's, with its Undo or after it, an outcome in its 2 s, a line that
  // says an answer did not go. Such a line has its time, and the next word
  // comes into the strip once it is free. And a line that waits to say an
  // answer did not go waits for no word of this: her word that stands
  // gives it the strip at her next, and none comes while it waits or
  // stands.
  #progressed(itemId: string, answerId: string, text: string): void {
    const write = this.#onTheirWay.find((one) => one.answerId === answerId && one.marks.includes(itemId));
    if (write === undefined) return;
    write.progress = text;
    if (this.#stripOwner === write) this.#settleApplied(write);
    const kept = this.#keptLine, own = kept !== null && kept.write === write && this.#shown === kept.strip;
    if (this.#owed.length > 0) {
      if (own) this.#clearStrip();
      return;
    }
    if (this.#shown !== null && !own) return;
    const strip: Strip = { text, undoable: false, tone: "neutral", target: write.target, untilMs: this.#deps.now() + AFTER_HOLD_MS, holdId: null };
    this.#show(strip, null, null);
    this.#keptLine = { strip, write };
  }

  // `item`, a steward's question whose answer of this device's settled on
  // `sent`, as a sync shows it now. While the receipt is `sent` still,
  // nothing: the steward has not had its turn. Once it has moved on, the
  // receipt's line shows for 2 s, unless a newer write's Undo strip is live,
  // and the answer is watched no longer. An item that no longer holds that
  // answer, another having taken its place, says nothing of it, and it is
  // let go.
  #stewardSettled(item: Item): void {
    for (const [answerId, itemId] of [...this.#awaitingSteward]) {
      if (itemId !== item.id) continue;
      const answer = item.answer;
      if (answer === null || answer.answer_id !== answerId) {
        this.#awaitingSteward.delete(answerId);
        continue;
      }
      const receipt = answer.receipt;
      if (receipt.state === "sent" || !FINAL_RECEIPTS.has(receipt.state)) continue;
      this.#awaitingSteward.delete(answerId);
      if (receipt.text !== null && !this.#undoStripIsLive(null)) this.#showOutcome(receipt.text, toneOf(receipt), item.id);
    }
  }

  // A sync showed `item`. Where it is a Positron item now and an answer to
  // it waits in the outbox under another title than its id, the title its
  // asker had while the item was a personal one, the store's entry is
  // rewritten under the item's id, and the outbox read again: the store
  // holds no text of a Positron item (C1.6; the design, 7.3). A store that
  // cannot be written keeps the title, and the next sync asks again.
  #withholdQueuedTitle(item: Item): void {
    if (!item.positron || !this.#waiting.answers.some((entry) => entry.target === item.id && entry.title !== item.id)) return;
    void this.#inOutbox(() => this.#deps.outbox.withholdTitle(item.id), () => undefined);
  }

  // Reply and held Chat: the tap and the call

  // The tap of a Reply or a held Chat on `item`, up to its line on the strip:
  // `reply` says in which order it is refused. `kept` is the text a refusal
  // keeps in the item's sheet, with its form, null for Chat about this;
  // `escape` why the item's escape is not this call's, null when it is;
  // `line` words the write's line on the strip for the item it is given;
  // `unfit` is what the text's own rule says of the text, a Reply's of
  // 2,000 or a typed answer's own, null for a text that may go and for
  // none. The write begun is of op `op`, with no message id yet: the digest
  // it goes with decides it. With `wait`, a tap that only hera's reach
  // stands against is not refused where the page is on its way to her: it
  // waits (`#arrived`).
  #dialogTap(asked: DialogAsked, wait: false): DialogTap;
  #dialogTap(asked: DialogAsked, wait: true): DialogTap | Waits;
  #dialogTap(asked: DialogAsked, wait: boolean): DialogTap | Waits {
    const { item, op, kept, escape, line, unfit } = asked;
    if (this.#closed) return { type: "done", result: refused(L.deviceRevoked) };
    const covered = digestDocument(item);
    const against = this.#dialogRefusal(item, escape, unfit);
    // Nothing of the device's own stands against it, and hera is not heard: it waits where the page is on its way to her, and is `Not sent` where it is not.
    const until = against === null && covered !== null && wait ? this.#arriving() : null;
    if (until !== null) return { type: "waits", until };
    const why = against ?? (this.#deps.offline() ? L.notSentSend : null) ?? (covered === null ? L.answerInThePane : null);
    if (why !== null || covered === null) {
      const refusal = why ?? L.answerInThePane;
      return { type: "done", result: kept === null ? refused(refusal) : this.#keepRefused(kept.text, item, kept.form, refusal) };
    }
    const write = new TrackedWrite([item.id], null, null, item.id, op);
    write.withheldLine = withheldLineOf(item, line);
    write.purgesAtTap = this.#purges;
    write.positronText = item.positron || this.#drafts.get(item.id)?.positron === true;
    this.#begin(write, line(item));
    return { type: "begun", write, covered, holdMs: this.#deps.holdMs() };
  }

  // The line the device refuses a Reply or a held Chat on `item` with before
  // anything is sent and whatever hera's reach, in their order, null when it
  // has nothing against it (`dialogTap` then judges hera's reach): `escape`, the
  // item's escape's refusal, comes after an unknown value and before the
  // item's own checks, and `unfit`, what the text's rule says of the text,
  // null for a text that may go and for Chat about this, which takes none,
  // after them.
  #dialogRefusal(item: Item, escape: string | null, unfit: string | null): string | null {
    if (hasUnknownValues(item)) return L.answerInThePane;
    if (escape !== null) return escape;
    if (!deviceCanAct(item)) return L.answerInThePane;
    if (unfit !== null) return unfit;
    const waits = this.#queuedLine(item.id);
    if (waits !== null) return waits;
    const first = this.#onTheirWay.find((write) => write.marks.includes(item.id)) ?? this.#arrivingAt(item.id);
    return first === undefined ? null : first.line;
  }

  // The digest of `covered` could not be computed, so `write`, a Reply or a
  // held Chat on `item`, was never sent: it is over, the text it would have
  // carried is kept with `Answer in the pane.`, and the strip says so for
  // 2 s, unless John asked to undo it meanwhile.
  #undigested(write: TrackedWrite, item: Item, kept: { text: string; form: SheetForm } | null): FlowResult {
    this.#end(write);
    if (!write.undoRequested) this.#showLate(L.answerInThePane, "neutral", item.id, write);
    // A Positron item's text is not kept after a purge that came inside the tap (C1.6).
    if (kept === null || this.#purgedSince(write)) return refused(L.answerInThePane);
    return this.#keepRefused(kept.text, item, kept.form, L.answerInThePane);
  }

  // `write` goes as `draft`: under its message id, carrying it, the draft
  // kept in its item's sheet while the call is out; and gives the draft it
  // carries. After a purge that came inside the tap of a write whose text is
  // a Positron item's, it goes under the id all the same, but carries
  // nothing, and no draft is set: null (C1.6).
  #carry(write: TrackedWrite, draft: SheetDraft): SheetDraft | null {
    write.answerId = draft.messageId;
    if (this.#purgedSince(write)) return null;
    this.#setDraft(draft, write.target);
    write.sheet = draft;
    return draft;
  }

  // Whether a purge of Positron text came since the tap of `write`, a Reply
  // or a held Chat whose text is a Positron item's: the purge found nothing
  // of this write to forget, so nothing of it is set after it.
  #purgedSince(write: TrackedWrite): boolean {
    return write.positronText && this.#purges !== write.purgesAtTap;
  }

  // Sends `write`, a Reply or a held Chat under `messageId`, by the call
  // `endpoint` builds, and settles what comes back, as both are settled
  // (`reply`, `heldChat`). hera's 202 binds the id, drops `draft`, the text
  // the write carries, null for Chat about this, and the unsent id kept for
  // the item, and starts the hold. hera's refusal ends the write and keeps
  // the text under the same id with its `error.reason`, as it stands,
  // whatever its code, and 409 `item_changed` has the item read again. A 2xx
  // that cannot be read drops the text and the kept id and settles
  // uncertain, after which the sheet closes, since the text may have been
  // typed. A call that gets no answer keeps the text and the id with `Not
  // sent \u00B7 Send` and ends, or, when John asked to undo it meanwhile, waits
  // for a sync. One that was never sent keeps them with `Answer in the
  // pane.`, or with `Store could not be read.` where the journal could not
  // keep its id. A refusal's line and `Not sent \u00B7 Send` show on the
  // strip for 2 s for a write that carries a sheet's text, but for hera's 422
  // `confirm_command`, whose question is the sheet's to ask: the strip then
  // reads `Not sent \u00B7 Send`. A 202 that is hera's replay of a write whose
  // receipt is final is not held: refused where the receipt put the text
  // back, else uncertain.
  async #sendDialog(write: TrackedWrite, messageId: string, endpoint: () => Endpoint<HoldAccepted>, draft: SheetDraft | null): Promise<DialogOutcome> {
    const itemId = write.target;
    const came = (result: FlowResult, accepted: HoldAccepted | null = null, code: string | null = null): DialogOutcome => ({ result, accepted, code });
    // The text and the unsent id go: hera took the write.
    const release = (): void => {
      if (draft !== null) this.#dropDraft(itemId, messageId);
      if (this.#unsentChats.get(itemId)?.messageId === messageId) this.#unsentChats.delete(itemId);
    };
    const reply = await this.call(endpoint);
    switch (reply.type) {
      case "accepted": {
        const accepted = reply.value, receipt = accepted.receipt;
        const undoNow = this.#changing(() => {
          this.#bound.add(messageId);
          release();
          return this.#accept(write, accepted);
        });
        if (undoNow) await this.#cancel(write);
        // Not held, though hera took it: its hold was dropped as the 202
        // came, by the Undo John asked for during the call or otherwise, or
        // the 202 is a replay whose receipt is final. Its line shows, and the
        // screens neither close nor push as if it were placed.
        if (write.notPlaced !== null) return came(refused(write.notPlaced));
        if (!accepted.replayed || receipt === null || !FINAL_RECEIPTS.has(receipt.state)) return came({ type: "held", holdId: accepted.hold_id }, accepted);
        // A receipt that put the text back refuses with its line, and the
        // sheet stays open on the draft. Any other final receipt may have
        // left the text in the pane (C3.3): no draft is kept, and the sheet
        // closes on uncertain, the receipt's line on the strip.
        if (TEXT_BACK.has(receipt.state)) return came(refused(receipt.text ?? L.notSentSend));
        if (receipt.text !== null) return came({ type: "uncertain", line: receipt.text });
        return came(this.#changing(() => this.#showUncertain(L.uncertain, "warning", write.target, write)));
      }
      case "refused": {
        const { code, reason } = reply.refusal.error;
        this.#changing(() => {
          this.#end(write);
          this.#keepUnsent(write, reason);
          // hera's `Send as a command?` is the sheet's to ask: the strip, which stays once the sheet is closed, says only that nothing was sent.
          this.#showUnsent(write, code === "confirm_command" ? L.notSentSend : reason);
        });
        // hera's `item_changed`: the item is read again, so that the draft of one that is now Positron's is kept as such (C1.6).
        if (code === "item_changed") await this.#readItemAgain(itemId, write.purgesAtTap);
        this.#tellIfChanged(reply, itemId);
        return came(refused(reason), null, code);
      }
      case "unreadable":
        return came(this.#changing(() => {
          release();
          return this.#unreadable(write);
        }));
      case "lost":
        return came(this.#changing(() => {
          if (write.undoRequested) {
            this.#keepUnsent(write, OFFLINE_LINE);
            return this.#awaitSync(write, OFFLINE_LINE, "neutral");
          }
          return this.#endUnsent(write, L.notSentSend);
        }));
      case "unsent":
        return came(this.#changing(() => this.#endUnsent(write, unsentLine(reply, L.answerInThePane))));
      case "dropped":
        return came(this.#changing(() => {
          this.#end(write);
          return refused(L.deviceRevoked);
        }));
    }
  }

  // `write`, a Reply or a held Chat no 202 answered, is over: the text it
  // carried stays in its sheet under the same message id with `line`, which
  // the strip shows too, and it is refused with it.
  #endUnsent(write: TrackedWrite, line: string): FlowResult {
    this.#end(write);
    this.#keepUnsent(write, line);
    this.#showUnsent(write, line);
    return refused(line);
  }

  // Shows `line`, why `write` was not sent, on the strip for 2 s, where it
  // carries a sheet's text and no newer write's Undo strip is live: the strip
  // that read `Replied \u00B7 {title} \u00B7 Undo` never just goes, as it would
  // once John closed the sheet during the call. Chat about this, which
  // carries none, leaves the line to the screen that asked, so that it shows
  // once.
  #showUnsent(write: TrackedWrite, line: string): void {
    if (write.sheet !== null) this.#showLate(line, "neutral", write.target, write);
  }

  // hera refused a write to the item `itemId`: where it did so because the
  // item changed (409 `item_changed`), whoever shows the item is told, once
  // the refusal has been taken, so that the item is read again and what is
  // on screen is no longer taken for what hera holds. A closed flow tells no
  // one. What a listener throws is not the flow's.
  #tellIfChanged(reply: { status: number; refusal: Refusal }, itemId: string): void {
    if (this.#closed || reply.status !== 409 || reply.refusal.error.code !== "item_changed") return;
    try {
      this.#deps.onItemChanged?.(itemId);
    } catch {
      // The write's outcome stands.
    }
  }

  // Reads the item `itemId` again after hera's 409 `item_changed` on a Reply
  // or a held Chat (C3.3), for what it says of the item's draft: where the
  // copy, one with its text, is a Positron item's, the draft is a Positron
  // draft from then on, in memory until the purge. A read that brings
  // nothing, or a withheld copy, leaves the draft as the flow held it.
  //
  // The read belongs to the tap that led to it, whose count of purges is
  // `purgesAtTap`: a Positron item's draft is kept only while no purge has
  // come since that tap, during its POST or during this read, since a read
  // begun before a purge keeps nothing when it returns after it (C1.6). A
  // count taken as the read begins would let through the purge of a page
  // hidden while the POST was out. After such a purge the item's draft,
  // which that purge did not know for a Positron item's, goes from the sheet
  // and from the store, as the purge would have taken it.
  async #readItemAgain(itemId: string, purgesAtTap: number): Promise<void> {
    const reply = await this.call(() => readItem(itemId));
    if (reply.type !== "accepted") return;
    const item = reply.value.item;
    if (item.id !== itemId || item.withheld || !item.positron) return;
    this.#changing(() => {
      if (this.#purges !== purgesAtTap) this.#dropDraft(itemId);
      else this.#turnPositron(itemId);
    });
  }

  // The message id Chat about this on `itemId` goes under, written against
  // `digest` (C3.3): the one kept for the item while its digest is the same
  // and hera has bound no 202 to it, so that a Chat about this that hera took
  // though its call came back with no answer goes again under its id and
  // hera replays it; else a new one, kept from now on.
  #unsentChatId(itemId: string, digest: string): string {
    const kept = this.#unsentChats.get(itemId);
    if (kept !== undefined && kept.digest === digest && !this.#bound.has(kept.messageId)) return kept.messageId;
    const messageId = this.#newId();
    this.#unsentChats.set(itemId, { messageId, digest });
    return messageId;
  }

  // The sheet's drafts (C3.3, S9.5, C1.6)

  // Looks for a text an earlier visit left for `item`'s sheet of `form`
  // (`sheetDraft`): in the store of drafts, then in the item's answer. What
  // it finds is kept as a draft, unless a draft was kept or dropped for the
  // item, a write began on it or the pairing ended while the store was read.
  async #look(item: Item, form: SheetForm): Promise<void> {
    const key = item.id + " " + form;
    if (this.#looks.has(key)) return;
    const look = { itemId: item.id };
    this.#looks.set(key, look);
    let stored: string | null = null;
    try {
      stored = await this.#deps.drafts.get(item.id);
    } catch {
      // A store that cannot be read holds no draft the flow can give back.
    }
    this.#changing(() => {
      if (this.#looks.get(key) !== look) return;
      this.#looks.delete(key);
      if (this.#closed || this.#drafts.has(item.id) || this.#isMarked(item.id)) return;
      const back = this.#undelivered(item, form), answer = this.#restorable(item.answer, form) ?? back;
      let text: string, line: string | null;
      if (answer !== null && answer.answer_id !== null && answer.text !== null) {
        this.#restored.add(answer.answer_id);
        text = stored ?? answer.text;
        // Why a question is back is said on its row and at its screen's head (item/notDelivered.ts): the words come back with no line of their own.
        line = answer === back ? null : answer.receipt.text;
      } else if (stored !== null && textFormOf(item) === form && (item.answer === null || TEXT_BACK.has(item.answer.receipt.state) || notDelivered(item) !== null)) {
        text = stored;
        line = null;
      } else {
        return;
      }
      this.#setDraft({ ...this.#newDraft(text, item, form), line }, item.id);
    });
  }

  // `answer` when it is this device's answer of `form`'s path, with its
  // text, whose receipt puts the text back, and whose text the flow has not
  // put back before; else null.
  #restorable(answer: Answer | null, form: SheetForm): Answer | null {
    const deviceId = this.#deps.deviceId;
    if (answer === null || answer.answer_id === null || answer.by !== "app" || deviceId === null || answer.device_id !== deviceId) return null;
    if (answer.path !== answerPathOf(form) || answer.text === null || !TEXT_BACK.has(answer.receipt.state)) return null;
    return this.#restored.has(answer.answer_id) ? null : answer;
  }

  // `item`'s answer when `item` is a question that came back, its answer not
  // delivered (item/notDelivered.ts; CC-167), and that answer was words of
  // his own by `form`'s path whose text hera serves and the flow has not put
  // back before; else null. hera tried that text and could not deliver it,
  // and the session still asks: the words are his to send again or to
  // change, so they stand in the question's field again, on whichever of
  // his devices he opens it, since the text is the item's own. A Positron
  // item's answer carries no text (C1.6), and gives none back.
  #undelivered(item: Item, form: SheetForm): Answer | null {
    const answer = item.answer;
    if (notDelivered(item) === null || answer === null || answer.answer_id === null || answer.by !== "app") return null;
    if (answer.path !== answerPathOf(form) || answer.text === null) return null;
    return this.#restored.has(answer.answer_id) ? null : answer;
  }

  // A new draft of `text` in `item`'s sheet of `form`, under a new message
  // id, with no line. It names no digest: the text has been sent against no
  // version yet, and the Send computes the digest of the version it goes
  // against (`sendingDraft`).
  #newDraft(text: string, item: Item, form: SheetForm): SheetDraft {
    return { form, text, messageId: this.#newId(), digest: "", line: null, positron: item.positron };
  }

  // The draft a text of `form` to `item` goes as, written against `digest`:
  // under the kept draft's message id while that draft is of `form`, of the
  // same digest and of the same text and hera has bound no 202 to it, else
  // under a new one, so that a text John edited after a lost call is never
  // sent under the id hera may have bound to the first (CC-18).
  #sendingDraft(text: string, item: Item, form: SheetForm, digest: string): SheetDraft {
    const kept = this.#drafts.get(item.id);
    const reused = kept !== undefined && kept.form === form && kept.digest === digest && kept.text === text && !this.#bound.has(kept.messageId);
    return { form, text, messageId: reused ? kept.messageId : this.#newId(), digest, line: null, positron: item.positron || kept?.positron === true };
  }

  // Keeps `text` in `item`'s sheet of `form` with `line`, the refusal's,
  // under the kept draft's message id while its text is the same, else a new
  // one, and refuses with `line`.
  #keepRefused(text: string, item: Item, form: SheetForm, line: string): FlowResult {
    const kept = this.#drafts.get(item.id);
    const from = kept !== undefined && kept.form === form ? kept : this.#newDraft(text, item, form);
    this.#setDraft({ ...from, text, messageId: from.text === text ? from.messageId : this.#newId(), line, positron: from.positron || item.positron }, item.id);
    return refused(line);
  }

  // Keeps the text `write` carried in its item's sheet, under the same message id, with `line`: no 202 bound the id.
  #keepUnsent(write: TrackedWrite, line: string): void {
    const draft = write.sheet, itemId = write.marks[0];
    if (draft !== null && itemId !== undefined) this.#setDraft({ ...draft, line }, itemId);
  }

  // Puts the text `write` carries back into its item's sheet as an unsent
  // draft, with `line`, under a new message id, since hera has bound the old
  // one: on an Undo, a dropped hold, and a receipt that puts it back (C3.3).
  // It goes back once.
  #putBackDraft(write: TrackedWrite, line: string | null): void {
    const draft = write.sheet, itemId = write.marks[0];
    if (draft === null || itemId === undefined) return;
    write.sheet = null;
    this.#bound.add(draft.messageId);
    this.#putBack(draft, itemId, line);
  }

  // `write`'s answer settled with `receipt`: the text it carries goes back
  // into its sheet when the receipt puts it back, else goes for good, from
  // the write and, under its message id, from the sheet.
  #settleSheet(write: TrackedWrite, receipt: Receipt): void {
    const draft = write.sheet, itemId = write.marks[0];
    if (draft === null || itemId === undefined) return;
    if (TEXT_BACK.has(receipt.state)) {
      this.#putBackDraft(write, receipt.text);
      return;
    }
    write.sheet = null;
    this.#dropDraft(itemId, draft.messageId);
  }

  // A sync showed `item`. A draft whose item is a Positron item now becomes
  // one. A draft whose message id the item's answer names was taken by hera
  // though its call came back with no answer: it goes, or, when the receipt
  // puts the text back, comes back under a new id with the receipt's `text`;
  // a Positron item's, whose text cannot be read back from its answer, is
  // kept aside until the receipt is final. A Chat about this's unsent id
  // that the item's answer names is bound likewise, and goes.
  #learnDraft(item: Item): void {
    if (item.positron) this.#turnPositron(item.id);
    const answer = item.answer, unsent = this.#unsentChats.get(item.id);
    if (unsent !== undefined && answer !== null && answer.answer_id === unsent.messageId) {
      this.#bound.add(unsent.messageId);
      this.#unsentChats.delete(item.id);
    }
    this.#learnTaken(item);
    const draft = this.#drafts.get(item.id);
    if (draft === undefined || answer === null || answer.answer_id !== draft.messageId) return;
    this.#bound.add(draft.messageId);
    if (draft.positron && !FINAL_RECEIPTS.has(answer.receipt.state)) {
      this.#taken.set(item.id, draft);
      this.#dropDraft(item.id, draft.messageId);
    } else if (TEXT_BACK.has(answer.receipt.state)) {
      this.#putBack(draft, item.id, answer.receipt.text);
    } else {
      this.#dropDraft(item.id, draft.messageId);
    }
  }

  // The draft hera took for `item`, kept aside, learns its fate: a final
  // receipt under its id puts it back into the sheet when it puts text back
  // and drops it otherwise; an answer that no longer names it, hera's hold
  // of it undone, puts it back; one that names another's drops it; anything
  // else keeps it. It comes back only into a sheet that holds no newer
  // draft.
  #learnTaken(item: Item): void {
    const taken = this.#taken.get(item.id), answer = item.answer;
    if (taken === undefined) return;
    let back: boolean;
    if (answer !== null && answer.answer_id === taken.messageId) {
      if (!FINAL_RECEIPTS.has(answer.receipt.state)) return;
      back = TEXT_BACK.has(answer.receipt.state);
    } else {
      back = answer === null;
    }
    this.#taken.delete(item.id);
    if (back && !this.#drafts.has(item.id)) this.#putBack(taken, item.id, answer?.receipt.text ?? null);
  }

  // `draft`, whose message id hera has bound, back into `itemId`'s sheet under a new one, with `line`.
  #putBack(draft: SheetDraft, itemId: string, line: string | null): void {
    this.#restored.add(draft.messageId);
    this.#setDraft({ ...draft, messageId: this.#newId(), line }, itemId);
  }

  // Keeps `draft` in `itemId`'s sheet, and its text in the store's draft
  // unless it is a Positron item's, whose store copy, one an earlier
  // personal draft left, goes instead (C1.6).
  #setDraft(draft: SheetDraft, itemId: string): void {
    this.#drafts.set(itemId, draft);
    this.#store(itemId, draft.text, draft.positron);
  }

  // Drops `itemId`'s draft, or only the one under `messageId`, and the store's copy, every time.
  #dropDraft(itemId: string, messageId?: string): void {
    const kept = this.#drafts.get(itemId);
    if (messageId !== undefined && kept !== undefined && kept.messageId !== messageId) return;
    this.#drafts.delete(itemId);
    this.#store(itemId, null, false);
  }

  // Writes `text` as `itemId`'s draft in the store, null for none; for a
  // Positron item's the store keeps nothing, and lets go of what it held.
  // What a look into the store would bring for the item is older than this
  // from now on, so its looks end. A write the store refuses, as every write
  // is once the pairing has ended, leaves a sheet's draft in memory, where
  // the flow keeps it anyway. The promise given settles when the store has
  // answered, and says whether it took the write: a chat's text has no
  // other place here, and is kept by whoever asked (`toStoredDraft`).
  #store(itemId: string, text: string | null, positron: boolean): Promise<boolean> {
    for (const [key, look] of [...this.#looks]) if (look.itemId === itemId) this.#looks.delete(key);
    return this.#deps.drafts.set(itemId, text, { positron }).then(() => true, () => false);
  }

  // `itemId`'s item is a Positron item now: its draft, and the text each
  // write on it carries, are a Positron item's from now on, in memory only,
  // and the store's copy goes. The hold of a message to it, a chat, is a
  // Positron chat's from now on, and its line, which the device composed
  // with the title the chat had as a personal one, reads as the chat
  // withheld once Positron text is purged (`track`).
  #turnPositron(itemId: string): void {
    for (const write of this.#writes) {
      if (write.message === null || write.message.positron || write.target !== itemId) continue;
      write.message.positron = true;
      write.withheldLine ??= L.messageTo(L.positronItem);
      if (this.#stripOwner === write && this.#shownWithheld === null && this.#shown?.text === write.line) this.#shownWithheld = write.withheldLine;
    }
    for (const write of [...this.#writes, ...this.#onTheirWay])
      if (write.marks.includes(itemId) && write.sheet !== null && !write.sheet.positron) write.sheet = { ...write.sheet, positron: true };
    const draft = this.#drafts.get(itemId);
    if (draft !== undefined && !draft.positron) this.#setDraft({ ...draft, positron: true }, itemId);
  }

  // Whether a write the flow tracks marks `itemId`.
  #isMarked(itemId: string): boolean {
    return [...this.#writes, ...this.#onTheirWay].some((write) => write.marks.includes(itemId));
  }

  // Other writes: the tap

  // The Digest of this flow's that is out for `steward`: tracked, and one
  // Undo can still take back (`inWindow`): on its way to hera with no 202
  // yet, held and before its `due_at`, or its call lost and its request less
  // than a minute old. Null once none is. The write keeps the steward's
  // name, since the 202 puts a chat in its `target`.
  #digestOut(steward: string): TrackedWrite | null {
    const nowMs = this.#deps.now();
    return this.#writes.find((write) => write.steward === steward && write.inWindow(nowMs)) ?? null;
  }

  // The write of this flow's that is out under the word `word` (`again` of
  // TrackedWrite): tracked, and one Undo can still take it back (`inWindow`):
  // on its way to hera with no 202 yet, held and before its `due_at`, or its
  // Undo waiting for a sync and its request less than a minute old. Null
  // once none is.
  #sameOut(word: string): TrackedWrite | null {
    const nowMs = this.#deps.now();
    return this.#writes.find((write) => write.again === word && write.inWindow(nowMs)) ?? null;
  }

  // The tap of the write `op` on `item`, up to its line on the strip: `write` says in which order it is refused.
  #writeTap(op: WriteOp, item: Item | null, wait: false): WriteTap;
  #writeTap(op: WriteOp, item: Item | null, wait: true): WriteTap | Waits;
  #writeTap(op: WriteOp, item: Item | null, wait: boolean): WriteTap | Waits {
    const done = (result: FlowResult): WriteTap => ({ type: "done", result });
    if (this.#closed) return done(refused(L.deviceRevoked));
    // A steward's Digest is sent once: while one of this flow's is out for
    // the steward, a second is refused with the first one's line, as a second
    // answer to an item on its way is. Nothing is begun, shown anew or sent,
    // and it is judged before hera's reach is, so that a repeat never puts
    // the Offline line in the place of a live Undo.
    if (op.type === "digest") {
      const out = this.#digestOut(op.steward);
      if (out !== null) return done(refused(out.line));
    }
    // Mark unread and a decision's undo are sent once too (the fix wave's
    // X11), and so are a steward question's More and Drop: a second for the
    // same item, or the same decision of the same steward, while one of
    // this flow's is out is refused with the first one's line, in the same
    // way and at the same place, before hera's reach is judged. A History
    // row, and an item on its own screen, stays with its control live from
    // hera's 202 until the hold falls due, and hera places a hold at every
    // POST: two holds, of which one Undo takes back only the second.
    const again = op.type === "unread" ? "unread:" + op.item.id : op.type === "undoDecision" ? "undo:" + op.steward + ":" + op.decision
      : (op.type === "more" || op.type === "drop") && item !== null ? op.type + ":" + item.id : null;
    if (again !== null) {
      const out = this.#sameOut(again);
      if (out !== null) return done(refused(out.line));
    }
    // What the strip names before hera's 202 names the write's `target`:
    // the item, a batch's first notice, the chat, the steward, the item
    // marked unread or flagged, or the item whose answer led to the decision
    // undone.
    const target = op.type === "readBatch" ? op.ids[0] ?? "" : op.type === "done" ? op.chat.id : op.type === "digest" ? op.steward
      : op.type === "unread" || op.type === "flag" ? op.item.id : op.type === "undoDecision" ? op.itemId : item?.id ?? "";
    const until = wait ? this.#arriving() : null;
    if (until !== null) return { type: "waits", until };
    if (this.#deps.offline()) return done(this.#refuse(OFFLINE_LINE, target));
    const holdMs = this.#deps.holdMs();
    if (op.type === "readBatch") {
      const ids = [...op.ids];
      const write = new TrackedWrite(ids, null, null, target, BATCH_OP);
      this.#begin(write, L.markedReadNotices(ids.length));
      return { type: "begun", write, covered: null, call: () => markReadBatch(ids, holdMs) };
    }
    if (op.type === "done") {
      // The chat is named by the op: its line is worded again for the chat withheld at a purge, as an item's is.
      const chat = op.chat, line = (of: Item): string => L.doneForNow(stripTitle(of));
      const write = new TrackedWrite([chat.id], null, null, chat.id, "done");
      write.withheldLine = withheldLineOf(chat, line);
      this.#begin(write, line(chat));
      return { type: "begun", write, covered: null, call: () => chatDone(chat.id, holdMs) };
    }
    if (op.type === "flag") {
      // Given at the press: hera flags the session from then, whenever the hold falls due (C8.31).
      const flagged = op.item, line = (of: Item): string => L.flagged(stripTitle(of)), givenAt = formatWireTime(this.#deps.now());
      const write = new TrackedWrite(marksOf(op, null, this.#deps.ofSession), null, null, flagged.id, "flag");
      write.session = flagged.asker.session_id;
      write.withheldLine = withheldLineOf(flagged, line);
      this.#begin(write, line(flagged));
      return { type: "begun", write, covered: null, call: () => flagItem(flagged.id, givenAt, holdMs) };
    }
    if (op.type === "digest") {
      // hera's hold of a Digest names the chat of the steward's session
      // (C3.4). The write marks no item and names none; where the op names
      // that session, and the flow knows its device, it keeps the chat's id,
      // by which a hold it gets no 202 for is known as its own (`places`),
      // and otherwise it is known by the hold its 202 names, and by nothing
      // else.
      const steward = op.steward;
      const write = new TrackedWrite([], null, null, steward, DIGEST_OP);
      write.steward = steward;
      write.chat = op.sessionId === null || this.#deps.deviceId === null ? null : CHAT_OF + op.sessionId;
      this.#begin(write, L.digestHeld(steward));
      return { type: "begun", write, covered: null, call: () => typeDigest(steward, holdMs) };
    }
    if (op.type === "unread") {
      // The item is named by the op, as the history holds it: its line names
      // the title where one shows, and is worded again for the item withheld
      // at a purge. It marks no item: hera's hold of `unread` names the item,
      // which stays marked read until the hold is applied (C3.3).
      const unread = op.item, line = (of: Item): string => L.markedUnread(shownTitle(of));
      const write = new TrackedWrite([], null, null, unread.id, "unread");
      write.again = again;
      write.withheldLine = withheldLineOf(unread, line);
      this.#begin(write, line(unread));
      return { type: "begun", write, covered: null, call: () => markRead(unread.id, false, null, holdMs) };
    }
    if (op.type === "undoDecision") {
      // hera's hold of a `D-n undo` names the chat of the steward's session
      // (C3.4), which the op does not carry. The write marks no item, and is
      // known by the hold its 202 names, and by nothing else (`places`).
      const { steward, decision } = op;
      const write = new TrackedWrite([], null, null, target, "undo-decision");
      write.again = again;
      this.#begin(write, L.decisionUndo(decision, steward));
      return { type: "begun", write, covered: null, call: () => undoDecision(steward, decision, holdMs) };
    }
    if (item === null) return done(this.#refuse(L.answerInThePane, target));
    const id = item.id, qId = item.native.q_id ?? shortId(id);
    const begun = (write: TrackedWrite, line: string, covered: JsonValue | null, call: (digest: string | null) => Endpoint<HoldAccepted>): WriteTap => {
      this.#begin(write, line);
      return { type: "begun", write, covered, call };
    };
    // A Mark read's and a Not a question's line names the item's title, as `line` words it for the title it is given.
    const read = (line: (title: string) => string, reason: "read" | "noise"): WriteTap => {
      const write = new TrackedWrite([id], null, null, id, "read");
      write.withheldLine = withheldLineOf(item, (of) => line(stripTitle(of)));
      return begun(write, line(stripTitle(item)), null, () => markRead(id, true, reason, holdMs));
    };
    switch (op.type) {
      case "read":
        return read(L.markedRead, "read");
      case "noise":
        return read(L.noise, "noise");
      case "more": {
        const write = new TrackedWrite([], null, null, id, "more");
        write.again = again;
        return begun(write, L.moreHeld(qId), null, () => moreCall(id, holdMs));
      }
      case "drop": {
        // A Drop is bound to the version shown: the device must be able to act on it and to digest it.
        const covered = deviceCanAct(item) ? digestDocument(item) : null;
        if (covered === null) return done(this.#refuse(L.answerInThePane, target));
        // It marks its item, as a Mark read does (J100, the owner's word of 2026-12-02: an entry he has dealt with leaves the
        // list at once): the question's row goes at the confirmed Drop and stands again where it stood at an Undo.
        const write = new TrackedWrite([id], null, null, id, "drop");
        write.again = again;
        return begun(write, L.dropHeld(qId), covered, (digest) => {
          if (digest === null) throw new Error("a Drop goes with the digest of the version shown");
          return dropCall(id, digest, holdMs);
        });
      }
    }
  }

  // The write's life

  // The tap, or the send of an entry of the outbox: `write` is tracked, the
  // items it marks are `sending`, and, unless `takesStrip` is false, the
  // strip shows `line`, with Undo, until hera says when the hold ends. Its
  // request begins now.
  #begin(write: TrackedWrite, line: string, takesStrip: boolean = true): void {
    write.line = line;
    write.requestedAtMs = this.#deps.now();
    // He answers the item again: nothing more is said of an answer of his to it that did not go. And any write of his to an item is his
    // dealing with it: its row says `Not sent` no more.
    if (write.answerId !== null) this.#letGoNotSent(write.target);
    for (const id of write.marks) {
      this.#returned.delete(id);
      this.#toSay.delete(id);
    }
    this.#writes.push(write);
    if (write.marks.length > 0) this.#onTheirWay.push(write);
    if (takesStrip) this.#show({ text: line, undoable: true, tone: "neutral", target: write.target, untilMs: null, holdId: null }, write);
  }

  // `write` is over: it is no longer tracked, and its item leaves `sending`.
  // A write that has settled already is left as it is.
  #end(write: TrackedWrite): void {
    if (!this.#isTracked(write)) return;
    this.#forget(write);
    this.#stopSending(write);
  }

  // `write` can no longer be undone or settled by its hold, and the strip no longer offers its Undo.
  #forget(write: TrackedWrite): void {
    this.#writes = this.#writes.filter((one) => one !== write);
    if (this.#stripOwner === write) this.#clearStrip();
  }

  // Whether `write` is still tracked: neither settled nor taken back.
  #isTracked(write: TrackedWrite): boolean {
    return this.#writes.includes(write);
  }

  // Lets go of the items of each flag of his (J272) whose hold is over, once hera's word of them has come: every item that the session has in the
  // stream bears her stamp. Her frames of them come one by one, and until the last a row of the session would stand again for a moment, at the list's
  // end, and may be told as news. And once she has been heard FLAG_HEARD_MS past that end, `heardMs` saying up to when every word of hers has been
  // taken: she could not write the flag, it has gone again, or the session has nothing in the stream to stamp. `heardMs` is null where nothing says how
  // far she is heard, and it goes no further while she is slow or out of reach.
  #letFlagsGo(heardMs: number | null): void {
    for (const write of [...this.#onTheirWay]) {
      if (write.session === null || write.overAtMs === null) continue;
      if (stampedAll(this.#deps.ofSession?.(write.session) ?? []) || (heardMs !== null && heardMs >= write.overAtMs + FLAG_HEARD_MS)) this.#stopSending(write);
    }
  }

  // `write` is no longer on its way: its item leaves `sending` unless another write on its way marks it.
  #stopSending(write: TrackedWrite): void {
    this.#onTheirWay = this.#onTheirWay.filter((one) => one !== write);
  }

  // The newest tracked write that `wanted` holds of, or null.
  #newest(wanted: (write: TrackedWrite) => boolean): TrackedWrite | null {
    for (let i = this.#writes.length - 1; i >= 0; i -= 1) {
      const write = this.#writes[i];
      if (write !== undefined && wanted(write)) return write;
    }
    return null;
  }

  // The strip

  // Shows `strip`, the own line of `owner`'s write, or an outcome or a
  // refusal for null. `withheld` is what it reads once Positron text is
  // purged: the owner's withheld line unless given, null for a line that
  // names no title of a Positron item the device had fetched.
  #show(strip: Strip, owner: TrackedWrite | null, withheld: string | null = owner?.withheldLine ?? null): void {
    // A line that says an answer did not go gives way to nothing but his own act: what takes its place meanwhile has the strip for its time,
    // and the line comes back after it (`owed`).
    if (this.#standing !== null && this.#shown?.opens !== undefined) this.#owed.unshift(this.#standing);
    this.#standing = null;
    this.#shown = strip;
    this.#stripOwner = owner;
    this.#stripArriving = null;
    this.#shownWithheld = withheld;
  }

  // Says of `write`, an answer, that it did not go, or that the device
  // cannot tell whether it went: `compose`'s line of what its own line
  // named it by, the option and the title, in the danger's tone, with the
  // one control that opens its item again, and for no set time (John's word
  // of 2026-12-05; strip.ts, `opens`). The strip had said `Answered` and the
  // screen had gone on to the next item at the press; what came then was
  // hera's reason or C11.2's uncertain line alone, naming nothing, for 2 s,
  // under an item it was not of. The line waits while the strip is another
  // line's, a write's Undo above all, which nothing takes from the strip,
  // and is shown once the strip is free (`showOwed`).
  //
  // `back` says that the answer is known not to have gone, so that its item
  // is his to answer again: its row says `Not sent` from now (`returned`).
  // Not while the device cannot tell, when the item is out of the list.
  #showNotSent(write: TrackedWrite, compose: (said: string, title: string) => string, back: boolean): void {
    if (back) for (const id of write.marks) {
      this.#returned.add(id);
      this.#toSay.add(id);
    }
    const named = write.named ?? { said: write.key ?? "", title: write.target, withheld: null };
    // The write's own line, `Answered` with its Undo, gives way to this one at once; another write's stands.
    if (this.#stripOwner === write) this.#clearStrip();
    this.#letGoNotSent(write.target);
    this.#owed.push({ target: write.target, named, compose });
    this.#showOwed();
  }

  // An answer to `item` that was refused with `line` once its press had
  // waited for the page's arrival (`answer`): where the tap's refusal put
  // that line on the strip, for its 2 s, the line that says the answer did
  // not go takes its place, and the item's row says so (`returned`). A
  // refusal that the tap said on no strip, of an item that another write
  // has, is left as it is.
  #notSentAfterItsWait(item: Item, key: string, line: string, several: readonly string[] | null = null, named: Named = namedOf(item, key, several)): void {
    const shown = this.#shown;
    if (shown === null || shown.text !== line || shown.undoable || shown.opens !== undefined || this.#stripOwner !== null) return;
    this.#clearStrip();
    this.#saysNotSent(item.id, named, line);
  }

  // The answer `named` to the item `itemId` went nowhere, as `line` says, no write of it having begun: its row says `Not sent`, and the line that
  // says so of the strip waits for it to be free (`#showOwed`).
  #saysNotSent(itemId: string, named: Named, line: string): void {
    this.#returned.add(itemId);
    this.#toSay.add(itemId);
    this.#letGoNotSent(itemId);
    this.#owed.push({ target: itemId, named, compose: (said, title) => L.answerNotSent(said, title, line) });
    this.#showOwed();
  }

  // hera's line `line` of a walk of a task list's review that stopped
  // (`walkEnded`; CC-176), of his Confirm of the item `target`. She closed
  // the item in that step: no row comes back to say it, and the item of
  // the review's next page is listed only up to ten seconds later. As an
  // outcome the line had the strip for 2 s, and for the rest of that time
  // nothing on the page said that his Confirm had confirmed nothing. So it
  // is said as the line of an answer that did not go is (`showNotSent`): in
  // the danger's tone, for no set time, until his next act, waiting where
  // the strip is another line's. It is her line alone, which says where she
  // stopped and what he is to do, and it is `shut`: its item is closed, and
  // it has no control (strip.ts). Nothing is marked: the item is no row
  // that is his to answer again.
  //
  // And so what is said of any answer that went nowhere and whose item
  // closed with it, where a newer write's Undo has the strip
  // (`showItsClose`; CC-236): it comes well after its answer, and `compose`
  // says it after what `named` the answer. And of a press of Resume all that
  // did not go to a session, which has no item (`pressNotSent`).
  #showStopped(target: string, compose: NotSent["compose"], named: Named = { said: "", title: "", withheld: null }): void {
    this.#letGoNotSent(target);
    this.#owed.push({ target, named, shut: true, compose });
    this.#showOwed();
  }

  // What the strip says, or waits to say, of an answer to `target` that did
  // not go is said no more: a later word of the same answer takes its place,
  // hera has the answer after all, or he answers the item again.
  #letGoNotSent(target: string): void {
    this.#owed = this.#owed.filter((owed) => owed.target !== target);
    if (this.#standing !== null && this.#standing.target === target && this.#shown?.opens === target) this.#clearStrip();
  }

  // The first line that waits to say an answer did not go, shown where the strip holds nothing; it rests from now (`stripRests`).
  #showOwed(): void {
    if (this.#shown !== null) return;
    const owed = this.#owed.shift();
    if (owed === undefined) return;
    const { named } = owed;
    this.#show({ text: owed.compose(named.said, named.title), undoable: false, tone: "danger", target: owed.target, untilMs: null, holdId: null, opens: owed.target,
      sinceMs: this.#deps.now(), ...(owed.shut === true ? { shut: true as const } : {}) }, null,
    named.withheld === null ? null : owed.compose(named.withheld.said, named.withheld.title));
    this.#standing = owed;
  }

  // Shows `text` for 2 s, without Undo; `withheld` as `show` takes it.
  #showOutcome(text: string, tone: StripTone, target: string, withheld: string | null = null): void {
    this.#show({ text, undoable: false, tone, target, untilMs: this.#deps.now() + OUTCOME_MS, holdId: null }, null, withheld);
  }

  // Shows `line`, which comes late about `about`, for 2 s, unless the strip offers another write's live Undo, which it never replaces.
  #showLate(line: string, tone: StripTone, target: string, about: TrackedWrite): void {
    if (!this.#undoStripIsLive(about)) this.#showOutcome(line, tone, target);
  }

  // Shows `line` about `about` as `showLate` does, and says the device cannot tell what hera holds.
  #showUncertain(line: string, tone: StripTone, target: string, about: TrackedWrite): FlowResult {
    this.#showLate(line, tone, target, about);
    return { type: "uncertain", line };
  }

  // Shows `line` for 2 s, about a message the flow tracks no write for, as a
  // change of its own, unless the strip offers a write's live Undo, which it
  // never replaces.
  #say(line: string, tone: StripTone, target: string): void {
    this.#changing(() => {
      if (!this.#closed && !this.#undoStripIsLive(null)) this.#showOutcome(line, tone, target);
    });
  }

  // Shows `line` for 2 s, and refuses with it.
  #refuse(line: string, target: string): FlowResult {
    this.#showOutcome(line, "neutral", target);
    return refused(line);
  }

  #clearStrip(): void {
    this.#shown = null;
    this.#stripOwner = null;
    this.#stripArriving = null;
    this.#shownWithheld = null;
    this.#standing = null;
  }

  // The line `strip` of `write`, whose hold took effect, stays in the strip
  // without its Undo, as no write's own (John's word of 2026-12-02; strip.ts,
  // AFTER_HOLD_MS): until the outcome takes its place, until the write is on
  // its way no longer with nothing said (`publish` clears it then), or until
  // its time is up, AFTER_HOLD_MS from now, or from the hold's end where
  // `tick` took its Undo away there already. `withheld` is what it reads
  // once Positron text is purged.
  #keepLine(write: TrackedWrite, strip: Strip, withheld: string | null): void {
    const kept: Strip = { ...strip, text: withoutUndo(strip.text), undoable: false, holdId: null,
      untilMs: strip.undoable || strip.untilMs === null ? this.#deps.now() + AFTER_HOLD_MS : strip.untilMs };
    this.#show(kept, null, withheld === null ? null : withoutUndo(withheld));
    this.#keptLine = { strip: kept, write };
  }

  // Whether the strip offers Undo for a write other than `besides`, and its
  // time is not up: a line that comes late never replaces it. With null, a
  // live Undo strip is any write's.
  #undoStripIsLive(besides: TrackedWrite | null): boolean {
    const strip = this.#shown;
    // The Undo of a tap that waits for the page's arrival is live for as long as the tap waits (`#arrived`).
    if (strip !== null && strip.undoable && this.#stripArriving !== null) return this.#arrivals.has(this.#stripArriving);
    if (strip === null || !strip.undoable || this.#stripOwner === null || this.#stripOwner === besides) return false;
    return strip.untilMs === null || this.#deps.now() < strip.untilMs;
  }

  // The marks and the cells

  // Runs `change`, and then sets each cell once, where what it holds differs
  // from what stands now. Nothing else sets a cell, and no change is made
  // inside another: what a change has to tell a chat's own code, the cancel
  // of a tracked hold, is told once the cells are set (`tellAfter`), so that
  // whatever that code asks of the flow is a change of its own.
  #changing<T>(change: () => T): T {
    try {
      return change();
    } finally {
      this.#publish();
      this.#tellAfter();
    }
  }

  // Runs what the changes left to be told, in their order. What one of them
  // throws is a fault of the page's own, handed to `onFault`, and keeps the
  // others from nothing.
  #tellAfter(): void {
    for (let tell = this.#after.shift(); tell !== undefined; tell = this.#after.shift()) {
      try {
        tell();
      } catch (error) {
        this.#fault(error);
      }
    }
  }

  // Sets each cell that differs. A cell takes its value and tells every
  // listener before it throws what one of them threw (observe.ts); that is
  // caught here and handed to `onFault`, so that a listener's throw never
  // unwinds the write whose change is being told: a tap whose line is on the
  // strip goes on to its call, and an Undo to its DELETE.
  #publish(): void {
    const told = (set: () => void): void => {
      try {
        set();
      } catch (error) {
        this.#fault(error);
      }
    };
    // A line kept past its hold goes with its write: where nothing has taken its place and the write is on its way no longer, the strip is empty.
    const kept = this.#keptLine;
    if (kept !== null && this.#shown !== kept.strip) this.#keptLine = null;
    else if (kept !== null && !this.#onTheirWay.includes(kept.write)) {
      this.#clearStrip();
      this.#keptLine = null;
    }
    // And a line that waits to say an answer did not go takes the strip once nothing stands in it.
    if (!this.#closed) this.#showOwed();
    told(() => {
      if (!sameStrip(this.strip.get(), this.#shown)) this.strip.set(this.#shown);
    });
    told(() => {
      const marks = this.#marksNow();
      if (!sameMarks(this.marks.get(), marks)) this.marks.set(marks);
    });
    told(() => {
      if (!sameDrafts(this.sheetDrafts.get(), this.#drafts)) this.sheetDrafts.set(new Map(this.#drafts));
    });
    told(() => {
      const ids = new Set(this.#waiting.messages.map((entry) => entry.id));
      if (!sameSet(this.waitingMessages.get(), ids)) this.waitingMessages.set(ids);
    });
    told(() => {
      const nowMs = this.#deps.now(), stewards = new Set<string>();
      for (const write of this.#writes) if (write.steward !== null && write.inWindow(nowMs)) stewards.add(write.steward);
      if (!sameSet(this.digests.get(), stewards)) this.digests.set(stewards);
    });
  }

  // Hands `error`, which a listener threw, to `onFault`. What that throws in turn has nowhere further to go.
  #fault(error: unknown): void {
    try {
      this.#deps.onFault?.(error);
    } catch {
      // The write goes on.
    }
  }

  // The marks as the writes on their way and the outbox's entries make them.
  // An item's line in `sendingLines` is that of the oldest write on its way
  // to it: `Sending {key}` for an answer, `Sending` for a Reply or a held
  // Chat, or hera's own word of how far its sending has come once she has
  // said one (`progressed`); and for any other write its own line, the
  // device's at the tap, then the 202's `receipt.text`, without the Undo
  // its strip's button stands for. A write that `counts` does not hold of is
  // passed over.
  #marksNow(counts: (write: TrackedWrite) => boolean = () => true): FlowMarks {
    const sending = new Set<string>(), sendingLines = new Map<string, string>(), flagging = new Set<string>();
    for (const write of this.#onTheirWay.filter(counts)) {
      if (write.session !== null) flagging.add(write.session);
      for (const itemId of write.marks) {
        sending.add(itemId);
        if (!sendingLines.has(itemId)) sendingLines.set(itemId, write.byReceipt ? write.progress ?? L.sending(write.key) : withoutUndo(write.line));
      }
    }
    // And the taps that wait for the page's arrival, after them: each marks what its write would (`#arrived`).
    for (const arriving of this.#arrivals) {
      for (const itemId of arriving.marks) {
        sending.add(itemId);
        if (!sendingLines.has(itemId)) sendingLines.set(itemId, arriving.line);
      }
    }
    const queued = new Set(this.#entering), reviewLines = new Map<string, string>();
    for (const entry of this.#waiting.answers) queued.add(entry.target);
    for (const entry of this.#waiting.review) {
      const line = this.#reviewLine(entry);
      if (line !== null) reviewLines.set(entry.target, line);
    }
    return { sending, queued, sendingLines, reviewLines, notSent: this.#waiting.review.length, returned: new Set(this.#returned),
      ...(this.#stepwise.size === 0 ? {} : { stepwise: new Set(this.#stepwise) }), ...(flagging.size === 0 ? {} : { flagging }) };
  }

  // The line of an answer that waits for John's review, `Answer 1, given 14:02 offline`; null for an entry without its key or its time.
  #reviewLine(entry: OutboxEntry): string | null {
    const givenAt = parseWireTime(entry.given_at);
    return entry.key === null || givenAt === null ? null : L.notSentAnswer(entry.key, L.hm(givenAt, this.#deps.timeZone));
  }

  // The line a second answer to `itemId` is refused with while an answer to
  // it waits in the outbox: `Queued: sends when hera answers`, or, once it
  // waits for John's review, its line there. null when none waits.
  #queuedLine(itemId: string): string | null {
    if (this.#entering.has(itemId)) return L.queued;
    if (!this.#waiting.answers.some((entry) => entry.target === itemId)) return null;
    const reviewed = this.#waiting.review.find((entry) => entry.target === itemId);
    return (reviewed === undefined ? null : this.#reviewLine(reviewed)) ?? L.queued;
  }

  // The outbox

  // Puts the answer into the outbox, as the version `shown` and `parts` say
  // it, and keeps the host and the session that version names, for the
  // scopes of a flush. `tried` says whether a call of it was made before, one
  // that got no answer (`lost`): its entry then carries the mark of a send
  // tried from the write that enters it.
  #enter(shown: Shown<Item>, parts: AnswerParts, tried: boolean): Promise<void> {
    const item = shown.item;
    this.#askers.set(item.id, { host: item.asker.host, sessionId: item.asker.session_id });
    return this.#deps.outbox.enqueueAnswer(shown, { key: parts.choice, condition: parts.condition, path: parts.path, answerId: parts.answer_id,
      givenAt: parts.given_at, holdMs: parts.hold_ms, tried });
  }

  // Runs `held` while this tab holds the lock `outbox`, exclusively, waiting for the lock as long as another holds it.
  #underTheLock<T>(held: () => Promise<T>): Promise<T> {
    return this.#deps.locks.request(LOCK_OUTBOX, { mode: "exclusive" }, () => held());
  }

  // The flush, holding the lock: `flush` says how.
  async #flushDue(): Promise<void> {
    if (this.#closed) return;
    let due: OutboxEntry[];
    try {
      due = await this.#deps.outbox.due(this.#deps.now());
    } catch {
      return;
    }
    // The scopes this flush passes over, each from a refusal that named it.
    const passedOver = new Set<string>();
    for (const listed of due) {
      if (this.#closed) return;
      // Read again: an entry that has gone since reads as none.
      const entry = await this.#entry(listed.id);
      if (entry === null) continue;
      if (entry.kind === "answer" && this.#undone.has(entry.id)) {
        await this.#leave(entry.id);
        continue;
      }
      // Judged again as it is read again: an earlier entry's call may have
      // taken what was left of its 600 s. An answer then waits for John's
      // review, and a message goes back to its chat.
      if (!goesByItself(entry, this.#deps.now())) continue;
      if (this.#isOnItsWay(entry) || this.#scopesOf(entry).some((scope) => passedOver.has(scope))) continue;
      const sent = entry.kind === "answer" ? await this.#send(entry) : await this.#sendMessage(entry, passedOver);
      if (sent.passOver !== null) passedOver.add(sent.passOver);
      if (!sent.goOn) return;
    }
  }

  // The outbox's entry `id` as the outbox holds it now; null when it holds
  // none under that id, and when it cannot be read, so that the entry waits
  // for the next flush.
  async #entry(id: string): Promise<OutboxEntry | null> {
    try {
      return (await this.#deps.outbox.all()).find((entry) => entry.id === id) ?? null;
    } catch {
      return null;
    }
  }

  // The outbox's answer `id` as the outbox holds it now; null when it holds
  // no answer under that id, a message's among them, and when it cannot be
  // read.
  async #answerEntry(id: string): Promise<OutboxEntry | null> {
    const entry = await this.#entry(id);
    return entry !== null && entry.kind === "answer" ? entry : null;
  }

  // Whether `entry` already has a write on its way: an answer's entry
  // itself, as one hera took whose entry the store then kept, or another
  // answer to its item; and a message whose own POST is out. A write that
  // marks a message's chat, as its Done for now, keeps no message back.
  #isOnItsWay(entry: OutboxEntry): boolean {
    if (entry.kind === "message") return this.#messagesOut.has(entry.id);
    return this.#onTheirWay.some((write) => write.answerId === entry.id || write.marks.includes(entry.target));
  }

  // The scopes `entry` is in: itself, the write path that carries it, its
  // item's host and session where the flow learned them at its tap, and,
  // for a message, its chat.
  #scopesOf(entry: OutboxEntry): string[] {
    const scopes = [entryScope(entry.id)];
    const path = writePath(entry.target), asker = this.#askers.get(entry.target);
    if (entry.kind === "message") scopes.push(chatScope(entry.target));
    if (path !== null) scopes.push(pathScope(path));
    if (asker !== undefined) scopes.push(hostScope(asker.host));
    if (asker !== undefined && asker.sessionId !== null) scopes.push(sessionScope(asker.sessionId));
    return scopes;
  }

  // The scope hera's refusal of `entry` names when it is one of the three
  // 503s that concern only their target, null for any other:
  // `host_unreachable` its host, `target_paused` its item's session,
  // `router_drift` its path, each as the refusal's `args` or the flow's own
  // knowledge of the entry names it, else the entry alone.
  #scopeNamed(status: number, refusal: Refusal, entry: OutboxEntry): string | null {
    if (status !== 503) return null;
    const asker = this.#askers.get(entry.target);
    let named: string | null;
    switch (refusal.error.code) {
      case "host_unreachable": {
        const host = namedBy(refusal, "host") ?? asker?.host ?? null;
        named = host === null ? null : hostScope(host);
        break;
      }
      case "target_paused": {
        const sessionId = asker?.sessionId ?? null;
        named = sessionId === null ? null : sessionScope(sessionId);
        break;
      }
      case "router_drift": {
        const path = namedBy(refusal, "path") ?? writePath(entry.target);
        named = path === null ? null : pathScope(path);
        break;
      }
      default:
        return null;
    }
    return named ?? entryScope(entry.id);
  }

  // Sends one answer of the outbox (C3.3), holding the lock: `flush` says
  // how, and what becomes of its entry.
  async #send(entry: OutboxEntry): Promise<Sent> {
    if (this.#closed) return { result: refused(L.deviceRevoked), goOn: false, passOver: null };
    const { key, path, digest } = entry;
    if (key === null || path === null || digest === null) {
      await this.#leave(entry.id);
      return { result: refused(L.nothingToSend), goOn: true, passOver: null };
    }
    const parts: AnswerParts = { answer_id: entry.id, choice: key, condition: entry.condition, given_at: entry.given_at, hold_ms: entry.hold_ms,
      outbox: true, path };
    const write = this.#changing(() => this.#beginFromOutbox(entry, key));
    // The mark that a send of the entry was tried, in the store before the
    // POST: an Undo in any window that then takes the entry out reads it, and
    // says undone only of an entry without it (`undo`).
    const marked = await this.#markTried(entry.id);
    if (this.#closed) return { result: refused(L.deviceRevoked), goOn: false, passOver: null };
    if (marked !== true || write.undoRequested) {
      // No POST is made: the entry left the outbox since it was read, the
      // store could not write its mark, or John took the answer back while
      // the mark was written.
      const undoing = write.undoRequested;
      this.#changing(() => {
        this.#end(write);
        // The entry is kept without its mark: the answer still waits.
        if (marked === null && !undoing) this.#showLate(L.queued, "neutral", entry.target, write);
      });
      if (marked === false || (undoing && (await this.#takeBack(entry, key)))) return { result: refused(L.nothingToSend), goOn: true, passOver: null };
      return { result: QUEUED, goOn: marked === true, passOver: null };
    }
    const reply = await this.call(() => answerCall(entry.target, answerBody(parts, digest), entry.id));
    switch (reply.type) {
      case "accepted": {
        const undoNow = this.#changing(() => this.#accept(write, reply.value));
        // hera has bound the id: an entry the store keeps is only replayed if it goes again, never held twice (C3.1).
        const left = this.#leave(entry.id);
        if (undoNow) await this.#cancel(write);
        await left;
        return { result: { type: "held", holdId: reply.value.hold_id }, goOn: true, passOver: null };
      }
      case "refused": {
        // Only hera's own word on the item or the answer removes the entry. A
        // refusal with no code of hera's, a proxy's, says nothing of either:
        // the entry is kept, the flush ends, and the answer still waits,
        // which the strip says in place of the device's `Not sent` line.
        const heras = isHerasOwn(reply.refusal), forGood = bindsNothing(reply.refusal, reply.status);
        const line = reply.refusal.error.reason;
        const scope = forGood || !heras ? null : this.#scopeNamed(reply.status, reply.refusal, entry);
        const waitS = reply.refusal.error.retry_after_s;
        if (!forGood && scope === null && waitS !== null) this.#retryNotBeforeMs = this.#deps.now() + waitS * 1000;
        const undoing = write.undoRequested;
        this.#changing(() => {
          this.#end(write);
          if (!undoing) this.#showLate(heras ? line : L.queued, "neutral", entry.target, write);
        });
        this.#tellIfChanged(reply, entry.target);
        // An entry the store keeps meets the same refusal at the next flush, and leaves then.
        if (forGood) await this.#leave(entry.id);
        else if (undoing && !(await this.#takeBack(entry, key))) return { result: QUEUED, goOn: scope !== null, passOver: scope };
        return { result: heras || undoing ? refused(line) : QUEUED, goOn: forGood || scope !== null, passOver: scope };
      }
      case "unreadable": {
        // hera has bound the id, as on a 202: the entry leaves the outbox.
        const result = this.#changing(() => this.#unreadable(write));
        await this.#leave(entry.id);
        return { result, goOn: true, passOver: null };
      }
      case "lost": {
        if (!write.undoRequested) {
          this.#changing(() => {
            this.#end(write);
            this.#showLate(L.queued, "neutral", entry.target, write);
          });
          return { result: QUEUED, goOn: false, passOver: null };
        }
        // John took it back while it was on its way, and hera may hold it:
        // it does not wait to go again, unless the store keeps it, and a
        // sync decides its write.
        const result = this.#changing(() => this.#awaitSync(write, OFFLINE_LINE, "neutral"));
        return { result: (await this.#takeBack(entry, key)) ? result : QUEUED, goOn: false, passOver: null };
      }
      case "unsent": {
        // Never sent: the entry is kept, unless John took it back, and a flush goes on to the next.
        const undoing = write.undoRequested, line = unsentLine(reply, L.answerInThePane);
        this.#changing(() => {
          this.#end(write);
          if (!undoing) this.#showLate(line, "neutral", entry.target, write);
        });
        // The journal could not keep the id (the design, 5.5), so nothing
        // was signed: the mark this send wrote on the entry is taken off
        // again, and the entry is one no window sent, unless an earlier send
        // or its entering marked it (`untried`).
        if (reply.cause === "journal") await this.#untried(entry.id);
        if (undoing && !(await this.#takeBack(entry, key))) return { result: QUEUED, goOn: true, passOver: null };
        return { result: refused(line), goOn: true, passOver: null };
      }
      case "dropped":
        return { result: refused(L.deviceRevoked), goOn: false, passOver: null };
    }
  }

  // Sends one message of the outbox (C3.4), holding the lock, with the
  // guards an answer's send has (`flush`), and says what became of it.
  //
  // A message with no text cannot be sent: it leaves the outbox, and the
  // flush goes on. One whose chat is held as Positron is never sent: it
  // leaves the outbox, its text goes back to the chat's composer in memory
  // with `Not sent \u00B7 Send`, and the flush goes on. Otherwise it goes
  // under its stored id and hold, never as a command and with no control
  // confirmed, and with `shown_message_id` as its entry kept it, the id the
  // chat's list named at the tap or the explicit null of a tap that named
  // none (the design, 7.7 points 4 and 5): nothing the chat has taken since
  // changes it. An entry whose call cannot be built, as one whose stored
  // `shown_message_id` is out of form, was never sent: it is kept, no send
  // of it is marked, the flush passes over it, and it goes back to its chat
  // when its 600 s are over.
  //
  // hera's 202 takes the entry out of the outbox, and its hold is tracked as
  // a fresh send's is: `Message to {title} \u00B7 Undo`, unless a newer
  // write's Undo strip is live, its Undo putting the text back into its chat
  // with no line (`putTextBack`). A 2xx that cannot be read takes it out
  // too, and the strip reads `Uncertain: check the session`. hera's own
  // refusal of the message itself (400, 404, 409, 413, 422, with hera's
  // code) is for good, and hera holds no message under its id; since W7's
  // Task 50 its record binds the id to what was refused, so that the same
  // request goes again under it and another is `idempotency_mismatch`
  // (C3.1). The message moves back to its chat with `Not sent
  // \u00B7 Send` (`moveBack`), hera's line shows, and the flush goes on. A 503
  // that names a scope keeps it, and the flush passes over that scope and
  // over the later messages of its chat, which go in their order, and goes
  // on. Any other refusal, hera's or a proxy's, and a call that gets no
  // answer keep it and end the flush, the strip saying, where the word was
  // not hera's own, that the message still waits. One whose id the journal
  // could not keep was never signed: it is kept, the mark this send wrote on
  // it is taken off (`untried`), and the flush goes on under `Store could
  // not be read.`, past the later messages of its chat, which go in their
  // order.
  //
  // While the POST is out, the cache's write of the chat's first Positron
  // snapshot may take the entry out of the outbox: the flow is then handed
  // it and sets it aside (`messagesTurnedPositron`). hera's 202 keeps it
  // sent; a refusal or no answer gives its text back to the composer, once,
  // in memory, and its hold's Undo puts it back there, whether or not a
  // purge of Positron text came since the send began: a message on its way
  // is left to its call's return (`forgetPositronDrafts`).
  async #sendMessage(entry: OutboxEntry, passedOver: Set<string>): Promise<Sent> {
    const went = (result: FlowResult, goOn: boolean, passOver: string | null = null): Sent => ({ result, goOn, passOver });
    if (this.#closed) return went(refused(L.deviceRevoked), false);
    const { id, target, text } = entry;
    if (text === null) {
      await this.#leave(id);
      return went(refused(L.nothingToSend), true);
    }
    if (await this.#heldAsPositron(target)) {
      await this.#withdraw(entry, text);
      return went(refused(L.notSentSend), true);
    }
    // Built before the entry is marked: an entry that has no call was never sent, and no send of it is said tried.
    let endpoint: Endpoint<HoldAccepted>;
    try {
      endpoint = postMessage(target, { message_id: id, text, as_command: entry.as_command === true, confirm: null, hold_ms: entry.hold_ms,
        shown_message_id: entry.shown_message_id, park: false }, id);
    } catch {
      return went(refused(L.notSentSend), true, entryScope(id));
    }
    const marked = await this.#markTried(id);
    if (this.#closed) return went(refused(L.deviceRevoked), false);
    if (marked !== true) {
      // No POST is made: the entry left the outbox since it was read, or the store could not write its mark, and it still waits.
      if (marked === null) this.#say(L.queued, "neutral", target);
      return marked === false ? went(refused(L.nothingToSend), true) : went(QUEUED, false);
    }
    // Whether the cache's write took the entry out while its call was out:
    // its text then goes back to the composer now, once.
    const gaveBackIfTurned = (): boolean => {
      if (!this.#turnedWhileOut.has(id)) return false;
      this.#giveBack([{ text, id }], target);
      return true;
    };
    // hera took the message: it leaves the outbox. One the outbox no longer
    // held, and that was not set aside, was taken out by the cache's write,
    // which the flow has not been handed yet: it is dropped when it is.
    const tookFromOutbox = async (): Promise<void> => {
      if ((await this.#takeMessage(id)) === null && !this.#turnedWhileOut.has(id)) this.#heraTook.add(id);
    };
    this.#messagesOut.add(id);
    try {
      const reply = await this.call(() => endpoint);
      switch (reply.type) {
        case "accepted": {
          const accepted = reply.value;
          await tookFromOutbox();
          const turned = this.#turnedWhileOut.has(id);
          // The Undo puts the text back: into the chat's open composer, else its stored draft, which a chat held as Positron never
          // has, its words being kept in memory for its next composer (`putTextBack`); and it is told to the other windows, one of
          // which may have queued the message and have the chat open.
          const putBack = (): void => void this.putTextBack(text, target, null, true, id).catch((error: unknown) => this.#fault(error));
          this.#trackMessage(accepted, L.messageTo(entry.title), turned ? L.messageTo(L.positronItem) : null, turned, putBack,
            !this.#undoStripIsLive(null));
          return went({ type: "held", holdId: accepted.hold_id }, true);
        }
        case "refused": {
          // Only hera's own word on the message removes its entry (`send`).
          const heras = isHerasOwn(reply.refusal), forGood = bindsNothing(reply.refusal, reply.status);
          const reason = reply.refusal.error.reason;
          const scope = forGood || !heras ? null : this.#scopeNamed(reply.status, reply.refusal, entry);
          const waitS = reply.refusal.error.retry_after_s;
          if (!forGood && scope === null && waitS !== null) this.#retryNotBeforeMs = this.#deps.now() + waitS * 1000;
          if (scope !== null) passedOver.add(chatScope(target));
          const turned = gaveBackIfTurned();
          if (forGood && !turned) await this.#moveBack(entry, text, L.notSentSend, true);
          if (heras) this.#say(reason, "neutral", target);
          else if (!turned) this.#say(L.queued, "neutral", target);
          return went(heras ? refused(reason) : QUEUED, forGood || scope !== null, scope);
        }
        case "unreadable":
          // hera took it, under a hold the device does not know: there is no Undo to offer.
          await tookFromOutbox();
          this.#say(L.uncertain, "warning", target);
          return went({ type: "uncertain", line: L.uncertain }, true);
        case "lost":
          // One whose chat turned Positron meanwhile waits in no outbox: its text is the composer's again.
          if (gaveBackIfTurned()) return went(refused(L.notSentSend), false);
          this.#say(L.queued, "neutral", target);
          return went(QUEUED, false);
        case "unsent":
          if (reply.cause === "journal") {
            // The journal could not keep the id (the design, 5.5), so
            // nothing was signed: the entry is kept, the mark this send
            // wrote on it is taken off, the strip says why, and the flush
            // goes on, as after an answer's (`send`), past the later
            // messages of this chat, which wait behind it.
            if (gaveBackIfTurned()) return went(refused(L.notSentSend), true);
            await this.#untried(id);
            passedOver.add(chatScope(target));
            this.#say(L.storeCouldNotBeRead, "neutral", target);
            return went(refused(L.storeCouldNotBeRead), true);
          }
          // Never sent: the entry is kept, and a flush goes on to the next.
          gaveBackIfTurned();
          return went(refused(L.notSentSend), true, entryScope(id));
        case "dropped":
          return went(refused(L.deviceRevoked), false);
      }
    } finally {
      this.#messagesOut.delete(id);
      this.#turnedWhileOut.delete(id);
    }
  }

  // Tracks hera's 202 `accepted` for a chat's message, whose hold the flow
  // did not place as an item's write (`track`): a write of its own, under
  // `line` and, once Positron text is purged, `withheldLine`, whose hold is
  // known from the start and taken as a tap's 202 is (`accept`), the end
  // that came before it among what is taken (`keepEarlyEnd`). The strip
  // shows it only when `takesStrip`, since a flush's message leaves a newer
  // write's live Undo strip alone, and never for a hold whose end is known
  // already: nothing of it is left to undo, and its line takes no other
  // write's Undo off the strip.
  #trackMessage(accepted: HoldAccepted, line: string, withheldLine: string | null, positron: boolean, onCancel: () => void, takesStrip: boolean): void {
    if (this.#closed) return;
    this.#changing(() => {
      const write = new TrackedWrite([], null, null, accepted.target, MESSAGE_OP);
      write.withheldLine = withheldLine;
      write.message = { onCancel, positron };
      this.#begin(write, line, takesStrip && !this.#earlyEnds.has(accepted.hold_id));
      this.#accept(write, accepted);
    });
  }

  // Moves the outbox's message `entry`, whose text is `text`, back to its
  // chat with `line`, so that the text is never in neither: `heras` says
  // that hera refused the message itself, and so does not hold it; else its
  // 600 s are over. A chat held as Positron takes it in memory only
  // (`withdraw`). Else an open composer takes it, with its id, as it leaves
  // the outbox. With no composer open it moves to the chat's stored draft in
  // the outbox's one transaction, which also refuses a chat the cache holds
  // as Positron, and a message a send of which was tried. Such a message
  // goes to the stored draft all the same where hera refused it, since hera
  // has said it does not hold it: it is taken out of the outbox and the
  // draft written after, the text held here between the two. One whose time
  // ran out may be with hera, and waits in the outbox for its chat's
  // composer, as does one the store could not move.
  async #moveBack(entry: OutboxEntry, text: string, line: string, heras: boolean): Promise<void> {
    const { id, target } = entry;
    if (await this.#heldAsPositron(target)) return this.#withdraw(entry, text);
    if (!this.#composers.has(target)) {
      const moved = await this.#moveToDraft(id);
      if (moved === "moved" || moved === "gone") return;
      if (moved === "positron") return this.#withdraw(entry, text);
      // A composer that opened meanwhile takes it; else only hera's refusal lets a message tried into a stored draft.
      if (!this.#composers.has(target) && !(heras && moved === "tried")) {
        if (!this.#closed) this.#leftWaiting.set(id, target);
        return;
      }
    }
    if ((await this.#takeMessage(id)) === null || this.#closed) return;
    if (this.#handTo(target, text, line, id)) return;
    // No composer has it: its stored draft, where hera's refusal allows one,
    // or, for a chat that is Positron's by now, its composer in memory; a
    // message whose time ran out as its composer closed is kept here for
    // the composer the chat opens next, since a send of it may have been
    // tried.
    if (!heras) this.#keepFor(target, { text, id }, false);
    else if ((await this.#toStoredDraft(text, target, line, id)) === "positron") this.#giveBack([{ text, id }], target);
  }

  // Takes `entry`, a message whose chat is held as Positron, out of the
  // outbox, and gives its text `text` back to the chat's composer in memory
  // (`giveBack`). One the store cannot remove stays, unsent, and leaves at a
  // later flush; one the cache's own write removed meanwhile comes back
  // through `messagesTurnedPositron`, once. A purge of Positron text that
  // comes meanwhile changes nothing: the text comes back once it is over.
  async #withdraw(entry: OutboxEntry, text: string): Promise<void> {
    if ((await this.#takeMessage(entry.id)) !== null) this.#giveBack([{ text, id: entry.id }], entry.target);
  }

  // Gives `texts`, messages that waited in the outbox for the chat
  // `chatId`, Positron's now, back to its composer, oldest first, in memory
  // only (C1.6, C3.4): into its open composer, with `Not sent \u00B7 Send`
  // under it and each with its id, else kept here, as a Positron chat's,
  // until the chat's composer takes them as it loads (`takeTextsBack`) or a
  // purge of Positron text comes (`forgetPositronDrafts`). The strip reads
  // `Not sent \u00B7 Send` for 2 s, unless a newer write's Undo strip is
  // live: nothing about a write is silent. Nothing is sent again by itself:
  // John sends the text by hand.
  #giveBack(texts: readonly TextBack[], chatId: string): void {
    if (this.#closed || texts.length === 0) return;
    // A composer puts each text before what it holds, so the newest goes first and they read oldest first.
    const kept = [...texts].reverse().filter((one) => !this.#handTo(chatId, one.text, L.notSentSend, one.id)).reverse();
    for (const one of kept) this.#keepFor(chatId, one, true);
    this.#say(L.notSentSend, "neutral", chatId);
  }

  // Keeps `one` for the composer the chat `chatId` opens next, after what
  // is kept for it; `positron` says that it is a Positron chat's, which a
  // purge of Positron text takes.
  #keepFor(chatId: string, one: TextBack, positron: boolean): void {
    this.#textsBack.set(chatId, [...(this.#textsBack.get(chatId) ?? []), { ...one, positron }]);
  }

  // Hands `text` to the open composer of the chat `chatId`, with `line` and
  // the id it comes back under, and says whether one is open. What the
  // composer throws is a fault of the page's own: the text was handed over.
  #handTo(chatId: string, text: string, line: string | null, id: string | null): boolean {
    const composer = this.#composers.get(chatId);
    if (composer === undefined) return false;
    try {
      composer.takeBack(text, line, id);
    } catch (error) {
      this.#fault(error);
    }
    return true;
  }

  // Tells the browser's other windows that John undid here the message
  // `messageId` of the chat `chatId`, on the channel: by the two ids, and
  // by `text`, its words, where they are given, which whoever calls gives
  // only of words a personal chat's stored draft took: the flow itself
  // (`putTextBack`), and a personal chat's model that took an Undo's words
  // into its own composer, and so into that draft, while no screen drew it
  // (chat/model.ts, `undone`). Nothing is told by a closed flow, nor by one
  // that was given no channel.
  tellUndone(chatId: string, messageId: string, text: string | null): void {
    if (this.#closed) return;
    this.#deps.channel?.post(text === null ? { t: "undone", chat: chatId, message: messageId } : { t: "undone", chat: chatId, message: messageId, text });
  }

  // A message of the channel: another window's telling of an Undo
  // (`undoneTold`) is handed to the open composer of the chat it names,
  // with the words where it carries them; a message of any other shape is
  // its own listener's. With no composer of the chat open nothing is done:
  // the words are in the chat's stored draft, where that window put them,
  // and no screen here would write it over. The flow keeps and stores
  // nothing of what it hears. What the composer throws is a fault of the
  // page's own.
  #heard(message: JsonValue): void {
    if (this.#closed) return;
    const told = undoneTold(message);
    const tell = told === null ? null : this.#composers.get(told.chat)?.undoneElsewhere ?? null;
    if (told === null || tell === null) return;
    try {
      tell(told.message, told.text);
    } catch (error) {
      this.#fault(error);
    }
  }

  // Puts `text` into the stored draft of the chat `chatId`, before what the
  // draft keeps, on a line of its own, and says what became of it
  // (`DraftWrite`): nothing took it for a chat held as Positron, whose words
  // no draft may keep (C1.6). That is asked last, with no wait between the
  // answer and the write, so that the cache's write of a chat's first
  // Positron snapshot, which sweeps the chat's draft, either is known here
  // or comes after this write and sweeps it (the head of this file). A
  // composer that opened while the store was read holds the draft as it
  // read it, and takes the text itself, with `line` and `id`.
  //
  // A store that does not take the write, its quota reached or its
  // transaction aborted, has kept nothing, and the text is in no outbox by
  // now: the composer that opened meanwhile takes it, else it is kept here,
  // in memory, for the composer the chat opens next (`takeTextsBack`), a
  // personal chat's as just asked. A flow closed meanwhile keeps nothing.
  async #toStoredDraft(text: string, chatId: string, line: string | null, id: string | null): Promise<DraftWrite> {
    let kept: string | null = null;
    try {
      kept = await this.#deps.drafts.get(chatId);
    } catch {
      // A store that cannot be read gives no draft to put the text before.
    }
    if (await this.#heldAsPositron(chatId)) return "positron";
    if (this.#closed || this.#handTo(chatId, text, line, id)) return "elsewhere";
    if (await this.#store(chatId, kept === null ? text : text + "\n" + kept, false)) return "stored";
    if (!this.#closed && !this.#handTo(chatId, text, line, id)) this.#keepFor(chatId, { text, id }, false);
    return "elsewhere";
  }

  // Takes this device's message `id` out of the outbox, reads what the
  // outbox then holds into the marks, and gives its entry: null where the
  // outbox held none, where the store could not take it, and for a closed
  // flow, which takes nothing.
  #takeMessage(id: string): Promise<OutboxEntry | null> {
    if (this.#closed) return Promise.resolve(null);
    let taken: OutboxEntry | null = null;
    return this.#inOutbox(async () => {
      taken = await this.#deps.outbox.takeMessage(id);
    }, () => taken);
  }

  // Moves this device's message `id` into its chat's stored draft, as the
  // outbox does it, and says what became of it; null where the store could
  // not, and for a closed flow.
  #moveToDraft(id: string): Promise<MessageMove | null> {
    if (this.#closed) return Promise.resolve(null);
    let moved: MessageMove | null = null;
    return this.#inOutbox(async () => {
      moved = await this.#deps.outbox.moveMessageToDraft(id);
    }, () => moved);
  }

  // Whether the session holds the chat `chatId` as a Positron chat: nothing
  // of it is stored, and nothing goes to it from the outbox. A flow that was
  // given no one to ask holds no chat as Positron.
  async #heldAsPositron(chatId: string): Promise<boolean> {
    return (await this.#deps.heldAsPositron?.(chatId)) === true;
  }

  // The write of `entry`, an answer of the outbox whose option is `key`, as
  // its send begins: its item is `sending`, and the strip reads `Sending
  // {key}, given {HH:MM} offline`, with Undo, unless a newer write's Undo
  // strip is live. The write that queued it, while its Queued strip shows,
  // gives way to this one, its strip and the hold hera reported for a lost
  // call of it with it: both are the same answer.
  #beginFromOutbox(entry: OutboxEntry, key: string): TrackedWrite {
    const write = new TrackedWrite([entry.target], entry.id, key, entry.target);
    write.fromOutbox = true;
    const queuedAs = this.#writes.find((one) => one.outboxId === entry.id);
    if (queuedAs !== undefined) {
      write.heldBeforeReply = queuedAs.heldBeforeReply;
      this.#forget(queuedAs);
    }
    const givenAt = parseWireTime(entry.given_at);
    const line = givenAt === null ? L.sending(key) : L.sendingOffline(key, L.hm(givenAt, this.#deps.timeZone));
    this.#begin(write, line, !this.#undoStripIsLive(null));
    return write;
  }

  // Marks the outbox's entry `id` as one a send of which was tried: true once
  // the store holds the mark, false where it holds the entry no longer, and
  // null where it could not write.
  async #markTried(id: string): Promise<boolean | null> {
    try {
      return await this.#deps.outbox.markTried(id);
    } catch {
      return null;
    }
  }

  // Takes off the outbox's entry `id` the mark its send wrote, the send
  // never signed (`Outbox.untried`). Where the store cannot write, and for
  // a closed flow, the mark stays, and the entry reads as one hera may hold,
  // which errs on the side of no Undo called undone.
  async #untried(id: string): Promise<void> {
    if (this.#closed) return;
    try {
      await this.#deps.outbox.untried(id);
    } catch {
      // The mark stays.
    }
  }

  // John took back the outbox's answer `entry` while it was on its way, and
  // hera's reply did not say it held it. It leaves the outbox, so that it
  // does not go again. When the store keeps it, it still waits, and the strip
  // says so, with Undo for 2 s, so that he can take it back again. Says
  // whether it left.
  #takeBack(entry: OutboxEntry, key: string): Promise<boolean> {
    return this.#inOutbox(() => this.#deps.outbox.remove(entry.id), (removed) => {
      if (!removed && !this.#closed) this.#showQueued(entry.id, key, entry.target);
      return removed;
    });
  }

  // Removes the outbox's entry `id`, reads what the outbox then holds into
  // the marks, and says whether the store removed it: false when it could
  // not, so that the entry still waits, and for a closed flow, which removes
  // nothing.
  #leave(id: string): Promise<boolean> {
    if (this.#closed) return Promise.resolve(false);
    return this.#inOutbox(() => this.#deps.outbox.remove(id), (removed) => removed);
  }

  // One write to the outbox, after those asked before it, and the read of
  // what the outbox then holds; `after` is told whether the write was made,
  // and runs with the marks' update, as one change. The writes that stood
  // for entries the outbox no longer holds are let go with the same reading
  // (`letGoOfTheGone`). A read that fails leaves the marks as they were.
  #inOutbox<T>(write: () => Promise<void>, after: (made: boolean) => T): Promise<T> {
    const run = async (): Promise<T> => {
      let made = true;
      try {
        await write();
      } catch {
        made = false;
      }
      const held = await this.#readOutbox();
      return this.#changing(() => {
        if (held !== null && !this.#closed) {
          this.#waiting = held;
          this.#letGoOfTheGone();
        }
        return after(made);
      });
    };
    const result = this.#outboxTail.then(run);
    this.#outboxTail = result.then(() => undefined, () => undefined);
    return result;
  }

  // Lets go of each write that stands for an answer in the outbox whose
  // entry the outbox, as just read, no longer holds: John discarded it under
  // the review, or another window sent it. Nothing would ever settle such a
  // write, and while it is tracked it marks its item, so that the item's
  // sheet looks for no draft of an earlier visit. A write is kept while its
  // Queued strip still offers Undo, which then finds the entry gone and
  // treats the answer as one hera may hold (`undo`); while its Undo is under
  // way; and while its entry is still on its way into the store.
  #letGoOfTheGone(): void {
    const nowMs = this.#deps.now();
    for (const write of [...this.#writes]) {
      const id = write.outboxId;
      if (id === null || write.undoRequested || write.inWindow(nowMs) || this.#entering.has(write.target)) continue;
      if (!this.#waiting.answers.some((entry) => entry.id === id)) this.#end(write);
    }
    // A message left to wait for its chat's composer that the outbox no longer holds waits no more.
    for (const id of [...this.#leftWaiting.keys()]) if (!this.#waiting.messages.some((entry) => entry.id === id)) this.#leftWaiting.delete(id);
  }

  // What the outbox holds now, of one reading in one transaction
  // (`Outbox.reading`), so that its answers and those under the review are
  // of one state of the store; null when it cannot be read.
  async #readOutbox(): Promise<Waiting | null> {
    try {
      const { all, review } = await this.#deps.outbox.reading(this.#deps.now());
      return { answers: all.filter((entry) => entry.kind === "answer"), review, messages: all.filter((entry) => entry.kind === "message") };
    } catch {
      return null;
    }
  }

  // Calls

  // A new id of the device's own, for an answer or a message.
  #newId(): string {
    return (this.#deps.newId ?? newUuid)();
  }

  // The digest of the document `covered`; null when it cannot be computed.
  async #digest(covered: JsonValue): Promise<string | null> {
    try {
      return await digestOf(covered);
    } catch {
      return null;
    }
  }

  // Makes the call `endpoint` builds, and says what it came to. Only a call
  // that got no answer of hera's may have reached hera unseen: one whose
  // target was refused, and one that failed before it was signed, or as it
  // was built, was never sent. An answer of 500 or more with no body of
  // C0.6's is no answer of hera's: something between the page and hera
  // composed it, as a proxy does for a gateway it cannot reach or whose reply
  // it lost, and the request may have gone through (the design, 7.5), so it
  // is read as lost. hera's own 500 carries its code, and is its refusal.
  //
  // `signal` is the caller's way of giving the call up, where it has one:
  // the request is aborted on the wire, and the call is read as lost, since
  // its request may have gone. A caller that aborts reads nothing of that
  // reply: the read history's search does, of the words John has typed past
  // (history/model.ts). The flow's own calls, its writes among them, hand
  // none, and none of them is aborted.
  //
  // The journal's failure is read here too, and nowhere else: the client
  // records the id a call signs under before it signs, and throws the
  // journal's error as it stands when the row was not kept (net/client.ts),
  // so such a call was never sent, and says why (`cause`).
  async call<R>(endpoint: () => Endpoint<R>, signal?: AbortSignal): Promise<CallResult<R>> {
    if (this.#closed) return { type: "dropped" };
    let reply: CallResult<R>;
    try {
      reply = { type: "accepted", value: await this.#deps.client.call(endpoint(), signal) };
    } catch (error) {
      if (error instanceof JournalError) reply = { type: "unsent", cause: "journal" };
      else if (!(error instanceof GatewayError)) reply = { type: "unsent" };
      else if (error.kind === "notPaired") return { type: "dropped" };
      else if (error.kind === "refused" && error.status !== null && error.refusal !== null)
        reply = error.status >= 500 && !isHerasOwn(error.refusal) ? { type: "lost" } : { type: "refused", status: error.status, refusal: error.refusal };
      else if (error.kind === "decoding") reply = { type: "unreadable" };
      else if (error.kind === "target") reply = { type: "unsent" };
      else reply = { type: "lost" };
    }
    return this.#closed ? { type: "dropped" } : reply;
  }
}
