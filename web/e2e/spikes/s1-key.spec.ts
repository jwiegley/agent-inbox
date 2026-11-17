// Spike S1 (the design, section 13): what the design takes for granted of the
// two engines, tried in each on the gateway's loopback origin. A key that
// cannot be extracted is made, stored in IndexedDB, read back after a reload
// and after the browser was closed and launched again, and its signature over
// vector S1's base is checked by hera's own verify_raw; and the Web Locks API
// and a BroadcastChannel work between two pages of one profile. It tests the
// browsers and not the client: nothing of src/ is used, the database is the
// spike's own, and whatever runs in a page is a plain function given to
// page.evaluate. A failure here is the spike's finding: README.md, "Spikes".
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { BrowserContext } from "@playwright/test";
import { expect, test } from "../fixtures";
import { readEnv } from "../support/env";
import { verifyRaw } from "../support/gateway";

// Vector S1's signature base (the contracts, C12): five lines, 285 bytes.
const BASE = [
  '"@method": POST',
  '"@path": /v1/items/qna:2b3b5c56de32/answer',
  '"@query": ?',
  '"content-digest": sha-256=:8SIc4BlJkgfErkN6UTkgVJMsYI0u2+41hA6+W+A/1zY=:',
  '"@signature-params": ("@method" "@path" "@query" "content-digest");created=1794090005;keyid="7c1e2b9a40d3.sig";nonce="NmkxjQ3gLBio8-S9irAVuQ"',
].join("\n");
const BASE_SHA256 = "4ccabcd09319bf1d7c909b039e424635a5f34fdc0186944d0e2ce8543d30bbfa";

// Where the spike keeps its key: a database of its own, and none of the client's.
const KEPT = { database: "spike-s1", store: "key", id: "private" };

// The one name of the lock and of the channel, and what the second page says.
const SPIKE = "spike";
const SAID = "from the second page";
const HEARD_WITHIN_MS = 1_000;

interface Signed { type: string; extractable: boolean; signature: string }
interface Heard { data: unknown; at: number }

// The viewport changes nothing here, so the two desktop projects are the two engines.
test.beforeEach(({}, info) => {
  test.skip(info.project.name.endsWith("-phone"), "S1 runs once in each engine, in the desktop projects");
});

// The engine and its version as Playwright reports them, kept with the test's
// result: a reporter that shows annotations (json, html) shows which build ran.
function noteEngine(context: BrowserContext): void {
  const browser = context.browser();
  test.info().annotations.push({
    type: "engine",
    description: browser === null ? "unknown" : browser.browserType().name() + " " + browser.version(),
  });
}

// In the page: a new P-256 key pair whose private key cannot be extracted, the
// private key put into the spike's database, and the public point as hex.
async function makeAndKeep(at: { database: string; store: string; id: string }): Promise<string> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const db = await new Promise<IDBDatabase>((opened, failed) => {
    const request = indexedDB.open(at.database, 1);
    request.onupgradeneeded = () => { request.result.createObjectStore(at.store); };
    request.onsuccess = () => { opened(request.result); };
    request.onerror = () => { failed(request.error); };
  });
  await new Promise<void>((written, failed) => {
    const transaction = db.transaction(at.store, "readwrite");
    transaction.objectStore(at.store).put(pair.privateKey, at.id);
    transaction.oncomplete = () => { written(); };
    transaction.onerror = () => { failed(transaction.error); };
    transaction.onabort = () => { failed(transaction.error); };
  });
  db.close();
  const point = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  return Array.from(point, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// In the page: the key read back from the spike's database, which must be
// there already, and its raw signature over `base` as hex.
async function readAndSign(at: { database: string; store: string; id: string; base: string }): Promise<Signed> {
  const db = await new Promise<IDBDatabase>((opened, failed) => {
    const request = indexedDB.open(at.database, 1);
    request.onupgradeneeded = () => { request.transaction?.abort(); };  // it is being made now, so it did not survive
    request.onsuccess = () => { opened(request.result); };
    request.onerror = () => { failed(new Error("the database " + at.database + " did not survive: " + String(request.error))); };
  });
  const kept = await new Promise<unknown>((read, failed) => {
    const request = db.transaction(at.store, "readonly").objectStore(at.store).get(at.id);
    request.onsuccess = () => { read(request.result); };
    request.onerror = () => { failed(request.error); };
  });
  db.close();
  if (!(kept instanceof CryptoKey)) throw new Error("no CryptoKey was read back, but " + Object.prototype.toString.call(kept));
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, kept, new TextEncoder().encode(at.base)));
  return {
    type: kept.type,
    extractable: kept.extractable,
    signature: Array.from(signature, (byte) => byte.toString(16).padStart(2, "0")).join(""),
  };
}

