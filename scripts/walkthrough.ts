import { chromium } from "playwright";

const [out = ".", documentId = "", quote = "hourly rate", draw = "server"] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const problems: string[] = [];
page.on("console", (message) => {
  if (message.type() === "error") problems.push(message.text());
});
page.on("pageerror", (error) => problems.push(String(error)));

await page.goto(`http://localhost:5183/?draw=${draw}#${documentId}`);
await page.waitForSelector(".pm-page .pm-image[data-scale]");
await page.waitForTimeout(600);
await page.screenshot({ path: `${out}/01-open.png` });
console.log("pictures come from:", await page.evaluate(() => [...new Set([...document.querySelectorAll<HTMLImageElement>(".pm-page .pm-image[data-scale]")].map((image) => (image.src.startsWith("blob:") ? "this browser" : "the server")))].join(" and ")));

await page.fill('input[type="search"]', quote);
await page.waitForTimeout(900);
await page.screenshot({ path: `${out}/02-search.png` });
console.log("count:", await page.textContent(".count"));

await page.press('input[type="search"]', "Enter");
await page.waitForTimeout(1200);
await page.screenshot({ path: `${out}/03-next.png` });
console.log("count:", await page.textContent(".count"), "|", await page.textContent(".readout"));

await page.click('button[aria-label="Zoom in"]');
await page.click('button[aria-label="Zoom in"]');
await page.waitForTimeout(1200);
await page.screenshot({ path: `${out}/04-zoomed.png` });

console.log("problems:", JSON.stringify(problems));
await browser.close();
