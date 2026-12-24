// The lines the client composes (C11.0): each member's text to the letter, as
// the contracts' C11.7, the design or Lines.swift has it. The middle dot of
// C10.2's lines is written as its escape, since this file is ASCII like every
// other.
import { describe, expect, it } from "vitest";
import * as L from "../../src/core/lines";
import { ageLong, ageShort, ageShortSeconds, ageSpoken, ageSpokenSeconds, ageWithin } from "../../src/core/stream/ages";
import { STATUS_PRECEDENCE } from "../../src/core/wire/fleet";
import { parseWireTime } from "../../src/core/wire/time";
import { T0 } from "../support/keys";
import { readText } from "../support/node";

// The zone of every case that reads a clock time: T0 is 14:20:05 there, on Saturday 7 November 2026.
const LA = "America/Los_Angeles";

// Every constant of lines.ts and its exact text.
const constants: [string, string][] = [
  ["pairThisBrowser", "Pair this browser"],
  ["pairingCodesDiffer", "Pairing failed: codes differ"],
  ["pairingLapsed", "Pairing lapsed: run agent-inbox pair again."],
  ["pairingInAnotherWindow", "Pairing is under way in another window of this browser."],
  ["pairingHeraDidNotAnswer", "Pairing failed: hera did not answer"],
  ["pairingKeysUnusable", "Pairing failed: this device's keys could not be used"],
  ["replacePairing", "Replace this browser's pairing?"],
  ["replace", "Replace"],
  ["cancel", "Cancel"],
  ["pasteHint", "Paste the pairing link from agent-inbox pair on hera."],
  ["notAPairingLink", "Not a pairing link."],
  ["notPaired", "This browser is not paired."],
  ["clockDiffers", "This device's clock differs from hera's by more than a minute."],
  ["storeCouldNotBeRead", "Store could not be read."],
  ["herasAnswerCouldNotBeRead", "hera's answer could not be read."],
  ["pageStoppedOnAnError", "This page stopped on an error. Reload it."],
  ["storagePersistent", "Storage: persistent"],
  ["storageMayClear", "Storage: the browser may clear it, and this browser would then be paired again"],
  ["thisDevice", "This device"],
  ["id", "Id"],
  ["sigKey", "sig"],
  ["build", "Build"],
  ["inbox", "Inbox"],
  ["read", "Read"],
  ["fleet", "Fleet"],
  ["health", "Health"],
  ["settings", "Settings"],
  ["positronItem", "Positron item"],
  // The look's own lines (C11.12).
  ["theme", "Theme"],
  ["themeSystem", "System"],
  ["themeLight", "Light"],
  ["themeDark", "Dark"],
  ["brandName", "Agent Inbox"],
  ["inboxBadgeUnit", "waiting"],
  ["close", "Close"],
  ["latest", "Latest"],
  ["keys", "Keys"],
  ["keysAnywhere", "Anywhere"],
  ["keysStream", "Stream"],
  ["keysItem", "Item"],
  ["keysChat", "Chat"],
  ["keysFleet", "Fleet"],
  ["keysPane", "Terminal view"],
  ["quickReplies", "Quick replies"],
  ["add", "Add"],
  // The audit of 2026-12-02 against the web guidance (its second part, rows 15 and 16): two names of controls that had none of their own. The
  // words are this client's, to be entered in C11.7 with the ruling.
  ["any", "Any"],
  ["newQuickReply", "New quick reply"],
  ["remove", "Remove"],
  ["moveUp", "Move up"],
  ["moveDown", "Move down"],
  ["quickReplyRepeated", "Not added: already in the list."],
  ["quickRepliesFull", "Not added: the list holds 12."],
  // The stream, the item, the strip and the freshness line (W2, Appendix A).
  ["offlineSends", "Offline: sends within 10 min of reconnecting"],
  ["queued", "Queued: sends when hera answers"],
  ["notSentSend", "Not sent \u00B7 Send"],
  ["filter", "Filter"],
  ["more", "More"],
  ["done", "Done"],
  ["select", "Select"],
  ["undo", "Undo"],
  ["send", "Send"],
  ["discard", "Discard"],
  ["notSent", "Not sent"],
  ["kind", "Kind"],
  ["host", "Host"],
  ["group", "Group"],
  ["riskyOnly", "Risky only"],
  // The owner's ruling of 2026-11-30: the button that opens a session's pane and its screen's title read `Terminal view`, where Lines.swift has `Pane`;
  // the screen says under its title what it is; and a terminal's raw capture stands under an item's options behind a label.
  ["pane", "Terminal view"],
  ["paneReadOnly", "A read-only picture of the session's terminal. To type, use the terminal itself."],
  ["terminalCapture", "Terminal capture"],
  ["previousItem", "Previous item"],
  ["nextItem", "Next item"],
  ["dropQuestion", "Drop"],
  ["next", "Next"],
  // J90: the notice of an answer that was not delivered.
  ["tryAgain", "Try again"],
  ["answerDifferently", "Answer differently"],
  ["tryingAgain", "Trying again"],
  ["openAgain", "Open again: the question is at the end of the list"],
  ["context", "Context"],
  ["options", "Options"],
  ["condition", "Condition"],
  ["moreOptions", "More options"],
  ["reply", "Reply"],
  ["confirm", "Confirm"],
  ["yes", "Yes"],
  ["no", "No"],
  ["chatWithSession", "Chat with the session"],
  ["returnToConfirm", "Return to confirm"],
  ["gatewayTitle", "gateway"],
  ["waitingOnAgent", "waiting on agent"],
  ["timeSensitiveMark", "time-sensitive"],
  ["checkMark", "Check"],
  ["notAppliedMark", "Not applied"],
  ["stillOpenMark", "still open 4h"],
  ["queuedMark", "queued"],
  ["needsPaneMark", "answer at the terminal"],
  ["riskyFilterWord", "risky"],
  ["openAction", "Open"],
  ["markReadAction", "Mark read"],
  ["doneForNowAction", "Done for now"],
  ["chatAction", "Chat"],
  ["openPaneAction", "Open terminal view"],
  ["notAQuestionAction", "Not a question"],
  ["copyIdAction", "Copy id"],
  ["noDeadline", "No deadline. The session waits."],
  ["dueNow", "due now"],
  ["answerInThePane", "Answer at the terminal."],
  ["answerInThePaneHeading", "Answer at the terminal"],
  ["changedInThePane", "Changed at the terminal: re-reading"],
  ["changedShowNewVersion", "Changed \u00B7 Show new version"],
  ["commandClipped", "command clipped"],
  ["replyWithCondition", "Reply (letter, condition)"],
  ["chatAfterNo", "Chat (No, then chat)"],
  ["riskyPath", "Risky: answer it on the item screen."],
  ["riskyOutbox", "Offline: answer it when hera is reachable."],
  ["nothingToSend", "Nothing to send."],
  ["deviceRevoked", "This device was revoked."],
  ["oneLine", "One line only: no line break or tab."],
  ["sendAsCommand", "Send as a command?"],
  ["replyTooLong", "Too long: at most 2000 characters."],
  ["conditionTooLong", "Too long: at most 300 characters."],
  ["uncertain", "Uncertain: check the session"],
  ["tooLateToUndo", "Too late to undo: already sent."],
  ["noThenChatPrompt", "What should the agent do instead?"],
  ["oneLineHint", "One line, at most 2,000 characters"],
  ["oneLineHintTyped", "One line, at most 500 characters"],
  ["messageHint", "At most 4,000 characters"],
  ["typedMark", "type an answer"],
  ["severalMark", "choose several"],
  ["severalOnItsScreen", "More than one option may be chosen: open the question to choose."],
  ["severalChanged", "The options changed: choose again."],
  ["answeredAtTheTerminal", "answered at the terminal"],
  ["skippedAnswer", "Skipped"],
  ["formOnItsScreen", "A form of several questions: open it to answer."],
  ["formChanged", "The form changed: answer it again."],
  // CC-222 (John's J245): a row's tap on a question of Pi's question bridge whose item, read whole, is not the version the row drew.
  ["questionChanged", "The question changed: answer it again."],
  ["questionOnItsScreen", "Open the question to answer it."],
  // CC-226: the controls after the options of a one-tap question of the bridge that allows typed words (John's own words) or a note.
  ["submitCustomResponse", "Submit custom response"],
  ["answerWithANote", "Answer with a note"],
  ["formAnswers", "answers"],
  // CC-236: what a chat's message that did not go is named by on the strip. The word is this client's.
  ["chatMessage", "message"],
  ["yourAnswers", "Your answers"],
  // J266, CC-239: the one press that resumes every stopped goal, by its button and by its whole name.
  ["resume", "Resume"],
  ["resumeAll", "Resume all"],
  ["resumeAllGoals", "Resume all goals"],
  ["typedWaits", "The session waits for your typed answer."],
  ["typedAnswer", "Your answer"],
  // John's J237 and J236 of 2026-12-17 (CC-196, CC-197): the line over the options of a box at its empty editor, and the tag and the
  // spoken kind of a session's question that lists no option. The words are this client's.
  ["tapIsTyped", "A tap is sent as your typed answer"],
  ["askTag", "ASK"],
  ["askSpoken", "Question"],
  ["typedAgain", "Your reply was not delivered: type it again."],
  ["typedTooLong", "Too long: at most 500 characters."],
  ["answersPaused", "Answers paused on hera"],
  ["answersPausedBreaker", "Answers paused: too many in a short time. Reset it at hera's terminal: agent-inbox breaker reset."],
  ["updateReady", "Update ready"],
  ["noItemForThatLink", "No item for that link."],
  ["offlineThatItemOpens", "Offline: that item opens when hera answers."],
  // The chat (W3, Appendix A).
  ["anotherSessionSentAMessage", "Another session sent a message"],
  ["afterOtherInput", "after other input"],
  ["message", "Message"],
  ["showMore", "Show more"],
  ["sendAgain", "Send again"],
  ["textTooLong", "Too long: at most 4000 characters."],
  ["offlineOpens", "Offline: opens when hera answers"],
  ["openInNewWindow", "Open in New Window"],
  // The dashboard, the details, the pane and the inspector (W4, Appendix A).
  ["needsYouEntry", "Needs you"],
  ["stewardsAndConductors", "Stewards and conductors"],
  ["topics", "Topics"],
  ["hosts", "Hosts"],
  ["status", "Status"],
  ["sortHost", "Host"],
  ["sortLastActivity", "Last activity"],
  ["sessions", "Sessions"],
  ["doorbellMissing", "doorbell missing"],
  ["noStatus", "no STATUS"],
  ["notRunning", "not running"],
  ["topicsCut", "Topics cut at 8 KB"],
  ["purpose", "Purpose"],
  ["subscribersListed", "Subscribers listed"],
  ["noSteward", "No steward"],
  ["noLastResponse", "No last response"],
  ["lastResponseCut", "Last response cut at 64 KB"],
  ["doingHeading", "Doing"],
  // John's word of 2026-12-06: what stands before a goal's word in a session's detail.
  ["goalLabel", "Goal: "],
  // CC-153: the comma between a goal's word and its wait, which the line says and does not draw.
  ["goalThen", ","],
  ["openItems", "Open items"],
  ["membersHeading", "Members"],
  ["openQuestions", "Open questions"],
  ["decisions", "Decisions"],
  ["stewardDigest", "Digest"],
  ["readDigest", "Read DIGEST.md"],
  ["noDigest", "No DIGEST.md"],
  ["digestCut", "DIGEST.md cut at 32 KB"],
  ["nothingToShowWhileUnreachable", "Nothing to show while hera is unreachable"],
  ["hiddenWhileIdle", "Hidden while this page is idle"],
  ["copy", "Copy"],
  // John's decisions J46 (2026-11-22) and J62 (2026-11-24), in C11.7: what a pane's Copy reads for about 2 seconds after a copy, and what the page's notice line reads for about 2 seconds after `Copy id` on a row, an item or a chat, by the same two outcomes.
  ["copied", "Copied"],
  ["couldNotCopy", "Could not copy."],
  ["listMoved", "The list moved. Press again."],
  ["inspector", "Inspector"],
  ["sidebar", "Sidebar"],
  ["search", "Search"],
  ["back", "Back"],
  ["paneOpenElsewhere", "The terminal view is open in another window."],
  ["showItHere", "Show it here"],
  // History, Health, the review, Settings, the alarms, the key map and the palette (W5, Appendix A).
  ["recentlyAnswered", "Recently Answered"],
  ["decisionLog", "Decision log"],
  ["decisionAuto", "auto"],
  ["decisionAutoSpoken", "Auto-approved: "],
  ["noDecisionsYet", "No decisions in what is read so far."],
  ["markUnread", "Mark unread"],
  ["dayToday", "Today"],
  ["dayYesterday", "Yesterday"],
  ["searchFoundNothing", "Nothing found."],
  // The rows' place of a Read that was read through and lists nothing (the lead's word of 2026-12-04), which reaches three days back (John's of 2026-12-14).
  ["nothingAnsweredInThreeDays", "Nothing answered in the last 3 days."],
  ["searchFailed", "Search failed."],
  ["gateway", "Gateway"],
  ["scanner", "Scanner"],
  ["sources", "Sources"],
  ["writes", "Writes"],
  ["unreadSessions", "Sessions whose questions hera cannot read"],
  ["routerCopy", "Router copy"],
  ["notifier", "Notifier"],
  ["executors", "Executors"],
  ["reconciliationHeading", "Reconciliation"],
  ["roster", "Roster"],
  ["alarms", "Alarms"],
  ["environment", "Environment"],
  ["commit", "Commit"],
  ["started", "Started"],
  ["lastPass", "Last pass"],
  ["lastPassSucceeded", "Last pass succeeded"],
  ["silentFor", "Silent for"],
  ["hostsReached", "Hosts reached"],
  ["hostsFailed", "Hosts failed"],
  ["writesEnabled", "Enabled"],
  ["killSwitch", "Kill switch"],
  ["breaker", "Breaker"],
  ["approved", "Approved"],
  ["commitsSince", "Commits since"],
  ["filesChanged", "Files changed"],
  ["drift", "Drift"],
  ["capabilities", "Capabilities"],
  ["sentToday", "Sent today"],
  ["limit", "Limit"],
  ["mode", "Mode"],
  ["date", "Date"],
  ["missing", "Missing"],
  ["appOnly", "Only in the app"],
  ["on", "On"],
  ["off", "Off"],
  ["tripped", "tripped"],
  ["notTripped", "not tripped"],
  ["paused", "paused"],
  ["noValue", "\u2014"],
  ["acknowledge", "Acknowledge"],
  ["reviewRouter", "Review router"],
  ["approve", "Approve"],
  ["commits", "Commits"],
  ["files", "Files"],
  ["reviewAltered", "Masked or invisible content in the diff: approve it at hera's terminal."],
  // The review's foot at the approved head, where nothing can be approved from the page (the lead's word of 2026-12-04).
  ["nothingToApprove", "Nothing to approve."],
  ["diffTruncated", "Diff truncated at 256 KiB"],
  ["reload", "Reload"],
  ["fullSwipe", "Full swipe to answer"],
  ["fullSwipeFooter", "A full swipe still marks a notice read or a chat done for now."],
  ["exportTimeLog", "Export time log"],
  ["doubleTheHold", "Double the hold"],
  // John's word of 2026-12-17 (J238): the one setting of this browser's notifications, a choice of three, where two checkboxes stood, `Web push on
  // this device` and `Notify here while this page is open`. Its name, its two choices after `Off`, each with the line under it, and the line in
  // their place where the browser can be offered neither. The words are this client's.
  ["notifications", "Notifications"],
  ["notifyWhileOpen", "While an Inbox tab is open"],
  ["notifyWhileOpenSays", "The page raises them itself while a tab of it is open and you are looking elsewhere. That tab stays connected to hera in the background, and no notification leaves this device."],
  ["notifyAlways", "Always, by web push"],
  ["notifyAlwaysSays", "hera sends them through this browser's push service (Mozilla's for Firefox, Apple's for Safari, Google's for Chrome), encrypted to this browser, even with no Inbox tab open."],
  // CC-206 (audit 51, finding 2): what stands after it under the same choice, in a browser whose hidden tab listens for its count.
  ["notifyAlwaysTabSays", "An Inbox tab that is open stays connected to hera in the background, to keep its count current."],
  ["noNotificationsHere", "This browser cannot show the Inbox's notifications."],
  ["whyQuestion", "Why question"],
  ["whyQuestionSays", "What the Why link sends a paused or blocked Pi session, from the fleet's summary. For this device only; left empty, it is the default again."],
  ["useTheDefault", "Use the default"],
  ["autoApprove", "Auto-approve"],
  ["autoApproveSays", "Approves a session's plain approve-or-not and authorize-or-not questions for you, and sends the one reply that an agent asks for where it approves or says to go on. Protected ones still come to you, and each approval is listed under Read."],
  ["autoApproveProtected", "Auto-allow even for risky operations"],
  ["autoApproveSaysBeside", "Approves a session's plain approve-or-not and authorize-or-not questions for you, and sends the one reply that an agent asks for where it approves or says to go on. Protected ones still come to you unless the box below is checked, and each approval is listed under Read."],
  ["installToTurnPushOn", "Install the app to the Home Screen to turn web push on"],
  ["sendATest", "Send a test"],
  ["keyMap", "Key map"],
  ["commandPalette", "Command palette"],
  ["actions", "Actions"],
  ["items", "Items"],
  ["conductors", "Conductors"],
  ["markReadOrDone", "Mark read or Done for now"],
  ["pageDown", "Page down"],
  ["pageUp", "Page up"],
  ["sendAndNext", "Send and next"],
  ["keyThen", "then"],
  // The polish wave's own wording (audit 2, row 7), for John's rule that no control he cannot use goes unexplained: why a disabled control is disabled.
  ["chooseALetter", "Choose a letter first."],
  ["pickNotices", "Pick the notices to mark read."],
  ["notListedYet", "Waiting for hera to list it."],
  ["listedNoLonger", "hera no longer lists it."],
  // The nine entries that are W5's own words (its Appendix A, marked Own), as its ruling F23 leaves them.
  ["breakerResetAtTerminal", "Reset it at hera's terminal: agent-inbox breaker reset"],
  ["reloadDropsDraft", "Reload and lose the Positron draft?"],
  ["webPushBlocked", "Web push is blocked for this site in the browser's settings"],
  // After hera's line that web push is not set up on her: the README's four steps under "Web push", "Turning it on at hera", each by its name there.
  ["webPushSetUp", "To set it up, at hera: make a key with agent-inbox vapid new, keep it in the login keychain as agent-inbox-vapid-key, set push_contact in gateway.toml, and restart the gateway. The gateway's README has each step under \"Web push\"."],
  ["installHint", "Install: Add to Home Screen, Add to Dock, or the browser's Install"],
  ["webPush", "Web push"],
  ["homeAssistant", "Home Assistant"],
  ["proxy", "Proxy"],
  ["thisBrowser", "this browser"],
  // C11.7, by John's J52 (2026-11-23), who accepted the words of W5's fix wave (X6) as written.
  ["reloadDropsReply", "Reload and lose the reply you began?"],
  // John's own word (J58, for his J51): the instruction after a rewound audit's line. Entered in C11.7 at W7's close.
  ["pairAgain", "Pair this browser again."],
  // John's own word (J58, for his J50): the heading of Health's list of the alarms he acknowledged. Entered in C11.7 at W7's close.
  ["acknowledgedAlarms", "Acknowledged in the last 30 days"],
  // J91 (2026-12-01): the lines of the list that stands still. A row closed where it stands says what became of it; what came since stands under its own
  // head at the end. The list's own Refresh went with its button (3b4ef7c2), and its word with it. The words are this client's, to be entered in C11.7
  // with the ruling.
  ["newRows", "NEW"],
  ["gatheringList", "Loading"],
  // John's word of 2026-12-03 (what he sees does not change under him): what became of the item of a row that stands as it was (stream/stable.ts). The
  // words are this client's, to be entered in C11.7 with the ruling.
  ["rowGone", "No longer waiting"],
  ["rowChanged", "Changed: see the end"],
  // John's word of 2026-12-05 (a press either becomes an answer or the page tells him plainly that it did not): why an answer that hera never took
  // was not sent, and the strip's one control beside the line that says so. The words are this client's.
  ["neverReachedHera", "it did not reach hera"],
  ["neverReachedHeraBack", "it did not reach hera: the question is back in the list"],
  ["openItsItem", "Open"],
  // The head of the screen of an item an answer of his to which did not go (the lead's ruling of 2026-12-05).
  ["earlierAnswerNotSent", "Your earlier answer was not sent."],
  // The lead's ruling of 2026-12-05: a press on a control that waits its settle time is told so, where the list's rest rule says its own.
  ["notTaken", "Not taken. Press again."],
  // The coordinator's ruling of 2026-12-21 on CC-228's review (a key sends no risky or protected form, S6.7): what the field of his words says
  // where Return or the send key would have sent such a form (item/screenModel.ts, `answerWords`). The words are this client's.
  ["pressSend", "Press Send: no key sends a risky form."],
  // John's word of 2026-12-14 (J224): the notifications a loaded page raises by itself, their line where the browser refuses the
  // permission, and the title of the notification of a Positron item, which is a push card's (sw/push.ts). The words are this client's.
  ["notificationsBlocked", "Notifications are blocked for this site in the browser's settings"],
  ["notificationTitle", "Agent inbox"],
  // John's J272 of 2026-12-23 (CC-249): the flag on a session that needs him at the computer. The words are this client's, the mark his own.
  ["flagAction", "Flag"],
  ["unflagAction", "Unflag"],
  ["flagMark", "\u{1F6A9}"],
  ["flaggedWord", "Flagged"],
  ["flaggedNoAnswer", "Flagged: deal with it at the computer. A message in its chat takes the flag off."],
];

