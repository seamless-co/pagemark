import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { DocumentSummary, PageReading, Reading } from "pagemark-core";
import sharp, { type Sharp } from "sharp";

import { type OcrEngine, tesseractEngine } from "./ocr.ts";
import { openPdf, type OpenPdf } from "pagemark-engine";
import { kindOf, readDocument } from "./read.ts";

const DATA_DIR = process.env.PAGEMARK_DATA ?? path.resolve(import.meta.dirname, "../../../.data");
const SCALES = [0.25, 0.5, 1, 1.5, 2, 2.5, 3, 4, 6];
const MAX_IMAGE_PIXELS = 24_000_000;
/** CONSTRAINT: WebP cannot hold a side longer than 16383 pixels. */
const MAX_IMAGE_SIDE = 16_000;
const OPEN_PDF_IDLE_MS = 30_000;

export class UnsupportedFile extends Error {}
export class NotFound extends Error {}

const readings = new Map<string, Reading>();
const openPdfs = new Map<string, { pdf: Promise<OpenPdf>; idle: NodeJS.Timeout | null }>();
const drawing = new Map<string, Promise<Buffer>>();
let ocr: OcrEngine = tesseractEngine();

export function useOcrEngine(engine: OcrEngine): void {
  ocr = engine;
}

function folder(id: string): string {
  return path.join(DATA_DIR, id);
}

function sourceFile(reading: Pick<Reading, "id" | "kind">): string {
  return path.join(folder(reading.id), reading.kind === "pdf" ? "source.pdf" : "source.image");
}

function summary(reading: Reading): DocumentSummary {
  const { pages: _pages, ...rest } = reading;
  return rest;
}

export async function loadStoredDocuments(): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  for (const id of await readdir(DATA_DIR)) {
    const file = path.join(folder(id), "reading.json");
    if (!existsSync(file)) continue;
    readings.set(id, JSON.parse(await readFile(file, "utf8")) as Reading);
  }
}

export function listDocuments(): DocumentSummary[] {
  return [...readings.values()].map(summary);
}

export function getReading(id: string): Reading {
  const reading = readings.get(id);
  if (!reading) throw new NotFound(`No document ${id}.`);
  return reading;
}

/** NOTE: a reading without its words: enough to lay the pages out before any of their words arrive. */
export function getOutline(id: string): Reading {
  const reading = getReading(id);
  const pages = reading.pages.map(({ index, width, height, source, sourceReason }) => ({ index, width, height, source, sourceReason, text: "", words: [], lines: [] }));
  return { ...reading, pages };
}

export function getPageReadings(id: string, from: number, count: number): PageReading[] {
  return getReading(id).pages.slice(Math.max(0, from), Math.max(0, from) + Math.max(0, count));
}

async function readInto(reading: Reading, bytes: Uint8Array): Promise<void> {
  try {
    await readDocument(bytes, {
      ocr,
      onPage: (page, pageCount) => {
        reading.pageCount = pageCount;
        reading.pages.push(page);
        reading.pagesRead = reading.pages.length;
      },
    });
    reading.status = "ready";
  } catch (error) {
    console.error(error);
    reading.status = "failed";
    reading.error = error instanceof Error ? error.message : String(error);
  }
  await writeFile(path.join(folder(reading.id), "reading.json"), JSON.stringify(reading));
}

export async function addDocument(name: string, bytes: Uint8Array, options: { reread?: boolean } = {}): Promise<DocumentSummary> {
  const kind = kindOf(bytes);
  if (!kind) throw new UnsupportedFile("Only PDF, PNG and JPEG files can be read.");
  const id = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
  const known = readings.get(id);
  if (known && known.status !== "failed" && !(options.reread && known.status === "ready")) return summary(known);
  const reading: Reading = { id, name, kind, status: "reading", pageCount: 0, pagesRead: 0, pages: [] };
  await mkdir(folder(id), { recursive: true });
  await writeFile(sourceFile(reading), bytes);
  readings.set(id, reading);
  void readInto(reading, bytes);
  return summary(reading);
}

/** NOTE: the file as it was uploaded, for a browser that draws the pages itself. */
export async function sourceBytes(id: string): Promise<{ bytes: Buffer; contentType: string }> {
  const reading = getReading(id);
  return { bytes: await readFile(sourceFile(reading)), contentType: reading.kind === "pdf" ? "application/pdf" : "application/octet-stream" };
}

function borrowPdf(id: string): Promise<OpenPdf> {
  let entry = openPdfs.get(id);
  if (!entry) {
    entry = { pdf: readFile(path.join(folder(id), "source.pdf")).then((bytes) => openPdf(bytes)), idle: null };
    openPdfs.set(id, entry);
  }
  if (entry.idle) clearTimeout(entry.idle);
  const held = entry;
  held.idle = setTimeout(() => {
    openPdfs.delete(id);
    void held.pdf.then((pdf) => pdf.close()).catch(() => undefined);
  }, OPEN_PDF_IDLE_MS);
  return held.pdf;
}

function allowedScale(requested: number, page: { width: number; height: number }, most: number): number {
  const fits = (scale: number) =>
    scale <= most &&
    page.width * scale * page.height * scale <= MAX_IMAGE_PIXELS &&
    Math.max(page.width, page.height) * scale <= MAX_IMAGE_SIDE;
  const wanted = SCALES.find((scale) => scale >= requested) ?? SCALES[SCALES.length - 1] ?? 1;
  const allowed = SCALES.filter((scale) => scale <= wanted && fits(scale));
  return allowed[allowed.length - 1] ?? SCALES[0] ?? 1;
}

async function drawPdfPage(id: string, pageIndex: number, requested: number): Promise<{ scale: number; draw: () => Sharp }> {
  const pdf = await borrowPdf(id);
  if (pageIndex >= pdf.pageCount) throw new NotFound(`No page ${pageIndex}.`);
  const scale = allowedScale(requested, pdf.pageSize(pageIndex), Number.POSITIVE_INFINITY);
  return {
    scale,
    draw: () => {
      const raster = pdf.drawPage(pageIndex, scale);
      return sharp(raster.rgba, { raw: { width: raster.width, height: raster.height, channels: 4 } });
    },
  };
}

/** NOTE: a picture is never drawn larger than it is, since that adds bytes and no detail. */
async function drawPicture(reading: Reading, pageIndex: number, requested: number): Promise<{ scale: number; draw: () => Sharp }> {
  const page = reading.pages[pageIndex];
  if (!page) throw new NotFound(`No page ${pageIndex}.`);
  const scale = allowedScale(requested, page, 1);
  return { scale, draw: () => sharp(sourceFile(reading)).rotate().resize(Math.max(1, Math.round(page.width * scale))) };
}

export async function pageImage(id: string, pageIndex: number, requestedScale: number): Promise<Buffer> {
  const reading = getReading(id);
  if (!Number.isInteger(pageIndex) || pageIndex < 0) throw new NotFound(`No page ${pageIndex}.`);
  const requested = Number.isFinite(requestedScale) ? requestedScale : 1;
  const { scale, draw } = reading.kind === "pdf" ? await drawPdfPage(id, pageIndex, requested) : await drawPicture(reading, pageIndex, requested);
  const file = path.join(folder(id), `page-${pageIndex}@${scale}.webp`);
  if (existsSync(file)) return readFile(file);
  const running = drawing.get(file);
  if (running) return running;
  const encode = (async () => {
    const image = await draw().webp({ quality: 90, effort: 2 }).toBuffer();
    await writeFile(file, image);
    return image;
  })();
  drawing.set(file, encode);
  try {
    return await encode;
  } finally {
    drawing.delete(file);
  }
}
