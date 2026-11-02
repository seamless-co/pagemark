import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

import { Hono } from "hono";
import { compress } from "hono/compress";
import { compareReadings, findQuote } from "pagemark-core";

import { type Documents, NotFound, UnsupportedFile } from "./documents.ts";

const KEEP_FOREVER = "public, max-age=31536000, immutable";

/** NOTE: the HTTP face of a set of documents; it holds no state of its own. */
export function createApp(documents: Documents): Hono {
  const app = new Hono();

  app.use("/api/*", compress());

  app.onError((error, context) => {
    if (error instanceof NotFound) return context.json({ error: error.message }, 404);
    if (error instanceof UnsupportedFile) return context.json({ error: error.message }, 415);
    console.error(error);
    return context.json({ error: error.message }, 500);
  });

  app.get("/api/documents", (context) => context.json(documents.list()));

  app.post("/api/documents", async (context) => {
    const name = context.req.query("name") ?? "document.pdf";
    const bytes = new Uint8Array(await context.req.arrayBuffer());
    return context.json(await documents.add(name, bytes, { reread: context.req.query("reread") === "1" }), 201);
  });

  app.get("/api/documents/:id", (context) => context.json(documents.outline(context.req.param("id"))));

  app.get("/api/documents/:id/file", async (context) => {
    const { bytes, contentType } = await documents.source(context.req.param("id"));
    return context.body(new Uint8Array(bytes), 200, { "Content-Type": contentType, "Cache-Control": KEEP_FOREVER });
  });

  /** NOTE: the engine a browser needs to draw pages itself, served here so it travels compressed and is cached after the first document. */
  app.get("/api/engine/pdfium.wasm", async (context) => {
    const file = createRequire(import.meta.url).resolve("@hyzyla/pdfium/pdfium.wasm");
    return context.body(new Uint8Array(await readFile(file)), 200, { "Content-Type": "application/wasm", "Cache-Control": "public, max-age=604800" });
  });

  app.get("/api/documents/:id/reading", (context) => context.json(documents.reading(context.req.param("id"))));

  app.get("/api/documents/:id/pages", (context) =>
    context.json(documents.pageReadings(context.req.param("id"), Number(context.req.query("from") ?? 0), Number(context.req.query("count") ?? 10))),
  );

  /** NOTE: for a caller that is not a browser: where each quote occurs, as boxes in page units. */
  app.post("/api/documents/:id/find", async (context) => {
    const { quotes } = (await context.req.json()) as { quotes: string[] };
    const { pages } = documents.reading(context.req.param("id"));
    return context.json(quotes.map((quote) => ({ quote, matches: findQuote(pages, quote) })));
  });

  app.get("/api/compare", (context) => {
    const before = documents.reading(context.req.query("before") ?? "");
    const after = documents.reading(context.req.query("after") ?? "");
    return context.json(compareReadings(before.pages, after.pages));
  });

  app.get("/api/documents/:id/pages/:page/image", async (context) => {
    const image = await documents.pageImage(context.req.param("id"), Number(context.req.param("page")), Number(context.req.query("scale") ?? 1));
    return context.body(new Uint8Array(image), 200, { "Content-Type": "image/webp", "Cache-Control": KEEP_FOREVER });
  });

  return app;
}
