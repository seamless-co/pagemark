import path from "node:path";

import { serve } from "@hono/node-server";
import { openPdf } from "pagemark-engine";
import { tesseractEngine } from "pagemark-ocr-tesseract";

import { createDocuments } from "./documents.ts";
import { createApp } from "./http.ts";
import { folderStore } from "./store.ts";

/** NOTE: the one place that chooses the engines and the storage; everything else is handed them. */
const port = Number(process.env.PAGEMARK_PORT ?? 8787);
const documents = createDocuments({
  store: folderStore(process.env.PAGEMARK_DATA ?? path.resolve(import.meta.dirname, "../../../.data")),
  openPdf,
  ocr: tesseractEngine(process.env.PAGEMARK_OCR_LANGUAGE ?? "eng"),
});

await documents.load();
serve({ fetch: createApp(documents).fetch, port }, () => {
  console.log(`pagemark server on http://localhost:${port}`);
});
