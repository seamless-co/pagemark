import type { Box, PageReading } from "pagemark-core";
import sharp, { type Sharp } from "sharp";

import { assemble } from "./assemble.ts";
import { layerWords } from "./layer-words.ts";
import type { Converter, OcrEngine, OpenPdf, PdfEngine, PdfPageText, WordDraft } from "./seams.ts";
import { hiddenWords, isUnpaintedLayer } from "./seen.ts";
import { trustLayer } from "./trust.ts";

/** NOTE: Tesseract reads print best near 300 pixels per inch, and a PDF's unit is 1/72 inch. */
const OCR_PDF_SCALE = 300 / 72;
const OCR_MAX_SIDE = 3600;
/** NOTE: the pixels per inch the picture is labelled with, so Tesseract does not guess a size from an unlabelled picture. */
const OCR_DENSITY = 300;
/** NOTE: how large a trusted page is drawn to look for words nobody can see: enough for fine print to leave a mark, and quick to draw. */
const SEEN_SCALE = 2;
/** NOTE: the share of an unpainted layer's words that must be seen in the picture for it to be an earlier OCR's reading of a scan, and not words hidden on a page. */
const SCAN_SEEN_SHARE = 0.5;

export type DocumentKind = "pdf" | "image";

export class UnreadableFile extends Error {}

/** NOTE: how much of a file the reader will take on; a file past a limit is refused whole, with the reason, before any of it is read. */
export type ReadLimits = {
  maxPages?: number;
  /** NOTE: counted before the picture is unpacked, since a small file can unpack into gigabytes. */
  maxPicturePixels?: number;
};

export type ReadOptions = {
  openPdf: PdfEngine;
  ocr: OcrEngine;
  limits?: ReadLimits;
  /**
   * NOTE: what to do with a scan whose file already carries an earlier OCR's words: "keep" believes them, as any PDF
   * reader's search does, and says so on the page; "reread" sets them aside and reads the picture again. Left out, they
   * are kept.
   */
  scanLayers?: "keep" | "reread";
  /** NOTE: asked only for a file that is neither a PDF nor a picture. */
  converter?: Converter;
  /** NOTE: the file's name, which a converter may need to tell what kind of file it is. */
  name?: string;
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

async function ocrPdfPage(pdf: OpenPdf, index: number, page: PdfPageText, ocr: OcrEngine): Promise<Pick<PageReading, "text" | "words" | "lines">> {
  const scale = Math.min(OCR_PDF_SCALE, OCR_MAX_SIDE / Math.max(page.width, page.height));
  const raster = await pdf.drawPage(index, scale);
  const picture = sharp(raster.rgba, { raw: { width: raster.width, height: raster.height, channels: 4 } });
  return ocrWords(ocr, picture, 1 / scale);
}

async function readPdfPage(pdf: OpenPdf, index: number, options: ReadOptions): Promise<PageReading> {
  const page = await pdf.readPage(index);
  const size = { index, width: round(page.width), height: round(page.height) };
  const layer = layerWords(page);
  const trust = trustLayer(page, layer.words);
  if (!trust.isTrusted) return { ...size, source: "ocr", sourceReason: trust.reason, ...(await ocrPdfPage(pdf, index, page, options.ocr)) };

  const hidden = hiddenWords(layer.words, page, await pdf.drawPage(index, SEEN_SCALE));
  const hiddenCount = hidden.filter(Boolean).length;
  const isScan = isUnpaintedLayer(page) && layer.words.length - hiddenCount >= layer.words.length * SCAN_SEEN_SHARE;
  if (isScan && options.scanLayers === "reread") {
    return { ...size, source: "ocr", sourceReason: "earlier OCR's text layer set aside", ...(await ocrPdfPage(pdf, index, page, options.ocr)) };
  }
  const words = layer.words.map((word, order) => (hidden[order] ? { ...word, hidden: hidden[order] } : word));
  return {
    ...size,
    source: "layer",
    ...(isScan ? { sourceReason: "written by an earlier OCR" } : {}),
    ...(hiddenCount > 0 ? { hiddenWords: hiddenCount } : {}),
    ...layer,
    words,
  };
}

function count(value: number): string {
  return value.toLocaleString("en");
}

async function readPicture(bytes: Uint8Array, ocr: OcrEngine, limits: ReadLimits): Promise<PageReading> {
  const declared = await sharp(bytes).metadata();
  const megapixels = (declared.width * declared.height) / 1_000_000;
  if (limits.maxPicturePixels !== undefined && megapixels * 1_000_000 > limits.maxPicturePixels) {
    throw new UnreadableFile(`This picture has ${count(Math.round(megapixels))} megapixels; at most ${count(Math.floor(limits.maxPicturePixels / 1_000_000))} can be read.`);
  }
  const upright = await sharp(bytes).rotate().toBuffer({ resolveWithObject: true });
  const { width, height } = upright.info;
  const shrink = Math.min(1, OCR_MAX_SIDE / Math.max(width, height));
  const picture = sharp(upright.data).resize(Math.round(width * shrink));
  return { index: 0, width, height, source: "ocr", sourceReason: "picture", ...(await ocrWords(ocr, picture, 1 / shrink)) };
}

export type ReadResult = {
  kind: DocumentKind;
  pages: PageReading[];
  /** NOTE: the PDF the pages were read from, when the file itself had to be converted first; pictures are drawn from it too. */
  rendition?: Uint8Array;
};

/**
 * NOTE: reads a PDF or a picture into pages of words with boxes, using the text layer where it can be trusted and OCR
 * where it cannot. Any other file goes through the converter first, when one was given.
 */
export async function readDocument(bytes: Uint8Array, options: ReadOptions): Promise<ReadResult> {
  let kind = kindOf(bytes);
  let source = bytes;
  let rendition: Uint8Array | undefined;
  if (!kind) {
    const name = options.name ?? "";
    if (!options.converter?.accepts(bytes, name)) throw new UnreadableFile("Only PDF, PNG and JPEG files can be read.");
    rendition = await options.converter.toPdf(bytes, name);
    if (kindOf(rendition) !== "pdf") throw new UnreadableFile("The converter did not return a PDF.");
    source = rendition;
    kind = "pdf";
  }
  const pages: PageReading[] = [];
  const limits = options.limits ?? {};
  if (kind === "image") {
    const page = await readPicture(source, options.ocr, limits);
    pages.push(page);
    options.onPage?.(page, 1);
    return { kind, pages };
  }
  const pdf = await options.openPdf(source);
  try {
    if (limits.maxPages !== undefined && pdf.pageCount > limits.maxPages) {
      throw new UnreadableFile(`This PDF has ${count(pdf.pageCount)} pages; at most ${count(limits.maxPages)} can be read.`);
    }
    for (let index = 0; index < pdf.pageCount; index += 1) {
      const page = await readPdfPage(pdf, index, options);
      pages.push(page);
      options.onPage?.(page, pdf.pageCount);
      await new Promise((resolve) => setImmediate(resolve));
    }
  } finally {
    await pdf.close();
  }
  return { kind, pages, rendition };
}
