import type { DocumentSource } from "./source.ts";

/**
 * NOTE: a document whose words come from one source and whose pictures from another: a server that has read a scan,
 * say, with the reader's own browser drawing the pages.
 */
export function splitSource(parts: { words: DocumentSource; pictures: DocumentSource }): DocumentSource {
  const { words, pictures } = parts;
  return {
    outline: () => words.outline(),
    pages: (from, count) => words.pages(from, count),
    pageImage: (page, scale, signal) => pictures.pageImage(page, scale, signal),
    tile: (page, scale, box, signal) => pictures.tile(page, scale, box, signal),
    release(url) {
      pictures.release(url);
      words.release(url);
    },
    whenIdle() {
      pictures.whenIdle?.();
      words.whenIdle?.();
    },
    close() {
      pictures.close();
      words.close();
    },
  };
}
