import assert from "node:assert/strict";

import { test } from "./support/test.ts";
import { open, openComparison, waitForCount } from "./support/demo.ts";
import { boxesOf, boxOf, isInPane } from "./support/geometry.ts";
import { squash } from "./support/text.ts";
import { pageAt } from "./support/layout.ts";

test("two versions are compared by paragraph, and a change says what it replaced", async ({ page }) => {
  await open(page, "resume-after.pdf");
  await openComparison(page, "resume-before.pdf");
  assert.equal(await page.locator(".changes li").count(), 5);
  assert.ok((await page.locator(".pane:nth-child(1) .pm-mark-place.pm-mark-focused").count()) > 0, "a paragraph that only gained words is lit on the earlier side too, where no word differs");

  await page.click(".changes li:nth-child(2) button");
  await page.waitForTimeout(600);
  assert.ok((await page.locator(".pane:nth-child(2) .pm-mark-added.pm-mark-focused").count()) >= 2, "both places the sentence changed are lit on the later side");
  assert.ok((await page.locator(".pane:nth-child(1) .pm-mark-removed.pm-mark-focused").count()) >= 2, "and on the earlier side");
  const mark = await boxOf(page.locator(".pane:nth-child(2) .pm-mark-focused").first());
  await page.mouse.move(mark.x + mark.width / 2, mark.y + mark.height / 2);
  await page.waitForTimeout(400);
  assert.equal(squash(await page.locator(".tip").first().innerText()), "Was: Led a team of 5 engineers to rebuild the billing service.");

  const others = await page.locator('.pane:nth-child(2) [data-mark-id^="paragraph-"]:not(.pm-mark-focused)').evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.markId ?? ""));
  const other = others.at(-1);
  assert.ok(other, "another change has a mark on the later side");
  const order = Number(other.split("-")[1]);
  const target = page.locator(`.pane:nth-child(2) [data-mark-id="${other}"]`).first();
  await target.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  const pressed = await boxOf(target);
  await page.mouse.click(pressed.x + pressed.width / 2, pressed.y + pressed.height / 2);
  await waitForCount(page, `Change ${order + 1} of 5`);
  assert.equal(await page.locator(`.changes li:nth-child(${order + 1}) button[aria-current="true"]`).count(), 1, "a press on a change's mark makes it the change in hand");
});

test("a reworded sentence is one change, and a line that moved is lit where it was and where it is", async ({ page }) => {
  await open(page, "profile-after.pdf");
  await openComparison(page, "profile-before.pdf");
  assert.deepEqual(
    (await page.locator(".changes li .meta").allInnerTexts()).map((kind) => kind.toLowerCase()),
    ["changed", "changed", "changed", "removed", "added", "changed", "moved", "changed"],
  );

  await page.click(".changes li:nth-child(3) button");
  await page.waitForTimeout(700);
  const reworded = squash(await page.locator(".changes li:nth-child(3) button").innerText());
  assert.ok(reworded.includes("Raised invoice match accuracy to 97% by checking every rule change against a sample set"), "the row carries the whole wording before");
  assert.ok(reworded.includes("Reached 97% match accuracy on supplier invoices with typed rules and a sample set checking every rule change"), "and after");
  assert.ok((await page.locator(".pane:nth-child(1) .pm-mark-focused").count()) >= 3, "every run of words that differs is lit on the earlier page");
  assert.ok((await page.locator(".pane:nth-child(2) .pm-mark-focused").count()) >= 2, "and on the later one");

  await page.click(".changes li:nth-child(7) button");
  await page.waitForTimeout(900);
  for (const pane of [1, 2]) {
    const lit = page.locator(`.pane:nth-child(${pane}) .pm-mark-moved.pm-mark-focused`).first();
    assert.ok(await isInPane(lit), `the line that moved is lit and in view in pane ${pane}`);
  }
  const [was, is] = await boxesOf(page, [".pane:nth-child(1) .pm-mark-moved.pm-mark-focused", ".pane:nth-child(2) .pm-mark-moved.pm-mark-focused"]);
  const [earlierPage, laterPage] = await boxesOf(page, [`.pane:nth-child(1) ${pageAt(0)}`, `.pane:nth-child(2) ${pageAt(0)}`]);
  assert.ok(was && is && earlierPage && laterPage);
  assert.ok(was.y - earlierPage.y < is.y - laterPage.y - 10, "it sits lower on the later page than on the earlier one");

  await page.click(".changes li:nth-child(6) button");
  await page.waitForTimeout(700);
  assert.ok((await page.locator(".pane:nth-child(1) .pm-mark-removed.pm-mark-focused").count()) === 1, "a list item that moved and changed is lit at the word that changed");
  assert.equal(await page.locator(".pane:nth-child(2) .pm-mark-added.pm-mark-focused").count(), 1);
});

