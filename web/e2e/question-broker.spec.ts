import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { expect, test } from "./fixtures";
import { readEnv } from "./support/env";
import { answersSent, answersTaken, atTheStream } from "./support/wholeForm";
import { ROW_START, ROW_WAIT_MS, WRITE_WAIT_MS } from "./support/page";

function fixture(action: string): string {
  const env = readEnv(), cwd = join(env.repoRoot, "gateway");
  return execFileSync(join(cwd, ".venv/bin/python"), ["-m", "tests.question_fleet", env.stateDir, action],
    { cwd, encoding: "utf8", timeout: 40_000 }).trim();
}

for (const mode of ["single", "mixed"]) {
  test(`Pi broker: ${mode} answer from a paired browser`, async ({ fresh, guard }) => {
    test.skip(!readEnv().fleet || !process.env.AGENT_INBOX_ASK_LIVE_EXT, "requires fixture fleet and managed Pi package");
    test.setTimeout(150_000);
    const { page, seen } = await atTheStream(fresh, "broker");
    try {
      fixture(mode);
      const row = page.getByTestId("row").filter({ hasText: "Pick a sample" });
      await expect(row).toHaveCount(1, { timeout: ROW_WAIT_MS });
      await row.getByTestId("row-open").click({ position: ROW_START });
      const editor = page.getByTestId("direct-questions");
      await expect(editor).toBeVisible({ timeout: ROW_WAIT_MS });
      await editor.getByRole("button", { name: "Beta" }).click();
      if (mode === "mixed") {
        await editor.getByRole("button", { name: "Alpha" }).click();
        await editor.getByLabel(/Optional comment/).fill("Both samples");
        await editor.getByLabel(/Your answer/).fill("Line one\nLine two");
      }
      await editor.getByTestId("review-direct").click();
      expect(answersSent(seen)).toHaveLength(0);
      await editor.getByTestId("send-direct").click();
      await expect.poll(() => answersTaken(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
      await expect.poll(() => fixture("result"), { timeout: 30_000, intervals: [2000] }).toContain(mode === "mixed" ? "Line one\nLine two" : "User answered: Beta");
      expect(answersSent(seen)).toHaveLength(1);
      expect(guard.violations).toEqual([]);
    } finally {
      fixture("stop");
    }
  });
}
