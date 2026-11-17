import assert from "node:assert/strict";
import path from "node:path";

import type { Page } from "@playwright/test";

import { findQuote } from "../../packages/core/src/index.ts";
import { assertSameBox, boxesOf, type PlaceOf, placeUpright } from "./geometry.ts";
import { pageAt } from "./layout.ts";
import { DEMO, FIXTURES, idOf, reading } from "./server.ts";
import { squash } from "./text.ts";

/** NOTE: opens a made-up file in the demo, drawn by the server or by this browser, and waits for its first picture. */
export async function open(page: Page, name: string, draw = "server"): Promise<string> {
  const id = await idOf(name);
  await page.goto(`${DEMO}/?draw=${draw}#${id}`);
  await page.waitForSelector(".pm-page .pm-image[data-scale]", { timeout: 30_000 });
  return id;
}

/** NOTE: opens a made-up file in the demo's page that has no server, chosen as a reader chooses one, and waits for its first picture. */
export async function openLocal(page: Page, name: string): Promise<void> {
  await page.goto(`${DEMO}/local.html`);
  await page.setInputFiles('input[type="file"]', path.join(FIXTURES, name));
  await page.waitForSelector(".pm-page .pm-image[data-scale]", { timeout: 30_000 });
}

/** NOTE: compares the open document with an earlier version of it, and waits for the second pane's picture and the list of changes. */
export async function openComparison(page: Page, earlier: string): Promise<void> {
  await page.selectOption('select[aria-label="Compare with an earlier version"]', { label: earlier });
  await page.waitForSelector(".pane:nth-child(2) .pm-page .pm-image[data-scale]");
  await page.waitForSelector(".changes li", { state: "attached" });
}

/** NOTE: the text of the demo's side panel under a heading. */
export async function panel(page: Page, heading: string): Promise<string> {
  return squash(await page.locator(".panel section", { has: page.locator("h2", { hasText: heading }) }).innerText());
}

/** NOTE: a panel's text once it holds `words`, or what it holds after a wait when it never does. A panel that follows the browser's selection changes a moment after the selection does. */
export async function panelWith(page: Page, heading: string, words: string): Promise<string> {
  const section = page.locator(".panel section", { has: page.locator("h2", { hasText: heading }) });
  await section.filter({ hasText: words }).waitFor({ timeout: 3000 }).catch(() => undefined);
  return panel(page, heading);
}

/** NOTE: waits for the demo's count of matches, as "2 of 3", to read `wanted`. */
export async function waitForCount(page: Page, wanted: string): Promise<void> {
  await page.waitForFunction((text) => document.querySelector(".count")?.textContent?.trim() === text, wanted, { timeout: 15_000 });
}

/** NOTE: the first match of a quote is marked on its words, each edge within a few pixels, on pagemark's pages or a frame's own. */
export async function assertMarkOnWords(page: Page, id: string, quote: string, pageSelector = pageAt, placeOf: PlaceOf = placeUpright): Promise<void> {
  const read = await reading(id);
  const [match] = findQuote(read.pages, quote);
  const rect = match?.rects[0];
  const first = read.pages[match?.page ?? 0];
  assert.ok(match && rect && first, `"${quote}" is in the reading`);
  const [bounds, drawn] = await boxesOf(page, [pageSelector(match.page), '[data-mark-id="match-0"]']);
  assert.ok(bounds && drawn);
  assertSameBox(drawn, placeOf(bounds, first, rect), 4, `the mark of "${quote}" lies on its words`);
}
