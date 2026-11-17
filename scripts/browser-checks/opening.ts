import assert from "node:assert/strict";
import path from "node:path";

import type { Page } from "playwright";

import { DEMO, check, ids, reading } from "./harness.ts";

const VIEWER_SOURCE = `/@fs${path.resolve(import.meta.dirname, "../../packages/viewer/src/index.ts")}`;
const DOCUMENT_SOURCE = `/@fs${path.resolve(import.meta.dirname, "../../packages/document/src/index.ts")}`;
const BEHAVIOURS_SOURCE = `/@fs${path.resolve(import.meta.dirname, "../../packages/behaviours/src/index.ts")}`;
/** NOTE: as text, so the page loads none of the demo server's live reloading, which a page it did not serve may not reach. */
const VIEWER_STYLES = `/@fs${path.resolve(import.meta.dirname, "../../packages/viewer/src/viewer.css")}?inline`;
const BLANK = `${DEMO}/opening-check.html`;

type Pane = { width: number; height: number; isShown: boolean };

/**
 * NOTE: `options` are the viewer's own. `sendTo` is a page it is sent to, and `reveal` a place it is asked to bring
 * into view, in the same moment it is made, before it has drawn.
 */
type Opening = {
  options?: Record<string, unknown>;
  sendTo?: number;
  reveal?: { page: number; rect: { x: number; y: number; width: number; height: number } };
  /** NOTE: pages whose pictures fail to load until `window.opening.failing` no longer holds them. */
  failing?: number[];
};

/**
 * NOTE: a viewer built by hand over the server's pictures, on a blank page at the demo's own address, so a check can
 * make it in a pane that is not laid out yet, or ask things of it before it has drawn, as an application's dialog does.
 * The viewer, its pane and every page it told of are left on `window` as `opening`.
 */
