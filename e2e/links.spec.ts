import assert from "node:assert/strict";
import path from "node:path";

import type { Page } from "@playwright/test";

import { findQuote } from "../packages/core/src/index.ts";
import { test } from "./support/test.ts";
import { DEMO, FIXTURES, reading } from "./support/server.ts";
import { open } from "./support/demo.ts";
import { boxesOf, placeOnScreen } from "./support/geometry.ts";
import { pageAt } from "./support/layout.ts";

const linksOn = (page: Page, index: number) =>
  page.evaluate(
    (pageIndex) => [...document.querySelectorAll<HTMLAnchorElement>(`.pm-page[data-page="${pageIndex}"] .pm-link`)].map((link) => ({ href: link.getAttribute("href") ?? "", target: link.target, rel: link.rel, tabIndex: link.tabIndex })),
    index,
  );

test("a PDF's own links are laid over its pages, lead where the file says, and leave out one no browser should follow", async ({ page }) => {
  const id = await open(page, "handbook-links.pdf");
  const read = await reading(id);
  const first = read.pages[0];
  const terms = first?.links?.[0];
  assert.ok(first && terms);
  await page.waitForSelector(".pm-link");
  const links = await linksOn(page, 0);
  assert.deepEqual(links.map((link) => link.href), ["https://example.com/terms", "mailto:handbook@example.com", "#page-2"], "the file's fourth link would run a script, and is not there");
  assert.deepEqual([links[0]?.target, links[0]?.rel, links[0]?.tabIndex], ["_blank", "noopener noreferrer nofollow", 0], "an address opens in a new tab that cannot reach this one, and a keyboard reaches the link");

  const [bounds, drawn] = await boxesOf(page, [pageAt(0), `${pageAt(0)} .pm-link`]);
  assert.ok(bounds && drawn);
  const wanted = placeOnScreen(bounds, first.width, terms.box);
  for (const [label, a, b] of [["left", drawn.x, wanted.x], ["top", drawn.y, wanted.y], ["right", drawn.x + drawn.width, wanted.x + wanted.width], ["bottom", drawn.y + drawn.height, wanted.y + wanted.height]] as const) {
    assert.ok(Math.abs(a - b) <= 1, `the link's ${label} edge is ${a.toFixed(1)}, the file's is ${b.toFixed(1)}`);
  }
  const words = findQuote(read.pages, "Read the terms of service")[0]?.rects[0];
  assert.ok(words && Math.abs(words.x - terms.box.x) < 2 && Math.abs(words.x + words.width - (terms.box.x + terms.box.width)) < 2, "the link lies over the words it was made for");

  await page.click(`${pageAt(0)} .pm-link[href="#page-2"]`);
  await page.waitForFunction(() => /Page 2 of 2/.test(document.querySelector(".readout")?.textContent ?? ""), undefined, { timeout: 10_000 });
  await page.click(`${pageAt(1)} .pm-link[href="#page-1"]`);
  await page.waitForFunction(() => /Page 1 of 2/.test(document.querySelector(".readout")?.textContent ?? ""), undefined, { timeout: 10_000 });
  assert.equal(new URL(page.url()).hash, `#${id}`, "going to a page left the address of the page alone");
});

test("with Space held, a press on a link moves the pages and follows nothing", async ({ page }) => {
  await open(page, "handbook-links.pdf");
  await page.waitForSelector(".pm-link");
  const opened: string[] = [];
  page.context().on("page", (tab) => opened.push(tab.url()));
  await page.focus(".pm-scroll");
  for (const href of ["#page-2", "https://example.com/terms"]) {
    const [link] = await boxesOf(page, [`${pageAt(0)} .pm-link[href="${href}"]`]);
    assert.ok(link, `the link to ${href} is drawn`);
    await page.mouse.move(link.x + link.width / 2, link.y + link.height / 2);
    await page.keyboard.down("Space");
    await page.mouse.down();
    await page.mouse.up();
    await page.keyboard.up("Space");
  }
  await page.waitForTimeout(800);
  assert.match(await page.locator(".readout").first().innerText(), /Page 1 of 2/, "the link to the next page was not followed");
  assert.deepEqual(opened, [], "and the link out opened no tab");
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains("pm-scroll")), true, "the pane keeps the keyboard, so Space is still the hand's");
});

test("with no server, a chosen PDF's links are read and laid over its pages in this browser", async ({ page }) => {
  await page.goto(`${DEMO}/local.html`);
  await page.setInputFiles('input[type="file"]', path.join(FIXTURES, "handbook-links.pdf"));
  await page.waitForSelector(".pm-link", { timeout: 30_000 });
  assert.deepEqual((await linksOn(page, 0)).map((link) => link.href), ["https://example.com/terms", "mailto:handbook@example.com", "#page-2"]);
});