describe("the lines this client composes", () => {
  it("each constant is its source's text to the letter, and every constant has its row", () => {
    const members = new Map<string, unknown>(Object.entries(L));
    for (const [member, text] of constants) expect(members.get(member), member).toBe(text);
    const exported = [...members].filter(([, value]) => typeof value === "string").map(([member]) => member);
    expect(exported.sort()).toEqual(constants.map(([member]) => member).sort());
  });

  it("the composed lines are the contracts' to the letter", () => {
    expect(L.live(0)).toBe("Live \u00B7 synced 0 s ago");
    expect(L.live(14)).toBe("Live \u00B7 synced 14 s ago");
    expect(L.offline("14:02")).toBe("Offline \u00B7 last synced 14:02");
    expect(L.offline(null)).toBe("Offline");
    expect(L.confirmOnHera(L.groupCode("239620"))).toBe("Confirm on hera: 239 620");
    expect(L.groupCode("000353")).toBe("000 353");
    expect(L.documentTitle(null)).toBe("Inbox");
    expect(L.documentTitle(0)).toBe("Inbox");
    expect(L.documentTitle(9)).toBe("(9) Inbox");
    // What the tab's icon carries of that count (J228): the number to 99, `99+` above it, and nothing at 0, before the first sync and for what is no count.
    expect([0, 1, 9, 10, 99, 100, 101, 128, 4_000].map((count) => L.iconCount(count))).toEqual([null, "1", "9", "10", "99", "99+", "99+", "99+", "99+"]);
    expect([null, -1, Number.NaN, 0.5, 7.9, Number.POSITIVE_INFINITY].map((count) => L.iconCount(count))).toEqual([null, null, null, null, "7", "99+"]);
    // Whatever the count, the text is digits, with a plus at most: nothing else can reach the icon.
    for (const count of [1, 5, 42, 99, 100, 1e21]) expect(L.iconCount(count)).toMatch(/^(?:[1-9][0-9]?|99\+)$/);
    // The one notification of a catch-up's many rows (J224): their count and the client's own words.
    expect([L.newItemsWaiting(4), L.newItemsWaiting(120)]).toEqual(["4 new items are waiting", "120 new items are waiting"]);
    expect([L.documentTitle(9, L.positronItem), L.documentTitle(0, L.positronItem), L.documentTitle(null, L.positronItem)]).toEqual(["(9) Positron item", "Positron item", "Positron item"]);
    expect(L.notSentHeraRefused(502)).toBe("Not sent: hera refused (502)");
    // An answer that did not go, named as the strip named it in its hold, with why; and one whose call got no reply.
    expect(L.answerNotSent("Birch", "inbox-selftest-live", "Too many requests: wait 1 s.")).toBe("Not sent \u00B7 Birch \u00B7 inbox-selftest-live \u00B7 Too many requests: wait 1 s.");
    expect(L.answerNotSent("1", "ares-pipeline", L.neverReachedHeraBack)).toBe("Not sent \u00B7 1 \u00B7 ares-pipeline \u00B7 it did not reach hera: the question is back in the list");
    expect(L.answerNotSent("1", "ares-pipeline", L.notSentHeraRefused(404))).toBe("Not sent \u00B7 1 \u00B7 ares-pipeline \u00B7 hera refused (404)");
    // A reason that says no more than that it was not sent is left out: the line has said so (CC-236).
    for (const why of ["Not sent", L.notSentSend]) expect(L.answerNotSent("File (2) only", "ares-pipeline", why), why).toBe("Not sent \u00B7 File (2) only \u00B7 ares-pipeline");
    // hera's refusal of an answer that closed its question, said after what named the answer, with nothing before it (CC-236).
    // What the Fleet's head says of Resume all, on its way and once each is answered (CC-239).
    expect([L.goals(1), L.goals(3)]).toEqual(["1 goal", "3 goals"]);
    expect([L.resumingGoals(1), L.resumingGoals(5), L.resumeSentTo(5, 5), L.resumeSentTo(4, 5), L.resumeSentTo(1, 1)]).toEqual([
      "Resuming 1 goal\u2026", "Resuming 5 goals\u2026", "Resume sent to 5 goals", "Resume sent to 4 of 5 goals", "Resume sent to 1 goal"]);
    expect(L.answerRefused("Birch", "inbox-selftest-live", "Already answered at the terminal")).toBe("Birch \u00B7 inbox-selftest-live \u00B7 Already answered at the terminal");
    // An answer's one more try, in its hold's form: the strip draws each without the Undo its template ends in.
    expect([L.answerSendingAgain("Birch", "inbox-selftest-live"), L.answerWaitingToSend("1", "ares-pipeline")]).toEqual([
      "Sending again \u00B7 Birch \u00B7 inbox-selftest-live \u00B7 Undo", "Waiting to send \u00B7 1 \u00B7 ares-pipeline \u00B7 Undo"]);
    expect(L.answerNoReply("Birch", "inbox-selftest-live")).toBe("No reply from hera \u00B7 Birch \u00B7 inbox-selftest-live \u00B7 it may not have been sent");
    expect(L.itemsCouldNotBeRead(1)).toBe("1 item could not be read");
    expect(L.itemsCouldNotBeRead(3)).toBe("3 items could not be read");
  });

  it("the look's composed lines", () => {
    expect([L.healthBadgeUnit(1), L.healthBadgeUnit(2), L.healthBadgeUnit(0)]).toEqual(["device alarm", "device alarms", "device alarms"]);
    expect(L.armed("Yes, allow once")).toBe("Armed: Yes, allow once. Return to confirm.");
    expect([L.quickRepliesCount(0), L.quickRepliesCount(12)]).toEqual(["0 of 12", "12 of 12"]);
    expect([L.quickReplyAt(1), L.quickReplyAt(12)]).toEqual(["Quick reply 1", "Quick reply 12"]);
    expect(L.quickReplyTooLong(41)).toBe("Not added: at most 40 characters, this one has 41.");
  });

  // W2's lines (Appendix A of the stream plan), as its Task 3 gives them.
  it("the stream's lines", () => {
    expect(L.inboxTitle(44, { clio: 11 })).toBe("Inbox 44 \u00B7 11 on clio");
    expect(L.inboxTitle(7, { zeta: 1, clio: 2 })).toBe("Inbox 7 \u00B7 2 on clio \u00B7 1 on zeta");
    expect(L.inboxTitle(null, {})).toBe("Inbox");
    // J82: the three sections' headers, in the form the two runs' had; a null leaves the number out, and a 0 is a number.
    expect([L.questionsHeader(12), L.chatsHeader(3), L.noticesHeader(32)]).toEqual(["QUESTIONS 12", "CHATS 3", "NOTICES 32"]);
    expect([L.questionsHeader(null), L.chatsHeader(null), L.noticesHeader(null)]).toEqual(["QUESTIONS", "CHATS", "NOTICES"]);
    expect([L.questionsHeader(0), L.chatsHeader(0), L.noticesHeader(0)]).toEqual(["QUESTIONS 0", "CHATS 0", "NOTICES 0"]);
    expect(L.filtered("andoria-08", 38, 2)).toBe("Filtered: andoria-08 \u00B7 38 hidden (2 blocking) \u00B7 Clear");
    expect(L.unreachableSince("clio", "13:02", 9)).toBe("clio unreachable since 13:02 \u00B7 9 items");
    expect(L.unreachableSince("clio", null, 1)).toBe("clio unreachable \u00B7 1 item");
    // C11.1 (`not_answerable`), as hera words it since J99 (vocab.py's `at_terminal` and `where_of`): the terminal to answer at, by the
    // session's title and its host; `the session` where the page may name no title; and the host left out where there is none.
    expect(L.needsThePaneForNow("dev-permission", "hera")).toBe("Answer at the terminal: dev-permission on hera");
    expect(L.needsThePaneForNow(null, "clio")).toBe("Answer at the terminal: the session on clio");
    expect(L.needsThePaneForNow("", "clio")).toBe("Answer at the terminal: the session on clio");
    expect([L.needsThePaneForNow("ares-pipeline", null), L.needsThePaneForNow(null, "")]).toEqual(["Answer at the terminal: ares-pipeline", "Answer at the terminal: the session"]);
    expect(L.notSentReview(2)).toBe("Not sent (2) \u00B7 Review");
    expect(L.notSentAnswer("1", "14:02")).toBe("Answer 1, given 14:02 offline");
    expect(L.streamClear("14:32:05")).toBe("Nothing waiting \u00B7 synced 14:32:05");
    expect(L.position(3, 44)).toBe("3 of 44");
    expect(L.rowState("waiting on agent", true)).toBe("waiting on agent, unopened");
    expect(L.rowState(null, false)).toBeNull();
  });

  it("the item's lines", () => {
    expect(L.headerFirstLine("YES/NO", true, "ingest-worker-2", "andoria-08", "6m", "q-4a5b6c")).toBe("YES/NO ! \u00B7 ingest-worker-2 \u00B7 andoria-08 \u00B7 6m \u00B7 q-4a5b6c");
    expect(L.waitingAt("menu", "12 min")).toBe("Waiting at a menu for 12 min");
    expect([L.toolName("claude"), L.toolName("codex"), L.toolName("pi"), L.toolName("aider")]).toEqual(["Claude", "Codex", "Pi", "aider"]);
    expect([L.blocksItems(1), L.blocksItems(2), L.stewardQuestion("nix-4"), L.since("14:40"), L.contextMentions("push")])
      .toEqual(["blocks 1 item", "blocks 2 items", "Q nix-4", "since 14:40", "Context mentions push"]);
    expect([L.defaultBy("17:00Z", "hold"), L.defaultWithoutTime("hold"), L.deadline("17:00"), L.dueIn("48 min")])
      .toEqual(["Default by 17:00Z: hold", "Default: hold", "Deadline 17:00", "in 48 min"]);
    expect([L.formStep(1, 3, false), L.formStep(2, 3, false), L.formStep(3, 3, true), L.formStep(1, 5, false)]).toEqual(["Question 1 of 2", "Question 2 of 2", "Review", "Question 1 of 4"]);
    expect(L.confirmDrop("nix-4")).toBe("Confirm: drop nix-4.");
    expect(L.answerAction("1", "File (2) only", true)).toBe("Answer 1: File (2) only, recommended");
    // J90: the answer that was not delivered, with its option's label where the question's copy gives one; a typed answer's key stands alone.
    expect([L.yourAnswer("1", "File (2) only"), L.yourAnswer("(text)", null), L.yourAnswer("2", "2")]).toEqual(["Your answer: 1 \u00B7 File (2) only", "Your answer: (text)", "Your answer: 2"]);
    expect(L.fullSwipeTitle("A", "Pin")).toBe("A \u00B7 Pin \u2605");
    expect([L.deadlineMark("17:00Z"), L.rereadMark("14:22")]).toEqual(["\u23F2 17:00Z", "re-read 14:22"]);
    expect([L.kindTag("poll"), L.kindTag("yesno"), L.kindTag("chat"), L.kindTag("notice"), L.kindTag("survey")]).toEqual(["POLL", "YES/NO", "CHAT", "NOTICE", "SURVEY"]);
    expect([L.kindSpoken("yesno"), L.kindSpoken("survey")]).toEqual(["Yes or no", "survey"]);
    expect(L.rowSpoken("Poll", true, null, "ares-pipeline", "hera", "11 minutes ago", ["Write the migration?", "queued"]))
      .toBe("Poll, blocking, ares-pipeline, on hera, 11 minutes ago. Write the migration?. queued");
  });

  // W7's Task 15 (M9): the one comparison of two names, by UTF-16 code unit
  // whatever the browser's locale: capitals before small letters, a digit by
  // its character, an accented letter after every letter of ASCII, and a
  // character written as a pair of units by its first unit.
  it("aListOfNamesIsOrderedByCodeUnitWhateverTheLocale", () => {
    expect([L.byCodeUnit("a", "a"), L.byCodeUnit("a", "b"), L.byCodeUnit("b", "a"), L.byCodeUnit("", "a")]).toEqual([0, -1, 1, -1]);
    expect(["b", "a", "B", "\u00E9", "z", "10", "9", "", "a"].sort(L.byCodeUnit)).toEqual(["", "10", "9", "B", "a", "a", "b", "z", "\u00E9"]);
    expect(["\uFFFD", "\u{1F600}", "\uD7FF"].sort(L.byCodeUnit)).toEqual(["\uD7FF", "\u{1F600}", "\uFFFD"]);
    expect(L.inboxTitle(7, { zeta: 1, Clio: 3, clio: 2 })).toBe("Inbox 7 \u00B7 3 on Clio \u00B7 2 on clio \u00B7 1 on zeta");
  });

  // W7's Task 53 (Task 15's four, left for the fix wave): an order of
  // records that ends on a tie-break by an id takes the same comparison for
  // it, and writes none of its own: the stream's rows, a chat's messages,
  // the history's items, greatest id first, and the alarms that stand, with
  // the acknowledged alarms' order, which Task 47 wrote after the four were
  // counted. No file of core but this one's compares two texts by hand.
  it("everyTieBreakByAnIdTakesTheOneComparison", () => {
    // The stream's rows stand newest first since J82, and a tie is still the one comparison's.
    expect(readText("src/core/stream/model.ts")).toContain("  if (a.since !== b.since) return a.since < b.since ? 1 : -1;\n  return L.byCodeUnit(a.id, b.id);\n}");
    expect(readText("src/core/chat/entries.ts")).toContain("  if (a.message.seq !== b.message.seq) return a.message.seq - b.message.seq;\n"
      + "  return L.byCodeUnit(a.message.message_id, b.message.message_id);\n}");
    expect(readText("src/core/history/days.ts")).toContain("    return bMs - aMs;\n  }\n  return L.byCodeUnit(b.id, a.id);\n}");
    const alarms = readText("src/core/security/state.ts");
    expect(alarms).toContain("  if (a.raised_at !== b.raised_at) return a.raised_at < b.raised_at ? 1 : -1;\n  return byCodeUnit(a.id, b.id);\n}");
    expect(alarms).toContain("  if (first !== second) return first > second ? -1 : 1;\n  return byCodeUnit(a.id, b.id);\n}");
    for (const file of ["src/core/stream/model.ts", "src/core/chat/entries.ts", "src/core/history/days.ts", "src/core/security/state.ts"])
      expect(readText(file), file).not.toMatch(/(?:\bid|message_id) [<>] [ab]\.(?:message\.)?(?:id|message_id) \?/);
  });

  // W7's Task 15 (M10): the dialog an item waits at, as the status line names
  // it in `Waiting at a {place} for {age}` (S6.2; HeaderLine.swift's words,
  // carried). Each source that waits at a dialog has its row; a `declared`
  // item reads as a `prose-yesno` one does (C8.12); and a source that waits
  // at none has no word. headerLine.ts takes the word from here and holds
  // none of the five itself.
  it("thePlaceWordsOfTheStatusLineAreLinesMembers", () => {
    const places: [string, string][] = [
      ["menu", "menu"],
      ["review", "review"],
      ["goal-draft", "goal draft"],
      ["prose-yesno", "prompt"],
      ["declared", "prompt"],
      ["permission", "permission dialog"],
    ];
    for (const [source, place] of places) expect(L.waitingPlace(source), source).toBe(place);
    expect(new Set(places.map(([, place]) => place)).size).toBe(5);
    for (const source of ["steward", "discussion", "conductor", "page", "pipeline", "gateway", "", "Menu", "goal draft", "toString", "constructor", "__proto__"])
      expect(L.waitingPlace(source), source).toBeNull();
    expect(L.waitingAt(L.waitingPlace("goal-draft") ?? "", "11 min")).toBe("Waiting at a goal draft for 11 min");
    const header = readText("src/core/item/headerLine.ts");
    for (const [, place] of places) expect(header, place).not.toContain('"' + place + '"');
    expect(header).toContain("L.waitingPlace(item.source)");
  });

  // pi-warden's two questions are known by the rule that their risk stands on, and by nothing of their words.
  it("anItemIsPiWardensByItsRisksRuleAlone", () => {
    expect([L.wardenForm("warden-hold"), L.wardenForm("warden-confirm")]).toEqual(["hold", "dialog"]);
    for (const rule of [null, "", "permission-dialog", "vocab:git push", "warden", "warden-hold "]) expect(L.wardenForm(rule), String(rule)).toBeNull();
    expect([L.wardenWaits("hold", "3 min"), L.wardenWaits("dialog", "1 h")]).toEqual(["Held by pi-warden for 3 min", "Asked by pi-warden for 1 h"]);
  });

  it("the strip's lines", () => {
    expect(L.answered("1", "ares-pipeline")).toBe("Answered 1 \u00B7 ares-pipeline \u00B7 Undo");
    // The owner's word of 2026-12-02: the strip names the answered option by its label, `Answered Birch`, cut with an ellipsis where it is long, and by its key only where it has none.
    expect(L.answered(L.optionSaid("2", "Birch"), "inbox-selftest-live")).toBe("Answered Birch \u00B7 inbox-selftest-live \u00B7 Undo");
    expect([L.optionSaid("2", null), L.optionSaid("2", ""), L.optionSaid("2", "  "), L.optionSaid("A", "seed backlog")]).toEqual(["2", "2", "2", "seed backlog"]);
    // Whole up to 28 characters; past that, cut at the end of the last word that fits, and in a word where none ends late enough.
    expect([L.optionSaid("1", "Both files, in one migration"), L.optionSaid("1", "Both files, in one migration now"), L.optionSaid("1", "Write the migration for both files"),
      L.optionSaid("1", "Supercalifragilisticexpialidocious"), L.optionSaid("1", "Reconsider the-whole-approach-from-scratch"), L.optionSaid("1", "Yes\nand push it")])
      .toEqual(["Both files, in one migration", "Both files, in one\u2026", "Write the migration for\u2026", "Supercalifragilisticexpiali\u2026", "Reconsider the-whole-approa\u2026", "Yes"]);
    // hera's line of an approval of her own (John's Auto-approve; the lead's word of 2026-12-04) names the option by its label, said as the strip says it,
    // in the key's place and before her own time; and is her line as sent where there is no label, or it is not of that form with that key.
    expect([L.autoApprovedSaid("Auto-approved 1 \u00B7 14:02", "1", "Approve"), L.autoApprovedSaid("Auto-approved A \u00B7 09:05", "A", "Write the migration for both files")])
      .toEqual(["Auto-approved: Approve \u00B7 14:02", "Auto-approved: Write the migration for\u2026 \u00B7 09:05"]);
    for (const [served, key, label] of [["Auto-approved 1 \u00B7 14:02", "1", null], ["Auto-approved 1 \u00B7 14:02", "1", " "], ["Auto-approved 1 \u00B7 14:02", "2", "Reject"],
      ["Auto-approved 12 \u00B7 14:02", "1", "Approve"], ["Auto-approved 1", "1", "Approve"], ["Answered 1 \u00B7 9 s", "1", "Approve"]] as const)
      expect(L.autoApprovedSaid(served, key, label), served + " " + key).toBe(served);
    // Her line of his own answer from the app, the same way and under the same fall-backs (the lead's word of 2026-12-04): her time, the seconds it took, stands
    // after the label; and her line as sent with no label, another key, a longer key, no time, her other lines of an answer, and an approval's.
    expect([L.answeredSaid("Answered 3 \u00B7 9 s", "3", "Cancel \u2014 discard this draft"), L.answeredSaid("Answered 1 \u00B7 4317 s", "1", "Confirm \u2014 create this goal now"),
      L.answeredSaid("Answered A \u00B7 10 s", "A", "pin"), L.answeredSaid("Answered 2 \u00B7 0 s", "2", "Keep\nand say why")])
      .toEqual(["Answered: Cancel \u2014 discard this draft \u00B7 9 s", "Answered: Confirm \u2014 create this goal\u2026 \u00B7 4317 s", "Answered: pin \u00B7 10 s", "Answered: Keep \u00B7 0 s"]);
    for (const [served, key, label] of [["Answered 1 \u00B7 9 s", "1", null], ["Answered 1 \u00B7 9 s", "1", " "], ["Answered 1 \u00B7 9 s", "2", "Drop"], ["Answered 12 \u00B7 9 s", "1", "Keep"],
      ["Answered 1", "1", "Keep"], ["Answered 1 from the watch", "1", "Keep"], ["Answered 1, then chat", "1", "Keep"], ["Answered at the terminal: 1", "1", "Keep"],
      ["Answered (text)", "1", "Keep"], ["Auto-approved 1 \u00B7 14:02", "1", "Keep"]] as const)
      expect(L.answeredSaid(served, key, label), served + " " + key).toBe(served);
    // Her line of an answer that she keeps and tries again (C8.21), the same way and under the same fall-backs: the label in the key's place, the cause
    // and the rest after it as she sent them; and her line as sent with no label, another key, a longer key, and any other line of hers.
    expect([L.retryingSaid("Answered 1, not delivered yet: the session is working; trying again", "1", "Approve"),
      L.retryingSaid("Answered B, not delivered yet: the question's box is not on screen; trying again", "B", "Write the migration for both files")])
      .toEqual(["Answered Approve, not delivered yet: the session is working; trying again", "Answered Write the migration for\u2026, not delivered yet: the question's box is not on screen; trying again"]);
    for (const [served, key, label] of [["Answered 1, not delivered yet: x; trying again", "1", null], ["Answered 1, not delivered yet: x; trying again", "1", " "],
      ["Answered 1, not delivered yet: x; trying again", "2", "Decline"], ["Answered 12, not delivered yet: x; trying again", "1", "Approve"],
      ["Not delivered: x", "1", "Approve"], ["Answered 1 \u00B7 9 s", "1", "Approve"], ["Answered (text), not delivered yet: x; trying again", "1", "Approve"]] as const)
      expect(L.retryingSaid(served, key, label), served + " " + key).toBe(served);
    // A form's steps in their hold (C8.18; John's word of 2026-11-30): a question's choice says which question it is of, and the review that it submits.
    expect([L.chosenStep("2", 1, 2, "ares-pipeline"), L.submittingAnswers("ares-pipeline")])
      .toEqual(["Chosen 2 \u00B7 question 1 of 2 \u00B7 ares-pipeline \u00B7 Undo", "Submitting answers \u00B7 ares-pipeline \u00B7 Undo"]);
    expect([L.sending("1"), L.sending(null), L.sendingOffline("1", "14:02")]).toEqual(["Sending 1", "Sending", "Sending 1, given 14:02 offline"]);
    expect([L.replied("dev-menu"), L.replied(null), L.chatHeld(null), L.noThenChatHeld("dev-permission")])
      .toEqual(["Replied \u00B7 dev-menu \u00B7 Undo", "Replied \u00B7 Undo", "Chat \u00B7 Undo", "No, then chat \u00B7 dev-permission \u00B7 Undo"]);
    expect([L.markedRead("director"), L.noise("director"), L.moreHeld("nix-4"), L.dropHeld("nix-4")])
      .toEqual(["Marked read \u00B7 director \u00B7 Undo", "Noise \u00B7 director \u00B7 Undo", "More \u00B7 nix-4 \u00B7 Undo", "Drop \u00B7 nix-4 \u00B7 Undo"]);
    expect([L.markedReadNotices(1), L.markedReadNotices(4)]).toEqual(["Marked read: 1 notice \u00B7 Undo", "Marked read: 4 notices \u00B7 Undo"]);
  });

  // W3's lines (Appendix A of the chat plan), as its Task 3 gives them.
  it("the chat's lines", () => {
    expect(L.sessionRestarted("14:40")).toBe("Session restarted 14:40: new conversation");
    expect(L.freshContext("14:40")).toBe("Fresh context 14:40");
    expect([L.youInThePane("git status"), L.youInThePane(null)]).toEqual(["You, at the terminal: git status", "You, at the terminal"]);
    expect(L.anotherSessionSentAMessage).toBe("Another session sent a message");
    expect(L.confirmControl("pause ingest-steward: it stops nudging and offering")).toBe("Confirm: pause ingest-steward: it stops nudging and offering.");
    expect(L.flagged("archive-migrate")).toBe("Flagged \u00B7 archive-migrate \u00B7 Undo");
    expect(L.flaggedSays("14:02")).toBe("Flagged 14:02. Kept out of the Inbox until it goes on, or you write to it in its chat.");
    expect([L.messageTo("archive-migrate"), L.doneForNow("archive-migrate")]).toEqual(["Message to archive-migrate \u00B7 Undo", "Done for now \u00B7 archive-migrate \u00B7 Undo"]);
    expect([L.afterOtherInput, L.message, L.showMore, L.sendAgain, L.openInNewWindow]).toEqual(["after other input", "Message", "Show more", "Send again", "Open in New Window"]);
    expect(L.textTooLong).toBe("Too long: at most 4000 characters.");
    expect(L.offlineOpens).toBe("Offline: opens when hera answers");
  });

  // W4's lines (Appendix A of the fleet plan), as its Task 4 gives them.
  it("the fleet's words and marks", () => {
    expect(["unreachable", "needs_you", "error", "limited", "paused", "stale", "working", "idle", "stopped", "napping", "", "Idle"].map(L.fleetWord))
      .toEqual(["Unreachable", "Needs you", "Error", "Limited", "Paused", "Stale", "Working", "Idle", "Stopped", null, null, null]);
    expect(["director", "steward", "conductor", "boss"].map(L.roleMark)).toEqual(["director", "steward", "conductor", null]);
    // A goal's word by its state (C8.26): pi-goal-x's five, and a state this build does not know as hera sent it.
    expect(["active", "paused", "blocked", "budget_limited", "complete", "napping", "Blocked", ""].map(L.goalWord))
      .toEqual(["Active", "Paused", "Blocked", "Budget limited", "Complete", "napping", "Blocked", ""]);
    // Claude Code's `failed`; and `waiting`, no state of the wire's, of an active goal with a wait scheduled (CC-153).
    expect(["failed", "waiting"].map(L.goalWord)).toEqual(["Failed", "Waiting"]);
    expect(["failed", "waiting"].map(L.goalMarkWord)).toEqual(["Goal failed", "Goal waiting"]);
    expect([L.goalLabel + "Active" + L.goalThen + L.afterAWord(L.goalWaitingUntil("15:00")), L.goalLabel + "Active" + L.goalThen + L.afterAWord(L.goalWaitEnded("7 Dec 15:00"))])
      .toEqual(["Goal: Active, waiting until 15:00", "Goal: Active, wait ended 7 Dec 15:00"]);
    // The mark of a goal on its row of the Fleet says whose word it is (the lead's ruling of 2026-12-06: a row read `Paused` twice).
    expect(["blocked", "paused", "budget_limited", "napping"].map(L.goalMarkWord)).toEqual(["Goal blocked", "Goal paused", "Goal over budget", "Goal napping"]);
    expect(L.goalLabel + "Blocked" + L.afterAWord(L.since("14:02"))).toBe("Goal: Blocked since 14:02");
    // A row's control says the goal's mark after its word, and nothing of it where the row has none.
    expect(L.fleetRowSpoken("Working", "tron", "hera", "turn running", null, "1 minute ago", [], L.goalMarkWord("blocked"))).toBe("Working, Goal blocked, tron, on hera, turn running, 1 minute ago");
    expect(L.fleetRowSpoken("Working", "tron", "hera", "turn running", null, "1 minute ago", [])).toBe("Working, tron, on hera, turn running, 1 minute ago");
    // And of a session he has flagged (J272): the mark is a picture, so its word is said, after the status and the goal.
    expect(L.fleetRowSpoken("Working", "tron", "hera", "turn running", null, "1 minute ago", [], L.goalMarkWord("blocked"), true)).toBe("Working, Goal blocked, Flagged, tron, on hera, turn running, 1 minute ago");
    expect(L.fleetRowSpoken("Working", "tron", "hera", "turn running", null, "1 minute ago", [], null, true)).toBe("Working, Flagged, tron, on hera, turn running, 1 minute ago");
  });

  it("the fleet's header, sections and rows", () => {
    expect([L.fleetHostCount("hera", 43), L.fleetRemotes(13), L.mailPaused("hera", null), L.mailPaused("hera", "14:05")])
      .toEqual(["hera 43", "remotes 13", "mail paused on hera", "mail paused on hera as of 14:05"]);
    expect(["channels", "mail_doctor", "session_output", "scanner"].map(L.fleetSourceFailed)).toEqual(["Topics unreadable: agent-mail channels failed",
      "Mail pause unknown: agent-mail doctor failed", "Last responses unreadable: agent-deck session output failed", null]);
    expect([L.needsYou(3), L.sessionsOn("hera"), L.archived(2), L.hostUnreachableSince("12:14"), L.stoppedGroup(21), L.asOf("14:02")])
      .toEqual(["Needs you 3", "Sessions \u00B7 hera", "2 archived", "unreachable since 12:14", "Stopped 21 \u203A", "as of 14:02"]);
    expect([L.doing("workflow: ledger-check \u00B7 3/5 \u00B7 6m12s"), L.said("Pushed a59751f", "14:02"), L.said("Pushed a59751f", null)])
      .toEqual(["doing: workflow: ledger-check \u00B7 3/5 \u00B7 6m12s", 'said 14:02 "Pushed a59751f"', 'said "Pushed a59751f"']);
    expect([L.plus("nix-config"), L.stewardLine(15, 6, 2, "20m"), L.stewardLine(15, 0, 0, null), L.directorLine(true, "40 s"), L.directorLine(true, null), L.directorLine(false, "40 s")])
      .toEqual(["+nix-config", "tick 15 \u00B7 open 6 \u00B7 active 2 \u00B7 last post 20m ago", "tick 15 \u00B7 open 0 \u00B7 active 0 \u00B7 last post none",
                "running \u00B7 last scan 40 s ago", "running", "not running"]);
    expect([L.posts(1), L.posts(12), L.lastPost("18:48Z"), L.lastPost(null), L.members(1), L.members(0)])
      .toEqual(["1 post in 7 days", "12 posts in 7 days", "last 18:48Z", "last post none", "1 member", "0 members"]);
  });

  it("the details' lines", () => {
    expect([L.lastResponse("14:08"), L.lastResponse(null), L.stewardNamed("nix-steward"), L.member("nix-1", "hera", "claude"), L.digestHeld("nix-steward")])
      .toEqual(["Last response 14:08", "Last response", "Steward nix-steward", "nix-1 \u00B7 hera \u00B7 claude", "Digest \u00B7 nix-steward \u00B7 Undo"]);
    const who = "John, in my session (pane, Discord or app, not distinguishable)";
    expect(L.decision("D-7", "21:40Z", "nix-4", "A", "john", who)).toBe("D-7 21:40Z \u00B7 nix-4 A \u00B7 by John");
    expect(L.decision("D-6", "19:05Z", null, null, "default", "steward default after 30 min")).toBe("D-6 19:05Z \u00B7 by steward default");
    expect(L.decision("D-5", "18:00Z", "nix-3", null, "worker", "nix-1")).toBe("D-5 18:00Z \u00B7 nix-3 \u00B7 by a worker");
    expect(L.decision("D-4", "17:00Z", null, "B", "other", "ares-1 (relayed)")).toBe("D-4 17:00Z \u00B7 by ares-1 (relayed)");
    expect(L.decision("D-3", "16:00Z", "nix-2", "C", "committee", "the committee")).toBe("D-3 16:00Z \u00B7 nix-2 C \u00B7 by the committee");
    expect([L.hmZ(1794090005123), L.hmZ(1794096000000)]).toEqual(["22:20Z", "00:00Z"]);
  });

  it("the rows as a screen reader says them", () => {
    expect(L.fleetRowSpoken("Needs you", "ares-pipeline", "hera", "1 waiting on you", null, "11 minutes ago", ['said 14:08 "x"']))
      .toBe('Needs you, ares-pipeline, on hera, 1 waiting on you, 11 minutes ago. said 14:08 "x"');
    expect(L.fleetRowSpoken(null, "w-new", "hera", "napping until 15:00", "conductor", null, [])).toBe("w-new, on hera, napping until 15:00, conductor");
    expect(L.conductorRowSpoken("nix-steward", "+nix-config", "Needs you", "1 waiting on you", "tick 15", "as of 14:20")).toBe("nix-steward, +nix-config, Needs you, 1 waiting on you. tick 15. as of 14:20");
    expect(L.conductorRowSpoken("quiet-steward", "+quiet", null, null, "not running", null)).toBe("quiet-steward, +quiet. not running");
    expect(L.topicRowSpoken("+fleet", "3 posts in 7 days", null)).toBe("+fleet. 3 posts in 7 days");
  });

  it("the freshness line's other segments", () => {
    expect([L.standingAlarms(1), L.standingAlarms(2), L.toCheck(1), L.scannerSilent(12)])
      .toEqual(["1 alarm", "2 alarms", "1 to check", "Scanner silent 12 min: the stream may be incomplete"]);
    expect([L.hostUnreachable("clio", "2h"), L.hostUnreachable("clio", null)]).toEqual(["clio unreachable 2h", "clio unreachable"]);
    expect([L.notificationsDown("14:02"), L.notificationsDown(null)]).toEqual(["Notifications down since 14:02", "Notifications down"]);
    expect(L.notificationsLimited("summaries", 312, 500)).toBe("Notifications limited to summaries: 312 of 500 today");
    expect(L.notificationsLimited("health_only", 460, 500)).toBe("Notifications limited to health notices: 460 of 500 today");
    expect(L.notificationsLimited("normal", 3, 500)).toBeNull();
  });

  it("clock times are 24-hour in the zone given", () => {
    const t = 1794090005123;                                  // 2026-11-07T22:20:05.123Z
    expect(L.hm(t, "America/Los_Angeles")).toBe("14:20");
    expect(L.hms(t, "America/Los_Angeles")).toBe("14:20:05");
    expect(L.hm(t, "UTC")).toBe("22:20");
    expect(L.hm(1794096000000, "UTC")).toBe("00:00");         // midnight reads 00, never 24
    expect(L.hm(t, "Asia/Kolkata")).toBe("03:50");
  });

  it("every field of a clock time has its two digits", () => {
    expect(L.hms(1794096000000, "UTC")).toBe("00:00:00");
    expect(L.hms(1794096000000 + 3 * 3600000 + 4 * 60000 + 5000, "UTC")).toBe("03:04:05");
  });

  // W5's lines (Appendix A of the history, health and app plan), as its Task 2 gives them.
  it("theDaysLine", () => {                                  // S5.4; HistoryContractTests.theDesignsOwnExampleOfTheLine
    expect(L.today(63, 41, "9.8", 15, 7)).toBe("Today: 63 handled \u00B7 41 answered (median 9.8 s) \u00B7 15 elsewhere \u00B7 7 read");
    expect(L.today(0, 0, null, 0, 0)).toBe("Today: 0 handled \u00B7 0 answered \u00B7 0 elsewhere \u00B7 0 read");
  });

  it("aDayIsTitledInEnglishWhateverTheBrowsersLocale", () => {
    expect(L.dayOf(Date.parse("2026-11-05T20:00:00Z"), LA)).toBe("Thursday 5 November");
    expect(L.dayOf(Date.parse("2026-11-01T07:30:00Z"), LA)).toBe("Sunday 1 November");
    expect(L.dayOf(Date.parse("2026-11-05T20:00:00Z"), "Asia/Tokyo")).toBe("Friday 6 November");
  });

  it("aTimeCarriesItsDateWhenItIsNotToday", () => {          // FreshnessAndBuildContractTests.theHealthViewsTimesCarryADateWhenNotToday
    expect(L.dated(T0 - 3_600_000, T0, LA, false)).toBe("13:20");
    expect(L.dated(T0 - 3_600_000, T0, LA, true)).toBe("13:20:05");
    expect(L.dated(Date.parse("2026-11-06T22:02:00Z"), T0, LA, false)).toBe("6 Nov 14:02");
  });

  it("theAlarmsLines", () => {                               // AuditTests.alarmsByIdAndText; AuditContractTests.theLinesKeepNamesAndNumbersAsTheyStand
    expect(L.auditChainBroke(412)).toBe("The audit chain broke at record 412.");
    expect(L.auditPrunedPastCheckpoint(1000000)).toBe("The audit was pruned past this device's checkpoint at record 1000000.");
    expect(L.auditEndsBeforeCheckpoint(905)).toBe("The audit ends before this device's checkpoint at record 905.");
    // The web's alarm of it: that line and the instruction (J51).
    expect(L.auditRewound(905)).toBe("The audit ends before this device's checkpoint at record 905. Pair this browser again.");
    // John's own words (J67), full stop and all, where Lines.swift and hera's notice read `An answer ... that it did not send`.
    expect(L.strangerAnswer("Cafe\u0301 ")).toBe("An action was recorded in your Cafe\u0301 's name that it did not take.");
    expect(L.newDevicePaired("Phone Safari", "web", "14:02")).toBe("New device paired: Phone Safari (web), 14:02");
  });

  it("theHistorysAndTheReviewsLines", () => {
    expect([L.confirmUndoDecision("D-3"), L.undoDecision("D-3"), L.markedUnread("mail-dev"), L.decisionUndo("D-3", "nix-steward")])
      .toEqual(["Confirm: undo decision D-3.", "Undo D-3", "Marked unread \u00B7 mail-dev \u00B7 Undo", "D-3 undo \u00B7 nix-steward \u00B7 Undo"]);
    expect(L.reconciliation(142, 142, 1)).toBe("Discord pages today: 142 \u00B7 in the app: 142 \u00B7 menus not read by the scanner: 1");
    expect(L.approveCommit("2f9b1d6")).toBe("Approve 2f9b1d6?");
    expect(L.reviewAltered).toBe("Masked or invisible content in the diff: approve it at hera's terminal.");
  });

  it("aKeyIsNamedAsItsCapReads", () => {                      // A7: the key in a kbd; the names are KeyMap.swift's rows'
    const bare = { meta: false, shift: false };
    expect(["j", "Enter", " ", "Escape", "ArrowDown", "ArrowUp", "/", "?", "1"].map((k) => L.keyCap(k, bare)))
      .toEqual(["J", "Return", "Space", "Esc", "\u2193", "\u2191", "/", "?", "1"]);
    expect([L.keyCap("k", { meta: true, shift: false }), L.keyCap("Enter", { meta: true, shift: true }), L.keyCap(" ", { meta: false, shift: true })])
      .toEqual(["\u2318K", "\u2318\u21E7Return", "\u21E7Space"]);
    expect(L.keyThen).toBe("then");
  });

  // The rows of Appendix A that compose a line and that no case above reads:
  // Mark unread's held line without a title, a push subscription as hera
  // served its two values, and the palette's name for a digit.
  it("aTitleLeftOutAPushsSubscriptionAndAnOptionsName", () => {
    expect(L.markedUnread(null)).toBe("Marked unread \u00B7 Undo");
    expect(L.pushSubscription("fcm.googleapis.com", "failing")).toBe("fcm.googleapis.com \u00B7 failing");
    expect([L.option(1), L.option(9)]).toEqual(["Option 1", "Option 9"]);
  });
});

