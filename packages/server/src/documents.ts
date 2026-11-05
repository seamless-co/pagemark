import { createHash } from "node:crypto";

import type { Box, DocumentSummary, PageReading, Reading } from "pagemark-core";
import { type Converter, EngineStopped, type OcrEngine, type OpenPdf, type PdfEngine } from "pagemark-reader";
import { kindOf, readDocument, UnreadableFile } from "pagemark-reader/pipeline";
import sharp, { type Sharp } from "sharp";

import type { Store } from "./store.ts";

const SCALES = [0.25, 0.5, 1, 1.5, 2, 2.5, 3, 4, 6];
const MAX_IMAGE_PIXELS = 24_000_000;
/** CONSTRAINT: WebP cannot hold a side longer than 16383 pixels. */
const MAX_IMAGE_SIDE = 16_000;
/** NOTE: one part of a page is small by design: the pixels of a large screen, and no more however sharp it is asked for. */
const MAX_PART_PIXELS = 4_000_000;
const MAX_PART_SCALE = 64;
/** NOTE: a box worked out from rounded numbers may end a hair past the page's edge. */
const EDGE_SLACK = 0.01;
const OPEN_PDF_IDLE_MS = 30_000;
const READING = "reading.json";
/** NOTE: the PDF a document's pages are drawn from: the upload itself, or its converted rendition. */
const PDF = "source.pdf";
const PICTURE = "source.image";
const ORIGINAL = "original";

export class UnsupportedFile extends Error {}
export class NotFound extends Error {}
export class BadRequest extends Error {}

/** NOTE: what keeps one caller from using up the machine. Each has a default, so leaving them out is not the same as having none. */
export type DocumentLimits = {
  maxPages?: number;
  maxPicturePixels?: number;
  /** NOTE: uploads past this many wait their turn, shown as being read, so a burst of scans cannot hold every page picture in memory at once. */
  maxReadingsAtOnce?: number;
};

const DEFAULT_LIMITS: Required<DocumentLimits> = { maxPages: 2000, maxPicturePixels: 50_000_000, maxReadingsAtOnce: 2 };

/** NOTE: what the server is handed; it imports none of these itself. */
export type DocumentsOptions = {
  store: Store;
  openPdf: PdfEngine;
  ocr: OcrEngine;
  converter?: Converter;
  limits?: DocumentLimits;
  /** NOTE: whether a scan's earlier OCR is believed ("keep", the reader's own default) or the picture is read again ("reread"). */
  scanLayers?: "keep" | "reread";
};

export type Documents = {
  load(): Promise<void>;
  list(): DocumentSummary[];
  reading(id: string): Reading;
  /** NOTE: a reading without its words: enough to lay the pages out before any of their words arrive. */
  outline(id: string): Reading;
  pageReadings(id: string, from: number, count: number): PageReading[];
  add(name: string, bytes: Uint8Array, options?: { reread?: boolean }): Promise<DocumentSummary>;
  pageImage(id: string, page: number, scale: number): Promise<Uint8Array>;
  /**
   * NOTE: one box of a page drawn at exactly `scale` pixels per page unit, for a caller that looks closer than a whole
   * page's picture lets it. It is drawn when asked for and not kept, since there is no end to the boxes a page has.
   */
  pagePart(id: string, page: number, scale: number, box: Box): Promise<Uint8Array>;
  /** NOTE: the PDF or picture the pages are drawn from, for a browser that draws them itself. */
  source(id: string): Promise<{ bytes: Uint8Array; contentType: string }>;
};

