// The display digest (C5.1; the design's 7.6): the document an item's digest
// covers, its hash, and the one comparison with the digest the gateway served.
// Every expected value is C12's, the Swift test's own, a published SHA
// value, a sample's served digest, or one the gateway's own display_doc gave
// (the fixture digest_differential.json and the values beside "as the
// gateway computes it"), never made by the code under test.
import { describe, expect, it } from "vitest";
import { canonicalBytes } from "../../src/core/canonical";
import { digestDocument, digestOf, digestOfItem, formDigestDocument, sameServedDigest, servedDigestDiffers } from "../../src/core/digest";
import { toHex, utf8 } from "../../src/core/wire/hex";
import { decodeItem } from "../../src/core/wire/item";
import type { ChatInfo, Item } from "../../src/core/wire/item";
import { parseJson } from "../../src/core/wire/json";
import type { JsonObject, JsonValue } from "../../src/core/wire/json";
import { formItem, formVector } from "../support/formVectors";
import { fixture, listFiles, readText } from "../support/node";

// C12's three digests.
const D1 = "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a";
const D2 = "988654db8b6f322e746397d2c9e1001a01aa50e4f8c1f898de6e6171b0e3dd53";
const D3 = "c11494b3caf94189c5151f428d5d2b1efada0600d2cc48706d205b07e44bee53";

// C12's three inputs as the contracts print them: the text of a document, not
// a value. What is beyond ASCII is spelled with JSON's own escapes.
const D1_INPUT = String.raw`
{"v": 1, "id": "qna:2b3b5c56de32", "kind": "poll",
 "ask": "Write the migration for file (2) only, or both?",
 "options": [{"key": "1", "label": "File (2) only"},
             {"key": "2", "label": "Both files \u2014 one migration"},
             {"key": "3", "label": "Neither: leave caf\u00e9 as is"}],
 "command": null,
 "asker": {"session_id": "0a1b2c3d-1794000000", "title": "ares-pipeline", "host": "hera"},
 "router": {"row_id": "2b3b5c56de32", "question_index": 0,
            "fingerprint": "99d8d7b10cd725c95e3cd3f80421c948bb29418ccb9204daae140c10f1fc04c5"},
 "binding": null}
`;
const D2_INPUT = String.raw`
{"v": 1, "id": "stq:nix-steward:nix-4", "kind": "poll",
 "ask": "pin nixpkgs to 24.11",
 "options": [{"key": "A", "label": "pin"}, {"key": "B", "label": "follow unstable"}],
 "command": null,
 "asker": {"session_id": "5e6f7a8b-1794003600", "title": "nix-steward", "host": "hera"},
 "router": null, "binding": null}
`;
const D3_INPUT = String.raw`
{"v": 1, "id": "qna:9f3c0d1e2a4b", "kind": "yesno",
 "ask": "Do you want to proceed?",
 "options": [{"key": "1", "label": "Yes"}, {"key": "2", "label": "No"}],
 "command": {"text": "sudo systemctl restart ingest-worker && echo \"done\" > /tmp/\u00e9tat\n\tgrep -c '\\d' log \u2014 \ud835\udd38\u2028end",
             "warning": "Runs as root on andoria-08"},
 "asker": {"session_id": "c3d4e5f6-1794010000", "title": "ingest-worker-2", "host": "andoria-08"},
 "router": {"row_id": "9f3c0d1e2a4b", "question_index": 0,
            "fingerprint": "f6fb826c934fd41a8584fd5af3cf4bfa7b8f0e50eef71814cf15390175ae0bd8"},
 "binding": null}
`;

