import assert from "node:assert/strict";
import path from "node:path";

import type { Page } from "playwright";

import { DEMO, check, ids, reading } from "./harness.ts";

const VIEWER_SOURCE = `/@fs${path.resolve(import.meta.dirname, "../../packages/viewer/src/index.ts")}`;
/** NOTE: as text, so the page loads none of the demo server's live reloading, which a page it did not serve may not reach. */
const VIEWER_STYLES = `/@fs${path.resolve(import.meta.dirname, "../../packages/viewer/src/viewer.css")}?inline`;
const BLANK = `${DEMO}/opening-check.html`;

type Pane = { width: number; height: number; isShown: boolean };

/**
 * NOTE: `options` are the viewer's own. `sendTo` is a page it is sent to, and `reveal` a place it is asked to bring
 * into view, in the same moment it is made, before it has drawn.
 */
type Opening = { options?: Record<string, unknown>; sendTo?: number; reveal?: { page: number; rect: { x: number; y: number; width: number; height: number } } };

/**
 * NOTE: a viewer built by hand over the server's pictures, on a blank page at the demo's own address, so a check can
 * make it in a pane that is not laid out yet, or ask things of it before it has drawn, as an application's dialog does.
 * The viewer, its pane and every page it told of are left on `window` as `opening`.
 */
async function openBare(page: Page, name: string, pane: Pane, { options = {}, sendTo, reveal }: Opening = {}): Promise<void> {
  const id = ids.get(name);
  assert.ok(id, `${name} is uploaded`);
  const pages = (await reading(id)).pages.map(({ width, height }) => ({ width, height }));
  await page.route(BLANK, (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><html><head><meta charset=utf-8></head><body style=margin:0></body></html>" }));
  await page.goto(BLANK);
  await page.evaluate(
    async ({ source, styles, id, pages, pane, options, sendTo, reveal }) => {
      const { createViewer } = await import(source);
      const sheet = document.createElement("style");
      sheet.textContent = (await import(styles)).default;
      document.head.append(sheet);
      const container = document.createElement("div");
      container.style.cssText = `position: fixed; left: 0; top: 0; width: ${pane.width}px; height: ${pane.height}px; display: ${pane.isShown ? "block" : "none"}`;
      document.body.append(container);
      const viewer = createViewer(container, { pages, imageUrl: (index: number, scale: number) => `/api/documents/${id}/pages/${index}/image?scale=${scale}`, ...options });
      const told: number[] = [];
      viewer.on("pageInView", (index: number) => told.push(index));
      if (sendTo !== undefined) viewer.goToPage(sendTo);
      if (reveal) viewer.revealRect(reveal.page, reveal.rect);
      Object.assign(window, { opening: { viewer, container, told } });
    },
    { source: VIEWER_SOURCE, styles: VIEWER_STYLES, id, pages, pane, options, sendTo, reveal },
  );
}

/** NOTE: what the bare viewer says of itself, and whether a page's element crosses its pane. */
const state = (page: Page, index: number) =>
  page.evaluate((index) => {
    const { viewer, container, told } = (window as unknown as { opening: { viewer: { pageInView: number; zoom: number; fit: string | null }; container: HTMLElement; told: number[] } }).opening;
    const pane = container.getBoundingClientRect();
    const shown = container.querySelector(`.pm-page[data-page="${index}"]`)?.getBoundingClientRect();
    const scroll = container.querySelector<HTMLElement>(".pm-scroll");
    return {
      pageInView: viewer.pageInView,
      fit: viewer.fit,
      told: [...told],
      isOnScreen: shown !== undefined && shown.height > 0 && shown.top < pane.bottom && shown.bottom > pane.top,
      pageHeight: shown?.height ?? 0,
      paneHeight: scroll?.clientHeight ?? 0,
      scrollTop: scroll?.scrollTop ?? 0,
    };
  }, index);

check("a viewer made in a pane not yet shown tells of no page until it is, then goes to the page it was sent to", async (page) => {
  await openBare(page, "agreement-long.pdf", { width: 900, height: 700, isShown: false }, { sendTo: 59 });
  await page.waitForTimeout(300);
  const hidden = await state(page, 59);
  assert.equal(hidden.pageInView, -1, "a pane with no size has no page in view");
  assert.deepEqual(hidden.told, [], `and none is told of: ${JSON.stringify(hidden.told)}`);

  await page.evaluate(() => {
    (window as unknown as { opening: { container: HTMLElement } }).opening.container.style.display = "block";
  });
  await page.waitForTimeout(1200);
  const shown = await state(page, 59);
  assert.ok(shown.isOnScreen, "page 60 is in the pane once it is shown");
  assert.equal(shown.pageInView, 59);
  assert.deepEqual(shown.told, [59], `the one page told of is the one it went to: ${JSON.stringify(shown.told)}`);
});

check("a viewer sent to a page before it has drawn goes there", async (page) => {
  await openBare(page, "agreement-long.pdf", { width: 900, height: 700, isShown: true }, { sendTo: 59 });
  await page.waitForTimeout(1500);
  const went = await state(page, 59);
  assert.ok(went.isOnScreen, `page 60 is in the pane: ${JSON.stringify(went)}`);
  assert.equal(went.pageInView, 59);
});

check("a viewer asked to bring a place into view before it has drawn brings it to the middle of the pane", async (page) => {
  await openBare(page, "agreement-long.pdf", { width: 900, height: 700, isShown: true }, { reveal: { page: 89, rect: { x: 100, y: 500, width: 200, height: 20 } } });
  await page.waitForTimeout(1500);
  const shown = await page.evaluate(() => {
    const { viewer, container } = (window as unknown as { opening: { viewer: { toScreen: (page: number, box: object) => { top: number; height: number } | null }; container: HTMLElement } }).opening;
    const place = viewer.toScreen(89, { x: 100, y: 500, width: 200, height: 20 });
    const pane = container.getBoundingClientRect();
    return place ? place.top + place.height / 2 - (pane.top + pane.height / 2) : null;
  });
  assert.ok(shown !== null && Math.abs(shown) < 2, `the place is at the middle of the pane: ${shown} px off`);
});

check("a viewer asked to open fitted whole shows its first page whole, and keeps the fit as the pane changes", async (page) => {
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

check("a jump far down the document lands at once, and one to the next page glides", async (page) => {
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
  await page.waitForTimeout(1200);
  assert.equal((await state(page, 60)).pageInView, 60, "and it arrives");
});
