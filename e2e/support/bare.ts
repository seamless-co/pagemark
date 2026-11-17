import path from "node:path";

import type { Page } from "@playwright/test";

import { pageAt } from "./layout.ts";
import { DEMO, idOf, reading } from "./server.ts";

const ROOT = path.resolve(import.meta.dirname, "../..");

/** NOTE: pagemark's parts by their source, as the demo's server gives them to a page at its own address. */
export const VIEWER_SOURCE = `/@fs${ROOT}/packages/viewer/src/index.ts`;
export const DOCUMENT_SOURCE = `/@fs${ROOT}/packages/document/src/index.ts`;
export const BEHAVIOURS_SOURCE = `/@fs${ROOT}/packages/behaviours/src/index.ts`;
/** NOTE: as text, so the page loads none of the demo server's live reloading, which a page it did not serve may not reach. */
export const VIEWER_STYLES = `/@fs${ROOT}/packages/viewer/src/viewer.css?inline`;
/** NOTE: a file the demo's server gives as it is, with none of its own scripts, at the demo's address. */
export const BLANK = `${DEMO}/@fs${path.resolve(import.meta.dirname, "blank.html")}`;

/**
 * NOTE: a blank page at the demo's own address, where a check builds pagemark's parts by hand from their source: for
 * what the demo cannot show, as a viewer made in a pane that is not laid out yet.
 */
export async function openBlank(page: Page): Promise<void> {
  await page.goto(BLANK);
}

export type Pane = { width: number; height: number; isShown: boolean };

/**
 * NOTE: `options` are the viewer's own. `sendTo` is a page it is sent to, and `reveal` a place it is asked to bring
 * into view, in the same moment it is made, before it has drawn.
 */
export type Opening = {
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
export async function openBare(page: Page, name: string, pane: Pane, { options = {}, sendTo, reveal, failing = [] }: Opening = {}): Promise<void> {
  const id = await idOf(name);
  const pages = (await reading(id)).pages.map(({ width, height }) => ({ width, height }));
  await openBlank(page);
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
export const bareState = (page: Page, index: number) =>
  page.evaluate(
    (selector) => {
      const { viewer, container, told } = (window as unknown as { opening: { viewer: { pageInView: number; zoom: number; fit: string | null }; container: HTMLElement; told: number[] } }).opening;
      const pane = container.getBoundingClientRect();
      const shown = container.querySelector(selector)?.getBoundingClientRect();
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
    },
    pageAt(index),
  );
