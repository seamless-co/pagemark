import assert from "node:assert/strict";
import { test } from "node:test";

import { pageLinks } from "../src/links.ts";

const at = { left: 72, top: 100, right: 172, bottom: 114 };

test("a reading keeps the links a browser may follow, and leaves out the rest", () => {
  const links = pageLinks(
    {
      width: 612,
      height: 792,
      chars: [],
      links: [
        { ...at, url: "https://example.com/terms" },
        { ...at, url: "javascript:alert(1)" },
        { ...at, page: 1 },
        { ...at, page: 7 },
        { ...at, page: -1 },
        { ...at },
        { left: 72, top: 100, right: 72, bottom: 114, url: "https://example.com/nothing-to-press" },
      ],
    },
    2,
  );
  assert.deepEqual(links, [
    { box: { x: 72, y: 100, width: 100, height: 14 }, url: "https://example.com/terms" },
    { box: { x: 72, y: 100, width: 100, height: 14 }, page: 1 },
  ]);
});
