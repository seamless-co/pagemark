import assert from "node:assert/strict";
import { test } from "node:test";

import { safeLinkUrl } from "../src/index.ts";

test("a web, mail or telephone address is a link a browser may follow", () => {
  assert.equal(safeLinkUrl("https://example.com/terms"), "https://example.com/terms");
  assert.equal(safeLinkUrl("http://example.com"), "http://example.com/");
  assert.equal(safeLinkUrl("mailto:handbook@example.com"), "mailto:handbook@example.com");
  assert.equal(safeLinkUrl("tel:+15550100"), "tel:+15550100");
});

test("an address written without its scheme is taken for a web address", () => {
  assert.equal(safeLinkUrl("www.example.com/terms"), "http://www.example.com/terms");
});

test("an address that would run a script, read a file or carry its own content is no link", () => {
  assert.equal(safeLinkUrl("javascript:alert(document.domain)"), null);
  assert.equal(safeLinkUrl("  JaVaScRiPt:alert(1)"), null);
  assert.equal(safeLinkUrl("java\tscript:alert(1)"), null, "a tab inside the scheme is how such an address hides");
  assert.equal(safeLinkUrl("data:text/html,<script>alert(1)</script>"), null);
  assert.equal(safeLinkUrl("file:///etc/passwd"), null);
  assert.equal(safeLinkUrl("vbscript:msgbox(1)"), null);
});

test("what is not an address is no link", () => {
  assert.equal(safeLinkUrl(""), null);
  assert.equal(safeLinkUrl("   "), null);
  assert.equal(safeLinkUrl("terms.html"), null);
});
