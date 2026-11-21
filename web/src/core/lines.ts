// Every line the client composes itself (C11.0). Each member is the contracts'
// C11, the design's own text, or the member of that name in the native app's
// Lines.swift carried letter for letter; the comment over a member names which.
// A view shows these members and composes no text. A line hera composed (a
// refusal's error.reason, C11.1) is shown as it stands and is no member here.
// A source written S5.3 is that section of the system's design, of 2026-11-07;
// "the design" is the web app's own.
//
// The middle dot of C10.2's lines is written as its escape, "\u00B7", and so
// are the pill's arrow, the full swipe's star, the deadline's clock and the
// Stopped group's mark: this file is ASCII like every other.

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

// C10.2: the segment for a host that is not reachable. `age` is the age of its `since`, and null, when the snapshot gives none, leaves it out.
export function hostUnreachable(host: string, age: string | null): string {
  return age === null ? host + " unreachable" : host + " unreachable " + age;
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

// Approved by the coordinator on 2026-11-16, for the closing wave of the
// foundation (K4: one pairing at a time for the browser); it joins C11 in the
// documentation task.
export const pairingInAnotherWindow = "Pairing is under way in another window of this browser.";

// The design, 5.2.
export const replacePairing = "Replace this browser's pairing?";

// C11.7; the design, 5.2.
export const pasteHint = "Paste the pairing link from agent-inbox pair on hera.";

// C11.7.
export const notAPairingLink = "Not a pairing link.";

// Lines.swift.
export const pairingHeraDidNotAnswer = "Pairing failed: hera did not answer";

// Lines.swift.
export const pairingKeysUnusable = "Pairing failed: this device's keys could not be used";

// Lines.swift.
export const replace = "Replace";

// Lines.swift.
export const cancel = "Cancel";

// Settings: the storage and this device

// The design, 5.4.
export const storagePersistent = "Storage: persistent";

// The design, 5.4.
export const storageMayClear = "Storage: the browser may clear it, and this browser would then be paired again";

// Lines.swift.
export const thisDevice = "This device";

// Lines.swift.
export const id = "Id";

// Lines.swift.
export const sigKey = "sig";

// Lines.swift.
export const build = "Build";

// The frames and the title

// Lines.swift, where it is inboxTitle's word.
export const inbox = "Inbox";

// Lines.swift.
export const read = "Read";

// Lines.swift.
export const fleet = "Fleet";

// Lines.swift.
export const health = "Health";

// Lines.swift.
export const settings = "Settings";

// The design, section 8 (E16): the count in the title only when it is above 0, and none before the first sync.
export function documentTitle(unread: number | null): string {
  return unread !== null && unread > 0 ? inbox + " (" + unread + ")" : inbox;
}

// The design, section 8 (E16).
export const positronItem = "Positron item";

// What could not be sent or read

// Lines.swift. `status` is the HTTP status of a refusal that brought no error.reason.
export function notSentHeraRefused(status: number): string {
  return "Not sent: hera refused (" + status + ")";
}

// Lines.swift. In the freshness line it is the `store` fault's line (the design, 7.4).
export const storeCouldNotBeRead = "Store could not be read.";

// Approved by the coordinator on 2026-11-16, for the closing wave of the
// foundation (S1: the `decode` fault of the freshness line); it joins C11 in
// the documentation task.
export const herasAnswerCouldNotBeRead = "hera's answer could not be read.";

// Approved by the coordinator on 2026-11-16, for the closing wave of the
// foundation (S1: the `internal` fault of the freshness line); it joins C11
// in the documentation task.
export const pageStoppedOnAnError = "This page stopped on an error. Reload it.";

// Lines.swift.
export function itemsCouldNotBeRead(n: number): string {
  return n === 1 ? "1 item could not be read" : n + " items could not be read";
}

// The stream (S5)

// S5.3, C2.6; Lines.swift. The list's heading from the gateway's counts: each unreachable host by its name, in code unit order, and the word alone before the first sync.
export function inboxTitle(unread: number | null, unreachable: Readonly<Record<string, number>>): string {
  if (unread === null) return inbox;
  const hosts = Object.entries(unreachable).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return hosts.reduce((title, [name, n]) => title + " \u00B7 " + n + " on " + name, inbox + " " + unread);
}

// S5.1; Lines.swift. The blocking run's header. `n` is the gateway's `counts.blocking`, and null, before the first sync, leaves the number out.
export function blockingHeader(n: number | null): string {
  return n === null ? "BLOCKING" : "BLOCKING " + n;
}

// S5.1; Lines.swift. The other run's header. `n` is the gateway's `counts.rest`, and null, before the first sync, leaves the number out.
export function restHeader(n: number | null): string {
  return n === null ? "THE REST" : "THE REST " + n;
}

// C11.7; Lines.swift. The pill over held arrivals when any of them is blocking.
export function newBlocking(n: number): string {
  return n + " new blocking \u2191";
}

// C11.7; Lines.swift. The pill over held arrivals when none of them is blocking.
export function newArrivals(n: number): string {
  return n + " new \u2191";
}

// S5.5; Lines.swift. The bar while a filter is on: `what` is the filter's own words, `hidden` the rows it hides and `blocking` those of them in the blocking run.
export function filtered(what: string, hidden: number, blocking: number): string {
  return "Filtered: " + what + " \u00B7 " + hidden + " hidden (" + blocking + " blocking) \u00B7 Clear";
}

// S4.8; Lines.swift. An unreachable host's row at the end of its run, over `n` items. `since` is the {time} of C11.0, and null, when it is not known, leaves it out.
export function unreachableSince(host: string, since: string | null, n: number): string {
  const items = n === 1 ? "1 item" : n + " items";
  return since === null ? host + " unreachable \u00B7 " + items : host + " unreachable since " + since + " \u00B7 " + items;
}

// Lines.swift. What follows a row's title: the asker's host as the gateway sent it.
export function rowHost(host: string): string {
  return "\u00B7 " + host;
}

// Lines.swift. What a screen reader reads after a row's label: why the row is dimmed, then `unopened`, joined by a comma; null when neither applies.
export function rowState(dimmed: string | null, unopened: boolean): string | null {
  const parts = [dimmed, unopened ? "unopened" : null].filter((part): part is string => part !== null);
  return parts.length === 0 ? null : parts.join(", ");
}

// C11.7.
export const offlineSends = "Offline: sends within 10 min of reconnecting";

// C11.7.
export const queued = "Queued: sends when hera answers";

// C11.7.
export const notSentSend = "Not sent \u00B7 Send";

// C11.7; Lines.swift. `n` is the number of answers the outbox no longer sends by itself.
export function notSentReview(n: number): string {
  return "Not sent (" + n + ") \u00B7 Review";
}

// C11.7; Lines.swift. An answer waiting under notSentReview's line. `givenAt` is the {time} of C11.0, of the tap.
export function notSentAnswer(key: string, givenAt: string): string {
  return "Answer " + key + ", given " + givenAt + " offline";
}

// The end of a pass (S5.7)

// C11.7. The line of a stream with nothing left. `timeS` is the {time_s} of C11.0, from hms.
export function streamClear(timeS: string): string {
  return "Stream clear \u00B7 synced " + timeS;
}

// C11.7. The first words of the line that ends a pass; the segments below follow it.
export const endOfStream = "End of stream";

// S5.7; Lines.swift. The segment for the chats whose turn is the agent's.
export function chatsWaitingOnAgents(n: number): string {
  return n === 1 ? "1 chat waiting on an agent" : n + " chats waiting on agents";
}

// S5.7; Lines.swift. The segment for the items on an unreachable host. `n` is the gateway's count for that host (C2.6).
export function itemsOnHost(n: number, host: string): string {
  return n + " on " + host;
}

// S5.7; Lines.swift. The segment for the items John skipped in the pass.
export function skipped(n: number): string {
  return n + " skipped";
}

// S5.7; Lines.swift. The segment for the questions John marked read in the pass whose askers still wait.
export function markedReadStillWaiting(n: number): string {
  return n + " marked read, still waiting";
}

// The stream's controls and its filter (S5.5)

// Lines.swift.
export const filter = "Filter";

// Lines.swift.
export const more = "More";

// Lines.swift.
export const done = "Done";

// Lines.swift.
export const select = "Select";

// Lines.swift.
export const review = "Review";

// Lines.swift.
export const undo = "Undo";

// Lines.swift.
export const send = "Send";

// Lines.swift.
export const discard = "Discard";

// Lines.swift.
export const notSent = "Not sent";

// Lines.swift.
export const kind = "Kind";

// Lines.swift.
export const host = "Host";

// Lines.swift.
export const group = "Group";

// Lines.swift.
export const steward = "Steward";

// Lines.swift.
export const topic = "Topic";

// Lines.swift.
export const riskyOnly = "Risky only";

// Lines.swift. The filter bar's word for a filter on risky items.
export const riskyFilterWord = "risky";

// Lines.swift. The filter bar's word for a filter on a topic.
export function topicFilterWord(topic: string): string {
  return "+" + topic;
}

// The row (S5.2, S5.6)

// S5.2; Lines.swift. The title of a notice of the gateway's own, which has no asker's title.
export const gatewayTitle = "gateway";

// S5.2; Lines.swift. The dimmed line of a chat's row while the turn is the agent's.
export const waitingOnAgent = "waiting on agent";

// S5.2; Lines.swift. A kind's tag on its row, its header and the filter bar; a kind this client does not know, uppercased.
export function kindTag(kind: string): string {
  switch (kind) {
    case "poll": return "POLL";
    case "yesno": return "YES/NO";
    case "chat": return "CHAT";
    case "notice": return "NOTICE";
    default: return kind.toUpperCase();
  }
}

// S5.2; Lines.swift. A kind as a screen reader says it on a row; a kind this client does not know, as the gateway wrote it.
export function kindSpoken(kind: string): string {
  switch (kind) {
    case "poll": return "Poll";
    case "yesno": return "Yes or no";
    case "chat": return "Chat";
    case "notice": return "Notice";
    default: return kind;
  }
}

// Lines.swift. The risk a screen reader reads in a row (rowSpoken); null for a routine item and for any other level.
export function riskSpoken(level: string): string | null {
  return level === "risky" || level === "protected" ? level : null;
}

// Lines.swift. A row as a screen reader reads it; `risk` is riskSpoken's, and each of `after` is the row's line or one of its marks' words.
export function rowSpoken(kind: string, blocking: boolean, risk: string | null, title: string, host: string, age: string, after: readonly string[]): string {
  let spoken = kind + ", ";
  if (blocking) spoken += "blocking, ";
  if (risk !== null) spoken += risk + ", ";
  spoken += title + ", on " + host + ", " + age;
  for (const words of after) spoken += ". " + words;
  return spoken;
}

// S5.2; Lines.swift. A row's mark for when the asker acts alone; `when` is its own cell, or the {time} of C11.0.
export function deadlineMark(when: string): string {
  return "\u23F2 " + when;
}

// S5.2; Lines.swift. A row's mark for a question read again at `time`.
export function rereadMark(time: string): string {
  return "re-read " + time;
}

// S5.2; Lines.swift. A row's mark for a time-sensitive item.
export const timeSensitiveMark = "time-sensitive";

// S5.2; Lines.swift. A row's mark for an answer that may not have landed (the receipt's state `uncertain`).
export const checkMark = "Check";

// S5.2; Lines.swift. A row's mark for a default that won before John's answer (the receipt's state `not_applied`).
export const notAppliedMark = "Not applied";

// S5.2; Lines.swift. A row's mark for a steward's 4-hour re-page.
export const stillOpenMark = "still open 4h";

// S5.2; Lines.swift. A row's mark for an answer waiting in the outbox.
export const queuedMark = "queued";

// S5.2; Lines.swift. A row's mark for an item that cannot be answered here.
export const needsPaneMark = "needs the pane";

// S5.6; Lines.swift. A row's answer as a screen reader and the menus name it.
export function answerAction(key: string, label: string, recommended: boolean): string {
  return "Answer " + key + ": " + label + (recommended ? ", recommended" : "");
}

// S5.6; Lines.swift. The full swipe's answer on its button, the recommended option's.
export function fullSwipeTitle(key: string, label: string): string {
  return key + " \u00B7 " + label + " \u2605";
}

// S5.6; Lines.swift. A row's action that opens the item.
export const openAction = "Open";

// S5.6; Lines.swift. A row's action that marks a notice or a question read.
export const markReadAction = "Mark read";

// S5.6; Lines.swift. A row's action that closes a chat until the agent writes again.
export const doneForNowAction = "Done for now";

// S5.6; Lines.swift. A row's and a bar's action that opens the item's chat.
export const chatAction = "Chat";

// S5.6; Lines.swift. A row's action that opens the asking session's pane.
export const openPaneAction = "Open pane";

// S5.6; Lines.swift. A row's and a screen's action that marks an item noise.
export const notAQuestionAction = "Not a question";

// S5.6; Lines.swift. A row's and a screen's action that copies the item's id.
export const copyIdAction = "Copy id";

// The item screen (S6)

// S6.10; Lines.swift. The item's place in the stream. `place` counts from 1, and `total` is the gateway's `counts.unread`.
export function position(place: number, total: number): string {
  return place + " of " + total;
}

// S6.11; Lines.swift. A multi-question form's step. `step` counts from 1, and `steps` counts the questions and the review.
export function formStep(step: number, steps: number): string {
  return step + " of " + steps;
}

// Lines.swift.
export const pane = "Pane";

// Lines.swift.
export const previousItem = "Previous item";

// Lines.swift.
export const nextItem = "Next item";

// Lines.swift. A steward question's Drop, in the menu and on its confirmation.
export const dropQuestion = "Drop";

// Lines.swift.
export const next = "Next";

// Lines.swift.
export const context = "Context";

// Lines.swift.
export const options = "Options";

// Lines.swift.
export const condition = "Condition";

// Lines.swift.
export const moreOptions = "More options";

// Lines.swift.
export const reply = "Reply";

// Lines.swift.
export const confirm = "Confirm";

// Lines.swift.
export const yes = "Yes";

// Lines.swift.
export const no = "No";

// Lines.swift.
export const chatWithSession = "Chat with the session";

// Lines.swift. Under a risky or protected item's options once a key has armed one of them.
export const returnToConfirm = "Return to confirm";

// S6.2; Lines.swift. The header's first line: the kind's tag, with ` !` when `bang`, then the title, the host, the age and the short id.
export function headerFirstLine(kindTag: string, bang: boolean, title: string, host: string, age: string, shortId: string): string {
  return [bang ? kindTag + " !" : kindTag, title, host, age, shortId].join(" \u00B7 ");
}

// S6.2; Lines.swift. The status segment of an item waiting at a dialog of its session's; `place` is the dialog's name.
export function waitingAt(place: string, age: string): string {
  return "Waiting at a " + place + " for " + age;
}

// S6.2; Lines.swift. The status segment of a chat or a page's question, whose asker waits on John.
export function waitingForYou(age: string): string {
  return "Waiting for you for " + age;
}

// S6.2; Lines.swift. The status segment of a notice. `time` is the {time} of C11.0.
export function since(time: string): string {
  return "since " + time;
}

// S4.6, S6.2; Lines.swift. The tool a session runs, as the status line names it; a tool this client does not know, as the gateway wrote it.
export function toolName(tool: string): string {
  switch (tool) {
    case "claude": return "Claude";
    case "codex": return "Codex";
    case "pi": return "Pi";
    default: return tool;
  }
}

// S4.6, S6.2; Lines.swift. The status segment of a steward question.
export function stewardQuestion(qId: string): string {
  return "Q " + qId;
}

// S4.6, S6.2; Lines.swift. The status segment for the items a steward question blocks. `n` is the item's `blocking.blocks`.
export function blocksItems(n: number): string {
  return n === 1 ? "blocks 1 item" : "blocks " + n + " items";
}

// S4.6, S6.2; Lines.swift. The mark under the header for an action word found only in the context.
export function contextMentions(word: string): string {
  return "Context mentions " + word;
}

// S4.6; Lines.swift. The default line for a default with a time: `by` is the asker's own cell, else the deadline as the {time} of C11.0.
export function defaultBy(by: string, text: string): string {
  return "Default by " + by + ": " + text;
}

// S4.6; Lines.swift. The default line for a default with neither a cell of its own nor a deadline.
export function defaultWithoutTime(text: string): string {
  return "Default: " + text;
}

// S4.6; Lines.swift. The default line for a deadline without a default. `time` is the {time} of C11.0.
export function deadline(time: string): string {
  return "Deadline " + time;
}

// S4.6; Lines.swift. The default line of an item with neither a default nor a deadline.
export const noDeadline = "No deadline. The session waits.";

// S4.6; Lines.swift. The default line's tail while the deadline is ahead; `rel` is minutes, hours, or both.
export function dueIn(rel: string): string {
  return "in " + rel;
}

// S4.6; Lines.swift. The default line's tail once the deadline has passed.
export const dueNow = "due now";

// C11.1 (`needs_pane`); Lines.swift. The bar of an item this device refuses where hera would refuse it with that code.
export const answerInThePane = "Answer in the pane.";

// C11.1 (`needs_pane`); Lines.swift. The needs-the-pane bar's heading, above the reason.
export const answerInThePaneHeading = "Answer in the pane";

// C11.1 (`not_answerable`); Lines.swift. Why an escape shows disabled, in the words hera gives the escapes it disables itself (C1.2).
export const needsThePaneForNow = "Needs the pane for now";

// C11.2; Lines.swift. The line of an item refused while its question is open, until the pane is read again.
export const changedInThePane = "Changed in the pane: re-reading";

// S6.8; Lines.swift. In place of the answers once the item changed on screen, until John takes the new version.
export const changedShowNewVersion = "Changed \u00B7 Show new version";

// S4.3; Lines.swift. Under a permission dialog's command that its producer clipped.
export const commandClipped = "command clipped";

// S6.1, S6.4; Lines.swift. A steward question's Reply, which takes a letter and a condition.
export const replyWithCondition = "Reply (letter, condition)";

// S6.1, S6.4; Lines.swift. A yes/no's Chat whose session takes No, then a message.
export const chatAfterNo = "Chat (No, then chat)";

// C11.1 (`confirm_control`); Lines.swift. The question asked before a steward question's Drop goes.
export function confirmDrop(qId: string): string {
  return "Confirm: drop " + qId + ".";
}

// What this device refuses as hera would (C11.1)

// C11.1 (`risky_path`).
export const riskyPath = "Risky: answer it on the item screen.";

// C11.1 (`risky_outbox`).
export const riskyOutbox = "Offline: answer it when hera is reachable.";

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

// C11.1 (`text_too_long`, with C11.0's 300): a steward question's condition.
export const conditionTooLong = "Too long: at most 300 characters.";

// C11.1 (`text_too_long`, with CC-24's 4000): a chat's message.
export const textTooLong = "Too long: at most 4000 characters.";

// C11.1 (`chat_unavailable`); Lines.swift. For a conductor the fleet lists with no session, which has no chat to open.
export const chatUnavailable = "Chat with this session in the pane for now.";

// The strip (C11.2)

// A dialog write's held line (C11.0, C11.2): the word, the title when one shows, and Undo.
function held(word: string, title: string | null): string {
  return (title === null ? [word, undo] : [word, title, undo]).join(" \u00B7 ");
}

// C11.2: an answer in its hold.
export function answered(key: string, title: string): string {
  return "Answered " + key + " \u00B7 " + title + " \u00B7 Undo";
}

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

// The sheets (C11.7)

// C11.7: the No, then chat sheet's prompt.
export const noThenChatPrompt = "What should the agent do instead?";

// C11.7: under the field of the Reply sheet and of the No, then chat sheet.
export const oneLineHint = "One line, at most 2,000 characters";

// The chat (S7)

// S7.7, C2.2; Lines.swift. The divider of a message that marks a restart (`restarted`, `binding-lost`). `time` is the {time} of C11.0, of the message's `at`.
export function sessionRestarted(time: string): string {
  return "Session restarted " + time + ": new conversation";
}

// S7.7, C2.2; Lines.swift. The divider of a session that began a new conversation (`fresh-context`). `time` is the {time} of C11.0, of the message's `at`.
export function freshContext(time: string): string {
  return "Fresh context " + time;
}

// S7.5, C2.2; Lines.swift. The muted line for what John typed in the session's pane: `text` as it stands, and null, for a message withheld, leaves it out.
export function youInThePane(text: string | null): string {
  return text === null ? "You, in the pane" : "You, in the pane: " + text;
}

// S7.5, C2.2; Lines.swift. The muted line for a message another session sent into the chat's session.
export const anotherSessionSentAMessage = "Another session sent a message";

// C11.4. The mark on an agent's message that follows other input in its session; hera sends the flag alone.
export const afterOtherInput = "after other input";

// Lines.swift. The composer's field.
export const message = "Message";

// Lines.swift. Under an older agent message folded to its first lines, which opens it whole.
export const showMore = "Show more";

// Lines.swift. Under a message of John's that hera held before its send and offers to send again.
export const sendAgain = "Send again";

// The design, 7.3 (E15). Under the composer of a chat whose messages this page has not listed, which takes no send.
export const offlineOpens = "Offline: opens when hera answers";

// Lines.swift. The anchor that opens a chat in a tab of its own.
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

// C11.12: the hidden unit after the Inbox entry's count, which is C2.6's `badge` (the addendum, 3.1).
export const inboxBadgeUnit = "blocking or time-sensitive";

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
export const keysPane = "Pane";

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

// C3.8's Word column; Lines.swift. A session's word, a map of its served status; null for a status outside the nine, which shows its reason alone.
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

// C11.10; Lines.swift. A session's role mark (C3.7); null for a role outside the three.
export function roleMark(role: string): string | null {
  switch (role) {
    case "director": return "director";
    case "steward": return "steward";
    case "conductor": return "conductor";
    default: return null;
  }
}

// C10.2; Lines.swift. The Fleet's header: hera and the sessions it lists.
export function fleetHostCount(host: string, n: number): string {
  return host + " " + n;
}

// C10.2; Lines.swift. The Fleet's header: the sessions the remotes list, summed.
export function fleetRemotes(n: number): string {
  return "remotes " + n;
}

// C10.2; Lines.swift (its two functions of that name). The Fleet's header while agent-mail is paused on `host`; `asOf` is the {time} of C11.0 while the read behind it is old, and null leaves it out.
export function mailPaused(host: string, asOf: string | null): string {
  return asOf === null ? "mail paused on " + host : "mail paused on " + host + " as of " + asOf;
}

// C10.2; Lines.swift. The failure line of one of the fleet's three readers, by its name in the health's `sources`; null for any other source.
export function fleetSourceFailed(source: string): string | null {
  switch (source) {
    case "channels": return "Topics unreadable: agent-mail channels failed";
    case "mail_doctor": return "Mail pause unknown: agent-mail doctor failed";
    case "session_output": return "Last responses unreadable: agent-deck session output failed";
    default: return null;
  }
}

// C11.10; Lines.swift. The first section's heading: the sessions whose word is Needs you, and how many.
export function needsYou(n: number): string {
  return "Needs you " + n;
}

// C11.10; Lines.swift. The first section's entry, without its count.
export const needsYouEntry = "Needs you";

// C11.10; Lines.swift. A section's heading.
export const stewardsAndConductors = "Stewards and conductors";

// C11.10; Lines.swift. A section's heading.
export const topics = "Topics";

// C11.10; Lines.swift. The entry for the hosts' sections.
export const hosts = "Hosts";

// C11.10; Lines.swift. A host's section's heading.
export function sessionsOn(host: string): string {
  return "Sessions \u00B7 " + host;
}

// C11.10; Lines.swift. A host's line: its archived sessions, which the snapshot leaves out and counts.
export function archived(n: number): string {
  return n + " archived";
}

// C11.10; Lines.swift. A host's line while its listing fails. `time` is the {time} of C11.0, of the host's `since`.
export function hostUnreachableSince(time: string): string {
  return "unreachable since " + time;
}

// C11.10; Lines.swift. A host's collapsed group of stopped sessions.
export function stoppedGroup(n: number): string {
  return "Stopped " + n + " \u203A";
}

// C11.10; Lines.swift. One of the Fleet table's sort orders, and the heading of a steward's detail over its word and its line.
export const status = "Status";

// C11.10; Lines.swift. One of the Fleet table's sort orders.
export const sortHost = "Host";

// C11.10; Lines.swift. One of the Fleet table's sort orders.
export const sortLastActivity = "Last activity";

// Lines.swift, where it is the palette's word; here the Fleet table's second column.
export const sessions = "Sessions";

// C11.10; Lines.swift. A grey value's time, and the Fleet's header's while its snapshot is old: `time` is the {time} of C11.0, and a pane's capture gives the {time_s}.
export function asOf(time: string): string {
  return "as of " + time;
}

// C11.10; Lines.swift. A session row's last line while the session does something its doing line names; `doing` is hera's (C11.9), as it stands.
export function doing(doing: string): string {
  return "doing: " + doing;
}

// C11.10; Lines.swift. A session row's last line otherwise: the first line of its last response. `time` is the {time} of C11.0, of `said_at`, and null, when the read gives none, leaves it out.
export function said(said: string, time: string | null): string {
  return time === null ? 'said "' + said + '"' : "said " + time + ' "' + said + '"';
}

// C11.10; Lines.swift. A topic or a channel as agent-mail writes it.
export function plus(name: string): string {
  return "+" + name;
}

// C11.10; Lines.swift. A steward's line, from its STATUS. `lastPost` is an age as ageWithin gives it, and null, when STATUS gives no stamp, ends the line `last post none`.
export function stewardLine(tick: number, open: number, active: number, lastPost: string | null): string {
  return "tick " + tick + " \u00B7 open " + open + " \u00B7 active " + active + " \u00B7 " + (lastPost === null ? "last post none" : "last post " + lastPost + " ago");
}

// C11.10; Lines.swift. After a steward's line while its STATUS reports its doorbell missing.
export const doorbellMissing = "doorbell missing";

// C11.10; Lines.swift. A steward's line while its STATUS is missing or out of its form.
export const noStatus = "no STATUS";

// C11.10; Lines.swift. The line of a conductor that has no session, and of the director while it does not run.
export const notRunning = "not running";

// C11.10; Lines.swift. The director's line. `lastScan` is an age as ageWithin gives it, of the scanner's last pass, and null, when the health gives none, leaves it out.
export function directorLine(running: boolean, lastScan: string | null): string {
  if (!running) return notRunning;
  return lastScan === null ? "running" : "running \u00B7 last scan " + lastScan + " ago";
}

// C11.10; Lines.swift. A topic's posts in the last 7 days.
export function posts(n: number): string {
  return n === 1 ? "1 post in 7 days" : n + " posts in 7 days";
}

// C11.10; Lines.swift. A topic's newest post. `time` is hmZ's, and null, without one, reads `last post none`.
export function lastPost(time: string | null): string {
  return time === null ? "last post none" : "last " + time;
}

// C11.10; Lines.swift. A topic's listed subscribers, counted.
export function members(n: number): string {
  return n === 1 ? "1 member" : n + " members";
}

// C11.10; Lines.swift. Under the topics while agent-mail cut its text.
export const topicsCut = "Topics cut at 8 KB";

// The design's own, by the coordinator's ruling of 2026-11-19 on the fleet
// plan's first open decision (E19): C11.10's line for a Mac that has idled,
// said of the page, since the idle purge is every device's (section 8). In
// the Fleet's list while the idle purge stands; it joins C11.10's amendment.
export const hiddenWhileIdle = "Hidden while this page is idle";

// C11.10; Lines.swift. In the Fleet's list, under its header, where there is no snapshot to draw and hera cannot be reached.
export const nothingToShowWhileUnreachable = "Nothing to show while hera is unreachable";

// A topic, a session's detail and a steward's (S10.5, S10.6; C11.10)

// C11.10; Lines.swift. A heading of a topic's screen and of a steward's detail.
export const purpose = "Purpose";

// C11.10; Lines.swift. A topic's screen: the heading over the names agent-mail lists.
export const subscribersListed = "Subscribers listed";

// C11.10; Lines.swift. A topic's screen: the steward whose topic it is.
export function stewardNamed(name: string): string {
  return "Steward " + name;
}

// C11.10; Lines.swift. A topic's screen, for a topic that no steward keeps.
export const noSteward = "No steward";

// C11.10; Lines.swift. A session's detail: the heading over its last response. `time` is the {time} of C11.0, and null, when the response carries none, leaves it out.
export function lastResponse(time: string | null): string {
  return time === null ? "Last response" : "Last response " + time;
}

// C11.10; Lines.swift. A session's detail, for a session that has said nothing yet.
export const noLastResponse = "No last response";

// C11.10; Lines.swift. A session's detail, under a last response that hera cut.
export const lastResponseCut = "Last response cut at 64 KB";

// C11.10; Lines.swift. A session's detail: the heading over its doing line.
export const doingHeading = "Doing";

// C11.10; Lines.swift. A session's detail: the heading over its open items.
export const openItems = "Open items";

// C11.10; Lines.swift. A steward's detail: the heading over TOPIC.md's members.
export const membersHeading = "Members";

// C11.10; Lines.swift. A steward's detail: the heading over its open questions.
export const openQuestions = "Open questions";

// C11.10; Lines.swift. A steward's detail: the heading over its newest decisions.
export const decisions = "Decisions";

// C11.10; Lines.swift. A steward's Digest, the control whose write the strip shows as digestHeld.
export const stewardDigest = "Digest";

// C11.10; Lines.swift. A steward's detail: the control that reads DIGEST.md's text.
export const readDigest = "Read DIGEST.md";

// C11.10; Lines.swift. A steward's detail, for a steward that has no DIGEST.md.
export const noDigest = "No DIGEST.md";

// C11.10; Lines.swift. A steward's detail, under a DIGEST.md that hera cut.
export const digestCut = "DIGEST.md cut at 32 KB";

// C11.10; Lines.swift. A member's row, each cell as TOPIC.md writes it.
export function member(name: string, host: string, harness: string): string {
  return name + " \u00B7 " + host + " \u00B7 " + harness;
}

// C11.10; Lines.swift. A decision's line. `time` is hmZ's, of its stamp. Its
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

// Lines.swift. A session's row: its word, title, host, reason, role mark and age, a part the row lacks left out, then each of `after`: the row's last line and the `as of` of what is grey. `age` is ageSpokenSeconds'.
export function fleetRowSpoken(word: string | null, title: string, host: string, reason: string, role: string | null, age: string | null, after: readonly string[]): string {
  return spoken([word, title, "on " + host, reason, role, age], after);
}

// Lines.swift. A conductor's row: its name, its topic as `plus` gives it, its word and its reason, a part the row lacks left out, then its line and, while the row is grey, its `asOf`.
export function conductorRowSpoken(name: string, topic: string | null, word: string | null, reason: string | null, line: string, asOf: string | null): string {
  return spoken([name, topic, word, reason], [line, asOf]);
}

// Lines.swift. A topic's row: its name as `plus` gives it, then its line and, while the row is grey, its `asOf`.
export function topicRowSpoken(name: string, line: string, asOf: string | null): string {
  return spoken([name], [line, asOf]);
}

// The pane, the search, the inspector and the way back (S6.9, S11; the design, 7.8 and section 8)

// Lines.swift. The pane's one control, which copies the command that attaches a terminal to the session.
export const copy = "Copy";

// Lines.swift. The control that shows and hides the inspector.
export const inspector = "Inspector";

// Lines.swift. The Fleet's search field.
export const search = "Search";

// Lines.swift. The way back from a pushed screen.
export const back = "Back";

// The design, 7.8. A pane's view while another view of the device polls the pane.
export const paneOpenElsewhere = "The pane is open in another window.";

// The design, 7.8. The control that takes the pane's polling over to this view.
export const showItHere = "Show it here";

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

// C11.0; Lines.swift. A steward's and a topic's time, which keeps its own UTC form: {HH:MM}Z, whatever the device's zone.
export function hmZ(millis: number): string {
  return hm(millis, "UTC") + "Z";
}
