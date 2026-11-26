// The audit chain as the device checks it at every sync (C4.5, C2.4; the
// design's 5.5): one link, and a page's records verified from a checkpoint or
// from the audit's base. A test in a block named for a Swift file is that
// file's test translated; the others are this client's own. Every expected
// hash is C12's vector A1, one of the Swift file's own (each held here to the
// hash of its record's canonical JSON), or one of the helper's history, which
// links by Node's own SHA-256 and never by the code under test.
import { beforeAll, describe, expect, it } from "vitest";
import { canonicalBytes } from "../../../src/core/canonical";
import { chainPruned } from "../../../src/core/security/alarms";
import { GENESIS, START, link, verified, verify } from "../../../src/core/security/audit";
import type { AuditCheckpoint } from "../../../src/core/security/audit";
import type { AuditBase, AuditSummary } from "../../../src/core/wire/sync";
import { sha256Hex } from "../../support/node";
import { A1, auditPage, chain } from "../../support/security";

// Two more links after A1's, of AuditContractTests.swift: over the SHA-256 of
// {"op":"answer","seq":3} and of {"op":"message","seq":4}.
const B3 = "a8b1180f545a3faadac1dcea7fd747c47df219bb5008b0700e4d9b68761ac11f";
const H3 = "23b1842e4f306ce1bb629f2de3f102f56f35d4f071bf0dc038b5c568079e3276";
const B4 = "ff8ceda1b50bddc5921e6c4b26c7513487cac705c69816f90f22fc39fa5f4860";
const H4 = "dbc9d78b131b41274fd322326cef371895a9c606948f8defd8ba42599fb524ec";

function rec(seq: number, body: string, hash: string, op = "answer"): AuditSummary {
  return { seq, body_sha256: body, hash, op, device_id: null, answer_id: null, message_id: null, write_id: null };
}

function ok(seq: number, hash: string): unknown {
  return { type: "ok", checkpoint: { seq, hash } };
}

const R1 = rec(1, A1.b1, A1.h1, "pair");
const R2 = rec(2, A1.b2, A1.h2);
const R3 = rec(3, B3, H3);
const R4 = rec(4, B4, H4, "message");

describe("AuditTests.swift", () => {
  it("vectorA1", async () => {                               // C12
    expect(sha256Hex(canonicalBytes({ op: "pair", seq: 1 }))).toBe(A1.b1);
    expect(sha256Hex(canonicalBytes({ op: "answer", seq: 2 }))).toBe(A1.b2);
    expect(await link(GENESIS, A1.b1)).toBe(A1.h1);
    expect(await link(A1.h1, A1.b2)).toBe(A1.h2);
    const records = [rec(1, A1.b1, A1.h1), rec(2, A1.b2, A1.h2)];
    expect(await verify(records, START, null, 2)).toEqual({ type: "ok", checkpoint: { seq: 2, hash: A1.h2 } });
    expect(await verify([records[1]!], { seq: 1, hash: A1.h1 }, null, 2)).toEqual({ type: "ok", checkpoint: { seq: 2, hash: A1.h2 } });
  });

  it("rewritesAndGapsBreak", async () => {
    expect(await verify([rec(1, A1.b1, A1.h1), rec(2, A1.b2, A1.h1)], START, null, null)).toEqual({ type: "broken", atSeq: 2 });
    expect(await verify([rec(3, A1.b1, A1.h1)], START, null, null)).toEqual({ type: "broken", atSeq: 3 });
  });
});

