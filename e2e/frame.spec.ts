import assert from "node:assert/strict";

import type { Page } from "@playwright/test";

import { lineText, wordRangeText } from "../packages/core/src/index.ts";
import { test, DRAGS_TO_SELECT } from "./support/test.ts";
import { DEMO, idOf, reading } from "./support/server.ts";
import { assertMarkOnWords } from "./support/demo.ts";
import { boxesOf, boxOf, placeOnScreen, restingBoxOf } from "./support/geometry.ts";
import { framePageAt } from "./support/layout.ts";
import { drag } from "./support/input.ts";
import { copiedText, selectedText, squash } from "./support/text.ts";
import { until } from "./support/wait.ts";

/** NOTE: tile pixels for each pixel of the page on screen that count as sharp on a screen of two pixels to the point, with room for rounding. */
const SHARP = 2 * 0.85;

async function openFrame(page: Page, name: string): Promise<string> {
  const id = await idOf(name);
  await page.goto(`${DEMO}/frame.html?name=${encodeURIComponent(name)}`);
  await page.waitForSelector(".frame-page .pm-image[data-scale]", { timeout: 30_000 });
  return id;
}

test("in a frame that is not pagemark's, its parts fill the pages, mark the words, and follow the frame's own zoom", async ({ page }) => {
  const id = await openFrame(page, "agreement-digital.pdf");
  const read = await reading(id);
  const first = read.pages[0];
  assert.ok(first);
  assert.equal(await page.locator(".frame-page").count(), read.pages.length);
  assert.equal(await page.locator(".pm-viewer, .pm-scroll, .pm-column, .pm-page").count(), 0, "nothing of pagemark's own frame is on the page");

  await page.fill("#quote", "hourly rate");
  await page.waitForFunction(() => document.querySelector("#count")?.textContent === "1 of 3", undefined, { timeout: 15_000 });
  await page.waitForTimeout(900);
  await assertMarkOnWords(page, id, "hourly rate", framePageAt);
  const layers = await page.evaluate(() => [...(document.querySelector(".frame-page")?.children ?? [])].map((node) => node.className.split(" ")[0]));
  assert.deepEqual(layers.filter((name) => name !== "pm-tiles"), ["pm-image", "pm-text", "pm-marks"], "each part laid its own layer over the frame's page, in the parts' order");

  const labelOver = async () => {
    const [label, mark] = await boxesOf(page, [".frame-label", ".pm-mark-focused"]);
    assert.ok(label && mark);
    return { gap: mark.y - (label.y + label.height), apart: Math.abs(label.x + label.width / 2 - (mark.x + mark.width / 2)) };
  };
  const atFit = await labelOver();
  assert.ok(atFit.gap > 0 && atFit.gap < 14 && atFit.apart < 3, `the frame's own label sits just above the match in focus: ${JSON.stringify(atFit)}`);

  const widthBefore = (await boxOf(page.locator(framePageAt(0)))).width;
  for (let step = 0; step < 4; step += 1) await page.click("#zoom-in");
  const sharpness = await until(
    () => page.evaluate(() => [...document.querySelectorAll<HTMLImageElement>(".pm-tile")].map((tile) => tile.naturalWidth / tile.getBoundingClientRect().width)),
    (each) => each.length > 0 && Math.min(...each) >= SHARP,
  );
  assert.ok(sharpness.length > 0 && Math.min(...sharpness) >= SHARP, `tiles keep the zoomed page as sharp as the screen: ${Math.min(...sharpness).toFixed(2)}`);
  const zoomed = await boxOf(page.locator(framePageAt(0)));
  assert.ok(zoomed.width > widthBefore * 2, "the frame zoomed its own pages");
  const told = Number(await page.locator(framePageAt(0)).evaluate((node) => (node as HTMLElement).style.getPropertyValue("--pm-zoom")));
  assert.ok(Math.abs(told - zoomed.width / first.width) < 0.01, `the view saw the zoom without being told: ${told} for ${zoomed.width / first.width}`);
  await assertMarkOnWords(page, id, "hourly rate", framePageAt);
  const atZoom = await labelOver();
  assert.ok(atZoom.gap > 0 && atZoom.gap < 14 && atZoom.apart < 3, `the label followed the zoom: ${JSON.stringify(atZoom)}`);

  await page.press("#quote", "Enter");
  await page.waitForFunction(() => document.querySelector("#count")?.textContent === "2 of 3", undefined, { timeout: 15_000 });
  await restingBoxOf(page, ".pm-mark-focused");
  const [pane, focused] = await boxesOf(page, ["#pane", ".pm-mark-focused"]);
  assert.ok(pane && focused && focused.y > pane.y && focused.y + focused.height < pane.y + pane.height, "the next match was brought into the frame's pane");

  await page.click("#fit");
  await page.waitForTimeout(900);
  assert.ok(Math.abs((await boxOf(page.locator(framePageAt(0)))).width - widthBefore) < 1);
  await assertMarkOnWords(page, id, "hourly rate", framePageAt);
});

