// hera's clock as the page measures it (src/core/net/herasClock.ts; the
// lead's word of 2026-12-04): what one sync page that reached hera's head
// says of the device's clock, which of two measurements is held, and how a
// time of hera's is put on the device's clock. And two pins: the measured
// difference is read by `onDevice` and by nothing else, and each time of
// hera's that the page compares with its own now is read through it.
import { describe, expect, it } from "vitest";
import { HerasClock, SIGNATURE_WINDOW_MS } from "../../../src/core/net/herasClock";
import { T0 } from "../../support/keys";
import { listFiles, readText } from "../../support/node";

// A time of hera's that a test puts on the device's clock: a hold's end, 5 s after T0 by her clock.
const DUE = T0 + 5_000;

// A clock that one page measured: asked for at `sentMs` and arrived at `receivedMs` by the device's clock, with hera's clock at T0.
function measuring(sentMs: number, receivedMs: number, herasMs: number = T0): HerasClock {
  const clock = new HerasClock();
  clock.measured(sentMs, receivedMs, herasMs);
  return clock;
}

describe("hera's clock, measured at a sync page", () => {
  it("untilAPageHasMeasuredHerTimesAreTakenAsTheDevicesOwn", () => {
    expect(new HerasClock().onDevice(DUE)).toBe(DUE);
  });

  it("takesTheValueOfTheIntervalNearestZero", () => {
    // The device read T0 + 8000 when it asked and T0 + 8300 when the answer came, and hera's clock read T0 between the two: the device is ahead by
    // something from 8000 to 8300, and by 8000 for certain. Her time is 8 s later on the device's clock.
    expect(measuring(T0 + 8_000, T0 + 8_300).onDevice(DUE)).toBe(DUE + 8_000);
    // Behind: it read T0 - 8000 and T0 - 7700, so it is behind by 7700 for certain, and her time is that much earlier there.
    expect(measuring(T0 - 8_000, T0 - 7_700).onDevice(DUE)).toBe(DUE - 7_700);
    // hera's clock read a time between the device's two: the measurement cannot show the clock to be off, and nothing is moved, however long the
    // round trip. The interval's middle would have moved a right clock by half of it.
    for (const [sent, received] of [[T0 - 100, T0 + 200], [T0, T0], [T0 - 4_000, T0], [T0, T0 + 4_000], [T0 - 1, T0 + 9_000]] as const)
      expect(measuring(sent, received).onDevice(DUE), sent + " to " + received).toBe(DUE);
    // The ends themselves: a clock that is exactly so much off.
    expect([measuring(T0 + 1, T0 + 1).onDevice(DUE), measuring(T0 - 1, T0 - 1).onDevice(DUE)]).toEqual([DUE + 1, DUE - 1]);
  });

  it("keepsTheNarrowerMeasurementUnlessTheNewOneExcludesWhatItHolds", () => {
    // A round trip of 20 ms, ahead by 8000 to 8020; then one of 3 s whose interval, 7000 to 10000, still holds 8000: the first knows more, and stays.
    const clock = measuring(T0 + 8_000, T0 + 8_020);
    clock.measured(T0 + 7_000, T0 + 10_000, T0);
    expect(clock.onDevice(DUE)).toBe(DUE + 8_000);
    // A narrower one takes its place: ahead by 8010 to 8015.
    clock.measured(T0 + 8_010, T0 + 8_015, T0);
    expect(clock.onDevice(DUE)).toBe(DUE + 8_010);
    // One as wide takes it too: the newer of two that know as much.
    clock.measured(T0 + 8_012, T0 + 8_017, T0);
    expect(clock.onDevice(DUE)).toBe(DUE + 8_012);
    // A wide one that excludes what is held says the device's clock was set meanwhile, and is taken whatever its width: here set right.
    clock.measured(T0 - 2_000, T0 + 1_000, T0);
    expect(clock.onDevice(DUE)).toBe(DUE);
    // And set behind, by a measurement wider still.
    clock.measured(T0 - 30_000, T0 - 20_000, T0);
    expect(clock.onDevice(DUE)).toBe(DUE - 20_000);
  });

  it("measuresNothingByACallDuringWhichTheClockWasSetBackOrByATimeThatIsNone", () => {
    const clock = measuring(T0 + 8_000, T0 + 8_020);
    clock.measured(T0 + 500, T0 + 400, T0);
    clock.measured(T0 + 500, T0 + 600, Number.NaN);
    clock.measured(Number.NaN, T0 + 600, T0);
    clock.measured(T0 + 500, Number.NaN, T0);
    expect(clock.onDevice(DUE)).toBe(DUE + 8_000);
    const fresh = new HerasClock();
    fresh.measured(T0 + 500, T0 + 400, T0);
    expect(fresh.onDevice(DUE)).toBe(DUE);
  });

  // hera takes nothing that a device more than a minute off signs (C4.3), a sync among them, and the page then says that its clock differs: a
  // difference beyond that window is never applied, whichever way, and one at the window's edge still is.
  it("appliesNoDifferenceBeyondTheSignaturesWindow", () => {
    expect(SIGNATURE_WINDOW_MS).toBe(60_000);
    expect([measuring(T0 + 60_000, T0 + 60_100).onDevice(DUE), measuring(T0 - 60_100, T0 - 60_000).onDevice(DUE)]).toEqual([DUE + 60_000, DUE - 60_000]);
    expect([measuring(T0 + 60_001, T0 + 60_100).onDevice(DUE), measuring(T0 - 60_100, T0 - 60_001).onDevice(DUE)]).toEqual([DUE, DUE]);
    expect([measuring(T0 + 3_600_000, T0 + 3_600_050).onDevice(DUE), measuring(T0 - 86_400_000, T0 - 86_399_000).onDevice(DUE)]).toEqual([DUE, DUE]);
    // A measurement within the window after one beyond it is applied again.
    const clock = measuring(T0 + 90_000, T0 + 90_050);
    clock.measured(T0 + 4_000, T0 + 4_050, T0);
    expect(clock.onDevice(DUE)).toBe(DUE + 4_000);
  });
});

