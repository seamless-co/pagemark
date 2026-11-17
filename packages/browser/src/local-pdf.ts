import type { Box } from "pagemark-core";
import { remote, webPort } from "pagemark-engine/remote";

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

export type OpenLocalPdfOptions = {
  /** NOTE: where the engine's WebAssembly file is served from, for a bundler that does not copy it from beside the engine's code. A browser caches it after the first document. */
  wasmUrl?: string;
};

/**
 * CONSTRAINT: one picture is held to this many pixels, since the engine needs several times that in memory to make
 * it. A whole page past it comes back softer than asked; a viewer given `tileUrl` asks for the part on screen
 * instead, which is small however far in it is zoomed.
 */
const MAX_PICTURE_PIXELS = 10_000_000;

/**
 * NOTE: the file is handed to the engine's thread as a Blob, which costs no copy, and the engine reads it from there a
 * piece at a time, so the file never sits whole in the engine's memory as well as in the Blob.
 */
export async function openLocalPdf(file: Blob, options: OpenLocalPdfOptions): Promise<LocalPdf> {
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
  const pages = await engine.call.open(file, options.wasmUrl ? new URL(options.wasmUrl, window.location.href).href : undefined).catch((error: unknown) => {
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
