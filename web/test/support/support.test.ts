// The tests' own helpers, tested: the scripted fetch that stands in for the
// network, and the clock that stands in for time. theScriptedFetchFollowsItsScript
// is GatewayClientContractTests.theScriptedTransportFollowsItsScript translated
// to this stand-in's rules, which differ from the Swift transport's where the
// plan says so: a rule stays until a newer one of its method and path takes its
// place, a path is matched whole, and a request no rule takes is refused instead
// of answered 404, so that no test reaches the network.
import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { committed, openDb, requested } from "../../src/core/store/db";
import { utf8 } from "../../src/core/wire/hex";
import { TestClock, settle } from "./clock";
import { T0, scalarOneKey } from "./keys";
import { ScriptedFetch, StreamScript } from "./scriptedFetch";

const ORIGIN = "http://127.0.0.1:7444";
const ECDSA_SHA256 = { name: "ECDSA", hash: "SHA-256" };

// The text of every chunk a body still holds, in order, to its end.
async function chunks(body: ReadableStream<Uint8Array>): Promise<string[]> {
  const reader = body.getReader();
  const read: string[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return read;
    read.push(new TextDecoder().decode(value));
  }
}

// What a promise came to: its value, or the name of the error it rejected with.
function outcome(promise: Promise<unknown>): Promise<unknown> {
  return promise.then((value) => value, (error: unknown) => (error instanceof Error ? error.name : "not an error"));
}

// Work as the client does it, each step waiting for the one before: a
// signature by WebCrypto, then a write and a read in a database of fake-indexeddb.
async function signThenStore(done: string[], word: string): Promise<void> {
  await crypto.subtle.sign(ECDSA_SHA256, await scalarOneKey(), utf8(word));
  const db = await openDb(new IDBFactory());
  const tx = db.transaction("settings", "readwrite");
  tx.objectStore("settings").put({ word }, "k");
  await committed(tx);
  await requested(db.transaction("settings").objectStore("settings").get("k"));
  db.close();
  done.push(word);
}

