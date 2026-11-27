import assert from "node:assert/strict";
import path from "node:path";

import type { Page } from "@playwright/test";

import { test } from "./support/test.ts";
import { DEMO, FIXTURES } from "./support/server.ts";
import { waitForCount } from "./support/demo.ts";
import { pageAt } from "./support/layout.ts";

const IDLE_MS = 1_000;

/** NOTE: opens a made-up file on the page with no server, whose engine is ended after `IDLE_MS` with nothing to do. */
async function openIdling(page: Page, name: string): Promise<void> {
  await page.goto(`${DEMO}/local.html?stopEngineAfterMs=${IDLE_MS}`);
  await page.setInputFiles('input[type="file"]', path.join(FIXTURES, name));
  await page.waitForSelector(".pm-page .pm-image[data-scale]", { timeout: 30_000 });
}

async function waitForEngines(page: Page, count: number): Promise<void> {
  const deadline = Date.now() + IDLE_MS * 10;
  while (page.workers().length !== count) {
    if (Date.now() > deadline) assert.fail(`expected ${count} engine threads, found ${page.workers().length}`);
    await page.waitForTimeout(100);
  }
}

/** NOTE: the pictures on screen, by address: each still loaded, and each address still giving its picture's bytes. */
function shownPictures(page: Page) {
  return page.evaluate(async () => {
    const shown = [...document.querySelectorAll<HTMLImageElement>(".pm-page .pm-image[data-scale]")];
    const answers = await Promise.all(shown.map((image) => fetch(image.src).then((answer) => answer.ok && answer.headers.get("content-type")?.startsWith("image/"), () => false)));
    return { addresses: shown.map((image) => image.src), loaded: shown.every((image) => image.complete && image.naturalWidth > 0), fetchable: answers.every(Boolean) };
  });
}

test("with no server, an engine left with nothing to do is ended, and the pictures it drew stay on the page", async ({ page }) => {
  await openIdling(page, "agreement-long.pdf");
  await waitForEngines(page, 0);
  const drawn = await shownPictures(page);
  assert.ok(drawn.addresses.length > 0);
  assert.ok(drawn.loaded && drawn.fetchable, "every picture the ended engine drew is shown, and its address still gives it");

  await page.waitForTimeout(IDLE_MS * 2);
  assert.deepEqual(await shownPictures(page), drawn, "and so it stays: the same pictures, none drawn again");
  assert.equal(page.workers().length, 0, "and no engine was started for them");
});

test("with no server, a page asked for after the engine was ended is drawn by an engine started again for it", async ({ page }) => {
  await openIdling(page, "agreement-long.pdf");
  await waitForEngines(page, 0);
  const last = await page.locator(".pm-page").count();
  assert.ok(last > 5, "the file is long enough for its last page to be far from the first");

  await page.evaluate(() => {
    const scroll = document.querySelector(".pm-scroll");
    if (scroll) scroll.scrollTop = scroll.scrollHeight;
  });
  await page.waitForSelector(`${pageAt(last - 1)} .pm-image[data-scale]`, { timeout: 30_000 });
  assert.equal(page.workers().length, 1, "the engine was started again to draw it");
  const drawn = await shownPictures(page);
  assert.ok(drawn.loaded && drawn.fetchable);

  await waitForEngines(page, 0);
});

test("with no server, a document whose engine was ended still finds its words, and reads none it already has", async ({ page }) => {
  await openIdling(page, "resume-hidden.pdf");
  await page.waitForSelector(".runs li button");
  await waitForEngines(page, 0);

  await page.fill('input[type="search"]', "contract tests");
  await waitForCount(page, "1 of 1");
  await page.waitForTimeout(IDLE_MS / 2);
  assert.equal(page.workers().length, 0, "the words were already here, so finding them started no engine");
});

test("with no server, an engine that cannot be started again fails the page it was asked for, and the next try draws it", async ({ page }) => {
  await openIdling(page, "agreement-long.pdf");
  await waitForEngines(page, 0);
  const last = await page.locator(".pm-page").count();
  const isWorkerScript = (url: URL) => /\/worker\.ts$|\/assets\/worker-[^/]+\.js$/.test(url.pathname);
  await page.route(isWorkerScript, (route) => route.fulfill({ status: 404, body: "" }));

  const scrollTo = (where: "end" | "start") =>
    page.evaluate((to) => {
      const scroll = document.querySelector(".pm-scroll");
      if (scroll) scroll.scrollTop = to === "end" ? scroll.scrollHeight : 0;
    }, where);
  await scrollTo("end");
  await page.waitForSelector(`${pageAt(last - 1)} [data-failed]`, { timeout: 30_000 });
  assert.equal(page.workers().length, 0, "the thread that could not start is not left behind");

  await page.unroute(isWorkerScript);
  await scrollTo("start");
  await page.waitForTimeout(500);
  await scrollTo("end");
  await page.waitForSelector(`${pageAt(last - 1)} .pm-image[data-scale]`, { timeout: 30_000 });
  assert.equal(page.workers().length, 1, "the next try started the engine");
});
