// The lines the client composes (C11.0): each member's text to the letter, as
// the contracts' C11.7, the design or Lines.swift has it. The middle dot of
// C10.2's lines is written as its escape, since this file is ASCII like every
// other. A test under a Swift test's name is that test translated, from the
// file its block names; the others are this client's own.
import { describe, expect, it } from "vitest";
import * as L from "../../src/core/lines";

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
  ["inboxBadgeUnit", "blocking or time-sensitive"],
  ["close", "Close"],
  ["latest", "Latest"],
  ["keys", "Keys"],
  ["keysAnywhere", "Anywhere"],
  ["keysStream", "Stream"],
  ["keysItem", "Item"],
  ["keysChat", "Chat"],
  ["keysFleet", "Fleet"],
  ["keysPane", "Pane"],
  ["quickReplies", "Quick replies"],
  ["add", "Add"],
  ["remove", "Remove"],
  ["moveUp", "Move up"],
  ["moveDown", "Move down"],
  ["quickReplyRepeated", "Not added: already in the list."],
  ["quickRepliesFull", "Not added: the list holds 12."],
  // The stream, the item, the strip and the freshness line (W2, Appendix A).
  ["offlineSends", "Offline: sends within 10 min of reconnecting"],
  ["queued", "Queued: sends when hera answers"],
  ["notSentSend", "Not sent \u00B7 Send"],
  ["endOfStream", "End of stream"],
  ["filter", "Filter"],
  ["more", "More"],
  ["done", "Done"],
  ["select", "Select"],
  ["review", "Review"],
  ["undo", "Undo"],
  ["send", "Send"],
  ["discard", "Discard"],
  ["notSent", "Not sent"],
  ["kind", "Kind"],
  ["host", "Host"],
  ["group", "Group"],
  ["steward", "Steward"],
  ["topic", "Topic"],
  ["riskyOnly", "Risky only"],
  ["pane", "Pane"],
  ["previousItem", "Previous item"],
  ["nextItem", "Next item"],
  ["dropQuestion", "Drop"],
  ["next", "Next"],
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
  ["needsPaneMark", "needs the pane"],
  ["riskyFilterWord", "risky"],
  ["openAction", "Open"],
  ["markReadAction", "Mark read"],
  ["doneForNowAction", "Done for now"],
  ["chatAction", "Chat"],
  ["openPaneAction", "Open pane"],
  ["notAQuestionAction", "Not a question"],
  ["copyIdAction", "Copy id"],
  ["noDeadline", "No deadline. The session waits."],
  ["dueNow", "due now"],
  ["answerInThePane", "Answer in the pane."],
  ["answerInThePaneHeading", "Answer in the pane"],
  ["needsThePaneForNow", "Needs the pane for now"],
  ["changedInThePane", "Changed in the pane: re-reading"],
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
  ["answersPaused", "Answers paused on hera"],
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
    expect(L.documentTitle(9)).toBe("Inbox (9)");
    expect(L.notSentHeraRefused(502)).toBe("Not sent: hera refused (502)");
    expect(L.itemsCouldNotBeRead(1)).toBe("1 item could not be read");
    expect(L.itemsCouldNotBeRead(3)).toBe("3 items could not be read");
  });

  it("the look's composed lines", () => {
    expect([L.healthBadgeUnit(1), L.healthBadgeUnit(2), L.healthBadgeUnit(0)]).toEqual(["device alarm", "device alarms", "device alarms"]);
    expect(L.armed("Yes, allow once")).toBe("Armed: Yes, allow once. Return to confirm.");
    expect([L.quickRepliesCount(0), L.quickRepliesCount(12)]).toEqual(["0 of 12", "12 of 12"]);
    expect(L.quickReplyTooLong(41)).toBe("Not added: at most 40 characters, this one has 41.");
  });

  // W2's lines (Appendix A of the stream plan), as its Task 3 gives them.
  it("the stream's lines", () => {
    expect(L.inboxTitle(44, { clio: 11 })).toBe("Inbox 44 \u00B7 11 on clio");
    expect(L.inboxTitle(7, { zeta: 1, clio: 2 })).toBe("Inbox 7 \u00B7 2 on clio \u00B7 1 on zeta");
    expect(L.inboxTitle(null, {})).toBe("Inbox");
    expect([L.blockingHeader(12), L.blockingHeader(null), L.restHeader(32)]).toEqual(["BLOCKING 12", "BLOCKING", "THE REST 32"]);
    expect([L.newBlocking(1), L.newArrivals(3)]).toEqual(["1 new blocking \u2191", "3 new \u2191"]);
    expect(L.filtered("andoria-08", 38, 2)).toBe("Filtered: andoria-08 \u00B7 38 hidden (2 blocking) \u00B7 Clear");
    expect(L.unreachableSince("clio", "13:02", 9)).toBe("clio unreachable since 13:02 \u00B7 9 items");
    expect(L.unreachableSince("clio", null, 1)).toBe("clio unreachable \u00B7 1 item");
    expect(L.notSentReview(2)).toBe("Not sent (2) \u00B7 Review");
    expect(L.notSentAnswer("1", "14:02")).toBe("Answer 1, given 14:02 offline");
    expect(L.streamClear("14:32:05")).toBe("Stream clear \u00B7 synced 14:32:05");
    expect([L.chatsWaitingOnAgents(1), L.chatsWaitingOnAgents(3)]).toEqual(["1 chat waiting on an agent", "3 chats waiting on agents"]);
    expect([L.itemsOnHost(11, "clio"), L.skipped(2), L.markedReadStillWaiting(1), L.position(3, 44)]).toEqual(["11 on clio", "2 skipped", "1 marked read, still waiting", "3 of 44"]);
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
    expect(L.formStep(1, 3)).toBe("1 of 3");
    expect(L.confirmDrop("nix-4")).toBe("Confirm: drop nix-4.");
    expect(L.answerAction("1", "File (2) only", true)).toBe("Answer 1: File (2) only, recommended");
    expect(L.fullSwipeTitle("A", "Pin")).toBe("A \u00B7 Pin \u2605");
    expect([L.deadlineMark("17:00Z"), L.rereadMark("14:22")]).toEqual(["\u23F2 17:00Z", "re-read 14:22"]);
    expect([L.kindTag("poll"), L.kindTag("yesno"), L.kindTag("chat"), L.kindTag("notice"), L.kindTag("survey")]).toEqual(["POLL", "YES/NO", "CHAT", "NOTICE", "SURVEY"]);
    expect([L.kindSpoken("yesno"), L.kindSpoken("survey")]).toEqual(["Yes or no", "survey"]);
    expect(L.rowSpoken("Poll", true, null, "ares-pipeline", "hera", "11 minutes ago", ["Write the migration?", "queued"]))
      .toBe("Poll, blocking, ares-pipeline, on hera, 11 minutes ago. Write the migration?. queued");
  });

  it("the strip's lines", () => {
    expect(L.answered("1", "ares-pipeline")).toBe("Answered 1 \u00B7 ares-pipeline \u00B7 Undo");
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
    expect([L.youInThePane("git status"), L.youInThePane(null)]).toEqual(["You, in the pane: git status", "You, in the pane"]);
    expect(L.anotherSessionSentAMessage).toBe("Another session sent a message");
    expect(L.confirmControl("pause ingest-steward: it stops nudging and offering")).toBe("Confirm: pause ingest-steward: it stops nudging and offering.");
    expect([L.messageTo("archive-migrate"), L.doneForNow("archive-migrate")]).toEqual(["Message to archive-migrate \u00B7 Undo", "Done for now \u00B7 archive-migrate \u00B7 Undo"]);
    expect([L.afterOtherInput, L.message, L.showMore, L.sendAgain, L.openInNewWindow]).toEqual(["after other input", "Message", "Show more", "Send again", "Open in New Window"]);
    expect(L.textTooLong).toBe("Too long: at most 4000 characters.");
    expect(L.offlineOpens).toBe("Offline: opens when hera answers");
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
  // and buildExpires, are of lines this client does not compose, and the port
  // ledger keeps them.
  it("deviceLinesAreC117Verbatim", () => {
    expect(L.offlineSends).toBe("Offline: sends within 10 min of reconnecting");
    expect(L.queued).toBe("Queued: sends when hera answers");
    expect(L.notSentSend).toBe("Not sent \u00B7 Send");
    expect(L.offline("14:02")).toBe("Offline \u00B7 last synced 14:02");
    expect(L.live(4)).toBe("Live \u00B7 synced 4 s ago");
    expect(L.streamClear("14:32:05")).toBe("Stream clear \u00B7 synced 14:32:05");
    expect(L.pairingCodesDiffer).toBe("Pairing failed: codes differ");
    expect(L.newBlocking(3)).toBe("3 new blocking \u2191");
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
  it("theSegmentsAndThePositionAreLinesMembers", () => {
    expect(L.endOfStream).toBe("End of stream");
    expect(L.chatsWaitingOnAgents(1)).toBe("1 chat waiting on an agent");
    expect(L.chatsWaitingOnAgents(2)).toBe("2 chats waiting on agents");
    expect(L.chatsWaitingOnAgents(30)).toBe("30 chats waiting on agents");
    expect(L.itemsOnHost(11, "clio")).toBe("11 on clio");
    expect(L.itemsOnHost(1, "andoria-08")).toBe("1 on andoria-08");
    expect(L.skipped(1)).toBe("1 skipped");
    expect(L.skipped(2)).toBe("2 skipped");
    expect(L.markedReadStillWaiting(1)).toBe("1 marked read, still waiting");
    expect(L.markedReadStillWaiting(2)).toBe("2 marked read, still waiting");
    expect(L.streamClear("14:32:05")).toBe("Stream clear \u00B7 synced 14:32:05");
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
    expect(L.youInThePane("git status")).toBe("You, in the pane: git status");
    expect(L.youInThePane(null)).toBe("You, in the pane");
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
    expect(L.rowState("Changed in the pane: re-reading", false)).toBe("Changed in the pane: re-reading");
    expect(L.notSentAnswer("A", "14:02")).toBe("Answer A, given 14:02 offline");
  });
});