describe("WirePrimitivesTests.swift", () => {
  it("clockLines", () => {
    const tz = "America/Los_Angeles";
    const d = 1794090005000;   // 22:20:05Z, 14:20:05 PST
    expect(L.hm(d, tz) === "14:20" && L.hms(d, tz) === "14:20:05").toBe(true);
    expect(L.offline(null)).toBe("Offline");
    expect(L.notSentReview(2)).toBe("Not sent (2) \u00B7 Review");
    expect(L.confirmOnHera("239 620")).toBe("Confirm on hera: 239 620");
  });
});

describe("WirePrimitivesContractTests.swift", () => {
  // The rows that name a member of lines.ts. The two others, on faceIDChanged
  // and buildExpires, are of lines this client does not compose.
  it("deviceLinesAreC117Verbatim", () => {
    expect(L.offlineSends).toBe("Offline: sends within 10 min of reconnecting");
    expect(L.queued).toBe("Queued: sends when hera answers");
    expect(L.notSentSend).toBe("Not sent \u00B7 Send");
    expect(L.offline("14:02")).toBe("Offline \u00B7 last synced 14:02");
    expect(L.live(4)).toBe("Live \u00B7 synced 4 s ago");
    expect(L.streamClear("14:32:05")).toBe("Nothing waiting \u00B7 synced 14:32:05");
    expect(L.pairingCodesDiffer).toBe("Pairing failed: codes differ");
    const d = 1794090005000;   // 22:20:05Z
    expect(L.hm(d, "Asia/Kolkata")).toBe("03:50");   // the zone's half hour reaches the minutes
    expect(L.hms(d, "UTC")).toBe("22:20:05");
  });
});

