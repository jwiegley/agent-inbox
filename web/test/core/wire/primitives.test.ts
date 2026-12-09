// The wire's primitives: JSON as the wire carries it, the decoding errors and
// readers, times, ids, hex and base64, and the lists of known values. A test
// under a Swift test's name is that test translated, from the file its block
// names; the others are this client's own.
import { describe, expect, it } from "vitest";
import { DecodeError, arr, bool, hex64, int, intOrNull, json, obj, objOrNull, str, strArr, strOrNull, time, timeOrNull } from "../../../src/core/wire/decode";
import { KNOWN, isKnown } from "../../../src/core/wire/enums";
import { fromBase64, fromBase64Url, fromHex, toBase64, toBase64Url, toHex, utf8 } from "../../../src/core/wire/hex";
import { isAgentMessageId, isBundleId, isChannel, isCommit, isDecision, isDeviceId, isItemId, isPairCode, isSessionId, isStewardName, isTag, isUuid,
  newUuid, shortId } from "../../../src/core/wire/ids";
import { isWellFormed, parseJson } from "../../../src/core/wire/json";
import type { JsonValue } from "../../../src/core/wire/json";
import { formatWireTime, parseWireTime } from "../../../src/core/wire/time";

// The error a read throws, which must be a DecodeError.
function refusal(read: () => unknown, label: string): DecodeError {
  let thrown: unknown;
  try { read(); } catch (e) { thrown = e; }
  expect(thrown, label).toBeInstanceOf(DecodeError);
  return thrown as DecodeError;
}

// Every byte value in order, two lowercase digits each, made without the code under test.
const everyByte = Uint8Array.from({ length: 256 }, (_, i) => i);
const everyByteHex = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0")).join("");

describe("WirePrimitivesTests.swift", () => {
  it("wireTimeRoundTrips", () => {
    const t = parseWireTime("2026-11-07T22:20:05.123Z");
    expect(t).toBe(1794090005123);
    expect(formatWireTime(1794090005123)).toBe("2026-11-07T22:20:05.123Z");
    // The Swift rounds a Date, a Double of seconds, to its millisecond. Here a
    // moment is a whole number of milliseconds from the start, and a Date keeps it.
    expect(new Date(1794090005123).getTime()).toBe(1794090005123);
    expect(JSON.stringify([formatWireTime(1794090005123)])).toBe('["2026-11-07T22:20:05.123Z"]');
  });

  it("wireTimeRejectsOtherForms", () => {
    for (const s of ["2026-11-07T22:20:05Z", "2026-11-07T22:20:05.12Z", "2026-11-07T22:20:05.123+00:00", "2026-11-07 22:20:05.123Z"])
      expect(parseWireTime(s), s).toBeNull();
  });

  it("uuidsAreLowercaseV4", () => {
    const u = newUuid();
    expect(isUuid(u) && u === u.toLowerCase()).toBe(true);
    expect(isUuid("0F8E5A52-3C1D-4B8E-9A77-5D2C8E1F6B10")).toBe(false);
    expect(isUuid("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10")).toBe(true);
  });

  it("itemIdsAndShortIds", () => {
    const valid = ["qna:2b3b5c56de32", "chat:48d63b54-1793914207", "stq:nix-steward:nix-4",
      "page:4f1c0e9b8a7d6c5b4a3928170f6e5d4c", "menu:48d63b54-1793914207", "pipe:scanner-silent:1",
      "ask:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"];
    for (const id of valid) expect(isItemId(id), id).toBe(true);
    for (const id of ["qna:2B3B5C56DE32", "pipe:scanner-silent:0", "stq:nix:nix-4", "page:4f1c"]) expect(isItemId(id), id).toBe(false);
    expect(shortId("qna:2b3b5c56de32")).toBe("q-2b3b5c");
    expect(shortId("stq:nix-steward:nix-4")).toBe("nix-4");
    expect(shortId("page:4f1c0e9b8a7d6c5b4a3928170f6e5d4c")).toBe("p-4f1c0e");
    expect(shortId("chat:48d63b54-1793914207")).toBe("c-48d63b");
    expect(shortId("menu:48d63b54-1793914207")).toBe("m-48d63b");
    expect(shortId("pipe:scanner-silent:3")).toBe("scanner-silent");
    expect(shortId("ask:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10")).toBe("a-0f8e5a");
  });

  it("openEnumsKeepUnknownValues", () => {
    // A value is the string as sent; the list alone says whether this build knows it.
    const kind = parseJson('["survey","poll"]') as string[];
    expect(kind[0] === "survey" && !isKnown(KNOWN.itemKind, "survey")).toBe(true);
    expect(kind[1] === "poll" && isKnown(KNOWN.itemKind, "poll")).toBe(true);
    expect(isKnown(KNOWN.itemSource, "goal-draft") && isKnown(KNOWN.itemState, "awaiting_confirmation")).toBe(true);
    expect(isKnown(KNOWN.itemSource, "goalDraft") || isKnown(KNOWN.itemState, "awaitingConfirmation")).toBe(false);
  });
});

