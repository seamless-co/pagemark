import { execFileSync } from "node:child_process";

import { type Browser, type CDPSession, chromium, type Page } from "playwright";

/**
 * NOTE: measures what the demo costs a browser: bytes and time to open a document on several connections, then memory
 * and main-thread work while searching, scrolling, zooming and hovering. Run it against a production build
 * (`vite build` and `vite preview`), since a development build inflates script time.
 */
const DEMO = process.env.PAGEMARK_DEMO ?? "http://localhost:5184";
const API = process.env.PAGEMARK_API ?? "http://localhost:8787";
/**
 * NOTE: the full browser in its headless mode, because the stripped-down headless shell draws in software and caches
 * images differently, which overstated memory several times over.
 */
const BROWSER = process.env.PAGEMARK_HEADLESS_SHELL ? {} : { channel: "chromium" };
/** NOTE: who draws the pages: `server`, `browser` or `auto`, as the demo's own switch. */
const DRAW = process.env.PAGEMARK_DRAW ?? "server";
/** NOTE: a document opened first, unthrottled, so the app and the engine are already in the browser's cache, as on a second visit. */
const WARM_WITH = process.env.PAGEMARK_WARM_WITH ?? "";

type Network = { name: string; downKbps: number; upKbps: number; latencyMs: number } | { name: string; downKbps: null };

const NETWORKS: Network[] = [
  { name: "no limit", downKbps: null },
  { name: "4G: 9 Mbps, 85 ms", downKbps: 9000, upKbps: 1500, latencyMs: 85 },
  { name: "3G: 1.6 Mbps, 300 ms", downKbps: 1600, upKbps: 750, latencyMs: 300 },
  { name: "slow 3G: 0.5 Mbps, 400 ms", downKbps: 500, upKbps: 500, latencyMs: 400 },
];

type Traffic = { inFlight: number; lastActivity: number; bytes: Record<string, number>; count: Record<string, number> };

