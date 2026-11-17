// Every line the client composes itself (C11.0). Each member is the contracts'
// C11, the design's own text, or the member of that name in the native app's
// Lines.swift carried letter for letter; the comment over a member names which.
// A view shows these members and composes no text. A line hera composed (a
// refusal's error.reason, C11.1) is shown as it stands and is no member here.
//
// The middle dot of C10.2's lines is written as its escape, "\u00B7": this
// file is ASCII like every other.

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
