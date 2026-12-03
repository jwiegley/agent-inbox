// The page's look at hera's build list (the design, 9.3;
// src/core/net/served.ts): the bundle the list names, and null for anything
// else; one unsigned GET past the browser's own cache, which never rejects.
import { describe, expect, it } from "vitest";
import { servedBundle } from "../../../src/core/net/served";

const ORIGIN = "https://inbox.example";
const BUNDLE = "b".repeat(64);

// A fetch that answers with `status` and `body`, and keeps what it was asked.
function answering(status: number, body: string): { ask: (input: string, init?: RequestInit) => Promise<Response>; asked: [string, RequestInit | undefined][] } {
  const asked: [string, RequestInit | undefined][] = [];
  return { asked, ask: (input, init) => {
    asked.push([input, init]);
    return Promise.resolve(new Response(body, { status }));
  } };
}

describe("the bundle hera's build list names (9.3)", () => {
  it("theListsBundleIsWhatHeraServes", async () => {
    const { ask, asked } = answering(200, JSON.stringify({ bundle: BUNDLE, files: ["/assets/main-1.js"] }));
    expect(await servedBundle(ask, ORIGIN)).toBe(BUNDLE);
    // One GET of the list at the page's own origin, past the browser's cache, with nothing of the device in it.
    expect(asked).toEqual([[ORIGIN + "/build.json", { cache: "no-store", credentials: "omit" }]]);
  });

  it("anything but a list that names a bundle id is no bundle", async () => {
    for (const [status, body] of [[503, ""], [404, "{}"], [200, "<html>"], [200, "null"], [200, "[]"], [200, "{}"], [200, JSON.stringify({ bundle: 7 })],
      [200, JSON.stringify({ bundle: "B".repeat(64) })], [200, JSON.stringify({ bundle: "b".repeat(63) })]] as const)
      expect(await servedBundle(answering(status, body).ask, ORIGIN), String(status) + " " + body).toBeNull();
  });

  it("aLookIsGivenUpByTheSignalItIsHandedAndIsThenNoBundle", async () => {
    const { ask, asked } = answering(200, JSON.stringify({ bundle: BUNDLE, files: [] }));
    const look = new AbortController();
    await servedBundle(ask, ORIGIN, look.signal);
    expect(asked).toEqual([[ORIGIN + "/build.json", { cache: "no-store", credentials: "omit", signal: look.signal }]]);
    // The browser's fetch rejects a request that was given up: no bundle, and nothing rejected here.
    look.abort();
    expect(await servedBundle((_input, init) => (init?.signal?.aborted === true ? Promise.reject(new DOMException("aborted", "AbortError")) : Promise.reject(new Error("asked"))), ORIGIN, look.signal)).toBeNull();
  });

  it("a look that hera does not answer is no bundle, and rejects with nothing", async () => {
    expect(await servedBundle(() => Promise.reject(new TypeError("Failed to fetch")), ORIGIN)).toBeNull();
    expect(await servedBundle(() => {
      throw new Error("no network");
    }, ORIGIN)).toBeNull();
  });
});
