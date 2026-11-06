import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { compress } from "hono/compress";
import { type Box, compareParagraphs, compareReadings, findQuote, hiddenRuns, matchParts, type PageReading, readRegion } from "pagemark-core";

import { EngineStopped } from "pagemark-reader";

import { BadRequest, type Documents, NotFound, UnsupportedFile } from "./documents.ts";
import { drawMarks, parsePictureMarks, type PictureMark } from "./picture-marks.ts";

const KEEP_FOREVER = "public, max-age=31536000, immutable";
const MAX_QUOTES = 200;
const DEFAULT_MAX_UPLOAD_BYTES = 50_000_000;
const MAX_QUESTION_BYTES = 1_000_000;

export type AppOptions = {
  /** NOTE: a larger file is refused as it arrives, so it is never held in memory whole. */
  maxUploadBytes?: number;
};

function sizeOf(bytes: number): string {
  return bytes >= 1_000_000 ? `${Math.round(bytes / 1_000_000)} MB` : `${Math.round(bytes / 1000)} KB`;
}

function atMost(bytes: number, what: string) {
  return bodyLimit({ maxSize: bytes, onError: (context) => context.json({ error: `${what} can be at most ${sizeOf(bytes)}.` }, 413) });
}
/** NOTE: a marked page image is made to be looked at, so it is drawn at twice the page's size unless asked otherwise. */
const MARKED_SCALE = 2;

function quotesFrom(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((quote) => typeof quote === "string")) throw new BadRequest("`quotes` must be a list of text.");
  if (value.length > MAX_QUOTES) throw new BadRequest(`At most ${MAX_QUOTES} quotes can be asked for at once.`);
  return value;
}

async function bodyOf(context: Context): Promise<Record<string, unknown>> {
  const body: unknown = await context.req.json().catch(() => undefined);
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new BadRequest("The body must be a JSON object.");
  return body as Record<string, unknown>;
}

const BOX_SIDES = ["x", "y", "width", "height"];

function boxFrom(context: Context): Box {
  const side = (name: string) => {
    const text = context.req.query(name);
    return text === undefined || text.trim() === "" ? Number.NaN : Number(text);
  };
  const box = { x: side("x"), y: side("y"), width: side("width"), height: side("height") };
  if (!Object.values(box).every(Number.isFinite) || box.width <= 0 || box.height <= 0) {
    throw new BadRequest("A box needs numbers for x, y, width and height, in page units, with a width and a height above 0.");
  }
  return box;
}

function scaleFrom(context: Context, otherwise: number): number {
  const text = context.req.query("scale");
  if (text === undefined) return otherwise;
  const scale = Number(text);
  if (text.trim() === "" || !Number.isFinite(scale) || scale <= 0) throw new BadRequest("`scale` must be a number above 0.");
  return scale;
}

