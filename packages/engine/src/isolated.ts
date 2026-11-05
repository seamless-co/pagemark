import { Worker } from "node:worker_threads";

import { EngineStopped, type OpenPdf, type PdfEngine } from "pagemark-reader";

import type { Ask, Reply } from "./isolated-messages.ts";

const DEFAULT_TIMEOUT_MS = 30_000;

export type IsolatedOptions = {
  /** NOTE: the longest the engine may take to open a file, or to read or draw one page, before it is stopped. */
  timeoutMs?: number;
  /** NOTE: the script the engine's thread runs. Only tests replace it, to stand in for an engine that hangs or dies. */
  worker?: URL;
};

type Waiting = { id: number; resolve(value: unknown): void; reject(error: Error): void; timer: NodeJS.Timeout };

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
    let stopped: EngineStopped | null = null;
    let current: Waiting | null = null;
    let turn: Promise<unknown> = Promise.resolve();
    let nextId = 0;

    const stop = (reason: EngineStopped) => {
      if (stopped) return;
      stopped = reason;
      if (current) {
        clearTimeout(current.timer);
        current.reject(reason);
        current = null;
      }
      void worker.terminate();
    };

    /**
     * WARNING: other things arrive on this channel besides answers; Node reports the files a thread imports here when
     * the program runs under `node --watch`. Only the reply that carries the id of the call in hand is an answer.
     */
    worker.on("message", (reply: Partial<Reply> | null) => {
      if (!current || typeof reply !== "object" || reply === null || reply.id !== current.id) return;
      const { resolve, reject, timer } = current;
      current = null;
      clearTimeout(timer);
      if ("error" in reply && typeof reply.error === "string") reject(new Error(reply.error));
      else resolve("value" in reply ? reply.value : undefined);
    });
    worker.on("error", (error: unknown) => stop(new EngineStopped(`The PDF engine stopped: ${error instanceof Error ? error.message : String(error)}`)));
    worker.on("exit", () => stop(new EngineStopped("The PDF engine stopped before it answered.")));

    /** INVARIANT: one call is with the engine at a time, so the time limit measures that call alone and never its wait behind others. */
    const ask = <T>(message: Ask, what: string, transfer: ArrayBuffer[] = []): Promise<T> => {
      const send = () =>
        new Promise<T>((resolve, reject) => {
          if (stopped) {
            reject(stopped);
            return;
          }
          const timer = setTimeout(() => stop(new EngineStopped(`The PDF engine took longer than ${timeoutMs / 1000} seconds on ${what} and was stopped.`)), timeoutMs);
          nextId += 1;
          current = { id: nextId, resolve: resolve as (value: unknown) => void, reject, timer };
          worker.postMessage({ ...message, id: nextId }, transfer);
        });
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
      ({ pageCount } = await ask<{ pageCount: number }>({ kind: "open", data: copy }, "opening the file", [copy.buffer]));
    } catch (error) {
      await close();
      throw error;
    }

    const page = (index: number) => `page ${index + 1}`;
    const pdf: OpenPdf = {
      pageCount,
      pageSize: (index) => ask({ kind: "size", index }, page(index)),
      readPage: (index) => ask({ kind: "read", index }, page(index)),
      drawPage: (index, scale, part) => ask({ kind: "draw", index, scale, part }, page(index)),
      close,
    };
    return pdf;
  };
}
