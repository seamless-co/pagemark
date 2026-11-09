import type { DocumentSource } from "./source.ts";
import { type Readable, writable } from "./store.ts";

/** NOTE: how far the second source has come: not asked for yet, opening, drawing the pages, or failed, with the reason. */
export type Handover = { second: "waiting" | "opening" | "ready" | "failed"; error: string | null };

export type HandoverSource = DocumentSource & {
  readonly state: Readable<Handover>;
  /** NOTE: starts opening the second source. A good moment is once the pages on screen are sharp, so it never competes with the first page. */
  start(): void;
};

/**
 * NOTE: draws from `first` until `second` has opened, then from `second`: a server shows the first page at once, and
 * the reader's own browser takes over once its engine has arrived. The words always come from `first`, which may have
 * read what `second` cannot, as a server reads a scan. Should `second` fail to open, `first` goes on drawing.
 */
export function handoverSource(first: DocumentSource, second: DocumentSource): HandoverSource {
  const state = writable<Handover>({ second: "waiting", error: null });
  let isClosed = false;
  const drawing = () => (state.get().second === "ready" ? second : first);

  return {
    state,

    start() {
      if (isClosed || state.get().second !== "waiting") return;
      state.set({ second: "opening", error: null });
      second.outline().then(
        () => {
          if (!isClosed) state.set({ second: "ready", error: null });
        },
        (problem: unknown) => {
          if (!isClosed) state.set({ second: "failed", error: problem instanceof Error ? problem.message : String(problem) });
        },
      );
    },

    outline: () => first.outline(),
    pages: (from, count) => first.pages(from, count),
    pageImage: (page, scale, signal) => drawing().pageImage(page, scale, signal),
    tile: (page, scale, box, signal) => drawing().tile(page, scale, box, signal),

    release(url) {
      second.release(url);
      first.release(url);
    },

    close() {
      isClosed = true;
      second.close();
      first.close();
    },
  };
}
