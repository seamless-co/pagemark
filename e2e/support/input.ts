import type { Page } from "@playwright/test";

type Point = { x: number; y: number };

/** NOTE: a press, a move in steps by way of the middle, and a lift, as a reader drags: a box, a selection, or the pages with Space held. */
export async function drag(page: Page, from: Point, to: Point): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 5 });
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(300);
}
