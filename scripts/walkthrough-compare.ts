import { chromium } from "playwright";

const [out = "."] = process.argv.slice(2);
const documents = (await (await fetch("http://localhost:8787/api/documents")).json()) as Array<{ id: string; name: string }>;
const idOf = (name: string) => documents.find((entry) => entry.name === name)?.id ?? "";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const problems: string[] = [];
page.on("console", (message) => {
  if (message.type() === "error") problems.push(message.text());
});
page.on("pageerror", (error) => problems.push(String(error)));
const middleOf = async (selector: string) => {
  const bounds = await page.locator(selector).first().boundingBox();
  if (!bounds) throw new Error(`${selector} is not on screen.`);
  return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
};

await page.goto(`http://localhost:5183/#${idOf("agreement-scan.pdf")}`);
await page.waitForSelector(".pm-page .pm-image[data-scale]");
await page.fill(".panel textarea", "twelve months\nhourly rate");
await page.hover(".quotes li:nth-child(1) button");
await page.waitForTimeout(900);
const quoteMark = await middleOf(".pm-mark-quote");
await page.mouse.move(quoteMark.x, quoteMark.y);
await page.waitForTimeout(400);
console.log("tooltip:", JSON.stringify(await page.locator(".tip").first().innerText()), "| pins:", await page.locator(".pin").count());
await page.screenshot({ path: `${out}/21-tooltip-pins.png` });
await page.click('button[aria-label="Zoom in"]');
await page.waitForTimeout(700);
const pin = await page.locator(".pin").first().boundingBox();
const mark = await page.locator(".pm-mark-quote").first().boundingBox();
console.log("pin stays beside its mark after zoom:", pin && mark ? Math.round(mark.x - (pin.x + pin.width)) : "missing", "px gap");

await page.goto(`http://localhost:5183/#${idOf("resume-after.pdf")}`);
await page.reload();
await page.waitForSelector(".pm-page .pm-image[data-scale]");
await page.selectOption('select[aria-label="Compare with an earlier version"]', { label: "resume-before.pdf" });
await page.waitForSelector(".pane:nth-child(2) .pm-page .pm-image[data-scale]");
await page.waitForTimeout(700);
console.log("changes:", (await page.locator(".changes li").allInnerTexts()).map((text) => text.replace(/\s+/g, " ")).join(" | "));
await page.click(".changes li:nth-child(2) button");
await page.waitForTimeout(600);
const added = await middleOf(".pane:nth-child(2) .pm-mark-focused");
await page.mouse.move(added.x, added.y);
await page.waitForTimeout(400);
console.log("compare tooltip:", JSON.stringify(await page.locator(".tip").first().innerText()));
await page.screenshot({ path: `${out}/22-compare.png` });

console.log("problems:", JSON.stringify(problems));
await browser.close();
