// The whole reads of items as one session makes them (src/core/app/itemReads.ts;
// the coordinator's rulings R1 and R2 of 2026-11-20 on a device's 30 reads
// of an item a minute): a read on its way is shared, a copy that landed is
// given again until something says that the item changed, and a read that
// hera refused for its rate is asked once more after hera's own wait. Plain
// code over a read that the test answers by hand, and a wait that the test
// ends by hand: no session, and no clock but the test's.
import { describe, expect, it } from "vitest";
import { ItemReads, LANDED_KEPT, RETRY_WAIT_MOST_S, onceMoreAfterHerasWait, writeTarget } from "../../../src/core/app/itemReads";
import { GatewayError } from "../../../src/core/net/client";
import { decodeItem } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { settle } from "../../support/clock";
import { fixture } from "../../support/node";

const POLL = "qna:2b3b5c56de32", OTHER = "qna:c1c2c3c4c5c6";

// The sample poll under the id `id` at `rev`, with the keys of `over` in place of its own.
function poll(id: string, rev: number, over: Partial<Item> = {}): Item {
  return { ...decodeItem(parseJson(fixture("c17-poll"))), id, rev, ...over };
}

// A read that the test answers by hand: each call waits until `land` or `fail` ends the oldest one still out.
function hand(): { read: (id: string) => Promise<Item>; asked: string[]; land: (item: Item) => void; fail: (error: unknown) => void } {
  const asked: string[] = [];
  const out: { came: (item: Item) => void; failed: (error: unknown) => void }[] = [];
  return {
    asked,
    read: (id) => new Promise((came, failed) => {
      asked.push(id);
      out.push({ came, failed });
    }),
    land: (item) => out.shift()?.came(item),
    fail: (error) => out.shift()?.failed(error),
  };
}

// The reads over `h`, every copy kept unless `mayKeep` says otherwise.
function reads(h: ReturnType<typeof hand>, mayKeep: (item: Item) => boolean = () => true): ItemReads {
  return new ItemReads({ read: h.read, mayKeep });
}

// hera's refusal of a read for its rate, with the wait it asks: null for none.
function rateLimited(waitS: number | null): GatewayError {
  const reason = "Too many requests: wait " + String(waitS ?? 0) + " s.";
  return new GatewayError("refused", 429, { error: { code: "rate_limited", reason, args: null, retry_after_s: waitS }, winner: null, receipt: null });
}