describe("ItemTextContractTests.swift", () => {
  it("theLinesAreFixedTextWithPlaceholders", () => {
    expect(L.waitingAt("menu", "11 min")).toBe("Waiting at a menu for 11 min");
    expect(L.waitingAt("permission dialog", "2 h")).toBe("Waiting at a permission dialog for 2 h");
    expect(L.waitingForYou("48 min")).toBe("Waiting for you for 48 min");
    expect([L.toolName("claude"), L.toolName("codex"), L.toolName("pi")]).toEqual(["Claude", "Codex", "Pi"]);
    expect([L.toolName("gemini"), L.toolName("Claude"), L.toolName("PI")]).toEqual(["gemini", "Claude", "PI"]);
    expect(L.stewardQuestion("nix-4")).toBe("Q nix-4");
    expect([L.blocksItems(1), L.blocksItems(2)]).toEqual(["blocks 1 item", "blocks 2 items"]);
    expect(L.blocksItems(11)).toBe("blocks 11 items");
    expect(L.since("11:20")).toBe("since 11:20");
    expect(L.contextMentions("push")).toBe("Context mentions push");
    expect(L.defaultBy("17:00Z", "hold")).toBe("Default by 17:00Z: hold");
    expect(L.defaultWithoutTime("hold")).toBe("Default: hold");
    expect(L.deadline("09:00")).toBe("Deadline 09:00");
    expect(L.noDeadline).toBe("No deadline. The session waits.");
    expect([L.dueIn("18 h 39 min"), L.dueNow]).toEqual(["in 18 h 39 min", "due now"]);
  });
});

