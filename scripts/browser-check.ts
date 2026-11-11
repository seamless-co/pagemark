import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { type Browser, type CDPSession, chromium, type Locator, type Page } from "playwright";

import { type Box, findQuote, lineText, type Reading, wordRangeText } from "../packages/core/src/index.ts";
import { settledSharpness } from "./sharpness.ts";

/**
 * NOTE: asserts what the demo does in a real browser, against the running server and demo (`pnpm dev`). It is the
 * regression gate for the viewer and the demo: run it before and after changing either.
 */
const DEMO = process.env.PAGEMARK_DEMO ?? "http://localhost:5183";
const API = process.env.PAGEMARK_API ?? "http://localhost:8787";
const FIXTURES = path.resolve(import.meta.dirname, "../fixtures/out");

type Summary = { id: string; name: string; status: string };

async function documents(): Promise<Summary[]> {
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

async function reading(id: string): Promise<Reading> {
  return (await (await fetch(`${API}/api/documents/${id}/reading`)).json()) as Reading;
}

const squash = (text: string) => text.replace(/\s+/g, " ").trim();

async function boxOf(locator: Locator): Promise<Box> {
  const bounds = await locator.boundingBox();
  assert.ok(bounds, "the element is on screen");
  return bounds;
}

/** NOTE: read in one step, so a scroll or a zoom that is still settling cannot move one element between two readings. */
async function boxesOf(page: Page, selectors: ReadonlyArray<string>): Promise<Box[]> {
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

function placeOnScreen(bounds: Box, pageWidth: number, place: Box): Box {
  const zoom = bounds.width / pageWidth;
  return { x: bounds.x + place.x * zoom, y: bounds.y + place.y * zoom, width: place.width * zoom, height: place.height * zoom };
}

/** NOTE: where a place on a page should be on screen, from the page element's own box. */
async function onScreen(page: Page, pageIndex: number, pageWidth: number, place: Box): Promise<Box> {
  return placeOnScreen(await boxOf(page.locator(`.pm-page[data-page="${pageIndex}"]`)), pageWidth, place);
}

/** NOTE: whether something drawn in a viewer is inside that viewer's own pane, of which a comparison has two. */
async function isInPane(_page: Page, locator: Locator): Promise<boolean> {
  const pane = await boxOf(locator.locator("xpath=ancestor::*[contains(concat(' ', normalize-space(@class), ' '), ' pm-scroll ')]").first());
  const box = await boxOf(locator);
  return box.x < pane.x + pane.width && box.x + box.width > pane.x && box.y < pane.y + pane.height && box.y + box.height > pane.y;
}

async function panel(page: Page, heading: string): Promise<string> {
  return squash(await page.locator(".panel section", { has: page.locator("h2", { hasText: heading }) }).innerText());
}

/** NOTE: a panel's text once it holds `words`, or what it holds after a wait when it never does. A panel that follows the browser's selection changes a moment after the selection does. */
async function panelWith(page: Page, heading: string, words: string): Promise<string> {
  const section = page.locator(".panel section", { has: page.locator("h2", { hasText: heading }) });
  await section.filter({ hasText: words }).waitFor({ timeout: 3000 }).catch(() => undefined);
  return panel(page, heading);
}

async function waitForCount(page: Page, wanted: string): Promise<void> {
  await page.waitForFunction((text) => document.querySelector(".count")?.textContent?.trim() === text, wanted, { timeout: 15_000 });
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 5 });
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(300);
}

const failures: string[] = [];
let browser: Browser;
let ids: Map<string, string>;

/** NOTE: `node scripts/browser-check.ts <words>` runs only the checks whose names hold those words. */
const ONLY = process.argv[2];

async function check(name: string, run: (page: Page) => Promise<void>, device: { hasTouch?: boolean } = {}): Promise<void> {
  if (ONLY && !name.includes(ONLY)) return;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, ...device });
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().includes("favicon")) problems.push(message.text());
  });
  try {
    await run(page);
    assert.deepEqual(problems.filter((text) => !text.includes("404")), [], "the page reported no errors");
    console.log(`✔ ${name}`);
  } catch (error) {
    failures.push(name);
    console.log(`✖ ${name}\n    ${error instanceof Error ? error.message.split("\n").slice(0, 6).join("\n    ") : String(error)}`);
  } finally {
    await context.close();
  }
}

async function open(page: Page, name: string, draw = "server"): Promise<string> {
  const id = ids.get(name);
  assert.ok(id, `${name} is uploaded`);
  await page.goto(`${DEMO}/?draw=${draw}#${id}`);
  await page.waitForSelector(".pm-page .pm-image[data-scale]", { timeout: 30_000 });
  return id;
}

const OWN_PAGE = (index: number) => `.pm-page[data-page="${index}"]`;
/** NOTE: a page of the demo's frame that is not pagemark's, which sets no attribute pagemark knows. */
const FRAME_PAGE = (index: number) => `.frame-page:nth-child(${index + 1})`;

async function assertMarkOnWords(page: Page, id: string, quote: string, pageSelector = OWN_PAGE): Promise<void> {
  const read = await reading(id);
  const [match] = findQuote(read.pages, quote);
  const rect = match?.rects[0];
  const first = read.pages[match?.page ?? 0];
  assert.ok(match && rect && first, `"${quote}" is in the reading`);
  const [bounds, drawn] = await boxesOf(page, [pageSelector(match.page), '[data-mark-id="match-0"]']);
  assert.ok(bounds && drawn);
  const wanted = placeOnScreen(bounds, first.width, rect);
  for (const [label, a, b] of [["left", drawn.x, wanted.x], ["top", drawn.y, wanted.y], ["right", drawn.x + drawn.width, wanted.x + wanted.width], ["bottom", drawn.y + drawn.height, wanted.y + wanted.height]] as const) {
    assert.ok(Math.abs(a - b) <= 4, `the mark's ${label} edge is ${Math.round(a)}, the words' is ${Math.round(b)}`);
  }
}

ids = await ensureFixtures();
browser = await chromium.launch({ channel: "chromium" });

await check("a document opens, and nothing spills past the window", async (page) => {
  const id = await open(page, "agreement-digital.pdf");
  assert.equal(await page.locator(".pm-page").count(), 4);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "no sideways scroll");
  const first = (await reading(id)).pages[0];
  assert.ok(first);
  const fitted = `${Math.round(((await boxOf(page.locator('.pm-page[data-page="0"]'))).width / first.width) * 100)}%`;
  await page.waitForFunction((wanted) => document.querySelector(".readout.zoom")?.textContent?.trim() === wanted, fitted, { timeout: 10_000 });
  assert.match(squash(await page.locator(".readout").first().innerText()), /Page 1 of 4/);
  await page.waitForSelector(".thumbs img[src]", { state: "attached", timeout: 15_000 });
});

await check("search marks every place, steps through them and brings each into view", async (page) => {
  const id = await open(page, "agreement-digital.pdf");
  await page.fill('input[type="search"]', "hourly rate");
  await waitForCount(page, "1 of 3");
  assert.equal(await page.locator('[data-mark-id^="match-"]').count(), 3);
  await assertMarkOnWords(page, id, "hourly rate");
  await page.press('input[type="search"]', "Enter");
  await waitForCount(page, "2 of 3");
  await page.waitForTimeout(900);
  assert.match(squash(await page.locator(".readout").first().innerText()), /Page 2 of 4/);
  assert.ok(await isInPane(page, page.locator(".pm-mark-focused").first()), "the focused mark is in view");
});