// The source of the page, each file as its path from web/ and its text.
const sources = listFiles("src").filter((file) => /\.tsx?$/.test(file)).map((file): [string, string] => ["src/" + file, readText("src/" + file)]);
// The files whose text `found` matches, each with how often.
function filesWith(found: RegExp): [string, number][] {
  return sources.map(([file, text]): [string, number] => [file, text.match(found)?.length ?? 0]).filter(([, times]) => times > 0);
}

describe("the measured difference has one reader", () => {
  it("theClockOffersItsMeasuringAndItsOneReadingAndKeepsTheRestToItself", () => {
    expect(Object.getOwnPropertyNames(HerasClock.prototype).sort()).toEqual(["constructor", "measured", "onDevice"]);
    expect(Object.keys(new HerasClock())).toEqual([]);
    // What it holds is a private field of the class, which no other code can read; and the class is the file's one export beside the window's length.
    const own = readText("src/core/net/herasClock.ts");
    expect(own.match(/^export .*$/gm)).toEqual(["export const SIGNATURE_WINDOW_MS = 60_000;", "export class HerasClock {"]);
    expect(own.match(/#held\b/g)).toHaveLength(4);
  });

  it("isMeasuredByTheEngineAloneAndMadeByTheAppAlone", () => {
    expect(filesWith(/\bclock\.measured\(/g)).toEqual([["src/core/net/sync.ts", 1]]);
    expect(filesWith(/\bHerasClock\b/g).map(([file]) => file)).toEqual(["src/core/app/inboxApp.ts", "src/core/net/herasClock.ts", "src/core/net/sync.ts"]);
    expect(filesWith(/new HerasClock\(/g)).toEqual([["src/core/app/inboxApp.ts", 1], ["src/core/net/sync.ts", 1]]);
  });

  // The helper is called where the app hands it to the session, and nowhere else by its clock; the flow and a chat's model call what they were handed.
  it("isReadThroughOnDeviceWhereTheAppHandsItOnAndWhereTheFlowAndTheChatReadAHoldsEnd", () => {
    expect(filesWith(/\bclock\.onDevice\(/g)).toEqual([["src/core/app/inboxApp.ts", 1]]);
    expect(filesWith(/\bonDevice\(/g)).toEqual([["src/core/app/inboxApp.ts", 1], ["src/core/chat/model.ts", 1], ["src/core/item/answerFlow.ts", 1],
      ["src/core/net/herasClock.ts", 1]]);
  });

  // The session hands what it was given to its flow and to each chat's model, and to nothing else.
  it("theSessionHandsItToItsFlowAndToEachChatsModel", () => {
    const session = readText("src/core/app/session.ts");
    expect(session.match(/[^#]\bonDevice: [^,;}(]+[,;}]/g)?.map((found) => found.slice(1))).toEqual(["onDevice: deps.onDevice,", "onDevice: this.#onDevice,"]);
    expect(session).toContain("this.#onDevice = deps.onDevice;");
    expect(filesWith(/\bonDevice\b/g).map(([file]) => file)).toEqual(["src/core/app/inboxApp.ts", "src/core/app/session.ts", "src/core/chat/model.ts",
      "src/core/item/answerFlow.ts", "src/core/net/herasClock.ts"]);
  });

  // Every time of hera's that the page compares with its own now is a hold's `due_at` or a sync's `server_time`. The flow parses a wire time in
  // three places: its one reading of such a time (`#heras`), and an outbox entry's `given_at`, twice, which is the device's own stamp. A chat's model
  // parses a hold's `due_at` once, on the line that puts it on the device's clock. And the one other parse of a sync's time is the security watch's,
  // which keeps it as hera's own, for the journal's floor (600 s of slack), and compares it with no now.
  it("everyTimeOfHerasComparedWithNowIsParsedWhereItIsPutOnTheDevicesClock", () => {
    const flow = readText("src/core/item/answerFlow.ts");
    expect(flow.match(/parseWireTime\(([^)]*)\)/g)).toEqual(["parseWireTime(wireTime)", "parseWireTime(entry.given_at)", "parseWireTime(entry.given_at)"]);
    expect(flow.match(/this\.#heras\(([^)]*)\)/g)?.sort()).toEqual(["this.#heras(accepted.due_at)", "this.#heras(answer.due_at)", "this.#heras(answer.due_at)",
      "this.#heras(hold.due_at)", "this.#heras(serverTime)", "this.#heras(serverTime)"]);
    expect(filesWith(/parseWireTime\([^)]*(?:due_at|server_?[tT]ime)[^)]*\)/g)).toEqual([["src/core/chat/model.ts", 1], ["src/core/net/sync.ts", 1],
      ["src/core/security/watch.ts", 1]]);
    const chat = readText("src/core/chat/model.ts");
    expect(chat).toContain("const due = hold.due_at === null ? null : parseWireTime(hold.due_at), onDevice = this.#deps.onDevice;\n"
      + "    if (due !== null) this.#holds.set(message.id, onDevice === undefined ? due : onDevice(due));");
  });
});
