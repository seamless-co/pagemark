import { defineConfig } from "vitest/config";

/**
 * NOTE: the unit tests, in Node: each part's own in its `test/` folder, and the layers' in `test/`. They are named
 * `*.test.ts`. The browser checks are Playwright's, named `*.spec.ts`, so neither runner picks up the other's files.
 */
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts", "packages/*/test/**/*.test.ts"],
    environment: "node",
    /** NOTE: reading a scan with OCR takes seconds, and the server's tests read several. */
    testTimeout: 60_000,
  },
});
