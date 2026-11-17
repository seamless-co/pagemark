import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { type BrowserType, chromium, firefox, type Locator, type Page, webkit } from "playwright";

import { type Box, findQuote, type Reading } from "../../packages/core/src/index.ts";
import { turnedBox, turnedSize } from "../../packages/viewer/src/turn.ts";
import type { ViewerRotation } from "../../packages/viewer/src/types.ts";
import { NotInSafari, startSafari } from "./safari.ts";

/**
 * NOTE: what the browser checks share: where the demo and the server are, the made-up files, how a check is added
 * and run, and what several of them ask of a page.
 */
export const DEMO = process.env.PAGEMARK_DEMO ?? "http://localhost:5183";
export const API = process.env.PAGEMARK_API ?? "http://localhost:8787";
export const FIXTURES = path.resolve(import.meta.dirname, "../../fixtures/out");
export const BROWSER = process.env.PAGEMARK_BROWSER ?? "chromium";
const VIEWPORT = { width: 1440, height: 900 };
const BLANK = `${DEMO}/@fs${path.resolve(import.meta.dirname, "blank.html")}`;

const BROWSERS: Record<string, BrowserType> = { chromium, firefox, webkit };

type Summary = { id: string; name: string; status: string };

export async function documents(): Promise<Summary[]> {
  return (await (await fetch(`${API}/api/documents`)).json()) as Summary[];
}

/** NOTE: uploads every made-up file the server has not read yet, and waits until all of them are read. */
async function ensureFixtures(): Promise<Map<string, string>> {
  const known = new Set((await documents()).map((entry) => entry.name));
  for (const name of await readdir(FIXTURES)) {
    if (known.has(name)) continue;
    await fetch(`${API}/api/documents?name=${encodeURIComponent(name)}`, { method: "POST", body: await readFile(path.join(FIXTURES, name)) });
  }
  for (let attempt = 0; attempt < 240; attempt += 1) {
    const all = await documents();
    if (all.every((entry) => entry.status !== "reading")) return new Map(all.map((entry) => [entry.name, entry.id]));
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("The made-up files were not read in time.");
}

export async function reading(id: string): Promise<Reading> {
  return (await (await fetch(`${API}/api/documents/${id}/reading`)).json()) as Reading;
}

export const squash = (text: string) => text.replace(/\s+/g, " ").trim();

export async function boxOf(locator: Locator): Promise<Box> {
  const bounds = await locator.boundingBox();
  assert.ok(bounds, "the element is on screen");
  return bounds;
}

/** NOTE: the part of a scrolling pane its content shows in, leaving out a scroll bar that takes room, as a Mac's does with a mouse attached. */
export async function seenBoxOf(locator: Locator): Promise<Box> {
  return locator.evaluate((pane) => {
    const bounds = pane.getBoundingClientRect();
    return { x: bounds.x + pane.clientLeft, y: bounds.y + pane.clientTop, width: pane.clientWidth, height: pane.clientHeight };
  });
}

/** NOTE: read in one step, so a scroll or a zoom that is still settling cannot move one element between two readings. */
export async function boxesOf(page: Page, selectors: ReadonlyArray<string>): Promise<Box[]> {
  const found = await page.evaluate(
    (wanted) =>
      wanted.map((selector) => {
        const bounds = document.querySelector(selector)?.getBoundingClientRect();
        return bounds ? { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height } : null;
      }),
    [...selectors],
  );
  return found.map((box, index) => {
    assert.ok(box, `${selectors[index]} is on screen`);
    return box;
  });
}

export function placeOnScreen(bounds: Box, pageWidth: number, place: Box): Box {
  const zoom = bounds.width / pageWidth;
  return { x: bounds.x + place.x * zoom, y: bounds.y + place.y * zoom, width: place.width * zoom, height: place.height * zoom };
}

/** NOTE: where a place on a page should be on screen, from the page element's own box. */
export async function onScreen(page: Page, pageIndex: number, pageWidth: number, place: Box): Promise<Box> {
  return placeOnScreen(await boxOf(page.locator(`.pm-page[data-page="${pageIndex}"]`)), pageWidth, place);
}

/** NOTE: whether something drawn in a viewer is inside that viewer's own pane, of which a comparison has two. */
export async function isInPane(_page: Page, locator: Locator): Promise<boolean> {
  const pane = await boxOf(locator.locator("xpath=ancestor::*[contains(concat(' ', normalize-space(@class), ' '), ' pm-scroll ')]").first());
  const box = await boxOf(locator);
  return box.x < pane.x + pane.width && box.x + box.width > pane.x && box.y < pane.y + pane.height && box.y + box.height > pane.y;
}

export async function panel(page: Page, heading: string): Promise<string> {
  return squash(await page.locator(".panel section", { has: page.locator("h2", { hasText: heading }) }).innerText());
}

/** NOTE: a panel's text once it holds `words`, or what it holds after a wait when it never does. A panel that follows the browser's selection changes a moment after the selection does. */
export async function panelWith(page: Page, heading: string, words: string): Promise<string> {
  const section = page.locator(".panel section", { has: page.locator("h2", { hasText: heading }) });
  await section.filter({ hasText: words }).waitFor({ timeout: 3000 }).catch(() => undefined);
  return panel(page, heading);
}

export async function waitForCount(page: Page, wanted: string): Promise<void> {
  await page.waitForFunction((text) => document.querySelector(".count")?.textContent?.trim() === text, wanted, { timeout: 15_000 });
}

export async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 5 });
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(300);
}


