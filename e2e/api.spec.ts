import assert from "node:assert/strict";

import type { Reading } from "../packages/core/src/index.ts";
import { test } from "./support/test.ts";
import { API, idOf } from "./support/server.ts";

test("a caller without a browser can find quotes, read a box, get a marked page image, compare and fetch words by page", async () => {
  const scan = (await idOf("agreement-scan.pdf"));
  const found = (await (await fetch(`${API}/api/documents/${scan}/find`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ quotes: ["hourly rate", "not in this file"] }) })).json()) as Array<{ matches: Array<{ page: number; rects: Array<{ x: number; y: number; width: number; height: number }> }> }>;
  assert.deepEqual(found.map((entry) => entry.matches.length), [3, 0]);
  const place = found[0]?.matches[0];
  const rect = place?.rects[0];
  assert.ok(place && rect);
  const region = (await (await fetch(`${API}/api/documents/${scan}/pages/${place.page}/region?x=${rect.x - 1}&y=${rect.y - 1}&width=${rect.width + 2}&height=${rect.height + 2}`)).json()) as { text: string };
  assert.match(region.text, /hourly rate/i, "the box around a match reads the quote back");
  const marked = await fetch(`${API}/api/documents/${scan}/pages/${place.page}/marked?quote=${encodeURIComponent("hourly rate")}`);
  assert.equal(marked.headers.get("Content-Type"), "image/webp");
  assert.ok(Number(marked.headers.get("Pagemark-Marks")) >= 1, "the marked page image says how many marks it carries");
  assert.equal((await fetch(`${API}/api/documents/${scan}/pages/${place.page}/marked`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ marks: [{ rects: [] }] }) })).status, 400);
  const changes = (await (await fetch(`${API}/api/compare?before=${(await idOf("resume-before.pdf"))}&after=${(await idOf("resume-after.pdf"))}`)).json()) as unknown[];
  assert.equal(changes.length, 6);
  const outline = (await (await fetch(`${API}/api/documents/${scan}`)).json()) as Reading;
  assert.ok(outline.pages.length === 4 && outline.pages.every((entry) => entry.words.length === 0), "the outline carries sizes only");
  const words = (await (await fetch(`${API}/api/documents/${scan}/pages?from=1&count=2`)).json()) as Reading["pages"];
  assert.deepEqual(words.map((entry) => entry.index), [1, 2]);
  assert.ok(words.every((entry) => entry.words.length > 100));
});
