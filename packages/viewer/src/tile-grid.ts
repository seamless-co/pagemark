import type { Box } from "pagemark-core";

import type { ViewerPage } from "./types.ts";

/** NOTE: the side of a tile in the pixels it is drawn with; its edge tiles are smaller, ending where the page ends. */
export const TILE_PIXELS = 512;

/** NOTE: each step is at most half as sharp again as the one before, so a tile is never drawn with much more than twice the pixels the screen can show. */
const TILE_SCALES = [0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64];
const SAME = 0.01;
const HALF_A_PIXEL = 0.5;

/** NOTE: one cell of the grid laid over a page at a scale: where it is in the grid, and the part of the page it shows, in page units. */
export type Tile = { column: number; row: number; box: Box };

/** NOTE: the scale tiles are drawn at to have `needed` pixels for each page unit, and no sharper than `sharpest`, past which a page has no more to show. */
export function tileScale(needed: number, sharpest = Number.POSITIVE_INFINITY): number {
  const lowest = TILE_SCALES[0] ?? 1;
  const allowed = TILE_SCALES.filter((scale) => scale <= sharpest + SAME);
  return allowed.find((scale) => scale >= needed - SAME) ?? allowed[allowed.length - 1] ?? lowest;
}

/** NOTE: the sharpest of `scales`, up to `wanted`, at which a whole page is within `maxPixels`; the lowest when none is. */
export function heldScale(scales: ReadonlyArray<number>, wanted: number, page: ViewerPage, maxPixels: number): number {
  const fitting = scales.filter((scale) => scale <= wanted + SAME && page.width * scale * page.height * scale <= maxPixels);
  return fitting[fitting.length - 1] ?? scales[0] ?? 1;
}

/**
 * NOTE: the tiles of a page drawn at `scale` that show some of `view`, a box in page units that may hang off the
 * page, row by row. A tile's box depends on the page and the scale alone, so the same tile can be asked for again and
 * found in a cache.
 */
export function tilesOver(page: ViewerPage, scale: number, view: Box): Tile[] {
  const side = TILE_PIXELS / scale;
  const isWorthDrawing = (start: number, most: number) => (most - start) * scale >= HALF_A_PIXEL;
  const first = (from: number) => Math.max(0, Math.floor(from / side));
  const tiles: Tile[] = [];
  for (let row = first(view.y); row * side < Math.min(page.height, view.y + view.height) && isWorthDrawing(row * side, page.height); row += 1) {
    for (let column = first(view.x); column * side < Math.min(page.width, view.x + view.width) && isWorthDrawing(column * side, page.width); column += 1) {
      const x = column * side;
      const y = row * side;
      tiles.push({ column, row, box: { x, y, width: Math.min(side, page.width - x), height: Math.min(side, page.height - y) } });
    }
  }
  return tiles;
}
