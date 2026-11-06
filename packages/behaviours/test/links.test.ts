import assert from "node:assert/strict";
import { test } from "node:test";

import type { PageReading } from "pagemark-core";

import { viewerLinks } from "../src/links.ts";

const BOX = { x: 72, y: 100, width: 120, height: 14 };
const page = (index: number, links?: PageReading["links"]): PageReading => ({ index, width: 612, height: 792, source: "layer", text: "", words: [], lines: [], ...(links ? { links } : {}) });

test("the links of every page are handed to the viewer on the page they lie on", () => {
  const links = viewerLinks([page(0, [{ box: BOX, url: "https://example.com/terms" }]), page(1), page(2, [{ box: BOX, page: 0 }])]);
  assert.deepEqual(links, [
    { page: 0, box: BOX, url: "https://example.com/terms" },
    { page: 2, box: BOX, toPage: 0 },
  ]);
});
