// The alarms a device raises itself (S12.9; the design's 5.5) and the roster
// watch by the web's rule: any device that reads active and that this browser
// has not acknowledged. A test in a block named for a Swift file is that
// file's test translated; the others are this client's own. Where the Swift
// reads the alarm for a device nobody saw approved, `unseen:<id>`, the web
// reads the design's own, `device:<id>` with its line `New device paired: ...`
// (5.5), and Face ID's alarm has no counterpart.
import { describe, expect, it } from "vitest";
import * as L from "../../../src/core/lines";
import { chainBroken, chainPruned, chainRewound, newDevice, stranger } from "../../../src/core/security/alarms";
import type { AlarmKind, DeviceAlarm } from "../../../src/core/security/alarms";
import type { AuditCheckpoint } from "../../../src/core/security/audit";
import { unacknowledged } from "../../../src/core/security/rosterWatch";
import type { Device } from "../../../src/core/wire/device";
import { T0 } from "../../support/keys";
import { A1, dev } from "../../support/security";

const LA = "America/Los_Angeles";

// The Swift files' own time, and the time of AuditTests.swift, the epoch.
const AT = "2026-11-07T22:20:05.311Z";
const EPOCH = "1970-01-01T00:00:00.000Z";

// The devices and the id of AuditContractTests.swift.
const OWN = "7c1e2b9a40d3";
const UNKNOWN = "aaaaaaaa-3c1d-4b8e-9a77-5d2c8e1f6b10";

// A device as the two Swift files build one: an iPad nobody gave a pairing
// time, its key in the Secure Enclave.
function native(id: string, state: string, name: string = "iPad"): Device {
  return dev(id, { name, platform: "ipados", key_storage: "secure-enclave", roster_guard: null, state, paired_at: null,
    approved_by: "device:" + OWN, sig_key_sha256: "" });
}

function bytes(text: string): number[] {
  return [...new TextEncoder().encode(text)];
}

describe("AuditTests.swift", () => {
  it("unseenDevices", () => {
    const one = (id: string, state: string): Device => dev(id, { name: id, platform: "ios", key_storage: "secure-enclave", state, paired_at: null, sig_key_sha256: "" });
    const roster = [one(OWN, "active"), one("111111111111", "active"), one("222222222222", "active"), one("333333333333", "pending"),
      one("444444444444", "revoked")];
    expect(unacknowledged(roster, new Set(["111111111111"]), OWN).map((d) => d.device_id)).toEqual(["222222222222"]);
  });

  it("alarmsByIdAndText", () => {
    const chain = chainBroken(906, EPOCH);
    expect([chain.id, chain.text]).toEqual(["chain:906", "The audit chain broke at record 906."]);
    // The stranger's line is John's own for a web device (J67), where the
    // Swift's reads `An answer ... that it did not send`.
    const answer = stranger(UNKNOWN, "iPhone", EPOCH);
    expect([answer.id, answer.text]).toEqual(["stranger:" + UNKNOWN, "An action was recorded in your iPhone's name that it did not take."]);
    // The Swift's `unseen:222222222222` and its line are the design's here
    // (5.5); a device with no pairing time is dated by the clock handed in.
    const paired = newDevice(dev("222222222222", { name: "iPad", platform: "ipados", key_storage: "secure-enclave", paired_at: null }), EPOCH, T0, LA);
    expect([paired.id, paired.text]).toEqual(["device:222222222222", "New device paired: iPad (ipados), 14:20"]);
  });
});

describe("AuditBaseTests.swift", () => {
  it("thePrunedAlarmsLineKeepsTheSeqsDigitsAndRoundTrips", () => {
    expect(L.auditPrunedPastCheckpoint(1_000_000)).toBe("The audit was pruned past this device's checkpoint at record 1000000.");
    const alarm = chainPruned(1_000_000, AT);
    expect([alarm.id, alarm.text]).toEqual(["chain:1000000", L.auditPrunedPastCheckpoint(1_000_000)]);
    // The store keeps a record by the structured clone, where the Swift's
    // keeps its JSON: the alarm comes back member for member by either.
    expect(structuredClone(alarm)).toStrictEqual(alarm);
    expect(JSON.parse(JSON.stringify(alarm))).toStrictEqual(alarm);
  });
});

