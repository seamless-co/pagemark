import type { Reading } from "../packages/core/src/index.ts";
import { chromium } from "playwright";

const [out = ".", documentId = ""] = process.argv.slice(2);
const reading = (await (await fetch(`http://localhost:8787/api/documents/${documentId}/reading`)).json()) as Reading;
const first = reading.pages[0];
if (!first) throw new Error("The document has no pages.");

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const problems: string[] = [];
page.on("console", (message) => {
  if (message.type() === "error") problems.push(message.text());
});
page.on("pageerror", (error) => problems.push(String(error)));

await page.goto(`http://localhost:5183/#${documentId}`);
await page.waitForSelector(".pm-page .pm-image[data-scale]");
await page.waitForTimeout(500);

const onScreen = async (x: number, y: number) => {
  const bounds = await page.locator('.pm-page[data-page="0"]').boundingBox();
  if (!bounds) throw new Error("The first page is not on screen.");
  const zoom = bounds.width / first.width;
  return { x: bounds.x + x * zoom, y: bounds.y + y * zoom };
};
const panel = async (heading: string) =>
  (await page.locator(".panel section", { has: page.locator("h2", { hasText: heading }) }).innerText()).replace(/\s+/g, " ");

const line = first.lines[4] ?? first.lines[0];
if (!line) throw new Error("The first page has no lines.");
const over = await onScreen(line.box.x + line.box.width / 3, line.box.y + line.box.height / 2);
await page.mouse.move(over.x, over.y);
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/11-hover.png` });
console.log("hover:", await panel("Under the pointer"));

await page.fill(".panel textarea", "twelve months\nmonthly retainer\nnot in this file");
await page.hover(".quotes li:nth-child(1) button");
await page.waitForTimeout(900);
await page.screenshot({ path: `${out}/12-quote.png` });
console.log("quotes:", await panel("Quotes"));

await page.click("text=Drag a box");
const top = first.lines[2] ?? line;
const bottom = first.lines[5] ?? line;
await page.evaluate(() => document.querySelector(".pm-scroll")?.scrollTo({ top: 0 }));
await page.waitForTimeout(500);
const from = await onScreen(top.box.x - 6, top.box.y - 4);
const to = await onScreen(bottom.box.x + bottom.box.width * 0.6, bottom.box.y + bottom.box.height + 4);
await page.mouse.move(from.x, from.y);
await page.mouse.down();
await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 5 });
await page.mouse.move(to.x, to.y, { steps: 5 });
await page.mouse.up();
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/13-box.png` });
console.log("box:", await panel("Box"));

await page.click("text=Select text");
const start = first.words[first.lines[3]?.firstWord ?? 0];
const end = first.words[(first.lines[4]?.firstWord ?? 0) + 3];
if (!start || !end) throw new Error("The first page has too few words.");
const a = await onScreen(start.box.x + 1, start.box.y + start.box.height / 2);
const b = await onScreen(end.box.x + end.box.width - 1, end.box.y + end.box.height / 2);
await page.mouse.move(a.x, a.y);
await page.mouse.down();
await page.mouse.move(b.x, b.y, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/14-selection.png` });
console.log("selection:", await panel("Selection"));

console.log("problems:", JSON.stringify(problems));
await browser.close();
