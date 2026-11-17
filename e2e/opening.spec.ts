import assert from "node:assert/strict";

import { test } from "./support/test.ts";
import { bareState as state, openBare } from "./support/bare.ts";
import { until } from "./support/wait.ts";

test("a viewer made in a pane not yet shown tells of no page until it is, then goes to the page it was sent to", async ({ page }) => {
  await openBare(page, "agreement-long.pdf", { width: 900, height: 700, isShown: false }, { sendTo: 59 });
  await page.waitForTimeout(300);
  const hidden = await state(page, 59);
  assert.equal(hidden.pageInView, -1, "a pane with no size has no page in view");
  assert.deepEqual(hidden.told, [], `and none is told of: ${JSON.stringify(hidden.told)}`);

  await page.evaluate(() => {
    (window as unknown as { opening: { container: HTMLElement } }).opening.container.style.display = "block";
  });
  const shown = await until(() => state(page, 59), (now) => now.pageInView === 59);
  assert.ok(shown.isOnScreen, "page 60 is in the pane once it is shown");
  assert.equal(shown.pageInView, 59);
  assert.deepEqual(shown.told, [59], `the one page told of is the one it went to: ${JSON.stringify(shown.told)}`);
});

test("a viewer sent to a page before it has drawn goes there", async ({ page }) => {
  await openBare(page, "agreement-long.pdf", { width: 900, height: 700, isShown: true }, { sendTo: 59 });
  const went = await until(() => state(page, 59), (now) => now.pageInView === 59);
  assert.ok(went.isOnScreen, `page 60 is in the pane: ${JSON.stringify(went)}`);
  assert.equal(went.pageInView, 59);
});

test("a viewer asked to bring a place into view before it has drawn brings it to the middle of the pane", async ({ page }) => {
  await openBare(page, "agreement-long.pdf", { width: 900, height: 700, isShown: true }, { reveal: { page: 89, rect: { x: 100, y: 500, width: 200, height: 20 } } });
  const shown = await until(
    () =>
      page.evaluate(() => {
        const { viewer, container } = (window as unknown as { opening: { viewer: { toScreen: (page: number, box: object) => { top: number; height: number } | null }; container: HTMLElement } }).opening;
        const place = viewer.toScreen(89, { x: 100, y: 500, width: 200, height: 20 });
        const pane = container.getBoundingClientRect();
        return place ? place.top + place.height / 2 - (pane.top + pane.height / 2) : null;
      }),
    (off) => off !== null && Math.abs(off) < 2,
  );
  assert.ok(shown !== null && Math.abs(shown) < 2, `the place is at the middle of the pane: ${shown} px off`);
});

test("a viewer asked to open fitted whole shows its first page whole, and keeps the fit as the pane changes", async ({ page }) => {
  await openBare(page, "agreement-long.pdf", { width: 900, height: 700, isShown: true }, { options: { fit: "page" } });
  await page.waitForTimeout(800);
  const opened = await state(page, 0);
  assert.equal(opened.fit, "page");
  assert.ok(opened.pageHeight > 0 && opened.pageHeight <= opened.paneHeight, `the first page is whole in the pane: ${opened.pageHeight} px in ${opened.paneHeight} px`);
  await page.evaluate(() => {
    (window as unknown as { opening: { container: HTMLElement } }).opening.container.style.height = "500px";
  });
  await page.waitForTimeout(800);
  const smaller = await state(page, 0);
  assert.ok(smaller.pageHeight <= smaller.paneHeight && smaller.pageHeight > smaller.paneHeight * 0.8, `fitted again to the smaller pane: ${smaller.pageHeight} px in ${smaller.paneHeight} px`);
});

test("a jump far down the document lands at once, and one to the next page glides", async ({ page }) => {
  await openBare(page, "agreement-long.pdf", { width: 900, height: 700, isShown: true });
  await page.waitForTimeout(800);
  const jumped = await page.evaluate(() => {
    const { viewer, container } = (window as unknown as { opening: { viewer: { goToPage: (page: number) => void }; container: HTMLElement } }).opening;
    const scroll = container.querySelector<HTMLElement>(".pm-scroll");
    const top = (index: number) => container.querySelector<HTMLElement>(`.pm-page[data-page="${index}"]`)?.offsetTop ?? 0;
    if (!scroll) return null;
    viewer.goToPage(59);
    const far = { at: scroll.scrollTop, wanted: top(59) };
    viewer.goToPage(60);
    const near = { at: scroll.scrollTop, wanted: top(60) };
    return { far, near };
  });
  assert.ok(jumped, "the pane is there");
  assert.ok(Math.abs(jumped.far.at - jumped.far.wanted) < 20, `sixty pages on, the pane is there at once: ${JSON.stringify(jumped.far)}`);
  assert.ok(jumped.near.wanted - jumped.near.at > 200, `one page on, it is still on its way: ${JSON.stringify(jumped.near)}`);
  const arrived = await until(() => state(page, 60), (now) => now.pageInView === 60);
  assert.equal(arrived.pageInView, 60, "and it arrives");
});
