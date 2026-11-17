import assert from "node:assert/strict";

import { test as base, type Page } from "@playwright/test";

import { BLANK } from "./bare.ts";
import { type SafariPage, startSafari } from "./safari.ts";

/** NOTE: what drives the browser: Playwright, or Safari's own driver for the Safari installed on this Mac. */
export type Driver = "playwright" | "safari";

/** NOTE: the tag of a check that selects text by dragging the mouse, which Safari's driver cannot do. */
export const DRAGS_TO_SELECT = "@drags-to-select";

type Safari = Awaited<ReturnType<typeof startSafari>>;

/**
 * NOTE: every check imports `test` from here. It gives a check its page, from Playwright or from Safari's driver, skips
 * with the reason what the browser cannot do, and fails a check whose page reported an error, whatever it asserted.
 */
export const test = base.extend<{ pageErrors: void }, { driver: Driver; safari: Safari | null }>({
  driver: ["playwright", { option: true, scope: "worker" }],

  safari: [
    async ({ driver }, use) => {
      if (driver !== "safari") {
        await use(null);
        return;
      }
      const safari = await startSafari(BLANK);
      await use(safari);
      await safari.close();
    },
    { scope: "worker" },
  ],

  /** TRADEOFF: Playwright's own page is made for Safari too, and left unused, so the other browsers keep its traces and options. */
  page: async ({ page, safari, viewport, hasTouch }, use, testInfo) => {
    if (!safari) {
      await use(page);
      return;
    }
    testInfo.skip(hasTouch, "Safari's driver has no touch");
    testInfo.skip(testInfo.tags.includes(DRAGS_TO_SELECT), "Safari's driver cannot select text by dragging");
    const opened = await safari.open(viewport ?? { width: 1440, height: 900 });
    try {
      await use(opened as unknown as Page);
    } finally {
      await opened.close();
    }
  },

  pageErrors: [
    async ({ page, safari }, use) => {
      const problems: string[] = [];
      if (!safari) {
        page.on("pageerror", (error) => problems.push(String(error)));
        page.on("console", (message) => {
          if (message.type() === "error" && !message.text().includes("favicon")) problems.push(message.text());
        });
      }
      await use();
      const seen = safari ? await (page as unknown as SafariPage).problems() : problems;
      assert.deepEqual(
        seen.filter((text) => !text.includes("404")),
        [],
        "the page reported no errors",
      );
    },
    { auto: true },
  ],
});

export { expect } from "@playwright/test";
