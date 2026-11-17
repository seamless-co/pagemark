import { openPdf } from "pagemark-engine";
import { serve, webPort } from "pagemark-engine/remote";
import { type OpenPdf, readLayerPage } from "pagemark-reader";

import { pictureWriter } from "./picture-format.ts";
import type { WorkerEngine } from "./worker-engine.ts";

/**
 * NOTE: PDFium's calls block until they finish, so the engine lives here, off the page's own thread, and the page stays
 * responsive while a page is drawn.
 */
let pdf: OpenPdf | null = null;

const writePicture = pictureWriter();

const opened = (): OpenPdf => {
  if (!pdf) throw new Error("No document is open.");
  return pdf;
};

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

const engine: WorkerEngine = {
  async open(data, wasmUrl) {
    const wasmBinary = await (await fetch(wasmUrl)).arrayBuffer();
    pdf = await openPdf(new Uint8Array(data), { wasmBinary });
    const pages = [];
    for (let index = 0; index < pdf.pageCount; index += 1) {
      const size = await pdf.pageSize(index);
      pages.push({ width: round(size.width), height: round(size.height) });
    }
    return pages;
  },

  async draw(page, scale, part) {
    const raster = await opened().drawPage(page, scale, part);
    const canvas = new OffscreenCanvas(raster.width, raster.height);
    const pixels = new ImageData(new Uint8ClampedArray(raster.rgba.buffer as ArrayBuffer, raster.rgba.byteOffset, raster.rgba.byteLength), raster.width, raster.height);
    canvas.getContext("2d")?.putImageData(pixels, 0, 0);
    return writePicture(canvas);
  },

  async read(page) {
    const read = await readLayerPage(opened(), page);
    if (read.isTrusted) return { reading: read.reading, isTrusted: true };
    const links = read.links.length > 0 ? { links: read.links } : {};
    return { reading: { ...read.size, source: "layer", unread: read.reason, ...links, text: "", words: [], lines: [] }, isTrusted: false, reason: read.reason };
  },
};

serve(webPort(self as unknown as Parameters<typeof webPort>[0]), engine);
