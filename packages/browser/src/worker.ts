import { openPdf } from "pagemark-engine";
import { type OpenPdf, readLayerPage } from "pagemark-reader";

import type { Answer, Request } from "./messages.ts";

/**
 * NOTE: PDFium's calls block until they finish, so the engine lives here, off the page's own thread, and the page stays
 * responsive while a page is drawn.
 */
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<Request>) => void) | null;
  postMessage(answer: Answer): void;
};

let pdf: OpenPdf | null = null;

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

async function answer(request: Request): Promise<Answer["result"]> {
  if (request.kind === "open") {
    const wasmBinary = await (await fetch(request.wasmUrl)).arrayBuffer();
    pdf = await openPdf(new Uint8Array(request.data), { wasmBinary });
    const pages = [];
    for (let index = 0; index < pdf.pageCount; index += 1) {
      const size = await pdf.pageSize(index);
      pages.push({ width: round(size.width), height: round(size.height) });
    }
    return { kind: "open", pages };
  }
  if (!pdf) throw new Error("No document is open.");
  if (request.kind === "draw") {
    const raster = await pdf.drawPage(request.page, request.scale, request.part);
    const canvas = new OffscreenCanvas(raster.width, raster.height);
    const pixels = new ImageData(new Uint8ClampedArray(raster.rgba.buffer as ArrayBuffer, raster.rgba.byteOffset, raster.rgba.byteLength), raster.width, raster.height);
    canvas.getContext("2d")?.putImageData(pixels, 0, 0);
    return { kind: "draw", picture: await canvas.convertToBlob({ type: "image/webp", quality: 0.9 }) };
  }
  if (request.kind === "read") {
    const page = await readLayerPage(pdf, request.page);
    if (page.isTrusted) return { kind: "read", reading: page.reading, isTrusted: true };
    const links = page.links.length > 0 ? { links: page.links } : {};
    return { kind: "read", reading: { ...page.size, source: "layer", unread: page.reason, ...links, text: "", words: [], lines: [] }, isTrusted: false, reason: page.reason };
  }
  await pdf.close();
  pdf = null;
  return { kind: "close" };
}

scope.onmessage = (event) => {
  const request = event.data;
  answer(request).then(
    (result) => scope.postMessage({ id: request.id, result }),
    (error: unknown) => scope.postMessage({ id: request.id, error: error instanceof Error ? error.message : String(error) }),
  );
};
