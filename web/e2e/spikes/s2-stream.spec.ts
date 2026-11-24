// Spike S2 (the design, section 13) on loopback: the stream of C2.4, read by a
// signed fetch as 7.4 reads it. The first two tests read the stream
// themselves, inside the page, so that what they measure is the browser and
// the gateway and not the client: nothing of src/ is used, and what runs in
// the page is a plain function given to page.evaluate. It takes the page's
// own key from the database `inbox` (a script of the page may use the key; it
// cannot read it), signs `GET /v1/stream?after=<cursor>` by C4, and keeps the
// time and the text of every chunk the body's reader gives. The third test is
// the client's own 45 s against a gateway that is stopped where it stands. A
// failure here is the spike's finding: README.md, "Spikes".
import type { BrowserContext, Page } from "@playwright/test";
import { expect, FORBIDDEN_LINE, noteDevice, pairCode, takeLines, test } from "../fixtures";
import { readEnv } from "../support/env";
import { pauseGateway, pauseLoop, resumeGateway, resumeLoop, startPair, uniqueName } from "../support/gateway";

// The name on `window` under which the page keeps what its reader read.
const READING = "spikeS2";

// A frame is the page's within a second of its event (S2).
const FRAME_WITHIN_MS = 1_000;
// An event that the terminal writes is written by another process than the
// one that serves, and no word of it reaches the streams: a stream reads it at
// its next wake, which is the keepalive's 15 s after its last round at most
// (gateway/agent_inbox/api/reads.py). So the frame of the terminal's
// confirmation has those 15 s and the second, and not the second alone.
const TERMINAL_FRAME_WITHIN_MS = 16_000;
// How long the terminal's confirmation is waited for on the stream.
const ROSTER_WAIT_MS = 30_000;
// How long the second browser has to go live once the terminal has confirmed, as fixtures.ts gives its own.
const LIVE_WAIT_MS = 30_000;

// C2.4's comment line, alone in its chunk, and the 15 s between two of them, give or take a second.
const KEEPALIVE = /^: keepalive \S+\n\n$/;
const KEEPALIVE_LEAST_MS = 14_000;
const KEEPALIVE_MOST_MS = 16_000;
// How long two keepalive chunks in a row are waited for. A round of the stream sends the comment only when it sent
// nothing else, so two in a row take 30 s in which hera has no frame for the page, and the fleet of a run is not
// that still by itself at any moment a test chooses: its scanner's pass moves `health` once a minute, and what the
// tests before left goes on arriving, a session's reply as a chat's message, the item drawn anew at the next pass.
// Read so in one run after item.spec.ts: a `message` 1.3 s in, an `item` and a `health` at 40.6 s, and the two
// comments at 55.6 s and 70.6 s. So the test holds the fleet's loop still for this wait (pauseLoop), which begins
// no pass and no tick meanwhile, and lets it go on after: what a pass or a tick had begun before the stop still
// arrives, and hera's own reads of the fleet go on, so the wait keeps its room for a few such frames. The rule is
// held as it was: two comments in a row, 14 to 16 s apart, each a chunk of its own.
const KEEPALIVE_WAIT_MS = 150_000;

// An aborted request's read rejects within a second.
const ABORT_WITHIN_MS = 1_000;

// The stopped gateway: the line still reads live after 25 s, has left live
// within 50 s (7.4's 45 s, counted from the last byte, which came at most 15 s
// before the stop), and is live again within 45 s of the gateway going on.
const STILL_LIVE_MS = 25_000;
const SILENT_WITHIN_MS = 50_000;
const LIVE_AGAIN_MS = 45_000;

// The room of a test that waits out the keepalive's 15 s more than once, or the client's 45 s.
const LONG_TEST_MS = 240_000;

interface Chunk { at: number; text: string }
// How the reading ended: `how` is `done` for a body that ended, else the name
// of what the read rejected with; `again` is what one more read then did.
interface End { at: number; how: string; again: string }
// What the page keeps of its reader.
interface Reading { chunks: Chunk[]; end: End | null; ended: Promise<End>; controller: AbortController }
interface Opened { status: number; type: string | null }

// The viewport changes nothing here, so the two desktop projects are the two engines.
test.beforeEach(({}, info) => {
  test.skip(info.project.name.endsWith("-phone"), "S2 runs once in each engine, in the desktop projects");
});

// The engine and its version, and what a test measured, kept with the test's
// result: a reporter that shows annotations (json, html) shows them.
function note(type: string, description: string): void {
  test.info().annotations.push({ type, description });
}

