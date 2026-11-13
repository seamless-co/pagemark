import { chromium, type Page } from "playwright";

/**
 * NOTE: measures what React draws in the demo while a reader zooms, scrolls and presses the bar's buttons: how
 * often it draws, which components it draws again, and how long that takes. It answers whether a hook's state sits
 * in the right component, since state held too high draws the whole screen again for every change.
 * CONSTRAINT: run it against a build made with `vite build --mode profile` and served with `vite preview`. Only
 * React's profiling build times its drawing, and that mode also keeps the components' names.
 * NOTE: it listens where React's own developer tools listen, so the demo carries nothing for it.
 * NOTE: beside React's time it prints what the page's main thread spent on each event, script and layout apart, so
 * React's share of the work can be seen against the viewer's own.
 */
const DEMO = process.env.PAGEMARK_DEMO ?? "http://localhost:5184";
const API = process.env.PAGEMARK_API ?? "http://localhost:8787";
const NAME = process.argv[2] ?? "agreement-long.pdf";
/** NOTE: how many times slower than this machine the page's processor is made, to stand in for a slower one. */
const SLOWER = Number(process.env.PAGEMARK_CPU ?? 1);

/** NOTE: one time React drew: how long all of it took, and each component drawn, with the time it and what is inside it took. */
type Commit = { ms: number; drawn: Array<[name: string, ms: number]> };
type Held = { commits: Commit[]; frames: number[] };

