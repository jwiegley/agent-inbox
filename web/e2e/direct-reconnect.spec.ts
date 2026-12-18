import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { expect, LIVE_WAIT_MS, test } from "./fixtures";
import { readEnv } from "./support/env";
import { answersSent, answersTaken, atTheStream } from "./support/wholeForm";
import { goOnline, itemWrites, ROW_START, ROW_WAIT_MS, setVisibility, WRITE_WAIT_MS } from "./support/page";
import { takeOfflineLines, untilControlled, wholeOffline } from "./support/worker";

test.use({ pageWorker: "allow" });

function fixture(action: string): string {
  const env = readEnv(), cwd = join(env.repoRoot, "gateway");
  return execFileSync(join(cwd, ".venv/bin/python"), ["-m", "tests.question_fleet", env.stateDir, action],
    { cwd, encoding: "utf8", timeout: 40_000 }).trim();
}

test("a real direct question recovers its live form after an offline reload", async ({ fresh, guard }) => {
  test.skip(!readEnv().fleet || !process.env.AGENT_INBOX_ASK_LIVE_EXT, "requires fixture fleet and managed Pi package");
  test.setTimeout(150_000);
  const { page, seen } = await atTheStream(fresh, "direct-reconnect");
  try {
    fixture("single");
    const row = page.getByTestId("row").filter({ hasText: "Pick a sample" });
    await expect(row).toHaveCount(1, { timeout: ROW_WAIT_MS });
    await row.getByTestId("row-open").click({ position: ROW_START });
    const editor = page.getByTestId("direct-questions");
    await expect(editor).toBeVisible({ timeout: LIVE_WAIT_MS });
    await editor.getByRole("button", { name: "Beta" }).click();
    await untilControlled(page);
    await wholeOffline(fresh, true);
    await setVisibility(page, "hidden");
    await setVisibility(page, "visible");
    await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "backoff", { timeout: LIVE_WAIT_MS });
    await page.reload({ waitUntil: "domcontentloaded" });
    await wholeOffline(fresh, false);
    await goOnline(page);
    await expect(editor).toBeVisible({ timeout: LIVE_WAIT_MS });
    expect(itemWrites(seen)).toEqual([]);
    await editor.getByRole("button", { name: "Beta" }).click();
    await editor.getByTestId("review-direct").click();
    await editor.getByTestId("send-direct").click();
    await expect.poll(() => answersTaken(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    await expect.poll(() => fixture("result"), { timeout: 30_000, intervals: [2000] }).toContain("User answered: Beta");
    expect(answersSent(seen)).toHaveLength(1);
    expect(takeOfflineLines(guard)).toBeGreaterThan(0);
  } finally {
    await wholeOffline(fresh, false);
    fixture("stop");
  }
});