describe("PassContractTests.swift", () => {
  it("thePositionAndTheClearStreamsLineAreLinesMembers", () => {
    expect(L.streamClear("14:32:05")).toBe("Nothing waiting \u00B7 synced 14:32:05");
    expect(L.position(3, 44)).toBe("3 of 44");
    expect(L.position(1, 1)).toBe("1 of 1");
  });
});

describe("DialogLinesTests.swift", () => {
  it("heldLinesAreC112sAndLoseTheirTitleWhenNoneShows", () => {
    expect([L.replied("ares-pipeline"), L.replied(null)]).toEqual(["Replied \u00B7 ares-pipeline \u00B7 Undo", "Replied \u00B7 Undo"]);
    expect([L.chatHeld("ares-pipeline"), L.chatHeld(null)]).toEqual(["Chat \u00B7 ares-pipeline \u00B7 Undo", "Chat \u00B7 Undo"]);
    expect([L.noThenChatHeld("ingest-worker-2"), L.noThenChatHeld(null)])
      .toEqual(["No, then chat \u00B7 ingest-worker-2 \u00B7 Undo", "No, then chat \u00B7 Undo"]);
  });

  it("refusalsAndSheetLinesAreC11s", () => {
    expect(L.oneLine).toBe("One line only: no line break or tab.");
    expect(L.replyTooLong).toBe("Too long: at most 2000 characters.");
    expect(L.noThenChatPrompt).toBe("What should the agent do instead?");
    expect(L.oneLineHint).toBe("One line, at most 2,000 characters");
    expect(L.chatWithSession).toBe("Chat with the session");
  });

  // A copy's capabilities are the wire's own object (C10.1), `no_then_chat`
  // among its keys. The Swift's row on its constant `r8AnswersOnly` is held by
  // the line that carries the words: the constant is no member here.
  it("capabilitiesNameThoseTheCopyCarries", () => {          // C11.7
    const c = (o: object) => ({ r1: false, r2: false, r6: false, r8: false, no_then_chat: false, handover: false, ...o });
    expect(L.capabilities).toBe("Capabilities");
    expect(L.capabilityNames(c({ r1: true, r2: true, r6: true, r8: true, no_then_chat: true }))).toBe("R1 R2 R6 R8");
    expect(L.capabilityNames(c({ r1: true, r2: true, r6: true, r8: true }))).toBe("R1 R2 R6 R8 (answers only)");
    expect(L.capabilityNames(c({ r1: true, r2: true, r6: true, r8: true, no_then_chat: true, handover: true }))).toBe("R1 R2 R6 R8 Handover");
    expect(L.capabilityNames(c({ r8: true }))).toBe("R8 (answers only)");
    expect(L.capabilityNames(c({ r1: true, r2: true }))).toBe("R1 R2");
    expect([L.capabilityNames(c({})), L.capabilityNames(null)]).toEqual(["\u2014", "\u2014"]);
    expect(L.noValue).toBe("\u2014");
  });
});