describe("the scripted fetch", () => {
  it("theScriptedFetchFollowsItsScript", async () => {
    const f = new ScriptedFetch();
    f.on("GET", "/v1/items", { status: 200, text: "first" });
    f.on("GET", "/v1/items", { status: 201, text: "second" });
    f.on("POST", "/v1/items", { status: 202, json: { held: true } });
    // A rule answers, the newest of its method and path, and as often as it is asked.
    for (let i = 0; i < 2; i += 1) {
      const got = await f.fetch(ORIGIN + "/v1/items?state=open", { method: "GET", headers: { "X-One": "1" } });
      expect([got.status, await got.text()]).toEqual([201, "second"]);
    }
    const posted = await f.fetch(ORIGIN + "/v1/items", { method: "POST", headers: { "Content-Type": "application/json" }, body: utf8("{}") });
    expect([posted.status, await posted.text()]).toEqual([202, '{"held":true}']);
    // A rule may be a function of the request, and may take its time.
    f.on("GET", "/v1/echo", async (request) => ({ status: 200, text: request.method + " " + request.path + " " + request.query }));
    expect(await (await f.fetch(ORIGIN + "/v1/echo?after=7")).text()).toBe("GET /v1/echo after=7");
    // An answer with no body has none, whatever its status.
    f.on("POST", "/v1/presence", { status: 204 });
    f.on("GET", "/v1/empty", { status: 200 });
    const none = await f.fetch(ORIGIN + "/v1/presence", { method: "POST" });
    expect([none.status, await none.text(), await (await f.fetch(ORIGIN + "/v1/empty")).text()]).toEqual([204, "", ""]);

    // What was sent, as it was sent: header names in lowercase, the query without its "?".
    expect(f.requests.map((r) => r.method + " " + r.path + " " + r.query)).toEqual([
      "GET /v1/items state=open", "GET /v1/items state=open", "POST /v1/items ", "GET /v1/echo after=7", "POST /v1/presence ", "GET /v1/empty ",
    ]);
    expect(f.requests[0]?.url).toBe(ORIGIN + "/v1/items?state=open");
    expect(f.requests[0]?.headers).toEqual({ "x-one": "1" });
    expect(f.requests[0]?.body).toEqual(new Uint8Array(0));
    expect(f.requests[2]?.headers).toEqual({ "content-type": "application/json" });
    expect(f.requests[2]?.body).toEqual(utf8("{}"));
    expect(f.requests[2]?.init.method).toBe("POST");

    // A request no rule takes throws: another path, a longer path, another method. It is still on the list.
    const sent = f.requests.length;
    await expect(f.fetch(ORIGIN + "/v1/none")).rejects.toThrow("no rule for GET /v1/none");
    await expect(f.fetch(ORIGIN + "/v1/items/qna:2b3b5c56de32")).rejects.toThrow("no rule for GET /v1/items/qna:2b3b5c56de32");
    await expect(f.fetch(ORIGIN + "/v1/items", { method: "DELETE" })).rejects.toThrow("no rule for DELETE /v1/items");
    expect(f.requests.length).toBe(sent + 3);

    // A failure is fetch's own, a TypeError.
    f.on("GET", "/v1/fail", { fail: true });
    await expect(f.fetch(ORIGIN + "/v1/fail")).rejects.toBeInstanceOf(TypeError);

    // A request left hanging is answered by nothing but its signal, as fetch rejects.
    f.on("GET", "/v1/hang", { hang: true });
    const stop = new AbortController();
    let hung = "waiting";
    const hanging = outcome(f.fetch(ORIGIN + "/v1/hang", { signal: stop.signal })).then((came) => { hung = String(came); });
    await settle();
    expect(hung).toBe("waiting");
    stop.abort();
    await hanging;
    expect(hung).toBe("AbortError");
    // A signal that aborted before the request rejects it whatever the rule, and one that aborts while a rule takes its time.
    expect(await outcome(f.fetch(ORIGIN + "/v1/items", { signal: stop.signal }))).toBe("AbortError");
    const late = new AbortController();
    f.on("GET", "/v1/slow", () => new Promise(() => {}));
    const slow = outcome(f.fetch(ORIGIN + "/v1/slow", { signal: late.signal }));
    late.abort();
    expect(await slow).toBe("AbortError");

    // A stream delivers its pushes in order, those made before the answer too, one chunk for each.
    const script = new StreamScript();
    f.on("GET", "/v1/stream", { status: 200, stream: script });
    script.push("id: 1043\n");
    const open = await f.fetch(ORIGIN + "/v1/stream?after=1042");
    script.pushBytes(new Uint8Array([0x64, 0x61, 0x74, 0x61]));
    script.push(": {}\n\n");
    script.end();
    expect(open.status).toBe(200);
    expect(await chunks(open.body!)).toEqual(["id: 1043\n", "data", ": {}\n\n"]);
    expect(script.cancelled).toBe(false);

    // A stream the reader gives up reports it, and takes what comes after in silence.
    const given = new StreamScript();
    f.on("GET", "/v1/stream", { status: 200, stream: given });
    const reader = (await f.fetch(ORIGIN + "/v1/stream")).body!.getReader();
    given.push("a");
    expect(new TextDecoder().decode((await reader.read()).value)).toBe("a");
    await reader.cancel();
    expect(given.cancelled).toBe(true);
    given.push("b");
    given.end();

    // A stream whose request is aborted ends in the abort, and reports it likewise.
    const aborted = new StreamScript();
    const abort = new AbortController();
    f.on("GET", "/v1/stream", { status: 200, stream: aborted });
    const body = (await f.fetch(ORIGIN + "/v1/stream", { signal: abort.signal })).body!;
    abort.abort();
    expect(await outcome(chunks(body))).toBe("AbortError");
    expect(aborted.cancelled).toBe(true);

    // A stream that fails ends in fetch's own error, after what the reader had taken; it was not given up.
    const failing = new StreamScript();
    f.on("GET", "/v1/stream", { status: 200, stream: failing });
    const failed = (await f.fetch(ORIGIN + "/v1/stream")).body!.getReader();
    failing.push("a");
    expect(new TextDecoder().decode((await failed.read()).value)).toBe("a");
    failing.fail();
    await expect(failed.read()).rejects.toBeInstanceOf(TypeError);
    expect(failing.cancelled).toBe(false);
    // Nor is a stream that ended and whose request is aborted after.
    const ended = new StreamScript();
    const after = new AbortController();
    f.on("GET", "/v1/stream", { status: 200, stream: ended });
    ended.push("a");
    ended.end();
    expect(await chunks((await f.fetch(ORIGIN + "/v1/stream", { signal: after.signal })).body!)).toEqual(["a"]);
    after.abort();
    expect(ended.cancelled).toBe(false);
  });
});

