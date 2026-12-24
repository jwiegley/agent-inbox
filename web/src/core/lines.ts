// Every line the client composes itself (C11.0). Each member is the contracts'
// C11, the design's own text, or the member of that name in the native app's
// Lines.swift carried letter for letter; the comment over a member names its
// section of the contracts or of the design, where it is from one.
// A view shows these members and composes no text. A line hera composed (a
// refusal's error.reason, C11.1) is shown as it stands and is no member here.
// A source written S5.3 is that section of the system's design, of 2026-11-07;
// "the design" is the web app's own. Nine members have none of the three: the
// design asks for each and gives no text, so their words are this client's
// own, each marked "Own" in its comment (the plan of History, Health and the
// app, Appendix A). Two more have none of the three and are not this
// client's own either: `pairAgain` and `acknowledgedAlarms`, John's own
// words by his decision, each marked so in its comment, which enter C11.7 at
// the parity pass's close.
//
// The middle dot of C10.2's lines is written as its escape, "\u00B7", and so
// are the arrow keys' marks, the full swipe's star, the deadline's clock and the
// Stopped group's mark: this file is ASCII like every other.
import type { RouterCapabilities } from "./wire/health";

// Own: the structured Pi broker review and local draft editor (implementation plan D).
export const direct = {
  answer: "Your answer", additional: "Additional answer", comment: "Optional comment",
  additionTo: (labels: string) => "Additional answer, with " + labels,
  skip: "Skip this question", many: "Select all that apply.",
  clear: "Clear answers", send: "Send to Pi",
  risk: (level: string) => (level === "protected" ? "Protected" : "Risky") + " decision. Review all answers before sending.",
  count: (value: string, limit: number) => String([...value].length) + " / " + String(limit)
    + (value.trim() !== value ? " \u00b7 Remove leading or trailing whitespace" : ""),
  size: (bytes: number) => String(bytes) + " bytes \u00b7 64 KiB maximum including request fields",
};

// The order of names