// C12's canonical text of each. In D3's the line feed, the tab, the quotes and
// the backslash are the escapes of C5.2's rule 4; U+00E9, U+2014, U+1D538 and
// U+2028 are the characters themselves.
const D1_CANONICAL = '{"ask":"Write the migration for file (2) only, or both?","asker":{"host":"hera","session_id":"0a1b2c3d-1794000000","title":"ares-pipeline"},"binding":null,"command":null,"id":"qna:2b3b5c56de32","kind":"poll","options":[{"key":"1","label":"File (2) only"},{"key":"2","label":"Both files \u2014 one migration"},{"key":"3","label":"Neither: leave caf\u00e9 as is"}],"router":{"fingerprint":"99d8d7b10cd725c95e3cd3f80421c948bb29418ccb9204daae140c10f1fc04c5","question_index":0,"row_id":"2b3b5c56de32"},"v":1}';
const D2_CANONICAL = '{"ask":"pin nixpkgs to 24.11","asker":{"host":"hera","session_id":"5e6f7a8b-1794003600","title":"nix-steward"},"binding":null,"command":null,"id":"stq:nix-steward:nix-4","kind":"poll","options":[{"key":"A","label":"pin"},{"key":"B","label":"follow unstable"}],"router":null,"v":1}';
const D3_CANONICAL = '{"ask":"Do you want to proceed?","asker":{"host":"andoria-08","session_id":"c3d4e5f6-1794010000","title":"ingest-worker-2"},"binding":null,"command":{"text":"sudo systemctl restart ingest-worker && echo \\"done\\" > /tmp/\u00e9tat\\n\\tgrep -c \'\\\\d\' log \u2014 \u{1D538}\u2028end","warning":"Runs as root on andoria-08"},"id":"qna:9f3c0d1e2a4b","kind":"yesno","options":[{"key":"1","label":"Yes"},{"key":"2","label":"No"}],"router":{"fingerprint":"f6fb826c934fd41a8584fd5af3cf4bfa7b8f0e50eef71814cf15390175ae0bd8","question_index":0,"row_id":"9f3c0d1e2a4b"},"v":1}';

// A wire sample decoded: a new item at each call, for a test to change.
function item(name: string): Item {
  return decodeItem(parseJson(fixture(name)));
}

// The item's document, which it must have.
function documentOf(subject: Item): JsonObject {
  const covered = digestDocument(subject);
  expect(covered).not.toBeNull();
  return covered as JsonObject;
}

// The bytes the item's digest hashes.
function canonical(subject: Item): Uint8Array {
  return canonicalBytes(documentOf(subject));
}

// Those bytes as the text they spell.
function canonicalText(subject: Item): string {
  return new TextDecoder().decode(canonical(subject));
}

// The document's options, in its order.
function optionsOf(subject: Item): JsonObject[] {
  const options = documentOf(subject).options;
  expect(Array.isArray(options)).toBe(true);
  return options as JsonObject[];
}

// The chat part of the discussion both Swift files bind an item to.
function boundChat(): ChatInfo {
  return { session_id: "48d63b54-1793914207", route: "discussion", binding: "9a8b7c6d5e4f3a2b1c0d9e8f", turn: "john",
    parked: false, live_line: null, quick_replies: [], last_agent_at: null };
}

describe("DisplayDigestTests.swift", () => {
  it("d1", async () => {
    expect(await digestOfItem(item("c17-poll"))).toBe(D1);
  });

  it("d2", async () => {
    expect(await digestOfItem(item("c17-steward"))).toBe(D2);
  });

  it("d3", async () => {
    expect(await digestOfItem(item("d3-permission"))).toBe(D3);
  });

  // commandOnlyForPermissionDialogs, corrected to the gateway's display_doc, which is the judge of the document
  // (the closing wave's S9): the command is covered by the command alone, whatever the item's source.
  it("theCommandIsCoveredWhateverTheItemsSource", async () => {
    const i = item("d3-permission");
    i.source = "prose-yesno";
    expect(documentOf(i).command).toEqual({ text: i.command?.text, warning: "Runs as root on andoria-08" });
    // The source is no part of the document, so this is D3 still, as the gateway computes it.
    expect(await digestOfItem(i)).toBe(D3);
  });

  // routerCardWithoutFingerprintCannotBeAnswered, corrected likewise: the gateway has a document for such a card,
  // with a null fingerprint in its router, and so has the client.
  it("aRouterCardWithoutFingerprintHasANullOneInItsRouter", async () => {
    const i = item("c17-poll");
    i.fingerprint = null;
    expect(documentOf(i).router).toEqual({ row_id: "2b3b5c56de32", question_index: 0, fingerprint: null });
    // As the gateway computes it.
    expect(await digestOfItem(i)).toBe("f47b7de00498d254cbab586d7296df1f1e8fbb3211d6f88a0431af9e298820a1");
  });

  it("withheldCannotBeAnswered", () => {
    expect(digestDocument(item("c17-positron"))).toBeNull();
  });

  it("chatBindsItsBinding", () => {
    const i = item("c17-poll");
    i.id = "chat:48d63b54-1793914207";
    i.kind = "chat";
    i.source = "discussion";
    i.options = [];
    i.native.router_id = null;
    i.chat = boundChat();
    const covered = documentOf(i);
    expect(covered.binding).toBe("9a8b7c6d5e4f3a2b1c0d9e8f");
    expect(covered.router).toBeNull();
    expect(covered.options).toEqual([]);
  });
});