describe("AuditContractTests.swift", () => {
  it("unseenDevicesAreActiveOnesNeitherKnownNorThisOneInTheRostersOrder", () => {
    const roster = [native("bbbbbbbbbbbb", "active", "Desk iPad"), native(OWN, "active", "iPhone"), native("aaaaaaaaaaaa", "active", "iPad mini"),
      native("cccccccccccc", "pending"), native("dddddddddddd", "revoked"), native("eeeeeeeeeeee", "suspended"), native("111111111111", "active")];
    expect(unacknowledged(roster, new Set(["111111111111", "999999999999"]), OWN)).toEqual([roster[0], roster[2]]);
    // This device is never among them, acknowledged or not; none in an empty
    // roster, or once every device is acknowledged.
    expect(unacknowledged([native(OWN, "active")], new Set(), OWN)).toEqual([]);
    expect(unacknowledged([], new Set(), OWN)).toEqual([]);
    expect(unacknowledged(roster, new Set(roster.map((d) => d.device_id)), OWN)).toEqual([]);
  });

  it("eachAlarmFieldByField", () => {
    const iPad = native("222222222222", "active", "Desk iPad");
    const alarms: [DeviceAlarm, string, AlarmKind, string, string | null][] = [
      [chainBroken(905, AT), "chain:905", "chainBroken", "The audit chain broke at record 905.", null],
      [stranger(UNKNOWN, "iPhone", AT), "stranger:" + UNKNOWN, "strangerAnswer", "An action was recorded in your iPhone's name that it did not take.", null],
      [newDevice(iPad, AT, T0, LA), "device:222222222222", "newDevice", "New device paired: Desk iPad (ipados), 14:20", "222222222222"],
    ];
    for (const [alarm, id, kind, text, deviceId] of alarms) {
      expect(alarm, id).toStrictEqual({ id, kind, text, raised_at: AT, acknowledged_at: null, device_id: deviceId, adopt: null });
    }
  });

  it("theLinesKeepNamesAndNumbersAsTheyStand", () => {
    // C0.4: a name is shown as received, never trimmed or normalized (here e
    // and U+0301, which NFC would compose).
    const name = "Cafe\u0301 ";
    expect(bytes(L.strangerAnswer(name)))
      .toEqual([...bytes("An action was recorded in your Cafe"), 0xCC, 0x81, 0x20, ...bytes("'s name that it did not take.")]);
    expect(bytes(stranger(UNKNOWN, name, AT).text)).toEqual(bytes(L.strangerAnswer(name)));
    // The Swift's line on a device nobody approved is the design's here (5.5).
    expect(bytes(newDevice(dev("222222222222", { name }), AT, T0, LA).text))
      .toEqual([...bytes("New device paired: Cafe"), 0xCC, 0x81, 0x20, ...bytes(" (web), 14:02")]);
    // A seq is plain digits, whatever the locale.
    expect(L.auditChainBroke(1_000_000)).toBe("The audit chain broke at record 1000000.");
    expect(chainBroken(1_000_000, AT).id).toBe("chain:1000000");
  });

  it("theStoredValuesKeepTheirRawValuesAndRoundTrip", () => {
    // A kind is kept as its own word, so that a rename cannot leave a stored
    // alarm, the record John acknowledged, unreadable.
    const acknowledged: DeviceAlarm = { ...newDevice(dev("bbbbbbbbbbbb"), AT, T0, LA), acknowledged_at: "2026-11-07T22:20:05.312Z" };
    expect([chainBroken(905, AT), chainPruned(905, AT), stranger(UNKNOWN, "iPhone", AT), newDevice(dev("bbbbbbbbbbbb"), AT, T0, LA), chainRewound(905, AT)]
      .map((alarm) => alarm.kind)).toEqual(["chainBroken", "chainBroken", "strangerAnswer", "newDevice", "chainRewound"]);
    for (const alarm of [chainBroken(905, AT), chainRewound(905, AT), acknowledged]) {
      expect(structuredClone(alarm), alarm.id).toStrictEqual(alarm);
      expect(JSON.parse(JSON.stringify(alarm)), alarm.id).toStrictEqual(alarm);
    }
    const checkpoint: AuditCheckpoint = { seq: 905, hash: A1.h2 };
    expect(structuredClone(checkpoint)).toStrictEqual(checkpoint);
    expect(JSON.parse(JSON.stringify(checkpoint))).toStrictEqual(checkpoint);
  });
});

