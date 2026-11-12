import type { Box } from "pagemark-core";

import type { ViewerPage, ViewerRotation } from "./types.ts";

/**
 * NOTE: where things are on a page that is shown turned. A page keeps its own units however it is shown: a word's
 * box never changes. These go between a page's own units and the units of the page as it stands on the screen,
 * measured from the top-left corner it has there.
 */
type Point = { x: number; y: number };

export function turnedSize(size: ViewerPage, rotation: ViewerRotation): ViewerPage {
  return rotation === 90 || rotation === 270 ? { width: size.height, height: size.width } : size;
}

export function turnedPoint(size: ViewerPage, rotation: ViewerRotation, { x, y }: Point): Point {
  if (rotation === 90) return { x: size.height - y, y: x };
  if (rotation === 180) return { x: size.width - x, y: size.height - y };
  if (rotation === 270) return { x: y, y: size.width - x };
  return { x, y };
}

export function unturnedPoint(size: ViewerPage, rotation: ViewerRotation, { x, y }: Point): Point {
  if (rotation === 90) return { x: y, y: size.height - x };
  if (rotation === 180) return { x: size.width - x, y: size.height - y };
  if (rotation === 270) return { x: size.width - y, y: x };
  return { x, y };
}

const boxOf = (first: Point, second: Point): Box => ({
  x: Math.min(first.x, second.x),
  y: Math.min(first.y, second.y),
  width: Math.abs(first.x - second.x),
  height: Math.abs(first.y - second.y),
});

const cornersOf = (box: Box): [Point, Point] => [
  { x: box.x, y: box.y },
  { x: box.x + box.width, y: box.y + box.height },
];

/** NOTE: an upright box stays upright through a quarter turn, so the box of two opposite corners is the whole of it. */
export function turnedBox(size: ViewerPage, rotation: ViewerRotation, box: Box): Box {
  const [first, second] = cornersOf(box);
  return boxOf(turnedPoint(size, rotation, first), turnedPoint(size, rotation, second));
}

export function unturnedBox(size: ViewerPage, rotation: ViewerRotation, box: Box): Box {
  const [first, second] = cornersOf(box);
  return boxOf(unturnedPoint(size, rotation, first), unturnedPoint(size, rotation, second));
}