describe("DisplayDigestContractTests.swift", () => {
  // The document, byte for byte

  it("theVectorsDocumentsAreC12sBytes", () => {
    const vectors: [string, string, number][] = [
      ["c17-poll", D1_CANONICAL, 497], ["c17-steward", D2_CANONICAL, 280], ["d3-permission", D3_CANONICAL, 545],
    ];
    for (const [name, expected, count] of vectors) {
      const bytes = canonical(item(name));
      expect(Array.from(bytes), name).toEqual(Array.from(utf8(expected)));
      expect(bytes.length, name).toBe(count);
    }
  });

  it("computeHashesAnyDocument", async () => {
    // C12's inputs, decoded from the contracts' text, not built from an item.
    const inputs: [string, string][] = [[D1_INPUT, D1], [D2_INPUT, D2], [D3_INPUT, D3]];
    for (const [input, digest] of inputs) expect(await digestOf(parseJson(input))).toBe(digest);
    // `{}`, as `shasum -a 256` hashes it.
    expect(await digestOf({})).toBe("44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a");
  });

  // What cannot be answered

  it("theWithheldFlagAloneDecides", async () => {
    // A withheld copy cannot be answered, even with its text still there.
    const withheld = item("c17-poll");
    withheld.withheld = true;
    expect(digestDocument(withheld)).toBeNull();
    expect(await digestOfItem(withheld)).toBeNull();
    expect(await digestOfItem(item("c17-positron"))).toBeNull();
    // A Positron item with its text in hand is answered like any other; `positron` is not in the document.
    const positron = item("c17-poll");
    positron.positron = true;
    expect(await digestOfItem(positron)).toBe(D1);
  });

  it("aFetchedPositronItemHasTheDigestOfItsText", async () => {
    // The Positron snapshot once its text set is fetched (C1.6): the digest covers that text.
    const fetched = item("c17-positron");
    fetched.withheld = false;
    fetched.asker.title = "pos-train";
    fetched.ask = "Retry the shard on gpu-7?";
    fetched.options = [
      { key: "1", label: "Retry", description: null, recommended: true, enabled: true, disabled_reason: null },
      { key: "2", label: "Skip", description: null, recommended: false, enabled: true, disabled_reason: null },
    ];
    expect(canonicalText(fetched)).toBe('{"ask":"Retry the shard on gpu-7?","asker":{"host":"hera","session_id":"9b8a7c6d-1794005000","title":"pos-train"},"binding":null,"command":null,"id":"qna:7d0e4b1c9a2f","kind":"poll","options":[{"key":"1","label":"Retry"},{"key":"2","label":"Skip"}],"router":{"fingerprint":"5f0c9d2e7b4a1c3d8e6f0a2b4c6d8e0f1a3b5c7d9e1f3a5b7c9d1e3f5a7b9c1d","question_index":0,"row_id":"7d0e4b1c9a2f"},"v":1}');
    expect(await digestOfItem(fetched)).toBe("e3ec6e04df440eb6e363e644d3fb8717365b14a0cd4b360da8c6cebfd45931d7");
  });

  // aRouterCardWithoutItsRowCannotBeAnswered, corrected to the gateway's display_doc (the closing wave's S9): the
  // router is there by native.router_id alone, so a card without its row has a document, whose router is null.
  it("aRouterCardWithoutItsRowHasNoRouter", async () => {
    const noRow = item("c17-poll");
    noRow.native.router_id = null;
    const neither = structuredClone(noRow);
    neither.fingerprint = null;
    for (const card of [noRow, neither]) {
      expect(documentOf(card).router).toBeNull();
      // As the gateway computes it: the fingerprint is covered only inside the router.
      expect(await digestOfItem(card)).toBe("212582e8727c23fcab19d4f64c745e06e6e11ba6892c3a6b490850588a4c113a");
    }
  });

  // C5.1's table, row by row

  // onlyARouterCardHasARouter, corrected likewise: the gateway does not ask what family the id is of.
  it("theRouterIsThereByTheRouterIdAlone", async () => {
    // A steward question that carried a router id would have a router in its document, and no longer digest to D2.
    const steward = item("c17-steward");
    steward.native.router_id = "2b3b5c56de32";
    steward.native.question_index = 1;
    steward.fingerprint = "99d8d7b10cd725c95e3cd3f80421c948bb29418ccb9204daae140c10f1fc04c5";
    const router = { row_id: "2b3b5c56de32", question_index: 1, fingerprint: "99d8d7b10cd725c95e3cd3f80421c948bb29418ccb9204daae140c10f1fc04c5" };
    expect(documentOf(steward).router).toEqual(router);
    expect(await digestOfItem(steward)).toBe("426e348571c01d7cf057a39c8d9aa4b8da04fcbce8ba51008ceff25036a2c925");
    // And so would a menu the scanner missed. Both digests are the gateway's.
    const missedMenu = item("c17-poll");
    missedMenu.id = "menu:0a1b2c3d-1794000000";
    expect(documentOf(missedMenu).router).toEqual({ ...router, question_index: 0 });
    expect(await digestOfItem(missedMenu)).toBe("a5a48ffc9cc17e4ce796f42f3d0db28803d4c9589b8eac1ce9f070b2005f6cda");
    // An item without a router id has none, whatever its family: this is the steward question's own D2.
    expect(documentOf(item("c17-steward")).router).toBeNull();
    expect(await digestOfItem(item("c17-steward"))).toBe(D2);
  });

  // theQuestionIndexIsTheCurrentStepsAndZeroWhenUnset, corrected likewise: the index is covered as it stands.
  it("theQuestionIndexIsTheCurrentStepsAsItStands", async () => {
    // A form's third question.
    const step = item("c17-poll");
    step.native.question_index = 2;
    expect(documentOf(step).router).toEqual({
      row_id: "2b3b5c56de32", question_index: 2,
      fingerprint: "99d8d7b10cd725c95e3cd3f80421c948bb29418ccb9204daae140c10f1fc04c5",
    });
    expect(await digestOfItem(step)).toBe("c4b22418500e65f9b2c470c56c026ca53f3aecfc46ce2b0eb4c3c635abef4740");
    // An unset index is null in the document, as the gateway writes it, and so not D1.
    const unset = item("c17-poll");
    unset.native.question_index = null;
    expect(documentOf(unset).router).toEqual({
      row_id: "2b3b5c56de32", question_index: null,
      fingerprint: "99d8d7b10cd725c95e3cd3f80421c948bb29418ccb9204daae140c10f1fc04c5",
    });
    expect(await digestOfItem(unset)).toBe("09937cdc81dc73d9b79f9d5a25985c370f104095aeb6fc2d65e6ee30cfcbcf12");
  });

  it("theCommandIsItsTextAndWarningOnly", async () => {
    const text = item("d3-permission").command?.text;
    expect(typeof text).toBe("string");
    // "command clipped" is shown, but C5.1 covers only the text and the warning.
    const clipped = item("d3-permission");
    if (clipped.command !== null) clipped.command.clipped = true;
    expect(clipped.command?.clipped).toBe(true);
    expect(await digestOfItem(clipped)).toBe(D3);
    const noWarning = item("d3-permission");
    if (noWarning.command !== null) noWarning.command.warning = null;
    expect(documentOf(noWarning).command).toEqual({ text, warning: null });
    // A permission dialog without a command shows none.
    const noCommand = item("d3-permission");
    noCommand.command = null;
    expect(documentOf(noCommand).command).toBeNull();
  });

  it("optionsAreKeysAndLabelsInTheItemsOrder", async () => {
    // The description, the star and whether an option is enabled are shown, but C5.1 covers only keys and labels.
    const restyled = item("c17-poll");
    expect(restyled.options).toHaveLength(3);
    for (const option of restyled.options ?? []) {
      option.description = null;
      option.recommended = !option.recommended;
      option.enabled = false;
      option.disabled_reason = "Needs the pane for now";
    }
    expect(await digestOfItem(restyled)).toBe(D1);
    const reversed = item("c17-poll");
    reversed.options?.reverse();
    expect(optionsOf(reversed).map((option) => option.key)).toEqual(["3", "2", "1"]);
    // A label the item lacks is `null`, and an item without options has `[]`.
    const unlabeled = item("c17-poll");
    const first = unlabeled.options?.[0];
    expect(first).toBeDefined();
    if (first !== undefined) first.label = null;
    expect(optionsOf(unlabeled)[0]).toEqual({ key: "1", label: null });
    const none = item("c17-poll");
    none.options = [];
    expect(documentOf(none).options).toEqual([]);
    // Options that are null are a withheld item's (C1.1). The gateway has no document for an item that is not
    // withheld and has none, and neither has the client (the closing wave's S9).
    none.options = null;
    expect(digestDocument(none)).toBeNull();
    expect(await digestOfItem(none)).toBeNull();
  });

  it("aGatewayNoticeHasNullForWhatItLacks", async () => {
    // C11.8's scanner notice: the gateway's own, so it has no session and no title, and every key is still there.
    const notice = item("c17-poll");
    notice.id = "pipe:scanner-silent:1";
    notice.kind = "notice";
    notice.source = "pipeline";
    notice.ask = "Scanner has not completed a pass for 5 min";
    notice.options = [];
    notice.asker.session_id = null;
    notice.asker.title = null;
    notice.native.router_id = null;
    notice.native.question_index = null;
    notice.fingerprint = null;
    expect(canonicalText(notice)).toBe('{"ask":"Scanner has not completed a pass for 5 min","asker":{"host":"hera","session_id":null,"title":null},"binding":null,"command":null,"id":"pipe:scanner-silent:1","kind":"notice","options":[],"router":null,"v":1}');
    expect(await digestOfItem(notice)).toBe("cc950f1252a1953da848c792995dd8b548ec90e5f0af91743826ca6bb4527e32");
  });

  it("aChatIsBoundByItsBindingAlone", async () => {
    const chat = item("c17-poll");
    chat.id = "chat:48d63b54-1793914207";
    chat.kind = "chat";
    chat.source = "discussion";
    chat.ask = "Shall I also migrate the 2025 archive now?";
    chat.options = [];
    chat.asker.session_id = "48d63b54-1793914207";
    chat.native.router_id = null;
    chat.native.question_index = null;
    // C1.1: a chat's fingerprint is the discussion it is bound to, but only `binding` is in the document.
    chat.fingerprint = "9a8b7c6d5e4f3a2b1c0d9e8f";
    const info = boundChat();
    chat.chat = info;
    expect(canonicalText(chat)).toBe('{"ask":"Shall I also migrate the 2025 archive now?","asker":{"host":"hera","session_id":"48d63b54-1793914207","title":"ares-pipeline"},"binding":"9a8b7c6d5e4f3a2b1c0d9e8f","command":null,"id":"chat:48d63b54-1793914207","kind":"chat","options":[],"router":null,"v":1}');
    expect(await digestOfItem(chat)).toBe("b2ee7c169c1baacfe1a5bf205997e9effb8d338da496120a04d17dcc250e4ff4");
    // No open question and no binding.
    chat.ask = null;
    info.binding = null;
    expect(canonicalText(chat)).toBe('{"ask":null,"asker":{"host":"hera","session_id":"48d63b54-1793914207","title":"ares-pipeline"},"binding":null,"command":null,"id":"chat:48d63b54-1793914207","kind":"chat","options":[],"router":null,"v":1}');
    expect(await digestOfItem(chat)).toBe("44b11a74fcaca87238ed9bfdbeed25e5d7e4b825421c72ae95cbed728c9e1981");
  });

  // Hex

  it("digestHexMatchesPublishedValues", async () => {
    // digestOf's hashing, crypto.subtle's SHA-256 written by toHex, on known bytes: no document's canonical bytes are
    // none, or the three of "abc" without its quotes, so the two steps are taken here as digestOf takes them.
    const hashed = async (bytes: Uint8Array<ArrayBuffer>) => toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
    // SHA-256 of nothing, and FIPS 180-2's SHA-256 of "abc"; Python's hashlib gives the same.
    expect(await hashed(new Uint8Array(0))).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(await hashed(utf8("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    // And digestOf's own: the document "abc" is the five bytes of "abc" in its quotes, as `shasum -a 256` hashes them.
    expect(new TextDecoder().decode(canonicalBytes("abc"))).toBe('"abc"');
    expect(await digestOf("abc")).toBe("6cc43f858fbb763301637b5af970e2a46b46f461f27e5a0f41e009c59b827b25");
  });
});

describe("the digest and what the gateway served", () => {
  it("item_d1 has D1's digest", async () => {
    const item = decodeItem(parseJson(readText("test/fixtures/digest/item_d1.json")));
    expect(await digestOfItem(item)).toBe("3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a");
  });

  it("everyWireSampleHasTheDigestItCarries", async () => {
    // The 31 samples that are items, as the item's own test lists them.
    const names = ["answered", "c17-poll", "c17-poll-r6", "c17-positron", "c17-positron-r6", "c17-steward", "chat-dialogs", "chat-discussion",
      "chat-handover", "clio-menu", "clio-notice", "d3-permission", "declared-chat", "declared-menu", "declared-poll", "declared-poll-routine",
      "fleet-chat", "fleet-notice-stall", "history-decision", "history-noise", "history-read", "notice-stall", "page-held", "permission-r8",
      "prose-chat", "prose-page", "prose-yesno", "prose-yesno-chat", "steward-nix-ready", "steward-ready", "withdrawn-pane"];
    expect(names.length).toBe(31);
    // The two whose text is withheld have no document, and nothing of theirs is compared.
    const withheld = ["c17-positron", "c17-positron-r6"];
    let compared = 0;
    for (const name of names) {
      const raw = parseJson(fixture(name)) as { [k: string]: JsonValue };
      const sample = decodeItem(raw);
      if (withheld.includes(name)) {
        expect(digestDocument(sample), name).toBeNull();
      } else {
        expect(raw.display_digest, name).toMatch(/^[0-9a-f]{64}$/);
        expect(await digestOfItem(sample), name).toBe(raw.display_digest);
        compared += 1;
      }
      expect(await servedDigestDiffers(sample), name).toBe(false);
    }
    expect(compared).toBe(29);
  });

  it("a digest that differs is seen", async () => {
    const item = decodeItem(parseJson(fixture("c17-poll")));
    expect(await servedDigestDiffers({ ...item, ask: item.ask + " " })).toBe(true);
  });

  // What W2 needs of the digest (its plan's row N3): CC-12's "Changed" is two
  // served digests that differ, which a withheld snapshot has too though it
  // has no document.
  it("sameServedDigest compares what hera served and hands back no value", () => {
    const a = item("c17-poll");
    expect(sameServedDigest(a, { ...a, rev: a.rev + 1, marks: { ...a.marks, still_open: true } })).toBe(true);
    expect(sameServedDigest(a, { ...a, display_digest: "0".repeat(64) })).toBe(false);
    expect(sameServedDigest(item("c17-poll"), item("c17-steward"))).toBe(false);
    // A withheld item is compared like any other, by what was served with it.
    const withheld = item("c17-positron");
    expect(digestDocument(withheld)).toBeNull();
    expect([sameServedDigest(withheld, { ...withheld, rev: withheld.rev + 1 }), sameServedDigest(withheld, { ...withheld, display_digest: "0".repeat(64) })]).toEqual([true, false]);
  });

  it("the document takes its strings as they came, never normalized", async () => {
    const item = decodeItem(parseJson(fixture("c17-poll")));
    const composed = await digestOfItem({ ...item, ask: "caf\u00e9" }), decomposed = await digestOfItem({ ...item, ask: "cafe\u0301" });
    expect(composed).not.toBe(decomposed);
  });
});

// The closing wave's S9 (the whole-branch review, bytes 3): the document is
// the gateway's display_doc on every shape, those its shapers do not make
// today included. test/support/digest_differential.py made the fixture with
// the gateway's own Python (web/README.md says how).
describe("the gateway's own documents (digest_differential.json)", () => {
  type Op = ["set", (string | number)[], JsonValue] | ["delete", (string | number)[]] | ["replace", JsonValue];
  interface Row { sample: string; change: string; ops: Op[]; doc: string | null; digest: string | null; refused: string | null }

  // The sample after the row's steps, as the script applied them.
  function changedBy(sample: JsonValue, ops: Op[]): JsonValue {
    let result = structuredClone(sample);
    for (const op of ops) {
      if (op[0] === "replace") {
        result = structuredClone(op[1]);
        continue;
      }
      const path = op[1];
      let holder = result as { [key: string | number]: JsonValue };
      for (const key of path.slice(0, -1)) holder = holder[key] as { [key: string | number]: JsonValue };
      const last = path.at(-1) ?? "";
      if (op[0] === "set") holder[last] = structuredClone(op[2]);
      else delete holder[last];
    }
    return result;
  }

  const rows = JSON.parse(readText("test/fixtures/digest_differential.json")) as Row[];

  it("theDocumentIsTheGatewaysOnEveryShape", async () => {
    expect(rows.length).toBeGreaterThanOrEqual(300);
    let same = 0, none = 0;
    for (const row of rows) {
      const label = row.sample + ": " + row.change;
      const subject = decodeItem(changedBy(JSON.parse(fixture(row.sample)) as JsonValue, row.ops));
      const covered = digestDocument(subject);
      if (row.doc === null) {
        // Where the gateway has no document, the client has none, and the item cannot be answered.
        expect(covered, label).toBeNull();
        expect(await digestOfItem(subject), label).toBeNull();
        none += 1;
      } else {
        expect(covered, label).not.toBeNull();
        expect(toHex(canonicalBytes(covered)), label).toBe(row.doc);
        expect(await digestOfItem(subject), label).toBe(row.digest);
        same += 1;
      }
    }
    expect([same, none]).toEqual([300, 38]);
  });

  it("theFixtureHoldsEverySampleAndTheShapesTheGatewayDoesNotMakeToday", () => {
    // Every wire sample that is an item is there as served, by the directory and not by a list.
    const items = listFiles("test/fixtures/wire").map((file) => file.replace(/\.json$/, "")).filter((name) => {
      const sample = JSON.parse(fixture(name)) as JsonValue;
      return typeof sample === "object" && sample !== null && !Array.isArray(sample) && "display_digest" in sample && "asker" in sample;
    });
    const served = rows.filter((row) => row.change === "as served");
    expect(served.map((row) => row.sample)).toEqual(items);
    expect(items.length).toBe(31);
    // Each one that is not withheld carries the digest of the gateway's document.
    for (const row of served) {
      const sample = JSON.parse(fixture(row.sample)) as { withheld: boolean; display_digest: string };
      if (sample.withheld) expect([row.doc, row.refused], row.sample).toEqual([null, "ValueError"]);
      else expect(row.digest, row.sample).toBe(sample.display_digest);
    }
    // The three shapes of the review's finding, and the two where the gateway has no document.
    const changes = new Set(rows.map((row) => row.change));
    for (const change of ["a command on an item of another source", "a command on an item that had none", "the question index null",
      "a router id on an item that is no card", "a router id alone on an item that is no card", "the router id null", "the fingerprint null",
      "the options null on an item that is not withheld", "the withheld flag alone", "the gateway's own withheld form"])
      expect(changes.has(change), change).toBe(true);
    expect(rows.filter((row) => row.refused === "TypeError").every((row) => row.change === "the options null on an item that is not withheld")).toBe(true);
  });
});

// The digest of a form answered whole (C8.30; the forms' design, A2), against the gateway's vector file: the canonical text and the digest are the file's.
describe("the form's digest", () => {
  // The digest of the form's document, as the flow takes it of the version he answered; null where the item says no questions.
  async function formDigestOfItem(item: Item): Promise<string | null> {
    const covered = formDigestDocument(item);
    return covered === null ? null : digestOf(covered);
  }

  it("theDocumentAndItsDigestAreTheGatewaysForAnEventAndForTheWholeRead", async () => {
    for (const name of ["claude", "pi"] as const) {
      const vector = formVector(name);
      for (const served of ["event", "whole"] as const) {
        const item = decodeItem(vector[served]), document = formDigestDocument(item);
        expect(document, name + " " + served).not.toBeNull();
        expect(new TextDecoder().decode(canonicalBytes(document as JsonValue)), name + " " + served).toBe(vector.canonical);
        expect(await formDigestOfItem(item), name + " " + served).toBe(vector.digest);
      }
      // The write the file holds for it carries that digest, and the display digest the page computes of the item.
      const write = vector.write as JsonObject, form = write["form"] as JsonObject;
      expect([form["digest"], write["display_digest"]]).toEqual([vector.digest, await digestOfItem(decodeItem(vector.whole))]);
    }
  });

  it("everyOptionIsCoveredADisabledOneTooAndNoContextRiskOrAnswer", async () => {
    const pi = formItem("pi", "whole"), questions = pi.form?.questions ?? [];
    const digest = await formDigestOfItem(pi);
    const withQuestions = (changed: typeof questions): Item => ({ ...pi, form: { step: 2, steps: 3, review: false, questions: changed } });
    const first = questions[0], second = questions[1];
    if (first === undefined || second === undefined) throw new Error("the vector has two questions");
    // Not covered: a context, a risk, what was answered, a description, the step.
    const same = withQuestions([{ ...first, context: "OTHER", risk: "risky", done: false, answered: null, options: first.options.map((option) => ({ ...option, description: "OTHER" })) }, second]);
    expect(await formDigestOfItem(same)).toBe(digest);
    expect(await formDigestOfItem({ ...pi, form: { step: 1, steps: 3, review: false, questions } })).toBe(digest);
    // Covered: a question's words, a label, a key, the order, `select`, `typed`, the id; and a disabled option is in it as an enabled one is.
    const others: Item[] = [
      withQuestions([{ ...first, ask: "Which basket?" }, second]),
      withQuestions([first, { ...second, options: second.options.map((option, at) => (at === 1 ? { ...option, label: "Burn it" } : option)) }]),
      withQuestions([first, { ...second, options: second.options.map((option, at) => (at === 1 ? { ...option, key: "3" } : option)) }]),
      withQuestions([first, { ...second, options: [...second.options].reverse() }]),
      withQuestions([second, first]),
      withQuestions([{ ...first, select: "many" }, second]),
      withQuestions([first, { ...second, typed: false }]),
      { ...pi, id: "page:" + "0".repeat(32) },
      withQuestions([first, { ...second, options: second.options.slice(0, 1) }]),
    ];
    for (const [at, other] of others.entries()) expect(await formDigestOfItem(other), String(at)).not.toBe(digest);
    const disabled = withQuestions([first, { ...second, options: second.options.map((option) => ({ ...option, enabled: false, disabled_reason: "Answer at the terminal" })) }]);
    expect(await formDigestOfItem(disabled)).toBe(digest);
  });

  it("anItemThatSaysNoQuestionsHasNoSuchDocument", async () => {
    // A withheld Positron form, one at its review, one answered a step at a time, and an item that is no form.
    expect(formDigestDocument(formItem("positron", "event"))).toBeNull();
    expect(formDigestDocument({ ...formItem("positron", "whole"), withheld: true })).toBeNull();
    expect(formDigestDocument(formItem("pi", "whole", { form: { step: 3, steps: 3, review: true, questions: null } }))).toBeNull();
    expect(formDigestDocument(decodeItem(parseJson(fixture("c17-poll"))))).toBeNull();
    expect(await formDigestOfItem(formItem("positron", "event"))).toBeNull();
    // The Positron form read whole has the file's digest, as the gateway computes it of the record.
    expect(await formDigestOfItem(formItem("positron", "whole"))).toBe(formVector("positron").digest);
  });
});