describe("ruling R1: one read serves every asker", () => {
  it("aReadOnItsWayIsSharedByEveryAskerUnderTheSameWord", async () => {
    const h = hand(), r = reads(h);
    const first = r.whole(POLL, "0|0"), second = r.whole(POLL, "0|0");
    expect(h.asked, "the second asker joins the read that is out").toEqual([POLL]);
    const copy = poll(POLL, 3);
    h.land(copy);
    expect([await first, await second]).toEqual([copy, copy]);
    expect(h.asked).toEqual([POLL]);
  });

  it("anAskerUnderAnotherWordReadsForItself", async () => {
    const h = hand(), r = reads(h, () => false);
    // The word an asker reads under is what it will judge the answer by: the text cache's epoch and the item's marks.
    const before = r.whole(POLL, "0|0"), after = r.whole(POLL, "1|0");
    expect(h.asked, "a read begun before a purge is not the read of an asker that came after it").toEqual([POLL, POLL]);
    h.land(poll(POLL, 3));
    h.land(poll(POLL, 4));
    expect([(await before).rev, (await after).rev]).toEqual([3, 4]);
    // The newer read is the one a later asker under its word joins.
    const third = r.whole(POLL, "1|0"), joined = r.whole(POLL, "1|0");
    expect(h.asked).toHaveLength(3);
    h.land(poll(POLL, 5));
    expect([(await third).rev, (await joined).rev]).toEqual([5, 5]);
  });

  it("aCopyThatLandedIsGivenAgainWithNoRead", async () => {
    const h = hand(), r = reads(h);
    const first = r.whole(POLL, "0|0");
    const copy = poll(POLL, 3);
    h.land(copy);
    await first;
    // Another asker of the same opening, under whatever word: the item's screen made anew, the question pinned over the chat.
    expect(await r.whole(POLL, "0|0")).toBe(copy);
    expect(await r.whole(POLL, "7|0")).toBe(copy);
    expect(h.asked, "nothing has said that the item changed").toEqual([POLL]);
    // Another item is read for itself.
    const other = r.whole(OTHER, "0|0");
    h.land(poll(OTHER, 1));
    await other;
    expect(h.asked).toEqual([POLL, OTHER]);
  });

  it("aSnapshotAboveTheCopyEndsItAndOneAtItsRevDoesNot", async () => {
    const h = hand(), r = reads(h);
    const first = r.whole(POLL, "0|0");
    h.land(poll(POLL, 3));
    await first;
    // The stream's event for the item at the copy's own rev, or below it, says nothing new.
    r.heard(POLL, 3);
    r.heard(POLL, 2);
    r.heard(OTHER, 9);
    await r.whole(POLL, "0|0");
    expect(h.asked).toEqual([POLL]);
    // hera holds a later version: the copy is no longer the item as hera holds it.
    r.heard(POLL, 4);
    const again = r.whole(POLL, "0|0");
    expect(h.asked).toEqual([POLL, POLL]);
    h.land(poll(POLL, 4));
    expect((await again).rev).toBe(4);
  });

  it("aChangeNoRevTellsOfEndsTheCopyAndSpoilsTheReadOnItsWay", async () => {
    const h = hand(), r = reads(h);
    const first = r.whole(POLL, "0|0");
    h.land(poll(POLL, 3));
    await first;
    // A mark of the session's, hera's 409 `item_changed`, a write of this device to the item.
    r.changed(POLL);
    const second = r.whole(POLL, "0|0");
    expect(h.asked).toEqual([POLL, POLL]);
    // While that read is out the item changes again: what it brings is its asker's, and no one else's.
    r.changed(POLL);
    const third = r.whole(POLL, "0|0");
    expect(h.asked, "the read begun before the change is not joined after it").toEqual([POLL, POLL, POLL]);
    h.land(poll(POLL, 3));
    expect((await second).rev).toBe(3);
    const fourth = r.whole(POLL, "0|0");
    expect(h.asked, "the read begun before the change left no copy; the one begun after it is joined").toEqual([POLL, POLL, POLL]);
    h.land(poll(POLL, 4));
    expect([(await third).rev, (await fourth).rev]).toEqual([4, 4]);
    await r.whole(POLL, "0|0");
    expect(h.asked).toHaveLength(3);
  });

  it("aSnapshotHeardWhileTheReadIsOutKeepsAnOlderCopyFromLanding", async () => {
    const h = hand(), r = reads(h);
    const first = r.whole(POLL, "0|0");
    r.heard(POLL, 5);
    // The read began before hera's rev 5 and brings rev 4: its asker has it, and it is kept for no one.
    h.land(poll(POLL, 4));
    expect((await first).rev).toBe(4);
    const second = r.whole(POLL, "0|0");
    expect(h.asked).toEqual([POLL, POLL]);
    r.heard(POLL, 5);
    h.land(poll(POLL, 5));
    await second;
    await r.whole(POLL, "0|0");
    expect(h.asked, "a read that brings the rev the stream told of is kept").toEqual([POLL, POLL]);
  });

  // The review of the mend, F2: an asker that comes after the stream told of the item is not given a read begun before that word.
  it("anAskerThatComesAfterASnapshotWasHeardReadsForItself", async () => {
    const h = hand(), r = reads(h);
    const first = r.whole(POLL, "0|0");
    r.heard(POLL, 5);
    const second = r.whole(POLL, "0|0");
    expect(h.asked, "the read begun before hera's rev 5 is joined no more").toEqual([POLL, POLL]);
    h.land(poll(POLL, 4));
    h.land(poll(POLL, 5));
    expect([(await first).rev, (await second).rev], "the asker it had is served by it; the later asker by its own").toEqual([4, 5]);
    // The read that brought the rev the stream told of left its copy.
    expect((await r.whole(POLL, "0|0")).rev).toBe(5);
    expect(h.asked).toHaveLength(2);
  });

  it("forgetEndsEveryCopyAndSpoilsEveryRead", async () => {
    const h = hand(), r = reads(h);
    const first = r.whole(POLL, "0|0");
    h.land(poll(POLL, 3));
    await first;
    const out = r.whole(OTHER, "0|0");
    // A resync, hera heard anew, a purge, the page hidden: nothing read before is the item as hera holds it for sure.
    r.forget();
    const poll2 = r.whole(POLL, "0|0"), other2 = r.whole(OTHER, "0|0");
    expect(h.asked, "the copy went, and the read that was out is not joined").toEqual([POLL, OTHER, POLL, OTHER]);
    h.land(poll(OTHER, 1));
    await out;
    h.land(poll(POLL, 3));
    h.land(poll(OTHER, 1));
    await Promise.all([poll2, other2]);
    // The read that was out at the forgetting left no copy; the two begun after it did.
    await r.whole(POLL, "0|0");
    await r.whole(OTHER, "0|0");
    expect(h.asked).toHaveLength(4);
  });

  it("whatMayNotBeKeptIsReadForEachAskerAfterItLanded", async () => {
    const h = hand(), r = reads(h, (item) => !item.positron);
    // A Positron item's text lives in the text cache alone (C1.6): no copy of it is kept here.
    const first = r.whole(POLL, "0|0"), joined = r.whole(POLL, "0|0");
    h.land(poll(POLL, 3, { positron: true }));
    expect([(await first).rev, (await joined).rev], "a read on its way is shared all the same").toEqual([3, 3]);
    const second = r.whole(POLL, "0|0");
    expect(h.asked).toEqual([POLL, POLL]);
    h.land(poll(POLL, 3, { positron: true }));
    await second;
  });

  it("aReadThatFailsFailsForEveryAskerOfItAndKeepsNothing", async () => {
    const h = hand(), r = reads(h);
    const first = r.whole(POLL, "0|0"), second = r.whole(POLL, "0|0");
    const fault = new GatewayError("transport");
    h.fail(fault);
    await expect(first).rejects.toBe(fault);
    await expect(second).rejects.toBe(fault);
    const third = r.whole(POLL, "0|0");
    expect(h.asked, "the next asker reads anew").toEqual([POLL, POLL]);
    h.land(poll(POLL, 3));
    expect((await third).rev).toBe(3);
  });

  it("theOldestCopiesGoPastTheMostKept", async () => {
    const h = hand(), r = reads(h);
    const ids = Array.from({ length: LANDED_KEPT + 1 }, (_, n) => "qna:" + String(n).padStart(12, "0"));
    for (const id of ids) {
      const read = r.whole(id, "0|0");
      h.land(poll(id, 1));
      await read;
    }
    expect(h.asked).toHaveLength(LANDED_KEPT + 1);
    // The newest are held; the first one read went to make room.
    await r.whole(ids[LANDED_KEPT] ?? "", "0|0");
    await r.whole(ids[1] ?? "", "0|0");
    expect(h.asked).toHaveLength(LANDED_KEPT + 1);
    const first = r.whole(ids[0] ?? "", "0|0");
    expect(h.asked).toHaveLength(LANDED_KEPT + 2);
    h.land(poll(ids[0] ?? "", 1));
    await first;
  });

  it("aWriteIsToTheItemItsPathNames", () => {
    const call = (method: "GET" | "POST" | "PUT" | "DELETE", path: string): string | null => writeTarget({ method, path });
    expect(call("POST", "/v1/items/" + POLL + "/answer")).toBe(POLL);
    expect(call("POST", "/v1/items/" + POLL + "/chat")).toBe(POLL);
    expect(call("POST", "/v1/chats/chat:de0e0003-1794100000/messages")).toBe("chat:de0e0003-1794100000");
    expect(call("POST", "/v1/chats/chat:de0e0003-1794100000/messages/6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b/resend")).toBe("chat:de0e0003-1794100000");
    // A read is no write; and a call that names no one item names none here.
    expect(call("GET", "/v1/items/" + POLL)).toBeNull();
    expect(call("GET", "/v1/chats/chat:de0e0003-1794100000/messages")).toBeNull();
    expect(call("POST", "/v1/items/read")).toBeNull();
    expect(call("POST", "/v1/chats")).toBeNull();
    expect(call("POST", "/v1/presence")).toBeNull();
    expect(call("DELETE", "/v1/holds/6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b")).toBeNull();
  });
});