describe("the clock", () => {
  it("theClockRunsTimersInOrderAndSleepObeysItsSignal", async () => {
    expect(new TestClock(5).now()).toBe(5);
    const clock = new TestClock();
    expect([clock.now(), clock.pending]).toEqual([T0, 0]);
    const ran: string[] = [];
    const at = (name: string) => (): void => { ran.push(name + " at " + (clock.now() - T0)); };
    // Its functions go by themselves, as a module that is handed them calls them.
    const { now, setTimeout, clearTimeout, sleep } = clock;
    setTimeout(at("c"), 300);
    setTimeout(at("a"), 100);
    const cleared = setTimeout(at("never"), 150);
    setTimeout(at("b"), 200);
    setTimeout(at("a again"), 100);
    // A timer set by a timer runs in its own turn, when its time is within the step.
    setTimeout(() => { setTimeout(at("a's own"), 50); }, 100);
    expect(clock.pending).toBe(6);
    clearTimeout(cleared);
    clearTimeout(cleared);
    clearTimeout("no timer");
    expect(clock.pending).toBe(5);

    await clock.advance(99);
    expect([ran, now() - T0]).toEqual([[], 99]);
    await clock.advance(151);
    expect(ran).toEqual(["a at 100", "a again at 100", "a's own at 150", "b at 200"]);
    expect([now() - T0, clock.pending]).toEqual([250, 1]);
    await clock.advance(50);
    expect(ran.at(-1)).toBe("c at 300");
    expect([now() - T0, clock.pending]).toEqual([300, 0]);
    // A timer of no time at all still waits for the clock to be moved, by nothing if need be.
    setTimeout(at("d"), 0);
    expect(ran.at(-1)).toBe("c at 300");
    await clock.advance(0);
    expect(ran.at(-1)).toBe("d at 300");

    // A sleep ends at its time and not a millisecond before.
    let slept = "sleeping";
    const sleeping = sleep(1000).then(() => { slept = "slept"; });
    expect(clock.pending).toBe(1);
    await clock.advance(999);
    expect(slept).toBe("sleeping");
    await clock.advance(1);
    await sleeping;
    expect([slept, clock.pending]).toEqual(["slept", 0]);
    // A sleep whose signal aborts rejects with an AbortError and leaves no timer; so does one whose signal had aborted.
    const stop = new AbortController();
    const stopped = outcome(sleep(1000, stop.signal));
    expect(clock.pending).toBe(1);
    stop.abort();
    expect(await stopped).toBe("AbortError");
    expect(clock.pending).toBe(0);
    expect(await outcome(sleep(1000, stop.signal))).toBe("AbortError");
    expect(clock.pending).toBe(0);
    // A sleep that ended listens to its signal no more.
    const kept = new AbortController();
    const whole = sleep(10, kept.signal);
    await clock.advance(10);
    await whole;
    kept.abort();
    await settle();
  });

  it("theClockLetsWhatATimerBeganEndBeforeItMovesOn", async () => {
    const clock = new TestClock();
    const done: string[] = [];
    // Work begun just before the clock moves sets its timer at the time it began.
    void signThenStore(done, "before").then(() => clock.setTimeout(() => done.push("its timer at " + (clock.now() - T0)), 100));
    // Work a timer begins has ended, and has set its own timer, before a later timer runs.
    clock.setTimeout(() => {
      void signThenStore(done, "first").then(() => clock.setTimeout(() => done.push("first's timer at " + (clock.now() - T0)), 10));
    }, 50);
    clock.setTimeout(() => done.push("second at " + (clock.now() - T0)), 70);
    await clock.advance(100);
    expect(done).toEqual(["before", "first", "first's timer at 60", "second at 70", "its timer at 100"]);
    expect(clock.pending).toBe(0);
  });

  it("settleWaitsForSignaturesAndForTheDatabasesTasks", async () => {
    const done: string[] = [];
    void signThenStore(done, "one").then(() => signThenStore(done, "two")).then(() => signThenStore(done, "three"));
    expect(done).toEqual([]);
    await settle();
    expect(done).toEqual(["one", "two", "three"]);
    // With nothing on its way it returns, and two at once do not wait for each other.
    await Promise.all([settle(), settle()]);
  });

  // A draw of random bytes, a request's nonce or a new id, is over when it returns: it has no callback, and Node tells
  // of its job's end only when the garbage collector takes the job. Counted as work on its way, each draw kept settle
  // turning the loop until a collection happened to run, a quarter of a second and more on a loaded machine, and never
  // the same twice: the suite's cases that timed out under load were waiting for that. So settle makes its one turn
  // of the loop here, and no more. The turns are counted by the tasks settle sets, the only ones in this case.
  it("settleWaitsForNoDrawOfRandomBytesWhichIsOverWhenItReturns", async () => {
    const real = globalThis.setImmediate;
    let turns = 0;
    globalThis.setImmediate = Object.assign((...task: Parameters<typeof real>) => {
      turns += 1;
      return real(...task);
    }, { __promisify__: real.__promisify__ });
    try {
      crypto.getRandomValues(new Uint8Array(16));
      // A new id draws from a store of random bytes that Node fills again every so often: enough of them to fill it more than once.
      for (let drawn = 0; drawn < 400; drawn += 1) crypto.randomUUID();
      await settle();
      expect(turns).toBe(1);
      // And a job that does call back is waited for still, after such a draw as before it.
      const done: string[] = [];
      crypto.getRandomValues(new Uint8Array(16));
      void signThenStore(done, "signed");
      await settle();
      expect(done).toEqual(["signed"]);
    } finally {
      globalThis.setImmediate = real;
    }
  });
});