describe("WirePrimitivesContractTests.swift", () => {
  it("wireTimeIsExactAtTheEdges", () => {
    const edges: [string, number][] = [
      ["1970-01-01T00:00:00.000Z", 0], ["1969-12-31T23:59:59.999Z", -1], ["1969-07-20T20:17:40.000Z", -14182940000],
      ["1600-02-29T00:00:00.000Z", -11670998400000], ["1999-12-31T23:59:59.999Z", 946684799999],
      ["2000-01-01T00:00:00.000Z", 946684800000], ["2000-02-29T12:34:56.789Z", 951827696789],
      ["2026-11-07T22:20:05.123Z", 1794090005123], ["2026-12-31T23:59:59.999Z", 1798761599999],
      ["2028-02-29T00:00:00.000Z", 1835395200000], ["2100-02-28T23:59:59.999Z", 4107542399999],
      ["2100-03-01T00:00:00.000Z", 4107542400000], ["9999-12-31T23:59:59.999Z", 253402300799999],
    ];
    for (const [string, millis] of edges) {
      expect(formatWireTime(millis), String(millis)).toBe(string);
      expect(parseWireTime(string), string).toBe(millis);
      expect(new Date(millis).getTime(), string).toBe(millis);   // no millisecond may drift through a Date
    }
    expect(parseWireTime("2100-02-29T00:00:00.000Z")).toBeNull();   // 2100 is not a leap year
    const parsed = [9, -9, 0].map((millis) => parseWireTime(formatWireTime(millis)) ?? NaN);
    expect(parsed.sort((a, b) => a - b)).toEqual([-9, 0, 9]);
  });

  it("wireEnumsListExactlyTheContractsValues", () => {
    // Each list in the contracts' order, which is also the order the set gives its members in.
    const wire: { [name in keyof typeof KNOWN]: string[] } = {
      itemKind: ["poll", "yesno", "chat", "notice"],
      itemSource: ["menu", "review", "goal-draft", "prose-yesno", "permission", "steward", "discussion", "conductor", "page", "pipeline", "declared"],
      itemState: ["open", "held", "sending", "answered", "awaiting_confirmation", "uncertain", "refused", "not_applied", "resolved_elsewhere",
        "answered_on_discord", "defaulted", "policy", "marked_read", "done_for_now", "cleared", "delivering", "undelivered"],
      select: ["one", "many"],
      streamRun: ["blocking", "rest"],
      riskLevel: ["routine", "risky", "protected"],
      contextFormat: ["markdown", "pane", "plain"],
      escapeVia: ["router-text", "discussion", "steward-condition", "native-text", "router-chat", "conductor", "no-then-chat"],
      chatRoute: ["discussion", "conductor", "pane"],
      chatTurn: ["agent", "john"],
      answerBy: ["app", "ha", "discord", "pane", "policy", "steward-default", "worker", "unknown"],
      receiptState: ["accepted", "held", "sending", "recorded", "awaiting_confirmation", "unconfirmed", "uncertain", "refused", "sent", "applied",
        "not_applied", "dropped", "cancelled", "retrying", "undelivered"],
      itemShape: ["derived", "declared"],
      askerTool: ["claude", "codex", "pi"],
      blockingHow: ["modal", "steward-items", "steward-record", "declared"],
      timeSensitiveHow: ["declared", "steward-record", "health"],
      noticeAction: ["review-router", "review-builds", "undelivered"],
      answerVia: ["iphone", "watch"],
      answerPath: ["screen", "swipe", "keyboard", "text", "chat", "notification", "watch"],
      eventType: ["item", "message", "hold", "roster"],
      messageFrom: ["agent", "john", "other"],
      deliveryState: ["in_hold", "saved", "waiting", "not_picked_up", "sending", "sent", "replied", "held_unsent", "held_uncertain", "held_no_reply",
        "session_stopped", "refused", "cancelled"],
      holdState: ["held", "applied", "cancelled", "dropped"],
      holdOp: ["answer", "reply", "chat", "more", "drop", "read", "unread", "read-batch", "message", "resend", "done", "digest", "undo-decision"],
      deviceState: ["pending", "active", "revoked"],
      proxyState: ["ok", "no_forwarded_address"],
      fleetStatus: ["unreachable", "needs_you", "error", "limited", "paused", "stale", "working", "idle", "stopped"],
      fleetRole: ["director", "steward", "conductor"],
      decisionBy: ["john", "default", "worker", "other"],
    };
    expect(Object.keys(KNOWN)).toEqual(Object.keys(wire));
    for (const [name, values] of Object.entries(wire)) {
      const list: ReadonlySet<string> = KNOWN[name as keyof typeof KNOWN];
      expect([...list], name + " members").toEqual(values);
      expect(new Set(values).size, name + " has no value twice").toBe(values.length);
      for (const value of values) expect(isKnown(list, value), name + " " + value).toBe(true);
      expect(isKnown(list, "survey") || isKnown(list, "") || isKnown(list, values[0]?.toUpperCase() ?? ""), name).toBe(false);
    }
  });

  it("idPatternsAreStrict", () => {
    // What a `$` that also matched before a final line break, or a match by characters, would let through.
    for (const id of ["qna:2b3b5c56de32\n", "qna:2b3b5c56de3a\u0301", " qna:2b3b5c56de32", "pipe:scanner-silent:1\n", "stq:nix-steward:nix-4\u2028"])
      expect(isItemId(id), JSON.stringify(id)).toBe(false);
    for (const id of ["chat:48d63b54", "chat:48D63B54-1793914207", "menu:-1", "ask:0F8E5A52-3C1D-4B8E-9A77-5D2C8E1F6B10",
      "ask:0f8e5a52-3c1d-1b8e-9a77-5d2c8e1f6b10", "pipe:Scanner:1", "pipe:scanner-silent:01", "stq:nix-steward:nix-0", ""])
      expect(isItemId(id), JSON.stringify(id)).toBe(false);
    expect(!isUuid("0f8e5a52-3c1d-4b8e-ca77-5d2c8e1f6b10") && !isUuid("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10\n")).toBe(true);
    expect(isTag("0123456789abcdef") && !isTag("0123456789ABCDEF") && !isTag("0123456789abcde") && !isTag("0123456789abcdef\n")).toBe(true);
    expect(isCommit("a".repeat(40)) && !isCommit("a".repeat(39)) && !isCommit("A".repeat(40))).toBe(true);
  });

  it("shortIdNeverLosesAnId", () => {
    expect(shortId("qna:abc")).toBe("q-abc");                        // fewer than six characters follow the colon
    expect(shortId("pipe:host-clio:12")).toBe("host-clio");
    for (const id of ["", "nonsense", "foo:0123456789abcdef", "stq:nix-steward", "pipe:scanner-silent"])
      expect(shortId(id), JSON.stringify(id)).toBe(id);              // no known shape: shown whole
  });
});

