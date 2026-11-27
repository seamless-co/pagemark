import { execFileSync } from "node:child_process";
import path from "node:path";

import { type CDPSession, chromium, type Page } from "playwright";

/**
 * NOTE: measures what ending an idle engine gives back and what it costs, on the demo's page with no server, with
 * `pnpm dev` running. For each file, in turn with the engine kept and with it ended after `IDLE_MS`: the page's
 * memory while the file is read through, and once it has sat idle; then the time to the first picture asked for
 * after that, a page far from the one shown. The memory is the renderer's, which holds the page and its engine's
 * thread: its physical footprint, as macOS counts it.
 * Usage: node scripts/idle-engine.ts [rounds] <file.pdf>...
 */
const IDLE_MS = 3_000;
const DEMO = process.env.PAGEMARK_DEMO ?? "http://localhost:5183";
const args = process.argv.slice(2);
const rounds = Number.isInteger(Number(args[0])) ? Number(args.shift()) : 3;
const files = args.length > 0 ? args : ["resume-hidden.pdf", "agreement-scan.pdf", "agreement-long.pdf"].map((name) => path.resolve(import.meta.dirname, "../fixtures/out", name));

const browser = await chromium.launch({ channel: "chromium" });

async function footprintMB(): Promise<number> {
  const system = await browser.newBrowserCDPSession();
  const { processInfo } = await system.send("SystemInfo.getProcessInfo");
  await system.detach();
  let total = 0;
  for (const entry of processInfo.filter((process) => process.type === "renderer")) {
    const summary = execFileSync("vmmap", ["-summary", String(entry.id)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    const [, amount = "0", unit = "M"] = /Physical footprint:\s+([\d.]+)([KMG])/.exec(summary) ?? [];
    total += Number(amount) * ({ K: 1 / 1024, M: 1, G: 1024 } as Record<string, number>)[unit]!;
  }
  return Math.round(total);
}

async function settle(session: CDPSession, page: Page, ms: number): Promise<void> {
  await page.waitForTimeout(ms);
  await session.send("HeapProfiler.collectGarbage");
  await page.waitForTimeout(300);
}

/** NOTE: reads the file through as a reader would, a screen at a time, then goes back to the top. */
async function readThrough(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const scroll = document.querySelector(".pm-scroll");
    if (!scroll) return;
    while (scroll.scrollTop + scroll.clientHeight < scroll.scrollHeight - 2) {
      scroll.scrollBy({ top: scroll.clientHeight * 0.9 });
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    scroll.scrollTop = 0;
  });
}

/**
 * NOTE: the time from asking for a picture that is not there to its being shown: the last page for a long file, or
 * the first page zoomed in for a short one, whose sharper picture has to be drawn.
 */
async function nextPictureMs(page: Page): Promise<number> {
  const pages = await page.locator(".pm-page").count();
  if (pages >= 6) {
    return page.evaluate(async (last) => {
      const scroll = document.querySelector(".pm-scroll")!;
      const started = performance.now();
      scroll.scrollTop = scroll.scrollHeight;
      for (;;) {
        const image = document.querySelector<HTMLImageElement>(`.pm-page[data-page="${last}"] .pm-image[data-scale]`);
        if (image?.complete && image.naturalWidth > 0) return Math.round(performance.now() - started);
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    }, pages - 1);
  }
  const before = await page.evaluate(() => Number(document.querySelector('.pm-page[data-page="0"] .pm-image[data-scale]')?.getAttribute("data-scale") ?? 0));
  const box = (await page.locator(".pm-scroll").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
  const started = await page.evaluate(() => performance.now());
  await page.keyboard.down("Control");
  for (let step = 0; step < 6; step += 1) await page.mouse.wheel(0, -120);
  await page.keyboard.up("Control");
  return page.evaluate(
    async ({ from, at }) => {
      for (;;) {
        const image = document.querySelector<HTMLImageElement>('.pm-page[data-page="0"] .pm-image[data-scale]');
        if (image && Number(image.dataset.scale) > from && image.complete && image.naturalWidth > 0) return Math.round(performance.now() - at);
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    },
    { from: before, at: started },
  );
}

async function measure(file: string, stopping: boolean) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const session = await context.newCDPSession(page);
  await page.goto(`${DEMO}/local.html${stopping ? `?stopEngineAfterMs=${IDLE_MS}` : ""}`);
  const blank = await footprintMB();
  await page.setInputFiles('input[type="file"]', file);
  await page.waitForSelector(".pm-page .pm-image[data-scale]", { timeout: 60_000 });
  await readThrough(page);
  await settle(session, page, 1_500);
  const reading = await footprintMB();
  const enginesWhileReading = page.workers().length;
  await settle(session, page, IDLE_MS + 1_500);
  const idle = await footprintMB();
  const enginesIdle = page.workers().length;
  const nextMs = await nextPictureMs(page);
  await settle(session, page, 500);
  const after = await footprintMB();
  await context.close();
  return { blank, reading, idle, after, enginesWhileReading, enginesIdle, nextMs };
}

console.log(`Chromium ${browser.version()}, idle time ${IDLE_MS} ms, ${rounds} rounds; memory in MB, the renderer's physical footprint`);
for (const file of files) {
  console.log(`\n${path.basename(file)}`);
  for (let round = 1; round <= rounds; round += 1) {
    for (const stopping of round % 2 === 1 ? [false, true] : [true, false]) {
      const result = await measure(file, stopping);
      console.log(
        `  round ${round} ${stopping ? "ended when idle" : "kept          "}: blank ${result.blank}, read through ${result.reading} (${result.enginesWhileReading} engine), idle ${result.idle} (${result.enginesIdle} engine), next picture ${result.nextMs} ms, after it ${result.after}`,
      );
    }
  }
}
await browser.close();
