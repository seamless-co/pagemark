import assert from "node:assert/strict";
import { test } from "node:test";

import { estimateEdges, settleEdges } from "../src/index.ts";

const BOX = { x: 100, y: 50, width: 70, height: 12 };

function widths(edges: ReadonlyArray<number>): number[] {
  return edges.slice(1).map((edge, index) => edge - (edges[index] ?? 0));
}

test("letters are given room by how wide they usually are", () => {
  const edges = estimateEdges("months.", BOX);
  assert.equal(edges.length, 8, "one boundary more than the word has letters");
  assert.equal(edges[0], 100);
  assert.equal(edges[7], 170);
  const [m, o, , , , , stop] = widths(edges);
  assert.ok(m !== undefined && o !== undefined && stop !== undefined);
  assert.ok(widths(edges).every((width) => width > 0), "every letter has some room");
  assert.ok(m > o, "an m is wider than an o");
  assert.ok(stop < o * 0.7, "a full stop is narrower than a letter");
  assert.ok(Math.abs(widths(estimateEdges("Total", BOX))[0]! - widths(estimateEdges("total", BOX))[0]!) > 1, "a capital is wider than its small letter");
});

test("a measured boundary is kept when it is near the estimate and replaced when it is not", () => {
  const estimate = estimateEdges("months.", BOX);
  const near = estimate.map((edge, index) => (index === 0 || index === 7 ? edge : edge + 1.5));
  assert.deepEqual(settleEdges("months.", BOX, near), near, "boundaries a little off the estimate are the engine's own");

  const letter = BOX.width / 7;
  const far = near.map((edge, index) => (index === 6 ? edge - letter : edge));
  const settled = settleEdges("months.", BOX, far);
  assert.equal(settled[6], estimate[6], "a boundary a whole letter off is replaced by the estimate");
  assert.deepEqual(
    settled.filter((_, index) => index !== 6),
    near.filter((_, index) => index !== 6),
    "and only that one",
  );
});

test("with nothing measured, or the wrong number of boundaries, the estimate stands", () => {
  const estimate = estimateEdges("rate,", BOX);
  assert.deepEqual(settleEdges("rate,", BOX, undefined), estimate);
  assert.deepEqual(settleEdges("rate,", BOX, [100, 120, 170]), estimate);
});

test("a word's two ends are always its box's", () => {
  const settled = settleEdges("ab", BOX, [90, 140, 200]);
  assert.equal(settled[0], 100);
  assert.equal(settled[2], 170);
});