function noteEngine(context: BrowserContext): void {
  const browser = context.browser();
  note("engine", browser === null ? "unknown" : browser.browserType().name() + " " + browser.version());
}

// In the page: the stream opened by a request the page signs itself, and its
// body read chunk by chunk onto `window[name]` until it ends. It resolves once
// the response's head is here, with its status and its content type.
async function openReader(name: string): Promise<Opened> {
  // The page's own key and its cache's cursor, from the database the client made.
  const db = await new Promise<IDBDatabase>((opened, failed) => {
    const request = indexedDB.open("inbox");
    request.onupgradeneeded = () => { request.transaction?.abort(); };  // it is being made now, so the page never was paired
    request.onsuccess = () => { opened(request.result); };
    request.onerror = () => { failed(new Error("the database inbox could not be opened: " + String(request.error))); };
  });
  const kept = (store: string, key: string): Promise<unknown> => new Promise((read, failed) => {
    const request = db.transaction(store, "readonly").objectStore(store).get(key);
    request.onsuccess = () => { read(request.result); };
    request.onerror = () => { failed(request.error); };
  });
  const active = await kept("key", "active"), cursor = (await kept("cache", "cursor")) ?? 0;
  db.close();
  const key: unknown = typeof active === "object" && active !== null ? Reflect.get(active, "private_key") : null;
  const deviceId: unknown = typeof active === "object" && active !== null ? Reflect.get(active, "device_id") : null;
  if (!(key instanceof CryptoKey) || typeof deviceId !== "string") throw new Error("the store key holds no active key");
  if (typeof cursor !== "number") throw new Error("the store cache holds no cursor that is a number");

  // C4: one signature over the method, the path, the query and the digest of no body.
  const base64 = (bytes: Uint8Array): string => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
  const nonce = base64(crypto.getRandomValues(new Uint8Array(16))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const digest = "sha-256=:" + base64(new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(0)))) + ":";
  const params = '("@method" "@path" "@query" "content-digest");created=' + String(Math.floor(Date.now() / 1000))
    + ';keyid="' + deviceId + '.sig";nonce="' + nonce + '"';
  const query = "after=" + String(cursor);
  const base = ['"@method": GET', '"@path": /v1/stream', '"@query": ?' + query, '"content-digest": ' + digest, '"@signature-params": ' + params].join("\n");
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(base)));

  const controller = new AbortController();
  let end: (how: End) => void = () => undefined;
  const reading: Reading = { chunks: [], end: null, ended: new Promise<End>((ended) => { end = ended; }), controller };
  Reflect.set(window, name, reading);
  const response = await fetch("/v1/stream?" + query, {
    headers: { "Content-Digest": digest, "Signature-Input": "inbox=" + params, Signature: "inbox=:" + base64(signature) + ":" },
    cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal: controller.signal,
  });
  const opened = { status: response.status, type: response.headers.get("content-type") };
  if (response.status !== 200 || response.body === null) return opened;

  // The reading goes on after this function has resolved. It never rejects: however it ends, `end` says how.
  const reader = response.body.getReader(), decoder = new TextDecoder();
  const named = (thrown: unknown): string => thrown instanceof Error ? thrown.name : String(thrown);
  void (async () => {
    let how = "done";
    try {
      for (;;) {
        const read = await reader.read(), at = Date.now();
        if (read.done) break;
        reading.chunks.push({ at, text: decoder.decode(read.value, { stream: true }) });
      }
    } catch (thrown) {
      how = named(thrown);
    }
    const at = Date.now();
    reading.end = { at, how, again: await reader.read().then((read) => read.done ? "done" : "a chunk", named) };
    end(reading.end);
  })();
  return opened;
}

// The page's reader opened, on the stream that hera gave it.
async function reads(page: Page): Promise<void> {
  expect(await page.evaluate(openReader, READING)).toEqual({ status: 200, type: "text/event-stream" });
}

// What the page's reader has read so far, and how it ended, if it has.
function readingOf(page: Page): Promise<{ chunks: Chunk[]; end: End | null }> {
  return page.evaluate((name) => {
    const reading: Reading = Reflect.get(window, name);
    return { chunks: reading.chunks, end: reading.end };
  }, READING);
}