describe("ChatModelContractTests.swift", () => {
  it("theChatScreensOwnWordsReadAsWritten", () => {
    expect(L.afterOtherInput).toBe("after other input");
    expect(L.message).toBe("Message");
    expect(L.showMore).toBe("Show more");
    expect(L.sendAgain).toBe("Send again");
  });

  it("theChatsLinesReadAsWritten", () => {
    expect(L.sessionRestarted("14:40")).toBe("Session restarted 14:40: new conversation");
    expect(L.freshContext("14:40")).toBe("Fresh context 14:40");
    expect(L.youInThePane("git status")).toBe("You, at the terminal: git status");
    expect(L.youInThePane(null)).toBe("You, at the terminal");
    expect(L.anotherSessionSentAMessage).toBe("Another session sent a message");
    expect(L.sendAsCommand).toBe("Send as a command?");
    expect(L.confirmControl("pause ingest-steward: it stops nudging and offering"))
      .toBe("Confirm: pause ingest-steward: it stops nudging and offering.");
    expect(L.nothingToSend).toBe("Nothing to send.");
    expect(L.textTooLong).toBe("Too long: at most 4000 characters.");
  });
});

describe("StreamModelContractTests.swift", () => {
  // The lines the stream screen shows beside the model's: an unreachable
  // host's row, what follows a row's title, what a screen reader reads after a
  // row's label, and an answer under the review of what was not sent.
  it("theScreensLinesForGroupsRowsAndTheReview", () => {
    expect(L.unreachableSince("clio", "13:02", 9)).toBe("clio unreachable since 13:02 \u00B7 9 items");
    expect(L.unreachableSince("clio", "13:02", 1)).toBe("clio unreachable since 13:02 \u00B7 1 item");
    expect(L.unreachableSince("clio", null, 2)).toBe("clio unreachable \u00B7 2 items");
    expect(L.rowHost("andoria-08")).toBe("\u00B7 andoria-08");
    expect(L.rowState(null, false)).toBeNull();
    expect(L.rowState(null, true)).toBe("unopened");
    expect(L.rowState("waiting on agent", true)).toBe("waiting on agent, unopened");
    expect(L.rowState("Changed at the terminal: re-reading", false)).toBe("Changed at the terminal: re-reading");
    expect(L.notSentAnswer("A", "14:02")).toBe("Answer A, given 14:02 offline");
  });
});