describe("CanonicalJSONContractTests.swift", () => {
  it("decodesEveryKindOfValue", () => {
    const value = parseJson('{"n": null, "t": true, "f": false, "i": -7, "z": 0, "s": "x", "a": [1, "two", [], {}], "o": {"k": {}}}');
    expect(value).toEqual({ n: null, t: true, f: false, i: -7, z: 0, s: "x", a: [1, "two", [], {}], o: { k: {} } });
    // A boolean is never read as an integer, nor an integer as a boolean.
    expect(parseJson("[true, 1, false, 0]")).toEqual([true, 1, false, 0]);
    // A bare scalar is a value, too.
    expect(parseJson("null")).toBeNull();
    expect(parseJson("7")).toBe(7);
    expect(parseJson('"s"')).toBe("s");
  });

  it("integersOutsideC5Rule1AreRefused", () => {
    // The edges of +-(2^53 - 1) are in; the next integer on either side is out.
    expect(parseJson("[9007199254740991, -9007199254740991]")).toEqual([9007199254740991, -9007199254740991]);
    const refused = [
      "9007199254740992", "-9007199254740992", "9223372036854775807", "-9223372036854775808",   // in 64 bits, out of range
      "9223372036854775808", "-9223372036854775809", "18446744073709551615", "1e30",             // too large for 64 bits
      "1.5", "-0.5", "1e-2",                                                                       // not integers
    ];
    for (const number of refused) {
      // Alone, and inside an array and an object, which fail as a whole.
      for (const text of [number, "[" + number + "]", '{"k": ' + number + "}"])
        expect(refusal(() => parseJson(text), text).kind, text).toBe("dataCorrupted");
    }
  });

  it("aLoneSurrogateIsRefusedNotReplaced", () => {
    // The decoding half: U+FFFD in a lone surrogate's place would change the text (C0.4), so decoding throws.
    for (const text of ['"\\ud800"', '"\\udc00"', '"\\ud800x"', '"x\\udc00"'])
      expect(refusal(() => parseJson(text), text).kind, text).toBe("dataCorrupted");
    // A pair is one scalar, U+1D538.
    const pair = parseJson('"\\ud835\\udd38"');
    expect(pair).toBe("\u{1D538}");
    expect([...utf8(pair as string)]).toEqual([0xf0, 0x9d, 0x94, 0xb8]);
  });
});