await check("zooming keeps the place, sharpens the picture and keeps the mark on its words", async (page) => {
  const id = await open(page, "agreement-digital.pdf");
  await page.fill('input[type="search"]', "hourly rate");
  await waitForCount(page, "1 of 3");
  await page.waitForTimeout(900);
  const before = Number(await page.locator('.pm-page[data-page="0"] .pm-image').getAttribute("data-scale"));
  const zoomBefore = squash(await page.locator(".readout.zoom").innerText());
  await page.click('button[aria-label="Zoom in"]');
  await page.click('button[aria-label="Zoom in"]');
  await page.waitForFunction((least) => Number(document.querySelector('.pm-page[data-page="0"] .pm-image')?.getAttribute("data-scale")) > least, before, { timeout: 15_000 });
  assert.notEqual(squash(await page.locator(".readout.zoom").innerText()), zoomBefore);
  assert.ok(await isInPane(page, page.locator(".pm-mark-focused").first()), "the focused mark stayed in view");
  await assertMarkOnWords(page, id, "hourly rate");
  await page.click("text=Fit width");
  await page.waitForTimeout(300);
  assert.equal(squash(await page.locator(".readout.zoom").innerText()), zoomBefore);
});

await check("a window made wider sharpens the page it fits, though nothing scrolled and no page came or went", async (page) => {
  await page.setViewportSize({ width: 820, height: 700 });
  await open(page, "invoice-digital.pdf");
  await page.waitForTimeout(1200);
  const before = Number(await page.locator('.pm-page[data-page="0"] .pm-image').getAttribute("data-scale"));
  const widthBefore = (await boxOf(page.locator('.pm-page[data-page="0"]'))).width;
  await page.setViewportSize({ width: 1900, height: 1000 });
  await page.waitForFunction(
    (least) => Number(document.querySelector('.pm-page[data-page="0"] .pm-image')?.getAttribute("data-scale")) > least || document.querySelector(".pm-tile") !== null,
    before,
    { timeout: 15_000 },
  );
  assert.ok((await boxOf(page.locator('.pm-page[data-page="0"]'))).width > widthBefore * 1.5, "the page grew to fit the wider window");
});

await check("hovering a line of a scanned page shows what OCR read there", async (page) => {
  const id = await open(page, "agreement-scan.pdf");
  const read = await reading(id);
  const first = read.pages[0];
  const line = first?.lines[4];
  assert.ok(first && line);
  await page.waitForTimeout(600);
  const at = await onScreen(page, 0, first.width, line.box);
  await page.mouse.move(at.x + at.width / 3, at.y + at.height / 2);
  await page.waitForTimeout(400);
  const shown = await panel(page, "Under the pointer");
  assert.ok(shown.includes(squash(lineText(first, 4))), `the panel shows the line: ${shown}`);
  assert.match(shown, /OCR \(no text layer\)/);
  assert.equal(await page.locator(".pm-mark-hover").count(), 1);
});

await check("words a reader cannot see are listed, marked where they sit, and brought into view", async (page) => {
  await open(page, "resume-hidden.pdf");
  await page.waitForSelector(".runs li button");
  assert.equal(await page.locator(".runs li button").count(), 6);
  const listed = await panel(page, "Hidden words");
  assert.match(listed, /19 words a reader cannot see/);
  assert.match(listed, /kubernetes rust golang leadership/);
  assert.match(listed, /too small to read/);
  assert.equal(await page.locator(".pm-mark-hidden").count(), 6);
  assert.equal(await page.locator(".pm-mark-focused").count(), 0, "nothing is in focus until one is asked for");
  await page.click(".runs li:nth-child(4) button");
  await page.waitForTimeout(700);
  const focused = page.locator(".pm-mark-hidden.pm-mark-focused");
  assert.equal(await focused.count(), 1);
  assert.ok(await isInPane(page, focused.first()), "the hidden words asked for are in view");
});

await check("a scan that carries an earlier OCR's words says so under the pointer", async (page) => {
  const id = await open(page, "agreement-scan-layer.pdf");
  const read = await reading(id);
  const first = read.pages[0];
  const line = first?.lines[4];
  assert.ok(first && line);
  assert.equal(first.source, "layer");
  await page.waitForTimeout(600);
  const at = await onScreen(page, 0, first.width, line.box);
  await page.mouse.move(at.x + at.width / 3, at.y + at.height / 2);
  await page.waitForTimeout(400);
  assert.match(await panel(page, "Under the pointer"), /Text layer \(written by an earlier OCR\)/);
  assert.equal(await page.locator(".runs li button").count(), 0, "and none of its words are hidden");
});

await check("a quote that runs over a page break is one match, marked on both pages", async (page) => {
  await open(page, "report-page-breaks.pdf");
  await page.fill('input[type="search"]', "recurring contracts grew by eleven percent over the previous quarter");
  await waitForCount(page, "1 of 1");
  assert.ok((await page.locator('.pm-page[data-page="0"] [data-mark-id="match-0"]').count()) >= 1, "its first part is on the first page");
  assert.ok((await page.locator('.pm-page[data-page="1"] [data-mark-id="match-0-next"]').count()) >= 1, "and the rest on the second");
  assert.equal(await page.locator('[data-mark-id^="match-1"]').count(), 0, "and it is one match, not two");
  const lit = (id: string) => page.locator(`[data-mark-id="${id}"]`).evaluateAll((nodes) => nodes.length > 0 && nodes.every((node) => node.classList.contains("pm-mark-focused")));
  assert.deepEqual([await lit("match-0"), await lit("match-0-next")], [true, true], "in focus, the match is lit on both pages");
  const [foot, first] = await boxesOf(page, ['.pm-page[data-page="0"]', '.pm-page[data-page="0"] [data-mark-id="match-0"]']);
  assert.ok(foot && first && first.y + first.height < foot.y + foot.height * 0.5, "the first part is in the page's text, not at its foot");
});

const touchSessions = new WeakMap<Page, Promise<CDPSession>>();

/**
 * NOTE: fingers on the screen, sent the way a touch screen sends them; each entry of `fingers` is one finger's place.
 * CONSTRAINT: a gesture has to stay on one session from its first touch to its last.
 */
async function touch(page: Page, type: "touchStart" | "touchMove" | "touchEnd", fingers: ReadonlyArray<{ x: number; y: number }>): Promise<void> {
  const session = touchSessions.get(page) ?? page.context().newCDPSession(page);
  touchSessions.set(page, session);
  await (await session).send("Input.dispatchTouchEvent", { type, touchPoints: fingers.map((finger, id) => ({ x: Math.round(finger.x), y: Math.round(finger.y), id })) });
}

async function scrollTop(page: Page): Promise<number> {
  return page.evaluate(() => document.querySelector(".pm-scroll")?.scrollTop ?? 0);
}

