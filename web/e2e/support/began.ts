// The fixture fleet's two prose sessions put back as a fleet just started has them, with hera's part of it awaited
// on a page: what `prosePutBack` of support/fleet.ts does to the fleet, which says why and what the files of one
// run left under each other, and the two waits that only a paired page can make. The fixtures call it before the
// first test of each spec file, on a device of their own (fixtures.ts, `proseBegan`); a case whose own run leaves
// a session otherwise than it needs it calls it itself, on its own page.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { parseWireTime } from "../../src/core/wire/time";
import { LIVE_WAIT_MS } from "../fixtures";
import { syncNow } from "./appPage";
import { prosePutBack } from "./fleet";
import { listsProseAsItBegan, member, ROW_WAIT_MS } from "./page";

// How long hera has to read a pass: her tick is every 5 s, and a pass is read at the tick after it was made.
const PASS_READ_MS = 30_000;

// hera has read a pass that the scanner made at `since` or later: a sync's health is asked until its scanner's
// last pass is no older than that (as `fleetIsRead` of e2e/phase2d.spec.ts asks it). Her health is of the same
// tick's snapshot as what her engine made of that pass (the gateway's engine.py, `tick`), so that once a sync
// says the pass, she has taken it.
async function passReadSince(page: Page, since: number): Promise<void> {
  await expect.poll(async () => {
    const answered = page.waitForResponse((response) => new URL(response.url()).pathname === "/v1/sync" && response.status() === 200, { timeout: LIVE_WAIT_MS });
    await syncNow(page);
    const sync: unknown = await (await answered).json();
    const at = member(member(member(sync, "health"), "scanner"), "last_pass_at");
    return typeof at === "string" && (parseWireTime(at) ?? 0) >= since;
  }, { message: "hera has read a pass made since the fleet's prose sessions were put back", timeout: PASS_READ_MS }).toBe(true);
}

// The fleet's prose sessions as a fleet just started has them, and the Inbox of `page` listing them so: `page`
// is a paired page that stands at the stream, live. Where both stand as they began, nothing is done and nothing
// awaited. Else the first step is made (`prosePutBack`); hera is awaited until she has read a pass made since;
// the second step is made; and the list is awaited until it reads the two as the fleet began them
// (`listsProseAsItBegan` of support/page.ts), for `within` ms. The titles of the sessions that were put back.
//
// A wait that ends unmet throws, with what was read last: the caller says whether that fails its test.
export async function proseAsItBegan(page: Page, within: number = ROW_WAIT_MS): Promise<string[]> {
  const put = prosePutBack();
  if (put.since === null) return put.changed;
  await passReadSince(page, put.since);
  put.finish();
  await listsProseAsItBegan(page, put.began, within);
  return put.changed;
}

// Whether both prose sessions stand as the fleet began them, so that `proseAsItBegan` would do nothing: read off
// the fleet's own files and panes, with no page.
export { proseStandsAsItBegan } from "./fleet";