describe("AuditBaseTests.swift", () => {
  // The Swift file's own time, at which its alarms are raised.
  const AT = "2026-11-07T22:20:05.311Z";
  // One history from genesis to seq 905, as the Swift file's own.
  let history: AuditSummary[] = [];
  beforeAll(async () => {
    history = await chain(1, 905);
  });
  const records = (from: number, to: number): AuditSummary[] => history.slice(from - 1, to);
  const checkpoint = (seq: number): AuditCheckpoint => ({ seq, hash: history[seq - 1]!.hash });
  const base = (seq: number): AuditBase => ({ seq, hash: history[seq - 1]!.hash });

  it("theHistoryLinksFromGenesis", async () => {
    expect(history.map((record) => record.seq)).toEqual(Array.from({ length: 905 }, (_, index) => index + 1));
    expect(await verify(records(1, 905), START, null, null)).toEqual({ type: "ok", checkpoint: checkpoint(905) });
  });

  it("aPrunePastTheCheckpointRaisesItsAlarmBeforeGoingOnFromTheBase", async () => {
    // A device verified to 900, then record 901 was removed and the base set
    // to (901, H901). The page starts at 902 and links to the base.
    const verdict = await verify(records(902, 903), checkpoint(900), base(901), null);
    expect(verdict).toEqual({ type: "prunedPastCheckpoint", seq: 900, then: { type: "ok", checkpoint: checkpoint(903) } });
    // The alarm that verdict raises, of the seq it carries.
    const seq = verdict.type === "prunedPastCheckpoint" ? verdict.seq : -1;
    const alarm = chainPruned(seq, AT);
    expect([alarm.id, alarm.text]).toEqual(["chain:900", "The audit was pruned past this device's checkpoint at record 900."]);
    // Without a base, the same page is a gap after the checkpoint.
    expect(await verify(records(902, 903), checkpoint(900), null, null)).toEqual({ type: "broken", atSeq: 902 });
  });

  it("aCheckpointOfZeroStartsAtTheBaseSilently", async () => {
    expect(await verify(records(902, 903), START, base(901), null)).toEqual({ type: "ok", checkpoint: checkpoint(903) });
    expect(await verify([], START, base(901), null)).toEqual({ type: "ok", checkpoint: checkpoint(901) });
    expect(await verify(records(902, 903), START, { seq: 901, hash: GENESIS }, null)).toEqual({ type: "broken", atSeq: 902 });
  });

  it("aFarPruneRaisesTheAlarmOnceAndGoesOnFromTheBase", async () => {
    const verdict = await verify(records(501, 502), checkpoint(10), base(500), null);
    expect(verdict).toEqual({ type: "prunedPastCheckpoint", seq: 10, then: { type: "ok", checkpoint: checkpoint(502) } });
    // The alarm that verdict raises, of the seq it carries: its id and its kind are a break's.
    const seq = verdict.type === "prunedPastCheckpoint" ? verdict.seq : -1;
    expect(chainPruned(seq, AT)).toStrictEqual({ id: "chain:10", kind: "chainBroken", text: "The audit was pruned past this device's checkpoint at record 10.",
      raised_at: AT, acknowledged_at: null, device_id: null, adopt: null });
    // Going on from the base: an empty page moves the checkpoint to the base,
    // and a page that does not link to the base's hash breaks at its first
    // record, after the alarm.
    expect(await verify([], checkpoint(10), base(500), null))
      .toEqual({ type: "prunedPastCheckpoint", seq: 10, then: { type: "ok", checkpoint: checkpoint(500) } });
    expect(await verify(records(501, 502), checkpoint(10), { seq: 500, hash: checkpoint(499).hash }, null))
      .toEqual({ type: "prunedPastCheckpoint", seq: 10, then: { type: "broken", atSeq: 501 } });
    // The smallest prune past a checkpoint: one record above it.
    expect(await verify(records(3, 3), checkpoint(1), base(2), null))
      .toEqual({ type: "prunedPastCheckpoint", seq: 1, then: { type: "ok", checkpoint: checkpoint(3) } });
  });

  it("aBaseAtOrBelowTheCheckpointNeverSkipsARecord", async () => {
    // Record 901 removed after the checkpoint: a break at the next record,
    // whatever base hera sends at or below 900.
    const bases: AuditBase[] = [base(900), base(899), { seq: 900, hash: checkpoint(901).hash }, { seq: 0, hash: GENESIS }];
    for (const one of bases) {
      expect(await verify(records(902, 903), checkpoint(900), one, null), JSON.stringify(one)).toEqual({ type: "broken", atSeq: 902 });
      expect(await verify(records(901, 903), checkpoint(900), one, null), JSON.stringify(one)).toEqual({ type: "ok", checkpoint: checkpoint(903) });
    }
  });
});

