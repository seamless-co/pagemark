import { openPdf } from "pagemark-engine";
import { layerWords, type OpenPdf, trustLayer } from "pagemark-reader";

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
    const raster = await pdf.drawPage(request.page, request.scale);
    const canvas = new OffscreenCanvas(raster.width, raster.height);
    const pixels = new ImageData(new Uint8ClampedArray(raster.rgba.buffer as ArrayBuffer, raster.rgba.byteOffset, raster.rgba.byteLength), raster.width, raster.height);
    canvas.getContext("2d")?.putImageData(pixels, 0, 0);
    return { kind: "draw", picture: await canvas.convertToBlob({ type: "image/webp", quality: 0.9 }) };
  }
  if (request.kind === "read") {
    const page = await pdf.readPage(request.page);
    const layer = layerWords(page);
    const trust = trustLayer(page, layer.words);
    return {
      kind: "read",
      reading: { index: request.page, width: round(page.width), height: round(page.height), source: "layer", ...layer },
      isTrusted: trust.isTrusted,
      reason: trust.isTrusted ? undefined : trust.reason,
    };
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
