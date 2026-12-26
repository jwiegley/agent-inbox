// The fixture fleet's two prose sessions put back as a fleet just started has them, with hera's part of it awaited
// on a page: what `prosePutBack` of support/fleet.ts does to the fleet, which says why and what the files of one
// run left under each other, and the two waits that only a paired page can make. The fixtures call it before the
// first test of each spec file, on a device of their own (fixtures.ts, `proseBegan`), by its two parts, since a
// list that hera has not come to is the one thing there that fails no test; a case whose own run leaves a
// session otherwise than it needs it calls the whole itself, on its own page.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { parseWireTime } from "../../src/core/wire/time";
import { LIVE_WAIT_MS } from "../fixtures";
import { syncNow, toTheStream } from "./appPage";
import { openChat } from "./chat";
import { prosePutBack, scan } from "./fleet";
import type { ProseBegan } from "./fleet";
import { ACT_WAIT_MS, listsProseAsItBegan, member, proseListed, ROW_WAIT_MS, WRITE_WAIT_MS } from "./page";

// How long hera has to read a pass: her tick is every 5 s, and a pass is read at the tick after it was made.
const PASS_READ_MS = 30_000;

// hera has read a pass that the scanner made at `since` or later: a sync's health is asked until its scanner's
// last pass is no older than that (as `fleetIsRead` of e2e/phase2d.spec.ts asks it). Her health is of the same
// tick's snapshot as what her engine made of that pass (the gateway's engine.py, `tick`), so that once a sync
// says the pass, she has taken it. A pass is stamped with its second alone, so it is held to the second of `since`:
// a pass that ends in the second it was asked for in would else read as older, until the loop's next, a minute on.
async function passReadSince(page: Page, since: number): Promise<void> {
  await expect.poll(async () => {
    const answered = page.waitForResponse((response) => new URL(response.url()).pathname === "/v1/sync" && response.status() === 200, { timeout: LIVE_WAIT_MS });
    await syncNow(page);
    const sync: unknown = await (await answered).json();
    const at = member(member(member(sync, "health"), "scanner"), "last_pass_at");
    return typeof at === "string" && (parseWireTime(at) ?? 0) >= Math.floor(since / 1_000) * 1_000;
  }, { message: "hera has read a pass made since the fleet's prose sessions were put back", timeout: PASS_READ_MS }).toBe(true);
}

// The chat of each session that asks nothing as the fleet begins, where it is a row of `page`'s Inbox, put down as
// he puts a chat down, by Done for now on its screen. A session's reply to an answer of his own brings its chat
// into the stream whether or not it asks anything, and nothing the session says by itself takes that chat out
// again (the contracts' C1.8, "What answers a message of John's": it leaves by Done for now, by rule 9, or by rule
// 10): dev-positron's stood so behind every file that answers a poll of it (seen 2026-12-18 behind
// e2e/notify-here.spec.ts in chromium-phone, a chat's row of dev-positron's 40 s after the session had said its
// first response again). A fleet just started has no such chat. hera's taking of the Done is awaited, and the
// page is back at the stream. The page's device is one whose writes hera holds for no longer than the caller
// stays: the fixtures' own has no hold, and a case's page outlives its hold.
async function chatsPutDown(page: Page, began: readonly ProseBegan[]): Promise<void> {
  const silent = began.filter((one) => one.asks === null).map((one) => one.title);
  for (const listed of await proseListed(page, silent)) {
    if (listed.chat === null) continue;
    await openChat(page, listed.title);
    const taken = page.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/done"), { timeout: WRITE_WAIT_MS });
    await page.getByTestId("done-for-now").click({ timeout: ACT_WAIT_MS });
    expect((await taken).status(), "hera's answer to Done for now on the chat of " + listed.title).toBe(202);
    await toTheStream(page);
    // A write of a device with no hold takes effect at hera's next tick, and the fixtures' own device is revoked
    // as soon as this is over: so a tick of hers is awaited, by a pass that she has read since.
    const since = Date.now();
    scan();
    await passReadSince(page, since);
  }
}

// What `prosePutBackOn` did: what each prose session asks as the fleet begins, the titles of the sessions that
// were put back, and whether a session said anything for it, so that hera's list is still to be read
// (`listsProseAsItBegan` of support/page.ts): where only a pane was started again she has nothing to do.
export interface ProsePut { began: ProseBegan[]; changed: string[]; said: boolean }

// The fleet's prose sessions put back as a fleet just started has them, with each step of hera's awaited on
// `page`, a paired page that stands at the stream, live. Where both stand as they began, nothing is done and
// nothing awaited. Else the first step is made (`prosePutBack`); hera is awaited until she has read a pass made
// since; the second step is made; and a chat that a session which asks nothing has in the list is put down
// (chatsPutDown). What is left to await is the list's reading of the two, which is the caller's.
//
// Every step throws where it is not done, and each of them fails the test that it is made for: a command of the
// fleet's that failed, a pane that drew no composer, a pass that hera did not read in PASS_READ_MS, a Done for
// now that she did not take. None of them is a list that she has not come to yet.
export async function prosePutBackOn(page: Page): Promise<ProsePut> {
  const put = prosePutBack();
  if (put.since === null) return { began: put.began, changed: put.changed, said: false };
  await passReadSince(page, put.since);
  put.finish();
  await chatsPutDown(page, put.began);
  return { began: put.began, changed: put.changed, said: true };
}

// The fleet's prose sessions as a fleet just started has them, and the Inbox of `page` listing them so: the
// sessions are put back (`prosePutBackOn`), and the list is awaited until it reads the two as the fleet began
// them, for `within` ms. The titles of the sessions that were put back. A wait that ends unmet throws, with what
// was read last, as every step before it does.
export async function proseAsItBegan(page: Page, within: number = ROW_WAIT_MS): Promise<string[]> {
  const put = await prosePutBackOn(page);
  if (put.said) await listsProseAsItBegan(page, put.began, within);
  return put.changed;
}

// Whether both prose sessions stand as the fleet began them, so that `proseAsItBegan` would do nothing: read off
// the fleet's own files and panes, with no page.
export { proseStandsAsItBegan } from "./fleet";