await check(
  "on a touch screen, a tap shows what was read there and presses the mark under it",
  async (page) => {
    const id = await open(page, "agreement-scan.pdf");
    const read = await reading(id);
    const first = read.pages[0];
    const line = first?.lines[4];
    assert.ok(first && line);
    await page.waitForTimeout(600);
    const at = await onScreen(page, 0, first.width, line.box);
    await page.touchscreen.tap(at.x + at.width / 3, at.y + at.height / 2);
    await page.waitForTimeout(400);
    assert.ok((await panel(page, "Under the pointer")).includes(squash(lineText(first, 4))), "the tapped line is read back");
    assert.equal(await page.locator(".pm-mark-hover").count(), 1);

    await page.fill(".panel textarea", "twelve months");
    await page.hover(".quotes li:nth-child(1) button");
    await page.waitForTimeout(900);
    const second = await boxOf(page.locator('[data-mark-id="quote-0-1"]').first());
    await page.touchscreen.tap(second.x + second.width / 2, second.y + second.height / 2);
    await page.waitForTimeout(400);
    assert.match(squash(await page.locator(".quotes li:nth-child(1) button").innerText()), /2 of 4/, "tapping a quote's second place makes it the one in hand");
  },
  { hasTouch: true },
);

await check(
  "on a touch screen, two fingers zoom about the place between them and one finger scrolls without selecting",
  async (page) => {
    await open(page, "agreement-digital.pdf");
    await page.fill('input[type="search"]', "hourly rate");
    await waitForCount(page, "1 of 3");
    await page.waitForTimeout(900);
    const [before] = await boxesOf(page, ['[data-mark-id="match-0"]']);
    assert.ok(before);
    const centre = { x: before.x + before.width / 2, y: before.y + before.height / 2 };
    const zoomBefore = Number.parseInt(squash(await page.locator(".readout.zoom").innerText()), 10);

    const spread = (by: number) => [
      { x: centre.x - 40 - by, y: centre.y },
      { x: centre.x + 40 + by, y: centre.y },
    ];
    await touch(page, "touchStart", spread(0));
    for (let step = 1; step <= 8; step += 1) await touch(page, "touchMove", spread(step * 5));
    await touch(page, "touchEnd", []);
    await page.waitForTimeout(600);
    const zoomAfter = Number.parseInt(squash(await page.locator(".readout.zoom").innerText()), 10);
    assert.ok(zoomAfter > zoomBefore * 1.7 && zoomAfter < zoomBefore * 2.3, `fingers twice as far apart double the zoom: ${zoomBefore}% to ${zoomAfter}%`);
    const [after] = await boxesOf(page, ['[data-mark-id="match-0"]']);
    assert.ok(after);
    const moved = Math.hypot(after.x + after.width / 2 - centre.x, after.y + after.height / 2 - centre.y);
    assert.ok(moved <= 12, `the words between the fingers stayed between them: moved ${Math.round(moved)} px`);

    const top = await scrollTop(page);
    await touch(page, "touchStart", [{ x: 700, y: 650 }]);
    for (let step = 1; step <= 10; step += 1) await touch(page, "touchMove", [{ x: 700, y: 650 - step * 30 }]);
    await touch(page, "touchEnd", []);
    await page.waitForTimeout(500);
    assert.ok((await scrollTop(page)) > top + 150, "one finger moved the pages");
    assert.equal(await page.locator(".pm-mark-selection").count(), 0, "and selected nothing");
    assert.equal(Number.parseInt(squash(await page.locator(".readout.zoom").innerText()), 10), zoomAfter, "nor zoomed");
  },
  { hasTouch: true },
);

await check("with no server at all, a chosen PDF is drawn, read, searched and marked in this browser", async (page) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    const address = new URL(request.url());
    if (address.pathname.startsWith("/api/")) asked.push(address.pathname);
  });
  await page.goto(`${DEMO}/local.html`);
  await page.setInputFiles('input[type="file"]', path.join(FIXTURES, "resume-hidden.pdf"));
  await page.waitForSelector(".pm-page .pm-image[data-scale]", { timeout: 30_000 });
  await page.waitForSelector(".runs li button");
  assert.equal(await page.locator(".runs li button").count(), 6);
  assert.match(await panel(page, "Hidden words"), /19 words a reader cannot see/);
  assert.equal(await page.locator(".pm-mark-hidden").count(), 6);

  await page.fill('input[type="search"]', "contract tests");
  await waitForCount(page, "1 of 1");
  const id = ids.get("resume-hidden.pdf");
  assert.ok(id);
  await assertMarkOnWords(page, id, "contract tests");
  assert.deepEqual(asked, [], "the page asked the server for nothing");
});

await check("with no server, a scan says it could not be read instead of showing nothing to find", async (page) => {
  await page.goto(`${DEMO}/local.html`);
  await page.setInputFiles('input[type="file"]', path.join(FIXTURES, "agreement-scan.pdf"));
  await page.waitForSelector(".pm-page .pm-image[data-scale]", { timeout: 30_000 });
  await page.waitForSelector(".unread");
  assert.match(await panel(page, "Not read"), /4 of 4 pages could not be read here \(no text layer\)/);
  await page.fill('input[type="search"]', "hourly rate");
  await waitForCount(page, "Not found");
});

await check("with no server, a file that cannot be opened says why and leaves no engine running", async (page) => {
  await page.goto(`${DEMO}/local.html`);
  await page.setInputFiles('input[type="file"]', { name: "not-a-pdf.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7 and then nothing a PDF has") });
  await page.waitForSelector(".error", { timeout: 30_000 });
  assert.match(squash(await page.locator(".error").innerText()), /could not open/i);
  await page.waitForTimeout(300);
  assert.equal(page.workers().length, 0, "the thread the engine was started in is gone");

  await page.setInputFiles('input[type="file"]', path.join(FIXTURES, "agreement-digital.pdf"));
  await page.waitForSelector(".pm-page .pm-image[data-scale]", { timeout: 30_000 });
  assert.equal(page.workers().length, 1, "a file that opens keeps its engine");
});

await check("with no server, a quote over a page break and a scan's earlier OCR are handled as on the server", async (page) => {
  await page.goto(`${DEMO}/local.html`);
  await page.setInputFiles('input[type="file"]', path.join(FIXTURES, "letter-page-breaks.pdf"));
  await page.waitForSelector(".pm-page .pm-image[data-scale]", { timeout: 30_000 });
  await page.fill('input[type="search"]', "should continue through the winter season");
  await waitForCount(page, "1 of 1");
  assert.ok((await page.locator('.pm-page[data-page="1"] [data-mark-id="match-0-next"]').count()) >= 1);

  await page.setInputFiles('input[type="file"]', path.join(FIXTURES, "agreement-scan-layer.pdf"));
  await page.waitForFunction(() => document.querySelectorAll(".pm-page").length === 4, undefined, { timeout: 30_000 });
  await page.fill('input[type="search"]', "twelve months");
  await waitForCount(page, "1 of 4");
  assert.equal(await page.locator(".runs li button").count(), 0, "the earlier OCR's words are not taken for hidden");
  assert.equal(await page.locator(".unread").count(), 0);
});

