import type { Box } from "pagemark-core";

export function element(className: string): HTMLDivElement {
  const node = document.createElement("div");
  node.className = className;
  return node;
}

export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

export function unionOf(rects: ReadonlyArray<Box>): Box | null {
  const first = rects[0];
  if (!first) return null;
  let left = first.x;
  let top = first.y;
  let right = first.x + first.width;
  let bottom = first.y + first.height;
  for (const rect of rects) {
    left = Math.min(left, rect.x);
    top = Math.min(top, rect.y);
    right = Math.max(right, rect.x + rect.width);
    bottom = Math.max(bottom, rect.y + rect.height);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** NOTE: a box placed over a page by percentages of the page's own size, so it holds its place at any zoom. */
export function placeOver(node: HTMLElement, box: Box, page: { width: number; height: number }): void {
  node.style.left = `${(box.x / page.width) * 100}%`;
  node.style.top = `${(box.y / page.height) * 100}%`;
  node.style.width = `${(box.width / page.width) * 100}%`;
  node.style.height = `${(box.height / page.height) * 100}%`;
}
