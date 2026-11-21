// When a session's and a steward's detail is read (C3.7), and what a reply
// with nothing read leaves of the detail held. FleetDetailPace of
// Side/FleetDetails.swift has no test file of its own in the Swift package,
// where the model's tests hold it through the model; so every case here is
// the plan's own. The model's cases, each under its Swift name, are in
// fleetDetails.test.ts.
//
// A moment is a number of milliseconds on the device's clock, handed in: the
// pace reads no clock. A detail is named by its shownKey, `session:<id>` or
// `steward:<name>`, and a waiting digest by its steward's name.
import { describe, expect, it } from "vitest";
import { DETAIL_AGAIN_MS, DETAIL_EARLY_MOST, DETAIL_EARLY_MS, DIGEST_AGAIN_MS, FleetDetailPace, keeping, lastResponseNotRead, showsNoLastResponse }
  from "../../../src/core/side/detailPace";
import { shownKey } from "../../../src/core/side/shown";
import { decodeSessionDetail } from "../../../src/core/wire/fleet";
import type { SessionDetail } from "../../../src/core/wire/fleet";
import { AT, IDS, detailBody } from "../../support/fleetSamples";
import { T0 } from "../../support/keys";

// The detail of `ares-pipeline` as hera serves it at the samples' `at`: its last response read.
function read(): SessionDetail {
  return decodeSessionDetail(detailBody(IDS.ares));
}

