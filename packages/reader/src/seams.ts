import type { Box } from "pagemark-core";

/**
 * NOTE: the shapes of everything the reader is handed. It never imports an implementation of one, so any of them can be
 * replaced without touching the reader: another PDF engine, another OCR, a converter, a caller's own.
 */

/** NOTE: one character of a page's text layer, boxed in page units from the top-left of the upright page. */
export type PdfChar = {
  code: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
  /** NOTE: true when the file gives no usable letter for the character, the sign of a broken font map. */
  hasMapError: boolean;
  /** NOTE: true when the file says not to paint the character, as an OCR does with the words it writes over a scan. An engine that cannot tell leaves it out. */
  isUnpainted?: boolean;
};

/**
 * NOTE: a link the file lays over a page, boxed like a character, and where it leads: an address exactly as the file
 * has it, or a page of the same file counted from 0. Whether an address is safe to follow is the reader's call.
 */
export type PdfLink = { left: number; top: number; right: number; bottom: number; url?: string; page?: number };

/**
 * NOTE: `links` is left out by an engine that reads none. `isCut` is true when the page holds more characters than
 * the engine was told to read from one page, and `chars` are the first of them.
 */
export type PdfPageText = { width: number; height: number; chars: PdfChar[]; links?: PdfLink[]; isCut?: boolean };

/**
 * NOTE: a page's text as one string: what its characters spell, in the file's own order, with the spaces and line
 * breaks the engine puts between its words and lines. `isCut` is as in `PdfPageText`.
 */
export type PdfPlainText = { text: string; isCut?: boolean };

export type PdfRaster = { rgba: Uint8Array; width: number; height: number };

/** NOTE: a box on a page, in page units from the top-left of the upright page. */
export type PagePart = Box;

/** NOTE: each may answer at once or later, so an engine can run in the caller's thread or in one of its own. */
export type OpenPdf = {
  pageCount: number;
  pageSize(index: number): { width: number; height: number } | Promise<{ width: number; height: number }>;
  readPage(index: number): PdfPageText | Promise<PdfPageText>;
  /**
   * NOTE: the page's words alone, without where any of them sits, for a caller that indexes or sends a page's text
   * and marks nothing on it. It costs a small part of what `readPage` does, which asks the engine about every
   * character in turn. An engine that cannot leaves it out.
   */
  readText?(index: number): PdfPlainText | Promise<PdfPlainText>;
  /**
   * NOTE: draws a page at `scale` pixels per page unit. Given a `part` inside the page, it draws that box alone, as
   * the very pixels the whole page would have there, so a page can be drawn far sharper than a whole picture of it
   * could be held.
   */
  drawPage(index: number, scale: number, part?: PagePart): PdfRaster | Promise<PdfRaster>;
  /**
   * NOTE: draws a page as `drawPage` does and lends the picture to `use` while it is still in the engine's memory, so
   * no copy of it is made. An engine in the caller's own thread can; one in a thread of its own leaves this out.
   * CONSTRAINT: the picture is the engine's only during `use`, and `use` must call nothing of the engine's, since
   * the engine's memory may move when it is asked for more.
   */
  withDrawnPage?<T>(index: number, scale: number, part: PagePart | undefined, use: (raster: PdfRaster) => T): T;
  close(): void | Promise<void>;
};

/** NOTE: thrown by an engine that was stopped, or that stopped by itself, before it answered. Its message says why in words a reader can be shown. */
export class EngineStopped extends Error {}

/** NOTE: opens a PDF's bytes; it throws when they cannot be opened, as with a password it was not given. */
export type PdfEngine = (data: Uint8Array) => Promise<OpenPdf>;

/** NOTE: one word as an engine found it, before it is given a place in a page's text. */
export type WordDraft = { text: string; box: Box; edges?: number[]; confidence?: number };

/** NOTE: reads the words on an encoded picture, as lines of words boxed in the picture's pixels. */
export type OcrEngine = {
  readonly name: string;
  recognize(image: Uint8Array): Promise<WordDraft[][]>;
  close(): Promise<void>;
};

/** NOTE: turns a file the reader cannot open, such as a Word file, into a PDF it can. None ships with the library. */
export type Converter = {
  accepts(bytes: Uint8Array, name: string): boolean;
  toPdf(bytes: Uint8Array, name: string): Promise<Uint8Array>;
};
