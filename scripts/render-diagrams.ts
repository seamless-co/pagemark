import { readdir } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const [folder = "", out = "", ...only] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chromium" });
for (const scheme of ["light", "dark"] as const) {
  const context = await browser.newContext({ colorScheme: scheme, deviceScaleFactor: 1 });
  const page = await context.newPage();
  for (const file of (await readdir(folder)).filter((name) => name.endsWith(".svg") && (only.length === 0 || only.some((word) => name.includes(word))))) {
    await page.goto(`file://${path.join(folder, file)}`);
    const size = await page.evaluate(() => {
      const svg = document.querySelector("svg");
      return svg ? { width: svg.width.baseVal.value, height: svg.height.baseVal.value } : { width: 800, height: 600 };
    });
    await page.setViewportSize({ width: Math.ceil(size.width), height: Math.ceil(size.height) });
    await page.screenshot({ path: path.join(out, `${file.replace(".svg", "")}-${scheme}.png`) });
  }
  await context.close();
}
await browser.close();
