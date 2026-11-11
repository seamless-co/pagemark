import type { Box, PageReading, Reading } from "pagemark-core";
import { remote, transfer, webPort } from "pagemark-engine/remote";

import type { LocalPageRead, WorkerEngine } from "./worker-engine.ts";

export type { LocalPageRead } from "./worker-engine.ts";

/** NOTE: a PDF opened in this browser: its pages are drawn and its text layer read here, with no server involved. */
export type LocalPdf = {
  pages: ReadonlyArray<{ width: number; height: number }>;
  /** NOTE: draws a page and gives the address of the picture; fits the viewer's `imageUrl`. */
  imageUrl(page: number, scale: number, signal?: AbortSignal): Promise<string>;
  /** NOTE: draws one box of a page, in page units, at exactly `scale`, and gives the address of the picture; fits the viewer's `tileUrl`. */
  tileUrl(page: number, scale: number, box: Box, signal?: AbortSignal): Promise<string>;
  /** NOTE: frees a picture `imageUrl` or `tileUrl` made; fits the viewer's `releaseImage`. */
  releaseImage(url: string): void;
  read(page: number): Promise<LocalPageRead>;
  close(): void;
};

const UNNAMED = { id: "local", name: "document.pdf" };

/**
 * NOTE: a document's reading made in this browser alone, in the shape the words-on-demand behaviour asks of a server:
 * the pages' sizes at once, and the words of a run of pages when asked. An `id` and a `name` are for a caller that
 * shows or tells apart several documents; one that does not can leave them out.
 */
export function localReading(pdf: LocalPdf, document: { id?: string; name?: string } = {}): { outline(): Promise<Reading>; pages(from: number, count: number): Promise<PageReading[]> } {
  const read = new Map<number, Promise<PageReading>>();
  const page = (index: number) => {
    const known = read.get(index) ?? pdf.read(index).then((answer) => answer.reading);
    read.set(index, known);
    return known;
  };
  return {
    outline: async () => ({
      ...UNNAMED,
      ...document,
      kind: "pdf",
      status: "ready",
      pageCount: pdf.pages.length,
      pagesRead: pdf.pages.length,
      pages: pdf.pages.map((size, index) => ({ index, ...size, source: "layer", text: "", words: [], lines: [] })),
    }),
    pages: (from, count) => Promise.all(Array.from({ length: Math.max(0, Math.min(count, pdf.pages.length - from)) }, (_, order) => page(from + order))),
  };
}

export type OpenLocalPdfOptions = {
  /** NOTE: where the engine's WebAssembly file is served from; a browser caches it after the first document. */
  wasmUrl: string;
};

/**
 * CONSTRAINT: one picture is held to this many pixels, since the engine needs several times that in memory to make
 * it. A whole page past it comes back softer than asked; a viewer given `tileUrl` asks for the part on screen
 * instead, which is small however far in it is zoomed.
 */
const MAX_PICTURE_PIXELS = 10_000_000;

export async function openLocalPdf(data: ArrayBuffer, options: OpenLocalPdfOptions): Promise<LocalPdf> {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const engine = remote<WorkerEngine>(webPort(worker));

  /** NOTE: one job at a time, so a job whose page was dropped while it waited is never sent to the engine at all. */
  let line: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(signal: AbortSignal | undefined, run: () => Promise<T>): Promise<T> => {
    const turn = line.then(() => {
      if (signal?.aborted) throw new DOMException("The page is no longer wanted.", "AbortError");
      return run();
    });
    line = turn.catch(() => undefined);
    return turn;
  };

  /** NOTE: a file that cannot be opened leaves no thread behind it. */
  const pages = await engine.call.open(transfer(data, [data]), new URL(options.wasmUrl, window.location.href).href).catch((error: unknown) => {
    worker.terminate();
    throw error;
  });
  const made = new Set<string>();

  const draw = (signal: AbortSignal | undefined, page: number, scale: number, part?: Box) =>
    inTurn(signal, async () => {
      const url = URL.createObjectURL(await engine.call.draw(page, scale, part));
      made.add(url);
      return url;
    });

  return {
    pages,

    imageUrl: (page, scale, signal) => {
      const size = pages[page];
      const most = size ? Math.sqrt(MAX_PICTURE_PIXELS / (size.width * size.height)) : scale;
      return draw(signal, page, Math.min(scale, most));
    },

    tileUrl: (page, scale, box, signal) => {
      if (box.width * scale * box.height * scale > MAX_PICTURE_PIXELS) return Promise.reject(new Error(`One part of a page is drawn up to ${MAX_PICTURE_PIXELS / 1_000_000} megapixels.`));
      return draw(signal, page, scale, box);
    },

    releaseImage: (url) => {
      if (made.delete(url)) URL.revokeObjectURL(url);
    },

    read: (page) => inTurn(undefined, () => engine.call.read(page)),

    close: () => {
      for (const url of made) URL.revokeObjectURL(url);
      made.clear();
      worker.terminate();
    },
  };
}
