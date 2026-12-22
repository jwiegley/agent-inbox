// A push in the service worker (the design, 10.2, "In the service worker";
// D8; W5's Review Focus 4): the card of a push, the cards it takes away, the
// badge, and a click on the card. Every push shows a card, and a payload that
// failed its check gives the card nothing: such a push shows fixed words and
// opens the stream. A click opens one of two paths of the worker's own origin
// and nothing else.
import { describe, expect, it } from "vitest";
import { isOpenPath } from "../../src/core/pushPayload";
import { cardOf, FALLBACK_BODY, FALLBACK_TAG, FALLBACK_TITLE, onClick, onPush } from "../../src/sw/push";
import type { Card, PushDeps, Shown, WindowLike } from "../../src/sw/push";

const O = "https://inbox.vulcan.lan";
const GOOD = { v: 1, kind: "item", tag: "0123456789abcdef", title: "mail-dev", body: "Ship it?", level: "active", path: "/item/0123456789abcdef", badge: 3,
  at: "2026-11-07T22:20:10.000Z" };
const text = (o: object) => JSON.stringify(o);

// What a push did, in the order it did it: each card shown, each count set, each clearing.
function pushed(o: { setBadge?: PushDeps["setBadge"]; clearBadge?: PushDeps["clearBadge"]; show?: PushDeps["show"] } = {}): { deps: PushDeps; did: unknown[][] } {
  const did: unknown[][] = [];
  const deps: PushDeps = {
    show: o.show ?? (async (title, options) => void did.push(["show", title, options])),
    setBadge: o.setBadge === undefined ? async (count) => void did.push(["set", count]) : o.setBadge,
    clearBadge: o.clearBadge === undefined ? async () => void did.push(["clear"]) : o.clearBadge,
  };
  return { deps, did };
}

// A window of a browser as a click reads it, with what it was told and whether it was focused written to `did` under its name.
function windowOf(name: string, url: string, state: { focused?: boolean; visible?: boolean; focus?: () => Promise<unknown> }, did: unknown[][]): WindowLike {
  return { url, focused: state.focused ?? false, visible: state.visible ?? false, post: (message) => void did.push([name, "post", message]),
    focus: state.focus ?? (async () => void did.push([name, "focus"])) };
}

