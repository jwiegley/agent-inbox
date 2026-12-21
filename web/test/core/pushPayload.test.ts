// The push payload's check (the design, 10.2; the contracts, C7.10's payload;
// W5's Review Focus 4): nothing of a push is used before all of it was taken.
// A payload is nine keys that a card needs, each of its own form, and its
// path is one of two exact forms that agrees with its kind and its tag;
// anything else is no payload, so that a relay that forges one, or a fault
// upstream, puts no word of its own on a card and no address of its own
// behind a tap. The tenth, `stale`, the tags of the cards a push takes away
// (J261), is a list of tags or none at all.
import { describe, expect, it } from "vitest";
import { parseRoute, routePath } from "../../src/core/app/routes";
import { checkPush, isOpenPath, PUSH_MAX_CHARS } from "../../src/core/pushPayload";
import { isTag } from "../../src/core/wire/ids";

const GOOD = { v: 1, kind: "item", tag: "0123456789abcdef", title: "mail-dev", body: "Ship it?", level: "active", path: "/item/0123456789abcdef", badge: 3,
  at: "2026-11-07T22:20:10.000Z" };
const text = (o: object) => JSON.stringify(o);
// What the check makes of GOOD, a payload from before J261 that names no stale card: the nine keys and `stale` empty.
const TAKEN = { ...GOOD, stale: [] };

