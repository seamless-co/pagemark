import type { PageReading, Reading } from "pagemark-core";

import type { Answer, Request, Result } from "./messages.ts";

export type LocalPageRead = {
  /** NOTE: the page's words from its own text layer, hidden words flagged. Not trusted, it has no words and `unread` says why. */
  reading: PageReading;
  /** NOTE: false when the page's own text is missing or garbled, so its words could only come from OCR, which a browser does not have. */
  isTrusted: boolean;
  reason?: string;
};

/** NOTE: a PDF opened in this browser: its pages are drawn and its text layer read here, with no server involved. */
export type LocalPdf = {
  pages: ReadonlyArray<{ width: number; height: number }>;
  /** NOTE: draws a page and gives the address of the picture; fits the viewer's `imageUrl`. */
  imageUrl(page: number, scale: number, signal?: AbortSignal): Promise<string>;
  /** NOTE: frees a picture `imageUrl` made; fits the viewer's `releaseImage`. */
  releaseImage(url: string): void;
  read(page: number): Promise<LocalPageRead>;
  close(): void;
};

/**
 * NOTE: a document's reading made in this browser alone, in the shape the words-on-demand behaviour asks of a server:
 * the pages' sizes at once, and the words of a run of pages when asked.
 */
export function localReading(pdf: LocalPdf, document: { id: string; name: string }): { outline(): Promise<Reading>; pages(from: number, count: number): Promise<PageReading[]> } {
  const read = new Map<number, Promise<PageReading>>();
  const page = (index: number) => {
    const known = read.get(index) ?? pdf.read(index).then((answer) => answer.reading);
    read.set(index, known);
    return known;
  };
  return {
    outline: async () => ({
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
 * CONSTRAINT: a whole page is drawn as one picture, so a deep zoom is held to this many pixels and turns soft past it;
 * drawing only the part on screen would lift the limit.
 */
const MAX_PICTURE_PIXELS = 10_000_000;

type Sent = Request extends infer Each ? (Each extends Request ? Omit<Each, "id"> : never) : never;

export async function openLocalPdf(data: ArrayBuffer, options: OpenLocalPdfOptions): Promise<LocalPdf> {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const waiting = new Map<number, { resolve: (result: Result) => void; reject: (error: Error) => void }>();
  let nextId = 1;

  worker.onmessage = (event: MessageEvent<Answer>) => {
    const pending = waiting.get(event.data.id);
    if (!pending) return;
    waiting.delete(event.data.id);
    if (event.data.result) pending.resolve(event.data.result);
    else pending.reject(new Error(event.data.error ?? "The engine failed."));
  };

  const ask = (request: Sent, transfer: Transferable[] = []) =>
    new Promise<Result>((resolve, reject) => {
      const id = nextId;
      nextId += 1;
      waiting.set(id, { resolve, reject });
      worker.postMessage({ id, ...request }, transfer);
    });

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

  const opened = await ask({ kind: "open", data, wasmUrl: new URL(options.wasmUrl, window.location.href).href }, [data]);
  if (opened.kind !== "open") throw new Error("The engine answered out of turn.");
  const made = new Set<string>();

  return {
    pages: opened.pages,

    imageUrl: (page, scale, signal) =>
      inTurn(signal, async () => {
        const size = opened.pages[page];
        const most = size ? Math.sqrt(MAX_PICTURE_PIXELS / (size.width * size.height)) : scale;
        const drawn = await ask({ kind: "draw", page, scale: Math.min(scale, most) });
        if (drawn.kind !== "draw") throw new Error("The engine answered out of turn.");
        const url = URL.createObjectURL(drawn.picture);
        made.add(url);
        return url;
      }),

    releaseImage: (url) => {
      if (made.delete(url)) URL.revokeObjectURL(url);
    },

    read: (page) =>
      inTurn(undefined, async () => {
        const read = await ask({ kind: "read", page });
        if (read.kind !== "read") throw new Error("The engine answered out of turn.");
        return { reading: read.reading, isTrusted: read.isTrusted, reason: read.reason };
      }),

    close: () => {
      for (const url of made) URL.revokeObjectURL(url);
      made.clear();
      worker.terminate();
    },
  };
}