/**
 * NOTE: what a check asks of the device it runs on: a touch screen, a reader who has asked for less motion, or a
 * mouse that selects text by dragging, which Safari's driver cannot do.
 */
type Device = { hasTouch?: boolean; reducedMotion?: "reduce"; selectsByDragging?: boolean };

type Check = { name: string; run: (page: Page) => Promise<void>; device: Device };

const checks: Check[] = [];

/** NOTE: the id the server gave each made-up file, by the file's name. It is filled before the first check runs. */
export const ids = new Map<string, string>();

/** NOTE: adds a check to the run. Checks run one at a time, in the order they were added. */
export function check(name: string, run: (page: Page) => Promise<void>, device: Device = {}): void {
  checks.push({ name, run, device });
}

/** NOTE: a window a check runs in, and the errors its page reported. */
type CheckWindow = { page: Page; problems: () => Promise<string[]>; close: () => Promise<void> };
type Runner = { version: string; open: (device: Device) => Promise<CheckWindow>; close: () => Promise<void> };

async function playwrightRunner(): Promise<Runner> {
  const browserType = BROWSERS[BROWSER];
  assert.ok(browserType, `PAGEMARK_BROWSER is chromium, firefox, webkit or safari, not ${BROWSER}`);
  const browser = await browserType.launch(BROWSER === "chromium" ? { channel: "chromium" } : {});
  return {
    version: browser.version(),
    async open({ selectsByDragging: _, ...device }) {
      const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 2, ...device });
      const page = await context.newPage();
      const problems: string[] = [];
      page.on("pageerror", (error) => problems.push(String(error)));
      page.on("console", (message) => {
        if (message.type() === "error" && !message.text().includes("favicon")) problems.push(message.text());
      });
      return { page, problems: async () => problems, close: () => context.close() };
    },
    close: () => browser.close(),
  };
}

async function safariRunner(): Promise<Runner> {
  const safari = await startSafari(BLANK, VIEWPORT);
  return {
    version: safari.version,
    async open() {
      const page = await safari.open();
      return { page: page as unknown as Page, problems: () => page.problems(), close: () => page.close() };
    },
    close: () => safari.close(),
  };
}

/** NOTE: why a check cannot run in this browser, or null when it can. */
function cannotRun({ device }: Check): string | null {
  if (device.hasTouch && BROWSER !== "chromium") return "the checks send touches through Chromium's own protocol";
  if (device.reducedMotion && BROWSER === "safari") return "Safari's driver cannot ask for less motion";
  if (device.selectsByDragging && BROWSER === "safari") return "Safari's driver cannot select text by dragging";
  return null;
}

type Outcome = "passed" | "failed" | "skipped";

/** NOTE: each check has a window of its own, and fails if its page reported an error, whatever else it asserted. */
async function outcomeOf(runner: Runner, check: Check): Promise<Outcome> {
  const reason = cannotRun(check);
  if (reason) {
    console.log(`– ${check.name}\n    not in ${BROWSER}: ${reason}`);
    return "skipped";
  }
  let opened: CheckWindow | undefined;
  try {
    opened = await runner.open(check.device);
    await check.run(opened.page);
    assert.deepEqual((await opened.problems()).filter((text) => !text.includes("404")), [], "the page reported no errors");
    console.log(`✔ ${check.name}`);
    return "passed";
  } catch (error) {
    if (error instanceof NotInSafari) {
      console.log(`– ${check.name}\n    not in safari: ${error.message}`);
      return "skipped";
    }
    console.log(`✖ ${check.name}\n    ${error instanceof Error ? error.message.split("\n").slice(0, 6).join("\n    ") : String(error)}`);
    return "failed";
  } finally {
    await opened?.close();
  }
}