/** NOTE: runs in the page before React loads, which is the only moment React looks for a listener to its commits. */
function listenToReact(): void {
  const held: Held = { commits: [], frames: [] };
  (window as unknown as { pagemarkRenders: Held }).pagemarkRenders = held;

  type Fiber = { tag: number; flags: number; type: unknown; alternate: Fiber | null; child: Fiber | null; sibling: Fiber | null; actualDuration?: number };
  /** NOTE: the kinds of fiber that are a component someone wrote: a function, a class, and the wrapped forms of each. */
  const COMPONENTS = [0, 1, 11, 14, 15];
  const PERFORMED_WORK = 1;

  const nameOf = (type: unknown): string => {
    const named = type as { displayName?: string; name?: string; render?: { name?: string }; type?: { name?: string } } | null;
    return named?.displayName || named?.name || named?.render?.name || named?.type?.name || "Anonymous";
  };

  /**
   * NOTE: a fiber React left alone keeps the children it had, so a subtree is walked only where its first child is
   * a new one. A fiber it did work on carries the mark React's developer tools read for the same purpose.
   */
  const walk = (fiber: Fiber, drawn: Commit["drawn"]): void => {
    if (COMPONENTS.includes(fiber.tag) && (fiber.flags & PERFORMED_WORK) !== 0) drawn.push([nameOf(fiber.type), fiber.actualDuration ?? 0]);
    if (fiber.alternate && fiber.alternate.child === fiber.child) return;
    for (let child = fiber.child; child; child = child.sibling) walk(child, drawn);
  };

  (window as unknown as Record<string, unknown>).__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    renderers: new Map(),
    inject: () => 1,
    checkDCE: () => undefined,
    onCommitFiberUnmount: () => undefined,
    onPostCommitFiberRoot: () => undefined,
    onCommitFiberRoot: (_renderer: number, root: { current: Fiber }) => {
      const drawn: Commit["drawn"] = [];
      walk(root.current, drawn);
      held.commits.push({ ms: root.current.actualDuration ?? Number.NaN, drawn });
    },
  };

  const frame = (at: number) => {
    held.frames.push(at);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/** NOTE: what the page's main thread has spent so far, in milliseconds, by kind of work, as the browser itself counts it. */
type Spent = { script: number; layout: number; style: number; all: number };
let spentBefore: Spent = { script: 0, layout: 0, style: 0, all: 0 };
let spent: () => Promise<Spent> = async () => spentBefore;

async function reset(page: Page): Promise<void> {
  spentBefore = await spent();
  await page.evaluate(() => {
    const held = (window as unknown as { pagemarkRenders: Held }).pagemarkRenders;
    held.commits.length = 0;
    held.frames.length = 0;
  });
}

const round = (value: number) => Math.round(value * 100) / 100;

async function report(page: Page, label: string, events: number): Promise<void> {
  await page.waitForTimeout(700);
  const { commits, frames } = await page.evaluate(() => (window as unknown as { pagemarkRenders: Held }).pagemarkRenders);
  const times = commits.map((commit) => commit.ms).sort((a, b) => a - b);
  const total = times.reduce((sum, ms) => sum + ms, 0);
  const counts = new Map<string, { times: number; ms: number }>();
  for (const commit of commits) {
    for (const [name, ms] of commit.drawn) {
      const known = counts.get(name) ?? { times: 0, ms: 0 };
      counts.set(name, { times: known.times + 1, ms: known.ms + ms });
    }
  }
  const gaps = frames.slice(1).map((at, index) => at - (frames[index] ?? at));
  const drawnEach = commits.map((commit) => commit.drawn.length).sort((a, b) => a - b);
  const now = await spent();
  const each = (kind: keyof Spent) => round((now[kind] - spentBefore[kind]) / events);
  console.log(`\n${label}: ${events} events`);
  console.log(`  main thread for each event: ${each("all")} ms, of which script ${each("script")} ms, layout ${each("layout")} ms, styles ${each("style")} ms`);
  console.log(`  React drew ${commits.length} times, ${round(total)} ms in all; median ${round(times[Math.floor(times.length / 2)] ?? 0)} ms, longest ${round(times.at(-1) ?? 0)} ms`);
  console.log(`  components drawn each time: median ${drawnEach[Math.floor(drawnEach.length / 2)] ?? 0}, most ${drawnEach.at(-1) ?? 0}`);
  console.log(`  frames longer than 20 ms: ${gaps.filter((gap) => gap > 20).length} of ${gaps.length}; longest ${round(Math.max(0, ...gaps))} ms`);
  console.log("  drawn again, with the time each took together with what is inside it:");
  for (const [name, { times, ms }] of [...counts].sort((a, b) => b[1].ms - a[1].ms)) console.log(`    ${name} ×${times}, ${round(ms)} ms`);
  if (counts.size === 0) console.log("    nothing");
}

const documents = (await (await fetch(`${API}/api/documents`)).json()) as Array<{ id: string; name: string }>;
const id = documents.find((entry) => entry.name === NAME)?.id;
if (!id) throw new Error(`${NAME} is not uploaded. Run the browser checks once, which upload the made-up files.`);

const browser = await chromium.launch({ channel: "chromium" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await page.addInitScript(listenToReact);
const session = await page.context().newCDPSession(page);
await session.send("Performance.enable");
spent = async () => {
  const { metrics } = await session.send("Performance.getMetrics");
  const of = (name: string) => (metrics.find((metric) => metric.name === name)?.value ?? 0) * 1000;
  return { script: of("ScriptDuration"), layout: of("LayoutDuration"), style: of("RecalcStyleDuration"), all: of("TaskDuration") };
};
if (SLOWER > 1) await session.send("Emulation.setCPUThrottlingRate", { rate: SLOWER });
await page.goto(`${DEMO}/?draw=server#${id}`);
await page.waitForSelector(".pm-page .pm-image[data-scale]", { timeout: 30_000 });
await page.waitForTimeout(1500);

const timed = await page.evaluate(() => (window as unknown as { pagemarkRenders: Held }).pagemarkRenders.commits.some((commit) => Number.isFinite(commit.ms) && commit.ms > 0));
if (!timed) throw new Error("React timed none of its drawing. Build the demo with `vite build --mode profile`.");

/** NOTE: `PAGEMARK_SHOWN` lays the pages out another way before measuring: `turned`, `pairs`, or both with a comma between. */
const SHOWN = (process.env.PAGEMARK_SHOWN ?? "").split(",");
if (SHOWN.includes("turned")) await page.click('button[aria-label="Turn the pages right"]');
if (SHOWN.includes("pairs")) await page.click('.bar button:text-is("Two pages")');
if (SHOWN.some((way) => way !== "")) await page.waitForTimeout(1500);

const pane = await page.locator(".pm-scroll").boundingBox();
if (!pane) throw new Error("The viewer is not on screen.");
await page.mouse.move(pane.x + pane.width / 2, pane.y + pane.height / 2);

const ZOOM_TURNS = 40;
await reset(page);
await page.keyboard.down("Control");
for (let turn = 0; turn < ZOOM_TURNS; turn += 1) {
  await page.mouse.wheel(0, turn < ZOOM_TURNS / 2 ? -12 : 12);
  await page.waitForTimeout(16);
}
await page.keyboard.up("Control");
await report(page, "zooming with the wheel, in and back out", ZOOM_TURNS);

const SCROLL_TURNS = 40;
await reset(page);
for (let turn = 0; turn < SCROLL_TURNS; turn += 1) {
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(16);
}
await report(page, "scrolling down through the pages", SCROLL_TURNS);

const PRESSES = 6;
await reset(page);
for (let press = 0; press < PRESSES / 2; press += 1) await page.click('button[aria-label="Zoom in"]');
for (let press = 0; press < PRESSES / 2; press += 1) await page.click('button[aria-label="Zoom out"]');
await report(page, "pressing the bar's zoom buttons", PRESSES);

await browser.close();