await check("pasted quotes are counted, and a missing one says so", async (page) => {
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

await check("a caller's note and pins sit at their marks and follow a zoom", async (page) => {
  await open(page, "agreement-scan.pdf");
  await page.waitForTimeout(600);
  await page.fill(".panel textarea", "twelve months");
  await page.hover(".quotes li:nth-child(1) button");
  await page.waitForTimeout(900);
  const mark = await boxOf(page.locator(".pm-mark-quote").first());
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

await check("dragging a box reads the words inside it", async (page) => {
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

/** NOTE: what a copy puts on the clipboard, read from the copy itself so no clipboard permission is needed. */
async function copiedText(page: Page, by?: () => Promise<void>): Promise<string> {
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

const selectedText = (page: Page) => page.evaluate(() => String(document.getSelection()));

/** NOTE: the element holding one word of a page's selectable text, named by its line and its place on that line. */
const wordNode = (pageIndex: number, line: number, word: number) => `.pm-page[data-page="${pageIndex}"] .pm-word[data-line="${line}"][data-word="${word}"]`;

await check("a reader selects text as on any web page, and copies exactly those words", async (page) => {
  const id = await open(page, "agreement-digital.pdf");
  const read = await reading(id);
  const first = read.pages[0];
  const startIndex = (first?.lines[1]?.firstWord ?? 0) + 3;
  const endIndex = (first?.lines[4]?.firstWord ?? 0) + 1;
  const start = first?.words[startIndex];
  const end = first?.words[endIndex];
  assert.ok(first && start && end);
  await page.waitForSelector(".pm-word");
  const a = await onScreen(page, 0, first.width, start.box);
  const b = await onScreen(page, 0, first.width, end.box);
  const along = first.words[startIndex + 3];
  assert.ok(along && along.line === start.line, "the fourth word on is on the same line");
  const c = await onScreen(page, 0, first.width, along.box);
  await drag(page, { x: a.x + 0.5, y: a.y + a.height / 2 }, { x: c.x + c.width - 0.5, y: c.y + c.height / 2 });
  assert.equal(squash(await selectedText(page)), squash(wordRangeText(first, startIndex, startIndex + 3)), "a drag along one line selects the words it passes");
  await drag(page, { x: a.x + 0.5, y: a.y + a.height / 2 }, { x: b.x + b.width - 0.5, y: b.y + b.height / 2 });
  const wanted = wordRangeText(first, startIndex, endIndex);
  assert.equal(squash(await selectedText(page)), squash(wanted), "the browser's own selection runs from the first word to the last");
  assert.equal(await copiedText(page), wanted, "the copy has the words, with a line break where the page has one");

  const margin = await boxOf(page.locator('.pm-page[data-page="0"]'));
  await page.mouse.click(margin.x + 12, margin.y + 12);
  assert.equal(await selectedText(page), "", "a press beside the text puts the selection down");

  await page.mouse.move(a.x + 0.5, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(margin.x + margin.width - 6, b.y + b.height / 2, { steps: 12 });
  const held = squash(await selectedText(page));
  await page.mouse.up();
  const upTo = squash(wordRangeText(first, startIndex, first.lines[4]?.lastWord ?? endIndex));
  assert.ok(held.length > 0 && upTo.startsWith(held), `dragged out into the margin, the selection stops at the words it passed: ${held.slice(-50)}`);
});

await check("the words a reader selects on a scan are shown beside the page, copied by its button, and put down by Escape", async (page) => {
  const id = await open(page, "agreement-scan.pdf");
  const read = await reading(id);
  const first = read.pages[0];
  const startIndex = first?.lines[3]?.firstWord ?? 0;
  const endIndex = (first?.lines[4]?.firstWord ?? 0) + 3;
  const start = first?.words[startIndex];
  const end = first?.words[endIndex];
  assert.ok(first && start && end);
  await page.waitForSelector(".pm-word");
  assert.ok((await panelWith(page, "Selection", "Select words on the page")).includes("Select words on the page"), "with nothing selected, the panel says how to select");
  const a = await onScreen(page, 0, first.width, start.box);
  const b = await onScreen(page, 0, first.width, end.box);
  await drag(page, { x: a.x + 1, y: a.y + a.height / 2 }, { x: b.x + b.width - 1, y: b.y + b.height / 2 });
  const wanted = wordRangeText(first, startIndex, endIndex);
  const shown = await panelWith(page, "Selection", squash(wanted));
  assert.ok(shown.includes(squash(wanted)), `the panel holds the words selected: ${shown}`);
  assert.ok(shown.includes("Page 1"), `the panel names the page: ${shown}`);
  assert.equal(await page.locator(".pm-mark-selection").count(), 0, "the selection is the browser's own, and the page marks nothing over it");

  const copied = await copiedText(page, () => page.click(".panel button:text-is('Copy text')"));
  assert.equal(copied, wanted, "the panel's button copies the words, with a line break where the page has one");
  assert.equal(squash(await selectedText(page)), squash(wanted), "the words stay selected after the button is pressed");
  assert.ok((await panelWith(page, "Selection", "Copied")).includes("Copied"), "the button says the words were copied");

  await page.keyboard.press("Escape");
  assert.equal(await selectedText(page), "", "Escape puts the selection down");
  assert.ok((await panelWith(page, "Selection", "Select words on the page")).includes("Select words on the page"), "and the panel is empty again");

  await page.evaluate(() => document.getSelection()?.selectAllChildren(document.querySelector(".panel h2") as Node));
  await page.waitForTimeout(200);
  assert.ok((await selectedText(page)).length > 0, "words beside the pages are selected");
  assert.ok((await panel(page, "Selection")).includes("Select words on the page"), "words selected beside the pages are not shown as the page's");
});

await check("the text a reader selects sits on its words at any zoom, over the tiles", async (page) => {
  const id = await open(page, "agreement-digital.pdf");
  const read = await reading(id);
  const first = read.pages[0];
  const line = first?.lines[2];
  const word = first?.words[(line?.firstWord ?? 0) + 2];
  const next = first?.words[(line?.firstWord ?? 0) + 4];
  assert.ok(first && line && word && next);
  const wanted = { x: word.box.x, y: line.box.y, width: word.box.width, height: line.box.height };
  const assertOnWord = async (when: string) => {
    const [bounds, drawn] = await boxesOf(page, ['.pm-page[data-page="0"]', wordNode(0, 2, 2)]);
    assert.ok(bounds && drawn);
    const place = placeOnScreen(bounds, first.width, wanted);
    for (const [label, a, b] of [["left", drawn.x, place.x], ["top", drawn.y, place.y], ["right", drawn.x + drawn.width, place.x + place.width], ["bottom", drawn.y + drawn.height, place.y + place.height]] as const) {
      assert.ok(Math.abs(a - b) <= 1, `${when}, the word's ${label} edge is ${a.toFixed(1)} and its text's is ${b.toFixed(1)}`);
    }
  };
  await page.waitForSelector(wordNode(0, 2, 2));
  await assertOnWord("fitted to the pane");
  for (let press = 0; press < 10; press += 1) await page.click('button[aria-label="Zoom in"]');
  await page.waitForSelector(".pm-tile", { timeout: 20_000 });
  await page.evaluate((selector) => document.querySelector(selector)?.scrollIntoView({ block: "center", inline: "center" }), wordNode(0, 2, 3));
  await page.waitForTimeout(500);
  await assertOnWord("zoomed all the way in");
  const order = await page.evaluate(() => [...(document.querySelector('.pm-page[data-page="0"]')?.children ?? [])].map((node) => node.className.split(" ")[0]));
  assert.ok(order.indexOf("pm-text") > order.indexOf("pm-tiles"), `the text lies over the tiles: ${order.join(", ")}`);
  const a = await boxOf(page.locator(wordNode(0, 2, 2)));
  const b = await boxOf(page.locator(wordNode(0, 2, 4)));
  const pane = await boxOf(page.locator(".pm-scroll"));
  assert.ok(a.x > pane.x && b.x + b.width < pane.x + pane.width, "the three words are inside the pane, so the drag stays on the page");
  await drag(page, { x: a.x + 1, y: a.y + a.height / 2 }, { x: b.x + b.width - 1, y: b.y + b.height / 2 });
  assert.equal(squash(await selectedText(page)), squash(wordRangeText(first, line.firstWord + 2, line.firstWord + 4)), "three words are selected while zoomed in");
});

await check("a selection over several pages copies the pages between, though they are no longer drawn", async (page) => {
  const id = await open(page, "agreement-long.pdf");
  const read = await reading(id);
  const [first, between, last] = [read.pages[0], read.pages[3], read.pages[6]];
  assert.ok(first && between && last);
  const longLine = (lines: Reading["pages"][number]["lines"]) => lines.findIndex((line) => line.lastWord - line.firstWord >= 5);
  const [startLine, endLine] = [longLine(first.lines), longLine(last.lines)];
  assert.ok(startLine >= 0 && endLine >= 0, "both pages have a line of six words");
  const startIndex = (first.lines[startLine]?.firstWord ?? 0) + 1;
  const endIndex = (last.lines[endLine]?.firstWord ?? 0) + 3;
  await page.waitForSelector(wordNode(0, startLine, 1));
  await page.click(wordNode(0, startLine, 1), { position: { x: 1, y: 2 } });
  await page.evaluate(() => document.querySelector('.pm-page[data-page="6"]')?.scrollIntoView({ block: "start" }));
  await page.waitForSelector(wordNode(6, endLine, 3), { timeout: 30_000 });
  const end = await boxOf(page.locator(wordNode(6, endLine, 3)));
  await page.keyboard.down("Shift");
  await page.mouse.click(end.x + end.width - 1, end.y + end.height / 2);
  await page.keyboard.up("Shift");
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.pm-page[data-page="3"] .pm-word').count(), 0, "a page between the two ends is not drawn");
  assert.ok((await page.locator('.pm-page[data-page="0"] .pm-word').count()) > 0, "the page the selection starts on keeps its words");
  const copied = await copiedText(page);
  assert.ok(copied.startsWith(wordRangeText(first, startIndex, startIndex + 3)), `the copy starts at the first word: ${copied.slice(0, 60)}`);
  assert.ok(copied.endsWith(wordRangeText(last, endIndex - 2, endIndex)), `the copy ends at the last word: ${copied.slice(-60)}`);
  assert.ok(copied.includes(between.text), "the copy holds every word of a page that is not drawn");
});

await check("where text can be selected, a press on a marked word still acts on its mark", async (page) => {
  const id = await open(page, "agreement-digital.pdf");
  await page.fill('input[type="search"]', "hourly rate");
  await waitForCount(page, "1 of 3");
  await page.waitForSelector(".pm-word");
  const read = await reading(id);
  const second = findQuote(read.pages, "hourly rate")[1];
  const rect = second?.rects[0];
  const on = read.pages[second?.page ?? 0];
  assert.ok(second && rect && on);
  await page.evaluate((index) => document.querySelector(`.pm-page[data-page="${index}"]`)?.scrollIntoView({ block: "center" }), second.page);
  await page.waitForSelector(`.pm-page[data-page="${second.page}"] .pm-word`);
  const place = await onScreen(page, second.page, on.width, rect);
  const under = await page.evaluate(([x, y]) => document.elementFromPoint(x ?? 0, y ?? 0)?.className ?? "", [place.x + 4, place.y + place.height / 2]);
  assert.equal(under, "pm-word", "the press lands on a word of the page's text");
  await page.mouse.click(place.x + 4, place.y + place.height / 2);
  await waitForCount(page, "2 of 3");
});

const linksOn = (page: Page, index: number) =>
  page.evaluate(
    (pageIndex) => [...document.querySelectorAll<HTMLAnchorElement>(`.pm-page[data-page="${pageIndex}"] .pm-link`)].map((link) => ({ href: link.getAttribute("href") ?? "", target: link.target, rel: link.rel, tabIndex: link.tabIndex })),
    index,
  );

await check("a PDF's own links are laid over its pages, lead where the file says, and leave out one no browser should follow", async (page) => {
  const id = await open(page, "handbook-links.pdf");
  const read = await reading(id);
  const first = read.pages[0];
  const terms = first?.links?.[0];
  assert.ok(first && terms);
  await page.waitForSelector(".pm-link");
  const links = await linksOn(page, 0);
  assert.deepEqual(links.map((link) => link.href), ["https://example.com/terms", "mailto:handbook@example.com", "#page-2"], "the file's fourth link would run a script, and is not there");
  assert.deepEqual([links[0]?.target, links[0]?.rel, links[0]?.tabIndex], ["_blank", "noopener noreferrer", 0], "an address opens in a new tab that cannot reach this one, and a keyboard reaches the link");

  const [bounds, drawn] = await boxesOf(page, ['.pm-page[data-page="0"]', '.pm-page[data-page="0"] .pm-link']);
  assert.ok(bounds && drawn);
  const wanted = placeOnScreen(bounds, first.width, terms.box);
  for (const [label, a, b] of [["left", drawn.x, wanted.x], ["top", drawn.y, wanted.y], ["right", drawn.x + drawn.width, wanted.x + wanted.width], ["bottom", drawn.y + drawn.height, wanted.y + wanted.height]] as const) {
    assert.ok(Math.abs(a - b) <= 1, `the link's ${label} edge is ${a.toFixed(1)}, the file's is ${b.toFixed(1)}`);
  }
  const words = findQuote(read.pages, "Read the terms of service")[0]?.rects[0];
  assert.ok(words && Math.abs(words.x - terms.box.x) < 2 && Math.abs(words.x + words.width - (terms.box.x + terms.box.width)) < 2, "the link lies over the words it was made for");

  await page.click('.pm-page[data-page="0"] .pm-link[href="#page-2"]');
  await page.waitForFunction(() => /Page 2 of 2/.test(document.querySelector(".readout")?.textContent ?? ""), undefined, { timeout: 10_000 });
  await page.click('.pm-page[data-page="1"] .pm-link[href="#page-1"]');
  await page.waitForFunction(() => /Page 1 of 2/.test(document.querySelector(".readout")?.textContent ?? ""), undefined, { timeout: 10_000 });
  assert.equal(new URL(page.url()).hash, `#${id}`, "going to a page left the address of the page alone");
});

await check("with no server, a chosen PDF's links are read and laid over its pages in this browser", async (page) => {
  await page.goto(`${DEMO}/local.html`);
  await page.setInputFiles('input[type="file"]', path.join(FIXTURES, "handbook-links.pdf"));
  await page.waitForSelector(".pm-link", { timeout: 30_000 });
  assert.deepEqual((await linksOn(page, 0)).map((link) => link.href), ["https://example.com/terms", "mailto:handbook@example.com", "#page-2"]);
});

await check("two versions are compared by paragraph, and a change says what it replaced", async (page) => {
  await open(page, "resume-after.pdf");
  await page.selectOption('select[aria-label="Compare with an earlier version"]', { label: "resume-before.pdf" });
  await page.waitForSelector(".pane:nth-child(2) .pm-page .pm-image[data-scale]");
  await page.waitForTimeout(600);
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

await check("a reworded sentence is one change, and a line that moved is lit where it was and where it is", async (page) => {
  await open(page, "profile-after.pdf");
  await page.selectOption('select[aria-label="Compare with an earlier version"]', { label: "profile-before.pdf" });
  await page.waitForSelector(".pane:nth-child(2) .pm-page .pm-image[data-scale]");
  await page.waitForTimeout(600);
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
    assert.ok(await isInPane(page, lit), `the line that moved is lit and in view in pane ${pane}`);
  }
  const [was, is] = await boxesOf(page, [".pane:nth-child(1) .pm-mark-moved.pm-mark-focused", ".pane:nth-child(2) .pm-mark-moved.pm-mark-focused"]);
  const [earlierPage, laterPage] = await boxesOf(page, ['.pane:nth-child(1) .pm-page[data-page="0"]', '.pane:nth-child(2) .pm-page[data-page="0"]']);
  assert.ok(was && is && earlierPage && laterPage);
  assert.ok(was.y - earlierPage.y < is.y - laterPage.y - 10, "it sits lower on the later page than on the earlier one");

  await page.click(".changes li:nth-child(6) button");
  await page.waitForTimeout(700);
  assert.ok((await page.locator(".pane:nth-child(1) .pm-mark-removed.pm-mark-focused").count()) === 1, "a list item that moved and changed is lit at the word that changed");
  assert.equal(await page.locator(".pane:nth-child(2) .pm-mark-added.pm-mark-focused").count(), 1);
});

await check("side by side, a zoom or a scroll in one pane is the same in the other, and each keeps its own place", async (page) => {
  await open(page, "profile-after.pdf");
  await page.selectOption('select[aria-label="Compare with an earlier version"]', { label: "profile-before.pdf" });
  await page.waitForSelector(".pane:nth-child(2) .pm-page .pm-image[data-scale]");
  await page.waitForTimeout(600);
  const widths = () => page.locator('.pane .pm-page[data-page="0"]').evaluateAll((pages) => pages.map((each) => each.getBoundingClientRect().width));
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
  for (const pane of [1, 2]) assert.ok(await isInPane(page, page.locator(`.pane:nth-child(${pane}) .pm-mark-moved.pm-mark-focused`).first()), `each pane went to its own place for the change: pane ${pane}`);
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

await check("pages drawn by this browser carry the same marks", async (page) => {
  const id = await open(page, "agreement-digital.pdf", "browser");
  assert.ok((await page.locator(".pm-page .pm-image[data-scale]").first().getAttribute("src"))?.startsWith("blob:"), "the picture was made here");
  await page.fill('input[type="search"]', "hourly rate");
  await waitForCount(page, "1 of 3");
  await assertMarkOnWords(page, id, "hourly rate");
});

await check("server first, then this browser: the first picture is the server's, later ones are local", async (page) => {
  await open(page, "agreement-digital.pdf", "auto");
  assert.ok(!(await page.locator(".pm-page .pm-image[data-scale]").first().getAttribute("src"))?.startsWith("blob:"), "the first picture came from the server");
  await page.waitForFunction(() => document.querySelector('select[aria-label="Who draws the pages"]')?.getAttribute("title") === "This browser is drawing the pages", undefined, { timeout: 30_000 });
  await page.click('button[aria-label="Zoom in"]');
  await page.click('button[aria-label="Zoom in"]');
  await page.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>(".pm-page .pm-image[data-scale]")].some((image) => image.src.startsWith("blob:")), undefined, { timeout: 15_000 });
});

await check("pages far from view give their pictures back, and get them again on return", async (page) => {
  await open(page, "agreement-long.pdf");
  await page.evaluate(() => {
    const scroll = document.querySelector(".pm-scroll");
    scroll?.scrollTo({ top: scroll.scrollHeight });
  });
  await page.waitForFunction(() => document.querySelector('.pm-page[data-page="119"] .pm-image[data-scale]') !== null, undefined, { timeout: 15_000 });
  await page.waitForTimeout(500);
  assert.ok((await page.locator(".pm-page .pm-image[data-scale]").count()) <= 8, "only pages near the end hold a picture");
  assert.equal(await page.locator('.pm-page[data-page="0"] .pm-image[data-scale]').count(), 0);
  await page.evaluate(() => document.querySelector(".pm-scroll")?.scrollTo({ top: 0 }));
  await page.waitForSelector('.pm-page[data-page="0"] .pm-image[data-scale]', { timeout: 15_000 });
});

/** NOTE: the most tiles a pane this size needs at once: those that cover it, and one more row and column for each side it may have kept. */
const MOST_TILES = 48;
/** NOTE: the largest whole page the viewer holds once tiles can be had, with room for rounding. */
const MOST_WHOLE_MEGAPIXELS = 6.1;
const QUIET_MS = 1200;

/**
 * NOTE: holds each tile to the page's whole picture underneath it: both are shrunk to a coarse grid and compared, at
 * the tile's own place and at the place of the tile beside it. A tile laid in the wrong place shows other words, so
 * it is no closer to its own place than to its neighbour's.
 */
async function tilesAgainstThePage(page: Page): Promise<Array<{ here: number; beside: number }>> {
  return page.evaluate(() => {
    const GRID = 32;
    const shrunk = (image: HTMLImageElement, from: { x: number; y: number; width: number; height: number }) => {
      const canvas = document.createElement("canvas");
      canvas.width = GRID;
      canvas.height = GRID;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("No canvas to compare pictures on.");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, GRID, GRID);
      context.imageSmoothingQuality = "high";
      context.drawImage(image, from.x, from.y, from.width, from.height, 0, 0, GRID, GRID);
      return context.getImageData(0, 0, GRID, GRID).data;
    };
    const apart = (first: Uint8ClampedArray, second: Uint8ClampedArray) => {
      let total = 0;
      for (let at = 0; at < first.length; at += 4) total += Math.abs((first[at] ?? 0) - (second[at] ?? 0));
      return total / (first.length / 4);
    };
    const results: Array<{ here: number; beside: number }> = [];
    for (const tile of document.querySelectorAll<HTMLImageElement>(".pm-tile")) {
      const whole = tile.closest(".pm-page")?.querySelector<HTMLImageElement>(".pm-image[data-scale]");
      if (!whole) continue;
      const pageBox = whole.getBoundingClientRect();
      const box = tile.getBoundingClientRect();
      const perPixel = whole.naturalWidth / pageBox.width;
      const place = { x: (box.left - pageBox.left) * perPixel, y: (box.top - pageBox.top) * perPixel, width: box.width * perPixel, height: box.height * perPixel };
      const neighbour = { ...place, x: place.x >= place.width ? place.x - place.width : place.x + place.width };
      const shown = shrunk(tile, { x: 0, y: 0, width: tile.naturalWidth, height: tile.naturalHeight });
      results.push({ here: apart(shown, shrunk(whole, place)), beside: apart(shown, shrunk(whole, neighbour)) });
    }
    return results;
  });
}

async function zoomAllTheWayIn(page: Page): Promise<void> {
  for (let press = 0; press < 10; press += 1) await page.click('button[aria-label="Zoom in"]');
  await page.waitForFunction(() => document.querySelectorAll(".pm-tile").length > 0, undefined, { timeout: 20_000 });
}

await check("zoomed all the way in, the page is as sharp as the screen, holds little, and its marks stay on their words", async (page) => {
  const id = await open(page, "agreement-digital.pdf");
  await page.fill('input[type="search"]', "hourly rate");
  await waitForCount(page, "1 of 3");
  await page.waitForTimeout(900);
  const asked: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).searchParams.has("width")) asked.push(request.url());
  });
  await zoomAllTheWayIn(page);
  /** NOTE: the buttons zoom about the middle of the pane, which carries the mark off to one side, so the search is stepped on and back to bring it into view again. */
  await page.press('input[type="search"]', "Enter");
  await waitForCount(page, "2 of 3");
  await page.press('input[type="search"]', "Shift+Enter");
  await waitForCount(page, "1 of 3");
  await page.waitForTimeout(900);
  const far = await settledSharpness(page, QUIET_MS);
  assert.equal(far.sharpShare, 1, "every part of the page on screen has the screen's own pixels");
  assert.ok(far.tiles > 0 && far.tiles <= MOST_TILES, `${far.tiles} tiles are held`);
  assert.ok(far.largestPictureMegapixels <= MOST_WHOLE_MEGAPIXELS, `the largest whole page held is ${far.largestPictureMegapixels} megapixels`);
  assert.ok(asked.length > 0 && asked.every((url) => url.includes("/image?scale=16&")), "the tiles came from the server, at the scale this zoom needs");
  const compared = await tilesAgainstThePage(page);
  const withWords = compared.filter(({ beside }) => beside > 4);
  assert.ok(withWords.length >= 3, `${withWords.length} of the tiles on screen have words to tell them apart by`);
  for (const { here, beside } of withWords) assert.ok(here * 2 < beside, `a tile shows what the page has at its place: ${here.toFixed(1)} apart there, ${beside.toFixed(1)} beside it`);
  assert.ok(await isInPane(page, page.locator(".pm-mark-focused").first()), "the focused mark is in view");
  await assertMarkOnWords(page, id, "hourly rate");
  assert.ok(
    await page.evaluate(() => {
      const mark = document.querySelector(".pm-mark-focused");
      const tiles = document.querySelector(".pm-tiles");
      return mark !== null && tiles !== null && Boolean(tiles.compareDocumentPosition(mark) & Node.DOCUMENT_POSITION_FOLLOWING);
    }),
    "marks are drawn over the tiles",
  );

  const held = new Set(await page.locator(".pm-tile").evaluateAll((tiles) => tiles.map((tile) => (tile as HTMLImageElement).src)));
  await page.evaluate(() => document.querySelector(".pm-scroll")?.scrollBy({ top: 3000, left: 900 }));
  await page.waitForTimeout(400);
  const moved = await settledSharpness(page, QUIET_MS);
  assert.equal(moved.sharpShare, 1, "and after moving across the page");
  assert.ok(moved.tiles <= MOST_TILES, `${moved.tiles} tiles are held after moving`);
  const now = await page.locator(".pm-tile").evaluateAll((tiles) => tiles.map((tile) => (tile as HTMLImageElement).src));
  assert.ok(now.filter((src) => held.has(src)).length < held.size / 2, "tiles left behind were given back");

  await page.click("text=Fit width");
  const fitted = await settledSharpness(page, QUIET_MS);
  assert.equal(fitted.tiles, 0, "a page that fits needs no tiles");
  assert.ok(fitted.sharpShare >= 0.95, "and is sharp from its whole picture");
});

await check("zoomed all the way in, a page drawn by this browser is as sharp, from tiles made here", async (page) => {
  await open(page, "agreement-digital.pdf", "browser");
  const asked: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).searchParams.has("width")) asked.push(request.url());
  });
  await zoomAllTheWayIn(page);
  const far = await settledSharpness(page, QUIET_MS);
  assert.equal(far.sharpShare, 1);
  assert.ok(far.tiles > 0 && far.tiles <= MOST_TILES, `${far.tiles} tiles are held`);
  assert.ok(far.largestPictureMegapixels <= MOST_WHOLE_MEGAPIXELS, `the largest whole page held is ${far.largestPictureMegapixels} megapixels`);
  assert.ok(await page.locator(".pm-tile").evaluateAll((tiles) => tiles.every((tile) => (tile as HTMLImageElement).src.startsWith("blob:"))), "every tile was made here");
  assert.deepEqual(asked, [], "the server was asked for no part of a page");
});

