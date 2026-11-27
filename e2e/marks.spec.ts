import assert from "node:assert/strict";

import type { Page } from "@playwright/test";

import { lineText } from "../packages/core/src/index.ts";
import { test } from "./support/test.ts";
import { reading } from "./support/server.ts";
import { openBare } from "./support/bare.ts";
import { open, openComparison, panel, waitForCount } from "./support/demo.ts";
import { boxesOf, onScreen, restingBoxOf } from "./support/geometry.ts";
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
  const mark = await restingBoxOf(page, ".pm-mark-quote");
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
  await openComparison(page, "resume-before.pdf");
  await page.waitForSelector(`${added}:not(.pm-mark-focused)`, { state: "attached" });
  const atRest = await colourOf(page, `${added}:not(.pm-mark-focused)`);
  await page.click(".changes li:nth-child(2) button");
  await page.waitForSelector(`${added}.pm-mark-focused`, { state: "attached" });
  assert.equal(await colourOf(page, `${added}.pm-mark-focused`), atRest, "an added change in focus is still drawn as added");
  const ring = await page.locator(`${added}.pm-mark-focused`).first().evaluate((node) => getComputedStyle(node).boxShadow);
  assert.notEqual(ring, "none", "and has the ring");
});

const PANE = { width: 900, height: 700, isShown: true };

test("marks set again keep the elements of every mark whose boxes did not move, and draw only what changed", async ({ page }) => {
  await openBare(page, "agreement-long.pdf", PANE);
  const drawn = await page.evaluate(() => {
    const { viewer, container } = (window as unknown as { opening: { viewer: { setMarks(marks: ReadonlyArray<object>): void }; container: HTMLElement } }).opening;
    const line = (y: number) => ({ x: 72, y, width: 300, height: 12 });
    const nodesOf = (id: string) => [...container.querySelectorAll<HTMLElement>(`.pm-mark[data-mark-id="${id}"]`)];
    viewer.setMarks([
      { id: "kept", page: 0, rects: [line(100), line(116)], tone: "quote", label: "A quote" },
      { id: "moved", page: 0, rects: [line(200)] },
      { id: "dropped", page: 0, rects: [line(300)] },
    ]);
    const before = { kept: nodesOf("kept"), moved: nodesOf("moved") };
    viewer.setMarks([
      { id: "new", page: 0, rects: [line(60)] },
      { id: "kept", page: 0, rects: [line(100), line(116)], tone: "added", label: "A change" },
      { id: "moved", page: 0, rects: [line(240)] },
    ]);
    const after = { kept: nodesOf("kept"), moved: nodesOf("moved") };
    return {
      isKeptTheSame: after.kept.length === 2 && after.kept.every((node, at) => node === before.kept[at]),
      keptTones: after.kept.map((node) => [...node.classList].filter((name) => name === "pm-mark-quote" || name === "pm-mark-added").join(" ")),
      keptLabel: after.kept[0]?.getAttribute("aria-label"),
      tops: { before: before.moved[0]?.style.top, after: after.moved.map((node) => node.style.top) },
      order: [...container.querySelectorAll(".pm-mark")].map((node) => node.getAttribute("data-mark-id")),
    };
  });
  assert.equal(drawn.isKeptTheSame, true, "the mark whose boxes did not move is the same two elements");
  assert.deepEqual(drawn.keptTones, ["pm-mark-added", "pm-mark-added"], "which took its new tone where they stand");
  assert.equal(drawn.keptLabel, "A change", "and its new name");
  assert.equal(drawn.tops.after.length, 1, "the mark that moved is drawn once");
  assert.notEqual(drawn.tops.after[0], drawn.tops.before, "at its new place");
  assert.deepEqual(drawn.order, ["new", "kept", "kept", "moved"], "and the marks stand in the order they were set, with the one left out gone");
});