// Whether the chunk holds a `roster` frame (C2.4) that is of `deviceId` in the state `state`.
function isRoster(chunk: Chunk, deviceId: string, state: string): boolean {
  return chunk.text.split("\n\n").some((frame) => {
    const lines = frame.split("\n"), data = lines.find((line) => line.startsWith("data: "));
    if (!lines.includes("event: roster") || data === undefined) return false;
    try {
      const event: unknown = JSON.parse(data.slice("data: ".length));
      const device: unknown = typeof event === "object" && event !== null ? Reflect.get(event, "data") : null;
      if (typeof device !== "object" || device === null) return false;
      return Reflect.get(device, "device_id") === deviceId && Reflect.get(device, "state") === state;
    } catch {
      return false;  // a frame that a chunk's end cut short
    }
  });
}

// The milliseconds between each two keepalive chunks that came one after the other, with no chunk between them.
function keepaliveGaps(chunks: readonly Chunk[]): number[] {
  const gaps: number[] = [];
  chunks.forEach((chunk, index) => {
    const before = chunks[index - 1];
    if (before !== undefined && KEEPALIVE.test(before.text) && KEEPALIVE.test(chunk.text)) gaps.push(chunk.at - before.at);
  });
  return gaps;
}

// What each chunk was and when it came, in seconds from the first, for a failure's line: `keepalive`, or the names
// of the events it carried, `?` for a chunk that is neither.
function kindsOf(chunks: readonly Chunk[]): string {
  const first = chunks[0]?.at ?? 0;
  return chunks.map((chunk) => {
    const events = [...chunk.text.matchAll(/^event: (\S+)$/gm)].map((found) => found[1] ?? "");
    const kind = KEEPALIVE.test(chunk.text) ? "keepalive" : events.length > 0 ? events.join("+") : "?";
    return "+" + ((chunk.at - first) / 1000).toFixed(1) + " " + kind;
  }).join(", ");
}

// fixtures.ts's pairIn, step for step, which gives no times: a second browser
// paired with no one at the terminal, and the two moments that the stream is
// measured against, by this machine's one clock: when the response to the
// browser's `POST /v1/pair` arrived, and when the terminal printed `paired`.
async function pairNotingTheTimes(context: BrowserContext, name: string): Promise<{ deviceId: string; postedAt: number; pairedAt: number }> {
  const pairing = startPair(name);
  try {
    const page = await context.newPage();
    let postedAt: number | null = null;
    page.on("response", (response) => {
      if (response.request().method() === "POST" && new URL(response.url()).pathname === "/v1/pair") postedAt ??= Date.now();
    });
    await page.goto(await pairing.link());
    await page.getByTestId("pair-button").or(page.getByTestId("pair-replace")).click();
    const code = await pairCode(page);
    expect(await pairing.shown(), "the terminal's comparison code is the page's").toBe(code);
    const deviceId = await pairing.confirm(), pairedAt = Date.now();
    noteDevice(context, deviceId);  // the profile's end revokes it, as it does a device of pairIn
    await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
    if (postedAt === null) throw new Error("no response to POST /v1/pair was seen");
    return { deviceId, postedAt, pairedAt };
  } catch (error) {
    pairing.kill();
    throw error;
  }
}

