import type { Box } from "pagemark-core";
import { type Remote, remote, webPort } from "pagemark-engine/remote";

import { engineOnDemand } from "./engine-on-demand.ts";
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
  /**
   * NOTE: how long the engine may sit with nothing to draw or read before its thread is ended, which gives back the
   * memory it holds. The pictures it drew stay. The next picture asked for starts the engine again and comes that much
   * later. Left out, the engine runs until the document is closed.
   */
  stopEngineAfterMs?: number;
};

type Engine = { worker: Worker; call: Remote<WorkerEngine>; pages: Array<{ width: number; height: number }> };

/**
 * NOTE: starts the engine in a thread of its own and opens the file there; a file that cannot be opened leaves no
 * thread behind it. A thread that cannot start at all, as one whose script is no longer served, never answers and
 * says so only by its `error` event, which fails the start instead of leaving it waiting.
 */
async function startEngine(file: Blob, wasmUrl: string | undefined): Promise<Engine> {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const { call, stop } = remote<WorkerEngine>(webPort(worker));
  const failed = new Promise<never>((_, reject) => {
    worker.addEventListener("error", (event) => reject(new Error(`The engine could not be started${event.message ? `: ${event.message}` : "."}`)), { once: true });
  });
  /** NOTE: an error the thread raises once it has started is not this start's to tell. */
  failed.catch(() => undefined);
  try {
    return { worker, call, pages: await Promise.race([call.open(file, wasmUrl), failed]) };
  } catch (error) {
    stop(error instanceof Error ? error : new Error(String(error)));
    worker.terminate();
    throw error;
  }
}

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
  const wasmUrl = options.wasmUrl ? new URL(options.wasmUrl, window.location.href).href : undefined;
  const first = await startEngine(file, wasmUrl);
  const { pages } = first;
  /** NOTE: a picture is made in the engine's thread and handed over whole, so it is the page's and outlives an engine that is stopped. */
  const engines = engineOnDemand(first, {
    start: async () => {
      const engine = await startEngine(file, wasmUrl);
      /** INVARIANT: the same file opens to the same pages, so a page counted from the first opening is the same page now. */
      if (engine.pages.length !== pages.length) {
        engine.worker.terminate();
        throw new Error("The file changed while it was open.");
      }
      return engine;
    },
    stop: (engine) => engine.worker.terminate(),
    ...(options.stopEngineAfterMs === undefined ? {} : { stopAfterMs: options.stopEngineAfterMs }),
  });

  /**
   * NOTE: one job at a time, so a job whose page was dropped while it waited is never sent to the engine at all, and
   * never starts a stopped engine either.
   */
  let line: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(signal: AbortSignal | undefined, run: (call: Remote<WorkerEngine>) => Promise<T>): Promise<T> => {
    const over = engines.hold();
    const unwanted = () => new DOMException("The page is no longer wanted.", "AbortError");
    const turn = line.then(async () => {
      if (signal?.aborted) throw unwanted();
      const { call } = await engines.engine();
      /** NOTE: a page dropped while a stopped engine started again is not drawn ahead of the pages wanted now. */
      if (signal?.aborted) throw unwanted();
      return run(call);
    });
    line = turn.catch(() => undefined);
    turn.then(over, over);
    return turn;
  };

  const made = new Set<string>();

  const draw = (signal: AbortSignal | undefined, page: number, scale: number, part?: Box) =>
    inTurn(signal, async (call) => {
      const url = URL.createObjectURL(await call.draw(page, scale, part));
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

    read: (page) => inTurn(undefined, (call) => call.read(page)),

    close: () => {
      for (const url of made) URL.revokeObjectURL(url);
      made.clear();
      engines.close();
    },
  };
}