/** NOTE: runs the checks whose names hold `only`, or every check when it is left out, and gives how many failed. */
export async function runChecks(only?: string): Promise<number> {
  for (const [name, id] of await ensureFixtures()) ids.set(name, id);
  const runner = BROWSER === "safari" ? await safariRunner() : await playwrightRunner();
  console.log(`in ${BROWSER} ${runner.version}\n`);
  const counts: Record<Outcome, number> = { passed: 0, failed: 0, skipped: 0 };
  for (const each of checks) {
    if (only && !each.name.includes(only)) continue;
    counts[await outcomeOf(runner, each)] += 1;
  }
  await runner.close();
  const skipped = counts.skipped > 0 ? `, ${counts.skipped} skipped in ${BROWSER}` : "";
  console.log(counts.failed === 0 ? `\nall browser checks passed${skipped}` : `\n${counts.failed} browser check(s) failed${skipped}`);
  return counts.failed;
}

export async function open(page: Page, name: string, draw = "server"): Promise<string> {
  const id = ids.get(name);
  assert.ok(id, `${name} is uploaded`);
  await page.goto(`${DEMO}/?draw=${draw}#${id}`);
  await page.waitForSelector(".pm-page .pm-image[data-scale]", { timeout: 30_000 });
  return id;
}

const OWN_PAGE = (index: number) => `.pm-page[data-page="${index}"]`;
/** NOTE: a page of the demo's frame that is not pagemark's, which sets no attribute pagemark knows. */
export const FRAME_PAGE = (index: number) => `.frame-page:nth-child(${index + 1})`;

/** NOTE: where a place on a page is on the screen, from the page element's box and the page's own size. */
export type PlaceOf = (bounds: Box, size: { width: number; height: number }, place: Box) => Box;

const UPRIGHT: PlaceOf = (bounds, size, place) => placeOnScreen(bounds, size.width, place);

/** NOTE: where a place on a page is on the screen while the pages are shown turned. */
export const placeTurned =
  (rotation: ViewerRotation): PlaceOf =>
  (bounds, size, place) => {
    const turned = turnedBox(size, rotation, place);
    const zoom = bounds.width / turnedSize(size, rotation).width;
    return { x: bounds.x + turned.x * zoom, y: bounds.y + turned.y * zoom, width: turned.width * zoom, height: turned.height * zoom };
  };

export async function assertMarkOnWords(page: Page, id: string, quote: string, pageSelector = OWN_PAGE, placeOf = UPRIGHT): Promise<void> {
  const read = await reading(id);
  const [match] = findQuote(read.pages, quote);
  const rect = match?.rects[0];
  const first = read.pages[match?.page ?? 0];
  assert.ok(match && rect && first, `"${quote}" is in the reading`);
  const [bounds, drawn] = await boxesOf(page, [pageSelector(match.page), '[data-mark-id="match-0"]']);
  assert.ok(bounds && drawn);
  const wanted = placeOf(bounds, first, rect);
  for (const [label, a, b] of [["left", drawn.x, wanted.x], ["top", drawn.y, wanted.y], ["right", drawn.x + drawn.width, wanted.x + wanted.width], ["bottom", drawn.y + drawn.height, wanted.y + wanted.height]] as const) {
    assert.ok(Math.abs(a - b) <= 4, `the mark's ${label} edge is ${Math.round(a)}, the words' is ${Math.round(b)}`);
  }
}


/** NOTE: what a copy puts on the clipboard, read from the copy itself so no clipboard permission is needed. */
export async function copiedText(page: Page, by?: () => Promise<void>): Promise<string> {
  await page.evaluate(() => {
    const held = window as unknown as { pagemarkCopied?: string };
    held.pagemarkCopied = undefined;
    document.addEventListener("copy", (event) => (held.pagemarkCopied = event.clipboardData?.getData("text/plain") ?? ""), { once: true });
  });
  const read = () => page.evaluate(() => (window as unknown as { pagemarkCopied?: string }).pagemarkCopied);
  if (by) {
    await by();
  } else {
    await page.keyboard.press("ControlOrMeta+KeyC");
    if ((await read()) === undefined) await page.evaluate(() => document.execCommand("copy"));
  }
  const copied = await read();
  assert.ok(copied !== undefined, "a copy was made");
  return copied;
}

export const selectedText = (page: Page) => page.evaluate(() => String(document.getSelection()));

export const VIEWER_SOURCE = `/@fs${path.resolve(import.meta.dirname, "../../packages/viewer/src/index.ts")}`;
export const DOCUMENT_SOURCE = `/@fs${path.resolve(import.meta.dirname, "../../packages/document/src/index.ts")}`;
export const BEHAVIOURS_SOURCE = `/@fs${path.resolve(import.meta.dirname, "../../packages/behaviours/src/index.ts")}`;
/** NOTE: as text, so the page loads none of the demo server's live reloading, which a page it did not serve may not reach. */
export const VIEWER_STYLES = `/@fs${path.resolve(import.meta.dirname, "../../packages/viewer/src/viewer.css")}?inline`;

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
  const id = ids.get(name);
  assert.ok(id, `${name} is uploaded`);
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
