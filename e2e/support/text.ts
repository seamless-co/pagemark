import assert from "node:assert/strict";

import type { Page } from "@playwright/test";

export const squash = (text: string) => text.replace(/\s+/g, " ").trim();

export const selectedText = (page: Page) => page.evaluate(() => String(document.getSelection()));

/** NOTE: what a copy puts on the clipboard, read from the copy itself so no clipboard permission is needed. */
export async function copiedText(page: Page, by?: () => Promise<void>): Promise<string> {
  await page.evaluate(() => {
    const held = window as unknown as { pagemarkCopied?: string };
    held.pagemarkCopied = undefined;
    document.addEventListener("copy", (event) => (held.pagemarkCopied = event.clipboardData?.getData("text/plain") ?? ""), { once: true });
  });
  const read = () => page.evaluate(() => (window as unknown as { pagemarkCopied?: string }).pagemarkCopied);
  if (by) {
    await by();
  } else {
    await page.keyboard.press("ControlOrMeta+KeyC");
    if ((await read()) === undefined) await page.evaluate(() => document.execCommand("copy"));
  }
  const copied = await read();
  assert.ok(copied !== undefined, "a copy was made");
  return copied;
}