test("the first and the last box of a mark say so, for a look that opens on one line and closes on another", async ({ page }) => {
  await openBare(page, "agreement-long.pdf", PANE);
  const ends = await page.evaluate(() => {
    const { viewer, container } = (window as unknown as { opening: { viewer: { setMarks(marks: ReadonlyArray<object>): void }; container: HTMLElement } }).opening;
    const line = (y: number) => ({ x: 72, y, width: 300, height: 12 });
    viewer.setMarks([
      { id: "wrapped", page: 0, rects: [line(100), line(116), line(132)] },
      { id: "one", page: 0, rects: [line(200)] },
    ]);
    const endsOf = (id: string) =>
      [...container.querySelectorAll(`.pm-mark[data-mark-id="${id}"]`)].map((node) => [...node.classList].filter((name) => name === "pm-mark-first" || name === "pm-mark-last").join(" "));
    return { wrapped: endsOf("wrapped"), one: endsOf("one") };
  });
  assert.deepEqual(ends.wrapped, ["pm-mark-first", "", "pm-mark-last"], "a mark over three lines opens on the first and closes on the last");
  assert.deepEqual(ends.one, ["pm-mark-first pm-mark-last"], "and a mark of one box is both");
});

test("a mark pointed at says so on every box, through its layer being set again, until another is pointed at", async ({ page }) => {
  await openBare(page, "agreement-long.pdf", PANE);
  const pointed = await page.evaluate(() => {
    type Bare = { setMarks(marks: ReadonlyArray<object>): void; setLayer(layer: string, marks: ReadonlyArray<object>): void; pointMark(id: string | null): void; focusMark(id: string | null): void };
    const { viewer, container } = (window as unknown as { opening: { viewer: Bare; container: HTMLElement } }).opening;
    const line = (y: number) => ({ x: 72, y, width: 300, height: 12 });
    const scroll = container.querySelector<HTMLElement>(".pm-scroll");
    const now = () => [...container.querySelectorAll(".pm-mark.pm-mark-pointed")].map((node) => node.getAttribute("data-mark-id"));
    viewer.setMarks([
      { id: "a", page: 0, rects: [line(100), line(116)] },
      { id: "b", page: 0, rects: [line(200)] },
      { id: "far", page: 9, rects: [line(200)] },
    ]);
    viewer.pointMark("a");
    const first = now();
    viewer.setMarks([
      { id: "a", page: 0, rects: [line(400), line(416)] },
      { id: "b", page: 0, rects: [line(200)] },
      { id: "far", page: 9, rects: [line(200)] },
    ]);
    const drawnAgain = now();
    viewer.pointMark("b");
    const other = now();
    const ringOf = (id: string) => getComputedStyle(container.querySelector(`.pm-mark[data-mark-id="${id}"]`) ?? container).boxShadow;
    const ofPointed = ringOf("b");
    viewer.focusMark("a");
    const inFocus = ringOf("a");
    viewer.pointMark("a");
    const rings = { atRest: ringOf("far"), pointed: ofPointed, inFocus, both: ringOf("a") };
    viewer.focusMark(null);
    viewer.pointMark("b");
    const top = scroll?.scrollTop;
    viewer.pointMark("far");
    const far = { pointed: now(), hasMoved: scroll?.scrollTop !== top };
    viewer.pointMark("later");
    viewer.setLayer("notes", [{ id: "later", page: 0, rects: [line(500)] }]);
    const later = now();
    viewer.pointMark(null);
    return { first, drawnAgain, other, rings, far, later, none: now() };
  });
  assert.deepEqual(pointed.first, ["a", "a"], "both boxes of the mark pointed at say so");
  assert.deepEqual(pointed.drawnAgain, ["a", "a"], "and so do the boxes drawn for it anew");
  assert.deepEqual(pointed.other, ["b"], "pointing at another leaves the first");
  assert.equal(pointed.rings.atRest, "none", "a mark at rest has no ring");
  assert.notEqual(pointed.rings.pointed, "none", "the one pointed at has");
  assert.equal(pointed.rings.both, pointed.rings.inFocus, "and a mark in focus keeps the focus's ring while it is pointed at");
  assert.deepEqual(pointed.far, { pointed: ["far"], hasMoved: false }, "a mark out of view is pointed at where it is: the pages do not move");
  assert.deepEqual(pointed.later, ["later"], "a mark pointed at before it is drawn says so once it is");
  assert.deepEqual(pointed.none, [], "and pointing at none clears it");
});
