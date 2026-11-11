import { parentPort } from "node:worker_threads";

import type { OpenPdf } from "pagemark-reader";

import type { EngineThread } from "./engine-thread.ts";
import { openPdf } from "./pdfium.ts";
import { nodePort, serve, transfer } from "./remote.ts";

let pdf: OpenPdf | null = null;

const opened = (): OpenPdf => {
  if (!pdf) throw new Error("No file is open.");
  return pdf;
};

const engine: EngineThread = {
  async open(data) {
    pdf = await openPdf(data);
    return { pageCount: pdf.pageCount };
  },
  pageSize: async (index) => opened().pageSize(index),
  readPage: async (index) => opened().readPage(index),
  /** NOTE: a picture's pixels are handed across, which costs nothing, where a copy would cost the whole picture again. */
  async drawPage(index, scale, part) {
    const raster = await opened().drawPage(index, scale, part);
    return transfer(raster, [raster.rgba.buffer as ArrayBuffer]);
  },
};

if (parentPort) serve(nodePort(parentPort), engine);