await check("with no server, turning the wheel far in keeps the page sharp", async (page) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    const address = new URL(request.url());
    if (address.pathname.startsWith("/api/")) asked.push(address.pathname);
  });
  await page.goto(`${DEMO}/local.html`);
  await page.setInputFiles('input[type="file"]', path.join(FIXTURES, "agreement-digital.pdf"));
  await page.waitForSelector(".pm-page .pm-image[data-scale]", { timeout: 30_000 });
  const pane = await boxOf(page.locator(".pm-scroll"));
  await page.mouse.move(pane.x + pane.width / 2, pane.y + pane.height / 2);
  await page.keyboard.down("Control");
  for (let turn = 0; turn < 8; turn += 1) {
    await page.mouse.wheel(0, -40);
    await page.waitForTimeout(40);
  }
  await page.keyboard.up("Control");
  await page.waitForFunction(() => document.querySelectorAll(".pm-tile").length > 0, undefined, { timeout: 20_000 });
  const far = await settledSharpness(page, QUIET_MS);
  assert.equal(far.sharpShare, 1);
  assert.ok(far.tiles <= MOST_TILES, `${far.tiles} tiles are held`);
  assert.deepEqual(asked, [], "the page asked the server for nothing");
});

async function openFrame(page: Page, name: string): Promise<string> {
  const id = ids.get(name);
  assert.ok(id, `${name} is uploaded`);
  await page.goto(`${DEMO}/frame.html?name=${encodeURIComponent(name)}`);
  await page.waitForSelector(".frame-page .pm-image[data-scale]", { timeout: 30_000 });
  return id;
}