test("aNonExtractableKeySurvivesAReloadAndARelaunchAndHeraVerifiesIt", async ({ playwright, browserName }, info) => {
  expect([Buffer.byteLength(BASE), createHash("sha256").update(BASE).digest("hex")]).toEqual([285, BASE_SHA256]);

  // A profile on a directory that the test keeps while the browser is closed and launched again.
  const env = readEnv(), profiles = join(env.stateDir, "e2e-browsers");
  mkdirSync(profiles, { recursive: true, mode: 0o700 });
  const directory = mkdtempSync(join(profiles, "spike-s1-"));
  const launch = (): Promise<BrowserContext> => playwright[browserName].launchPersistentContext(directory, {
    headless: true, baseURL: env.origin, viewport: info.project.use.viewport ?? null,
  });
  let context = await launch();
  try {
    noteEngine(context);
    const page = await context.newPage();
    await page.goto("/");
    expect(await page.evaluate(() => window.isSecureContext), "loopback is a secure context").toBe(true);
    const point = await page.evaluate(makeAndKeep, KEPT);
    expect(point).toMatch(/^04[0-9a-f]{128}$/);

    await page.reload();
    const reloaded = await page.evaluate(readAndSign, { ...KEPT, base: BASE });
    expect({ type: reloaded.type, extractable: reloaded.extractable }).toEqual({ type: "private", extractable: false });
    expect(verifyRaw(point, reloaded.signature, BASE), "verify_raw, after a reload").toBe(true);

    await context.close();
    context = await launch();
    const again = await context.newPage();
    await again.goto("/");
    const relaunched = await again.evaluate(readAndSign, { ...KEPT, base: BASE });
    expect({ type: relaunched.type, extractable: relaunched.extractable }).toEqual({ type: "private", extractable: false });
    expect(verifyRaw(point, relaunched.signature, BASE), "verify_raw, after a relaunch").toBe(true);
    expect(verifyRaw(point, relaunched.signature, BASE.replace("POST", "PUT")), "verify_raw, over another base").toBe(false);
  } finally {
    await context.close();
    rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

test("webLocksAndBroadcastChannelWorkBetweenTwoPages", async ({ fresh }) => {
  noteEngine(fresh);
  const first = await fresh.newPage(), second = await fresh.newPage();
  await first.goto("/");
  await second.goto("/");

  // The first holds the lock: its callback awaits a promise that the test resolves later.
  await first.evaluate((name) => new Promise<void>((held) => {
    void navigator.locks.request(name, () => new Promise<void>((letGo) => {
      Reflect.set(window, "spikeLetGo", letGo);
      held();
    }));
  }), SPIKE);
  const refused = await second.evaluate((name) =>
    navigator.locks.request(name, { ifAvailable: true }, (lock) => lock === null ? null : lock.name), SPIKE);
  expect(refused, "the lock while the first page holds it").toBeNull();

  await first.evaluate(() => {
    const letGo: unknown = Reflect.get(window, "spikeLetGo");
    if (typeof letGo !== "function") throw new Error("the first page holds no lock to let go");
    letGo();
  });
  const given = await second.evaluate((name) =>
    navigator.locks.request(name, (lock) => lock === null ? null : [lock.name, lock.mode]), SPIKE);
  expect(given, "the lock once the first page let go").toEqual([SPIKE, "exclusive"]);

  // The channel: the first listens, the second posts, and both read the one clock of this machine.
  await first.evaluate((name) => {
    const channel = new BroadcastChannel(name);
    Reflect.set(window, "spikeHeard", new Promise<Heard>((heard) => {
      channel.onmessage = (event) => { heard({ data: event.data, at: Date.now() }); };
    }));
  }, SPIKE);
  const posted = await second.evaluate(([name, said]) => {
    const at = Date.now();
    new BroadcastChannel(name).postMessage(said);
    return at;
  }, [SPIKE, SAID] as const);
  const heard = await first.evaluate((within): Promise<Heard | null> => {
    const waiting: Promise<Heard> = Reflect.get(window, "spikeHeard");
    return Promise.race([waiting, new Promise<null>((late) => { setTimeout(() => { late(null); }, within); })]);
  }, HEARD_WITHIN_MS);
  expect(heard?.data, "what the first page heard").toBe(SAID);
  expect((heard?.at ?? Infinity) - posted, "milliseconds from the post to its arrival").toBeLessThan(HEARD_WITHIN_MS);
});
