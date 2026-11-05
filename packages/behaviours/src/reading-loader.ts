import type { PageReading, Reading } from "pagemark-core";
import type { ViewerPage } from "pagemark-viewer";

import { type Readable, writable } from "./store.ts";

/** NOTE: where a document's reading comes from: its pages without words, and the words of a run of pages. */
export type ReadingSource = {
  outline(): Promise<Reading>;
  pages(from: number, count: number): Promise<PageReading[]>;
};

export type LoadedReading = {
  /** NOTE: the document with whatever words have arrived; a page whose words have not is there with none. */
  reading: Reading | null;
  /** NOTE: the pages' sizes, with one identity from the moment the document is ready, so a viewer is built once. */
  sizes: ReadonlyArray<ViewerPage>;
  pagesLoaded: number;
  isComplete: boolean;
  error: string | null;
};

export type ReadingLoader = Readable<LoadedReading> & {
  /** NOTE: fetches the words of every page after the first run; a good moment is once the pages on screen are sharp. */
  loadRest(): void;
  stop(): void;
};

const EMPTY: LoadedReading = { reading: null, sizes: [], pagesLoaded: 0, isComplete: false, error: null };

export type LoadReadingOptions = {
  /** NOTE: how many pages' words are fetched in one run; 10 unless given. A document of that many pages or fewer is complete after the first run. */
  batch?: number;
  pollMs?: number;
  /** NOTE: fetch every page's words at once, without waiting for `loadRest`: for a caller that needs the whole reading, as a comparison does, more than it needs the first pictures early. */
  all?: boolean;
};

/**
 * NOTE: words on demand. The pages' sizes arrive first so they can be shown at once; the words of the first run of
 * pages follow, and the rest only when asked, so they never compete with the pictures on screen for a slow connection.
 */
export function loadReading(source: ReadingSource, options: LoadReadingOptions = {}): ReadingLoader {
  const batch = options.batch ?? 10;
  const pollMs = options.pollMs ?? 300;
  const state = writable<LoadedReading>(EMPTY);
  const loaded = new Map<number, PageReading>();
  let outline: Reading | null = null;
  let sizes: ReadonlyArray<ViewerPage> = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isStopped = false;
  let wantsRest = options.all ?? false;
  let hasStartedRest = false;

  const publish = (error: string | null = null) => {
    state.set({
      reading: outline ? { ...outline, pages: outline.pages.map((stub) => loaded.get(stub.index) ?? stub) } : null,
      sizes,
      pagesLoaded: loaded.size,
      isComplete: outline?.status === "ready" && loaded.size >= outline.pages.length,
      error,
    });
  };

  const fail = (problem: unknown) => {
    if (!isStopped) publish(problem instanceof Error ? problem.message : String(problem));
  };

  const loadRuns = async (from: number, to: number) => {
    for (let at = from; at < to && outline && at < outline.pages.length && !isStopped; at += batch) {
      const run = await source.pages(at, batch);
      if (isStopped) return;
      for (const page of run) loaded.set(page.index, page);
      publish();
    }
  };

  const startRest = () => {
    if (hasStartedRest || outline?.status !== "ready") return;
    hasStartedRest = true;
    loadRuns(batch, Number.POSITIVE_INFINITY).catch(fail);
  };

  const poll = async () => {
    const next = await source.outline();
    if (isStopped) return;
    outline = next;
    if (next.status === "reading") {
      publish();
      timer = setTimeout(() => poll().catch(fail), pollMs);
      return;
    }
    /** NOTE: a photograph's page units are its own pixels, so it has nothing to show past one pixel for each. */
    const sharpness = next.kind === "image" ? { sharpest: 1 } : {};
    if (next.status === "ready") sizes = next.pages.map(({ width, height }) => ({ width, height, ...sharpness }));
    publish();
    if (next.status !== "ready") return;
    if (wantsRest) startRest();
    await loadRuns(0, batch);
  };
  poll().catch(fail);

  return {
    get: state.get,
    subscribe: state.subscribe,
    loadRest() {
      wantsRest = true;
      startRest();
    },
    stop() {
      isStopped = true;
      clearTimeout(timer);
    },
  };
}
