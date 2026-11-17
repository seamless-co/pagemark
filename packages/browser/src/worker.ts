import { openPdf } from "pagemark-engine";
import { serve, webPort } from "pagemark-engine/remote";
import { type OpenPdf, type PdfRaster, readLayerPage } from "pagemark-reader";

import { blobPieces } from "./blob-pieces.ts";
import type { WorkerEngine } from "./worker-engine.ts";

/**
 * NOTE: PDFium's calls block until they finish, so the engine lives here, off the page's own thread, and the page stays
 * responsive while a page is drawn.
 */
let pdf: OpenPdf | null = null;

const opened = (): OpenPdf => {
  if (!pdf) throw new Error("No document is open.");
  return pdf;
};

function paint(raster: PdfRaster): OffscreenCanvas {
  const canvas = new OffscreenCanvas(raster.width, raster.height);
  const pixels = new ImageData(new Uint8ClampedArray(raster.rgba.buffer as ArrayBuffer, raster.rgba.byteOffset, raster.rgba.byteLength), raster.width, raster.height);
  canvas.getContext("2d")?.putImageData(pixels, 0, 0);
  return canvas;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

const engine: WorkerEngine = {
  async open(file, wasmUrl) {
    const wasmBinary = await (await fetch(wasmUrl)).arrayBuffer();
    pdf = await openPdf(blobPieces(file), { wasmBinary });
    const pages = [];
    for (let index = 0; index < pdf.pageCount; index += 1) {
      const size = await pdf.pageSize(index);
      pages.push({ width: round(size.width), height: round(size.height) });
    }
    return pages;
  },

  async draw(page, scale, part) {
    const drawn = opened();
    /**
     * NOTE: painted from the engine's own memory where it lends the page, so no copy of its pixels is left for the
     * worker to collect: a busy worker puts that off, and a reader zooming or scrolling would leave dozens waiting.
     */
    const canvas = drawn.withDrawnPage ? drawn.withDrawnPage(page, scale, part, paint) : paint(await drawn.drawPage(page, scale, part));
    /** NOTE: a browser that cannot write WebP, as Safari, writes PNG, which for a page of text is smaller than JPEG and loses nothing. */
    return canvas.convertToBlob({ type: "image/webp", quality: 0.9 });
  },

  async read(page) {
    const read = await readLayerPage(opened(), page);
    if (read.isTrusted) return { reading: read.reading, isTrusted: true };
    const links = read.links.length > 0 ? { links: read.links } : {};
    return { reading: { ...read.size, source: "layer", unread: read.reason, ...links, text: "", words: [], lines: [] }, isTrusted: false, reason: read.reason };
  },
};

serve(webPort(self as unknown as Parameters<typeof webPort>[0]), engine);
