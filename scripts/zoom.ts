import { execFileSync } from "node:child_process";

import { chromium } from "playwright";

import { settledSharpness } from "./sharpness.ts";

/**
 * NOTE: measures what zooming all the way in costs and how sharp the page then is: the pictures and tiles held, the
 * memory the system charges the page's process, and how many of the screen's own pixels there are where the pane is.
 * Run it with `pnpm dev` up: `node scripts/zoom.ts <document name> [draw mode] [folder for screenshots]`.
 */
const DEMO = process.env.PAGEMARK_DEMO ?? "http://localhost:5183";
const API = process.env.PAGEMARK_API ?? "http://localhost:8787";
const DENSITY = Number(process.env.PAGEMARK_DENSITY ?? 2);
const [name = "agreement-digital.pdf", draw = "server", folder] = process.argv.slice(2);
const ZOOM_STOPS = [4, 9, 14];

const documents = (await (await fetch(`${API}/api/documents`)).json()) as Array<{ id: string; name: string }>;
const found = documents.find((entry) => entry.name === name);
if (!found) throw new Error(`No document named ${name}; run \`pnpm fixtures\` and upload it.`);
const outline = (await (await fetch(`${API}/api/documents/${found.id}`)).json()) as { pages: Array<{ width: number }> };
const widths = outline.pages.map((each) => each.width);

const browser = await chromium.launch({ channel: "chromium" });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: DENSITY });
const page = await context.newPage();
const session = await context.newCDPSession(page);

/** NOTE: the footprint macOS charges to the page's process, which leaves out memory already freed but not yet handed back. */
async function memoryMb(): Promise<number> {
  await session.send("HeapProfiler.collectGarbage");
  const system = await browser.newBrowserCDPSession();
  const { processInfo } = await system.send("SystemInfo.getProcessInfo");
  await system.detach();
  let most = 0;
  for (const entry of processInfo.filter((each) => each.type === "renderer")) {
    try {
      const summary = execFileSync("vmmap", ["-summary", String(entry.id)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
      const footprint = /Physical footprint:\s+([\d.]+)([KMG])/.exec(summary);
      if (footprint) most = Math.max(most, Number(footprint[1]) * (footprint[2] === "G" ? 1024 : footprint[2] === "K" ? 1 / 1024 : 1));
    } catch {
      most = Math.max(most, 0);
    }
  }
  return Math.round(most);
}

/** NOTE: screen pixels for each page unit, read off the first page's width on screen. */
function zoom(): Promise<number> {
  return page.evaluate((pageWidths) => {
    const first = document.querySelector<HTMLElement>(".pm-page");
    const units = pageWidths[Number(first?.dataset.page ?? 0)] ?? 0;
    return first && units ? Number((first.getBoundingClientRect().width / units).toFixed(2)) : 0;
  }, widths);
}

await page.goto(`${DEMO}/?draw=${draw}#${found.id}`);
await page.waitForSelector(".pm-page .pm-image[data-scale]");
const rows: Array<Record<string, unknown>> = [];
const record = async (step: string) => rows.push({ step, zoom: await zoom(), ...(await settledSharpness(page)), memoryMb: await memoryMb() });

await record("fit to width");
const zoomIn = page.getByRole("button", { name: "Zoom in" });
let pressed = 0;
for (const stop of ZOOM_STOPS) {
  for (; pressed < stop; pressed += 1) await zoomIn.click();
  await record(`zoomed in ${stop} steps`);
  if (folder) await page.locator(".pm-scroll").screenshot({ path: `${folder}/zoom-${draw}-${stop}.png` });
}
await page.evaluate(() => document.querySelector(".pm-scroll")?.scrollBy({ top: 2400, left: 600 }));
await record("moved across the page");
await page.evaluate(() => document.querySelector(".pm-scroll")?.scrollBy({ top: 6000 }));
await record("moved down the page");

console.log(`${name}, drawn by ${draw}, screen density ${DENSITY}`);
console.table(rows);
await browser.close();
