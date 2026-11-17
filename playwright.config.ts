import { defineConfig } from "@playwright/test";

import { API, DEMO } from "./e2e/support/server.ts";
import type { Driver } from "./e2e/support/test.ts";

/**
 * NOTE: the browser checks: what a reader sees in the demo, in a real browser, against the demo's server. They are
 * named `*.spec.ts`; the unit tests are Vitest's, named `*.test.ts`. A project for each browser: Playwright's own
 * Chromium, Firefox and WebKit, and the Safari installed on this Mac, driven through its own driver.
 */
export default defineConfig<object, { driver: Driver }>({
  testDir: "e2e",
  testMatch: "**/*.spec.ts",
  globalSetup: "./e2e/global-setup.ts",
  timeout: 90_000,
  reporter: [["list"]],
  use: {
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    trace: "retain-on-failure",
  },
  /** NOTE: started only when not running already, as they are while a contributor works with `pnpm dev`. */
  webServer: [
    { command: "pnpm --filter pagemark-server dev", url: `${API}/api/documents`, reuseExistingServer: true, timeout: 60_000 },
    { command: "pnpm --filter pagemark-demo dev", url: DEMO, reuseExistingServer: true, timeout: 60_000 },
  ],
  projects: [
    { name: "chromium", use: { browserName: "chromium", channel: "chromium" } },
    { name: "firefox", use: { browserName: "firefox" } },
    { name: "webkit", use: { browserName: "webkit" } },
    { name: "safari", use: { browserName: "webkit", driver: "safari", trace: "off" } },
  ],
});
