// The fleet at a glance under an Inbox that lists nothing (John's word of 2026-12-04, J158; src/core/stream/glance.ts,
// src/ui/stream/FleetGlance.tsx), in a browser, against the fixture fleet: "Once I finish answering all items in the
// inbox, and it takes me to a relatively blank screens, I'd like to see a one-line-per-session summary of the
// current health of my entire fleet: Green if it's currently working; yellow if it's waiting on something, is
// paused, or is presently asking a question; red if the goal is showing as "blocked"; and gray if it's inactive and
// not presently in any of those states."
//
// Each case stands on a device of its own whose Inbox lists only what the case itself declares (`ownList`), so
// that the list is empty when the case means it to be, whatever the fleet's own sessions ask meanwhile; the fleet
// itself is hera's, read by the page as it stands: the summary's lines are held against the snapshot hera served
// that page (`lastFleet`), by a table of colours that is the test's own. The fixture fleet holds every colour:
// sessions that work, that ask, that are limited, paused or stale, two in error, and those at rest and stopped.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { expect, LIVE_WAIT_MS, pairIn, test } from "./fixtures";
import { declaredPoll, KEEP, PROSE } from "./support/appPage";
import { objectOf } from "./support/digest";
import { lastFleet, noteFleet } from "./support/fleetPage";
import type { ServedSession } from "./support/fleetPage";
import { uniqueName } from "./support/gateway";
import { HAND_MS, openStream, option, rowButton, rowOf, ROW_WAIT_MS } from "./support/page";

const GLANCE_TEST_MS = 240_000;
// How long the page may take to clear the pane of an item that an empty Inbox no longer lists (INBOX_ZERO_CLEAR_MS, and a write's own time).
const CLEARED_WAIT_MS = 30_000;

// The colour of each status hera serves (C3.8), as John's word has it: the test's own table.
const COLOUR: Record<string, string> = {
  working: "green", needs_you: "yellow", limited: "yellow", paused: "yellow", stale: "yellow", unreachable: "yellow", error: "red", idle: "grey", stopped: "grey",
};
const ORDER = ["red", "yellow", "green", "grey"];

// For every page of `context`, loaded from now on: only the items whose `ask` begins with `mine` are rows of the
// Inbox; each other is served as one a conductor says, which the Inbox does not list. Of a sync's events by a route
// (as e2e/tools.spec.ts has it, `listOnly`), and of the stream's frames too, by the page's own `fetch` wrapped
// before the client takes it: a session that answers a poll says more, hera pages its chat, and that frame would
// else make a row of the fleet's own under a list a test has just emptied (seen 2026-12-04, once in Firefox, as
// the line of an empty Inbox that never came). Nothing else of a frame is touched, and no other call is read.
async function ownList(context: BrowserContext, mine: string): Promise<void> {
  await context.route("**/v1/sync*", async (route) => {
    const response = await route.fetch();
    if (!response.ok()) return route.fulfill({ response });
    const sync = objectOf(await response.json());
    const events = (Array.isArray(sync["events"]) ? sync["events"] as unknown[] : []).map((one) => {
      if (typeof one !== "object" || one === null || objectOf(one)["type"] !== "item") return one;
      const event = objectOf(one), data = objectOf(event["data"]);
      return String(data["ask"]).startsWith(mine) ? event : { ...event, data: { ...data, asker: { ...objectOf(data["asker"]), conductor: "director" } } };
    });
    return route.fulfill({ status: response.status(), contentType: "application/json", body: JSON.stringify({ ...sync, events }) });
  });
  await context.addInitScript((prefix) => {
    const real = window.fetch.bind(window);
    // A frame's `data:` line, an item's made a conductor's unless it is the test's own.
    const line = (text: string, event: { name: string | null }): string => {
      if (text === "") event.name = null;
      else if (text.startsWith("event:")) event.name = text.slice(6).trim();
      else if (text.startsWith("data:") && event.name === "item") {
        try {
          const said: unknown = JSON.parse(text.slice(5));
          const outer = typeof said === "object" && said !== null ? said as Record<string, unknown> : {};
          const inner = typeof outer["data"] === "object" && outer["data"] !== null ? outer["data"] as Record<string, unknown> : outer;
          if (!String(inner["ask"]).startsWith(prefix)) {
            inner["asker"] = { ...(typeof inner["asker"] === "object" && inner["asker"] !== null ? inner["asker"] : {}), conductor: "director" };
            return "data: " + JSON.stringify(said);
          }
        } catch {
          // A line that is no JSON is passed on as it is.
        }
      }
      return text;
    };
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const response = await real(input, init);
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (new URL(url, location.href).pathname !== "/v1/stream" || response.body === null || !response.ok) return response;
      const event: { name: string | null } = { name: null }, decoder = new TextDecoder(), encoder = new TextEncoder();
      let rest = "";
      const frames = new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, out) {
          const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
          rest = lines.pop() ?? "";
          if (lines.length > 0) out.enqueue(encoder.encode(lines.map((one) => line(one, event)).join("\n") + "\n"));
        },
        flush(out) {
          if (rest !== "") out.enqueue(encoder.encode(line(rest, event)));
        },
      });
      return new Response(response.body.pipeThrough(frames), { status: response.status, statusText: response.statusText, headers: response.headers });
    };
  }, mine);
}

const glanceOf = (page: Page): Locator => page.getByTestId("fleet-glance");