describe("a push in the service worker (10.2)", () => {
  it("theCardIsThePayloadsAndNothingMore", () => {
    expect(cardOf(text(GOOD))).toEqual({ title: "mail-dev", options: { body: "Ship it?", tag: "0123456789abcdef", silent: false, requireInteraction: false,
      data: { path: "/item/0123456789abcdef" } }, badge: 3 });
    expect(cardOf(text({ ...GOOD, level: "passive" })).options.silent).toBe(true);
    expect(cardOf(text({ ...GOOD, level: "time-sensitive" })).options.requireInteraction).toBe(true);
    expect(cardOf(text({ ...GOOD, title: "", body: "Positron item" })).title).toBe("Agent inbox");
    // A level sets its own flag and not the other's; a Positron item's card keeps its body, its tag and its path.
    expect(cardOf(text({ ...GOOD, level: "passive" })).options.requireInteraction).toBe(false);
    expect(cardOf(text({ ...GOOD, level: "time-sensitive" })).options.silent).toBe(false);
    expect(cardOf(text({ ...GOOD, title: "", body: "Positron item" }))).toEqual({ title: "Agent inbox", options: { body: "Positron item", tag: "0123456789abcdef", silent: false,
      requireInteraction: false, data: { path: "/item/0123456789abcdef" } }, badge: 3 });
    // The summary and a test open the stream, and a tenth key of a payload is no part of its card.
    expect(cardOf(text({ ...GOOD, kind: "summary", title: "Agent inbox", body: "2 blocking items", path: "/stream", badge: 0, extra: "x", icon: "https://evil.example/i.png" })))
      .toEqual({ title: "Agent inbox", options: { body: "2 blocking items", tag: "0123456789abcdef", silent: false, requireInteraction: false, data: { path: "/stream" } }, badge: 0 });
  });

  it("anUnreadablePushStillShowsACardThatOpensTheStream", async () => {
    const fixed = { title: "Agent inbox", options: { body: "Open it in the app to read it whole.", tag: "inbox-unread", silent: false, requireInteraction: false,
      data: { path: "/stream" } }, badge: null };
    for (const bad of [null, "", "not json", text({ ...GOOD, path: "https://evil.example/login", title: "Sign in again" }), text({ ...GOOD, tag: "x" })])
      expect(cardOf(bad)).toEqual(fixed);
    const shown: unknown[] = []; let badges = 0;
    await onPush("garbage", { show: async (title, options) => void shown.push([title, options]), setBadge: async () => void badges++, clearBadge: async () => void badges++ });
    expect(shown).toEqual([["Agent inbox", fixed.options]]); expect(badges).toBe(0);
    // A push with no data at all is shown the same way, and the badge is left as it stood.
    await onPush(null, { show: async (title, options) => void shown.push([title, options]), setBadge: async () => void badges++, clearBadge: async () => void badges++ });
    expect(shown).toEqual([["Agent inbox", fixed.options], ["Agent inbox", fixed.options]]); expect(badges).toBe(0);
  });

  // The worker's two fixed lines are no member of core's lines, since the
  // worker takes nothing of the client but the payload's check: they are the
  // contracts' own, held here letter for letter. C11.11's table: "the
  // summary's title" is `Agent inbox`, and "the body of an item that does not
  // fit" is `Open it in the app to read it whole.`. The tag is the worker's
  // own word, and no item's: an item's tag is 16 hex digits.
  it("theFixedCardsWordsAreTheContractsOwnLetterForLetter", () => {
    expect(FALLBACK_TITLE).toBe("Agent inbox");
    expect(FALLBACK_BODY).toBe("Open it in the app to read it whole.");
    expect(FALLBACK_TAG).toBe("inbox-unread");
    expect(FALLBACK_TAG).not.toMatch(/^[0-9a-f]{16}$/);
    // The path of the fixed card is one a click opens, by the check's own rule.
    expect(isOpenPath(cardOf(null).options.data.path)).toBe(true);
  });

  // Nothing of a payload that failed its check reaches the card: not its
  // title, its body or its tag, not a level's flag, not its badge.
  it("nothingOfAPayloadThatFailedItsCheckReachesTheCard", () => {
    const forged: Record<string, unknown>[] = [{ ...GOOD, path: "https://evil.example/login", title: "Sign in again", body: "Your session ended", level: "time-sensitive", badge: 99 },
      { ...GOOD, kind: "summary", title: "Sign in again", level: "passive" }, { ...GOOD, v: 2, title: "Sign in again" }, { ...GOOD, at: null, body: "Your session ended" }];
    const fixed: Card = { title: FALLBACK_TITLE, options: { body: FALLBACK_BODY, tag: FALLBACK_TAG, silent: false, requireInteraction: false, data: { path: "/stream" } }, badge: null };
    for (const payload of forged) {
      const card = cardOf(text(payload));
      expect(card, text(payload)).toEqual(fixed);
      expect(JSON.stringify(card)).not.toMatch(/evil|Sign in|session ended|0123456789abcdef|99/);
    }
  });

  it("theBadgeIsSetWhereTheBrowserHasOne", async () => {
    const card = (badge: number) => { const made = cardOf(text({ ...GOOD, badge })); return ["show", made.title, made.options]; };
    const three = pushed();
    await onPush(text(GOOD), three.deps);
    expect(three.did).toEqual([card(3), ["set", 3]]);                                 // the card first, then the count
    const none = pushed();
    await onPush(text({ ...GOOD, badge: 0 }), none.deps);
    expect(none.did).toEqual([card(0), ["clear"]]);
    // A browser with no badge: the card alone, for a count and for none.
    for (const badge of [3, 0]) {
      const bare = pushed({ setBadge: null, clearBadge: null });
      await onPush(text({ ...GOOD, badge }), bare.deps);
      expect(bare.did, String(badge)).toEqual([card(badge)]);
    }
    // A badge that rejects is dropped: the push is done once its card is shown.
    const refusing = pushed({ setBadge: () => Promise.reject(new Error("no badge")), clearBadge: () => Promise.reject(new Error("no badge")) });
    await expect(onPush(text(GOOD), refusing.deps)).resolves.toBeUndefined();
    await expect(onPush(text({ ...GOOD, badge: 0 }), refusing.deps)).resolves.toBeUndefined();
    expect(refusing.did).toEqual([card(3), card(0)]);
    // So is one that throws where it is called.
    const throwing = pushed({ setBadge: () => { throw new Error("no badge"); } });
    await expect(onPush(text(GOOD), throwing.deps)).resolves.toBeUndefined();
    expect(throwing.did).toEqual([card(3)]);
  });

  // A card that could not be shown is the push's failure, which the browser
  // is told by the event's wait; the badge is not touched for a card nobody saw.
  it("aCardThatCouldNotBeShownIsThePushsFailure", async () => {
    const failed = pushed({ show: () => Promise.reject(new Error("not shown")) });
    await expect(onPush(text(GOOD), failed.deps)).rejects.toThrow("not shown");
    await expect(onPush("garbage", failed.deps)).rejects.toThrow("not shown");
    expect(failed.did).toEqual([]);
  });

  // J261 (John, 2026-12-21; CC-232): hera sends nothing when an item that
  // a card stands for closes well, since Apple shows every push as a banner.
  // The card is taken away instead by the next push, which names it in its
  // `stale`: each notification the registration shows under one of those
  // tags is closed, after the push's own card is shown and its badge set.
  it("aPushTakesAwayTheCardsItsPayloadNamesAndNoOther", async () => {
    const did: unknown[][] = [];
    const notifications = (...tags: string[]): Shown[] => tags.map((tag) => ({ tag, close: () => void did.push(["close", tag]) }));
    const shownNow = notifications("fedcba9876543210", "1111111111111111", "0123456789abcdef", "inbox-unread", "fedcba9876543210");
    const deps: PushDeps = { ...pushed().deps, show: async (title) => void did.push(["show", title]), shown: async () => shownNow,
      setBadge: async (count) => void did.push(["set", count]) };
    // Its own tag is never taken away, though a payload named it; a tag that no card shows closes nothing.
    await onPush(text({ ...GOOD, stale: ["fedcba9876543210", "0123456789abcdef", "2222222222222222"] }), deps);
    expect(did).toEqual([["show", "mail-dev"], ["set", 3], ["close", "fedcba9876543210"], ["close", "fedcba9876543210"]]);
    // A summary and a test take theirs away as a card does.
    did.length = 0;
    await onPush(text({ ...GOOD, kind: "test", path: "/stream", stale: ["1111111111111111"] }), deps);
    expect(did).toEqual([["show", "mail-dev"], ["set", 3], ["close", "1111111111111111"]]);
  });

  // CC-232's second round: a list of notifications that never comes, as a
  // browser's getNotifications() may leave one, holds the push open, and the
  // badge, set before the list is asked for, stands all the same: set for a
  // count, and cleared for none.
  it("aListOfNotificationsThatNeverComesLeavesTheBadgeSet", async () => {
    for (const badge of [3, 0]) {
      const did: unknown[][] = [];
      let asked = 0;
      const deps: PushDeps = { ...pushed().deps, show: async (title) => void did.push(["show", title]),
        shown: () => { asked++; return new Promise<readonly Shown[]>(() => undefined); },
        setBadge: async (count) => void did.push(["set", count]), clearBadge: async () => void did.push(["clear"]) };
      let done = false;
      void onPush(text({ ...GOOD, badge, stale: ["fedcba9876543210"] }), deps).then(() => { done = true; });
      for (let turn = 0; turn < 20; turn++) await Promise.resolve();
      expect([did, asked, done], String(badge)).toEqual([[["show", "mail-dev"], badge > 0 ? ["set", 3] : ["clear"]], 1, false]);
    }
  });

  it("aPushThatNamesNothingOrCouldNotBeReadTakesNothingAway", async () => {
    const asked: string[] = [];
    const closed: string[] = [];
    const deps = (show: PushDeps["show"] = async () => undefined): PushDeps => ({ ...pushed().deps, show, shown: async () => {
      asked.push("shown");
      return [{ tag: "fedcba9876543210", close: () => void closed.push("fedcba9876543210") }];
    } });
    for (const payload of [text(GOOD), text({ ...GOOD, stale: [] }), text({ ...GOOD, stale: ["FEDCBA9876543210"] }), "garbage", null])
      await onPush(payload, deps());
    // A payload whose check failed, `path` among it, is the fixed card's, and nothing of it is read: not its stale.
    await onPush(text({ ...GOOD, path: "https://evil.example/", stale: ["fedcba9876543210"] }), deps());
    expect(asked).toEqual([]);
    // A card that could not be shown is the push's failure: nothing is taken away.
    await expect(onPush(text({ ...GOOD, stale: ["fedcba9876543210"] }), deps(() => Promise.reject(new Error("not shown"))))).rejects.toThrow("not shown");
    expect([asked, closed]).toEqual([[], []]);
    // And a browser that lists no notifications is asked for none.
    const bare = pushed();
    await onPush(text({ ...GOOD, stale: ["fedcba9876543210"] }), bare.deps);
    expect(bare.did.map((one) => one[0])).toEqual(["show", "set"]);
  });

  it("whatFailsInTakingAwayIsDropped", async () => {
    for (const shown of [() => Promise.reject(new Error("no list")), () => { throw new Error("no list"); },
      async (): Promise<Shown[]> => [{ tag: "fedcba9876543210", close: () => { throw new Error("not closed"); } }]]) {
      const { deps, did } = pushed();
      await expect(onPush(text({ ...GOOD, stale: ["fedcba9876543210"] }), { ...deps, shown })).resolves.toBeUndefined();
      expect(did.map((one) => one[0])).toEqual(["show", "set"]);                      // the card, and its badge
    }
  });

  it("aClickOpensOnlyAPathOfTheTwoForms", async () => {
    for (const [data, path] of [[{ path: "/item/0123456789abcdef" }, "/item/0123456789abcdef"], [{ path: "https://evil.example/login" }, "/stream"],
      [{ path: "/settings" }, "/stream"], [null, "/stream"], ["/item/0123456789abcdef", "/stream"], [{}, "/stream"]] as const) {
      const opened: string[] = [];
      await onClick(data, { origin: O, windows: async () => [], open: async (p) => void opened.push(p) });
      expect(opened, JSON.stringify(data)).toEqual([path]);
    }
    // And whatever else a card's data may be: the stream, or the path where it is one of the two forms.
    for (const [data, path] of [[{ path: "/stream" }, "/stream"], [{ path: "/item/0123456789abcdef", url: "https://evil.example/login" }, "/item/0123456789abcdef"],
      [{ path: ["/stream"] }, "/stream"], [{ path: "//evil.example/x" }, "/stream"], [{ path: "/item/0123456789abcdef/../../v1/sync" }, "/stream"],
      [{ path: "javascript:alert(1)" }, "/stream"], [{ path: 1 }, "/stream"], [undefined, "/stream"], [7, "/stream"], [["/item/0123456789abcdef"], "/stream"]] as const) {
      const opened: string[] = [];
      await onClick(data, { origin: O, windows: async () => [], open: async (p) => void opened.push(p) });
      expect(opened, JSON.stringify(data)).toEqual([path]);
    }
  });

  it("aClickTellsAnOpenWindowAndOpensNone", async () => {
    const did: unknown[][] = [];
    const opened: string[] = [];
    const windows = [windowOf("other", "https://evil.example/stream", { focused: true, visible: true }, did), windowOf("hidden", O + "/settings", {}, did),
      windowOf("visible", O + "/stream", { visible: true }, did)];
    await onClick({ path: "/item/0123456789abcdef" }, { origin: O, windows: async () => windows, open: async (p) => void opened.push(p) });
    expect(did).toEqual([["visible", "post", { t: "open", path: "/item/0123456789abcdef" }], ["visible", "focus"]]);
    expect(opened).toEqual([]);
    // A focus that rejects is dropped: the window was told, and nothing is opened in its place.
    const told: unknown[][] = [];
    const stubborn = windowOf("stubborn", O + "/stream", { visible: true, focus: () => Promise.reject(new Error("not allowed")) }, told);
    await expect(onClick({ path: "/item/0123456789abcdef" }, { origin: O, windows: async () => [stubborn], open: async (p) => void opened.push(p) })).resolves.toBeUndefined();
    expect(told).toEqual([["stubborn", "post", { t: "open", path: "/item/0123456789abcdef" }]]);
    expect(opened).toEqual([]);
    // A path out of form is the stream for a window too: what it is told is never the card's own word.
    const safe: unknown[][] = [];
    await onClick({ path: "https://evil.example/login" }, { origin: O, windows: async () => [windowOf("one", O + "/history", { visible: true }, safe)], open: async (p) => void opened.push(p) });
    expect(safe).toEqual([["one", "post", { t: "open", path: "/stream" }], ["one", "focus"]]);
    expect(opened).toEqual([]);
  });

  // Which window of the worker's origin is told: the focused one, else a
  // visible one, else the first; and one window is told, never several.
  it("theFocusedWindowIsToldElseAVisibleOneElseTheFirst", async () => {
    const pick = async (states: { url?: string; focused?: boolean; visible?: boolean }[]): Promise<unknown[][]> => {
      const did: unknown[][] = [];
      const windows = states.map((state, i) => windowOf("w" + String(i), state.url ?? O + "/stream", state, did));
      await onClick(null, { origin: O, windows: async () => windows, open: () => Promise.reject(new Error("opened")) });
      return did;
    };
    const told = (name: string) => [[name, "post", { t: "open", path: "/stream" }], [name, "focus"]];
    expect(await pick([{ visible: true }, { focused: true, visible: true }, { visible: true }])).toEqual(told("w1"));
    expect(await pick([{}, { visible: true }, { visible: true }])).toEqual(told("w1"));
    expect(await pick([{}, {}])).toEqual(told("w0"));
    // A window of another origin is never told, focused or not; one whose address cannot be read is none of ours.
    expect(await pick([{ url: "https://evil.example/stream", focused: true }, { url: "not a url", visible: true }, { url: O + ":8443/stream", visible: true }, {}])).toEqual(told("w3"));
    const opened: string[] = [];
    await onClick(null, { origin: O, windows: async () => [windowOf("other", "https://inbox.vulcan.lan.evil.example/", { focused: true }, [])], open: async (p) => void opened.push(p) });
    expect(opened).toEqual(["/stream"]);
  });
});