test("framesArriveOneByOneWithinASecond", async ({ page, profile, fresh, guard }) => {
  test.setTimeout(LONG_TEST_MS);
  noteEngine(profile.context);
  await page.goto("/stream");
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live");
  await reads(page);

  // A second browser pairs: hera writes a `roster` event as it posts, and another as the terminal confirms it.
  const { deviceId, postedAt, pairedAt } = await pairNotingTheTimes(fresh, uniqueName("s2"));
  // The second browser asked hera while hera waited, and the browser wrote down each refusal: now that it is live, they are taken out.
  takeLines(guard, FORBIDDEN_LINE);
  let chunks: Chunk[] = [];
  await expect(async () => {
    chunks = (await readingOf(page)).chunks;
    expect(chunks.some((chunk) => isRoster(chunk, deviceId, "active")), "a roster frame of the confirmed device").toBe(true);
  }).toPass({ timeout: ROSTER_WAIT_MS });
  const pending = chunks.findIndex((chunk) => isRoster(chunk, deviceId, "pending"));
  const active = chunks.findIndex((chunk) => isRoster(chunk, deviceId, "active"));
  const pendingAfterMs = (chunks[pending]?.at ?? Infinity) - postedAt, activeAfterMs = (chunks[active]?.at ?? Infinity) - pairedAt;
  note("measured", "the roster frame of the POST came " + String(pendingAfterMs) + " ms after its response, and the one of the terminal's confirmation "
    + String(activeAfterMs) + " ms after `paired`");
  expect(pending, "a roster frame of the device as it posted").toBeGreaterThanOrEqual(0);
  expect(active, "the second roster frame is a chunk of its own").not.toBe(pending);
  expect(pendingAfterMs, "ms from the response to POST /v1/pair to its roster frame").toBeLessThanOrEqual(FRAME_WITHIN_MS);
  expect(activeAfterMs, "ms from the terminal's `paired` to its roster frame").toBeLessThanOrEqual(TERMINAL_FRAME_WITHIN_MS);

  // The comment line every 15 s: two in a row, each a chunk of its own. The fleet's loop, where the run has a fleet,
  // is held still for the wait, so that the two need no fleet that happens to be still, and goes on after it.
  let gaps: number[] = [];
  const inTime = (gap: number): boolean => gap >= KEEPALIVE_LEAST_MS && gap <= KEEPALIVE_MOST_MS;
  const fleetRuns = readEnv().fleet;
  if (fleetRuns) pauseLoop();
  try {
    await expect(async () => {
      chunks = (await readingOf(page)).chunks;
      gaps = keepaliveGaps(chunks);
      expect(gaps.filter(inTime), "of the gaps between two keepalive chunks in a row, " + JSON.stringify(gaps) + " ms, those of 14 to 16 s; the chunks read were " + kindsOf(chunks)).not.toEqual([]);
    }).toPass({ timeout: KEEPALIVE_WAIT_MS, intervals: [1_000] });
  } finally {
    if (fleetRuns) resumeLoop();
  }
  note("measured", "two keepalive chunks in a row came " + String(gaps.find(inTime)) + " ms apart");
  expect(chunks.filter((chunk) => /^: keepalive/m.test(chunk.text) && !KEEPALIVE.test(chunk.text)), "keepalive comments that share a chunk").toEqual([]);
  expect((await readingOf(page)).end, "the stream has not ended").toBeNull();
});

test("anAbortEndsTheStream", async ({ page, profile }) => {
  noteEngine(profile.context);
  await page.goto("/stream");
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live");
  await reads(page);
  await expect.poll(async () => (await readingOf(page)).chunks.length, "the chunks read before the abort").toBeGreaterThan(0);

  // The page aborts its request while a read waits, and waits a second for the read to end.
  const aborted = await page.evaluate(async ([name, within]) => {
    const reading: Reading = Reflect.get(window, name);
    const chunks = reading.chunks.length, at = Date.now();
    reading.controller.abort();
    const end = await Promise.race([reading.ended, new Promise<null>((late) => { setTimeout(() => { late(null); }, within); })]);
    return { chunks, at, end };
  }, [READING, ABORT_WITHIN_MS] as const);
  expect(aborted.end, "the read ended within a second of the abort").not.toBeNull();
  expect(aborted.end?.how, "what the read rejected with").toBe("AbortError");
  expect((aborted.end?.at ?? Infinity) - aborted.at, "ms from the abort to the read's rejection").toBeLessThanOrEqual(ABORT_WITHIN_MS);
  note("measured", "the read rejected with " + String(aborted.end?.how) + " " + String((aborted.end?.at ?? Infinity) - aborted.at) + " ms after the abort");
  // No chunk follows: the body is ended for good, so one more read rejects as the first did, and the list is as long as it was.
  expect(aborted.end?.again, "what one more read did").toBe("AbortError");
  expect((await readingOf(page)).chunks.length, "the chunks read, after the abort").toBe(aborted.chunks);
});

test("theClientSeesAStreamGoSilent", async ({ page, profile }) => {
  test.setTimeout(LONG_TEST_MS);
  noteEngine(profile.context);
  await page.goto("/stream");
  const freshness = page.getByTestId("freshness");
  await expect(freshness).toHaveAttribute("data-state", "live");

  const pausedAt = Date.now();
  pauseGateway();
  try {
    await page.waitForTimeout(STILL_LIVE_MS);
    expect(await freshness.getAttribute("data-state"), "the line 25 s after the gateway stopped").toBe("live");
    await expect(freshness).not.toHaveAttribute("data-state", "live", { timeout: SILENT_WITHIN_MS - (Date.now() - pausedAt) });
    note("measured", "the line left live " + ((Date.now() - pausedAt) / 1000).toFixed(1) + " s after the gateway stopped");
    await expect(freshness).toHaveText(/^Offline/);
  } finally {
    resumeGateway();
  }
  await expect(freshness).toHaveAttribute("data-state", "live", { timeout: LIVE_AGAIN_MS });
});
