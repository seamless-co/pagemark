import assert from "node:assert/strict";

import type { Page } from "playwright";

import { type Box, lineText, wordRangeText } from "../../packages/core/src/index.ts";
import { turnedBox, turnedSize } from "../../packages/viewer/src/turn.ts";
import type { ViewerRotation } from "../../packages/viewer/src/types.ts";
import { assertMarkOnWords, boxOf, check, drag, open, panel, type PlaceOf, reading, selectedText, squash, waitForCount } from "./harness.ts";

/** NOTE: where a place on a page is on the screen while the pages are shown turned. */
const placeTurned =
  (rotation: ViewerRotation): PlaceOf =>
  (bounds, size, place) => {
    const turned = turnedBox(size, rotation, place);
    const zoom = bounds.width / turnedSize(size, rotation).width;
    return { x: bounds.x + turned.x * zoom, y: bounds.y + turned.y * zoom, width: turned.width * zoom, height: turned.height * zoom };
  };

const FIRST = '.pm-page[data-page="0"]';

async function turnRight(page: Page, to: ViewerRotation): Promise<void> {
  await page.click('button[aria-label="Turn the pages right"]');
  await page.waitForFunction((wanted) => document.querySelector<HTMLElement>(".pm-scroll")?.dataset.rotation === wanted, String(to));
  await page.waitForTimeout(400);
}

