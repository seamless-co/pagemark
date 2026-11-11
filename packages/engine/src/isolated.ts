import { Worker } from "node:worker_threads";

import { EngineStopped, type OpenPdf, type PdfEngine } from "pagemark-reader";

import type { EngineThread } from "./engine-thread.ts";
import { nodePort, remote, transfer } from "./remote.ts";

const DEFAULT_TIMEOUT_MS = 30_000;

export type IsolatedOptions = {
  /** NOTE: the longest the engine may take to open a file, or to read or draw one page, before it is stopped. */
  timeoutMs?: number;
  /** NOTE: the script the engine's thread runs. Only tests replace it, to stand in for an engine that hangs or dies. */
  worker?: URL;
};

/**
 * NOTE: the same engine, in a thread of its own for each open file. PDFium's calls block until they finish and cannot
 * be interrupted, so in the caller's thread a page that never finishes stops everything; here it stops only its own
 * thread, which is then ended.
 * TRADEOFF: every answer crosses between threads, which costs a copy of a page's characters and nothing for its
 * picture, and a file is slower to open by the time a thread takes to start.
 */
export function isolatedEngine(options: IsolatedOptions = {}): PdfEngine {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const script = options.worker ?? new URL("./isolated-worker.ts", import.meta.url);

  return async (data) => {
    const worker = new Worker(script);
    const engine = remote<EngineThread>(nodePort(worker));
    let stopped: EngineStopped | null = null;
    let turn: Promise<unknown> = Promise.resolve();

    /** NOTE: stopping refuses whoever is waiting on the engine with the reason, and whoever asks after. */
    const stop = (reason: EngineStopped) => {
      if (stopped) return;
      stopped = reason;
      engine.stop(reason);
      void worker.terminate();
    };

    worker.on("error", (error: unknown) => stop(new EngineStopped(`The PDF engine stopped: ${error instanceof Error ? error.message : String(error)}`)));
    worker.on("exit", () => stop(new EngineStopped("The PDF engine stopped before it answered.")));

    /** INVARIANT: one call is with the engine at a time, so the time limit measures that call alone and never its wait behind others. */
    const inTurn = <T>(what: string, ask: () => Promise<T>): Promise<T> => {
      const send = async () => {
        if (stopped) throw stopped;
        const timer = setTimeout(() => stop(new EngineStopped(`The PDF engine took longer than ${timeoutMs / 1000} seconds on ${what} and was stopped.`)), timeoutMs);
        try {
          return await ask();
        } finally {
          clearTimeout(timer);
        }
      };
      const answer = turn.then(send);
      turn = answer.catch(() => undefined);
      return answer;
    };

    const close = async () => {
      stop(new EngineStopped("The file was closed."));
      await worker.terminate();
    };

    /**
     * NOTE: the engine's thread is given its own copy, so the caller's bytes are still theirs to keep or store.
     * WARNING: `data.slice()` would not do: on a Node Buffer it shares the memory, which would then be handed away.
     */
    const copy = new Uint8Array(data);
    let pageCount: number;
    try {
      ({ pageCount } = await inTurn("opening the file", () => engine.call.open(transfer(copy, [copy.buffer]))));
    } catch (error) {
      await close();
      throw error;
    }

    const page = (index: number) => `page ${index + 1}`;
    const pdf: OpenPdf = {
      pageCount,
      pageSize: (index) => inTurn(page(index), () => engine.call.pageSize(index)),
      readPage: (index) => inTurn(page(index), () => engine.call.readPage(index)),
      drawPage: (index, scale, part) => inTurn(page(index), () => engine.call.drawPage(index, scale, part)),
      close,
    };
    return pdf;
  };
}
