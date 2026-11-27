import path from "node:path";

import { serve } from "@hono/node-server";
import { isolatedEngine } from "pagemark-engine/isolated";
import { tesseractEngine } from "pagemark-ocr-tesseract";

import { createDocuments } from "./documents.ts";
import { createApp } from "./http.ts";
import { folderStore } from "./store.ts";

/** NOTE: a limit from the environment, or undefined so the library's own default applies. */
function limit(name: string, unit = 1): number | undefined {
  const value = Number(process.env[name]);
  return process.env[name] !== undefined && Number.isFinite(value) && value > 0 ? value * unit : undefined;
}

/** NOTE: the one place that chooses the engines, the storage and the limits; everything else is handed them. */
const port = Number(process.env.PAGEMARK_PORT ?? 8787);
const documents = createDocuments({
  store: folderStore(process.env.PAGEMARK_DATA ?? path.resolve(import.meta.dirname, "../../../.data")),
  openPdf: isolatedEngine({ timeoutMs: limit("PAGEMARK_ENGINE_SECONDS", 1000), memoryLimit: limit("PAGEMARK_ENGINE_MEMORY_MB", 1_000_000) }),
  ocr: tesseractEngine(process.env.PAGEMARK_OCR_LANGUAGE ?? "eng"),
  scanLayers: process.env.PAGEMARK_SCAN_LAYERS === "reread" ? "reread" : "keep",
  limits: {
    maxPages: limit("PAGEMARK_MAX_PAGES"),
    maxPicturePixels: limit("PAGEMARK_MAX_PICTURE_MEGAPIXELS", 1_000_000),
    maxReadingsAtOnce: limit("PAGEMARK_MAX_READINGS"),
  },
});

await documents.load();
serve({ fetch: createApp(documents, { maxUploadBytes: limit("PAGEMARK_MAX_UPLOAD_MB", 1_000_000) }).fetch, port }, () => {
  console.log(`pagemark server on http://localhost:${port}`);
});
