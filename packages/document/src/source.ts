import type { Box, PageReading, Reading } from "pagemark-core";

/**
 * NOTE: where an open document's words and pictures come from. A server, the reader's own browser, and a mix of the
 * two are each one of these, so whatever shows or searches a document never knows which it was given.
 * INVARIANT: every member works when handed on by itself, as `source.pageImage`, since a viewer takes them one by one.
 */
export type DocumentSource = {
  /** NOTE: the document's state and every page's size, with no words: all that is needed to lay the pages out. */
  outline(): Promise<Reading>;
  /** NOTE: the readings of a run of pages, words included. */
  pages(from: number, count: number): Promise<PageReading[]>;
  /** NOTE: the address of a picture of a page drawn at `scale` pixels per page unit. It may be known at once or only once drawn. */
  pageImage(page: number, scale: number, signal?: AbortSignal): string | Promise<string>;
  /** NOTE: the address of a picture of one box of a page, in page units, drawn at exactly `scale`. */
  tile(page: number, scale: number, box: Box, signal?: AbortSignal): string | Promise<string>;
  /** NOTE: frees a picture this source made. An address it did not make is ignored, so a mix of sources can tell each of them. */
  release(url: string): void;
  /** NOTE: told once the pages on screen are sharp. A source that keeps something back so the first page comes first starts it now; most have nothing to do. */
  whenIdle?(): void;
  close(): void;
};