describe("the alarms (S12.9; the design's 5.5)", () => {
  // A break and a prune share `chain:<seq>`, as the Swift has them. The
  // rewind's id is its own here (the mid-stream ruling M2; the port ledger):
  // it takes no acknowledgement and stands until a new pairing (J51), so a
  // kept break of the same record must not pass it over, nor it a later
  // break. Its line is the Swift's followed by the instruction.
  it("theBreakAndThePruneShareTheirIdAndTheRewindHasItsOwn", () => {
    expect(chainBroken(905, AT)).toStrictEqual({ id: "chain:905", kind: "chainBroken", text: "The audit chain broke at record 905.",
      raised_at: AT, acknowledged_at: null, device_id: null, adopt: null });
    expect(chainPruned(905, AT)).toStrictEqual({ id: "chain:905", kind: "chainBroken", text: "The audit was pruned past this device's checkpoint at record 905.",
      raised_at: AT, acknowledged_at: null, device_id: null, adopt: null });
    expect(chainRewound(905, AT)).toStrictEqual({ id: "rewind:905", kind: "chainRewound", text: "The audit ends before this device's checkpoint at record 905. Pair this browser again.", raised_at: AT, acknowledged_at: null, device_id: null, adopt: null });
    // A seq is plain digits in it too.
    expect(chainRewound(1_000_000, AT).id).toBe("rewind:1000000");
  });

  // John's J50 (W7's Task 47; C2.4): a break carries the record that his
  // Acknowledge makes the checkpoint, its seq and its hash as hera served
  // it, where the hash is in C4.5's one spelling. A prune shares the break's
  // kind and its id, and is told from it by this member alone.
  it("aBreakCarriesItsRecordToAdoptAndNoOtherAlarmDoes", () => {
    expect(chainBroken(905, AT, A1.h2).adopt).toEqual({ seq: 905, hash: A1.h2 });
    // No hash, a hash in another spelling, an empty one, and a record that is none: nothing to adopt.
    expect([chainBroken(905, AT).adopt, chainBroken(905, AT, "AB".repeat(32)).adopt, chainBroken(905, AT, "").adopt, chainBroken(0, AT, A1.h2).adopt]).toEqual([null, null, null, null]);
    expect([chainBroken(905, AT, A1.h2.slice(2)).adopt, chainBroken(905, AT, A1.h2 + "00").adopt, chainBroken(-1, AT, A1.h2).adopt, chainBroken(1.5, AT, A1.h2).adopt,
      chainBroken(2 ** 53, AT, A1.h2).adopt]).toEqual([null, null, null, null, null]);
    // Its id, its kind and its line are the break's whatever it carries.
    expect([chainBroken(905, AT, A1.h2).id, chainBroken(905, AT, A1.h2).kind, chainBroken(905, AT, A1.h2).text]).toEqual(["chain:905", "chainBroken", "The audit chain broke at record 905."]);
    expect([chainPruned(905, AT).adopt, chainRewound(905, AT).adopt, stranger(UNKNOWN, "iPhone", AT).adopt, newDevice(dev("bbbbbbbbbbbb"), AT, T0, LA).adopt]).toEqual([null, null, null, null]);
    // The store keeps it with the alarm, member for member.
    expect(structuredClone(chainBroken(905, AT, A1.h2))).toStrictEqual(chainBroken(905, AT, A1.h2));
  });

  it("aNewDevicesAlarmNamesItByTheDesignsLine", () => {      // 5.5
    expect(newDevice(dev("bbbbbbbbbbbb"), "2026-11-07T22:20:05.000Z", T0, LA)).toEqual({ id: "device:bbbbbbbbbbbb", kind: "newDevice",
      text: "New device paired: Mac Chrome (web), 14:02", raised_at: "2026-11-07T22:20:05.000Z", acknowledged_at: null, device_id: "bbbbbbbbbbbb", adopt: null });
    expect(newDevice(dev("bbbbbbbbbbbb", { paired_at: "2026-11-06T22:02:00.000Z" }), "2026-11-07T22:20:05.000Z", T0, LA).text)
      .toBe("New device paired: Mac Chrome (web), 6 Nov 14:02");
  });

  it("aNewDevicesAlarmIsDatedInTheZoneHandedIn", () => {
    // 22:02Z on 7 November is the 8th in Tokyo, where T0 is 07:20 on the 8th too.
    expect(newDevice(dev("bbbbbbbbbbbb"), AT, T0, "Asia/Tokyo").text).toBe("New device paired: Mac Chrome (web), 07:02");
    // A device that carries no pairing time is dated by the clock handed in.
    expect(newDevice(dev("bbbbbbbbbbbb", { paired_at: null }), AT, T0, LA).text).toBe("New device paired: Mac Chrome (web), 14:20");
  });
});

describe("the roster watch (the design's 5.5)", () => {
  it("aDeviceThatWasPendingRaisesItWhenItTurnsActive", () => {
    const acknowledged = new Set(["aaaaaaaaaaaa"]);
    expect(unacknowledged([dev("aaaaaaaaaaaa"), dev("bbbbbbbbbbbb", { state: "pending" })], acknowledged, "aaaaaaaaaaaa")).toEqual([]);
    expect(unacknowledged([dev("aaaaaaaaaaaa"), dev("bbbbbbbbbbbb")], acknowledged, "aaaaaaaaaaaa").map((d) => d.device_id)).toEqual(["bbbbbbbbbbbb"]);
    expect(unacknowledged([dev("bbbbbbbbbbbb", { state: "revoked" })], acknowledged, "aaaaaaaaaaaa")).toEqual([]);
  });
});
