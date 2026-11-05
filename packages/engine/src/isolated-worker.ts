import { parentPort } from "node:worker_threads";

import type { OpenPdf } from "pagemark-reader";

import type { Call, Reply } from "./isolated-messages.ts";
import { openPdf } from "./pdfium.ts";

let pdf: OpenPdf | null = null;

async function answer(call: Call): Promise<{ value: unknown; transfer?: ArrayBuffer[] }> {
  if (call.kind === "open") {
    pdf = await openPdf(call.data);
    return { value: { pageCount: pdf.pageCount } };
  }
  if (!pdf) throw new Error("No file is open.");
  if (call.kind === "size") return { value: await pdf.pageSize(call.index) };
  if (call.kind === "read") return { value: await pdf.readPage(call.index) };
  const raster = await pdf.drawPage(call.index, call.scale, call.part);
  return { value: raster, transfer: [raster.rgba.buffer as ArrayBuffer] };
}

parentPort?.on("message", (call: Call) => {
  answer(call).then(
    ({ value, transfer }) => parentPort?.postMessage({ id: call.id, value } satisfies Reply, transfer ?? []),
    (error: unknown) => parentPort?.postMessage({ id: call.id, error: error instanceof Error ? error.message : String(error) } satisfies Reply),
  );
});