test("side by side, a zoom or a scroll in one pane is the same in the other, and each keeps its own place", async ({ page }) => {
  await open(page, "profile-after.pdf");
  await openComparison(page, "profile-before.pdf");
  const widths = () => page.locator(`.pane ${pageAt(0)}`).evaluateAll((pages) => pages.map((each) => each.getBoundingClientRect().width));
  const tops = () => page.locator(".pane .pm-scroll").evaluateAll((panes) => panes.map((pane) => pane.scrollTop));
  const fitted = await widths();

  for (let press = 0; press < 5; press += 1) await page.click('.stage.compare button[aria-label="Zoom in"]');
  await page.waitForTimeout(500);
  const [earlier = 0, later = 0] = await widths();
  assert.ok(later > (fitted[1] ?? 0) * 1.5, "the pane that was zoomed is larger");
  assert.ok(Math.abs(earlier - later) < 1, `the other pane zoomed as far: ${earlier} against ${later}`);

  const second = await boxOf(page.locator(".pane:nth-child(2) .pm-scroll"));
  await page.mouse.move(second.x + second.width / 2, second.y + second.height / 2);
  const before = await tops();
  await page.mouse.wheel(0, 240);
  await page.waitForTimeout(500);
  const after = await tops();
  assert.ok(Math.abs((after[1] ?? 0) - (before[1] ?? 0) - 240) < 3, "the pane under the wheel scrolled");
  assert.ok(Math.abs((after[0] ?? 0) - (before[0] ?? 0) - 240) < 3, `the other pane scrolled as far: ${(after[0] ?? 0) - (before[0] ?? 0)}`);

  await page.click(".changes li:nth-child(7) button");
  await page.waitForTimeout(1200);
  for (const pane of [1, 2]) assert.ok(await isInPane(page.locator(`.pane:nth-child(${pane}) .pm-mark-moved.pm-mark-focused`).first()), `each pane went to its own place for the change: pane ${pane}`);
  const apart = await tops();
  assert.ok(Math.abs((apart[0] ?? 0) - (apart[1] ?? 0)) > 20, "which is not the same place, since the line moved");

  const first = await boxOf(page.locator(".pane:nth-child(1) .pm-scroll"));
  await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
  await page.mouse.wheel(0, -90);
  await page.waitForTimeout(500);
  const moved = await tops();
  assert.ok(Math.abs((moved[0] ?? 0) - (apart[0] ?? 0) + 90) < 3, "the pane under the wheel scrolled back");
  assert.ok(Math.abs((moved[1] ?? 0) - (apart[1] ?? 0) + 90) < 3, "and the other with it, still as far apart as they were");

  await page.keyboard.down("Control");
  await page.mouse.wheel(0, 30);
  await page.keyboard.up("Control");
  await page.waitForTimeout(500);
  const [narrower = 0, same = 0] = await widths();
  assert.ok(narrower < earlier - 5 && Math.abs(narrower - same) < 1, "a zoom with the wheel in the first pane is the same zoom in the second");
});

test("pointing at a change in the list rings its marks on the pages, and the pages stay where they are", async ({ page }) => {
  await open(page, "resume-after.pdf");
  await openComparison(page, "resume-before.pdf");
  await page.waitForSelector(".pane:nth-child(2) .pm-mark-added", { state: "attached" });
  const places = () => page.locator(".pane .pm-scroll").evaluateAll((panes) => panes.map((pane) => pane.scrollTop));
  const pointed = () =>
    page.locator(".pane .pm-mark-pointed").evaluateAll((nodes) => [...new Set(nodes.map((node) => (node as HTMLElement).dataset.markId ?? ""))]);
  const before = await places();
  const last = await page.locator(".changes li").count();
  assert.deepEqual(await pointed(), [], "nothing is pointed at until a reader points");

  await page.hover(`.changes li:nth-child(${last}) button`);
  await page.waitForSelector(".pane .pm-mark-pointed", { state: "attached" });
  const ids = await pointed();
  const ofLast = new RegExp(`^(change|paragraph)-${last - 1}-`);
  assert.ok(ids.length > 0 && ids.every((id) => ofLast.test(id)), `the marks pointed at are the last change's: ${ids.join(", ")}`);
  assert.equal(await page.locator(".pane .pm-mark-pointed.pm-mark-focused").count(), 0, "and it is not the change in focus");
  await page.waitForTimeout(500);
  assert.deepEqual(await places(), before, "neither side has moved");

  await page.mouse.move(700, 20);
  await page.waitForSelector(".pane .pm-mark-pointed", { state: "detached" });
});
