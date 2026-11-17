import assert from "node:assert/strict";

import type { Page } from "@playwright/test";

import { findQuote } from "../../packages/core/src/index.ts";
import { boxesOf, type PlaceOf, placeUpright } from "./geometry.ts";
import { pageAt } from "./layout.ts";
import { DEMO, idOf, reading } from "./server.ts";
import { squash } from "./text.ts";

/** NOTE: opens a made-up file in the demo, drawn by the server or by this browser, and waits for its first picture. */
export async function open(page: Page, name: string, draw = "server"): Promise<string> {
  const id = await idOf(name);
  await page.goto(`${DEMO}/?draw=${draw}#${id}`);
  await page.waitForSelector(".pm-page .pm-image[data-scale]", { timeout: 30_000 });
  return id;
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
  const wanted = placeOf(bounds, first, rect);
  for (const [label, a, b] of [["left", drawn.x, wanted.x], ["top", drawn.y, wanted.y], ["right", drawn.x + drawn.width, wanted.x + wanted.width], ["bottom", drawn.y + drawn.height, wanted.y + wanted.height]] as const) {
    assert.ok(Math.abs(a - b) <= 4, `the mark's ${label} edge is ${Math.round(a)}, the words' is ${Math.round(b)}`);
  }
}
