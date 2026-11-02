import type { Box, PageReading } from "pagemark-core";
import sharp, { type Sharp } from "sharp";

import { assemble, layerWords, openPdf, type OpenPdf, trustLayer, type WordDraft } from "pagemark-engine";

import type { OcrEngine } from "./ocr.ts";

/** NOTE: Tesseract reads print best near 300 pixels per inch, and a PDF's unit is 1/72 inch. */
const OCR_PDF_SCALE = 300 / 72;
const OCR_MAX_SIDE = 3600;
/** NOTE: the pixels per inch the picture is labelled with, so Tesseract does not guess a size from an unlabelled picture. */
const OCR_DENSITY = 300;

export type DocumentKind = "pdf" | "image";

export type ReadOptions = {
  ocr: OcrEngine;
  /** NOTE: called as each page is read, so a caller can show progress on a long scan. */
  onPage?: (page: PageReading, pageCount: number) => void;
};

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

export function kindOf(bytes: Uint8Array): DocumentKind | null {
  const head = Buffer.from(bytes.subarray(0, 1024));
  if (head.includes("%PDF-")) return "pdf";
  const isPng = head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  return isPng || isJpeg ? "image" : null;
}

function scaled(draft: WordDraft, unitsPerPixel: number): WordDraft {
  const box: Box = {
    x: round(draft.box.x * unitsPerPixel),
    y: round(draft.box.y * unitsPerPixel),
    width: round(draft.box.width * unitsPerPixel),
    height: round(draft.box.height * unitsPerPixel),
  };
  return { ...draft, box, edges: draft.edges?.map((edge) => round(edge * unitsPerPixel)) };
}

/** NOTE: a picture of a page read by OCR, its boxes turned from the picture's pixels into page units. */
async function ocrWords(ocr: OcrEngine, picture: Sharp, unitsPerPixel: number): Promise<Pick<PageReading, "text" | "words" | "lines">> {
  const lines = await ocr.recognize(await picture.withMetadata({ density: OCR_DENSITY }).png({ compressionLevel: 1 }).toBuffer());
  return assemble(lines.map((line) => line.map((word) => scaled(word, unitsPerPixel))));
}

async function readPdfPage(pdf: OpenPdf, index: number, ocr: OcrEngine): Promise<PageReading> {
  const page = pdf.readPage(index);
  const size = { index, width: round(page.width), height: round(page.height) };
  const layer = layerWords(page);
  const trust = trustLayer(page, layer.words);
  if (trust.isTrusted) return { ...size, source: "layer", ...layer };
  const scale = Math.min(OCR_PDF_SCALE, OCR_MAX_SIDE / Math.max(page.width, page.height));
  const raster = pdf.drawPage(index, scale);
  const picture = sharp(raster.rgba, { raw: { width: raster.width, height: raster.height, channels: 4 } });
  return { ...size, source: "ocr", sourceReason: trust.reason, ...(await ocrWords(ocr, picture, 1 / scale)) };
}

async function readPicture(bytes: Uint8Array, ocr: OcrEngine): Promise<PageReading> {
  const upright = await sharp(bytes).rotate().toBuffer({ resolveWithObject: true });
  const { width, height } = upright.info;
  const shrink = Math.min(1, OCR_MAX_SIDE / Math.max(width, height));
  const picture = sharp(upright.data).resize(Math.round(width * shrink));
  return { index: 0, width, height, source: "ocr", sourceReason: "picture", ...(await ocrWords(ocr, picture, 1 / shrink)) };
}

/** NOTE: reads a PDF or a picture into pages of words with boxes, using the text layer where it can be trusted and OCR where it cannot. */
export async function readDocument(bytes: Uint8Array, options: ReadOptions): Promise<{ kind: DocumentKind; pages: PageReading[] }> {
  const kind = kindOf(bytes);
  if (!kind) throw new Error("Only PDF, PNG and JPEG files can be read.");
  const pages: PageReading[] = [];
  if (kind === "image") {
    const page = await readPicture(bytes, options.ocr);
    pages.push(page);
    options.onPage?.(page, 1);
    return { kind, pages };
  }
  const pdf = await openPdf(bytes);
  try {
    for (let index = 0; index < pdf.pageCount; index += 1) {
      const page = await readPdfPage(pdf, index, options.ocr);
      pages.push(page);
      options.onPage?.(page, pdf.pageCount);
      await new Promise((resolve) => setImmediate(resolve));
    }
  } finally {
    pdf.close();
  }
  return { kind, pages };
}