describe("DisplayDigestContractTests.swift", () => {
  it("hexIsTwoLowercaseDigitsPerByte", () => {
    expect(toHex(everyByte)).toBe(everyByteHex);
    expect(toHex(new Uint8Array())).toBe("");
    // A view into a longer run of bytes spells only its own.
    expect(toHex(new Uint8Array([0xde, 0xad, 0xbe, 0xef]).subarray(2))).toBe("beef");
  });

  it("hexReadsOnlyTheContractsSpelling", () => {
    expect(fromHex("")).toEqual(new Uint8Array());
    expect(fromHex("00ff7f80deadbeef")).toEqual(new Uint8Array([0x00, 0xff, 0x7f, 0x80, 0xde, 0xad, 0xbe, 0xef]));
    expect(fromHex(everyByteHex)).toEqual(everyByte);
    // An odd count, then even ones: uppercase, a prefix, good digits between spaces or line breaks, a sign, a letter
    // past f, and text outside ASCII: an accented e, and the fullwidth 0 and 1.
    const refused = ["0", "abc", "AB", "aB", "Ab", "0x00", " 00 ", "\n00\n", "-1", "+1", "0g", "g0", "\u00E9", "\uFF10\uFF11"];
    for (const text of refused) expect(fromHex(text), JSON.stringify(text)).toBeNull();
  });
});

describe("RequestSigningContractTests.swift", () => {
  it("base64urlHasTheURLAlphabetAndNoPadding", () => {
    expect(toBase64Url(new Uint8Array())).toBe("");
    expect(toBase64Url(new Uint8Array([0xfb]))).toBe("-w");
    expect(toBase64Url(new Uint8Array([0xfb, 0xff]))).toBe("-_8");
    expect(toBase64Url(new Uint8Array([0xfb, 0xff, 0xbf]))).toBe("-_-_");
  });
});