/** NOTE: the HTTP face of a set of documents; it holds no state of its own. */
export function createApp(documents: Documents, options: AppOptions = {}): Hono {
  const app = new Hono();
  const file = atMost(options.maxUploadBytes ?? DEFAULT_MAX_UPLOAD_BYTES, "A file");
  const question = atMost(MAX_QUESTION_BYTES, "A request");

  app.use("/api/*", compress());

  const pageOf = (context: Context): PageReading => {
    const index = Number(context.req.param("page"));
    const page = Number.isInteger(index) ? documents.reading(context.req.param("id") ?? "").pages[index] : undefined;
    if (!page) throw new NotFound(`No page ${context.req.param("page")}.`);
    return page;
  };

  const marked = async (context: Context, quotes: ReadonlyArray<string>, own: ReadonlyArray<PictureMark>) => {
    const page = pageOf(context);
    const scale = scaleFrom(context, MARKED_SCALE);
    const { pages } = documents.reading(context.req.param("id") ?? "");
    const found = quotes.flatMap((quote, order) =>
      findQuote(pages, quote)
        .flatMap(matchParts)
        .filter((part) => part.page === page.index)
        .map((part): PictureMark => ({ rects: part.rects, label: order + 1 })),
    );
    const marks = [...own, ...found];
    const plain = await documents.pageImage(context.req.param("id") ?? "", page.index, scale);
    const drawn = await drawMarks(
      plain,
      page,
      marks,
      page.words.map((word) => word.box),
    );
    return context.body(new Uint8Array(drawn.image), 200, {
      "Content-Type": "image/webp",
      "Pagemark-Scale": String(drawn.scale),
      "Pagemark-Marks": String(marks.length),
    });
  };

  app.onError((error, context) => {
    if (error instanceof BadRequest) return context.json({ error: error.message }, 400);
    if (error instanceof NotFound) return context.json({ error: error.message }, 404);
    if (error instanceof UnsupportedFile) return context.json({ error: error.message }, 415);
    if (error instanceof EngineStopped) return context.json({ error: error.message }, 504);
    console.error(error);
    return context.json({ error: error.message }, 500);
  });

  app.get("/api/documents", (context) => context.json(documents.list()));

  app.post("/api/documents", file, async (context) => {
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
  app.post("/api/documents/:id/find", question, async (context) => {
    const quotes = quotesFrom((await bodyOf(context)).quotes);
    const { pages } = documents.reading(context.req.param("id"));
    return context.json(quotes.map((quote) => ({ quote, matches: findQuote(pages, quote) })));
  });

  /** NOTE: for a caller that is not a browser: what the document says that a reader cannot see, with where and why. */
  app.get("/api/documents/:id/hidden", (context) => context.json(hiddenRuns(documents.reading(context.req.param("id")).pages)));

  /**
   * NOTE: what changed between two documents. By `word`, the default, each run of words that differs is a change; by
   * `paragraph`, every difference inside a paragraph is one change, with the paragraph's wording before and after.
   */
  app.get("/api/compare", (context) => {
    const before = documents.reading(context.req.query("before") ?? "");
    const after = documents.reading(context.req.query("after") ?? "");
    const by = context.req.query("by") ?? "word";
    if (by !== "word" && by !== "paragraph") throw new BadRequest("`by` must be `word` or `paragraph`.");
    return context.json(by === "paragraph" ? compareParagraphs(before.pages, after.pages) : compareReadings(before.pages, after.pages));
  });

  /** NOTE: for a caller that is not a browser: what was read inside a box on a page. */
  app.get("/api/documents/:id/pages/:page/region", (context) => {
    const page = pageOf(context);
    const box = boxFrom(context);
    return context.json({ page: page.index, box, ...readRegion(page, box) });
  });

  /**
   * NOTE: for a caller that looks at pictures: the page with marks drawn in. `GET` marks every place each `quote`
   * occurs and numbers it by the quote's order; `POST` also takes the caller's own marks.
   */
  app.get("/api/documents/:id/pages/:page/marked", (context) => marked(context, quotesFrom(context.req.queries("quote") ?? []), []));

  app.post("/api/documents/:id/pages/:page/marked", question, async (context) => {
    const body = await bodyOf(context);
    return marked(context, body.quotes === undefined ? [] : quotesFrom(body.quotes), parsePictureMarks(body.marks));
  });

  /**
   * NOTE: a page's picture. With a box (`x`, `y`, `width` and `height`, in page units) it is that box alone, drawn at
   * exactly `scale`: how a viewer stays sharp when zoomed far in, and how a caller that looks at pictures looks closer.
   */
  app.get("/api/documents/:id/pages/:page/image", async (context) => {
    const id = context.req.param("id");
    const page = Number(context.req.param("page"));
    const isPart = BOX_SIDES.some((side) => context.req.query(side) !== undefined);
    const image = isPart ? await documents.pagePart(id, page, scaleFrom(context, 1), boxFrom(context)) : await documents.pageImage(id, page, Number(context.req.query("scale") ?? 1));
    return context.body(new Uint8Array(image), 200, { "Content-Type": "image/webp", "Cache-Control": KEEP_FOREVER });
  });

  return app;
}
