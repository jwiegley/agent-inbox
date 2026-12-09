// The fixture fleet's own session for a question of Pi's `ask_user` (CC-166
// to CC-168; `dev-fleet pi-ask`, the gateway's devfleet/askfleet.py):
// dev-ask, a Pi session stopped inside the call, which is no part of the
// fleet that `up` starts. With no flag the call has a question and no
// options, in Pi's own input form: its item has no option and its Reply is
// typed into the form's line. With `--options` it has three options, in
// pi-ask-user's box at its list; with `--options --editor` the box stands at
// its editor of a typed answer, empty, and with `--options --words` the
// editor holds words. `dev-fleet set dev-ask undelivered=at_terminal` ends
// the next tap's answer not delivered at once, after which the question
// comes back by itself (CC-167); that word holds for a tap, not for a Reply.
//
// hera reads the session's record once a round, about 10 s: a question's
// row follows its asking by that much, and the item of a question that was
// ended may be listed a round longer. A Reply to that older item is one to
// a call that is over (`That question changed or was answered locally. No
// input sent.`), so a case takes the row of the question it asked by the
// item's id: the rows that the list shows for the session before the asking
// are noted, and the new question's is the one that is none of them.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { expect } from "@playwright/test";
import { ownDevice } from "./chat";
import { fleet } from "./fleet";
import { HOLD_S, LIST_SETTLE_MS, ROW_WAIT_MS, rowButton, waitedOut } from "./page";
import type { Watched } from "./page";

// The session's title.
export const ASK = "dev-ask";

// The ids of the items whose rows the list shows for dev-ask now.
export function askRows(page: Page): Promise<string[]> {
  return page.locator('[data-testid="stream"] [data-testid="row"][data-item]').evaluateAll((rows, title) => rows
    .filter((row) => row.querySelector('[data-testid="row-title"]')?.textContent === title).map((row) => row.getAttribute("data-item") ?? ""), ASK);
}

// dev-ask asks a question anew, with `flags`, any earlier one ended first: the id of the new question's item, whose row is then on the list of `page`.
export async function asks(page: Page, flags: readonly string[] = []): Promise<string> {
  fleet(["pi-ask", "--end"]);
  const before = await askRows(page);
  const asked = fleet(["pi-ask", ...flags]);
  expect([asked.status, asked.stdout + asked.stderr], "dev-fleet pi-ask " + flags.join(" ")).toEqual([0, ASK + ": a question waits\n"]);
  let id = "";
  await expect.poll(async () => {
    id = (await askRows(page)).find((one) => !before.includes(one)) ?? "";
    return id;
  }, { message: "the row of the question just asked", timeout: ROW_WAIT_MS }).not.toBe("");
  return id;
}

// A device of the case's own stands at the list, under a hold of HOLD_S, and dev-ask asks a question anew, with
// `flags`: the device, and the id of the new question's item.
export async function askedDevice(fresh: BrowserContext, flags: readonly string[] = []): Promise<{ page: Page; seen: Watched; id: string }> {
  fleet(["pi-ask", "--end"]);
  const device = await ownDevice(fresh, HOLD_S);
  await expect(device.page.locator('[data-testid="stream"] [data-testid="row"][data-item]').first()).toBeVisible({ timeout: ROW_WAIT_MS });
  await waitedOut(device.page, LIST_SETTLE_MS);
  return { ...device, id: await asks(device.page, flags) };
}

// The session is taken away, and the fleet's word for its answers is the plain one again: what a case leaves, whatever it came to.
export function endAsk(): void {
  fleet(["set", ASK, "undelivered=none"]);
  fleet(["pi-ask", "--end"]);
}

// A row's Reply, pressed: its own button at the row's end under a mouse, and its menu's entry on a phone.
export async function pressReply(page: Page, row: Locator, phone: boolean): Promise<void> {
  if (phone) {
    await row.dispatchEvent("contextmenu");
    await page.getByTestId("row-menu").locator('[data-testid="menu-item"][data-action="reply"]').click();
  } else {
    await row.hover();
    await rowButton(row, "reply").click();
  }
}

// Every control of `root`: what it is, what it says it does, and whether it is disabled or says so.
export function controlsOf(root: Locator): Promise<[string | null, string | null, boolean][]> {
  return root.locator("button, a, input, textarea, select").evaluateAll((all) => all.map((one): [string | null, string | null, boolean] =>
    [one.getAttribute("data-testid"), one.getAttribute("data-action"), (one as HTMLButtonElement).disabled === true || one.getAttribute("aria-disabled") === "true"]));
}
