import type { Reading } from "pagemark-core";
import type { DocumentSource } from "pagemark-document";

import { type LocalPdf, openLocalPdf, type OpenLocalPdfOptions } from "./local-pdf.ts";

const UNNAMED = { id: "local", name: "document.pdf" };

/** NOTE: a PDF as a browser has it: a file a reader chose, one fetched, or its bytes. */
export type BrowserFile = Blob | ArrayBuffer | Uint8Array;

export type BrowserSourceOptions = OpenLocalPdfOptions & {
  /** NOTE: for a caller that shows or tells apart several documents. Left out, they are the file's own name when it has one. */
  id?: string;
  name?: string;
};

/**
 * NOTE: a source over a PDF that is opened when first asked for anything, and once. Whoever opens it is given, so
 * the source can be tried with no engine.
 * NOTE: its outline has every page's size and no words, since the sizes are known as soon as the file is open and
 * a page is read only when its words are asked for.
 */
export function sourceFrom(open: () => Promise<LocalPdf>, document: { id?: string; name?: string } = {}): DocumentSource {
  let opening: Promise<LocalPdf> | null = null;
  let pdf: LocalPdf | null = null;
  let isClosed = false;

  const opened = () => {
    opening ??= open().then((made) => {
      if (isClosed) made.close();
      else pdf = made;
      return made;
    });
    return opening;
  };

  return {
    outline: () =>
      opened().then(
        (made): Reading => ({
          ...UNNAMED,
          ...document,
          kind: "pdf",
          status: "ready",
          pageCount: made.pages.length,
          pagesRead: made.pages.length,
          pages: made.pages.map((size, index) => ({ index, ...size, source: "layer", text: "", words: [], lines: [] })),
        }),
      ),
    pages: (from, count) =>
      opened().then((made) => {
        const wanted = Array.from({ length: Math.max(0, Math.min(count, made.pages.length - from)) }, (_, order) => from + order);
        return Promise.all(wanted.map((index) => made.read(index).then((answer) => answer.reading)));
      }),
    pageImage: (page, scale, signal) => opened().then((made) => made.imageUrl(page, scale, signal)),
    tile: (page, scale, box, signal) => opened().then((made) => made.tileUrl(page, scale, box, signal)),
    release: (url) => pdf?.releaseImage(url),
    close() {
      isClosed = true;
      pdf?.close();
      pdf = null;
    },
  };
}

async function bytesOf(file: BrowserFile): Promise<ArrayBuffer> {
  if (file instanceof Blob) return file.arrayBuffer();
  /** CONSTRAINT: the bytes are handed over to the engine's own thread, which empties what is handed; a caller's own bytes are copied first, so theirs stay whole. */
  return file instanceof ArrayBuffer ? file.slice(0) : (file.slice().buffer as ArrayBuffer);
}

/**
 * NOTE: a PDF read and drawn in the reader's own browser, with no server: its text layer gives the words, and the
 * engine draws the pages. A page whose text cannot be trusted has no words and says why, since a browser has no OCR.
 * `file` may be a function that gets the file, for one that should be fetched only if the source is ever used.
 */
export function browserSource(file: BrowserFile | (() => BrowserFile | Promise<BrowserFile>), options: BrowserSourceOptions): DocumentSource {
  const named = typeof File !== "undefined" && file instanceof File ? { id: file.name, name: file.name } : {};
  const document = { ...named, ...(options.id === undefined ? {} : { id: options.id }), ...(options.name === undefined ? {} : { name: options.name }) };
  return sourceFrom(async () => openLocalPdf(await bytesOf(typeof file === "function" ? await file() : file), options), document);
}