describe("the wire's primitives, as the plan gives them", () => {
  it("wire time is exact", () => {
    expect(parseWireTime("2026-11-07T22:20:05.123Z")).toBe(1794090005123);
    expect(formatWireTime(1794090005123)).toBe("2026-11-07T22:20:05.123Z");
    expect(formatWireTime(-1)).toBe("1969-12-31T23:59:59.999Z");
    for (const bad of ["2026-02-30T00:00:00.000Z", "2026-11-07T22:20:05Z", "2026-11-07T22:20:05.12Z", "2026-11-07 22:20:05.123Z",
                       "2026-11-07T22:20:05.123+00:00", "2026-11-07T24:00:00.000Z", " 2026-11-07T22:20:05.123Z", "2026-11-07T22:20:05.123Z\n",
                       "2026-13-01T00:00:00.000Z", "2026-11-07T22:60:05.123Z"]) expect(parseWireTime(bad), bad).toBeNull();
  });
  it("parseJson takes what the wire carries and refuses the rest", () => {
    expect(parseJson('{"a":[1,-2,0,true,null,"x"],"b":{}}')).toEqual({ a: [1, -2, 0, true, null, "x"], b: {} });
    expect(parseJson("9007199254740991")).toBe(9007199254740991);
    expect(parseJson('"\\ud83d\\ude42"')).toBe("\u{1F642}");
    for (const bad of ["1.5", "9007199254740992", "-9007199254740992", "1e400", '"\\ud800"', '"\\udc00x"', '{"\\ud800":1}', "{", "", "[1,]"]) {
      let thrown: unknown; try { parseJson(bad); } catch (e) { thrown = e; }
      expect(thrown, bad).toBeInstanceOf(DecodeError);
      expect((thrown as DecodeError).kind).toBe("dataCorrupted");
    }
  });
  it("a decoding error names its kind and its path and never the value", () => {
    const raw = parseJson('{"item":{"since":"SECRET WORDS","n":"x"}}') as { [k: string]: JsonValue };
    const item = obj(raw, "item", "");
    for (const [read, kind, path] of [[() => time(item, "since", "item"), "dataCorrupted", "item.since"],
         [() => int(item, "n", "item"), "typeMismatch", "item.n"], [() => str(item, "gone", "item"), "keyNotFound", "item.gone"]] as const) {
      let thrown: unknown; try { read(); } catch (e) { thrown = e; }
      expect(thrown).toBeInstanceOf(DecodeError);
      expect((thrown as DecodeError).message).toBe(kind + " at " + path);
      expect(String(thrown)).not.toContain("SECRET");
    }
    expect(strOrNull(item, "gone", "item")).toBeNull();
  });
  it("the lists are C0.5's and the fleet's own forms", () => {
    expect(isDeviceId("7c1e2b9a40d3") && !isDeviceId("7C1E2B9A40D3") && !isDeviceId("7c1e2b9a40d3\n")).toBe(true);
    expect(isPairCode("day6-mTEWr8OgGabwfPAjg") && !isPairCode("day6-mTEWr8OgGabwfPAj") && !isPairCode("day6+mTEWr8OgGabwfPAjg")).toBe(true);
    expect(isBundleId("a".repeat(64)) && !isBundleId("A".repeat(64)) && !isBundleId("a".repeat(63))).toBe(true);
    expect(isSessionId("48d63b54-1793914207") && isStewardName("nix-steward") && isChannel("dev-fleet") && !isChannel("a--b") && !isChannel("a-")).toBe(true);
    expect(newUuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  // The fleet's three lists (the fleet plan's row N2): a session's status in
  // C3.8's order, which is the words' precedence, a session's role (C3.7) and
  // who made a steward's decision (C3.7).
  it("theFleetsListsAreC38sAndC37s", () => {
    expect([...KNOWN.fleetStatus]).toEqual(["unreachable", "needs_you", "error", "limited", "paused", "stale", "working", "idle", "stopped"]);
    expect([...KNOWN.fleetRole]).toEqual(["director", "steward", "conductor"]);
    expect([...KNOWN.decisionBy]).toEqual(["john", "default", "worker", "other"]);
    expect(isKnown(KNOWN.fleetStatus, "napping")).toBe(false);
  });
});

describe("the wire's primitives, what the cases above leave open", () => {
  it("a time before the year 100 is a moment too, and a time the form cannot spell is never written", () => {
    // Python's datetime gives both: -62135596800000 for the first, -59011459200001 for the second.
    expect(parseWireTime("0001-01-01T00:00:00.000Z")).toBe(-62135596800000);
    expect(formatWireTime(-62135596800000)).toBe("0001-01-01T00:00:00.000Z");
    expect(parseWireTime("0099-12-31T23:59:59.999Z")).toBe(-59011459200001);
    expect(formatWireTime(-59011459200001)).toBe("0099-12-31T23:59:59.999Z");
    for (const bad of ["9999-12-32T00:00:00.000Z", "2026-00-10T00:00:00.000Z", "2026-11-00T00:00:00.000Z", "2026-11-07T22:20:60.000Z",
      "2026-11-07t22:20:05.123Z", "2026-11-07T22:20:05.123z", "2026-11-0:T22:20:05.123Z", "2026-11-/7T22:20:05.123Z", "202a-11-07T22:20:05.123Z",
      "+02026-11-07T22:20:05.123Z", "2026-11-07T22:20:05.123Z\u0301", "\uFF12026-11-07T22:20:05.123Z", ""]) expect(parseWireTime(bad), JSON.stringify(bad)).toBeNull();
    for (const bad of [253402300800000, -62167219200001, 0.5, NaN, Infinity]) expect(() => formatWireTime(bad), String(bad)).toThrow(RangeError);
  });

  it("a decoding error has its kind alone at the top, and its fields say what its message says", () => {
    const top = refusal(() => parseJson("{"), "{");
    expect([top.kind, top.path, top.message, top.name]).toEqual(["dataCorrupted", "", "dataCorrupted", "DecodeError"]);
    const deep = refusal(() => str({ k: 1 }, "k", "events[3].data"), "k");
    expect([deep.kind, deep.path, deep.message]).toEqual(["typeMismatch", "events[3].data.k", "typeMismatch at events[3].data.k"]);
    // parseJson names no place: a key of the document is the gateway's text, as a value is.
    const inside = refusal(() => parseJson('{"SECRET WORDS":{"SECRET KEY":[1.5]}}'), "inside");
    expect([inside.path, String(inside)]).toEqual(["", "DecodeError: dataCorrupted"]);
  });

  it("each reader takes its own type, and says by the kind what else it met", () => {
    const digest = "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a";
    const raw = parseJson('{"o":{"k":1},"s":"x","n":-7,"b":false,"t":"2026-11-07T22:20:05.123Z","a":[1,"two",null],"sa":["a","b"],"h":"' + digest
      + '","z":null,"mixed":["a",null,3]}') as { [k: string]: JsonValue };
    expect(obj(raw, "o", "p")).toEqual({ k: 1 });
    expect(str(raw, "s", "p")).toBe("x");
    expect(int(raw, "n", "p")).toBe(-7);
    expect(bool(raw, "b", "p")).toBe(false);
    expect(time(raw, "t", "p")).toBe("2026-11-07T22:20:05.123Z");
    expect(arr(raw, "a", "p")).toEqual([1, "two", null]);
    expect(strArr(raw, "sa", "p")).toEqual(["a", "b"]);
    expect(strArr({ none: [] }, "none", "p")).toEqual([]);
    expect(hex64(raw, "h", "p")).toBe(digest);

    const refused: [() => unknown, string][] = [
      [() => obj(raw, "gone", "p"), "keyNotFound at p.gone"], [() => obj(raw, "z", "p"), "valueNotFound at p.z"],
      [() => obj(raw, "a", "p"), "typeMismatch at p.a"], [() => obj(raw, "s", "p"), "typeMismatch at p.s"],
      [() => str(raw, "z", "p"), "valueNotFound at p.z"], [() => str(raw, "n", "p"), "typeMismatch at p.n"],
      [() => int(raw, "gone", ""), "keyNotFound at gone"], [() => int(raw, "z", ""), "valueNotFound at z"],
      [() => int(raw, "b", ""), "typeMismatch at b"], [() => int({ n: 1.5 }, "n", ""), "dataCorrupted at n"],
      [() => int({ n: 9007199254740992 }, "n", ""), "dataCorrupted at n"],
      [() => bool(raw, "gone", "p"), "keyNotFound at p.gone"], [() => bool(raw, "z", "p"), "valueNotFound at p.z"],
      [() => bool(raw, "n", "p"), "typeMismatch at p.n"],
      [() => time(raw, "gone", "p"), "keyNotFound at p.gone"], [() => time(raw, "z", "p"), "valueNotFound at p.z"],
      [() => time(raw, "n", "p"), "typeMismatch at p.n"], [() => time(raw, "s", "p"), "dataCorrupted at p.s"],
      [() => time({ t: "2026-02-30T00:00:00.000Z" }, "t", "p"), "dataCorrupted at p.t"],
      [() => arr(raw, "gone", "p"), "keyNotFound at p.gone"], [() => arr(raw, "z", "p"), "valueNotFound at p.z"],
      [() => arr(raw, "o", "p"), "typeMismatch at p.o"],
      [() => strArr(raw, "gone", "p"), "keyNotFound at p.gone"], [() => strArr(raw, "z", "p"), "valueNotFound at p.z"],
      [() => strArr(raw, "s", "p"), "typeMismatch at p.s"], [() => strArr(raw, "mixed", "p"), "valueNotFound at p.mixed[1]"],
      [() => strArr(raw, "a", ""), "typeMismatch at a[0]"],
      [() => hex64(raw, "gone", "p"), "keyNotFound at p.gone"], [() => hex64(raw, "z", "p"), "valueNotFound at p.z"],
      [() => hex64(raw, "n", "p"), "typeMismatch at p.n"], [() => hex64(raw, "s", "p"), "dataCorrupted at p.s"],
      [() => hex64({ h: digest.toUpperCase() }, "h", "p"), "dataCorrupted at p.h"],
      [() => hex64({ h: digest + "\n" }, "h", "p"), "dataCorrupted at p.h"], [() => hex64({ h: digest.slice(1) }, "h", "p"), "dataCorrupted at p.h"],
    ];
    for (const [read, message] of refused) expect(refusal(read, message).message).toBe(message);
  });

  it("a missing key and a null are the same to an OrNull reader, and to json", () => {
    const raw = parseJson('{"o":{"k":1},"s":"x","n":0,"t":"2026-11-07T22:20:05.123Z","a":[1],"z":null}') as { [k: string]: JsonValue };
    for (const key of ["gone", "z"]) {
      expect(objOrNull(raw, key, "p"), key).toBeNull();
      expect(strOrNull(raw, key, "p"), key).toBeNull();
      expect(intOrNull(raw, key, "p"), key).toBeNull();
      expect(timeOrNull(raw, key, "p"), key).toBeNull();
      expect(json(raw, key, "p"), key).toBeNull();
    }
    expect(objOrNull(raw, "o", "p")).toEqual({ k: 1 });
    expect(strOrNull(raw, "s", "p")).toBe("x");
    expect(intOrNull(raw, "n", "p")).toBe(0);
    expect(timeOrNull(raw, "t", "p")).toBe("2026-11-07T22:20:05.123Z");
    // json keeps the value as it is, whatever it is: the same array, not a copy.
    expect(json(raw, "a", "p")).toBe(raw["a"]);
    expect(json(raw, "s", "p")).toBe("x");
    const refused: [() => unknown, string][] = [
      [() => objOrNull(raw, "a", "p"), "typeMismatch at p.a"], [() => strOrNull(raw, "n", "p"), "typeMismatch at p.n"],
      [() => intOrNull(raw, "s", "p"), "typeMismatch at p.s"], [() => intOrNull({ n: 0.5 }, "n", "p"), "dataCorrupted at p.n"],
      [() => timeOrNull(raw, "n", "p"), "typeMismatch at p.n"], [() => timeOrNull(raw, "s", "p"), "dataCorrupted at p.s"],
    ];
    for (const [read, message] of refused) expect(refusal(read, message).message).toBe(message);
  });

  it("a reader finds a document's own keys only, whatever their names", () => {
    const raw = parseJson('{"__proto__":{"k":1},"hasOwnProperty":"x"}') as { [k: string]: JsonValue };
    expect(obj(raw, "__proto__", "")).toEqual({ k: 1 });
    expect(str(raw, "hasOwnProperty", "")).toBe("x");
    const plain = parseJson("{}") as { [k: string]: JsonValue };
    for (const key of ["__proto__", "constructor", "toString"]) {
      expect(refusal(() => obj(plain, key, ""), key).message, key).toBe("keyNotFound at " + key);
      expect(objOrNull(plain, key, ""), key).toBeNull();
      expect(json(plain, key, ""), key).toBeNull();
    }
  });

  it("parseJson reads a document however deep, and tells well-formed text from a lone surrogate", () => {
    const depth = 20000;
    let deep = parseJson("[".repeat(depth) + "7" + "]".repeat(depth));
    for (let i = 0; i < depth; i += 1) deep = (deep as JsonValue[])[0] ?? null;
    expect(deep).toBe(7);
    expect(refusal(() => parseJson("[".repeat(depth) + "1.5" + "]".repeat(depth)), "deep").kind).toBe("dataCorrupted");
    expect(String(parseJson("-0"))).toBe("0");                        // a zero with a sign is zero, and is written as 0
    expect(isWellFormed("") && isWellFormed("plain") && isWellFormed("\uD83D\uDE42") && isWellFormed("a\u{1D538}b")).toBe(true);
    for (const lone of ["\uD800", "\uDC00", "a\uD83D", "\uDE42b", "\uDE42\uD83D", "\uD83D\uD83D\uDE42"]) expect(isWellFormed(lone), JSON.stringify(lone)).toBe(false);
  });

  it("base64, standard and for a URL, reads only what it writes", () => {
    // RFC 4648's vectors, section 10.
    const vectors: [string, string][] = [["", ""], ["f", "Zg=="], ["fo", "Zm8="], ["foo", "Zm9v"], ["foob", "Zm9vYg=="], ["fooba", "Zm9vYmE="], ["foobar", "Zm9vYmFy"]];
    for (const [text, spelled] of vectors) {
      expect(toBase64(utf8(text)), text).toBe(spelled);
      expect(fromBase64(spelled), spelled).toEqual(utf8(text));
      expect(toBase64Url(utf8(text)), text).toBe(spelled.replace(/=+$/, ""));
      expect(fromBase64Url(spelled.replace(/=+$/, "")), spelled).toEqual(utf8(text));
    }
    expect(toBase64(new Uint8Array([0xfb, 0xff, 0xbf]))).toBe("+/+/");
    expect(fromBase64("+/+/")).toEqual(new Uint8Array([0xfb, 0xff, 0xbf]));
    expect(fromBase64Url("-_-_")).toEqual(new Uint8Array([0xfb, 0xff, 0xbf]));
    expect(toBase64(everyByte)).toHaveLength(344);
    expect(fromBase64(toBase64(everyByte))).toEqual(everyByte);
    expect(fromBase64Url(toBase64Url(everyByte))).toEqual(everyByte);
    // No padding or too much, bits past the last byte, the other alphabet, a space, a line break, text outside ASCII.
    for (const bad of ["Zg", "Zg=", "Zg===", "Z", "Zh==", "Zm9=", "-_-_", " Zg==", "Zg==\n", "Zg==Zg==", "Z\u00E9==", "=", "===="])
      expect(fromBase64(bad), JSON.stringify(bad)).toBeNull();
    for (const bad of ["Zg==", "Z", "Zh", "Zm9", "+/+/", " Zg", "Zg\n", "Zm9vY", "Z\u00E9"]) expect(fromBase64Url(bad), JSON.stringify(bad)).toBeNull();
  });

  it("utf8 writes each scalar's own bytes", () => {
    expect([...utf8("")]).toEqual([]);
    expect([...utf8("a\u00E9\u2014\u{1F642}")]).toEqual([0x61, 0xc3, 0xa9, 0xe2, 0x80, 0x94, 0xf0, 0x9f, 0x99, 0x82]);
    expect([...utf8("e\u0301")]).toEqual([0x65, 0xcc, 0x81]);         // never normalized
  });

  it("the other forms of C0.5 are whole-string tests too", () => {
    expect(isAgentMessageId("m-1") && isAgentMessageId("m-1234567890123456789")).toBe(true);
    for (const bad of ["m-0", "m-01", "m-12345678901234567890", "m-1\n", "M-1", "m-", "m1", " m-1"]) expect(isAgentMessageId(bad), JSON.stringify(bad)).toBe(false);
    expect(isSessionId("0-0") && isSessionId("f".repeat(32) + "-" + "9".repeat(12))).toBe(true);
    for (const bad of ["48D63B54-1793914207", "48d63b54", "48d63b54-", "-1793914207", "f".repeat(33) + "-1", "48d63b54-" + "9".repeat(13), "48d63b54-1793914207\n"])
      expect(isSessionId(bad), JSON.stringify(bad)).toBe(false);
    expect(isStewardName("a-steward") && isStewardName("conductor-nix-steward") && isStewardName("a" + "-".repeat(40) + "-steward")).toBe(true);
    for (const bad of ["steward", "-steward", "nix", "Nix-steward", "nix-steward\n", "nix-steward-2", "a" + "b".repeat(41) + "-steward"])
      expect(isStewardName(bad), JSON.stringify(bad)).toBe(false);
    expect(isChannel("a") && isChannel("nix-config") && isChannel("a.b-c.d") && isChannel("0") && isChannel("a".repeat(64))).toBe(true);
    for (const bad of ["", "-a", ".a", "A", "a_b", "a--b", "a-", "a".repeat(65), "dev-fleet\n", "+dev-fleet", "dev fleet", "a\u00E9"])
      expect(isChannel(bad), JSON.stringify(bad)).toBe(false);
    for (const bad of ["7c1e2b9a40d", "7c1e2b9a40d3a", "ha", ""]) expect(isDeviceId(bad), JSON.stringify(bad)).toBe(false);
    for (const bad of ["day6-mTEWr8OgGabwfPAjg\n", "day6-mTEWr8OgGabwfPAjgA", "day6-mTEWr8OgGabwfPAj=", ""]) expect(isPairCode(bad), JSON.stringify(bad)).toBe(false);
    expect(isBundleId("0123456789abcdef".repeat(4)) && !isBundleId("a".repeat(64) + "\n") && !isBundleId("a".repeat(65)) && !isBundleId("g".repeat(64))).toBe(true);
  });

  // C0.5's decision: D- and a number of one to six digits with no leading zero, the whole string.
  it("a decision is D- and its number, whole", () => {
    for (const good of ["D-1", "D-3", "D-999999"]) expect(isDecision(good), good).toBe(true);
    for (const bad of ["D-0", "D-03", "d-3", "D-", "D-1234567", "D-3 ", "D-3\n", " D-3", "D-3/../x", "D3", "D--3", "D-3a", ""])
      expect(isDecision(bad), JSON.stringify(bad)).toBe(false);
  });

  it("a short id is cut between characters, never inside one", () => {
    // Six scalars follow the family's letter, each whole: no half of a pair is shown.
    expect(shortId("qna:\u{1F642}\u{1F642}\u{1F642}\u{1F642}\u{1F642}\u{1F642}\u{1F642}")).toBe("q-" + "\u{1F642}".repeat(6));
    expect(isWellFormed(shortId("page:abcde\u{1F642}f"))).toBe(true);
    expect(shortId("stq:a:b:c")).toBe("c");
    expect(shortId("pipe:a:b:c")).toBe("a:b");
    expect(shortId("qna:")).toBe("q-");
  });
});
