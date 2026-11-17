// Spike S5's own configuration: the two engines, headless, with no gateway and
// no global setup. scripts/engines.sh runs it; npm run e2e never does.
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";

const viewport = { width: 390, height: 844 };

export default defineConfig({
  testDir: dirname(fileURLToPath(import.meta.url)),
  testMatch: "s5-css.spec.ts",
  workers: 1,
  retries: 0,
  reporter: "list",
  use: { headless: true },
  projects: [
    { name: "webkit", use: { browserName: "webkit", viewport } },
    { name: "chromium", use: { browserName: "chromium", viewport } },
  ],
});