// Where the summary stands, drawn once: in one column in the list, under the line of an empty Inbox; beside a
// detail, in two columns and in three, in the detail's pane, which is the blank he is left at there, and not in
// the list's column. `[in the list, in the detail]`.
async function stands(page: Page): Promise<[number, number]> {
  return [await page.locator('[data-testid="list"] [data-testid="fleet-glance"]').count(), await page.locator('[data-testid="detail"] [data-testid="fleet-glance"]').count()];
}

// The summary's lines as drawn: each line's colour, title and host, in the order they stand.
function drawn(page: Page): Promise<[string | null, string, string][]> {
  return page.locator('[data-testid="fleet-glance-line"]').evaluateAll((lines) => lines.map((line) => [line.getAttribute("data-colour"),
    line.querySelector(".glance-title")?.textContent ?? "", line.querySelector(".glance-host")?.textContent ?? ""]));
}

// The lines that `sessions`, a snapshot hera served, come to: one a session, by colour and then by title.
function expected(sessions: readonly ServedSession[]): [string, string, string][] {
  const lines = sessions.map((one): [string, string, string, string] => [COLOUR[one.status] ?? "grey", one.title ?? one.id, one.host, one.id]);
  lines.sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]) || a[1].localeCompare(b[1]) || a[3].localeCompare(b[3]));
  return lines.map(([colour, title, host]) => [colour, title, host]);
}

test("theFleetStandsAtAGlanceUnderAnInboxAnsweredThrough", async ({ fresh }, info) => {
  test.setTimeout(GLANCE_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const mine = "Keep the fixture glance of " + info.project.name + " at " + String(Date.now());
  await ownList(fresh, mine);
  const { page } = await pairIn(fresh, uniqueName("glance"));
  noteFleet(page);
  await openStream(page);
  const clear = page.getByTestId("stream-clear");
  await expect(clear).toBeVisible({ timeout: ROW_WAIT_MS });

  // On a fresh open of an Inbox that lists nothing, with no Fleet opened before it.
  await expect(glanceOf(page), "the summary under an empty Inbox").toBeVisible({ timeout: LIVE_WAIT_MS });
  expect(await stands(page), "drawn once: in the list in one column, in the detail's pane beside one").toEqual(phone ? [1, 0] : [0, 1]);
  if (phone) {
    const line = await clear.boundingBox(), summary = await glanceOf(page).boundingBox();
    expect((summary?.y ?? 0) >= (line?.y ?? 0) + (line?.height ?? 0) - 0.5, "under the line of an empty Inbox").toBe(true);
  }
  await expect.poll(async () => drawn(page), "a line a session, each its colour").toEqual(expected((await lastFleet(page)).sessions));

  // An item arrives: the summary leaves, and comes back when it is answered.
  const first = declaredPoll(mine + ", its first row?");
  const row = rowOf(page, first);
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(glanceOf(page), "no summary while a row is listed").toHaveCount(0);
  const keep = rowButton(row, "answer:A");
  await expect(keep).toHaveText(KEEP);
  await expect(keep).toBeEnabled({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(HAND_MS);
  if (phone) await keep.tap();
  else await keep.click();
  await expect(page.getByTestId("strip-line")).toHaveText("Answered " + KEEP + " \u00B7 " + PROSE);
  await expect(row).toHaveCount(0);
  await expect(clear).toBeVisible();
  await expect(glanceOf(page), "the summary, once the Inbox is answered through").toBeVisible({ timeout: LIVE_WAIT_MS });
  await expect.poll(async () => drawn(page)).toEqual(expected((await lastFleet(page)).sessions));
  expect(await stands(page)).toEqual(phone ? [1, 0] : [0, 1]);
});

// Beside a detail the last item is answered on its own screen, in the detail's pane, and that is the screen the
// page then clears (J138): the summary comes there by itself, in the blank he is left at, a few seconds after the
// answer. The desktop projects, where a detail stands beside the list.
test("besideAListTheSummaryComesInThePaneThatTheLastAnswerEmptied", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a detail beside the list");
  test.setTimeout(GLANCE_TEST_MS);
  const mine = "Keep the fixture glance of " + info.project.name + " in its pane at " + String(Date.now());
  await ownList(fresh, mine);
  const { page } = await pairIn(fresh, uniqueName("glance"));
  await openStream(page);
  await expect(page.getByTestId("stream-clear")).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(glanceOf(page)).toBeVisible({ timeout: LIVE_WAIT_MS });
  const only = declaredPoll(mine + ", its one row?");
  const row = rowOf(page, only);
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(glanceOf(page)).toHaveCount(0);
  // Opened beside the list, and answered there.
  await row.getByTestId("row-open").click();
  const item = page.getByTestId("item");
  await expect(item).toHaveAttribute("data-item", only);
  await expect(glanceOf(page), "no summary while an item's screen has the pane").toHaveCount(0);
  const keep = option(page, "A");
  await expect(keep).toBeEnabled({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(HAND_MS);
  await keep.click();
  await expect(row).toHaveCount(0);
  await expect(page.getByTestId("stream-clear")).toBeVisible();
  // The pane is cleared by the page, and the summary stands in it.
  await expect(item, "the item's screen is cleared from the pane").toHaveCount(0, { timeout: CLEARED_WAIT_MS });
  await expect(glanceOf(page), "the summary, in the pane the last answer emptied").toBeVisible({ timeout: LIVE_WAIT_MS });
  expect(await stands(page)).toEqual([0, 1]);
});