const middleOf = (box: Box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

check("turned a quarter at a time, pages keep their marks on their words and are read where the words now are", async (page) => {
  const id = await open(page, "agreement-digital.pdf");
  const read = await reading(id);
  const first = read.pages[0];
  const line = first?.lines[4];
  assert.ok(first && line);
  await page.fill('input[type="search"]', "hourly rate");
  await waitForCount(page, "1 of 3");
  await page.waitForTimeout(600);
  const upright = await boxOf(page.locator(FIRST));
  const pane = await boxOf(page.locator(".pm-scroll"));

  for (const rotation of [90, 180, 270, 0] as const) {
    await turnRight(page, rotation);
    await page.evaluate(() => document.querySelector(".pm-scroll")?.scrollTo({ top: 0 }));
    await page.waitForTimeout(300);
    const bounds = await boxOf(page.locator(FIRST));
    const size = turnedSize(first, rotation);
    assert.ok(Math.abs(bounds.width / bounds.height - size.width / size.height) < 0.01, `turned ${rotation}, the page has the shape of a page turned so`);
    const widest = Math.max(...read.pages.map((each) => turnedSize(each, rotation).width));
    const fitted = ((pane.width - 48) * size.width) / widest;
    assert.ok(Math.abs(bounds.width - fitted) <= 2, `turned ${rotation}, the widest page as it now stands fits the pane, which makes this one ${fitted} wide: ${bounds.width}`);
    await assertMarkOnWords(page, id, "hourly rate", undefined, placeTurned(rotation));

    const at = middleOf(placeTurned(rotation)(bounds, first, line.box));
    await page.mouse.move(at.x, at.y);
    await page.waitForTimeout(300);
    const shown = await panel(page, "Under the pointer");
    assert.ok(shown.includes(squash(lineText(first, 4))), `turned ${rotation}, the line under the pointer is the one drawn there: ${shown}`);
    await page.mouse.move(pane.x + 5, pane.y + 5);
  }
  const back = await boxOf(page.locator(FIRST));
  assert.ok(Math.abs(back.width - upright.width) <= 1 && Math.abs(back.height - upright.height) <= 1, "four quarter turns bring the page back as it was");
});

check("on a page turned a quarter, a reader drags a box, selects text, and zooms far in to sharp tiles", async (page) => {
  const id = await open(page, "agreement-digital.pdf");
  const first = (await reading(id)).pages[0];
  const [top, middle, bottom] = [first?.lines[2], first?.lines[3], first?.lines[5]];
  assert.ok(first && top && middle && bottom);
  await turnRight(page, 90);
  const place = placeTurned(90);
  const bounds = await boxOf(page.locator(FIRST));

  const startIndex = middle.firstWord;
  const endIndex = middle.firstWord + 2;
  const [start, end] = [first.words[startIndex], first.words[endIndex]];
  assert.ok(start && end);
  const [a, b] = [place(bounds, first, start.box), place(bounds, first, end.box)];
  await drag(page, { x: a.x + a.width / 2, y: a.y + 1 }, { x: b.x + b.width / 2, y: b.y + b.height - 1 });
  assert.equal(squash(await selectedText(page)), squash(wordRangeText(first, startIndex, endIndex)), "a drag down the turned line selects its words in reading order");
  await page.keyboard.press("Escape");

  await page.click("text=Drag a box");
  const [from, to] = [place(bounds, first, top.box), place(bounds, first, bottom.box)];
  const corners = { left: Math.min(from.x, to.x), top: Math.min(from.y, to.y), right: Math.max(from.x + from.width, to.x + to.width), bottom: Math.max(from.y + from.height, to.y + to.height) };
  await drag(page, { x: corners.left - 4, y: corners.top - 6 }, { x: corners.right + 4, y: corners.bottom + 6 });
  const shown = await panel(page, "Box");
  assert.ok(shown.includes(squash(lineText(first, 3))), `the box read the line in the middle of it: ${shown}`);

  for (let press = 0; press < 10; press += 1) await page.click('button[aria-label="Zoom in"]');
  await page.waitForSelector(".pm-tile", { timeout: 20_000 });
  await page.waitForTimeout(1500);
  const pane = await boxOf(page.locator(".pm-scroll"));
  const covered = await page.evaluate(
    (points) => {
      const tiles = [...document.querySelectorAll(".pm-tile")].map((tile) => tile.getBoundingClientRect());
      return points.map((point) => tiles.some((tile) => point.x >= tile.left && point.x <= tile.right && point.y >= tile.top && point.y <= tile.bottom));
    },
    [0.25, 0.5, 0.75].flatMap((across) => [0.25, 0.5, 0.75].map((down) => ({ x: pane.x + pane.width * across, y: pane.y + pane.height * down }))),
  );
  assert.deepEqual(covered, covered.map(() => true), "zoomed all the way in, tiles lie over every part of the turned page that is in the pane");
});

check("a turn fits the pages to the pane again, and keeps what was at the middle of the pane there", async (page) => {
  const id = await open(page, "newsletter-two-columns.pdf");
  const first = (await reading(id)).pages[0];
  assert.ok(first);
  /** NOTE: a word near the middle of the page, since one near an edge cannot be brought to the middle of the pane once that edge is the page's side. */
  const central = first.words.findIndex((each) => {
    const [x, y] = [each.box.x + each.box.width / 2, each.box.y + each.box.height / 2];
    return x > first.width * 0.35 && x < first.width * 0.6 && y > first.height * 0.35 && y < first.height * 0.65;
  });
  const line = first.lines.findIndex((each) => central >= each.firstWord && central <= each.lastWord);
  assert.ok(central >= 0 && line >= 0, "the page has a word near its middle");
  const pane = await boxOf(page.locator(".pm-scroll"));
  await turnRight(page, 90);
  const turned = await boxOf(page.locator(FIRST));
  assert.ok(Math.abs(turned.width - (pane.width - 48)) <= 2, `held to the width, a page turned on its side is as wide as the pane lets it be: ${turned.width} in ${pane.width}`);

  await turnRight(page, 180);
  await page.click('button[aria-label="Zoom in"]');
  await page.click('button[aria-label="Zoom in"]');
  const word = page.locator(`${FIRST} .pm-word[data-line="${line}"][data-word="${central - (first.lines[line]?.firstWord ?? 0)}"]`);
  await word.waitFor({ state: "attached" });
  await word.evaluate((node) => node.scrollIntoView({ block: "center", inline: "center" }));
  await page.waitForTimeout(400);
  const before = middleOf(await boxOf(word));
  const middle = middleOf(pane);
  assert.ok(Math.abs(before.x - middle.x) <= 3 && Math.abs(before.y - middle.y) <= 3, "the word is at the middle of the pane");
  await turnRight(page, 270);
  const after = middleOf(await boxOf(word));
  assert.ok(Math.abs(after.x - middle.x) <= 3 && Math.abs(after.y - middle.y) <= 3, `turned again, the word is still at the middle: ${after.x}, ${after.y} for ${middle.x}, ${middle.y}`);
});
