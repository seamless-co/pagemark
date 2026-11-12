import assert from "node:assert/strict";
import { test } from "node:test";

import { turnedBox, turnedPoint, turnedSize, unturnedBox, unturnedPoint } from "../src/turn.ts";
import type { ViewerRotation } from "../src/types.ts";

const PAGE = { width: 600, height: 800 };
const TURNS: ViewerRotation[] = [0, 90, 180, 270];

test("a page turned a quarter is as wide as it was high", () => {
  assert.deepEqual(TURNS.map((rotation) => turnedSize(PAGE, rotation)), [PAGE, { width: 800, height: 600 }, PAGE, { width: 800, height: 600 }]);
});

test("turned clockwise, a page's top-left corner is at the top right, and so on round", () => {
  const corner = { x: 0, y: 0 };
  assert.deepEqual(TURNS.map((rotation) => turnedPoint(PAGE, rotation, corner)), [
    { x: 0, y: 0 },
    { x: 800, y: 0 },
    { x: 600, y: 800 },
    { x: 0, y: 600 },
  ]);
  assert.deepEqual(turnedPoint(PAGE, 90, { x: 100, y: 50 }), { x: 750, y: 100 }, "a point near the top left is near the top right, as far down as it was across");
});

test("a point turned and turned back is the same point, at every turn", () => {
  const point = { x: 123, y: 456 };
  for (const rotation of TURNS) assert.deepEqual(unturnedPoint(PAGE, rotation, turnedPoint(PAGE, rotation, point)), point);
});

test("a box turned is the box of its turned corners, upright, and turns back to itself", () => {
  const box = { x: 100, y: 50, width: 200, height: 20 };
  assert.deepEqual(turnedBox(PAGE, 0, box), box);
  assert.deepEqual(turnedBox(PAGE, 90, box), { x: 730, y: 100, width: 20, height: 200 }, "a line of words runs down the page once it is turned a quarter");
  assert.deepEqual(turnedBox(PAGE, 180, box), { x: 300, y: 730, width: 200, height: 20 });
  assert.deepEqual(turnedBox(PAGE, 270, box), { x: 50, y: 300, width: 20, height: 200 });
  for (const rotation of TURNS) assert.deepEqual(unturnedBox(PAGE, rotation, turnedBox(PAGE, rotation, box)), box);
});