function kindOf(url: string): string {
  if (/\/pages\/\d+\/image\?scale=0\.(25|5)$/.test(url)) return "smallImages";
  if (/\/pages\/\d+\/image/.test(url)) return "pageImages";
  if (/\/api\/documents\/[0-9a-f]+$/.test(url)) return "reading";
  if (/\/api\/documents\/[0-9a-f]+\/pages\?/.test(url)) return "words";
  if (/\/api\/engine\//.test(url)) return "engine";
  if (/\/api\/documents\/[0-9a-f]+\/file$/.test(url)) return "file";
  if (/\/api\//.test(url)) return "otherApi";
  return "app";
}

async function watchTraffic(session: CDPSession): Promise<Traffic> {
  const traffic: Traffic = { inFlight: 0, lastActivity: Date.now(), bytes: {}, count: {} };
  const urls = new Map<string, string>();
  await session.send("Network.enable");
  session.on("Network.requestWillBeSent", (event) => {
    if (/^(blob|data):/.test(event.request.url)) return;
    if (!urls.has(event.requestId)) traffic.inFlight += 1;
    urls.set(event.requestId, event.request.url);
    traffic.lastActivity = Date.now();
  });
  const finish = (requestId: string, bytes: number) => {
    const url = urls.get(requestId);
    if (url === undefined) return;
    urls.delete(requestId);
    const kind = kindOf(url);
    traffic.inFlight -= 1;
    traffic.bytes[kind] = (traffic.bytes[kind] ?? 0) + bytes;
    traffic.count[kind] = (traffic.count[kind] ?? 0) + 1;
    traffic.lastActivity = Date.now();
  };
  session.on("Network.dataReceived", () => {
    traffic.lastActivity = Date.now();
  });
  session.on("Network.loadingFinished", (event) => finish(event.requestId, event.encodedDataLength));
  session.on("Network.loadingFailed", (event) => finish(event.requestId, 0));
  return traffic;
}

/**
 * NOTE: a download a background worker starts is announced on the page but its end is not, so the count of open
 * downloads can stay above zero for good; a long enough silence on the wire settles it instead.
 */
const SILENCE_MS = 6000;

async function quiet(traffic: Traffic, idleMs = 700, limitMs = 240_000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < limitMs) {
    const silent = Date.now() - traffic.lastActivity;
    if ((traffic.inFlight <= 0 && silent >= idleMs) || silent >= SILENCE_MS) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

type Usage = { heapMb: number; nodes: number; taskSeconds: number; scriptSeconds: number; layoutSeconds: number; rssMb: number; footprintMb: number; cpuSeconds: number };

/** NOTE: the memory the system charges to the process, which leaves out memory it has freed but not yet handed back; macOS only. */
function footprintMb(pid: number): number {
  try {
    const summary = execFileSync("vmmap", ["-summary", String(pid)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    const found = /Physical footprint:\s+([\d.]+)([KMG])/.exec(summary);
    if (!found) return 0;
    return Number(found[1]) * (found[2] === "G" ? 1024 : found[2] === "K" ? 1 / 1024 : 1);
  } catch {
    return 0;
  }
}

async function usage(browser: Browser, session: CDPSession): Promise<Usage> {
  await session.send("HeapProfiler.collectGarbage");
  const { metrics } = await session.send("Performance.getMetrics");
  const metric = (name: string) => metrics.find((entry) => entry.name === name)?.value ?? 0;
  const system = await browser.newBrowserCDPSession();
  const { processInfo } = await system.send("SystemInfo.getProcessInfo");
  await system.detach();
  let rssKb = 0;
  let cpuSeconds = 0;
  let pid = 0;
  for (const process of processInfo.filter((entry) => entry.type === "renderer")) {
    const kb = Number(execFileSync("ps", ["-o", "rss=", "-p", String(process.id)], { encoding: "utf8" }).trim() || 0);
    if (kb > rssKb) {
      rssKb = kb;
      cpuSeconds = process.cpuTime;
      pid = process.id;
    }
  }
  return {
    heapMb: metric("JSHeapUsedSize") / 1e6,
    nodes: metric("Nodes"),
    taskSeconds: metric("TaskDuration"),
    scriptSeconds: metric("ScriptDuration"),
    layoutSeconds: metric("LayoutDuration") + metric("RecalcStyleDuration"),
    rssMb: rssKb / 1024,
    footprintMb: footprintMb(pid),
    cpuSeconds,
  };
}

function round(value: number, digits = 1): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

async function openDocument(browser: Browser, id: string, network: Network, cpuSlowdown = 1) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  await page.addInitScript(() => {
    const longTasks: number[] = [];
    (window as unknown as { longTasks: number[] }).longTasks = longTasks;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) longTasks.push(entry.duration);
    }).observe({ entryTypes: ["longtask"] });
  });
  const session = await context.newCDPSession(page);
  await session.send("Performance.enable");
  if (WARM_WITH) {
    await page.goto(`${DEMO}/?draw=${DRAW}#${WARM_WITH}`);
    await page.waitForSelector(".pm-page .pm-image[data-scale]");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(1500);
    await page.goto("about:blank");
  }
  const traffic = await watchTraffic(session);
  if (network.downKbps !== null) {
    await session.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: network.latencyMs,
      downloadThroughput: (network.downKbps * 1000) / 8,
      uploadThroughput: (network.upKbps * 1000) / 8,
    });
  }
  if (cpuSlowdown > 1) await session.send("Emulation.setCPUThrottlingRate", { rate: cpuSlowdown });
  const started = Date.now();
  const readingArrived = page.waitForResponse((response) => kindOf(response.url()) === "reading", { timeout: 240_000 }).then(async (response) => {
    await response.finished();
    return Date.now() - started;
  });
  await page.goto(`${DEMO}/?draw=${DRAW}#${id}`, { timeout: 240_000 });
  const readingMs = await readingArrived;
  await page.waitForFunction(
    () => document.querySelector(".pm-page .pm-image[data-scale]") !== null,
    undefined,
    { timeout: 240_000 },
  );
  const firstPageMs = Date.now() - started;
  await page.waitForFunction(
    () => {
      const image = document.querySelector<HTMLElement>(".pm-page .pm-image[data-scale]");
      return image !== null && image.dataset.scale !== "0.5";
    },
    undefined,
    { timeout: 240_000 },
  );
  const sharpPageMs = Date.now() - started;
  await quiet(traffic);
  const settledMs = traffic.lastActivity - started;
  return { context, page, session, traffic, readingMs, firstPageMs, sharpPageMs, settledMs };
}

async function longTasks(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const store = (window as unknown as { longTasks: number[] }).longTasks;
    return store.splice(0, store.length);
  });
}

/** NOTE: every run gets its own browser, because a reused one keeps earlier pages' memory and overstates the next. */
async function measureOpening(id: string, network: Network) {
  const browser = await chromium.launch(BROWSER);
  const opened = await openDocument(browser, id, network);
  const after = await usage(browser, opened.session);
  const { bytes, count } = opened.traffic;
  await browser.close();
  return {
    network: network.name,
    readingSeconds: round(opened.readingMs / 1000),
    firstPageSeconds: round(opened.firstPageMs / 1000),
    sharpPageSeconds: round(opened.sharpPageMs / 1000),
    settledSeconds: round(opened.settledMs / 1000),
    appKb: round((bytes.app ?? 0) / 1000, 0),
    readingKb: round((bytes.reading ?? 0) / 1000, 0),
    wordsKb: round((bytes.words ?? 0) / 1000, 0),
    engineKb: round((bytes.engine ?? 0) / 1000, 0),
    fileKb: round((bytes.file ?? 0) / 1000, 0),
    pageImagesKb: round((bytes.pageImages ?? 0) / 1000, 0),
    pageImages: count.pageImages ?? 0,
    smallImagesKb: round((bytes.smallImages ?? 0) / 1000, 0),
    heapMb: round(after.heapMb),
    memoryMb: round(after.footprintMb, 0),
    nodes: after.nodes,
  };
}