describe("AuditContractTests.swift", () => {
  it("vectorA1sBodiesAreCanonicalJSONAndEachLinkHoldsAlone", async () => {
    const pair = canonicalBytes({ seq: 1, op: "pair" });
    const answer = canonicalBytes({ seq: 2, op: "answer" });
    expect(new TextDecoder().decode(pair)).toBe('{"op":"pair","seq":1}');
    expect([sha256Hex(pair), sha256Hex(answer)]).toEqual([A1.b1, A1.b2]);
    expect(GENESIS).toBe(A1.h0);
    expect(GENESIS).toBe("0".repeat(64));
    expect(START).toEqual({ seq: 0, hash: A1.h0 });
    expect(await link(A1.h1, A1.b2)).toBe(A1.h2);
    expect(await link(A1.h2, B3)).toBe(H3);
    expect(await link(H3, B4)).toBe(H4);
    // The file's two further bodies are what its comment says they are.
    expect([sha256Hex(canonicalBytes({ op: "answer", seq: 3 })), sha256Hex(canonicalBytes({ op: "message", seq: 4 }))]).toEqual([B3, B4]);
  });

  it("verificationGoesOnFromAStoredCheckpoint", async () => {
    expect(await verify([R1, R2, R3, R4], START, null, null)).toEqual(ok(4, H4));
    expect(await verify([R3, R4], { seq: 2, hash: A1.h2 }, null, null)).toEqual(ok(4, H4));
    expect(await verify([R2], { seq: 1, hash: A1.h1 }, null, null)).toEqual(ok(2, A1.h2));
    // A page without records leaves the checkpoint where it was.
    expect(await verify([], { seq: 2, hash: A1.h2 }, null, null)).toEqual(ok(2, A1.h2));
    expect(await verify([], START, null, null)).toEqual(ok(0, A1.h0));
  });

  it("everyBreakNamesTheFirstRecordThatBreaks", async () => {
    const afterTwo: AuditCheckpoint = { seq: 2, hash: A1.h2 };
    const elsewhere = await link(A1.h1, B3);
    expect(elsewhere).toMatch(/^[0-9a-f]{64}$/);
    const cases: [string, AuditSummary[], AuditCheckpoint, number][] = [
      ["the first record's hash", [rec(1, A1.b1, A1.h2)], START, 1],
      ["a rewritten body", [R1, rec(2, A1.b1, A1.h2)], START, 2],
      ["a record that extends another history", [R1, R2, rec(3, B3, elsewhere)], START, 3],
      // Gaps whose links hold, so that only the seq can break them.
      ["a gap in the middle", [R1, rec(3, B3, elsewhere)], START, 3],
      ["a gap after a checkpoint", [rec(4, B3, H3)], afterTwo, 4],
      ["a gap at the end", [R1, R2, R4], START, 4],
      ["a repeat", [R1, R1], START, 1],
      ["a record already verified", [R2, R3], afterTwo, 2],
      ["a step back", [R1], afterTwo, 1],
      ["a checkpoint off the chain", [R3], { seq: 2, hash: A1.h1 }, 3],
      ["a break after a good record", [R3, rec(4, B4, H3)], afterTwo, 4],
    ];
    expect(cases).toHaveLength(11);
    for (const [name, records, from, seq] of cases) {
      expect(await verify(records, from, null, null), name).toEqual({ type: "broken", atSeq: seq });
    }
  });

  it("aHashInAnyOtherSpellingBreaks", async () => {
    for (const bad of [A1.b1.toUpperCase(), "0x" + A1.b1.slice(2), A1.b1 + " ", A1.b1.slice(1), ""]) expect(await link(GENESIS, bad), bad).toBe("");
    expect(await verify([rec(1, A1.b1, A1.h1.toUpperCase())], START, null, 1)).toEqual({ type: "broken", atSeq: 1 });
    // The Swift file's six spellings, on either side of a link and as a record's body.
    const spellings = ["", A1.b1.toUpperCase(), A1.b1.slice(0, -2), A1.b1 + "00", "0x" + A1.b1.slice(2), " " + A1.b1.slice(1)];
    for (const spelling of spellings) {
      expect(await link(spelling, A1.b1), spelling).toBe("");
      expect(await link(GENESIS, spelling), spelling).toBe("");
      expect(await verify([rec(1, spelling, A1.h1)], START, null, null), spelling).toEqual({ type: "broken", atSeq: 1 });
    }
    // The record's own hash in capitals, and hashes that cannot be computed: an empty link is never a match.
    expect(await verify([R1, rec(2, A1.b2, A1.h2.toUpperCase())], START, null, null)).toEqual({ type: "broken", atSeq: 2 });
    expect(await verify([rec(1, "", "")], START, null, null)).toEqual({ type: "broken", atSeq: 1 });
    expect(await verify([rec(1, A1.b1, "")], { seq: 0, hash: "" }, null, null)).toEqual({ type: "broken", atSeq: 1 });
  });

  it("aSeqAtTheEdgeOfIntBreaksWithoutTrapping", async () => {
    // Where the Swift's Int.max + 1 would wrap, a number's next is no safe
    // integer: 2 ** 53 is its own successor's equal, so a record from genesis
    // would link there if the next seq were computed without the check.
    const top: AuditCheckpoint = { seq: Number.MAX_SAFE_INTEGER, hash: GENESIS };
    for (const seq of [2 ** 53, Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, 0, 1, -1]) {
      expect(await verify([rec(seq, A1.b1, A1.h1)], top, null, null), String(seq)).toEqual({ type: "broken", atSeq: seq });
    }
    expect(await verify([rec(2 ** 53, A1.b1, A1.h1)], START, { seq: Number.MAX_SAFE_INTEGER, hash: GENESIS }, null))
      .toEqual({ type: "broken", atSeq: 2 ** 53 });
    expect(await verify([rec(-1, A1.b1, A1.h1)], START, null, null)).toEqual({ type: "broken", atSeq: -1 });
    // The edge is the last safe integer and no earlier: the step onto it holds.
    expect(await verify([rec(Number.MAX_SAFE_INTEGER, A1.b1, A1.h1)], { seq: Number.MAX_SAFE_INTEGER - 1, hash: GENESIS }, null, null))
      .toEqual(ok(Number.MAX_SAFE_INTEGER, A1.h1));
  });

  it("verificationStartsFromBaseWhenTheCheckpointIsBelowIt", async () => {
    const base: AuditBase = { seq: 2, hash: A1.h2 };
    expect(await verify([R3, R4], START, base, null)).toEqual(ok(4, H4));
    // A checkpoint above 0 that the prune passed also goes on from the base, inside the alarm's verdict (C2.4).
    expect(await verify([R3], { seq: 1, hash: A1.h1 }, base, null)).toEqual({ type: "prunedPastCheckpoint", seq: 1, then: ok(3, H3) });
    // Without the base, the same page is a gap; with no records, the checkpoint moves up to the base.
    expect(await verify([R3, R4], START, null, null)).toEqual({ type: "broken", atSeq: 3 });
    expect(await verify([], START, base, null)).toEqual(ok(2, A1.h2));
    // Pruned records cannot come back, and a base off the chain breaks at the first record after it.
    expect(await verify([R1, R2, R3], START, base, null)).toEqual({ type: "broken", atSeq: 1 });
    expect(await verify([R3], START, { seq: 2, hash: A1.h1 }, null)).toEqual({ type: "broken", atSeq: 3 });
    // The base before any prune is the start itself.
    expect(await verify([R1, R2], START, { seq: 0, hash: GENESIS }, null)).toEqual(ok(2, A1.h2));
  });

  it("aBaseAtOrBelowTheCheckpointIsNotUsed", async () => {
    // At the checkpoint's own seq, the checkpoint's hash is the one the next record must link to.
    expect(await verify([R3], { seq: 2, hash: A1.h2 }, { seq: 2, hash: A1.h1 }, null)).toEqual(ok(3, H3));
    const afterThree: AuditCheckpoint = { seq: 3, hash: H3 };
    const below: AuditBase = { seq: 2, hash: A1.h2 };
    expect(await verify([R4], afterThree, below, null)).toEqual(ok(4, H4));
    expect(await verify([R3], afterThree, below, null)).toEqual({ type: "broken", atSeq: 3 });
    expect(await verify([], afterThree, below, null)).toEqual(ok(3, H3));
  });
});