// The order of every list of names the client draws, and of the records it
// lists by a text: by UTF-16 code unit, whatever the browser's locale, so
// that a list reads the same in every browser. Negative when `a` comes
// first, positive when `b` does, zero for the same text. A list sorted by
// name takes this comparison, and writes none of its own.
export function byCodeUnit(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// The freshness line (C10.2)

// C11.7, C10.2. `secondsAgo` is the {n} of C11.0.
export function live(secondsAgo: number): string {
  return "Live \u00B7 synced " + secondsAgo + " s ago";
}

// C11.7, C10.2; the bare form, before any sync, is Lines.swift's offline(lastSynced:). `lastSynced` is the {time} of C11.0, from hm.
export function offline(lastSynced: string | null): string {
  return lastSynced === null ? "Offline" : "Offline \u00B7 last synced " + lastSynced;
}

// The design, 7.4.
export const clockDiffers = "This device's clock differs from hera's by more than a minute.";

// C10.2: the segment for the device's own alarms that John has not acknowledged.
export function standingAlarms(n: number): string {
  return n === 1 ? "1 alarm" : n + " alarms";
}

// C10.2: the segment while the health's `writes.enabled` is false.
export const answersPaused = "Answers paused on hera";

// C10.2: the segment for a scanner silent 300 s or more. `minutes` is its `silent_s` in whole minutes.
export function scannerSilent(minutes: number): string {
  return "Scanner silent " + minutes + " min: the stream may be incomplete";
}

// C11.1 (`host_unreachable`), hera's own line for an answer to an item on a host she cannot reach, as gateway/agent_inbox/vocab.py has it: an
// item's bar says it in the answers' place while `health.hosts` marks the item's host unreachable, since she would refuse each of them with it.
export function unreachableAnswerWhenBack(host: string): string {
  return host + " unreachable: answer when it is back.";
}

// C10.2: the segment for a host that is not reachable. `age` is the age of its `since`, and null, when the snapshot gives none, leaves it out.
export function hostUnreachable(host: string, age: string | null): string {
  return age === null ? host + " unreachable" : host + " unreachable " + age;
}

// The segment for two or more hosts that hera cannot reach, counted where each would have had its own (John's word of 2026-12-03).
export function hostsUnreachable(n: number): string {
  return n + " hosts unreachable";
}

// C10.2: the segment for a notifier that is down. `since` is the {time} of C11.0, and null, when the snapshot gives none, leaves it out.
export function notificationsDown(since: string | null): string {
  return since === null ? "Notifications down" : "Notifications down since " + since;
}

// C10.2: the segment for a notifier that the day's count has limited, `sent` of `limit`; null for any other mode, `normal` among them.
export function notificationsLimited(mode: string, sent: number, limit: number): string | null {
  if (mode === "summaries") return "Notifications limited to summaries: " + sent + " of " + limit + " today";
  if (mode === "health_only") return "Notifications limited to health notices: " + sent + " of " + limit + " today";
  return null;
}

// The design, 9.3: the segment while a later bundle than the page's own is served and the page has not reloaded for it.
export const updateReady = "Update ready";

// C10.2: the segment for the gateway's `counts.check`.
export function toCheck(n: number): string {
  return n + " to check";
}

// Pairing

// The design, 5.3.
export const notPaired = "This browser is not paired.";

// The design, 5.2 step 3.
export const pairThisBrowser = "Pair this browser";

// The comparison code as it is shown: its six digits in two groups, 239620 as 239 620 (C11.7).
export function groupCode(code: string): string {
  return code.slice(0, 3) + " " + code.slice(3);
}

// C11.7; the design, 5.2 step 5. `grouped` is the code as groupCode gives it.
export function confirmOnHera(grouped: string): string {
  return "Confirm on hera: " + grouped;
}

// C11.7.
export const pairingCodesDiffer = "Pairing failed: codes differ";

// The design, 5.2.
export const pairingLapsed = "Pairing lapsed: run agent-inbox pair again.";

// C11.7 (entered by W5's fix wave, X17); the design, 7.8. Approved by the
// coordinator on 2026-11-16, for the closing wave of the foundation (K4: one
// pairing at a time for the browser).
export const pairingInAnotherWindow = "Pairing is under way in another window of this browser.";

// The design, 5.2.
export const replacePairing = "Replace this browser's pairing?";

// C11.7; the design, 5.2.
export const pasteHint = "Paste the pairing link from agent-inbox pair on hera.";

// C11.7.
export const notAPairingLink = "Not a pairing link.";

export const pairingHeraDidNotAnswer = "Pairing failed: hera did not answer";

export const pairingKeysUnusable = "Pairing failed: this device's keys could not be used";

export const replace = "Replace";

export const cancel = "Cancel";

// Settings: the storage and this device

// The design, 5.4.
export const storagePersistent = "Storage: persistent";

// The design, 5.4.
export const storageMayClear = "Storage: the browser may clear it, and this browser would then be paired again";

export const thisDevice = "This device";

export const id = "Id";

export const sigKey = "sig";

export const build = "Build";

// The frames and the title

// Lines.swift, where it is inboxTitle's word.
export const inbox = "Inbox";

export const read = "Read";

export const fleet = "Fleet";

export const health = "Health";

export const settings = "Settings";

// The design, section 8 (E16), and John's word of 2026-12-14 (J224: "Add inbox count badges to the web app so that I
// see it in the tab title"): the count stands first, in parentheses, before the title's own words, so that a tab cut
// short still shows it; only when it is above 0, and none before the first sync. The words are `Inbox`, or the fixed
// line of a Positron item's screen (pageTitle of app/routes.ts). Until J224 the count came last, `Inbox (9)`, and a
// Positron item's title carried none.
export function documentTitle(unread: number | null, words: string = inbox): string {
  return unread !== null && unread > 0 ? "(" + unread + ") " + words : words;
}

// John's word of 2026-12-16 (J228: "I'm also not yet seeing badges ... from Firefox"): a pinned tab shows its icon and
// never its title, so the title's count is drawn on the tab's icon too (browserIcon of ui/tabIcon.ts). What is drawn there:
// the number itself from 1 to 99, `99+` above that, which is as much as reads at a tab's 16 pixels, and nothing (null)
// at 0, before the first sync and for what is no count. As the title's, it is a number of rows and no word of any
// session.
export function iconCount(count: number | null): string | null {
  if (count === null || !(count >= 1)) return null;
  return count > 99 ? "99+" : String(Math.floor(count));
}

// The design, section 8 (E16).
export const positronItem = "Positron item";

// What could not be sent or read

// `status` is the HTTP status of a refusal that brought no error.reason.
export function notSentHeraRefused(status: number): string {
  return "Not sent: hera refused (" + status + ")";
}

// In the freshness line it is the `store` fault's line (the design, 7.4).
export const storeCouldNotBeRead = "Store could not be read.";

// C11.7 (entered by W5's fix wave, X17). Approved by the coordinator on
// 2026-11-16, for the closing wave of the foundation (S1: the `decode` fault
// of the freshness line).
export const herasAnswerCouldNotBeRead = "hera's answer could not be read.";

// C11.7 (entered by W5's fix wave, X17). Approved by the coordinator on
// 2026-11-16, for the closing wave of the foundation (S1: the `internal`
// fault of the freshness line).
export const pageStoppedOnAnError = "This page stopped on an error. Reload it.";

export function itemsCouldNotBeRead(n: number): string {
  return n === 1 ? "1 item could not be read" : n + " items could not be read";
}

// The stream (S5)

// S5.3, C2.6. The list's heading: how many items it lists, then each unreachable host by its name with how many of them are its own, in code unit
// order, and the word alone before the first sync. The stream's model counts the numbers from the list's rows (J126).
export function inboxTitle(unread: number | null, unreachable: Readonly<Record<string, number>>): string {
  if (unread === null) return inbox;
  const hosts = Object.entries(unreachable).sort(([a], [b]) => byCodeUnit(a, b));
  // An empty Inbox says the word alone, no zero (John's choice of 2026-12-03, J133).
  return hosts.reduce((title, [name, n]) => title + " \u00B7 " + n + " on " + name, unread === 0 ? inbox : inbox + " " + unread);
}

// J82, S5.1. The header of the page's first section, the questions. `n` is the number of the section's rows, as the stream's model counts them, and null leaves the number out: before the first sync.
export function questionsHeader(n: number | null): string {
  return n === null ? "QUESTIONS" : "QUESTIONS " + n;
}

// J82, S5.1. The header of the chats' section. `n` is the number of the section's rows, and null leaves the number out, as questionsHeader's.
export function chatsHeader(n: number | null): string {
  return n === null ? "CHATS" : "CHATS " + n;
}

// J82, S5.1. The header of the notices' section. `n` is the number of the section's rows, and null leaves the number out, as questionsHeader's.
export function noticesHeader(n: number | null): string {
  return n === null ? "NOTICES" : "NOTICES " + n;
}

// S5.5. The bar while a filter is on: `what` is the filter's own words, `hidden` the rows it hides and `blocking` those of them hera marks blocking.
export function filtered(what: string, hidden: number, blocking: number): string {
  return "Filtered: " + what + " \u00B7 " + hidden + " hidden (" + blocking + " blocking) \u00B7 Clear";
}

// S4.8. An unreachable host's row at the end of its section, over `n` items. `since` is the {time} of C11.0, and null, when it is not known, leaves it out.
export function unreachableSince(host: string, since: string | null, n: number): string {
  const items = n === 1 ? "1 item" : n + " items";
  return since === null ? host + " unreachable \u00B7 " + items : host + " unreachable since " + since + " \u00B7 " + items;
}

// What follows a row's title: the asker's host as the gateway sent it.
export function rowHost(host: string): string {
  return "\u00B7 " + host;
}

// What a screen reader reads after a row's label: why the row is dimmed, then `unopened`, joined by a comma; null when neither applies.
export function rowState(dimmed: string | null, unopened: boolean): string | null {
  const parts = [dimmed, unopened ? "unopened" : null].filter((part): part is string => part !== null);
  return parts.length === 0 ? null : parts.join(", ");
}

// J91. The head over the rows that came, or came again, while the list was shown: they stand after everything that was drawn.
export const newRows = "NEW";

// J91. What the list says while it gathers what its first drawing shows.
export const gatheringList = "Loading";

// C11.7.
export const offlineSends = "Offline: sends within 10 min of reconnecting";

// C11.7.
export const queued = "Queued: sends when hera answers";

// C11.7.
export const notSentSend = "Not sent \u00B7 Send";

// C11.7. `n` is the number of answers the outbox no longer sends by itself.
export function notSentReview(n: number): string {
  return "Not sent (" + n + ") \u00B7 Review";
}

// C11.7. An answer waiting under notSentReview's line. `givenAt` is the {time} of C11.0, of the tap.
export function notSentAnswer(key: string, givenAt: string): string {
  return "Answer " + key + ", given " + givenAt + " offline";
}

// The end of a pass (S5.7)

// C11.7. The line of a stream with nothing left. `timeS` is the {time_s} of C11.0, from hms.
export function streamClear(timeS: string): string {
  return "Nothing waiting \u00B7 synced " + timeS;
}

// The stream's controls and its filter (S5.5)

export const filter = "Filter";

export const more = "More";

export const done = "Done";

export const select = "Select";

export const undo = "Undo";

export const send = "Send";

export const discard = "Discard";

export const notSent = "Not sent";

export const kind = "Kind";

export const host = "Host";

export const group = "Group";

export const riskyOnly = "Risky only";

// Own (the audit of 2026-12-02 against the web guidance, its second part's row 15; to be entered in C11.7 with the ruling). The first choice of
// each of the filter's two selects, a host and a group: that part narrows nothing. It had no word, and so no name.
export const any = "Any";

// The filter bar's word for a filter on risky items.
export const riskyFilterWord = "risky";

// The row (S5.2, S5.6)

// S5.2. The title of a notice of the gateway's own, which has no asker's title.
export const gatewayTitle = "gateway";

// S5.2. The dimmed line of a chat's row while the turn is the agent's.
export const waitingOnAgent = "waiting on agent";

// S5.2. A kind's tag on its row, its header and the filter bar; a kind this client does not know, uppercased.
export function kindTag(kind: string): string {
  switch (kind) {
    case "poll": return "POLL";
    case "yesno": return "YES/NO";
    case "chat": return "CHAT";
    case "notice": return "NOTICE";
    default: return kind.toUpperCase();
  }
}

// Own (John's J236 of 2026-12-17, of a row tagged `POLL` that offered nothing to choose: "I don't understand why the
// poll question isn't presented as a poll"; CC-197). The tag, in the kind's place, of a session's question that lists
// no option and that only his words answer (`asksForWords` of item/replyText.ts; CC-166): it is no poll, since
// nothing is there to choose from, and no chat, since it is one question that waits on one answer. `ASK` is what
// hera's contracts call an item's question (C1.1's `ask`) and what the session's own tool is named for; it is a noun
// as `POLL`, `CHAT` and `NOTICE` are, and at three letters it stands in the kind's column, which `QUESTION` would
// overflow. The item's kind is `poll` still on the wire; to the filter by kind it is a kind of its own, named by this
// tag after `POLL` in the bar and the sheet, and no poll (stream/filter.ts, `ASK_KIND`; CC-210).
export const askTag = "ASK";

// The same as a screen reader says it on a row, before the row's own mark, `type an answer`.
export const askSpoken = "Question";

// S5.2. A kind as a screen reader says it on a row; a kind this client does not know, as the gateway wrote it.
export function kindSpoken(kind: string): string {
  switch (kind) {
    case "poll": return "Poll";
    case "yesno": return "Yes or no";
    case "chat": return "Chat";
    case "notice": return "Notice";
    default: return kind;
  }
}

// The risk a screen reader reads in a row (rowSpoken); null for a routine item and for any other level.
export function riskSpoken(level: string): string | null {
  return level === "risky" || level === "protected" ? level : null;
}

// A row as a screen reader reads it; `risk` is riskSpoken's, and each of `after` is the row's line or one of its marks' words.
export function rowSpoken(kind: string, blocking: boolean, risk: string | null, title: string, host: string, age: string, after: readonly string[]): string {
  let spoken = kind + ", ";
  if (blocking) spoken += "blocking, ";
  if (risk !== null) spoken += risk + ", ";
  spoken += title + ", on " + host + ", " + age;
  for (const words of after) spoken += ". " + words;
  return spoken;
}

// S5.2. A row's mark for when the asker acts alone; `when` is its own cell, or the {time} of C11.0.
export function deadlineMark(when: string): string {
  return "\u23F2 " + when;
}

// S5.2. A row's mark for a question read again at `time`.
export function rereadMark(time: string): string {
  return "re-read " + time;
}

// S5.2. A row's mark for a time-sensitive item.
export const timeSensitiveMark = "time-sensitive";

// S5.2. A row's mark for an answer that may not have landed (the receipt's state `uncertain`).
export const checkMark = "Check";

// S5.2. A row's mark for a default that won before John's answer (the receipt's state `not_applied`).
export const notAppliedMark = "Not applied";

// S5.2. A row's mark for a steward's 4-hour re-page.
export const stillOpenMark = "still open 4h";

// S5.2. A row's mark for an answer waiting in the outbox.
export const queuedMark = "queued";

// S5.2. A row's mark for an item that cannot be answered here.
export const needsPaneMark = "answer at the terminal";

// S5.6. A row's answer as a screen reader and the menus name it.
export function answerAction(key: string, label: string, recommended: boolean): string {
  return "Answer " + key + ": " + label + (recommended ? ", recommended" : "");
}

// J239. A row's button for an option of a form answered whole, as a screen reader names it: it answers nothing, and
// opens the form with the option chosen for the question its row reads.
export function chooseAction(key: string, label: string, recommended: boolean): string {
  return "Open the form with " + key + ": " + label + " chosen" + (recommended ? ", recommended" : "");
}

// S5.6. The full swipe's answer on its button, the recommended option's.
export function fullSwipeTitle(key: string, label: string): string {
  return key + " \u00B7 " + label + " \u2605";
}

// S5.6. A row's action that opens the item.
export const openAction = "Open";

// S5.6. A row's action that marks a notice or a question read.
export const markReadAction = "Mark read";

// S5.6. A row's action that closes a chat until the agent writes again.
export const doneForNowAction = "Done for now";

// J272. The act that flags the session of an item as John's to deal with at the computer: a row's, an item's screen's, a chat's and the session's
// own screen's; and there the act that takes the flag off again.
export const flagAction = "Flag";
export const unflagAction = "Unflag";

// J272. The mark of a flagged session in the lists of sessions, the emoji he asked for ("a tiny little flag emoji"), and its word where a picture
// says nothing: to a screen reader, and on a row of the Inbox that a flag set in another window took.
export const flagMark = "\u{1F6A9}";
export const flaggedWord = "Flagged";

// J272. A flagged session's own screen: since when, by the clock, and what the flag does until the session says something new or he writes to it.
export function flaggedSays(time: string): string {
  return flaggedWord + " " + time + ". Kept out of the Inbox until it goes on, or you write to it in its chat.";
}

// J274. In the place of the answers to a question whose session he has flagged: no button of the page sends such a session anything.
export const flaggedNoAnswer = "Flagged: deal with it at the computer. A message in its chat takes the flag off.";

// S5.6. A row's and a bar's action that opens the item's chat.
export const chatAction = "Chat";

// S5.6. A row's action that opens the asking session's pane.
export const openPaneAction = "Open terminal view";

// S5.6. A row's and a screen's action that marks an item noise.
export const notAQuestionAction = "Not a question";

// S5.6. A row's and a screen's action that copies the item's id.
export const copyIdAction = "Copy id";

// The item screen (S6)

// S6.10. The item's place in the stream. `place` counts from 1, and `total` is the gateway's `counts.unread`.
export function position(place: number, total: number): string {
  return place + " of " + total;
}

// S6.11; in place of Lines.swift's `{step} of {steps}` since 2026-11-30, when a session's own call of several questions became a form too (C8.18). A multi-question form's step: a question's among the questions, and the review as itself. `step` counts from 1, `steps` counts the questions and the review, and `review` says that the step is the review.
export function formStep(step: number, steps: number, review: boolean): string {
  return review ? "Review" : "Question " + step + " of " + (steps - 1);
}

// That step as the row and the screen of an item say it, `form` being the item's: null for an item that is no form, and for a form of one
// question, which is none of several (CC-246: hera serves a question of Pi's question bridge that one tap does not answer as such a form).
export function stepSaid(form: { step: number; steps: number; review: boolean } | null): string | null {
  return form === null || (form.steps === 2 && !form.review) ? null : formStep(form.step, form.steps, form.review);
}

// The owner's ruling of 2026-11-30 on the client's own words: nothing the
// page says names a `pane` as the place where John must answer, or as the
// read-only view of a session's terminal. The place is `the terminal`, and
// the view `Terminal view`. So, each in place of Lines.swift's text: `pane`,
// `paneReadOnly`, `needsPaneMark`, `openPaneAction`, `answerInThePane`,
// `answerInThePaneHeading`, `needsThePaneForNow`,
// `keysPane`, `paneOpenElsewhere`, `changedInThePane` and `youInThePane`.
// The members keep their names.
// The owner's ruling of 2026-11-30, in place of Lines.swift's `Pane`: the
// button that opens a session's pane, and the first word of that screen's
// title. The screen is a picture of the terminal and takes no typing, and
// `Pane` promised a place to answer in.
export const pane = "Terminal view";

// The owner's ruling of 2026-11-30. A text hera stored before it said `the
// terminal` for the place where John answers, as a reason kept with an item
// that left the stream then (`Answered in the pane: 2`), read in hera's
// words of now: `in the pane` is `at the terminal`. Every other text is
// itself. hera's stored texts are not rewritten, and the Read list would
// say the old word for as long as it keeps them, thirty days.
export function inTodaysWords(served: string): string {
  return served.replace(/\bin the pane\b/g, "at the terminal");
}

// The owner's ruling of 2026-11-30. The one line under the title of a session's terminal view: what it is, and where to type.
export const paneReadOnly = "A read-only picture of the session's terminal. To type, use the terminal itself.";

// Why a control cannot be pressed (the polish wave's audit 2, row 7)
//
// The five below are the polish wave's own wording, of 2026-12-02, for John's
// rule that he is never shown a control he cannot use without being told
// what to do instead: each is the line a disabled control is described by,
// drawn beside it. None is in C11 or in Lines.swift.

// Under the letters of a steward question's Reply while its Send cannot be pressed: no letter is chosen yet.
export const chooseALetter = "Choose a letter first.";

// Under the list's tools while Select is on and Mark read cannot be pressed: no notice the list still holds is picked.
export const pickNotices = "Pick the notices to mark read.";

// At the foot of a session's or a steward's detail, in the place of its Terminal view and its Chat, which are not drawn: no list of the fleet is held
// yet, by which to know the session or the steward.
export const notListedYet = "Waiting for hera to list it.";

// There once a list of the fleet is held that does not hold it: the two are still not drawn, and the wait is over.
export const listedNoLonger = "hera no longer lists it.";

// The owner's ruling of 2026-11-30. The label of the closed disclosure that holds a context captured raw from a terminal (`context_format` `pane`), under an item's options.
export const terminalCapture = "Terminal capture";

export const previousItem = "Previous item";

export const nextItem = "Next item";

// A steward question's Drop, in the menu and on its confirmation.
export const dropQuestion = "Drop";

export const next = "Next";

// J90 (C8.21): the two acts of the notice of an answer that was not
// delivered. Try again has hera keep the same answer and try it anew;
// Answer differently opens the question again.
export const tryAgain = "Try again";
export const answerDifferently = "Answer differently";

// J90: what the passing line reads once hera took each act. The question
// opened again is an arrival in the list (J91), and never a screen that
// comes by itself, so the line says where it is.
export const tryingAgain = "Trying again";
export const openAgain = "Open again: the question is at the end of the list";

// J90: the answer that was not delivered, under its question's words on its
// notice: the option's key and, where the question's own copy gives one, its
// label. A typed answer's key reads `(text)` and has no label.
export function yourAnswer(key: string, label: string | null): string {
  return "Your answer: " + key + (label === null || label === key ? "" : " \u00B7 " + label);
}

// CC-167: what a question that came back says of the answer that was not delivered, on its row and at its screen's
// head: hera's line for the receipt as it stands, and what he had answered (`yourAnswer`).
export function notDeliveredLine(line: string, yours: string): string {
  return line + " \u00B7 " + yours;
}

// The lead's word of 2026-12-08: under the empty field of a question that came back, where the answer that was not
// delivered was words of his own and hera serves none of them, as of a Positron item's (C1.6): that they are gone and
// what to do.
export const typedAgain = "Your reply was not delivered: type it again.";

export const context = "Context";

export const options = "Options";

export const condition = "Condition";

export const moreOptions = "More options";

export const reply = "Reply";

export const confirm = "Confirm";

export const yes = "Yes";

export const no = "No";

export const chatWithSession = "Chat with the session";

// Under a risky or protected item's options once a key has armed one of them.
export const returnToConfirm = "Return to confirm";

// S6.2. The header's first line: the kind's tag, with ` !` when `bang`, then the title, the host, the age and the short id.
export function headerFirstLine(kindTag: string, bang: boolean, title: string, host: string, age: string, shortId: string): string {
  return [bang ? kindTag + " !" : kindTag, title, host, age, shortId].join(" \u00B7 ");
}

// S6.2. The status segment of an item waiting at a dialog of its session's; `place` is the dialog's name (waitingPlace).
export function waitingAt(place: string, age: string): string {
  return "Waiting at a " + place + " for " + age;
}

// S6.2; HeaderLine.swift's words, carried. The dialog of its session's that
// an item of the source `source` waits at, as waitingAt names it: a `menu`,
// a `review`, a `goal draft`, a `prompt` or a `permission dialog`. A
// `declared` item, a poll its session asked in prose, reads as a
// `prose-yesno` one does (C8.12). Null for a source that waits at no dialog,
// one this build does not know among them.
export function waitingPlace(source: string): string | null {
  switch (source) {
    case "menu": return "menu";
    case "review": return "review";
    case "goal-draft": return "goal draft";
    case "prose-yesno":
    case "declared": return "prompt";
    case "permission": return "permission dialog";
    default: return null;
  }
}

// Own (the lead's word of 2026-12-04). Which of pi-warden's two questions an item is, by the rule that its risk
// stands on, which hera sets for these two items alone whatever their words (C1.2's `risk.rule`; C8.25): `hold`
// for a call that pi-warden held with no dialog, which waits for a message (`warden-hold`), and `dialog` for its
// approval dialog (`warden-confirm`). Null for every other item, and for one whose rule is withheld.
export function wardenForm(rule: string | null): "hold" | "dialog" | null {
  return rule === "warden-hold" ? "hold" : rule === "warden-confirm" ? "dialog" : null;
}

// Own (the lead's word of 2026-12-04). The status segment of pi-warden's two items, in the place of `Waiting at
// a menu`, which the items' source would have it say and which is false of both: a call that pi-warden held waits
// at no menu, the session at its prompt until a message comes; and its approval dialog is pi-warden's question
// and no menu of the session's. `form` is the item's (`wardenForm`).
export function wardenWaits(form: "hold" | "dialog", age: string): string {
  return (form === "hold" ? "Held by pi-warden for " : "Asked by pi-warden for ") + age;
}

// S6.2. The status segment of a chat or a page's question, whose asker waits on John.
export function waitingForYou(age: string): string {
  return "Waiting for you for " + age;
}

// S6.2. The status segment of a notice. `time` is the {time} of C11.0.
export function since(time: string): string {
  return "since " + time;
}

// S4.6, S6.2. The tool a session runs, as the status line names it; a tool this client does not know, as the gateway wrote it.
export function toolName(tool: string): string {
  switch (tool) {
    case "claude": return "Claude";
    case "codex": return "Codex";
    case "pi": return "Pi";
    default: return tool;
  }
}

// S4.6, S6.2. The status segment of a steward question.
export function stewardQuestion(qId: string): string {
  return "Q " + qId;
}

// S4.6, S6.2. The status segment for the items a steward question blocks. `n` is the item's `blocking.blocks`.
export function blocksItems(n: number): string {
  return n === 1 ? "blocks 1 item" : "blocks " + n + " items";
}

// S4.6, S6.2. The mark under the header for an action word found only in the context.
export function contextMentions(word: string): string {
  return "Context mentions " + word;
}

// S4.6. The default line for a default with a time: `by` is the asker's own cell, else the deadline as the {time} of C11.0.
export function defaultBy(by: string, text: string): string {
  return "Default by " + by + ": " + text;
}

// S4.6. The default line for a default with neither a cell of its own nor a deadline.
export function defaultWithoutTime(text: string): string {
  return "Default: " + text;
}

// S4.6. The default line for a deadline without a default. `time` is the {time} of C11.0.
export function deadline(time: string): string {
  return "Deadline " + time;
}

// S4.6. The default line of an item with neither a default nor a deadline.
export const noDeadline = "No deadline. The session waits.";

// S4.6. The default line's tail while the deadline is ahead; `rel` is minutes, hours, or both.
export function dueIn(rel: string): string {
  return "in " + rel;
}

// S4.6. The default line's tail once the deadline has passed.
export const dueNow = "due now";

// C11.1 (`needs_pane`). The bar of an item this device refuses where hera would refuse it with that code.
export const answerInThePane = "Answer at the terminal.";

// C11.1 (`needs_pane`). The needs-the-pane bar's heading, above the reason.
export const answerInThePaneHeading = "Answer at the terminal";

// C11.1 (`not_answerable`), as hera words it since J99 (vocab.py's
// `at_terminal` and `where_of`): why an escape shows disabled where the page
// itself says so, in the words hera gives what it disables itself (C1.2). It
// names the terminal to answer at: the session by its title, `the session`
// for one the page may name no title of, a Positron item's among them, and
// then its host, left out where there is none. Where hera's own line is on
// the item, that is shown, and this only where there is none
// (item/answerBar.ts, `atTheTerminal`).
export function needsThePaneForNow(title: string | null, host: string | null): string {
  const named = title === null || title === "" ? "the session" : title;
  return "Answer at the terminal: " + (host === null || host === "" ? named : named + " on " + host);
}

// C11.2. The line of an item refused while its question is open, until the pane is read again.
export const changedInThePane = "Changed at the terminal: re-reading";

// S6.8. In place of the answers once the item changed on screen, until John takes the new version.
export const changedShowNewVersion = "Changed \u00B7 Show new version";

// S4.3. Under a permission dialog's command that its producer clipped.
export const commandClipped = "command clipped";

// S6.1, S6.4. A steward question's Reply, which takes a letter and a condition.
export const replyWithCondition = "Reply (letter, condition)";

// S6.1, S6.4. A yes/no's Chat whose session takes No, then a message.
export const chatAfterNo = "Chat (No, then chat)";

// C11.1 (`confirm_control`). The question asked before a steward question's Drop goes.
export function confirmDrop(qId: string): string {
  return "Confirm: drop " + qId + ".";
}

// What this device refuses as hera would (C11.1)

// C11.1 (`risky_path`).
export const riskyPath = "Risky: answer it on the item screen.";

// C11.1 (`risky_outbox`).
export const riskyOutbox = "Offline: answer it when hera is reachable.";

// Own (the coordinator's ruling of 2026-12-21 on CC-228's review: a key sends no risky or protected form, S6.7). What the field
// of a typed answer says under itself where Return or the send key sent his words as the answer that sends a form of which a
// question is risky or protected: nothing was kept or sent, and its Send is to be pressed (item/screenModel.ts, `answerWords`).
export const pressSend = "Press Send: no key sends a risky form.";

// C11.1 (`empty_text`).
export const nothingToSend = "Nothing to send.";

// C11.1 (`device_revoked`).
export const deviceRevoked = "This device was revoked.";

// C11.1 (`one_line`).
export const oneLine = "One line only: no line break or tab.";

// C11.1 (`confirm_command`).
export const sendAsCommand = "Send as a command?";

// C11.1 (`confirm_control`), C11.6. The question asked before a steward's control goes; `effect` is C11.6's {effect}, as hera gave it.
export function confirmControl(effect: string): string {
  return "Confirm: " + effect + ".";
}

// C11.1 (`text_too_long`, with C11.0's 2000): a Reply's text and a No, then chat's.
export const replyTooLong = "Too long: at most 2000 characters.";

// C11.1 (`text_too_long`, with C8.19's 500): a typed answer into a session's own question, a Reply via `native-text`.
export const typedTooLong = "Too long: at most 500 characters.";

// C11.1 (`text_too_long`, with C11.0's 300): a steward question's condition.
export const conditionTooLong = "Too long: at most 300 characters.";

// C11.1 (`text_too_long`, with CC-24's 4000): a chat's message.
export const textTooLong = "Too long: at most 4000 characters.";

// The strip (C11.2)

// A dialog write's held line (C11.0, C11.2): the word, the title when one shows, and Undo.
function held(word: string, title: string | null): string {
  return (title === null ? [word, undo] : [word, title, undo]).join(" \u00B7 ");
}

// How many characters of an option's label the strip says at the most (`optionSaid`), and the least it keeps where it
// cuts at a word's end: the strip is one line, with the asker's title and Undo after the label.
const SAID_MOST = 28;
const SAID_LEAST = 12;

// Own (the owner's word of 2026-12-02: the strip named the answered option by its number, `Answered 2`, where he
// knows it by its label, `Answered Birch`). What the strip names an answered option by: the first line of its
// `label`, whole up to SAID_MOST characters, and past that cut at the end of the last word that fits, or at SAID_MOST
// less one where no word ends after SAID_LEAST, with an ellipsis; and its `key` where it has no label, or an empty one.
export function optionSaid(key: string, label: string | null): string {
  const line = (label ?? "").split("\n")[0]?.trim() ?? "";
  if (line === "") return key;
  if (line.length <= SAID_MOST) return line;
  const cut = line.slice(0, SAID_MOST - 1), words = cut.lastIndexOf(" ");
  return (words >= SAID_LEAST ? cut.slice(0, words) : cut).trimEnd() + "\u2026";
}

// Own (the lead's word of 2026-12-04). hera's line of an item that an answer of one option closed names that option
// by its key: `Answered 1 \u00B7 9 s` for John's own answer from the app (C1.5), and `Auto-approved 1 \u00B7 14:02` for an
// approval she made by herself (C8.22; both are the gateway's vocab.py). A key tells him nothing of what was
// answered: of a goal draft's three rows, 1 makes the goal and 3 discards the draft; and his trust in Auto-approve
// rests on the row of Read that says what was approved. So where the page holds the option's label the line names
// it in the key's place, as the strip names an answered option (`optionSaid`: its first line, cut at a word), and
// what follows the key stands after it as hera sent it, her time: `Answered: Cancel \u00B7 9 s`, `Auto-approved:
// Approve \u00B7 14:02`. `word` is the line's first word, `served` her line, `key` the option the answer took, `label`
// its label as the page holds it, null where it holds none. Her line as it was sent where the label is away or
// empty, and where the line is not of that form with that key, as `Answered 1 from the watch` is not and one of a
// later build's may not be: nothing is guessed into it.
function labelInTheKeysPlace(word: string, served: string, key: string, label: string | null): string {
  const head = word + " " + key + " \u00B7 ", said = optionSaid(key, label);
  return said === key || !served.startsWith(head) ? served : word + ": " + said + " \u00B7 " + served.slice(head.length);
}

// hera's line of an approval of her own, with the label of what she approved in its key's place (`labelInTheKeysPlace`).
export function autoApprovedSaid(served: string, key: string, label: string | null): string {
  return labelInTheKeysPlace("Auto-approved", served, key, label);
}

// hera's line of John's own answer from the app, with the label of what he answered in its key's place (`labelInTheKeysPlace`).
export function answeredSaid(served: string, key: string, label: string | null): string {
  return labelInTheKeysPlace("Answered", served, key, label);
}

// hera's receipt of an answer of one option that she keeps and tries again (C8.21; the gateway's vocab.py, `retrying`:
// `Answered 1, not delivered yet: the session is working; trying again`), with the label of what he answered in its
// key's place, as the strip said the answer in its hold: `Answered Approve, not delivered yet: ...` (the lead's word of
// 2026-12-04, as for Read's lines: a key tells John nothing of what was answered). Her line as it was sent where the
// label is away or empty, and where the line is not of that form with that key: nothing is guessed into it.
export function retryingSaid(served: string, key: string, label: string | null): string {
  const head = "Answered " + key + ", ", said = optionSaid(key, label);
  return said === key || !served.startsWith(head) ? served : "Answered " + said + ", " + served.slice(head.length);
}

// C11.2: an answer in its hold. `said` is what names the option: its label as the strip says it, or its key (`optionSaid`).
export function answered(said: string, title: string): string {
  return "Answered " + said + " \u00B7 " + title + " \u00B7 Undo";
}

// Own (C8.18; the owner's word of 2026-11-30). A form's question in its hold: the option chosen, by what names it (`optionSaid`), which question of how many it is of, and the title. `step` counts from 1, and `questions` is the form's questions without its review.
export function chosenStep(said: string, step: number, questions: number, title: string): string {
  return "Chosen " + said + " \u00B7 question " + step + " of " + questions + " \u00B7 " + title + " \u00B7 Undo";
}

// Own (C8.18; the owner's word of 2026-11-30). A form's review of one option in its hold: what the tap does.
export function submittingAnswers(title: string): string {
  return "Submitting answers \u00B7 " + title + " \u00B7 Undo";
}

// Own (John's word of 2026-12-05, on a Confirm that never reached its session: a press either becomes an answer or the page tells him plainly
// that it did not). An answer that the strip had said was on its way, and that did not go, the screen gone on from its item: that it was not
// sent, which answer of which session's, by what the strip named them (`optionSaid`, the title), and why: hera's own reason as it stands
// (C11.0), or the device's. A reason that says no more than that it was not sent is left out (CC-236).
export function answerNotSent(said: string, title: string, why: string): string {
  const line = notSent + " \u00B7 " + said + " \u00B7 " + title;
  if (why === notSent || why === notSentSend) return line;
  return line + " \u00B7 " + (why.startsWith(NOT_SENT_HEAD) ? why.slice(NOT_SENT_HEAD.length) : why);
}

// What a reason of the device's own begins with where it says the same already (`notSentHeraRefused`): the line says it once.
const NOT_SENT_HEAD = "Not sent: ";

// Own (CC-236). hera's refusal of an answer that closed its question with it, said once a newer answer's Undo has let the strip go: which answer
// of which session's it was, by what the strip named them, and her line as it stands. Her line says what became of it, so nothing is put before it.
export function answerRefused(said: string, title: string, line: string): string {
  return said + " \u00B7 " + title + " \u00B7 " + line;
}

// The link of a stopped goal's line in the fleet's summary (J198), and what the strip names its press by where it did not go.
export const resume = "Resume";
// J266, CC-239. One press that sends Resume to every goal that stands stopped: its button in the head of the fleet's summary and in the Fleet's head;
// its whole name, to a screen reader and in the command palette; and what the Fleet's head says of the press, while it is on its way and once hera has
// answered each. Those that did not go are said on the strip (`answerNotSent`), by the goal's title or, where one reason stopped several, by how many.
export const resumeAll = "Resume all";
export const resumeAllGoals = "Resume all goals";
export function goals(n: number): string {
  return String(n) + (n === 1 ? " goal" : " goals");
}
export function resumingGoals(n: number): string {
  return "Resuming " + goals(n) + "\u2026";
}
export function resumeSentTo(sent: number, of: number): string {
  return "Resume sent to " + (sent === of ? "" : String(sent) + " of ") + goals(of);
}

// Own (CC-236). What a chat's message is named by where the strip says that it did not go, in the place of an answer's option (`answerNotSent`).
export const chatMessage = "message";

// Own. Why, for an answer whose call got no reply and which hera, heard a minute on, never took: where its question stands in the list again,
// and where it has left meanwhile.
export const neverReachedHera = "it did not reach hera";
export const neverReachedHeraBack = "it did not reach hera: the question is back in the list";

// Own. An answer whose call got no reply, while the device cannot tell whether hera has it: said of the answer and its session, in place of
// C11.2's `Uncertain: check the session`, which named neither and sent him to a terminal for an answer that hera never had.
export function answerNoReply(said: string, title: string): string {
  return "No reply from hera \u00B7 " + said + " \u00B7 " + title + " \u00B7 it may not have been sent";
}

// Own (the lead's ruling of 2026-12-05). An answer whose first call got no reply, while the device sends it once more under the same answer id,
// and one that hera's door refused for its rate, while the device waits the seconds hera named before it sends it once more: each in its hold's
// form, with the strip's Undo, so that he is told nothing is lost yet and nothing uncertain.
export function answerSendingAgain(said: string, title: string): string {
  return "Sending again \u00B7 " + said + " \u00B7 " + title + " \u00B7 Undo";
}
export function answerWaitingToSend(said: string, title: string): string {
  return "Waiting to send \u00B7 " + said + " \u00B7 " + title + " \u00B7 Undo";
}

// Own (the lead's ruling of 2026-12-05). An answer pressed while hera is not heard and the page is on its way to her, for as long as its press
// waits for the page's arrival (app/arrival.ts, 5 s at the most): in the hold's form, with the strip's Undo, which ends the wait with nothing
// sent. The screen has gone on from the item at the press, and the strip stood empty meanwhile.
export function answerWaitingForHera(said: string, title: string): string {
  return "Waiting for hera \u00B7 " + said + " \u00B7 " + title + " \u00B7 Undo";
}

// Own. The strip's one control beside such a line, which opens the answer's item again.
export const openItsItem = "Open";

// Own (the lead's ruling of 2026-12-05). What the screen of an item reads in its head, in the danger's tone, where an answer of his to it is known
// not to have gone and he has not written to it since: his pass in one column comes to the item with no row in sight, and he would wonder
// whether he had answered it. It stands on that screen until he answers the item or leaves it.
export const earlierAnswerNotSent = "Your earlier answer was not sent.";

// C11.2: an answer on its way; null while the device knows no key for it, as for a write that is no answer.
export function sending(key: string | null): string {
  return key === null ? "Sending" : "Sending " + key;
}

// C11.2: an answer from the outbox on its way. `givenAt` is the {time} of C11.0, of the tap.
export function sendingOffline(key: string, givenAt: string): string {
  return sending(key) + ", given " + givenAt + " offline";
}

// C11.2, C11.0: a Reply in its hold; without its title when none shows (null).
export function replied(title: string | null): string {
  return held("Replied", title);
}

// C11.2, C11.0: a Chat about this in its hold; without its title when none shows (null).
export function chatHeld(title: string | null): string {
  return held("Chat", title);
}

// C11.2, C11.0: a No, then chat in its hold; without its title when none shows (null).
export function noThenChatHeld(title: string | null): string {
  return held("No, then chat", title);
}

// C11.2: the line of a receipt whose state is `uncertain`, shown by the device when hera's answer to a write could not be read.
export const uncertain = "Uncertain: check the session";

// C11.1 (`hold_applied`): shown by the device when an answer whose Undo waited turns out past its hold.
export const tooLateToUndo = "Too late to undo: already sent.";

// Lines.swift (`markedRead`).
export function markedRead(title: string): string {
  return "Marked read \u00B7 " + title + " \u00B7 Undo";
}

// Lines.swift (`markedUnread`): Mark unread, from the history, in its hold; without its title when none shows (null), as C11.0 has a held line.
export function markedUnread(title: string | null): string {
  return held("Marked unread", title);
}

// Lines.swift (`noise`): Not a question, in its hold.
export function noise(title: string): string {
  return "Noise \u00B7 " + title + " \u00B7 Undo";
}

// Lines.swift (`more(qId:)`): a steward question's More, in its hold. The word alone is `more`.
export function moreHeld(qId: string): string {
  return "More \u00B7 " + qId + " \u00B7 Undo";
}

// Lines.swift (`drop(qId:)`): a steward question's Drop, in its hold. The word alone is `dropQuestion`.
export function dropHeld(qId: string): string {
  return "Drop \u00B7 " + qId + " \u00B7 Undo";
}

// C11.2; Lines.swift (`digest(steward:)`): a steward's Digest, in its hold. The word alone is `stewardDigest`.
export function digestHeld(steward: string): string {
  return "Digest \u00B7 " + steward + " \u00B7 Undo";
}

// Lines.swift (`decisionUndo`): the undo of a steward's decision, in its hold. `decision` is the steward's `D-n`.
export function decisionUndo(decision: string, steward: string): string {
  return decision + " undo \u00B7 " + steward + " \u00B7 Undo";
}

// Lines.swift (`markedReadNotices`): a batch of notices marked read under one hold.
export function markedReadNotices(n: number): string {
  return n === 1 ? "Marked read: 1 notice \u00B7 Undo" : "Marked read: " + n + " notices \u00B7 Undo";
}

// Lines.swift (`messageTo`); phase 2A's row 10. A message to a chat, in its hold.
export function messageTo(title: string): string {
  return "Message to " + title + " \u00B7 Undo";
}

// Lines.swift (`doneForNow`). A chat's Done for now, in its hold. The words alone are `doneForNowAction`.
export function doneForNow(title: string): string {
  return "Done for now \u00B7 " + title + " \u00B7 Undo";
}

// J272. The flag on an item's session, in its hold. The word alone is `flagAction`.
export function flagged(title: string): string {
  return held(flaggedWord, title);
}

// The sheets (C11.7)

// C11.7: the No, then chat sheet's prompt.
export const noThenChatPrompt = "What should the agent do instead?";

// C11.7: under the field of the Reply sheet and of the No, then chat sheet.
export const oneLineHint = "One line, at most 2,000 characters";

// C11.7's hint, with C8.19's 500: under the field of the Reply sheet of a typed answer into a session's own question.
export const oneLineHintTyped = "One line, at most 500 characters";

// Own (CC-234, CC-239), with CC-24's 4,000: under the field of the sheet of his own words on a poll of suggested replies, which go into the session as a
// chat's message, on as many lines as he likes.
export const messageHint = "At most 4,000 characters";

// J189, CC-166. A session's own question that has no option and that only John's words answer, which hera types into its
// terminal for him (a Reply via `native-text`). The mark of its row, in the row's own style; the line over the field of
// its screen; the field's name, for a reader of the page; and the count that stands under the field once the text is
// near its limit, `462 of 500 characters`, of `count` code points as hera counts them against the most, `most`.
export const typedMark = "type an answer";
export const typedWaits = "The session waits for your typed answer.";
export const typedAnswer = "Your answer";
export function typedCount(count: number, most: number): string {
  return String(count) + " of " + String(most) + " characters";
}

// Own (John's J237 of 2026-12-17, "Yes, send the label as text"; CC-196). Over the options of a session's question
// whose box stands at its editor of a typed answer, empty (the item's `options_via` is `native-text`): no list is
// there to choose from, so hera types the label of the option he taps as his answer, and the session receives
// those words and no selection. The line says so before he taps. It stands in the room of the offline line, which
// is over every options bar already, and is shorter than either line that sizes that room, so that its coming and
// going moves no option.
export const tapIsTyped = "A tap is sent as your typed answer";

// J202, CC-179 (John's word of 2026-12-09: "a set of checkboxes where I check all of the items that I want ... and then a
// submit button that submits the items that I've checked"). A question of which several options may be chosen. The mark
// of its row, in the row's own style, which offers no answer of one option; the line of whatever would send it one
// option, a press or a key that the flow refuses, and of its options on a screen that keeps no boxes; and the line that
// says his boxes were cleared because hera serves the question with other options.
export const severalMark = "choose several";
export const severalOnItsScreen = "More than one option may be chosen: open the question to choose.";
export const severalChanged = "The options changed: choose again.";

// J221, CC-188 (the owner's choice of 2026-12-14: "The page gets all of a form's questions up front: you tap through them with
// no wait, and one Submit sends them all in the background while you go on to the next item, with one Undo for the whole
// form"). A form that hera takes whole is asked by its own screen, question after question, from what the item says, and
// under each question it lists what was answered of the others: what it says of a question that was answered at the
// terminal, in the words of hera's list (shape/piask.py); the line of whatever would send such a form one option from
// elsewhere, a press or a key that the flow refuses, and of its options on a screen that keeps no form; and the line
// that says his answers were let go because hera serves the form with other questions or at another step. Until J255
// (John, 2026-12-21: "I don't even want a "Review" button on any of these multi-question forms") the screen then
// reviewed the form, in the words of hera's own review of a form, `Submit these answers?` and `Submit answers`; his
// answer to its last question now sends it.
export const answeredAtTheTerminal = "answered at the terminal";
// Own (CC-246). What that list says of a question of a series of Pi's question bridge that he skipped.
export const skippedAnswer = "Skipped";
export const formOnItsScreen = "A form of several questions: open it to answer.";
// Own (CC-246). The same, of a form of one question, as hera serves a question of Pi's question bridge that one tap does not answer.
export const questionOnItsScreen = "Open the question to answer it.";
export const formChanged = "The form changed: answer it again.";
// Own (CC-222). A tap on a row's option of a question of Pi's question bridge, whose item read whole is not the one the row drew (AnswerFlow).
export const questionChanged = "The question changed: answer it again.";
// John's own words of 2026-12-21 (CC-226): the control after the options of a question of Pi's question bridge that allows his typed words, which opens the box of them.
export const submitCustomResponse = "Submit custom response";
// Own (CC-226). The control after the options of a question of Pi's question bridge that allows a note beside a choice: it opens the bridge's editor.
export const answerWithANote = "Answer with a note";

// J221, CC-188. What the one write of a form's answers is named by wherever an answer is named by its key or its label
// (the forms' design, A5): the strip's lines that say a write is waiting, is sent again or did not go, the bar's
// `Sending answers`, which is hera's own line for it too, and the `about.key` of the notice that such a write was not
// delivered. And what a question that came back says he had answered, in the place of `Your answer: {key}`; and, since
// J255, the line over the list of what a form holds answered of its other questions, under the question its screen asks.
export const formAnswers = "answers";
export const yourAnswers = "Your answers";

// J221, CC-188. A question in the list of what a form holds answered (until J255 the review's list), under its number, as
// hera's own list of a form's questions writes it.
export function reviewQuestion(number: number, ask: string): string {
  return String(number) + ". " + ask;
}

// J221, CC-188. An answer of his in that list, as a reader of the page hears its button: what a press does, and to which question.
export function changeAnswer(number: number, said: string): string {
  return "Change the answer to question " + String(number) + ": " + said;
}

// J202, CC-179. The one button under the boxes, which sends what is checked: `Submit` while nothing is, which it then
// cannot, and `Submit 2` with two checked. On a step of a form (`step`) the button is the step's Next, `Next 2`.
export function submitSeveral(count: number, step: boolean): string {
  const word = step ? "Next" : "Submit";
  return count === 0 ? word : word + " " + String(count);
}

// J202, CC-179. That button's name for a reader of the page, which says the count in words: `Submit: 2 options chosen`.
export function submitSeveralName(count: number, step: boolean): string {
  return (step ? "Next" : "Submit") + ": " + (count === 0 ? "no option chosen" : count === 1 ? "1 option chosen" : String(count) + " options chosen");
}

// The chat (S7)

// S7.7, C2.2. The divider of a message that marks a restart (`restarted`, `binding-lost`). `time` is the {time} of C11.0, of the message's `at`.
export function sessionRestarted(time: string): string {
  return "Session restarted " + time + ": new conversation";
}

// S7.7, C2.2. The divider of a session that began a new conversation (`fresh-context`). `time` is the {time} of C11.0, of the message's `at`.
export function freshContext(time: string): string {
  return "Fresh context " + time;
}

// S7.5, C2.2. The muted line for what John typed in the session's pane: `text` as it stands, and null, for a message withheld, leaves it out.
export function youInThePane(text: string | null): string {
  return text === null ? "You, at the terminal" : "You, at the terminal: " + text;
}

// S7.5, C2.2. The muted line for a message another session sent into the chat's session.
export const anotherSessionSentAMessage = "Another session sent a message";

// C11.4. The mark on an agent's message that follows other input in its session; hera sends the flag alone.
export const afterOtherInput = "after other input";

// The composer's field.
export const message = "Message";

// Under an older agent message folded to its first lines, which opens it whole.
export const showMore = "Show more";

// Under a message of John's that hera held before its send and offers to send again.
export const sendAgain = "Send again";

// The design, 7.3 (E15). Under the composer of a chat whose messages this page has not listed, which takes no send.
export const offlineOpens = "Offline: opens when hera answers";

// The anchor that opens a chat in a tab of its own.
export const openInNewWindow = "Open in New Window";

// A link to an item (D14)

// The design, section 8 (D14): hera has no item for the tag.
export const noItemForThatLink = "No item for that link.";

// The design, section 8 (D14): the tag is not in the cache and hera cannot be asked.
export const offlineThatItemOpens = "Offline: that item opens when hera answers.";

// The look and feel (C11.12)

// C11.12: the theme setting's name (the addendum, 2.2).
export const theme = "Theme";

// C11.12: the theme's first choice, the system's own scheme.
export const themeSystem = "System";

// C11.12: the theme's second choice.
export const themeLight = "Light";

// C11.12: the theme's third choice.
export const themeDark = "Dark";

// C11.12: the brand, beside its mark (the addendum, 3.1; the design's 9.1 `name`).
export const brandName = "Agent Inbox";

// C11.12: the hidden unit after the Inbox entry's count (the addendum, 3.1), which is the number of rows the Inbox
// lists, of every run (J126; `StreamView.listed`): the page's own word for them, as in `Nothing waiting`.
export const inboxBadgeUnit = "waiting";

// C11.12: the hidden unit after the Health entry's count of `n` (the addendum, 3.1).
export function healthBadgeUnit(n: number): string {
  return n === 1 ? "device alarm" : "device alarms";
}

// C11.12: a sheet's close button, and a removable thing's button (the addendum, 4.6).
export const close = "Close";

// C11.12: the pill that returns a pane to its foot (the addendum, 4.14).
export const latest = "Latest";

// C11.12: the announcement of an armed option, `label` the option's own (the addendum, 4.1).
export function armed(label: string): string {
  return "Armed: " + label + ". Return to confirm.";
}

// C11.12: the key help's title (the addendum, section 7).
export const keys = "Keys";

// C11.12: the key help's group of keys that work anywhere.
export const keysAnywhere = "Anywhere";

// C11.12: the key help's group for the stream.
export const keysStream = "Stream";

// C11.12: the key help's group for an item.
export const keysItem = "Item";

// C11.12: the key help's group for a chat.
export const keysChat = "Chat";

// C11.12: the key help's group for the fleet.
export const keysFleet = "Fleet";

// C11.12: the key help's group for a pane.
export const keysPane = "Terminal view";

// C11.12: the quick replies' strip's name and their editor's (the addendum, section 8).
export const quickReplies = "Quick replies";

// C11.12: the quick replies' editor, its control that adds a reply.
export const add = "Add";

// C11.12: the quick replies' editor, its control that removes a reply.
export const remove = "Remove";

// C11.12: the quick replies' editor, its control that moves a reply one place up.
export const moveUp = "Move up";

// C11.12: the quick replies' editor, its control that moves a reply one place down.
export const moveDown = "Move down";

// Own (the audit of 2026-12-02 against the web guidance, its second part's row 16; to be entered in C11.7 with the ruling). The name of the
// field of the reply at a place of the quick replies' editor, `place` counted from 1: each row's field was named `Quick replies`, as the group is.
export function quickReplyAt(place: number): string {
  return "Quick reply " + place;
}

// Own (the same row; to be entered in C11.7 with the ruling). The name of the editor's field of a new reply, which was named `Add`, as its button is.
export const newQuickReply = "New quick reply";

// C11.12: the quick replies' editor's status line, `n` the replies kept of the 12 the list holds.
export function quickRepliesCount(n: number): string {
  return n + " of 12";
}

// C11.12: a reply refused for its length, `n` the characters it has after trimming.
export function quickReplyTooLong(n: number): string {
  return "Not added: at most 40 characters, this one has " + n + ".";
}

// C11.12: a reply refused because the list has it already.
export const quickReplyRepeated = "Not added: already in the list.";

// C11.12: a thirteenth reply refused.
export const quickRepliesFull = "Not added: the list holds 12.";

// The dashboard (S10, S11; C11.10)
//
// A session's `reason.text`, its `doing` and its `said` are hera's (C3.8,
// C11.9) and pass through no member: the members below put them in their
// places as they stand.

// C3.8's Word column. A session's word, a map of its served status; null for a status outside the nine, which shows its reason alone.
export function fleetWord(status: string): string | null {
  switch (status) {
    case "unreachable": return "Unreachable";
    case "needs_you": return "Needs you";
    case "error": return "Error";
    case "limited": return "Limited";
    case "paused": return "Paused";
    case "stale": return "Stale";
    case "working": return "Working";
    case "idle": return "Idle";
    case "stopped": return "Stopped";
    default: return null;
  }
}

// Own (John's words of 2026-12-04 and 2026-12-06; core/side/goal.ts). The word of a session's goal by its state (C8.26), in the Fleet's own
// case: in its detail after `Goal: `, and in the summary under an empty Inbox; its row of the Fleet says it as a mark of its own words (`goalMarkWord`). A state this build does not know is said as
// hera sent it.
export function goalWord(state: string): string {
  switch (state) {
    case "active": return "Active";
    case "paused": return "Paused";
    case "blocked": return "Blocked";
    case "budget_limited": return "Budget limited";
    case "complete": return "Complete";
    case "failed": return "Failed";
    // No state of the wire's: what the summary says of an active goal that waits by its own schedule (core/side/goal.ts, `goalReading`; CC-153).
    case "waiting": return "Waiting";
    default: return state;
  }
}

// Own. What stands before a goal's word in a session's detail, `Goal: Blocked`.
export const goalLabel = "Goal: ";

// Own (John's choice of 2026-12-06, "Scheduled wait shows yellow"; CC-153). What a session's detail says after the word of an active goal that
// has a wait scheduled: until when, while that moment is to come, and that the wait has ended, once it has and hera still serves it. `time` is
// the {time} of C11.0, with its day and month before it where that is not the device's own day (`dated`). The comma that joins it to the word
// is `goalThen`, which the line says to a reader's software and to a copy of it and does not draw: `Goal: Active, waiting until 15:00`.
export function goalWaitingUntil(time: string): string {
  return "waiting until " + time;
}
export function goalWaitEnded(time: string): string {
  return "wait ended " + time;
}
export const goalThen = ",";

// Own. A part of a line that stands after a word of it in an element of its own, where the sheet's gap draws the room between the two: the
// part with the text's own space before it, so that a reader's software and a copy of the line have `Blocked since 14:02` and not the two run
// together. The space is the first of its element's line, and is not drawn.
export function afterAWord(part: string): string {
  return " " + part;
}

// Own (the lead's ruling of 2026-12-06, on the first form's bare words: a row whose status reads `Paused` and whose goal is paused said
// `Paused` twice, and nothing said which was the goal's). The mark of a session's goal on its row of the Fleet, which says whose word it is:
// `Goal blocked`, `Goal paused`, `Goal over budget`. The row's control says the same words to a reader's software, after the status's word. The
// detail's line says `Goal: ` before the state's own word, and the summary under an empty Inbox the bare word, since there the line's one word
// is the goal's. A state with no mark of its own is said by its word after `Goal `, in lower case as hera sent it.
export function goalMarkWord(state: string): string {
  switch (state) {
    case "blocked": return "Goal blocked";
    case "paused": return "Goal paused";
    case "budget_limited": return "Goal over budget";
    case "failed": return "Goal failed";
    case "waiting": return "Goal waiting";
    default: return "Goal " + state;
  }
}

// C11.10. A session's role mark (C3.7); null for a role outside the three.
export function roleMark(role: string): string | null {
  switch (role) {
    case "director": return "director";
    case "steward": return "steward";
    case "conductor": return "conductor";
    default: return null;
  }
}

// C10.2. The Fleet's header: hera and the sessions it lists.
export function fleetHostCount(host: string, n: number): string {
  return host + " " + n;
}

// C10.2. The Fleet's header: the sessions the remotes list, summed.
export function fleetRemotes(n: number): string {
  return "remotes " + n;
}

// C10.2; Lines.swift (its two functions of that name). The Fleet's header while agent-mail is paused on `host`; `asOf` is the {time} of C11.0 while the read behind it is old, and null leaves it out.
export function mailPaused(host: string, asOf: string | null): string {
  return asOf === null ? "mail paused on " + host : "mail paused on " + host + " as of " + asOf;
}

// C10.2. The failure line of one of the fleet's three readers, by its name in the health's `sources`; null for any other source.
export function fleetSourceFailed(source: string): string | null {
  switch (source) {
    case "channels": return "Topics unreadable: agent-mail channels failed";
    case "mail_doctor": return "Mail pause unknown: agent-mail doctor failed";
    case "session_output": return "Last responses unreadable: agent-deck session output failed";
    default: return null;
  }
}

// C11.10. The first section's heading: the sessions whose word is Needs you, and how many.
export function needsYou(n: number): string {
  return "Needs you " + n;
}

// C11.10. The first section's entry, without its count.
export const needsYouEntry = "Needs you";

// C11.10. A section's heading.
export const stewardsAndConductors = "Stewards and conductors";

// C11.10. A section's heading.
export const topics = "Topics";

// C11.10. The entry for the hosts' sections.
export const hosts = "Hosts";

// C11.10. A host's section's heading.
export function sessionsOn(host: string): string {
  return "Sessions \u00B7 " + host;
}

// C11.10. A host's line: its archived sessions, which the snapshot leaves out and counts.
export function archived(n: number): string {
  return n + " archived";
}

// C11.10. A host's line while its listing fails. `time` is the {time} of C11.0, of the host's `since`.
export function hostUnreachableSince(time: string): string {
  return "unreachable since " + time;
}

// C11.10. A host's collapsed group of stopped sessions.
export function stoppedGroup(n: number): string {
  return "Stopped " + n + " \u203A";
}

// C11.10. One of the Fleet table's sort orders, and the heading of a steward's detail over its word and its line.
export const status = "Status";

// C11.10. One of the Fleet table's sort orders.
export const sortHost = "Host";

// C11.10. One of the Fleet table's sort orders.
export const sortLastActivity = "Last activity";

// Lines.swift, where it is the palette's word; here the Fleet table's second column.
export const sessions = "Sessions";

// C11.10. A grey value's time, and the Fleet's header's while its snapshot is old: `time` is the {time} of C11.0, and a pane's capture gives the {time_s}.
export function asOf(time: string): string {
  return "as of " + time;
}

// C11.10. A session row's last line while the session does something its doing line names; `doing` is hera's (C11.9), as it stands.
export function doing(doing: string): string {
  return "doing: " + doing;
}

// C11.10. A session row's last line otherwise: the first line of its last response. `time` is the {time} of C11.0, of `said_at`, and null, when the read gives none, leaves it out.
export function said(said: string, time: string | null): string {
  return time === null ? 'said "' + said + '"' : "said " + time + ' "' + said + '"';
}

// C11.10. A topic or a channel as agent-mail writes it.
export function plus(name: string): string {
  return "+" + name;
}

// C11.10. A steward's line, from its STATUS. `lastPost` is an age as ageWithin gives it, and null, when STATUS gives no stamp, ends the line `last post none`.
export function stewardLine(tick: number, open: number, active: number, lastPost: string | null): string {
  return "tick " + tick + " \u00B7 open " + open + " \u00B7 active " + active + " \u00B7 " + (lastPost === null ? "last post none" : "last post " + lastPost + " ago");
}

// C11.10. After a steward's line while its STATUS reports its doorbell missing.
export const doorbellMissing = "doorbell missing";

// C11.10. A steward's line while its STATUS is missing or out of its form.
export const noStatus = "no STATUS";

// C11.10. The line of a conductor that has no session, and of the director while it does not run.
export const notRunning = "not running";

// C11.10. The director's line. `lastScan` is an age as ageWithin gives it, of the scanner's last pass, and null, when the health gives none, leaves it out.
export function directorLine(running: boolean, lastScan: string | null): string {
  if (!running) return notRunning;
  return lastScan === null ? "running" : "running \u00B7 last scan " + lastScan + " ago";
}

// C11.10. A topic's posts in the last 7 days.
export function posts(n: number): string {
  return n === 1 ? "1 post in 7 days" : n + " posts in 7 days";
}

// C11.10. A topic's newest post. `time` is hmZ's, and null, without one, reads `last post none`.
export function lastPost(time: string | null): string {
  return time === null ? "last post none" : "last " + time;
}

// C11.10. A topic's listed subscribers, counted.
export function members(n: number): string {
  return n === 1 ? "1 member" : n + " members";
}

// C11.10. Under the topics while agent-mail cut its text.
export const topicsCut = "Topics cut at 8 KB";

// The design's own, by the coordinator's ruling of 2026-11-19 on the fleet
// plan's first open decision (E19): C11.10's line for a Mac that has idled,
// said of the page. It stands where a screen holds no text because its page
// may show none; since J208 that is a hidden page alone, no idle purge being
// made of a page on screen. It joins C11.10's amendment.
export const hiddenWhileIdle = "Hidden while this page is idle";

// C11.10. In the Fleet's list, under its header, where there is no snapshot to draw and hera cannot be reached.
export const nothingToShowWhileUnreachable = "Nothing to show while hera is unreachable";

// A topic, a session's detail and a steward's (S10.5, S10.6; C11.10)

// C11.10. A heading of a topic's screen and of a steward's detail.
export const purpose = "Purpose";

// C11.10. A topic's screen: the heading over the names agent-mail lists.
export const subscribersListed = "Subscribers listed";

// C11.10. A topic's screen: the steward whose topic it is.
export function stewardNamed(name: string): string {
  return "Steward " + name;
}

// C11.10. A topic's screen, for a topic that no steward keeps.
export const noSteward = "No steward";

// C11.10. A session's detail: the heading over its last response. `time` is the {time} of C11.0, and null, when the response carries none, leaves it out.
export function lastResponse(time: string | null): string {
  return time === null ? "Last response" : "Last response " + time;
}

// C11.10. A session's detail, for a session that has said nothing yet.
export const noLastResponse = "No last response";

// C11.10. A session's detail, under a last response that hera cut.
export const lastResponseCut = "Last response cut at 64 KB";

// C11.10. A session's detail: the heading over its doing line.
export const doingHeading = "Doing";

// C11.10. A session's detail: the heading over its open items.
export const openItems = "Open items";

// C11.10. A steward's detail: the heading over TOPIC.md's members.
export const membersHeading = "Members";

// C11.10. A steward's detail: the heading over its open questions.
export const openQuestions = "Open questions";

// C11.10. A steward's detail: the heading over its newest decisions.
export const decisions = "Decisions";

// C11.10. A steward's Digest, the control whose write the strip shows as digestHeld.
export const stewardDigest = "Digest";

// C11.10. A steward's detail: the control that reads DIGEST.md's text.
export const readDigest = "Read DIGEST.md";

// C11.10. A steward's detail, for a steward that has no DIGEST.md.
export const noDigest = "No DIGEST.md";

// C11.10. A steward's detail, under a DIGEST.md that hera cut.
export const digestCut = "DIGEST.md cut at 32 KB";

// C11.10. A member's row, each cell as TOPIC.md writes it.
export function member(name: string, host: string, harness: string): string {
  return name + " \u00B7 " + host + " \u00B7 " + harness;
}

// C11.10. A decision's line. `time` is hmZ's, of its stamp. Its
// question is `{q_id} {letter}`, the q-id alone without a letter, and nothing
// without a q-id. Its last part is by `by`: John, the steward's default, a
// worker, and for `other` and any value outside the list, `who`, the field as
// the steward wrote it (C3.7).
export function decision(decision: string, time: string, qId: string | null, letter: string | null, by: string, who: string): string {
  const question = qId === null ? null : letter === null ? qId : qId + " " + letter;
  return [decision + " " + time, question, decider(by, who)].filter((part): part is string => part !== null).join(" \u00B7 ");
}

// C11.10: who decided, by a decision's `by`.
function decider(by: string, who: string): string {
  switch (by) {
    case "john": return "by John";
    case "default": return "by steward default";
    case "worker": return "by a worker";
    default: return "by " + who;
  }
}

// The rows as a screen reader says them

// Lines.swift (`spoken`). A row's parts joined by `, `, then each of `after` after `. `; a null of either is left out.
function spoken(parts: readonly (string | null)[], after: readonly (string | null)[]): string {
  const present = (list: readonly (string | null)[]): string[] => list.filter((part): part is string => part !== null);
  return [present(parts).join(", "), ...present(after)].join(". ");
}

// A session's row: its word, its goal's mark as the row draws it (`goalMarkWord`), that he has flagged it, title, host, reason, role mark and age, a part the row lacks left out, then each of `after`: the row's last line and the `as of` of what is grey. `age` is ageSpokenSeconds'.
export function fleetRowSpoken(word: string | null, title: string, host: string, reason: string, role: string | null, age: string | null, after: readonly string[], goal: string | null = null,
  isFlagged: boolean = false): string {
  return spoken([word, goal, isFlagged ? flaggedWord : null, title, "on " + host, reason, role, age], after);
}

// A conductor's row: its name, its topic as `plus` gives it, its word and its reason, a part the row lacks left out, then its line and, while the row is grey, its `asOf`.
export function conductorRowSpoken(name: string, topic: string | null, word: string | null, reason: string | null, line: string, asOf: string | null): string {
  return spoken([name, topic, word, reason], [line, asOf]);
}

// A topic's row: its name as `plus` gives it, then its line and, while the row is grey, its `asOf`.
export function topicRowSpoken(name: string, line: string, asOf: string | null): string {
  return spoken([name], [line, asOf]);
}

// The pane, the search, the inspector and the way back (S6.9, S11; the design, 7.8 and section 8)

// The pane's one control, which copies the command that attaches a terminal to the session.
export const copy = "Copy";

// C11.7; John's decisions J46 (2026-11-22) and J62 (2026-11-24). What a pane's Copy reads, in the button's place, for about 2 seconds after a copy the browser took, and what the page's notice line reads for about 2 seconds after `Copy id` on a row, an item or a chat, by the same outcome.
export const copied = "Copied";

// C11.7; John's decisions J46 (2026-11-22) and J62 (2026-11-24). What a pane's Copy reads, in the button's place, for about 2 seconds after a copy the browser refused or could not make, and what the page's notice line reads for about 2 seconds after `Copy id` on a row, an item or a chat, by the same outcome.
export const couldNotCopy = "Could not copy.";

// The coordinator's wording, for John's word of 2026-12-02. What the page's notice line reads for about 2 seconds after a press on a row's own button that
// the list's stillness refused though the row had stood its settle time: the row had just come under a pointer at rest, or the press was a later click of a
// double click (core/stream/stillness.ts, `refused`). The row takes the next press on it.
export const listMoved = "The list moved. Press again.";

// Own (the lead's ruling of 2026-12-05, on John's word of that day: a press either becomes an answer or the page tells him plainly that it did not).
// What the page's notice line reads for about 2 seconds after a press on a control that waits its settle time, drawn as ready and taking no press:
// a row's own button as its row comes, an item's option as its screen opens or its text comes back (core/app/waitingPress.ts).
export const notTaken = "Not taken. Press again.";

// What became of the item of a row that stands as it was (stream/stable.ts; John's word of 2026-12-03: what he sees
// does not change under him): hera took it, answered elsewhere, superseded or withdrawn; or it asks otherwise now,
// and its new row is at the list's end. Each is short enough for the place a row's age stands in. A row whose item
// is in the stream still and is answered at its terminal alone, as every question is under hera's switch, has not
// stopped waiting, and reads `answerInThePaneHeading` there (stream/screen.ts).
export const rowGone = "No longer waiting";
export const rowChanged = "Changed: see the end";

// The control that shows and hides the inspector.
export const inspector = "Inspector";

// J102. The control at the head of the list that hides the navigation at the page's side, and shows it again.
export const sidebar = "Sidebar";

// The Fleet's search field.
export const search = "Search";

// The way back from a pushed screen.
export const back = "Back";

// The design, 7.8. A pane's view while another view of the device polls the pane.
export const paneOpenElsewhere = "The terminal view is open in another window.";

// The design, 7.8. The control that takes the pane's polling over to this view.
export const showItHere = "Show it here";

// The history (S5.4)

// S5.4. The history's filter to the items John answered himself.
export const recentlyAnswered = "Recently Answered";

// The decision log (John's word of 2026-12-05, J172): Read's view of what was answered, one line each.
export const decisionLog = "Decision log";

// The decision log's mark on a line that hera approved by herself (`autoApproved` of history/days.ts).
export const decisionAuto = "auto";

// What a screen reader says before that mark's line, where the eye has the mark.
export const decisionAutoSpoken = "Auto-approved: ";

// The decision log's head (John's word of 2026-12-06: "I didn't see any 'auto-accept' entries. Can you make those more
// visible? And have there been any?"): how many of the answers the log lists hera approved by herself, said where there
// is none as well, so that a log with no mark reads as none and not as a mark he missed.
export function decisionSummary(auto: number, answers: number): string {
  const read = answers === 1 ? "the 1 answer read so far" : "the " + String(answers) + " answers read so far";
  return auto === 0 ? "No auto-approvals among " + read : String(auto) + " auto-approved among " + read;
}

// The decision log over pages that hold no answer yet.
export const noDecisionsYet = "No decisions in what is read so far.";

// S5.4. Puts an item the history lists back in the unread stream.
export const markUnread = "Mark unread";

// History/History.swift. The title of the day the clock is in. Any other day's is `dayOf`.
export const dayToday = "Today";

// History/History.swift. The title of the day before it.
export const dayYesterday = "Yesterday";

// S5.4. The history's first line, the day so far. `medianSeconds` is the {s} of the median, with its one decimal, and null, while the device's log holds no answer's duration, leaves the parenthesis out.
export function today(handled: number, answered: number, medianSeconds: string | null, elsewhere: number, read: number): string {
  const median = medianSeconds === null ? "" : " (median " + medianSeconds + " s)";
  return "Today: " + handled + " handled \u00B7 " + answered + " answered" + median + " \u00B7 " + elsewhere + " elsewhere \u00B7 " + read + " read";
}

// S5.4. The history's control for `D-n undo` of a steward's decision. `decision` is the steward's `D-n`.
export function undoDecision(decision: string): string {
  return "Undo " + decision;
}

// S5.4, C11.6. The question asked before `D-n undo` goes: C11.1's `confirm_control` form with C11.6's effect for that control.
export function confirmUndoDecision(decision: string): string {
  return confirmControl("undo decision " + decision);
}

// What the search shows when hera has no hit for what John typed.
export const searchFoundNothing = "Nothing found.";

// Own (the lead's word of 2026-12-04). In the rows' place of a Read that was read through and lists nothing, and of Recently Answered where he has
// answered nothing of what it lists: the screen stood there with its search field and no word. Read lists what left the stream in the last three
// days (HISTORY_REACH_MS of history/model.ts; John's word of 2026-12-14), and the line says no more than that: until then it read
// `Nothing answered yet.`, which an answer of four days ago would have made false.
export const nothingAnsweredInThreeDays = "Nothing answered in the last 3 days.";

// What the search shows when it could not be done and hera gave
// no line of its own: here, for a search whose call was never sent
// (`searchLine` of history/search.ts).
export const searchFailed = "Search failed.";

// C10.1. The day's reconciliation of Discord pages against the app's items, from the three numbers of C10.1's `reconciliation` that it shows.
export function reconciliation(discordPages: number, appItems: number, missedMenus: number): string {
  return "Discord pages today: " + discordPages + " \u00B7 in the app: " + appItems + " \u00B7 menus not read by the scanner: " + missedMenus;
}

// Health (S5.3, C10.1; the design, section 8)

// Health's sections, each named for the block of C10.1 it shows.
export const gateway = "Gateway";

export const scanner = "Scanner";

export const sources = "Sources";

export const writes = "Writes";

// Health's block of the sessions whose own questions hera cannot read now
// (C10.1 `unread_sessions`; the lead's wording of 2026-12-04, in John's
// terms). None of the three below is in C11 or in Lines.swift.
export const unreadSessions = "Sessions whose questions hera cannot read";

// Why hera cannot read one such session's questions, in plain words, by the
// cause she names: `no_record`, `host_unread`, and `unreadable`, whose words
// a cause this build does not know reads as too. And `dialog_unread` (C8.23;
// current-gateway's word of 2026-12-04): a session whose record she DID
// read, which shows a dialog waiting, and whose dialog she has not been
// able to read on its screen for a minute: a Pi session's goal draft, and
// since C8.24 a Claude session's menu at its usage limit, in a pane too
// narrow or too short to show it whole. The cause does not say which of the
// two, so the line names neither: it said `its goal draft's dialog` until
// 2026-12-04, which was not so of a limit's menu. No item is made of such a
// dialog, so the line says where it is answered, in the words the page has
// for an answer it cannot take ("answer at the terminal"); `unreadable`'s
// words would say of it what is not so. Each of the other three says where to
// look as well (the lead's word of 2026-12-04): whether such a session asks
// anything hera cannot say, and its terminal is the one place that shows it.
export function unreadCause(cause: string): string {
  switch (cause) {
    case "no_record": return "hera finds no record of its conversation: look at its terminal";
    case "host_unread": return "its host did not answer: look at its terminal";
    case "dialog_unread": return "its dialog could not be read: answer at the terminal";
    default: return "its record could not be read: look at its terminal";
  }
}

// One such session's row, beside its title: its host, why, and since when. `since` is the {time} of C11.0 as Health reads a time, and null, when the snapshot's cannot be read, leaves it out.
export function unreadSession(host: string, cause: string, since: string | null): string {
  return host + " \u00B7 " + unreadCause(cause) + (since === null ? "" : " \u00B7 since " + since);
}

export const routerCopy = "Router copy";

export const notifier = "Notifier";

export const executors = "Executors";

// Lines.swift (its constant `reconciliation`, a name the footer's line has here).
export const reconciliationHeading = "Reconciliation";

export const roster = "Roster";

// The section of the device's own alarms.
export const alarms = "Alarms";

// John's own word (W7; his J50, and his J58 on the plan's Q33, which accepted the words as proposed). The heading of Health's list of the alarms John
// acknowledged, under those that stand: 30 days is how long an acknowledged alarm's record is kept (ALARM_KEPT_MS of security/state.ts).
export const acknowledgedAlarms = "Acknowledged in the last 30 days";

// The gateway's `env`.
export const environment = "Environment";

// The gateway's `commit`.
export const commit = "Commit";

// The gateway's `started_at`.
export const started = "Started";

// The scanner's `last_pass_at`.
export const lastPass = "Last pass";

// The scanner's `last_pass_ok`.
export const lastPassSucceeded = "Last pass succeeded";

// The scanner's `silent_s`.
export const silentFor = "Silent for";

// The scanner's `hosts_ok`.
export const hostsReached = "Hosts reached";

// The scanner's `hosts_failed`.
export const hostsFailed = "Hosts failed";

// The writes' `enabled`.
export const writesEnabled = "Enabled";

// The writes' `kill_switch`.
export const killSwitch = "Kill switch";

// The writes' `breaker`.
export const breaker = "Breaker";

// The router copy's `approved_at`.
export const approved = "Approved";

// The router copy's `commits_since`.
export const commitsSince = "Commits since";

// The router copy's `files_changed`.
export const filesChanged = "Files changed";

// The router copy's `drift`.
export const drift = "Drift";

// C11.7. The router copy's `capabilities`.
export const capabilities = "Capabilities";

// The notifier's `sent_today`.
export const sentToday = "Sent today";

// The notifier's `limit`.
export const limit = "Limit";

// The notifier's `mode`.
export const mode = "Mode";

// The reconciliation's `date`.
export const date = "Date";

// The reconciliation's `missing`.
export const missing = "Missing";

// The reconciliation's `app_only`.
export const appOnly = "Only in the app";

// Own, 5 (the design, 10.2). The label of the notifier's `push`.
export const webPush = "Web push";

// Own, 6 (the design, 10.2). The label of the notifier's own state, which is Home Assistant's.
export const homeAssistant = "Home Assistant";

// Own, 7 (the design, 5.6, row 11). The label of the health's `proxy`.
export const proxy = "Proxy";

// The kill switch's state, and two of the full swipe's choices.
export const on = "On";

export const off = "Off";

// The breaker's state, a first word of `stateSince`.
export const tripped = "tripped";

export const notTripped = "not tripped";

// A paused path's state, a first word of `stateSince`.
export const paused = "paused";

// Health's value for a field the snapshot gives as null: the dash of an absent value.
export const noValue = "\u2014";

// A host the scanner watches (C10.1 `hosts`). `since` is the {time} of C11.0, of the host's `since`, and null, when the snapshot gives none, leaves it out; a reachable host names none.
export function hostHealth(reachable: boolean, since: string | null, open: number, blocking: number): string {
  const state = reachable ? "reachable" : since === null ? "unreachable" : hostUnreachableSince(since);
  return state + " \u00B7 " + open + " open \u00B7 " + blocking + " blocking";
}

// A state, since when and why: the breaker's, a paused path's and the notifier's. `state` is one of the words above or the gateway's as it stands, `since` the {time} of C11.0 and `cause` the gateway's as it stands; a null of either leaves its part out.
export function stateSince(state: string, since: string | null, cause: string | null): string {
  return state + (since === null ? "" : " since " + since) + (cause === null ? "" : ": " + cause);
}

// A number of seconds, as the scanner's silence, and as the hold's range says its own value; `noValue` for null.
export function seconds(n: number | null): string {
  return n === null ? noValue : n + " s";
}

// A health field that is a yes or a no; `noValue` for null.
export function yesOrNo(value: boolean | null): string {
  return value === null ? noValue : value ? yes : no;
}

// Names as the gateway sent them, joined by a comma and a space: the hosts the scanner reached and those it failed.
export function list(names: readonly string[]): string {
  return names.join(", ");
}

// C11.7. The router copy's capabilities as Health shows them: the
// names of those that are true, in the order R1, R2, R6, R8, where R8 reads
// `R8 (answers only)` while the copy carries the one-time answers without No,
// then chat, and `Handover` last; `noValue` when none is true, and for a
// gateway that reports none (null).
export function capabilityNames(capabilities: RouterCapabilities | null): string {
  if (capabilities === null) return noValue;
  const names = [
    capabilities.r1 ? "R1" : null,
    capabilities.r2 ? "R2" : null,
    capabilities.r6 ? "R6" : null,
    capabilities.r8 ? (capabilities.no_then_chat ? "R8" : "R8 (answers only)") : null,
    capabilities.handover ? "Handover" : null,
  ].filter((name): name is string => name !== null);
  return names.length === 0 ? noValue : names.join(" ");
}

// A commit as the review and Health show it: its first seven characters, git's short form, so that a value of seven or fewer stands whole; `noValue` for a commit the snapshot gives as null.
export function shortCommit(commit: string | null): string {
  return commit === null ? noValue : commit.slice(0, 7);
}

// Own, 8 (C10.1 `notifier.push`). Web push's value in Health: its state as hera served it, and the browsers subscribed.
export function pushHealth(state: string, devices: number): string {
  return state + " \u00B7 " + (devices === 1 ? "1 browser" : devices + " browsers");
}

// C11.1 (`breaker_tripped`, as C0.7 words it for a browser). A chat's composer while the health's breaker is tripped and no send was refused yet: hera's own line for a write refused then, said before John types (chat/standing.ts).
export const answersPausedBreaker = "Answers paused: too many in a short time. Reset it at hera's terminal: agent-inbox breaker reset.";

// Acknowledges one of the device's alarms.
export const acknowledge = "Acknowledge";

// Opens the router copy's review.
export const reviewRouter = "Review router";

// Own, 1 (the design, 5.6, row 15; E10). Under a tripped breaker, which no browser clears.
export const breakerResetAtTerminal = "Reset it at hera's terminal: agent-inbox breaker reset";

// The design, 9.3. The control that loads the bundle `updateReady` names.
export const reload = "Reload";

// Own, 2 (the design, 9.3). The question Reload asks before it drops a Positron draft.
export const reloadDropsDraft = "Reload and lose the Positron draft?";

// C11.7, by John's J52 (2026-11-23), who accepted the words of W5's fix wave (X6) as written. The question Reload asks before it drops a letter chosen on a personal item's reply.
export const reloadDropsReply = "Reload and lose the reply you began?";

// The device's alarms (S12.9; the design, 5.5)

// `seq` is the record the chain broke at, in plain digits.
export function auditChainBroke(seq: number): string {
  return "The audit chain broke at record " + seq + ".";
}

// C11.7. C2.4's base rule: hera pruned the audit past `seq`, the checkpoint this device had verified.
export function auditPrunedPastCheckpoint(seq: number): string {
  return "The audit was pruned past this device's checkpoint at record " + seq + ".";
}

// C11.7. An audit whose head is below `seq`, the checkpoint this device had verified.
export function auditEndsBeforeCheckpoint(seq: number): string {
  return "The audit ends before this device's checkpoint at record " + seq + ".";
}

// John's own word (W7; his J51, and his J58 on the plan's Q33, which accepted the words as proposed). The instruction after a rewound audit's line.
export const pairAgain = "Pair this browser again.";

// The line of a web device's alarm for an audit that ends before its checkpoint (J51): C11.7's line, then the instruction, since the alarm takes no
// acknowledgement and stands until the browser is paired anew.
export function auditRewound(seq: number): string {
  return auditEndsBeforeCheckpoint(seq) + " " + pairAgain;
}

// S12.9, C11.7; John's own words (J67, 2026-11-25). An answer or a message recorded in this device's name that its journal lacks, and since
// John's decision J54 any other signed write so recorded (C2.4): the line says `An action` of each. `deviceName` is shown as it stands.
// hera's own notice `answer-unsigned` (C11.8) and Lines.swift keep the earlier words, `An answer ... that it did not send`.
export function strangerAnswer(deviceName: string): string {
  return "An action was recorded in your " + deviceName + "'s name that it did not take.";
}

// Own, 9. The name in `strangerAnswer` before any roster names this device.
export const thisBrowser = "this browser";

// The design, 5.5. A device that turned active and that this browser has not acknowledged. `name` and `platform` are shown as they stand; `time` is `dated`'s, of the device's pairing.
export function newDevicePaired(name: string, platform: string, time: string): string {
  return "New device paired: " + name + " (" + platform + "), " + time;
}

// The router review (S12.1, C3.5)

// Approves the review's head.
export const approve = "Approve";

// The review's section of commits.
export const commits = "Commits";

// The review's section of files.
export const files = "Files";

// C3.5. The confirmation asked before the review's head is approved. `short` is `shortCommit`'s.
export function approveCommit(short: string): string {
  return "Approve " + short + "?";
}

// C11.1 (`review_altered`). In place of Approve while a diff of the review is altered: the line hera would answer an approval with, shown before any is sent.
export const reviewAltered = "Masked or invisible content in the diff: approve it at hera's terminal.";

// Own (the lead's word of 2026-12-04). At the review's foot where there is nothing he can approve from the page, in Approve's place. Before a first
// approval, which no device makes: where it is made, with the command as the gateway's README gives it in its steps, `agent-inbox approve-router
// <commit>`, the commit being the head he has just read, by its whole id as the review holds it: so that what he approves at the terminal is what
// the review showed him, and not whatever the head has become by then. Where the review holds no head, the command stands without one, as the
// gateway's own notice of an unapproved copy has it. And at the approved head.
export function reviewFirstApproval(head: string | null): string {
  return "No copy is approved yet. The first approval is made at hera's terminal: agent-inbox approve-router" + (head === null ? "" : " " + head);
}
export const nothingToApprove = "Nothing to approve.";

// C3.5. Under a diff that hera cut.
export const diffTruncated = "Diff truncated at 256 KiB";

// Settings (S5.6, S6.6; the design, 5.3, 9.1 and 10.2)

// The hold's setting, from 0 to 5 s.
export function hold(seconds: number): string {
  return "Hold " + seconds + " s";
}

// The design, section 8 (E17). The setting that doubles the hold.
export const doubleTheHold = "Double the hold";

// The full swipe's setting, which governs only the swipe that answers.
export const fullSwipe = "Full swipe to answer";

// Under the full swipe's setting.
export const fullSwipeFooter = "A full swipe still marks a notice read or a chat done for now.";

// Each choice of the full swipe's setting, by the settings' own value.
export function fullSwipeSetting(setting: "on" | "off" | "automatic"): string {
  switch (setting) {
    case "on": return on;
    case "off": return off;
    case "automatic": return "Automatic";
  }
}

// Once `automatic` has turned the full swipe off: `n` full-swipe answers corrected of `m`, as kept with the trip.
export function fullSwipeTripped(n: number, m: number): string {
  return "Full swipe turned off: " + n + " of " + m + " corrected";
}

// Saves the time log's records.
export const exportTimeLog = "Export time log";

// Lines.swift (`rosterDevice`), with the pairing time where it had the key
// storage (the design, 5.3). A device of the roster: its platform and state as
// hera sent them, then `since` and `time`, which is `dated`'s, of its pairing,
// and `this device` for the one the page runs on; a null time and any other
// device leave their part out.
export function rosterDevice(platform: string, state: string, time: string | null, isThisDevice: boolean): string {
  return [platform, state, time === null ? null : since(time), isThisDevice ? "this device" : null]
    .filter((part): part is string => part !== null)
    .join(" \u00B7 ");
}

// John's word of 2026-12-17 (J238), of the two checkboxes that stood here, `Web push on this device` and `Notify here while this page is open`:
// "It sounds like it should either be neither selected or one selected, but never both. If that's the case, why isn't it just a drop-down with 3
// options?" The one setting of this browser's notifications, a choice of three (core/settings/notify.ts): its name, and after `Off` (`off`) its
// two other choices, each with the line that stands under it whether or not it is the one chosen. None of the seven is in Lines.swift.
export const notifications = "Notifications";

// The page's own (core/notifyHere.ts; J224): what raises them and when, what it costs, a tab that follows hera's stream while it is hidden
// (the lead's word of 2026-12-14; net/listen.ts), and that no push service has a part in it.
export const notifyWhileOpen = "While an Inbox tab is open";

export const notifyWhileOpenSays = "The page raises them itself while a tab of it is open and you are looking elsewhere. "
  + "That tab stays connected to hera in the background, and no notification leaves this device.";

// Web push (the design, 10.2; core/push.ts): who sends them, through whose service, that the service cannot read them, and that no tab is needed.
export const notifyAlways = "Always, by web push";

export const notifyAlwaysSays = "hera sends them through this browser's push service (Mozilla's for Firefox, Apple's for Safari, Google's for Chrome), "
  + "encrypted to this browser, even with no Inbox tab open.";

// What that choice costs a tab that is open all the same (CC-206; audit 51, finding 2): hidden, it follows hera's stream as a tab of the page's own
// does (net/listen.ts), for the count on its title and its icon alone. It stands after `notifyAlwaysSays`, under the same choice, in a browser whose
// page in the background runs on, which is one that is offered `While an Inbox tab is open`; on iOS and iPadOS, where no page listens, it is left out.
export const notifyAlwaysTabSays = "An Inbox tab that is open stays connected to hera in the background, to keep its count current.";

// In the choices' place where this browser can be offered neither: it has no notifications, or no service worker to raise them through.
export const noNotificationsHere = "This browser cannot show the Inbox's notifications.";

// John's word of 2026-12-09 (J200): "This is the text for the "why" question, although it should be customizable in the Settings". The name of
// that setting, the question the Why link of a paused or blocked Pi session's line sends (stream/glance.ts). Neither it nor the two after it is
// in C11 or in Lines.swift.
export const whyQuestion = "Why question";

// Under its field: what the text is for, that it is this device's alone, as every setting kept in the page is, and that an empty one is no question.
export const whyQuestionSays = "What the Why link sends a paused or blocked Pi session, from the fleet's summary. "
  + "For this device only; left empty, it is the default again.";

// The control that gives the build's own question back.
export const useTheDefault = "Use the default";

// John's word of 2026-12-03: "a global checkbox labelled 'Auto-approve'". The
// gateway's own setting, one for every device (core/settings/autoApprove.ts).
// Neither is in C11 or in Lines.swift.
export const autoApprove = "Auto-approve";

// Under that checkbox: what it does, in his terms, and where what it did is read. By his choice of the same evening it never answers a protected question.
// Since his word of 2026-12-08 (J193) it answers "not just questions of 'approve or not' but also those that ask 'authorize or not'", under the one name.
// And since his J264 and J267 of 2026-12-22 (CC-234) a message's one suggested reply, where it approves or only says to go on.
export const autoApproveSays = "Approves a session's plain approve-or-not and authorize-or-not questions for you, "
  + "and sends the one reply that an agent asks for where it approves or says to go on. "
  + "Protected ones still come to you, and each approval is listed under Read.";

// John's J247 of 2026-12-20 (CC-222): a second checkbox under Auto-approve, named so, with which hera approves a
// protected question too while Auto-approve is on. Where it is drawn, Auto-approve's line says so in its place.
export const autoApproveProtected = "Auto-allow even for risky operations";
export const autoApproveSaysBeside = "Approves a session's plain approve-or-not and authorize-or-not questions for you, "
  + "and sends the one reply that an agent asks for where it approves or says to go on. "
  + "Protected ones still come to you unless the box below is checked, and each approval is listed under Read.";

// The design, 10.2. In the place of the setting's choice of web push where push needs the installed app.
export const installToTurnPushOn = "Install the app to the Home Screen to turn web push on";

// Own, 3. Under the setting where the browser refuses the permission and web push is the one choice it offers.
export const webPushBlocked = "Web push is blocked for this site in the browser's settings";

// John's word of 2026-12-14 (J224): "I also want you to use browser notifications so that when that page is loaded and running in Firefox, I
// will receive notifications about new inbox entries when they appear" (core/notifyHere.ts). Under the setting's choices where the browser
// refuses the permission: web push's line of the same case (webPushBlocked), of notifications. Neither it nor the one after it is in Lines.swift.
export const notificationsBlocked = "Notifications are blocked for this site in the browser's settings";

// The title of the notification the page raises for a Positron item, over the body `Positron item`: the title a push's card of such an item
// is shown under (C11.11's summary title; the worker's FALLBACK_TITLE of sw/push.ts, which test/core/notifyHere.test.ts holds it to). No
// word of the item, of its session or of its host.
export const notificationTitle = "Agent inbox";

// The body of the one notification a page raises for the many rows a catch-up brought (core/notifyHere.ts; the lead's word of 2026-12-14):
// their count and the client's own words, and no word of any item or session.
export function newItemsWaiting(count: number): string {
  return String(count) + " new items are waiting";
}

// Own (the lead's word of 2026-12-04). After hera's line that web push is not set up on her, in Settings: what sets it up, the four steps of the
// gateway's README under "Web push", "Turning it on at hera", each by its own name there, and where they stand whole.
export const webPushSetUp = "To set it up, at hera: make a key with agent-inbox vapid new, keep it in the login keychain as agent-inbox-vapid-key, "
  + "set push_contact in gateway.toml, and restart the gateway. The gateway's README has each step under \"Web push\".";

// The design, 10.2. Asks hera for a test push.
export const sendATest = "Send a test";

// C11.7; C7.10. This browser's subscription, its `host` and its `state` both as hera served them.
export function pushSubscription(host: string, state: string): string {
  return host + " \u00B7 " + state;
}

// Own, 4 (the design, 9.1's three ways). How the app is installed.
export const installHint = "Install: Add to Home Screen, Add to Dock, or the browser's Install";

// The key map and the palette (S11; the design, section 8)

// The sheet `?` opens.
export const keyMap = "Key map";

// The sheet that finds any action, any session and any item by id.
export const commandPalette = "Command palette";

// The palette's section of actions.
export const actions = "Actions";

// The palette's section of items.
export const items = "Items";

// The palette's section of conductors.
export const conductors = "Conductors";

// The choice of an option by its place, 1 to 9.
export function option(n: number): string {
  return "Option " + n;
}

// The action of `E`, which no control on screen names.
export const markReadOrDone = "Mark read or Done for now";

export const pageDown = "Page down";

export const pageUp = "Page up";

export const sendAndNext = "Send and next";

// App/KeyMap.swift (its rows' names for the caps). A key as its cap reads, for
// the key help: `key` is a keyboard event's own name for it. A letter stands
// in capitals, Enter reads Return, the space Space, Escape Esc, the two arrows
// their arrows, and any other key as it is; the command mark stands before it
// for `meta`, and then the shift mark for `shift`.
export function keyCap(key: string, mods: { meta: boolean; shift: boolean }): string {
  return (mods.meta ? "\u2318" : "") + (mods.shift ? "\u21E7" : "") + capName(key);
}

// The name on a key's cap, without its marks.
function capName(key: string): string {
  switch (key) {
    case "Enter": return "Return";
    case " ": return "Space";
    case "Escape": return "Esc";
    case "ArrowDown": return "\u2193";
    case "ArrowUp": return "\u2191";
    default: return /^[a-z]$/.test(key) ? key.toUpperCase() : key;
  }
}

// C11.7; the design, section 8. Between the two keys of a sequence, as `G` then `I`.
export const keyThen = "then";

// Clock times (C11.0)

// The fields of `millis` in `timeZone`, two digits each and joined by colons.
// The fields are taken from formatToParts and never from a locale's own
// pattern, so the browser's locale and its clock setting change nothing.
function clock(millis: number, timeZone: string, second: "2-digit" | undefined): string {
  const format = new Intl.DateTimeFormat("en-GB", { timeZone, hourCycle: "h23", hour: "2-digit", minute: "2-digit", second });
  return format.formatToParts(millis)
    .filter((part) => part.type === "hour" || part.type === "minute" || part.type === "second")
    .map((part) => part.value)
    .join(":");
}

// C11.0's {time}: HH:MM, 24-hour, in `timeZone`, whatever the browser's locale. `millis` is a moment as time.ts has it.
export function hm(millis: number, timeZone: string): string {
  return clock(millis, timeZone, undefined);
}

// C11.0's {time_s}: HH:MM:SS, 24-hour, in `timeZone`, whatever the browser's locale.
export function hms(millis: number, timeZone: string): string {
  return clock(millis, timeZone, "2-digit");
}

// C11.0. A steward's and a topic's time, which keeps its own UTC form: {HH:MM}Z, whatever the device's zone.
export function hmZ(millis: number): string {
  return hm(millis, "UTC") + "Z";
}

// Days (Lines.swift, History/History.swift)

// The year, the day of the month and the month's name in English, short or
// long, of `millis` in `timeZone`, with the weekday's name beside them. Each
// is read by its own name from formatToParts and joined by its caller, so
// that no browser's own order of day and month reaches a line.
function dayFields(millis: number, timeZone: string, month: "short" | "long"): { year: string; month: string; day: string; weekday: string } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month, day: "numeric", weekday: "long" }).formatToParts(millis);
  const field = (type: Intl.DateTimeFormatPartTypes): string => parts.find((part) => part.type === type)?.value ?? "";
  return { year: field("year"), month: field("month"), day: field("day"), weekday: field("weekday") };
}

// A time of Health's and of a device's row: `hm`'s, or `hms`'s
// with `seconds`, when `millis` falls on the local day of `nowMs` in
// `timeZone`, and with its day and month before it otherwise, `6 Nov 14:02`,
// so that a copy approved last week does not read as today's. The days
// compared are the zone's own, never a span of 24 hours.
export function dated(millis: number, nowMs: number, timeZone: string, seconds: boolean): string {
  const time = clock(millis, timeZone, seconds ? "2-digit" : undefined);
  const day = dayFields(millis, timeZone, "short");
  const now = dayFields(nowMs, timeZone, "short");
  const sameDay = day.year === now.year && day.month === now.month && day.day === now.day;
  return sameDay ? time : day.day + " " + day.month + " " + time;
}

// History/History.swift. The title of a day of the history that is neither `dayToday` nor `dayYesterday`: its weekday, its day and its month in English, `Thursday 5 November`, whatever the browser's locale.
export function dayOf(millis: number, timeZone: string): string {
  const day = dayFields(millis, timeZone, "long");
  return day.weekday + " " + day.day + " " + day.month;
}