await check("in a frame that is not pagemark's, its parts fill the pages, mark the words, and follow the frame's own zoom", async (page) => {
  const id = await openFrame(page, "agreement-digital.pdf");
  const read = await reading(id);
  const first = read.pages[0];
  assert.ok(first);
  assert.equal(await page.locator(".frame-page").count(), read.pages.length);
  assert.equal(await page.locator(".pm-viewer, .pm-scroll, .pm-column, .pm-page").count(), 0, "nothing of pagemark's own frame is on the page");

  await page.fill("#quote", "hourly rate");
  await page.waitForFunction(() => document.querySelector("#count")?.textContent === "1 of 3", undefined, { timeout: 15_000 });
  await page.waitForTimeout(900);
  await assertMarkOnWords(page, id, "hourly rate", FRAME_PAGE);
  const layers = await page.evaluate(() => [...(document.querySelector(".frame-page")?.children ?? [])].map((node) => node.className.split(" ")[0]));
  assert.deepEqual(layers.filter((name) => name !== "pm-tiles"), ["pm-image", "pm-text", "pm-marks"], "each part laid its own layer over the frame's page, in the parts' order");

  const labelOver = async () => {
    const [label, mark] = await boxesOf(page, [".frame-label", ".pm-mark-focused"]);
    assert.ok(label && mark);
    return { gap: mark.y - (label.y + label.height), apart: Math.abs(label.x + label.width / 2 - (mark.x + mark.width / 2)) };
  };
  const atFit = await labelOver();
  assert.ok(atFit.gap > 0 && atFit.gap < 14 && atFit.apart < 3, `the frame's own label sits just above the match in focus: ${JSON.stringify(atFit)}`);

  const widthBefore = (await boxOf(page.locator(FRAME_PAGE(0)))).width;
  for (let step = 0; step < 4; step += 1) await page.click("#zoom-in");
  await page.waitForSelector(".pm-tile", { timeout: 15_000 });
  await page.waitForTimeout(1500);
  const zoomed = await boxOf(page.locator(FRAME_PAGE(0)));
  assert.ok(zoomed.width > widthBefore * 2, "the frame zoomed its own pages");
  const told = Number(await page.locator(FRAME_PAGE(0)).evaluate((node) => (node as HTMLElement).style.getPropertyValue("--pm-zoom")));
  assert.ok(Math.abs(told - zoomed.width / first.width) < 0.01, `the view saw the zoom without being told: ${told} for ${zoomed.width / first.width}`);
  await assertMarkOnWords(page, id, "hourly rate", FRAME_PAGE);
  const sharpness = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLImageElement>(".pm-tile")].map((tile) => tile.naturalWidth / tile.getBoundingClientRect().width),
  );
  assert.ok(sharpness.length > 0 && Math.min(...sharpness) >= 2 * 0.85, `tiles keep the zoomed page as sharp as the screen: ${Math.min(...sharpness).toFixed(2)}`);
  const atZoom = await labelOver();
  assert.ok(atZoom.gap > 0 && atZoom.gap < 14 && atZoom.apart < 3, `the label followed the zoom: ${JSON.stringify(atZoom)}`);

  await page.press("#quote", "Enter");
  await page.waitForFunction(() => document.querySelector("#count")?.textContent === "2 of 3", undefined, { timeout: 15_000 });
  await page.waitForTimeout(1200);
  const [pane, focused] = await boxesOf(page, ["#pane", ".pm-mark-focused"]);
  assert.ok(pane && focused && focused.y > pane.y && focused.y + focused.height < pane.y + pane.height, "the next match was brought into the frame's pane");

  await page.click("#fit");
  await page.waitForTimeout(900);
  assert.ok(Math.abs((await boxOf(page.locator(FRAME_PAGE(0)))).width - widthBefore) < 1);
  await assertMarkOnWords(page, id, "hourly rate", FRAME_PAGE);
});

