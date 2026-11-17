import type { Box, PageReading } from "pagemark-core";

export type LocalPageRead = {
  /** NOTE: the page's words from its own text layer, hidden words flagged. Not trusted, it has no words and `unread` says why. */
  reading: PageReading;
  /** NOTE: false when the page's own text is missing or garbled, so its words could only come from OCR, which a browser does not have. */
  isTrusted: boolean;
  reason?: string;
};

/**
 * NOTE: what the worker serves, and what the page holds a remote of: the engine with one file, opened first. It
 * answers in what a page can use at once: a picture ready to show, and a page's words already read and judged.
 */
export type WorkerEngine = {
  /** NOTE: opens the file with the engine, fetched from `wasmUrl` when there is one, reading it a piece at a time, and gives every page's size. */
  open(file: Blob, wasmUrl?: string): Promise<Array<{ width: number; height: number }>>;
  draw(page: number, scale: number, part?: Box): Promise<Blob>;
  read(page: number): Promise<LocalPageRead>;
};
