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
    // The Swift's line on notSentReview(2) is not carried: lines.ts has no such
    // member until the plan that builds the outbox composes it (the port ledger).
    expect(L.confirmOnHera("239 620")).toBe("Confirm on hera: 239 620");
  });
});

describe("WirePrimitivesContractTests.swift", () => {
  // The rows that name a member of lines.ts. The others are of lines that later
  // plans compose, and the port ledger keeps them owed.
  it("deviceLinesAreC117Verbatim", () => {
    expect(L.offline("14:02")).toBe("Offline \u00B7 last synced 14:02");
    expect(L.live(4)).toBe("Live \u00B7 synced 4 s ago");
    expect(L.pairingCodesDiffer).toBe("Pairing failed: codes differ");
    const d = 1794090005000;   // 22:20:05Z
    expect(L.hm(d, "Asia/Kolkata")).toBe("03:50");   // the zone's half hour reaches the minutes
    expect(L.hms(d, "UTC")).toBe("22:20:05");
  });
});
