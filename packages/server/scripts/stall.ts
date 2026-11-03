import { readFile } from "node:fs/promises";
import path from "node:path";

import { openPdf } from "pagemark-engine";
import { isolatedEngine } from "pagemark-engine/isolated";
import type { PdfEngine } from "pagemark-reader";
import { readDocument } from "pagemark-reader/pipeline";

const OUT = path.resolve(import.meta.dirname, "../../../fixtures/out");

/** NOTE: how long the work took, and the longest this thread went without running a timer, which is how long every other request would have waited. */
async function measured(work: () => Promise<unknown>): Promise<string> {
  let last = performance.now();
  let stall = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    stall = Math.max(stall, now - last);
    last = now;
  }, 2);
  const started = performance.now();
  await work();
  const took = performance.now() - started;
  await new Promise((resolve) => setTimeout(resolve, 10));
  clearInterval(timer);
  return `${String(Math.round(took)).padStart(5)} ms, longest pause ${String(Math.round(stall)).padStart(3)} ms`;
}

const noOcr = { name: "none", recognize: async () => [], close: async () => undefined };
const long = await readFile(path.join(OUT, "agreement-long.pdf"));
const invoice = await readFile(path.join(OUT, "invoice-digital.pdf"));
const engines: Array<[string, PdfEngine]> = [
  ["this thread", openPdf],
  ["own thread ", isolatedEngine()],
];

for (let round = 1; round <= 2; round += 1) {
  for (const [name, engine] of engines) {
    console.log(`round ${round}, ${name}: read 120 pages      `, await measured(() => readDocument(long, { openPdf: engine, ocr: noOcr })));
    let pdf = await engine(invoice);
    await pdf.close();
    console.log(`round ${round}, ${name}: open, draw x2, close`, await measured(async () => {
      pdf = await engine(invoice);
      await pdf.drawPage(0, 2);
      await pdf.close();
    }));
    pdf = await engine(invoice);
    console.log(`round ${round}, ${name}: draw x2 once open   `, await measured(async () => pdf.drawPage(0, 2)));
    console.log(`round ${round}, ${name}: draw x6 once open   `, await measured(async () => pdf.drawPage(0, 6)));
    await pdf.close();
  }
}