describe("the plan's own cases", () => {
  it("aDetailIsDueWhenShownEveryThirtySecondsAndEarlyThreeTimes", () => {
    const pace = new FleetDetailPace(), key = "session:" + IDS.ares;
    expect(pace.isDue(key, T0)).toBe(true);
    expect(pace.begin(key, T0)).toBe(true);
    expect([pace.begin(key, T0 + 1), pace.isOnItsWay(key)]).toEqual([false, true]);    // one read of a detail at a time
    pace.end(key);
    expect([pace.isDue(key, T0 + 29_999), pace.isDue(key, T0 + 30_000)]).toEqual([false, true]);
    pace.notRead(key, T0 + 1_000);
    expect([pace.isDue(key, T0 + 5_999, true), pace.isDue(key, T0 + 6_000, true), pace.isDue(key, T0 + 6_000, false)]).toEqual([false, true, false]);
    for (const at of [6_000, 12_000, 18_000]) { pace.begin(key, T0 + at); pace.end(key); pace.notRead(key, T0 + at + 500); }
    expect(pace.isDue(key, T0 + 24_000, true)).toBe(false);                             // three early reads were this showing's
    pace.hidden(key); pace.notRead(key, T0 + 24_000);
    expect(pace.isDue(key, T0 + 29_000, true)).toBe(true);                              // a new showing has its own
  });

  it("aRefusedReadsWaitHoldsItAndMakesItDueWhenItEnds", () => {
    const pace = new FleetDetailPace(), key = "steward:nix-steward";
    pace.begin(key, T0); pace.end(key);
    pace.rateLimited(key, 7_000, T0 + 100, true);
    expect([pace.begin(key, T0 + 7_099), pace.isDue(key, T0 + 7_100)]).toEqual([false, true]);
    const other = new FleetDetailPace();
    other.begin(key, T0); other.end(key);
    other.rateLimited(key, 7_000, T0 + 100, false);                                     // the digest's ask was refused, not the detail's own read
    expect([other.begin(key, T0 + 7_099), other.isDue(key, T0 + 7_100)]).toEqual([false, false]);
    expect(other.isDue(key, T0 + 30_000)).toBe(true);
  });

  it("aDigestsWaitIsGivenOnce", () => {
    const pace = new FleetDetailPace();
    pace.digestWaits("nix-steward", 7_000, T0);
    expect([pace.digestsDue(T0 + 6_999), pace.digestsDue(T0 + 7_000), pace.digestsDue(T0 + 8_000)]).toEqual([[], ["nix-steward"], []]);
  });

  // The numbers are C3.7's: a detail every 30 s, 5 s after a reply with
  // nothing read, three such reads in a showing; and a digest's ask 30 s
  // after a 429 that names no wait.
  it("theNumbersAreTheContracts", () => {
    expect([DETAIL_AGAIN_MS, DETAIL_EARLY_MS, DETAIL_EARLY_MOST, DIGEST_AGAIN_MS]).toEqual([30_000, 5_000, 3, 30_000]);
  });

  // The keys are the shown screens' own, so a session and a steward of one
  // name are two details, each with its own read, its own wait and its own
  // early reads.
  it("eachDetailHasItsOwnPace", () => {
    const pace = new FleetDetailPace();
    const session = shownKey({ type: "session", id: IDS.ares }), steward = shownKey({ type: "steward", name: "nix-steward" });
    expect([pace.begin(session, T0), pace.begin(steward, T0), pace.isOnItsWay(session), pace.isOnItsWay(steward)]).toEqual([true, true, true, true]);
    pace.end(session);
    pace.rateLimited(session, 40_000, T0, true);
    expect([pace.isOnItsWay(session), pace.isOnItsWay(steward), pace.begin(session, T0 + 1_000)]).toEqual([false, true, false]);
    pace.end(steward);
    expect([pace.begin(steward, T0 + 1_000), pace.isDue(steward, T0 + 2_000)]).toEqual([true, false]);
  });

  // A device clock set back stops nothing: a moment before the last read's
  // start, before a reply with nothing read, or before a 429, counts as
  // every one of those times passed.
  it("aClockSetBackStopsNoReadAndEndsEveryWait", () => {
    const pace = new FleetDetailPace(), key = "session:" + IDS.ares;
    pace.begin(key, T0); pace.end(key);
    expect([pace.isDue(key, T0 + 1), pace.isDue(key, T0 - 1)]).toEqual([false, true]);
    pace.rateLimited(key, 40_000, T0, false);
    expect([pace.begin(key, T0 + 39_999), pace.begin(key, T0 - 600_000)]).toEqual([false, true]);
    pace.end(key); pace.notRead(key, T0 - 590_000);                                     // its reply came 10 s on, with nothing read
    expect([pace.isDue(key, T0 - 586_000, true), pace.isDue(key, T0 - 585_000, true), pace.isDue(key, T0 - 591_000, true)]).toEqual([false, true, true]);
    pace.digestWaits("nix-steward", 40_000, T0);
    expect(pace.digestsDue(T0 - 1)).toEqual(["nix-steward"]);
  });

  // A read that begins at its 30 s is no early one, whatever the reply before
  // it lacked: it uses up none of its showing's three.
  it("aReadAtItsThirtySecondsIsNoEarlyOne", () => {
    const pace = new FleetDetailPace(), key = "session:" + IDS.ares;
    let at = T0;
    pace.begin(key, at); pace.end(key); pace.notRead(key, at);
    for (let n = 0; n < 4; n += 1) {                                                    // four reads, each at its 30 s
      at += DETAIL_AGAIN_MS;
      expect(pace.begin(key, at), String(n)).toBe(true);
      pace.end(key); pace.notRead(key, at);
    }
    const early: boolean[] = [];
    for (let n = 0; n < 4; n += 1) {                                                    // then early: three are this showing's, a fourth is none
      at += DETAIL_EARLY_MS;
      early.push(pace.isDue(key, at, true));
      pace.begin(key, at); pace.end(key); pace.notRead(key, at);
    }
    expect(early).toEqual([true, true, true, false]);
  });

  // Whoever asks for it, a read that begins within the 30 s of a reply with
  // nothing read is one of its showing's early reads; and a read that begins
  // takes away the reply before it, so that only a reply that lacks its last
  // response again makes the detail due early.
  it("aReadBegunAfterAReplyWithNothingReadCountsAsEarlyWhoeverAskedForIt", () => {
    const pace = new FleetDetailPace(), key = "session:" + IDS.ares;
    pace.begin(key, T0); pace.end(key); pace.notRead(key, T0);
    for (const at of [1_000, 2_000, 3_000]) { expect(pace.begin(key, T0 + at)).toBe(true); pace.end(key); pace.notRead(key, T0 + at); }
    expect(pace.isDue(key, T0 + 8_000, true)).toBe(false);                              // its three were made, by a view that opened or a row that changed
    const other = new FleetDetailPace();
    other.begin(key, T0); other.end(key); other.notRead(key, T0);
    other.begin(key, T0 + 5_000); other.end(key);                                       // this reply read the last response
    expect([other.isDue(key, T0 + 10_000, true), other.isDue(key, T0 + 35_000, true)]).toEqual([false, true]);
  });

  // A purge: every read's time, every wait, a digest's too, every changed row
  // and every reply with nothing read are forgotten. The reads on their way
  // stay on their way, and the early reads each showing has made stay
  // counted, since a purge begins no new showing.
  it("aResetForgetsTheTimesAndTheWaitsAndKeepsTheReadsOnTheirWayAndTheEarlyReads", () => {
    const pace = new FleetDetailPace(), key = "session:" + IDS.ares, steward = "steward:nix-steward";
    pace.begin(key, T0); pace.end(key); pace.notRead(key, T0);
    for (const at of [5_000, 10_000, 15_000]) { pace.begin(key, T0 + at); pace.end(key); pace.notRead(key, T0 + at); }
    pace.begin(steward, T0 + 15_000); pace.end(steward);
    pace.rateLimited(steward, 40_000, T0 + 16_000, true);
    pace.digestWaits("nix-steward", 40_000, T0 + 16_000);
    pace.begin(key, T0 + 16_000);                                                       // a read on its way at the purge
    pace.rowChanged(key);
    pace.reset();
    expect([pace.isOnItsWay(key), pace.begin(key, T0 + 17_000), pace.isDue(key, T0 + 17_000), pace.isDue(steward, T0 + 17_000)]).toEqual([true, false, true, true]);
    expect([pace.end(key), pace.begin(steward, T0 + 17_000), pace.digestsDue(T0 + 60_000)]).toEqual([false, true, []]);
    expect(pace.isDue(key, T0 + 17_000)).toBe(true);                                    // the read the purge dropped left no time behind it
    pace.begin(key, T0 + 17_000); pace.end(key); pace.notRead(key, T0 + 17_000);
    expect(pace.isDue(key, T0 + 22_000, true)).toBe(false);                             // the showing's three early reads were made before the purge
    pace.hidden(key); pace.notRead(key, T0 + 17_000);
    expect(pace.isDue(key, T0 + 22_000, true)).toBe(true);
  });

  // A row changed while its detail's read was on its way: the read's end says
  // so, once.
  it("aRowChangedWhileItsReadWasOnItsWayIsToldOnceWhenTheReadEnds", () => {
    const pace = new FleetDetailPace(), key = "session:" + IDS.ares;
    pace.begin(key, T0);
    expect(pace.end(key)).toBe(false);
    pace.begin(key, T0 + 1_000); pace.rowChanged(key);
    expect([pace.end(key), pace.isOnItsWay(key)]).toEqual([true, false]);
    pace.begin(key, T0 + 2_000);
    expect(pace.end(key)).toBe(false);
  });

  // A digest's later wait leaves a detail whose own read was the one refused
  // as due as it was, by hera's newer wait; and a read that begins takes the
  // wait away.
  it("aDigestsLaterWaitLeavesADetailWhoseOwnReadWasRefusedDueWhenItEnds", () => {
    const pace = new FleetDetailPace(), key = "steward:nix-steward";
    pace.begin(key, T0); pace.end(key);
    pace.rateLimited(key, 40_000, T0, true);
    pace.rateLimited(key, 10_000, T0 + 5_000, false);
    expect([pace.isDue(key, T0 + 6_000), pace.begin(key, T0 + 14_999), pace.begin(key, T0 + 15_000)]).toEqual([true, false, true]);
    pace.end(key);
    expect([pace.isDue(key, T0 + 16_000), pace.begin(key, T0 + 16_000)]).toEqual([false, true]);
  });

  // Each waiting digest is named once, the names sorted, and a newer wait of
  // one steward takes the older one's place.
  it("theDigestsDueAreNamedOnceEachAndSorted", () => {
    const pace = new FleetDetailPace();
    pace.digestWaits("nix-steward", 7_000, T0);
    pace.digestWaits("ares-steward", 7_000, T0);
    pace.digestWaits("quiet-steward", 9_000, T0);
    pace.digestWaits("nix-steward", 5_000, T0 + 4_000);
    expect(pace.digestsDue(T0 + 7_000)).toEqual(["ares-steward"]);
    expect(pace.digestsDue(T0 + 9_000)).toEqual(["nix-steward", "quiet-steward"]);
    expect(pace.digestsDue(T0 + 60_000)).toEqual([]);
  });

  // hera has not read a session whose reply has neither a last response nor
  // the time of a read; one it read that has none has that time, and of that
  // one alone the detail says so.
  it("aSessionNotReadIsNotOneThatHasNoLastResponse", () => {
    const held = read(), never: SessionDetail = { ...held, said: null, said_at: null, last_response: null, as_of: null };
    const empty: SessionDetail = { ...never, as_of: AT };
    expect([lastResponseNotRead(held), showsNoLastResponse(held)]).toEqual([false, false]);
    expect([lastResponseNotRead(never), showsNoLastResponse(never)]).toEqual([true, false]);
    expect([lastResponseNotRead(empty), showsNoLastResponse(empty)]).toEqual([false, true]);
  });

  // A reply with nothing read takes away no last response already held: the
  // response, its said line and the time of its read stay, under the row, the
  // doing line and the `at` the reply brought. Any other reply is kept as it
  // came, and so is one with nothing read over a detail that held none.
  it("aReplyWithNothingReadKeepsWhatWasReadBeforeIt", () => {
    const held = read(), later = "2026-11-07T22:20:35.000Z";
    const reply: SessionDetail = { session: { ...held.session, title: "ares-pipeline-2" }, said: null, said_at: null, doing: "agent: Explore", last_response: null, as_of: null,
      at: later };
    expect(keeping(reply, held)).toEqual({ session: reply.session, said: held.said, said_at: held.said_at, doing: "agent: Explore", last_response: held.last_response,
      as_of: held.as_of, at: later });
    expect([keeping(reply, null), keeping(reply, reply)]).toEqual([reply, reply]);
    const empty: SessionDetail = { ...reply, as_of: later };                            // hera read it: it has none now
    expect([keeping(empty, held), keeping(held, reply)]).toEqual([empty, held]);
    expect(held.last_response).not.toBeNull();
  });
});