describe("FleetLinesTests.swift", () => {
  it("theNineWordsAreC38s", () => {
    expect(STATUS_PRECEDENCE.map(L.fleetWord)).toEqual(["Unreachable", "Needs you", "Error", "Limited", "Paused", "Stale", "Working", "Idle", "Stopped"]);
    expect(L.fleetWord("napping")).toBeNull();
  });

  // The ages the dashboard's lines hold are W2's (stream/ages.ts), which carried Ages.swift whole.
  it("agesAreC1110s", () => {
    expect([0, 59, 60, 3599, 3600, 86_399, 86_400].map(ageShortSeconds)).toEqual(["now", "now", "1m", "59m", "1h", "23h", "1d"]);
    expect([0, 40, 59, 60, 7200].map(ageWithin)).toEqual(["0 s", "40 s", "59 s", "1m", "2h"]);
    expect([ageSpokenSeconds(715), ageSpokenSeconds(30)]).toEqual(["11 minutes ago", "now"]);
  });

  it("theHeadersAndTheSectionsLines", () => {
    expect([L.fleetHostCount("hera", 43), L.fleetRemotes(13)]).toEqual(["hera 43", "remotes 13"]);
    expect(L.mailPaused("hera", null)).toBe("mail paused on hera");
    expect(L.mailPaused("hera", "14:05")).toBe("mail paused on hera as of 14:05");
    expect(L.fleetSourceFailed("channels")).toBe("Topics unreadable: agent-mail channels failed");
    expect(L.fleetSourceFailed("mail_doctor")).toBe("Mail pause unknown: agent-mail doctor failed");
    expect(L.fleetSourceFailed("session_output")).toBe("Last responses unreadable: agent-deck session output failed");
    expect(L.fleetSourceFailed("catalog")).toBeNull();
    expect([L.needsYou(3), L.stewardsAndConductors, L.topics]).toEqual(["Needs you 3", "Stewards and conductors", "Topics"]);
    expect([L.sessionsOn("hera"), L.archived(2)]).toEqual(["Sessions \u00B7 hera", "2 archived"]);
    expect([L.hostUnreachableSince("12:14"), L.stoppedGroup(21)]).toEqual(["unreachable since 12:14", "Stopped 21 \u203A"]);
    expect([L.needsYouEntry, L.hosts, L.status, L.sortHost, L.sortLastActivity]).toEqual(["Needs you", "Hosts", "Status", "Host", "Last activity"]);
  });

  // The line of the list after an idle purge names the page here, where the
  // Swift names a Mac: the idle purge is every device's (the design, section
  // 8), and the line is the design's own (the fleet plan's ruling E19).
  it("theRowsLines", () => {
    expect(L.doing("workflow: ledger-check \u00B7 3/5 \u00B7 6m12s")).toBe("doing: workflow: ledger-check \u00B7 3/5 \u00B7 6m12s");
    expect([L.said("Pushed a59751f", "14:02"), L.said("Pushed a59751f", null)]).toEqual(['said 14:02 "Pushed a59751f"', 'said "Pushed a59751f"']);
    expect(["director", "steward", "conductor"].map(L.roleMark)).toEqual(["director", "steward", "conductor"]);
    expect(L.plus("nix-config")).toBe("+nix-config");
    expect(L.stewardLine(15, 6, 2, "20m")).toBe("tick 15 \u00B7 open 6 \u00B7 active 2 \u00B7 last post 20m ago");
    expect(L.stewardLine(15, 6, 2, null)).toBe("tick 15 \u00B7 open 6 \u00B7 active 2 \u00B7 last post none");
    expect([L.doorbellMissing, L.noStatus, L.notRunning]).toEqual(["doorbell missing", "no STATUS", "not running"]);
    expect(L.directorLine(true, "40 s")).toBe("running \u00B7 last scan 40 s ago");
    expect([L.directorLine(true, null), L.directorLine(false, "40 s")]).toEqual(["running", "not running"]);
    expect([L.posts(12), L.posts(1)]).toEqual(["12 posts in 7 days", "1 post in 7 days"]);
    expect([L.lastPost("18:48Z"), L.lastPost(null)]).toEqual(["last 18:48Z", "last post none"]);
    expect([L.members(3), L.members(1), L.topicsCut]).toEqual(["3 members", "1 member", "Topics cut at 8 KB"]);
    expect(L.hiddenWhileIdle).toBe("Hidden while this page is idle");
    expect(L.nothingToShowWhileUnreachable).toBe("Nothing to show while hera is unreachable");
    const posted = parseWireTime("2026-11-07T18:48:03.000Z");
    expect(posted).not.toBeNull();
    expect(L.hmZ(posted!)).toBe("18:48Z");
  });

  // A decision's `by` is the wire's own string: the Swift's `.steward` is `default` on the wire.
  it("theDetailsLines", () => {
    expect([L.purpose, L.subscribersListed, L.noSteward]).toEqual(["Purpose", "Subscribers listed", "No steward"]);
    expect(L.stewardNamed("nix-steward")).toBe("Steward nix-steward");
    expect([L.lastResponse("14:08"), L.lastResponse(null)]).toEqual(["Last response 14:08", "Last response"]);
    expect([L.noLastResponse, L.lastResponseCut, L.doingHeading, L.openItems, L.chatAction])
      .toEqual(["No last response", "Last response cut at 64 KB", "Doing", "Open items", "Chat"]);
    expect([L.membersHeading, L.openQuestions, L.decisions, L.readDigest, L.noDigest, L.digestCut])
      .toEqual(["Members", "Open questions", "Decisions", "Read DIGEST.md", "No DIGEST.md", "DIGEST.md cut at 32 KB"]);
    expect(L.member("nix-1", "hera", "claude")).toBe("nix-1 \u00B7 hera \u00B7 claude");
    const line = (by: string, q: string | null = "nix-4", letter: string | null = "A"): string =>
      L.decision("D-7", "21:40Z", q, letter, by, "ares-1, by mail");
    expect([line("john"), line("default")]).toEqual(["D-7 21:40Z \u00B7 nix-4 A \u00B7 by John", "D-7 21:40Z \u00B7 nix-4 A \u00B7 by steward default"]);
    expect([line("worker"), line("other")]).toEqual(["D-7 21:40Z \u00B7 nix-4 A \u00B7 by a worker", "D-7 21:40Z \u00B7 nix-4 A \u00B7 by ares-1, by mail"]);
    expect(line("committee")).toBe("D-7 21:40Z \u00B7 nix-4 A \u00B7 by ares-1, by mail");
    expect(line("john", null, null)).toBe("D-7 21:40Z \u00B7 by John");
    expect(line("john", "nix-4", null)).toBe("D-7 21:40Z \u00B7 nix-4 \u00B7 by John");
    expect(L.sessions).toBe("Sessions");
  });

  // A span that reads negative, as when a stamp is ahead of the clock it is read against, is no time.
  it("anAgeIsNeverNegative", () => {
    expect([ageShortSeconds(-5), ageWithin(-5), ageSpokenSeconds(-5)]).toEqual(["now", "0 s", "now"]);
    expect([ageSpokenSeconds(60), ageSpokenSeconds(7200), ageSpokenSeconds(86_400)]).toEqual(["1 minute ago", "2 hours ago", "1 day ago"]);
    expect([ageWithin(3599), ageWithin(172_800)]).toEqual(["59m", "2d"]);
  });

  // The spellings from two moments are the spellings from their seconds.
  it("theAgesFromTwoMomentsReadAsBefore", () => {
    const now = 1_794_090_005_000;
    const table: [number, string, string, string][] = [
      [0, "now", "0 min", "now"], [59_999, "now", "0 min", "now"], [60_000, "1m", "1 min", "1 minute ago"],
      [715_000, "11m", "11 min", "11 minutes ago"], [3_600_000, "1h", "1 h", "1 hour ago"],
      [86_400_000, "1d", "1 d", "1 day ago"], [-90_000, "now", "0 min", "now"],
    ];
    for (const [elapsed, short, long, spoken] of table) {
      const since = now - elapsed;
      expect(ageShort(since, now), "short, " + elapsed).toBe(short);
      expect(ageLong(since, now), "long, " + elapsed).toBe(long);
      expect(ageSpoken(since, now), "spoken, " + elapsed).toBe(spoken);
    }
  });

  // A status or a role this build does not know has no word and no mark: the wire's own value is never shown.
  it("aValueThisBuildDoesNotKnowHasNoWordAndNoMark", () => {
    expect([L.roleMark("auditor"), L.fleetWord("")]).toEqual([null, null]);
  });

  it("aDecisionWithALetterAndNoQuestionNamesNeither", () => {
    expect(L.decision("D-7", "21:40Z", null, "A", "worker", "nix-1")).toBe("D-7 21:40Z \u00B7 by a worker");
  });

  // What the Swift leaves to a default, a row that is not grey, is null here.
  it("theSpokenRows", () => {
    expect(L.fleetRowSpoken("Idle", "conductor-director", "hera", "at its prompt", "director", "41 minutes ago", []))
      .toBe("Idle, conductor-director, on hera, at its prompt, director, 41 minutes ago");
    expect(L.fleetRowSpoken(null, "t", "hera", "r", null, null, ["doing: x", "as of 12:13"])).toBe("t, on hera, r. doing: x. as of 12:13");
    expect(L.conductorRowSpoken("director", null, "Idle", "at its prompt", "running", null)).toBe("director, Idle, at its prompt. running");
    expect(L.conductorRowSpoken("nix-steward", "+nix-config", null, null, "no STATUS", "as of 14:19")).toBe("nix-steward, +nix-config. no STATUS. as of 14:19");
    expect(L.topicRowSpoken("+fleet", "1 post in 7 days", "as of 14:15")).toBe("+fleet. 1 post in 7 days. as of 14:15");
  });
});

