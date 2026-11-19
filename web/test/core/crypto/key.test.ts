// The device key (the design, 5.1): a P-256 key WebCrypto made, which no script
// can export, kept in the store `key` as pending until hera has taken the
// device and as active from then on (5.2; the plan's Review Focus 3). The
// expected fingerprint is C12's, of the generator; every other value is the
// test's own. Each test takes a database of its own from a new IDBFactory.
import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { KeyStore, fingerprint, generateKey } from "../../../src/core/crypto/key";
import { EMPTY_DIGEST, signatureBase, verify } from "../../../src/core/crypto/sign";
import { commitPairing, committed, openDb } from "../../../src/core/store/db";
import { fromBase64Url, toBase64, toBase64Url } from "../../../src/core/wire/hex";
import { GENERATOR_B64URL, GENERATOR_FINGERPRINT, T0 } from "../../support/keys";

// The pairing flow that holds a pending record here, where a test names no other.
const FLOW = "flow-a";

// Whether privateKey signs what verify accepts under point, the 65 bytes in base64url.
async function signsUnder(privateKey: CryptoKey, point: string): Promise<boolean> {
  const base = signatureBase("GET", "/v1/sync", "after=0", EMPTY_DIGEST, "x");
  const raw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, base));
  return verify(base, "inbox=:" + toBase64(raw) + ":", fromBase64Url(point)!);
}

// Puts value under key in the store `key`, as no call of KeyStore would.
async function plant(db: IDBDatabase, key: string, value: unknown): Promise<void> {
  const tx = db.transaction("key", "readwrite");
  tx.objectStore("key").put(value, key);
  await committed(tx);
}

describe("the key WebCrypto makes (5.1)", () => {
  it("Node's structured clone carries a CryptoKey, as a browser's does", async () => {
    const { privateKey } = await generateKey();
    const clone = structuredClone(privateKey);
    expect([clone.type, clone.extractable]).toEqual(["private", false]);
  });

  it("a generated key cannot be exported, and signs what verify accepts", async () => {
    const key = await generateKey();
    expect(key.privateKey.extractable).toBe(false);
    expect(key.privateKey.usages).toEqual(["sign"]);
    expect(key.point).toMatch(/^[A-Za-z0-9_-]{87}$/);
    const point = fromBase64Url(key.point)!;
    expect([point.length, point[0]]).toEqual([65, 4]);
    for (const format of ["pkcs8", "jwk", "raw"] as const) await expect(crypto.subtle.exportKey(format, key.privateKey)).rejects.toThrow();
    const base = signatureBase("GET", "/v1/sync", "after=0", EMPTY_DIGEST, "x");
    const raw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key.privateKey, base));
    expect(raw.length).toBe(64);
    expect(await verify(base, "inbox=:" + toBase64(raw) + ":", point)).toBe(true);
    expect((await generateKey()).point).not.toBe(key.point);
  });

  it("the fingerprint is C6.5's sig_key_sha256", async () => {
    expect(await fingerprint(GENERATOR_B64URL)).toBe(GENERATOR_FINGERPRINT);
  });

  it("only the 65 bytes of a point, in base64url, have a fingerprint", async () => {
    const generator = fromBase64Url(GENERATOR_B64URL)!;
    const refused = [
      "",
      GENERATOR_B64URL + "=",                             // padded
      GENERATOR_B64URL.replace(/-/g, "+"),                // standard base64's alphabet
      toBase64Url(generator.slice(0, 64)),                // a byte short
      toBase64Url(new Uint8Array([...generator, 0])),     // a byte over
      toBase64Url(generator.slice(1, 33)),                // x alone
    ];
    for (const point of refused) await expect(fingerprint(point), point).rejects.toThrow();
  });
});