await check("in a frame of its own, a reader selects and copies text, follows a link to its page, and sees the line under the pointer", async (page) => {
  const id = await openFrame(page, "handbook-links.pdf");
  const read = await reading(id);
  const [first, second] = read.pages;
  const line = first?.lines[1];
  assert.ok(first && second && line);
  await page.waitForSelector(".pm-word");
  const from = first.words[line.firstWord];
  const to = first.words[line.lastWord];
  assert.ok(from && to);
  const bounds = await boxOf(page.locator(FRAME_PAGE(0)));
  const a = placeOnScreen(bounds, first.width, from.box);
  const b = placeOnScreen(bounds, first.width, to.box);
  await drag(page, { x: a.x + 0.5, y: a.y + a.height / 2 }, { x: b.x + b.width - 0.5, y: b.y + b.height / 2 });
  const wanted = wordRangeText(first, line.firstWord, line.lastWord);
  assert.equal(squash(await selectedText(page)), squash(wanted), "a drag along a line selects its words, in the browser's own selection");
  assert.equal(await copiedText(page), wanted);

  const hrefs = await page.locator(`${FRAME_PAGE(0)} .pm-link`).evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")));
  assert.deepEqual(hrefs, ["https://example.com/terms", "mailto:handbook@example.com", "#page-2"]);
  assert.equal(await page.locator("#page").textContent(), "1 / 2");
  await page.click(`${FRAME_PAGE(0)} .pm-link[href="#page-2"]`);
  await page.waitForFunction(() => document.querySelector("#page")?.textContent === "2 / 2", undefined, { timeout: 10_000 });

  await page.waitForTimeout(600);
  const word = second.words[0];
  assert.ok(word);
  const under = placeOnScreen(await boxOf(page.locator(FRAME_PAGE(1))), second.width, word.box);
  await page.mouse.move(under.x + under.width / 2, under.y + under.height / 2);
  await page.waitForFunction((text) => document.querySelector("#line")?.textContent === text, lineText(second, word.line), { timeout: 10_000 });
  assert.equal(await page.locator('[data-mark-id^="hover"]').count() > 0, true, "the line under the pointer is marked");

  const next = second.lines[word.line + 1];
  const below = next ? second.words[next.firstWord] : undefined;
  assert.ok(next && below, "the second page has a line under its first");
  const zoom = (await boxOf(page.locator(FRAME_PAGE(1)))).width / second.width;
  await page.mouse.wheel(0, (below.box.y + below.box.height / 2 - (word.box.y + word.box.height / 2)) * zoom);
  await page.waitForFunction((text) => document.querySelector("#line")?.textContent === text, lineText(second, word.line + 1), { timeout: 10_000 });
});