describe("the chain, this client's own cases (C4.5, C2.4)", () => {
  it("aLinkIsOverTheRawBytesNotTheHexText", async () => {
    expect(await link(GENESIS, A1.b1)).not.toBe(sha256Hex(GENESIS + A1.b1));
  });

  it("anAuditThatEndsBeforeTheCheckpointIsNoBreak", async () => {
    const h = A1.h2;
    expect(await verify([], { seq: 905, hash: h }, null, 412)).toEqual({ type: "endsBeforeCheckpoint", seq: 905 });
    // Whatever the records, and before the base is read: a head that low extends nothing the device verified.
    expect(await verify([rec(413, A1.b1, A1.h1)], { seq: 905, hash: h }, null, 412)).toEqual({ type: "endsBeforeCheckpoint", seq: 905 });
    expect(await verify([R3], { seq: 1, hash: A1.h1 }, { seq: 2, hash: A1.h2 }, 0)).toEqual({ type: "endsBeforeCheckpoint", seq: 1 });
    // A head at the checkpoint, or none, is no rewind.
    expect(await verify([], { seq: 905, hash: h }, null, 905)).toEqual(ok(905, h));
    expect(await verify([], { seq: 905, hash: h }, null, null)).toEqual(ok(905, h));
    expect(await verify([], START, null, 0)).toEqual(ok(0, A1.h0));
  });

  // What John's Acknowledge of a break adopts is the record the chain broke
  // at (J50; W7's Task 47): the check gives it beside its verdict, which
  // names the record's seq alone, and gives none where the verdict holds no
  // break.
  it("theCheckNamesTheRecordItBrokeAt", async () => {
    const second = rec(2, A1.b2, A1.h1);
    const found = await verified([rec(1, A1.b1, A1.h1), second], START, null, null);
    expect(found.verdict).toEqual({ type: "broken", atSeq: 2 });
    expect(found.broken).toBe(second);
    // A chain that holds, and an audit that ends before the checkpoint, whatever its records: no record broke.
    expect(await verified([R1, R2], START, null, 2)).toEqual({ verdict: ok(2, A1.h2), broken: null });
    expect(await verified([rec(413, A1.b1, A1.h1)], { seq: 905, hash: A1.h2 }, null, 412)).toEqual({ verdict: { type: "endsBeforeCheckpoint", seq: 905 }, broken: null });
    // A prune past the checkpoint whose remainder breaks: the remainder's record, inside the prune's verdict; and none where the remainder holds.
    const remainder = rec(3, B3, A1.h1);
    const pruned = await verified([remainder], { seq: 1, hash: A1.h1 }, { seq: 2, hash: A1.h2 }, null);
    expect(pruned.verdict).toEqual({ type: "prunedPastCheckpoint", seq: 1, then: { type: "broken", atSeq: 3 } });
    expect(pruned.broken).toBe(remainder);
    expect(await verified([R3], { seq: 1, hash: A1.h1 }, { seq: 2, hash: A1.h2 }, null)).toEqual({ verdict: { type: "prunedPastCheckpoint", seq: 1, then: ok(3, H3) }, broken: null });
    // `verify` is that check's verdict.
    expect(await verify([rec(1, A1.b1, A1.h1), second], START, null, null)).toEqual(found.verdict);
  });

  it("aCheckpointWhoseSeqIsNoNumberNeverStartsAtTheBase", async () => {
    // A stored checkpoint that read badly is not taken for one that verified
    // nothing: the page breaks at its first record instead of starting at the base unseen.
    const unreadable: AuditCheckpoint = { seq: Number.NaN, hash: A1.h1 };
    expect(await verify([R3], unreadable, { seq: 2, hash: A1.h2 }, null)).toEqual({ type: "broken", atSeq: 3 });
    expect(await verify([R2], { seq: 0.5, hash: A1.h1 }, null, null)).toEqual({ type: "broken", atSeq: 2 });
  });
});

