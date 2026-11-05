import assert from "node:assert/strict";
import { test } from "node:test";

import { heldScale, TILE_PIXELS, tileScale, tilesOver } from "../src/tile-grid.ts";

const LETTER = { width: 612, height: 792 };
const WHOLE_SCALES = [0.5, 1, 1.5, 2, 2.5, 3, 4, 6];

test("tiles are drawn at the first scale that is sharp enough", () => {
  assert.equal(tileScale(3.6), 4);
  assert.equal(tileScale(4), 4);
  assert.equal(tileScale(4.02), 6);
  assert.equal(tileScale(14.4), 16);
  assert.equal(tileScale(0.2), 0.5, "the lowest scale there is");
  assert.equal(tileScale(500), 64, "the sharpest scale there is");
});

test("tiles are no sharper than a page has detail to show", () => {
  assert.equal(tileScale(14.4, 1), 1, "a photograph has no more than its own pixels");
  assert.equal(tileScale(0.6, 1), 0.75);
  assert.equal(tileScale(5, 2.5), 2);
  assert.equal(tileScale(5, 0.1), 0.5);
});

test("a whole page is held at the sharpest scale that stays within the pixels allowed", () => {
  assert.equal(heldScale(WHOLE_SCALES, 6, LETTER, 6_000_000), 3, "4 would be 7.8 megapixels");
  assert.equal(heldScale(WHOLE_SCALES, 2, LETTER, 6_000_000), 2, "never sharper than wanted");
  assert.equal(heldScale(WHOLE_SCALES, 6, LETTER, Number.POSITIVE_INFINITY), 6);
  assert.equal(heldScale(WHOLE_SCALES, 6, { width: 2384, height: 3370 }, 6_000_000), 0.5, "a poster");
  assert.equal(heldScale(WHOLE_SCALES, 6, { width: 9000, height: 12000 }, 6_000_000), 0.5, "the smallest scale when none fits");
});

test("the tiles over a page cover it once, with no gap and no overlap", () => {
  const scale = 4;
  const side = TILE_PIXELS / scale;
  const tiles = tilesOver(LETTER, scale, { x: 0, y: 0, ...LETTER });
  assert.equal(tiles.length, 5 * 7);
  assert.equal(
    tiles.reduce((area, { box }) => area + box.width * box.height, 0),
    LETTER.width * LETTER.height,
  );
  for (const { column, row, box } of tiles) {
    assert.equal(box.x, column * side);
    assert.equal(box.y, row * side);
    assert.equal(box.width, column === 4 ? LETTER.width - 4 * side : side, "the last column ends where the page ends");
    assert.equal(box.height, row === 6 ? LETTER.height - 6 * side : side);
  }
  assert.equal(new Set(tiles.map(({ column, row }) => `${column}/${row}`)).size, tiles.length);
});

test("only the tiles that show some of the view are asked for", () => {
  const at = (view: { x: number; y: number; width: number; height: number }) => tilesOver(LETTER, 4, view).map(({ column, row }) => `${column}/${row}`);
  assert.deepEqual(at({ x: 130, y: 10, width: 100, height: 100 }), ["1/0"]);
  assert.deepEqual(at({ x: 128, y: 128, width: 128, height: 128 }), ["1/1"], "a view that ends on a tile's edge takes nothing from its neighbour");
  assert.deepEqual(at({ x: 100, y: 100, width: 60, height: 60 }), ["0/0", "1/0", "0/1", "1/1"]);
  assert.deepEqual(at({ x: -500, y: -500, width: 520, height: 520 }), ["0/0"], "a view that hangs off the page");
  assert.deepEqual(at({ x: 700, y: 0, width: 100, height: 100 }), [], "a view beside the page");
  assert.deepEqual(at({ x: 0, y: 900, width: 100, height: 100 }), [], "a view below the page");
});

test("a sliver thinner than a pixel is not a tile", () => {
  const tiles = tilesOver({ width: 512.1, height: 300 }, 1, { x: 0, y: 0, width: 600, height: 300 });
  assert.deepEqual(
    tiles.map(({ column, row }) => `${column}/${row}`),
    ["0/0"],
  );
});

test("the same tile is the same box whatever view it was asked for", () => {
  const [fromNarrow] = tilesOver(LETTER, 12, { x: 200, y: 300, width: 1, height: 1 });
  const fromWide = tilesOver(LETTER, 12, { x: 0, y: 0, ...LETTER }).find((tile) => tile.column === fromNarrow?.column && tile.row === fromNarrow.row);
  assert.ok(fromNarrow);
  assert.deepEqual(fromWide, fromNarrow);
});