async function measureUse(id: string, quote: string, cpuSlowdown: number) {
  const browser = await chromium.launch(BROWSER);
  const opened = await openDocument(browser, id, NETWORKS[0] as Network, cpuSlowdown);
  const { page, session, traffic } = opened;
  const steps: Array<Record<string, number | string>> = [];
  let before = await usage(browser, session);
  await longTasks(page);
  const step = async (name: string, act: () => Promise<void>) => {
    const started = Date.now();
    const imagesBefore = traffic.bytes.pageImages ?? 0;
    await act();
    await quiet(traffic, 500);
    const wallMs = Date.now() - started - 500;
    await page.waitForTimeout(200);
    const after = await usage(browser, session);
    const long = await longTasks(page);
    steps.push({
      step: name,
      wallSeconds: round(wallMs / 1000),
      mainThreadSeconds: round(after.taskSeconds - before.taskSeconds, 2),
      scriptSeconds: round(after.scriptSeconds - before.scriptSeconds, 2),
      layoutSeconds: round(after.layoutSeconds - before.layoutSeconds, 2),
      longTasks: long.length,
      longestTaskMs: round(Math.max(0, ...long), 0),
      heapMb: round(after.heapMb),
      memoryMb: round(after.footprintMb, 0),
      imagesMb: round(((traffic.bytes.pageImages ?? 0) - imagesBefore) / 1e6, 2),
    });
    before = after;
  };

  steps.push({ step: "opened", heapMb: round(before.heapMb), memoryMb: round(before.footprintMb, 0), nodes: before.nodes });
  await step(`type "${quote}"`, async () => {
    await page.click('input[type="search"]');
    await page.keyboard.type(quote, { delay: 30 });
  });
  await step("step through 10 matches", async () => {
    for (let index = 0; index < 10; index += 1) {
      await page.keyboard.press("Enter");
      await page.waitForTimeout(250);
    }
  });
  await step("hover 200 points", async () => {
    const bounds = await page.locator(".pm-scroll").boundingBox();
    if (!bounds) return;
    for (let index = 0; index < 200; index += 1) {
      const x = bounds.x + bounds.width * (0.25 + 0.5 * ((index % 20) / 20));
      const y = bounds.y + bounds.height * (0.1 + 0.8 * (index / 200));
      await page.mouse.move(x, y);
    }
  });
  await step("scroll through every page", async () => {
    await page.evaluate(async () => {
      const scroll = document.querySelector(".pm-scroll");
      if (!scroll) return;
      scroll.scrollTo({ top: 0 });
      while (scroll.scrollTop + scroll.clientHeight < scroll.scrollHeight - 2) {
        scroll.scrollBy({ top: scroll.clientHeight * 0.9 });
        await new Promise((resolve) => setTimeout(resolve, 80));
      }
    });
  });
  await step("read slowly through every page", async () => {
    await page.evaluate(async () => {
      const scroll = document.querySelector(".pm-scroll");
      if (!scroll) return;
      scroll.scrollTo({ top: 0 });
      for (let pause = 0; pause < 400; pause += 1) {
        const before = scroll.scrollTop;
        scroll.scrollBy({ top: scroll.clientHeight * 0.9 });
        await new Promise((resolve) => setTimeout(resolve, 450));
        if (scroll.scrollTop === before) break;
      }
    });
  });
  await step("zoom in three steps", async () => {
    for (let index = 0; index < 3; index += 1) {
      await page.click('button[aria-label="Zoom in"]');
      await page.waitForTimeout(400);
    }
  });
  await browser.close();
  return steps;
}

const [mode = "all", ...names] = process.argv.slice(2);
const documents = (await (await fetch(`${API}/api/documents`)).json()) as Array<{ id: string; name: string; pageCount: number }>;
const wanted = documents.filter((entry) => names.includes(entry.name));
for (const entry of wanted) {
  console.log(`\n## ${entry.name} (${entry.pageCount} pages)`);
  if (mode === "all" || mode === "open") {
    for (const network of NETWORKS) console.log(JSON.stringify(await measureOpening(entry.id, network)));
  }
  if (mode === "all" || mode === "use") {
    for (const slowdown of [1, 4]) {
      console.log(`# use, CPU slowed ${slowdown}x`);
      for (const row of await measureUse(entry.id, "hourly rate", slowdown)) console.log(JSON.stringify(row));
    }
  }
}