describe("the key's two slots (5.2, 7.3)", () => {
  it("thePendingSlotNeverReadsAsActive", async () => {
    const keys = new KeyStore(await openDb(new IDBFactory()));
    expect([await keys.active(), await keys.pending()]).toEqual([null, null]);

    const k = await generateKey();
    await keys.stage(k, FLOW);
    expect(await keys.active()).toBeNull();
    const staged = (await keys.pending())!;
    expect([staged.point, staged.deviceId, staged.postedAt, staged.code]).toEqual([k.point, null, null, null]);
    expect(Object.keys(staged).sort()).toEqual(["code", "deviceId", "flow", "link", "point", "postedAt", "privateKey"]);
    expect(staged.link).toBeNull();
    expect([staged.privateKey.type, staged.privateKey.extractable, staged.privateKey.usages]).toEqual(["private", false, ["sign"]]);
    expect(await signsUnder(staged.privateKey, k.point)).toBe(true);

    await keys.accepted({ point: k.point, flow: FLOW }, "7c1e2b9a40d3", T0, "734394");
    const accepted = (await keys.pending())!;
    expect([accepted.point, accepted.deviceId, accepted.postedAt, accepted.code]).toEqual([k.point, "7c1e2b9a40d3", T0, "734394"]);
    expect(await signsUnder(accepted.privateKey, k.point)).toBe(true);
    expect(await keys.active()).toBeNull();

    const k2 = await generateKey();
    await keys.stage(k2, FLOW);
    const replaced = (await keys.pending())!;
    expect([replaced.point, replaced.deviceId, replaced.postedAt, replaced.code]).toEqual([k2.point, null, null, null]);
    expect(await signsUnder(replaced.privateKey, k2.point)).toBe(true);
    expect(await signsUnder(replaced.privateKey, k.point)).toBe(false);
    expect(await keys.active()).toBeNull();

    expect(await keys.dropPending({ point: k2.point, flow: FLOW })).toBe(true);
    expect(await keys.pending()).toBeNull();
    expect(await keys.active()).toBeNull();
    // With nothing pending there is nothing left to drop.
    expect(await keys.dropPending({ point: k2.point, flow: FLOW })).toBe(false);
    expect(await keys.pending()).toBeNull();
  });

  it("a new pending key leaves the active one as it was, and so does dropping it", async () => {
    const db = await openDb(new IDBFactory());
    const keys = new KeyStore(db);
    const a = await generateKey();
    await keys.stage(a, FLOW);
    await keys.accepted({ point: a.point, flow: FLOW }, "aaaaaaaaaaaa", T0, "170315");
    expect(await commitPairing(db, "aaaaaaaaaaaa")).toBe("promoted");
    const active = (await keys.active())!;
    expect(Object.keys(active).sort()).toEqual(["deviceId", "point", "privateKey"]);
    expect([active.point, active.deviceId]).toEqual([a.point, "aaaaaaaaaaaa"]);

    const b = await generateKey();
    await keys.stage(b, FLOW);
    await keys.accepted({ point: b.point, flow: FLOW }, "bbbbbbbbbbbb", T0 + 1000, "734394");
    const beside = (await keys.active())!;
    expect([beside.point, beside.deviceId]).toEqual([a.point, "aaaaaaaaaaaa"]);
    expect(await signsUnder(beside.privateKey, a.point)).toBe(true);
    expect((await keys.pending())?.deviceId).toBe("bbbbbbbbbbbb");

    expect(await keys.dropPending({ point: b.point, flow: FLOW })).toBe(true);
    const after = (await keys.active())!;
    expect([after.point, after.deviceId]).toEqual([a.point, "aaaaaaaaaaaa"]);
    expect(await keys.pending()).toBeNull();
  });

  it("accepted refuses when no key is pending, and writes nothing", async () => {
    const keys = new KeyStore(await openDb(new IDBFactory()));
    await expect(keys.accepted({ point: GENERATOR_B64URL, flow: FLOW }, "7c1e2b9a40d3", T0, "734394")).rejects.toThrow();
    expect([await keys.active(), await keys.pending()]).toEqual([null, null]);
  });

  it("a record that is not a key's reads as no key, in either slot", async () => {
    const db = await openDb(new IDBFactory());
    const keys = new KeyStore(db);
    const { privateKey, point } = await generateKey();
    const whole = { private_key: privateKey, point, device_id: "7c1e2b9a40d3", posted_at: T0, code: "734394" };
    const damaged: unknown[] = [
      null,
      "7c1e2b9a40d3",
      { ...whole, private_key: point },
      { ...whole, point: 65 },
      { ...whole, device_id: 7 },
      { ...whole, posted_at: "then" },
      { ...whole, code: 734394 },
    ];
    for (const record of damaged) {
      await plant(db, "active", record);
      await plant(db, "pending", record);
      expect([await keys.active(), await keys.pending()], JSON.stringify(record)).toEqual([null, null]);
    }
    // An active record with no device id is no active key: hera never named it.
    await plant(db, "active", { ...whole, device_id: null });
    expect(await keys.active()).toBeNull();
    // The whole record is read in either slot.
    await plant(db, "active", whole);
    await plant(db, "pending", whole);
    expect((await keys.active())?.deviceId).toBe("7c1e2b9a40d3");
    expect((await keys.pending())?.code).toBe("734394");
  });

  // K1 of the closing wave: the store is every tab's, so a record carries who
  // made it, and no call acts on whatever the slot happens to hold.
  it("aPendingKeyIsNamedAndDroppedOnlyByTheFlowThatHoldsIt", async () => {
    const keys = new KeyStore(await openDb(new IDBFactory()));
    const k = await generateKey();
    const other = await generateKey();
    await keys.stage(k, "flow-a");
    expect((await keys.pending())?.flow).toBe("flow-a");

    // Another key's point, or another flow's id, names nothing and writes nothing.
    await expect(keys.accepted({ point: other.point, flow: "flow-a" }, "7c1e2b9a40d3", T0, "734394")).rejects.toThrow();
    await expect(keys.accepted({ point: k.point, flow: "flow-b" }, "7c1e2b9a40d3", T0, "734394")).rejects.toThrow();
    expect(await keys.pending()).toMatchObject({ point: k.point, flow: "flow-a", deviceId: null, postedAt: null, code: null });
    await keys.accepted({ point: k.point, flow: "flow-a" }, "7c1e2b9a40d3", T0, "734394");
    expect(await keys.pending()).toMatchObject({ point: k.point, flow: "flow-a", deviceId: "7c1e2b9a40d3", postedAt: T0, code: "734394", link: null });
    // With the digest of the link's code, by which a reloaded page knows its own wait's link.
    await keys.accepted({ point: k.point, flow: "flow-a" }, "7c1e2b9a40d3", T0, "734394", "ab".repeat(32));
    expect((await keys.pending())?.link).toBe("ab".repeat(32));

    // Nor does either drop it.
    expect(await keys.dropPending({ point: other.point, flow: "flow-a" })).toBe(false);
    expect(await keys.dropPending({ point: k.point, flow: "flow-b" })).toBe(false);
    expect((await keys.pending())?.deviceId).toBe("7c1e2b9a40d3");

    // A flow that takes the wait up becomes the record's flow, and the one before it holds it no more.
    expect(await keys.adopt({ point: k.point, flow: "flow-c" }, "flow-b")).toBe(false);
    expect(await keys.adopt({ point: other.point, flow: "flow-a" }, "flow-b")).toBe(false);
    expect((await keys.pending())?.flow).toBe("flow-a");
    expect(await keys.adopt({ point: k.point, flow: "flow-a" }, "flow-b")).toBe(true);
    expect(await keys.pending()).toMatchObject({ point: k.point, flow: "flow-b", deviceId: "7c1e2b9a40d3", postedAt: T0, code: "734394", link: "ab".repeat(32) });
    expect(await keys.dropPending({ point: k.point, flow: "flow-a" })).toBe(false);
    expect((await keys.pending())?.flow).toBe("flow-b");
    expect(await keys.dropPending({ point: k.point, flow: "flow-b" })).toBe(true);
    expect(await keys.pending()).toBeNull();
    // With nothing pending there is nothing of anyone's to drop or to take up.
    expect(await keys.dropPending({ point: k.point, flow: "flow-b" })).toBe(false);
    expect(await keys.adopt({ point: k.point, flow: "flow-b" }, "flow-c")).toBe(false);
  });

  it("aRecordWithoutAFlowIsNoFlowsUntilOneTakesItUp", async () => {
    const db = await openDb(new IDBFactory());
    const keys = new KeyStore(db);
    const { privateKey, point } = await generateKey();
    // As the store held a pending key before a record named its flow.
    await plant(db, "pending", { private_key: privateKey, point, device_id: "7c1e2b9a40d3", posted_at: T0, code: "734394" });
    expect(await keys.pending()).toMatchObject({ point, flow: null, link: null, deviceId: "7c1e2b9a40d3" });
    expect(await keys.dropPending({ point, flow: "flow-a" })).toBe(false);
    expect(await keys.adopt({ point, flow: null }, "flow-a")).toBe(true);
    expect((await keys.pending())?.flow).toBe("flow-a");
    // A flow that is no text is no flow's.
    await plant(db, "pending", { private_key: privateKey, point, device_id: "7c1e2b9a40d3", posted_at: T0, code: "734394", flow: 7 });
    expect(await keys.pending()).toBeNull();
    // Nor is a link that is no text a key's record.
    await plant(db, "pending", { private_key: privateKey, point, device_id: "7c1e2b9a40d3", posted_at: T0, code: "734394", link: 7, flow: "flow-a" });
    expect(await keys.pending()).toBeNull();
  });

  it("the key outlives the connection that wrote it", async () => {
    const factory = new IDBFactory();
    const first = await openDb(factory);
    const key = await generateKey();
    const writer = new KeyStore(first);
    await writer.stage(key, FLOW);
    await writer.accepted({ point: key.point, flow: FLOW }, "7c1e2b9a40d3", T0, "734394");
    expect(await commitPairing(first, "7c1e2b9a40d3")).toBe("promoted");
    first.close();

    const second = await openDb(factory);
    const active = (await new KeyStore(second).active())!;
    expect([active.point, active.deviceId]).toEqual([key.point, "7c1e2b9a40d3"]);
    expect([active.privateKey.type, active.privateKey.extractable, active.privateKey.usages]).toEqual(["private", false, ["sign"]]);
    expect(await signsUnder(active.privateKey, key.point)).toBe(true);
    expect(await new KeyStore(second).pending()).toBeNull();
  });
});
