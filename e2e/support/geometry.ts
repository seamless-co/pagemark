import assert from "node:assert/strict";

import type { Locator, Page } from "@playwright/test";

import type { Box } from "../../packages/core/src/index.ts";
import { turnedBox, turnedSize } from "../../packages/viewer/src/turn.ts";
import type { ViewerRotation } from "../../packages/viewer/src/types.ts";
import { pageAt } from "./layout.ts";

export type { Box };

export const middleOf = (box: Box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

export async function boxOf(locator: Locator): Promise<Box> {
  const bounds = await locator.boundingBox();
  assert.ok(bounds, "the element is on screen");
  return bounds;
}

/** NOTE: the part of a scrolling pane its content shows in, leaving out a scroll bar that takes room, as a Mac's does with a mouse attached. */
export async function seenBoxOf(locator: Locator): Promise<Box> {
  return locator.evaluate((pane) => {
    const bounds = pane.getBoundingClientRect();
    return { x: bounds.x + pane.clientLeft, y: bounds.y + pane.clientTop, width: pane.clientWidth, height: pane.clientHeight };
  });
}

/** NOTE: read in one step, so a scroll or a zoom that is still settling cannot move one element between two readings. */
export async function boxesOf(page: Page, selectors: ReadonlyArray<string>): Promise<Box[]> {
  const found = await page.evaluate(
    (wanted) =>
      wanted.map((selector) => {
        const bounds = document.querySelector(selector)?.getBoundingClientRect();
        return bounds ? { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height } : null;
      }),
    [...selectors],
  );
  return found.map((box, index) => {
    assert.ok(box, `${selectors[index]} is on screen`);
    return box;
  });
}

/**
 * NOTE: the box of an element once it is drawn and has come to rest, in the same place for several frames in a row,
 * as it is once a glide has ended. A glide starts a frame or two after it is asked for, so one still frame is not enough.
 */
export async function restingBoxOf(page: Page, selector: string): Promise<Box> {
  const found = await page.evaluate(
    (wanted) =>
      new Promise<Box | null>((resolve) => {
        const giveUpAt = performance.now() + 15_000;
        let last = "";
        let still = 0;
        const look = () => {
          const bounds = document.querySelector(wanted)?.getBoundingClientRect();
          const seen = bounds ? [bounds.x, bounds.y, bounds.width, bounds.height].join(" ") : "";
          still = seen !== "" && seen === last ? still + 1 : 0;
          last = seen;
          if (bounds && still >= 6) resolve({ x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height });
          else if (performance.now() > giveUpAt) resolve(null);
          else requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      }),
    selector,
  );
  assert.ok(found, `${selector} is drawn and comes to rest`);
  return found;
}

/** NOTE: each edge of a box drawn on screen lies within `within` pixels of the same edge of the box it was meant for. */
export function assertSameBox(drawn: Box, wanted: Box, within: number, what: string): void {
  const edges = [
    ["left", drawn.x, wanted.x],
    ["top", drawn.y, wanted.y],
    ["right", drawn.x + drawn.width, wanted.x + wanted.width],
    ["bottom", drawn.y + drawn.height, wanted.y + wanted.height],
  ] as const;
  for (const [edge, at, meant] of edges) assert.ok(Math.abs(at - meant) <= within, `${what}: its ${edge} edge is at ${at.toFixed(1)}, and should be at ${meant.toFixed(1)}`);
}

/** NOTE: how far down the viewer's pane has scrolled, of the first pane on the page. */
export const scrollTopOf = (page: Page) => page.evaluate(() => document.querySelector(".pm-scroll")?.scrollTop ?? 0);

/** NOTE: the box of a word of the pages that lies well inside a pane, clear of its edges, so a press on it lands on it. */
export async function wordInside(pane: Locator): Promise<Box> {
  const found = await pane.evaluate((scroll) => {
    const bounds = scroll.getBoundingClientRect();
    const inside = [...scroll.querySelectorAll(".pm-word")]
      .map((word) => word.getBoundingClientRect())
      .find((box) => box.width > 20 && box.top > bounds.top + 40 && box.bottom < bounds.bottom - 40 && box.left > bounds.left + 20 && box.right < bounds.right - 20);
    return inside ? { x: inside.x, y: inside.y, width: inside.width, height: inside.height } : null;
  });
  assert.ok(found, "a word stands inside the pane");
  return found;
}

/** NOTE: whether something drawn in a viewer is inside that viewer's own pane, of which a comparison has two. */
export async function isInPane(locator: Locator): Promise<boolean> {
  const pane = await boxOf(locator.locator("xpath=ancestor::*[contains(concat(' ', normalize-space(@class), ' '), ' pm-scroll ')]").first());
  const box = await boxOf(locator);
  return box.x < pane.x + pane.width && box.x + box.width > pane.x && box.y < pane.y + pane.height && box.y + box.height > pane.y;
}

/** NOTE: where a place on a page is on the screen, from the page element's box and the page's own size. */
export type PlaceOf = (bounds: Box, size: { width: number; height: number }, place: Box) => Box;

export function placeOnScreen(bounds: Box, pageWidth: number, place: Box): Box {
  const zoom = bounds.width / pageWidth;
  return { x: bounds.x + place.x * zoom, y: bounds.y + place.y * zoom, width: place.width * zoom, height: place.height * zoom };
}

export const placeUpright: PlaceOf = (bounds, size, place) => placeOnScreen(bounds, size.width, place);

/** NOTE: where a place on a page is on the screen while the pages are shown turned. */
export const placeTurned =
  (rotation: ViewerRotation): PlaceOf =>
  (bounds, size, place) => {
    const turned = turnedBox(size, rotation, place);
    const zoom = bounds.width / turnedSize(size, rotation).width;
    return { x: bounds.x + turned.x * zoom, y: bounds.y + turned.y * zoom, width: turned.width * zoom, height: turned.height * zoom };
  };

/** NOTE: where a place on a page should be on screen, from the page element's own box. */
export async function onScreen(page: Page, pageIndex: number, pageWidth: number, place: Box): Promise<Box> {
  return placeOnScreen(await boxOf(page.locator(pageAt(pageIndex))), pageWidth, place);
}