await check("let go of, the parts leave a frame's own elements as the frame made them", async (page) => {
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

await check("a caller without a browser can find quotes, read a box, get a marked page image, compare and fetch words by page", async () => {
  const scan = ids.get("agreement-scan.pdf");
  const found = (await (await fetch(`${API}/api/documents/${scan}/find`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ quotes: ["hourly rate", "not in this file"] }) })).json()) as Array<{ matches: Array<{ page: number; rects: Array<{ x: number; y: number; width: number; height: number }> }> }>;
  assert.deepEqual(found.map((entry) => entry.matches.length), [3, 0]);
  const place = found[0]?.matches[0];
  const rect = place?.rects[0];
  assert.ok(place && rect);
  const region = (await (await fetch(`${API}/api/documents/${scan}/pages/${place.page}/region?x=${rect.x - 1}&y=${rect.y - 1}&width=${rect.width + 2}&height=${rect.height + 2}`)).json()) as { text: string };
  assert.match(region.text, /hourly rate/i, "the box around a match reads the quote back");
  const marked = await fetch(`${API}/api/documents/${scan}/pages/${place.page}/marked?quote=${encodeURIComponent("hourly rate")}`);
  assert.equal(marked.headers.get("Content-Type"), "image/webp");
  assert.ok(Number(marked.headers.get("Pagemark-Marks")) >= 1, "the marked page image says how many marks it carries");
  assert.equal((await fetch(`${API}/api/documents/${scan}/pages/${place.page}/marked`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ marks: [{ rects: [] }] }) })).status, 400);
  const changes = (await (await fetch(`${API}/api/compare?before=${ids.get("resume-before.pdf")}&after=${ids.get("resume-after.pdf")}`)).json()) as unknown[];
  assert.equal(changes.length, 6);
  const outline = (await (await fetch(`${API}/api/documents/${scan}`)).json()) as Reading;
  assert.ok(outline.pages.length === 4 && outline.pages.every((entry) => entry.words.length === 0), "the outline carries sizes only");
  const words = (await (await fetch(`${API}/api/documents/${scan}/pages?from=1&count=2`)).json()) as Reading["pages"];
  assert.deepEqual(words.map((entry) => entry.index), [1, 2]);
  assert.ok(words.every((entry) => entry.words.length > 100));
});

await browser.close();
console.log(failures.length === 0 ? "\nall browser checks passed" : `\n${failures.length} browser check(s) failed`);
process.exit(failures.length === 0 ? 0 : 1);