function summary(reading: Reading): DocumentSummary {
  const { pages: _pages, ...rest } = reading;
  return rest;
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

export function createDocuments({ store, openPdf, ocr, converter, limits: asked, scanLayers }: DocumentsOptions): Documents {
  const limits = { ...DEFAULT_LIMITS, ...asked };
  const readings = new Map<string, Reading>();
  const waiting: Array<() => void> = [];
  let readingNow = 0;

  /** INVARIANT: a finished reading hands its place straight to the one that waited longest, so the count never passes the limit in between. */
  const inTurn = async (work: () => Promise<void>): Promise<void> => {
    if (readingNow >= limits.maxReadingsAtOnce) await new Promise<void>((resolve) => waiting.push(resolve));
    else readingNow += 1;
    try {
      await work();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else readingNow -= 1;
    }
  };
  const openPdfs = new Map<string, { pdf: Promise<OpenPdf>; idle: NodeJS.Timeout | null }>();
  const drawing = new Map<string, Promise<Uint8Array>>();

  const reading = (id: string): Reading => {
    const found = readings.get(id);
    if (!found) throw new NotFound(`No document ${id}.`);
    return found;
  };

  const stored = async (id: string, key: string): Promise<Uint8Array> => {
    const bytes = await store.get(id, key);
    if (!bytes) throw new NotFound(`Document ${id} has no ${key}.`);
    return bytes;
  };

  const readInto = async (entry: Reading, bytes: Uint8Array): Promise<void> => {
    try {
      const result = await readDocument(bytes, {
        openPdf,
        ocr,
        converter,
        limits: { maxPages: limits.maxPages, maxPicturePixels: limits.maxPicturePixels },
        scanLayers,
        name: entry.name,
        onPage: (page, pageCount) => {
          entry.pageCount = pageCount;
          entry.pages.push(page);
          entry.pagesRead = entry.pages.length;
        },
      });
      entry.kind = result.kind;
      if (result.rendition) {
        await store.put(entry.id, ORIGINAL, bytes);
        await store.put(entry.id, PDF, result.rendition);
      } else {
        await store.put(entry.id, result.kind === "pdf" ? PDF : PICTURE, bytes);
      }
      entry.status = "ready";
    } catch (error) {
      if (!(error instanceof UnreadableFile) && !(error instanceof EngineStopped)) console.error(error);
      entry.status = "failed";
      entry.error = error instanceof Error ? error.message : String(error);
    }
    await store.put(entry.id, READING, new TextEncoder().encode(JSON.stringify(entry)));
  };

  const dropPdf = (id: string) => {
    const entry = openPdfs.get(id);
    if (!entry) return;
    if (entry.idle) clearTimeout(entry.idle);
    openPdfs.delete(id);
    void entry.pdf.then((pdf) => pdf.close()).catch(() => undefined);
  };

  const borrowPdf = (id: string): Promise<OpenPdf> => {
    let entry = openPdfs.get(id);
    if (!entry) {
      entry = { pdf: stored(id, PDF).then((bytes) => openPdf(bytes)), idle: null };
      openPdfs.set(id, entry);
      entry.pdf.catch(() => dropPdf(id));
    }
    if (entry.idle) clearTimeout(entry.idle);
    entry.idle = setTimeout(() => dropPdf(id), OPEN_PDF_IDLE_MS);
    return entry.pdf;
  };

  const drawPdfPage = async (id: string, pageIndex: number, requested: number): Promise<{ scale: number; draw: () => Promise<Sharp> }> => {
    const pdf = await borrowPdf(id);
    if (pageIndex >= pdf.pageCount) throw new NotFound(`No page ${pageIndex}.`);
    const scale = allowedScale(requested, await pdf.pageSize(pageIndex), Number.POSITIVE_INFINITY);
    return {
      scale,
      draw: async () => {
        const raster = await pdf.drawPage(pageIndex, scale);
        return sharp(raster.rgba, { raw: { width: raster.width, height: raster.height, channels: 4 } });
      },
    };
  };

  /** NOTE: a picture is never drawn larger than it is, since that adds bytes and no detail. */
  const drawPicture = async (entry: Reading, pageIndex: number, requested: number): Promise<{ scale: number; draw: () => Promise<Sharp> }> => {
    const page = entry.pages[pageIndex];
    if (!page) throw new NotFound(`No page ${pageIndex}.`);
    const scale = allowedScale(requested, page, 1);
    return { scale, draw: async () => sharp(await stored(entry.id, PICTURE)).rotate().resize(Math.max(1, Math.round(page.width * scale))) };
  };

  const pageImage = async (id: string, pageIndex: number, requestedScale: number): Promise<Uint8Array> => {
    const entry = reading(id);
    if (!Number.isInteger(pageIndex) || pageIndex < 0) throw new NotFound(`No page ${pageIndex}.`);
    const requested = Number.isFinite(requestedScale) ? requestedScale : 1;
    const { scale, draw } = entry.kind === "pdf" ? await drawPdfPage(id, pageIndex, requested) : await drawPicture(entry, pageIndex, requested);
    const key = `page-${pageIndex}@${scale}.webp`;
    const kept = await store.get(id, key);
    if (kept) return kept;
    const running = drawing.get(`${id}/${key}`);
    if (running) return running;
    const encode = (async () => {
      const image = await (await draw()).webp({ quality: 90, effort: 2 }).toBuffer();
      await store.put(id, key, image);
      return image;
    })();
    drawing.set(`${id}/${key}`, encode);
    try {
      return await encode;
    } finally {
      drawing.delete(`${id}/${key}`);
    }
  };

  const pagePart = async (id: string, pageIndex: number, scale: number, box: Box): Promise<Uint8Array> => {
    const entry = reading(id);
    const page = Number.isInteger(pageIndex) ? entry.pages[pageIndex] : undefined;
    if (!page) throw new NotFound(`No page ${pageIndex}.`);
    if (!(scale > 0) || scale > MAX_PART_SCALE) throw new BadRequest(`A part of a page is drawn at a \`scale\` above 0 and up to ${MAX_PART_SCALE}.`);
    if (box.x < -EDGE_SLACK || box.y < -EDGE_SLACK || box.x + box.width > page.width + EDGE_SLACK || box.y + box.height > page.height + EDGE_SLACK) {
      throw new BadRequest(`The box lies outside the page, which is ${page.width} units wide and ${page.height} high.`);
    }
    const width = Math.max(1, Math.round(box.width * scale));
    const height = Math.max(1, Math.round(box.height * scale));
    if (width * height > MAX_PART_PIXELS) {
      throw new BadRequest(
        `A part of a page is drawn up to ${MAX_PART_PIXELS / 1_000_000} megapixels, and this box at this scale is ${((width * height) / 1_000_000).toFixed(1)}. Ask for a smaller box or a lower scale.`,
      );
    }
    if (entry.kind === "pdf") {
      const raster = await (await borrowPdf(id)).drawPage(pageIndex, scale, box);
      return sharp(raster.rgba, { raw: { width: raster.width, height: raster.height, channels: 4 } }).webp({ quality: 90, effort: 2 }).toBuffer();
    }
    const left = Math.min(Math.max(0, Math.round(box.x)), page.width - 1);
    const top = Math.min(Math.max(0, Math.round(box.y)), page.height - 1);
    const cut = { left, top, width: Math.min(Math.max(1, Math.round(box.width)), page.width - left), height: Math.min(Math.max(1, Math.round(box.height)), page.height - top) };
    return sharp(await stored(id, PICTURE)).rotate().extract(cut).resize(width, height, { fit: "fill" }).webp({ quality: 90, effort: 2 }).toBuffer();
  };

  /** NOTE: a stopped engine answers nothing more, so it is let go and the next request opens the file afresh. */
  const afresh = async <T>(id: string, draw: () => Promise<T>): Promise<T> => {
    try {
      return await draw();
    } catch (error) {
      if (error instanceof EngineStopped) dropPdf(id);
      throw error;
    }
  };

  return {
    reading,

    async load() {
      for (const id of await store.ids()) {
        const bytes = await store.get(id, READING);
        if (bytes) readings.set(id, JSON.parse(new TextDecoder().decode(bytes)) as Reading);
      }
    },

    list: () => [...readings.values()].map(summary),

    outline(id) {
      const entry = reading(id);
      const pages = entry.pages.map(({ index, width, height, source, sourceReason, hiddenWords }) => ({ index, width, height, source, sourceReason, hiddenWords, text: "", words: [], lines: [] }));
      return { ...entry, pages };
    },

    pageReadings: (id, from, count) => reading(id).pages.slice(Math.max(0, from), Math.max(0, from) + Math.max(0, count)),

    async add(name, bytes, options = {}) {
      if (!kindOf(bytes) && !converter?.accepts(bytes, name)) throw new UnsupportedFile("Only PDF, PNG and JPEG files can be read.");
      const id = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
      const known = readings.get(id);
      if (known && known.status !== "failed" && !(options.reread && known.status === "ready")) return summary(known);
      const entry: Reading = { id, name, kind: "pdf", status: "reading", pageCount: 0, pagesRead: 0, pages: [] };
      readings.set(id, entry);
      void inTurn(() => readInto(entry, bytes));
      return summary(entry);
    },

    pageImage: (id, pageIndex, requestedScale) => afresh(id, () => pageImage(id, pageIndex, requestedScale)),

    pagePart: (id, pageIndex, scale, box) => afresh(id, () => pagePart(id, pageIndex, scale, box)),

    async source(id) {
      const entry = reading(id);
      return entry.kind === "pdf" ? { bytes: await stored(id, PDF), contentType: "application/pdf" } : { bytes: await stored(id, PICTURE), contentType: "application/octet-stream" };
    },
  };
}
