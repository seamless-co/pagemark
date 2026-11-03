import { readFile } from "node:fs/promises";
import path from "node:path";

import sharp from "sharp";

import { openPdf } from "pagemark-engine";
import { tesseractEngine } from "pagemark-ocr-tesseract";
import { readDocument } from "pagemark-reader/pipeline";

/** NOTE: prints how long each server step takes on the made-up files, to show where the time goes. */
const OUT = path.resolve(import.meta.dirname, "../../../fixtures/out");
const ocr = tesseractEngine();
const timed = async <T>(run: () => Promise<T>): Promise<[T, number]> => {
  const started = performance.now();
  const result = await run();
  return [result, performance.now() - started];
};

const long = await readFile(path.join(OUT, "agreement-long.pdf"));
await readDocument(await readFile(path.join(OUT, "invoice-digital.pdf")), { openPdf, ocr });
const [layer, layerMs] = await timed(() => readDocument(long, { openPdf, ocr }));
console.log(`text layer: ${layer.pages.length} pages in ${Math.round(layerMs)} ms = ${(layerMs / layer.pages.length).toFixed(1)} ms per page`);

const pdf = await openPdf(long);
for (const scale of [1, 3]) {
  let drawMs = 0;
  let encodeMs = 0;
  let bytes = 0;
  for (let index = 0; index < 10; index += 1) {
    const [raster, draw] = await timed(async () => await pdf.drawPage(index, scale));
    const [image, encode] = await timed(() => sharp(raster.rgba, { raw: { width: raster.width, height: raster.height, channels: 4 } }).webp({ quality: 90, effort: 2 }).toBuffer());
    drawMs += draw;
    encodeMs += encode;
    bytes += image.byteLength;
  }
  console.log(`page image at ${scale}x: draw ${(drawMs / 10).toFixed(0)} ms + encode ${(encodeMs / 10).toFixed(0)} ms, ${Math.round(bytes / 10 / 1000)} KB per page`);
}
await pdf.close();

const scan = await readFile(path.join(OUT, "agreement-scan.pdf"));
await readDocument(await readFile(path.join(OUT, "invoice-garbled.pdf")), { openPdf, ocr });
const [scanned, scanMs] = await timed(() => readDocument(scan, { openPdf, ocr }));
console.log(`OCR: ${scanned.pages.length} pages in ${Math.round(scanMs)} ms = ${Math.round(scanMs / scanned.pages.length)} ms per page`);
await ocr.close();
