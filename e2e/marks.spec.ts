import assert from "node:assert/strict";

import type { Page } from "@playwright/test";

import { lineText } from "../packages/core/src/index.ts";
import { test } from "./support/test.ts";
import { reading } from "./support/server.ts";
import { open, panel, waitForCount } from "./support/demo.ts";
import { boxesOf, boxOf, onScreen } from "./support/geometry.ts";
import { drag } from "./support/input.ts";
import { squash } from "./support/text.ts";

test("pasted quotes are counted, and a missing one says so", async ({ page }) => {
  await open(page, "agreement-scan.pdf");
  await page.waitForTimeout(600);
  await page.fill(".panel textarea", "twelve months\nmonthly retainer\nnot in this file");
  await page.hover(".quotes li:nth-child(1) button");
  await page.waitForTimeout(700);
  const items = (await page.locator(".quotes li").allInnerTexts()).map(squash);
  assert.match(items[0] ?? "", /1 of 4/);
  assert.match(items[1] ?? "", /3 places/);
  assert.match(items[2] ?? "", /Not found/);
  assert.equal(await page.locator(".pm-mark-quote").count(), 4);
});

test("a caller's note and pins sit at their marks and follow a zoom", async ({ page }) => {
  await open(page, "agreement-scan.pdf");
  await page.waitForTimeout(600);
  await page.fill(".panel textarea", "twelve months");
  await page.hover(".quotes li:nth-child(1) button");
  await page.waitForTimeout(900);
  const mark = await boxOf(page.locator(".pm-mark-quote").first());
  await page.mouse.move(mark.x + mark.width / 2, mark.y + mark.height / 2);
  await page.waitForTimeout(400);
  const note = squash(await page.locator(".tip").first().innerText());
  assert.match(note, /twelve months/);
  assert.match(note, /Place 1 of 4/);
  const [tip, noted] = await boxesOf(page, [".tip", ".pm-mark-quote"]);
  assert.ok(tip && noted && tip.y + tip.height <= noted.y + 2, "the note sits above its mark");
  assert.equal(await page.locator(".pin").count(), 4);
  await page.locator(".pin").nth(2).click();
  await page.waitForFunction(() => /3 of 4/.test(document.querySelector(".quotes li:nth-child(1) button")?.textContent ?? ""), undefined, { timeout: 10_000 });
  await page.click('button[aria-label="Zoom in"]');
  await page.waitForTimeout(700);
  const [pin, moved] = await boxesOf(page, [".pin", ".pm-mark-quote"]);
  assert.ok(pin && moved);
  const gap = moved.x - (pin.x + pin.width);
  assert.ok(gap >= 0 && gap <= 12, `the pin is ${Math.round(gap)} px left of its mark after the zoom`);
});

test("dragging a box reads the words inside it", async ({ page }) => {
  const id = await open(page, "agreement-scan.pdf");
  const read = await reading(id);
  const first = read.pages[0];
  const top = first?.lines[2];
  const middle = first?.lines[3];
  const bottom = first?.lines[5];
  assert.ok(first && top && middle && bottom);
  await page.waitForTimeout(600);
  await page.click("text=Drag a box");
  const from = await onScreen(page, 0, first.width, top.box);
  const to = await onScreen(page, 0, first.width, bottom.box);
  await drag(page, { x: from.x - 6, y: from.y - 4 }, { x: to.x + to.width + 6, y: to.y + to.height + 4 });
  const shown = await panel(page, "Box");
  assert.ok(shown.includes(squash(lineText(first, 3))), `the panel holds the middle line: ${shown}`);
  assert.equal(await page.locator(".pm-mark-region").count(), 1);
});

const colourOf = (page: Page, selector: string) => page.locator(selector).first().evaluate((node) => getComputedStyle(node).backgroundColor);

test("a quote's mark in focus takes the focus colour, as a match does", async ({ page }) => {
  await open(page, "agreement-digital.pdf");
  await page.fill('input[type="search"]', "twelve months");
  await waitForCount(page, "1 of 4");
  const inFocus = await colourOf(page, '[data-mark-id="match-0"].pm-mark-focused');
  await page.fill('input[type="search"]', "");

  await page.fill(".panel textarea", "hourly rate");
  await page.click(".quotes li:nth-child(1) button");
  await page.waitForSelector(".pm-mark-quote.pm-mark-focused", { state: "attached" });
  assert.equal(await colourOf(page, ".pm-mark-quote.pm-mark-focused"), inFocus, "a quote in focus is drawn in the focus colour");
  assert.notEqual(await colourOf(page, ".pm-mark-quote:not(.pm-mark-focused)"), inFocus, "and one at rest keeps the quote's own");
});

test("a change in focus keeps the colour of its kind, with the ring to say it is the one in hand", async ({ page }) => {
  const added = ".pane:nth-child(2) .pm-mark-added";
  await open(page, "resume-after.pdf");
  await page.selectOption('select[aria-label="Compare with an earlier version"]', { label: "resume-before.pdf" });
  await page.waitForSelector(".pane:nth-child(2) .pm-page .pm-image[data-scale]");
  await page.waitForSelector(`${added}:not(.pm-mark-focused)`, { state: "attached" });
  const atRest = await colourOf(page, `${added}:not(.pm-mark-focused)`);
  await page.click(".changes li:nth-child(2) button");
  await page.waitForSelector(`${added}.pm-mark-focused`, { state: "attached" });
  assert.equal(await colourOf(page, `${added}.pm-mark-focused`), atRest, "an added change in focus is still drawn as added");
  const ring = await page.locator(`${added}.pm-mark-focused`).first().evaluate((node) => getComputedStyle(node).boxShadow);
  assert.notEqual(ring, "none", "and has the ring");
});