describe("ruling R2: a read refused for its rate is asked once more", () => {
  // A wait that the test ends by hand, and what was asked of it.
  function waiting(): { wait: (ms: number) => Promise<void>; asked: number[]; over: () => void } {
    const asked: number[] = [];
    let go: (() => void) | null = null;
    return {
      asked,
      wait: (ms) => new Promise((resolve) => {
        asked.push(ms);
        go = resolve;
      }),
      over: () => go?.(),
    };
  }

  it("theReadIsAskedAgainOnceHerasWaitIsOver", async () => {
    const h = hand(), w = waiting();
    let came: Item | null = null;
    void onceMoreAfterHerasWait(() => h.read(POLL), w.wait).then((item) => {
      came = item;
    });
    h.fail(rateLimited(2));
    await settle();
    expect([h.asked, w.asked, came], "hera's own two seconds, and nothing asked meanwhile").toEqual([[POLL], [2_000], null]);
    w.over();
    await settle();
    expect(h.asked).toEqual([POLL, POLL]);
    h.land(poll(POLL, 3));
    await settle();
    expect(came).toMatchObject({ id: POLL, rev: 3 });
  });

  it("aSecondRefusalIsTheReadsOwnAndNoThirdIsAsked", async () => {
    const h = hand(), w = waiting();
    const read = onceMoreAfterHerasWait(() => h.read(POLL), w.wait);
    h.fail(rateLimited(1));
    await settle();
    w.over();
    await settle();
    const second = rateLimited(2);
    h.fail(second);
    await expect(read).rejects.toBe(second);
    expect([h.asked, w.asked], "one wait, and one read after it").toEqual([[POLL, POLL], [1_000]]);
  });

  it("aWaitPastAFewSecondsIsNotWaitedOut", async () => {
    const h = hand(), w = waiting();
    const read = onceMoreAfterHerasWait(() => h.read(POLL), w.wait);
    const long = rateLimited(RETRY_WAIT_MOST_S + 1);
    h.fail(long);
    await expect(read).rejects.toBe(long);
    expect([h.asked, w.asked]).toEqual([[POLL], []]);
    // The most that is waited out is waited out.
    const most = onceMoreAfterHerasWait(() => h.read(POLL), w.wait);
    h.fail(rateLimited(RETRY_WAIT_MOST_S));
    await settle();
    expect(w.asked).toEqual([RETRY_WAIT_MOST_S * 1_000]);
    w.over();
    await settle();
    h.land(poll(POLL, 3));
    expect((await most).rev).toBe(3);
  });

  it("noOtherFailureIsAskedAgain", async () => {
    const h = hand(), w = waiting();
    const faults: unknown[] = [
      rateLimited(null),                                                              // a 429 that names no wait, as `device_rate`
      new GatewayError("refused", 404, { error: { code: "not_found", reason: "No such item.", args: null, retry_after_s: null }, winner: null, receipt: null }),
      new GatewayError("refused", 403, { error: { code: "device_revoked", reason: "This device was revoked.", args: null, retry_after_s: 2 }, winner: null, receipt: null }),
      new GatewayError("transport"),
      new Error("another item's answer"),
    ];
    for (const fault of faults) {
      const read = onceMoreAfterHerasWait(() => h.read(POLL), w.wait);
      h.fail(fault);
      await expect(read).rejects.toBe(fault);
    }
    expect([h.asked.length, w.asked]).toEqual([faults.length, []]);
  });
});
