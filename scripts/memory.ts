import { execFileSync } from "node:child_process";

import { chromium } from "playwright";

const id = process.argv[2] ?? "";
const browser = await chromium.launch(process.env.FULL_BROWSER ? { channel: "chromium" } : {});
console.log(process.env.FULL_BROWSER ? "full browser, new headless mode" : "headless shell, software drawing");
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const page = await context.newPage();
const session = await context.newCDPSession(page);
const rss = async () => {
  await session.send("HeapProfiler.collectGarbage");
  const system = await browser.newBrowserCDPSession();
  const { processInfo } = await system.send("SystemInfo.getProcessInfo");
  await system.detach();
  return processInfo
    .filter((entry) => entry.type === "renderer" || entry.type === "GPU")
    .filter((entry) => entry.type === "renderer")
    .map((entry) => {
      const resident = Math.round(Number(execFileSync("ps", ["-o", "rss=", "-p", String(entry.id)], { encoding: "utf8" }).trim() || 0) / 1024);
      let footprint = "?";
      try {
        const summary = execFileSync("vmmap", ["-summary", String(entry.id)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
        footprint = /Physical footprint:\s+([\d.]+[KMG])/.exec(summary)?.[1] ?? "?";
      } catch {
        footprint = "unreadable";
      }
      return `resident ${resident}MB, footprint ${footprint}`;
    })
    .join(" ; ");
};
const images = () =>
  page.evaluate(() => {
    const shown = [...document.querySelectorAll<HTMLImageElement>(".pm-page .pm-image[data-scale]")];
    const megapixels = shown.reduce((sum, image) => sum + (image.naturalWidth * image.naturalHeight) / 1e6, 0);
    return `${shown.length} page images held, ${megapixels.toFixed(0)} megapixels`;
  }).then(async (text) => {
    const counters = await session.send("Memory.getDOMCounters");
    return `${text}; ${counters.nodes} DOM nodes alive`;
  });
await page.goto(`http://localhost:5184/#${id}`);
await page.waitForSelector(".pm-page .pm-image[data-scale]");
await page.waitForTimeout(1500);
console.log("opened:           ", await rss(), "|", await images());
await page.evaluate(async () => {
  const scroll = document.querySelector(".pm-scroll");
  if (!scroll) return;
  while (scroll.scrollTop + scroll.clientHeight < scroll.scrollHeight - 2) {
    scroll.scrollBy({ top: scroll.clientHeight * 0.9 });
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
});
await page.waitForTimeout(1500);
console.log("after scrolling:  ", await rss(), "|", await images());
const scrollThrough = (direction: number) =>
  page.evaluate(async (way) => {
    const scroll = document.querySelector(".pm-scroll");
    if (!scroll) return;
    for (let step = 0; step < 400; step += 1) {
      const before = scroll.scrollTop;
      scroll.scrollBy({ top: way * scroll.clientHeight * 0.9 });
      await new Promise((resolve) => setTimeout(resolve, 80));
      if (scroll.scrollTop === before) break;
    }
  }, direction);
await scrollThrough(-1);
await page.waitForTimeout(1500);
console.log("scrolled back up: ", await rss(), "|", await images());
await page.evaluate(async () => {
  const scroll = document.querySelector(".pm-scroll");
  if (!scroll) return;
  for (let step = 0; step < 400; step += 1) {
    const before = scroll.scrollTop;
    scroll.scrollBy({ top: scroll.clientHeight * 0.9 });
    await new Promise((resolve) => setTimeout(resolve, 450));
    if (scroll.scrollTop === before) break;
  }
});
await page.waitForTimeout(1500);
console.log("read slowly down: ", await rss(), "|", await images());
await session.send("Memory.simulatePressureNotification", { level: "critical" });
await page.waitForTimeout(3000);
console.log("after pressure:   ", await rss(), "|", await images());
await browser.close();
