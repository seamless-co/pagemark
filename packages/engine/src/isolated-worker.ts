import { callerPort } from "./caller-port.ts";
import type { EngineThread } from "./engine-thread.ts";
import { type LendingPdf, openPdf } from "./pdfium.ts";
import { serve, transfer } from "./remote.ts";

let pdf: LendingPdf | null = null;

const opened = (): LendingPdf => {
  if (!pdf) throw new Error("No file is open.");
  return pdf;
};

const engine: EngineThread = {
  async open(data, limits) {
    pdf = await openPdf(data, limits);
    return { pageCount: pdf.pageCount };
  },
  pageSize: async (index) => opened().pageSize(index),
  readPage: async (index) => opened().readPage(index),
  readText: async (index) => opened().readText(index),
  /** NOTE: a picture's pixels are handed across, which costs nothing, where a copy would cost the whole picture again. */
  async drawPage(index, scale, part) {
    const raster = await opened().drawPage(index, scale, part);
    return transfer(raster, [raster.rgba.buffer as ArrayBuffer]);
  },
};

serve(callerPort(), engine);
