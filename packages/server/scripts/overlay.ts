import { readFile, writeFile } from "node:fs/promises";

import { findQuoteOnPage, type Box } from "pagemark-core";
import sharp from "sharp";

import { openPdf } from "pagemark-engine";
import { layerWords } from "pagemark-reader";

const [file, pageArg = "0", quote = "", out = "overlay.png"] = process.argv.slice(2);
if (!file) throw new Error("usage: overlay.ts <file.pdf> [page] [quote] [out.png]");
const scale = 2;
const pdf = await openPdf(await readFile(file));
const index = Number(pageArg);
const page = await pdf.readPage(index);
const reading = { index, width: page.width, height: page.height, source: "layer" as const, ...layerWords(page) };
const raster = await pdf.drawPage(index, scale);
const rect = (box: Box, style: string) =>
  `<rect x="${box.x * scale}" y="${box.y * scale}" width="${box.width * scale}" height="${box.height * scale}" ${style}/>`;
const matches = quote ? findQuoteOnPage(reading, quote) : [];
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${raster.width}" height="${raster.height}">
${reading.lines.map((line) => rect(line.box, 'fill="none" stroke="#2a7" stroke-width="1" stroke-dasharray="4 3"')).join("")}
${reading.words.map((word) => rect(word.box, 'fill="none" stroke="#06c" stroke-width="1"')).join("")}
${matches.flatMap((match) => match.rects.map((box) => rect(box, 'fill="#fc0" fill-opacity="0.45" stroke="#c60" stroke-width="2"'))).join("")}
</svg>`;
await writeFile(
  out,
  await sharp(raster.rgba, { raw: { width: raster.width, height: raster.height, channels: 4 } })
    .composite([{ input: Buffer.from(svg) }])
    .png()
    .toBuffer(),
);
console.log(JSON.stringify({ pages: pdf.pageCount, size: [page.width, page.height], chars: page.chars.length, words: reading.words.length, lines: reading.lines.length, matches: matches.length }));
console.log(reading.text.split("\n").slice(0, 12).join("\n"));
await pdf.close();
