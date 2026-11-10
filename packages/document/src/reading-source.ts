import type { Reading } from "pagemark-core";

import type { DocumentSource } from "./source.ts";

const NO_PICTURES = "A reading has no pictures of its pages. Split it with a source that draws them.";

/**
 * NOTE: a reading the caller already has, as a source: one its own backend made, or one made up for a test. It has
 * the words and no pictures, so it is usually split with a source that draws, as `splitSource` does.
 */
export function readingSource(reading: Reading): DocumentSource {
  const outline: Reading = { ...reading, pages: reading.pages.map((page) => ({ ...page, text: "", words: [], lines: [] })) };
  return {
    outline: async () => outline,
    pages: async (from, count) => reading.pages.slice(from, from + count),
    pageImage: () => Promise.reject(new Error(NO_PICTURES)),
    tile: () => Promise.reject(new Error(NO_PICTURES)),
    release: () => undefined,
    close: () => undefined,
  };
}