async function openBare(page: Page, name: string, pane: Pane, { options = {}, sendTo, reveal, failing = [] }: Opening = {}): Promise<void> {
  const id = ids.get(name);
  assert.ok(id, `${name} is uploaded`);
  const pages = (await reading(id)).pages.map(({ width, height }) => ({ width, height }));
  await page.route(BLANK, (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><html><head><meta charset=utf-8></head><body style=margin:0></body></html>" }));
  await page.goto(BLANK);
  await page.evaluate(
    async ({ source, styles, id, pages, pane, options, sendTo, reveal, failing }) => {
      const { createViewer } = await import(source);
      const sheet = document.createElement("style");
      sheet.textContent = (await import(styles)).default;
      document.head.append(sheet);
      const container = document.createElement("div");
      container.style.cssText = `position: fixed; left: 0; top: 0; width: ${pane.width}px; height: ${pane.height}px; display: ${pane.isShown ? "block" : "none"}`;
      document.body.append(container);
      const broken = { failing };
      const imageUrl = (index: number, scale: number) =>
        broken.failing.includes(index) ? Promise.reject(new Error("The page could not be drawn.")) : `/api/documents/${id}/pages/${index}/image?scale=${scale}`;
      const viewer = createViewer(container, { pages, imageUrl, ...options });
      const told: number[] = [];
      const failures: number[][] = [];
      viewer.on("pageInView", (index: number) => told.push(index));
      viewer.on("failures", (pages: number[]) => failures.push([...pages]));
      if (sendTo !== undefined) viewer.goToPage(sendTo);
      if (reveal) viewer.revealRect(reveal.page, reveal.rect);
      Object.assign(window, { opening: { viewer, container, told, failures, broken } });
    },
    { source: VIEWER_SOURCE, styles: VIEWER_STYLES, id, pages, pane, options, sendTo, reveal, failing },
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

check("a page whose picture cannot be had is told of and marked, and a retry draws it once it can be", async (page) => {
  await openBare(page, "agreement-long.pdf", { width: 900, height: 700, isShown: true }, { failing: [0] });
  await page.waitForTimeout(1500);
  const failed = await page.evaluate(() => {
    const { viewer, container, failures } = (window as unknown as { opening: { viewer: { failedPages: number[] }; container: HTMLElement; failures: number[][] } }).opening;
    return { failedPages: [...viewer.failedPages], failures: [...failures], marked: [...container.querySelectorAll("[data-failed]")].map((node) => node.closest(".pm-page")?.getAttribute("data-page")), drawn: container.querySelectorAll('.pm-page[data-page="1"] .pm-image[data-scale]').length };
  });
  assert.deepEqual(failed.failedPages, [0], "the first page is the one that failed");
  assert.deepEqual(failed.failures, [[0]], "and it was told of once");
  assert.deepEqual(failed.marked, ["0"], "its element says so, for a stylesheet");
  assert.equal(failed.drawn, 1, "the page after it was drawn as usual");

  const retriedInVain = await page.evaluate(async () => {
    const { viewer, failures } = (window as unknown as { opening: { viewer: { retry: () => void; failedPages: number[] }; failures: number[][] } }).opening;
    viewer.retry();
    const atOnce = [...viewer.failedPages];
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return { atOnce, after: [...viewer.failedPages], failures: [...failures] };
  });
  assert.deepEqual(retriedInVain, { atOnce: [0], after: [0], failures: [[0]] }, "a retry that fails again leaves the page failed throughout, with nothing told in between");

  await page.evaluate(() => {
    const { viewer, broken } = (window as unknown as { opening: { viewer: { retry: () => void }; broken: { failing: number[] } } }).opening;
    broken.failing = [];
    viewer.retry();
  });
  await page.waitForSelector('.pm-page[data-page="0"] .pm-image[data-scale]', { timeout: 10_000 });
  const retried = await page.evaluate(() => {
    const { viewer, container, failures } = (window as unknown as { opening: { viewer: { failedPages: number[] }; container: HTMLElement; failures: number[][] } }).opening;
    return { failedPages: [...viewer.failedPages], failures: [...failures], marked: container.querySelectorAll("[data-failed]").length };
  });
  assert.deepEqual(retried, { failedPages: [], failures: [[0], []], marked: 0 }, "drawn after the retry, it is no longer failed, and that is told too");
});

check("a document shown as the reader goes fetches the words of the pages near the pane, and no others", async (page) => {
  const id = ids.get("agreement-long.pdf");
  assert.ok(id, "agreement-long.pdf is uploaded");
  const asked: number[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.endsWith("/pages") && url.searchParams.has("from")) asked.push(Number(url.searchParams.get("from")));
  });
  await page.route(BLANK, (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><html><head><meta charset=utf-8></head><body style=margin:0></body></html>" }));
  await page.goto(BLANK);
  await page.evaluate(
    async ({ viewerSource, documentSource, behavioursSource, styles, id }) => {
      const [{ createViewer }, { openDocument, serverSource }, { documentViewerOptions, textLines }] = await Promise.all([import(viewerSource), import(documentSource), import(behavioursSource)]);
      const sheet = document.createElement("style");
      sheet.textContent = (await import(styles)).default;
      document.head.append(sheet);
      const container = document.createElement("div");
      container.style.cssText = "position: fixed; left: 0; top: 0; width: 900px; height: 1800px";
      document.body.append(container);
      const opened = openDocument(serverSource(`/api/documents/${id}`));
      await opened.opened;
      const viewer = createViewer(container, documentViewerOptions(opened));
      viewer.on("idle", opened.whenIdle);
      viewer.on("pagesNear", opened.near);
      Object.assign(window, { nearing: { viewer, container } });
      const show = () => viewer.setText(textLines(opened.pages));
      opened.subscribe(show);
      show();
      viewer.goToPage(59);
    },
    { viewerSource: VIEWER_SOURCE, documentSource: DOCUMENT_SOURCE, behavioursSource: BEHAVIOURS_SOURCE, styles: VIEWER_STYLES, id },
  );
  await page.waitForSelector('.pm-page[data-page="59"] .pm-word', { timeout: 15_000 });
  await page.waitForTimeout(2500);
  const runs = [...new Set(asked)].sort((first, second) => first - second);
  assert.ok(runs.includes(50) && runs.includes(60) && runs.length <= 4, `the first run, and the runs around page 60, and nothing far from them: ${JSON.stringify(runs)}`);

  await page.evaluate(() => {
    const { viewer } = (window as unknown as { nearing: { viewer: { setSpread: (spread: string) => void; zoomTo: (zoom: number) => void } } }).nearing;
    viewer.setSpread("double");
    viewer.zoomTo(0.15);
  });
  await page.waitForTimeout(2500);
  const bare = await page.evaluate(() => {
    const { container } = (window as unknown as { nearing: { container: HTMLElement } }).nearing;
    const pane = container.getBoundingClientRect();
    const shown = [...container.querySelectorAll<HTMLElement>(".pm-page")].filter((node) => {
      const box = node.getBoundingClientRect();
      return box.bottom > pane.top && box.top < pane.bottom;
    });
    return { shown: shown.length, withoutWords: shown.filter((node) => node.querySelector(".pm-word") === null).map((node) => node.dataset.page) };
  });
  assert.ok(bare.shown > 20, `zoomed all the way out, two to a row, in a tall pane, many pages are on screen: ${bare.shown}`);
  assert.deepEqual(bare.withoutWords, [], "and every one of them has words to select");
});