describe("the helper's chains and pages (test/support/security.ts)", () => {
  it("aChainLinksFromGenesisOrFromItsStartByNodesOwnHash", async () => {
    const two = await chain(1, 2);
    const b1 = sha256Hex("record 1");
    const b2 = sha256Hex("record 2");
    const h1 = sha256Hex(new Uint8Array([...new Uint8Array(32), ...hexBytes(b1)]));
    const h2 = sha256Hex(new Uint8Array([...hexBytes(h1), ...hexBytes(b2)]));
    expect(two).toEqual([rec(1, b1, h1), rec(2, b2, h2)]);
    // A run that begins later links from the record before it; one given a start links from that.
    expect(await chain(2, 2)).toEqual([two[1]]);
    expect(await chain(2, 2, { seq: 1, hash: h1 })).toEqual([two[1]]);
    expect((await chain(2, 2, { seq: 1, hash: GENESIS }))[0]!.hash).toBe(sha256Hex(new Uint8Array([...new Uint8Array(32), ...hexBytes(b2)])));
    expect(await chain(3, 2)).toEqual([]);
  });

  it("aPageIsItsRecordsWithTheHeadOfTheLastAndTheBaseBeforeAnyPrune", async () => {
    const two = await chain(1, 2);
    expect(auditPage(two)).toEqual({ records: two, head: 2, more: false, base: { seq: 0, hash: "0".repeat(64) } });
    expect(auditPage([])).toEqual({ records: [], head: 0, more: false, base: { seq: 0, hash: "0".repeat(64) } });
    expect(auditPage(two, { head: 9, more: true, base: { seq: 1, hash: A1.h1 } })).toEqual({ records: two, head: 9, more: true, base: { seq: 1, hash: A1.h1 } });
  });
});

// The bytes of 64 lowercase hex digits, by Node's own reading.
function hexBytes(hex: string): Uint8Array {
  return new Uint8Array(Buffer.from(hex, "hex"));
}
