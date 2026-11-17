import assert from "node:assert/strict";
import path from "node:path";

import { test } from "./support/test.ts";
import { DEMO, FIXTURES, idOf } from "./support/server.ts";
import { assertMarkOnWords, panel, waitForCount } from "./support/demo.ts";
import { squash } from "./support/text.ts";
import { pageAt } from "./support/layout.ts";

test("with no server at all, a chosen PDF is drawn, read, searched and marked in this browser", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    const address = new URL(request.url());
    if (address.pathname.startsWith("/api/")) asked.push(address.pathname);
  });
  await page.goto(`${DEMO}/local.html`);
  await page.setInputFiles('input[type="file"]', path.join(FIXTURES, "resume-hidden.pdf"));
  await page.waitForSelector(".pm-page .pm-image[data-scale]", { timeout: 30_000 });
  await page.waitForSelector(".runs li button");
  assert.equal(await page.locator(".runs li button").count(), 6);
  assert.match(await panel(page, "Hidden words"), /19 words a reader cannot see/);
  assert.equal(await page.locator(".pm-mark-hidden").count(), 6);

  await page.fill('input[type="search"]', "contract tests");
  await waitForCount(page, "1 of 1");
  const id = (await idOf("resume-hidden.pdf"));
  assert.ok(id);
  await assertMarkOnWords(page, id, "contract tests");
  assert.deepEqual(asked, [], "the page asked the server for nothing");
});

test("with no server, a scan says it could not be read instead of showing nothing to find", async ({ page }) => {
  await page.goto(`${DEMO}/local.html`);
  await page.setInputFiles('input[type="file"]', path.join(FIXTURES, "agreement-scan.pdf"));
  await page.waitForSelector(".pm-page .pm-image[data-scale]", { timeout: 30_000 });
  await page.waitForSelector(".unread");
  assert.match(await panel(page, "Not read"), /4 of 4 pages could not be read here \(no text layer\)/);
  await page.fill('input[type="search"]', "hourly rate");
  await waitForCount(page, "Not found");
});

test("with no server, a file that cannot be opened says why and leaves no engine running", async ({ page }) => {
  await page.goto(`${DEMO}/local.html`);
  await page.setInputFiles('input[type="file"]', { name: "not-a-pdf.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7 and then nothing a PDF has") });
  await page.waitForSelector(".error", { timeout: 30_000 });
  assert.match(squash(await page.locator(".error").innerText()), /could not open/i);
  await page.waitForTimeout(300);
  assert.equal(page.workers().length, 0, "the thread the engine was started in is gone");

  await page.setInputFiles('input[type="file"]', path.join(FIXTURES, "agreement-digital.pdf"));
  await page.waitForSelector(".pm-page .pm-image[data-scale]", { timeout: 30_000 });
  assert.equal(page.workers().length, 1, "a file that opens keeps its engine");
});

test("with no server, a quote over a page break and a scan's earlier OCR are handled as on the server", async ({ page }) => {
  await page.goto(`${DEMO}/local.html`);
  await page.setInputFiles('input[type="file"]', path.join(FIXTURES, "letter-page-breaks.pdf"));
  await page.waitForSelector(".pm-page .pm-image[data-scale]", { timeout: 30_000 });
  await page.fill('input[type="search"]', "should continue through the winter season");
  await waitForCount(page, "1 of 1");
  assert.ok((await page.locator(`${pageAt(1)} [data-mark-id="match-0-next"]`).count()) >= 1);

  await page.setInputFiles('input[type="file"]', path.join(FIXTURES, "agreement-scan-layer.pdf"));
  await page.waitForFunction(() => document.querySelectorAll(".pm-page").length === 4, undefined, { timeout: 30_000 });
  await page.fill('input[type="search"]', "twelve months");
  await waitForCount(page, "1 of 4");
  assert.equal(await page.locator(".runs li button").count(), 0, "the earlier OCR's words are not taken for hidden");
  assert.equal(await page.locator(".unread").count(), 0);
});