describe("SideScreenLinesTests.swift", () => {
  // The rows that name a member of lines.ts. The Swift's first, on a
  // listener's name, has no counterpart: the Health of the web client shows no
  // listener (the design, section 8).
  it("appendixALinesOfTheSideScreens", () => {
    expect(L.asOf("14:20:05")).toBe("as of 14:20:05");
    const commit = "2f9b1d6e4a8c0357e1b9d4f6a2c8e0b5d7f3a1c9";
    expect([L.shortCommit(commit), L.approveCommit(L.shortCommit(commit))]).toEqual(["2f9b1d6", "Approve 2f9b1d6?"]);
    expect([L.shortCommit("dev"), L.shortCommit("")]).toEqual(["dev", ""]);
  });

  // The Swift's rows on a refresh's outcome and on a profile's days are of the
  // builds, which the web client's Health does not show (the design, section 8).
  it("theHealthViewsValues", () => {
    expect(L.hostHealth(true, null, 3, 1)).toBe("reachable \u00B7 3 open \u00B7 1 blocking");
    expect(L.hostHealth(false, "13:02", 11, 9)).toBe("unreachable since 13:02 \u00B7 11 open \u00B7 9 blocking");
    expect(L.hostHealth(false, null, 0, 0)).toBe("unreachable \u00B7 0 open \u00B7 0 blocking");
    expect(L.stateSince("down", "14:02", null)).toBe("down since 14:02");
    expect(L.stateSince("tripped", "14:02", "30 a minute")).toBe("tripped since 14:02: 30 a minute");
    expect(L.stateSince("ok", null, null)).toBe("ok");
    expect([L.seconds(60), L.seconds(null), L.yesOrNo(true), L.yesOrNo(false), L.yesOrNo(null), L.list(["hera", "clio"])])
      .toEqual(["60 s", "\u2014", "Yes", "No", "\u2014", "hera, clio"]);
    expect([L.shortCommit("2f9b1d6e4a7c0b3d5e8f1a2b3c4d5e6f7a8b9c0d"), L.shortCommit("dev"), L.shortCommit(""), L.shortCommit(null)])
      .toEqual(["2f9b1d6", "dev", "", "\u2014"]);
    // The Swift's own rows.
    expect(L.hostHealth(true, null, 0, 0)).toBe("reachable \u00B7 0 open \u00B7 0 blocking");
    expect(L.hostHealth(false, "13:02", 2, 1)).toBe("unreachable since 13:02 \u00B7 2 open \u00B7 1 blocking");
    expect(L.hostHealth(false, null, 11, 9)).toBe("unreachable \u00B7 11 open \u00B7 9 blocking");
    expect(L.stateSince(L.notTripped, null, null)).toBe("not tripped");
    expect(L.stateSince(L.tripped, "14:02", "typed_rate")).toBe("tripped since 14:02: typed_rate");
    expect(L.stateSince(L.paused, null, "router_drift")).toBe("paused: router_drift");
    expect([L.seconds(40), L.list(["hera", "andoria-08"]), L.list([])]).toEqual(["40 s", "hera, andoria-08", ""]);
    expect([L.yes, L.no, L.on, L.off]).toEqual(["Yes", "No", "On", "Off"]);
  });

  // A device's row holds its pairing time where the Swift's held its key
  // storage and its roster guard (the design, 5.3), so the Swift's two devices
  // read here without their third part. Its row on a revocation's question has
  // no counterpart: no browser revokes another (the design, 5.5).
  it("theRostersLines", () => {
    expect(L.rosterDevice("ipados", "pending", null, false)).toBe("ipados \u00B7 pending");
    expect(L.rosterDevice("ios", "active", null, true)).toBe("ios \u00B7 active \u00B7 this device");
    expect(L.rosterDevice("web", "active", "14:02", false)).toBe("web \u00B7 active \u00B7 since 14:02");
  });

  it("theSettingsWords", () => {                             // with two rows of theRostersLines, and push's value in Health
    expect([L.hold(3), L.fullSwipeSetting("on"), L.fullSwipeSetting("off"), L.fullSwipeSetting("automatic"), L.fullSwipeTripped(2, 60)])
      .toEqual(["Hold 3 s", "On", "Off", "Automatic", "Full swipe turned off: 2 of 60 corrected"]);
    expect(L.rosterDevice("web", "active", "6 Nov 14:02", true)).toBe("web \u00B7 active \u00B7 since 6 Nov 14:02 \u00B7 this device");
    expect(L.rosterDevice("web", "revoked", null, false)).toBe("web \u00B7 revoked");
    expect(L.pushHealth("ok", 1)).toBe("ok \u00B7 1 browser"); expect(L.pushHealth("down", 2)).toBe("down \u00B7 2 browsers");
    // The Swift's own rows.
    expect([0, 1, 2, 3, 4, 5].map(L.hold)).toEqual(["Hold 0 s", "Hold 1 s", "Hold 2 s", "Hold 3 s", "Hold 4 s", "Hold 5 s"]);
    expect(L.fullSwipe).toBe("Full swipe to answer");
    expect(L.fullSwipeFooter).toBe("A full swipe still marks a notice read or a chat done for now.");
  });

  // The words this client carries. The Swift's others are of controls and
  // screens it does not have: Revoke, Clear the breaker and Review builds (the
  // design, 5.5 and section 8), the camera's Scan with its hint, and the line
  // of a store that could not open.
  it("theControlsWords", () => {
    expect([L.copy, L.approve, L.acknowledge, L.reviewRouter]).toEqual(["Copy", "Approve", "Acknowledge", "Review router"]);
    expect([L.exportTimeLog, L.stewardDigest]).toEqual(["Export time log", "Digest"]);
    expect(L.diffTruncated).toBe("Diff truncated at 256 KiB");
  });

  // The rows', the menus' and the bar's own words, each a member of the
  // lines, which the row, the filter bar, the header, the swipes, a screen
  // reader and the escapes read. A kind is the wire's own word here.
  it("theRowsMenusAndEscapesWordsAreLinesMembers", () => {
    expect([L.deadlineMark("17:00Z"), L.rereadMark("14:02")]).toEqual(["\u23F2 17:00Z", "re-read 14:02"]);
    expect([L.timeSensitiveMark, L.checkMark, L.notAppliedMark, L.stillOpenMark, L.queuedMark, L.needsPaneMark])
      .toEqual(["time-sensitive", "Check", "Not applied", "still open 4h", "queued", "answer at the terminal"]);
    expect(["poll", "yesno", "chat", "notice"].map(L.kindTag)).toEqual(["POLL", "YES/NO", "CHAT", "NOTICE"]);
    expect(["poll", "yesno", "chat", "notice"].map(L.kindSpoken)).toEqual(["Poll", "Yes or no", "Chat", "Notice"]);
    expect(L.headerFirstLine("YES/NO", true, "w", "h", "6m", "q-4a5b6c")).toBe("YES/NO ! \u00B7 w \u00B7 h \u00B7 6m \u00B7 q-4a5b6c");
    expect(L.answerAction("1", "File (2) only", true)).toBe("Answer 1: File (2) only, recommended");
    expect(L.answerAction("2", "Both", false)).toBe("Answer 2: Both");
    // J239: a form's option on its row opens the form with it chosen, and is named so, never as an answer.
    expect(L.chooseAction("1", "Moss green", true)).toBe("Open the form with 1: Moss green chosen, recommended");
    expect(L.chooseAction("2", "Barn red", false)).toBe("Open the form with 2: Barn red chosen");
    expect(L.fullSwipeTitle("1", "File (2) only")).toBe("1 \u00B7 File (2) only \u2605");
    expect([L.openAction, L.markReadAction, L.doneForNowAction, L.chatAction, L.openPaneAction, L.notAQuestionAction, L.copyIdAction])
      .toEqual(["Open", "Mark read", "Done for now", "Chat", "Open terminal view", "Not a question", "Copy id"]);
    expect([L.replyWithCondition, L.chatAfterNo]).toEqual(["Reply (letter, condition)", "Chat (No, then chat)"]);
    expect(L.riskyFilterWord).toBe("risky");
  });

  // The gateway notice's title, the chat row's dimmed line and the words of
  // a row's spoken label. A risk is the wire's own word here.
  it("theRowsTitleDimmedLineAndSpokenWordsAreLinesMembers", () => {
    expect([L.gatewayTitle, L.waitingOnAgent]).toEqual(["gateway", "waiting on agent"]);
    expect(["routine", "risky", "protected"].map(L.riskSpoken)).toEqual([null, "risky", "protected"]);
    expect(L.rowSpoken("Poll", true, "risky", "w", "hera", "6 minutes ago", ["Ask?", "queued"]))
      .toBe("Poll, blocking, risky, w, on hera, 6 minutes ago. Ask?. queued");
    expect(L.rowSpoken("Notice", false, null, "gateway", "hera", "now", [])).toBe("Notice, gateway, on hera, now");
  });
});

describe("FreshnessAndBuildContractTests.swift", () => {
  // The one test of the file on a member of lines.ts that is no segment of the
  // freshness line; the others stand in test/core/stream/freshness.test.ts. A
  // moment is a number of milliseconds and a zone its IANA name.
  it("theHealthViewsTimesCarryADateWhenNotToday", () => {
    expect(L.dated(T0 - 3_600_000, T0, LA, false)).toBe("13:20");
    expect(L.dated(T0 - 3_600_000, T0, LA, true)).toBe("13:20:05");
    expect(L.dated(T0 - 15 * 3_600_000, T0, LA, false)).toBe("6 Nov 23:20");
    expect(L.dated(T0 - 7 * 86_400_000, T0, LA, true)).toBe("31 Oct 15:20:05");   // summer time, a week before
    // The same instant is today's in UTC (22:20 on 7 Nov) and so reads without a date there.
    expect(L.dated(T0 - 3_600_000, T0, "UTC", false)).toBe("21:20");
    const justAfterMidnight = parseWireTime("2026-11-08T08:05:00.000Z");
    expect(justAfterMidnight).not.toBeNull();
    expect(L.dated(justAfterMidnight!, justAfterMidnight! + 60_000, LA, false)).toBe("00:05");
    expect(L.dated(T0, justAfterMidnight!, LA, false)).toBe("7 Nov 14:20");
  });
});

describe("MacPairingTests.swift", () => {
  // The hint over the field that takes a pasted link, and the line for text
  // that is no pairing link. The Swift test's third line, the word `Paste`,
  // has no counterpart: it labels the Mac's button that reads the clipboard,
  // and the pairing page has no such control. Its field takes the paste
  // itself, under the hint (`src/ui/pair/Unpaired.tsx`), so no control draws
  // the word and `lines.ts` has no member for it.
  it("theMacsLinesAreTheContractsRows", () => {
    expect(L.pasteHint).toBe("Paste the pairing link from agent-inbox pair on hera.");
    expect(L.notAPairingLink).toBe("Not a pairing link.");
    expect(Object.keys(L)).not.toContain("paste");
  });
});