describe("the push payload's check (10.2, C7.10)", () => {
  it("aPayloadIsCheckedKeyByKey", () => {                         // Review Focus 4
    expect(checkPush(text(GOOD))).toEqual(TAKEN);
    expect(checkPush(text({ ...GOOD, extra: "x" }))).toEqual(TAKEN);                   // a key beyond them is passed over, and not kept
    const wrong: Record<string, unknown[]> = { v: [2, "1", null], kind: ["notice", "", 1], tag: ["0123456789abcde", "0123456789ABCDEF", "0123456789abcdefg", 1],
      title: [1, null], body: [1, null], level: ["loud", 1], path: ["/item/0123456789abcdee", "/stream", "", null], badge: [-1, 1.5, "3", 2 ** 53], at: [1, null] };
    for (const [key, values] of Object.entries(wrong)) for (const value of values) expect(checkPush(text({ ...GOOD, [key]: value })), key + "=" + String(value)).toBeNull();
    for (const key of Object.keys(GOOD)) { const less: Record<string, unknown> = { ...GOOD }; delete less[key]; expect(checkPush(text(less)), "no " + key).toBeNull(); }
    for (const junk of ["", "x", "[]", "null", "3", '"s"', text(GOOD) + " ".repeat(4_096)]) expect(checkPush(junk)).toBeNull();
  });

  it("aPathOutsideTheTwoFormsIsNeverKept", () => {
    for (const path of ["https://evil.example/login", "//evil.example/x", "/item/../v1/sync", "/item/0123456789abcdeg", "/item/0123456789abcdef/", "/settings", "/stream?x=1",
      "/stream#x", "javascript:alert(1)", " /stream", "/STREAM", "/item/0123456789abcdef\n"]) {
      expect(isOpenPath(path), path).toBe(false);
      expect(checkPush(text({ ...GOOD, path })), path).toBeNull();
    }
    for (const no of [null, 1, {}, ["/stream"]]) expect(isOpenPath(no)).toBe(false);
  });

  it("aPathMustAgreeWithItsKindAndItsTag", () => {
    expect(checkPush(text({ ...GOOD, kind: "summary" }))).toBeNull();                  // a summary opens the stream
    expect(checkPush(text({ ...GOOD, kind: "test", path: "/stream" }))).not.toBeNull();
    expect(checkPush(text({ ...GOOD, kind: "replacement", level: "passive" }))).not.toBeNull();
    expect(checkPush(text({ ...GOOD, path: "/item/fedcba9876543210" }))).toBeNull();   // another item's path under this tag
  });

  // Each kind with each of the two forms: an item's card and the line of one
  // that closed open that item, the summary and a test the stream, and no
  // kind takes the other form.
  it("eachKindTakesItsOwnFormAndNeverTheOther", () => {
    const own = { item: GOOD.path, replacement: GOOD.path, summary: "/stream", test: "/stream" };
    for (const [kind, path] of Object.entries(own)) {
      expect(checkPush(text({ ...GOOD, kind, path })), kind).toEqual({ ...TAKEN, kind, path });
      expect(checkPush(text({ ...GOOD, kind, path: path === "/stream" ? GOOD.path : "/stream" })), kind).toBeNull();
    }
    // The tag has its form whatever the kind (Review Focus 4; the fix wave's X12). An item's path would refuse a wrong
    // tag by disagreeing with it; a summary and a test open the stream, whose path says nothing of the tag, so only the
    // tag's own check stands between a forged one and the card it names, the fixed card's `inbox-unread` among them.
    const wrongTags = ["x", "", "0123456789abcde", "0123456789abcdefg", "0123456789ABCDEF", "0123456789abcdeg", "inbox-unread", " 0123456789abcdef", "0123456789abcdef\n"];
    for (const kind of ["summary", "test"]) {
      expect(checkPush(text({ ...GOOD, kind, path: "/stream" })), kind).not.toBeNull();
      for (const tag of wrongTags) expect(checkPush(text({ ...GOOD, kind, path: "/stream", tag })), kind + " tag=" + JSON.stringify(tag)).toBeNull();
      for (const tag of [1, null, ["0123456789abcdef"]]) expect(checkPush(text({ ...GOOD, kind, path: "/stream", tag })), kind + " tag=" + JSON.stringify(tag)).toBeNull();
    }
    for (const level of ["active", "passive", "time-sensitive"]) expect(checkPush(text({ ...GOOD, level }))?.level).toBe(level);
  });

  // The bound is on the text as it came, before anything of it is read: a
  // text of exactly the bound is still read, and one character more is not,
  // whatever it holds.
  it("aTextPastTheBoundIsNotRead", () => {
    expect(PUSH_MAX_CHARS).toBe(4_096);
    const padded = (length: number) => { const bare = text(GOOD); return bare + " ".repeat(length - bare.length); };
    expect(padded(4_096)).toHaveLength(4_096);
    expect(checkPush(padded(4_096))).toEqual(TAKEN);
    expect(checkPush(padded(4_097))).toBeNull();
  });

  // What is no object of the nine keys is no payload, though it parses: a
  // list is an object to the language and none here, and a word that every
  // object answers to (`toString`, `constructor`) is no kind.
  it("onlyAnObjectThatHoldsTheNineKeysItselfIsAPayload", () => {
    for (const junk of [text([GOOD]), text({ payload: GOOD }), "true", "{}", text(Object.values(GOOD)), text(GOOD).slice(0, -1), text(GOOD) + "x"]) expect(checkPush(junk), junk).toBeNull();
    for (const key of ["toString", "constructor", "__proto__"]) expect(checkPush(text({ ...GOOD, kind: key })), key).toBeNull();
    expect(checkPush('{"__proto__":' + text(GOOD) + "}")).toBeNull();
    // A badge of nothing unread, an empty title and an empty body are forms the gateway sends or may send.
    expect(checkPush(text({ ...GOOD, badge: 0, title: "", body: "" }))).toEqual({ ...TAKEN, badge: 0, title: "", body: "" });
    // The keys' order on the wire is nothing to the check, and what it returns is the ten keys and no other.
    const back = checkPush(text({ extra: 1, ...Object.fromEntries(Object.entries(GOOD).reverse()), more: { path: "/stream" } }));
    expect(back).toEqual(TAKEN);
    expect(Object.keys(back ?? {}).sort()).toEqual(Object.keys(TAKEN).sort());
  });

  // J261 (CC-232): `stale` names the cards that a push takes away, the
  // tags of its browser's cards whose items closed with nothing to say so. It
  // is a list of tags, taken whole, or passed over whole: a list out of its
  // form takes nothing away and keeps no push from showing its card, and a
  // payload from before it, which has none, names none.
  it("theStaleTagsAreAListOfTagsTakenWholeOrPassedOverWhole", () => {
    const named = ["fedcba9876543210", "0000000000000000"];
    expect(checkPush(text({ ...GOOD, stale: named }))).toEqual({ ...TAKEN, stale: named });
    expect(checkPush(text({ ...GOOD, stale: [] }))?.stale).toEqual([]);
    expect(checkPush(text(GOOD))?.stale).toEqual([]);                                 // none where it is absent
    for (const kind of ["summary", "test"]) expect(checkPush(text({ ...GOOD, kind, path: "/stream", stale: named }))?.stale, kind).toEqual(named);
    const outOfForm: unknown[] = ["fedcba9876543210", null, 1, {}, { 0: "fedcba9876543210" }, ["FEDCBA9876543210"], ["fedcba987654321"], ["fedcba9876543210 "],
      ["inbox-unread"], [1], [null], [["fedcba9876543210"]], ["fedcba9876543210", "x"], ["x", "fedcba9876543210"]];
    for (const stale of outOfForm) expect(checkPush(text({ ...GOOD, stale })), JSON.stringify(stale)).toEqual(TAKEN);
  });

  // The worker takes nothing of the client, so the two forms are written in
  // the check again: this holds them to the routes' own reading and to the
  // tag's own form, each imported here beside the copy (W5's ruling F16).
  it("theTwoFormsAreTheRoutesOwnPathsForTheStreamAndAnItem", () => {
    const tags = ["0123456789abcdef", "ffffffffffffffff", "0000000000000000", "0123456789abcde", "0123456789abcdefa", "0123456789ABCDEF", "0123456789abcdeg", "", "stream",
      "0123456789abcdef/", "0123456789abcdef\n", "../stream"];
    for (const tag of tags) expect(isOpenPath("/item/" + tag), JSON.stringify(tag)).toBe(isTag(tag));
    const paths = ["/", "/stream", "/stream/", "/history", "/fleet", "/health", "/settings", "/pair", "/item", "/item/", "/streams", "stream", "", ...tags.map((tag) => "/item/" + tag)];
    for (const path of paths) {
      const route = parseRoute(path);
      // A path the page would open for a card: the stream's or an item's, spelt as the routes themselves spell it.
      const opens = route !== null && (route.name === "stream" || route.name === "item") && routePath(route) === path;
      expect(isOpenPath(path), JSON.stringify(path)).toBe(opens);
    }
    expect(paths.filter((path) => isOpenPath(path))).toEqual(["/stream", "/item/0123456789abcdef", "/item/ffffffffffffffff", "/item/0000000000000000"]);
  });
});