test("in a frame of its own, a reader selects and copies text, follows a link to its page, and sees the line under the pointer", { tag: DRAGS_TO_SELECT }, async ({ page }) => {
  const id = await openFrame(page, "handbook-links.pdf");
  const read = await reading(id);
  const [first, second] = read.pages;
  const line = first?.lines[1];
  assert.ok(first && second && line);
  await page.waitForSelector(".pm-word");
  const from = first.words[line.firstWord];
  const to = first.words[line.lastWord];
  assert.ok(from && to);
  const bounds = await boxOf(page.locator(framePageAt(0)));
  const a = placeOnScreen(bounds, first.width, from.box);
  const b = placeOnScreen(bounds, first.width, to.box);
  await drag(page, { x: a.x + 0.5, y: a.y + a.height / 2 }, { x: b.x + b.width - 0.5, y: b.y + b.height / 2 });
  const wanted = wordRangeText(first, line.firstWord, line.lastWord);
  assert.equal(squash(await selectedText(page)), squash(wanted), "a drag along a line selects its words, in the browser's own selection");
  assert.equal(await copiedText(page), wanted);

  const hrefs = await page.locator(`${framePageAt(0)} .pm-link`).evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")));
  assert.deepEqual(hrefs, ["https://example.com/terms", "mailto:handbook@example.com", "#page-2"]);
  assert.equal(await page.locator("#page").textContent(), "1 / 2");
  await page.click(`${framePageAt(0)} .pm-link[href="#page-2"]`);
  await page.waitForFunction(() => document.querySelector("#page")?.textContent === "2 / 2", undefined, { timeout: 10_000 });

  await page.waitForTimeout(600);
  const word = second.words[0];
  assert.ok(word);
  const under = placeOnScreen(await boxOf(page.locator(framePageAt(1))), second.width, word.box);
  await page.mouse.move(under.x + under.width / 2, under.y + under.height / 2);
  await page.waitForFunction((text) => document.querySelector("#line")?.textContent === text, lineText(second, word.line), { timeout: 10_000 });
  assert.equal(await page.locator('[data-mark-id^="hover"]').count() > 0, true, "the line under the pointer is marked");

  const next = second.lines[word.line + 1];
  const below = next ? second.words[next.firstWord] : undefined;
  assert.ok(next && below, "the second page has a line under its first");
  const zoom = (await boxOf(page.locator(framePageAt(1)))).width / second.width;
  await page.mouse.wheel(0, (below.box.y + below.box.height / 2 - (word.box.y + word.box.height / 2)) * zoom);
  await page.waitForFunction((text) => document.querySelector("#line")?.textContent === text, lineText(second, word.line + 1), { timeout: 10_000 });
});

test("let go of, the parts leave a frame's own elements as the frame made them", async ({ page }) => {
  await openFrame(page, "handbook-links.pdf");
  await page.waitForSelector(".pm-word");
  await page.fill("#quote", "handbook");
  await page.waitForFunction(() => document.querySelector("#count")?.textContent === "1 of 3", undefined, { timeout: 15_000 });
  await page.waitForSelector(".frame-label");
  const left = () =>
    page.evaluate(() => ({
      added: document.querySelectorAll('#pane [class^="pm-"], #pane [class*=" pm-"], #pane .frame-label').length,
      inPages: [...document.querySelectorAll(".frame-page")].map((node) => node.childElementCount),
      styled: [document.querySelector<HTMLElement>("#pane"), ...document.querySelectorAll<HTMLElement>(".frame-page")].map(
        (node) => [node?.style.position ?? "", node?.style.getPropertyValue("--pm-zoom") ?? ""].join("|"),
      ),
    }));
  assert.ok((await left()).added > 20, "the parts had laid their layers, words, links, marks and the label over the frame");
  await page.click("#close");
  assert.deepEqual(await left(), { added: 0, inPages: [0, 0], styled: ["|", "|", "|"] }, "nothing the parts or the view added is left");
});
