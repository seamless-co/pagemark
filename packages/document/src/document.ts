import { type DocumentSummary, findQuote, type Match, type PageReading, type Reading } from "pagemark-core";

import type { DocumentSource } from "./source.ts";
import { type Readable, writable } from "./store.ts";

/** NOTE: a page's size in page units. `sharpest` is the most pixels for each unit the page has to show: 1 for a photograph, whose units are its own pixels. */
export type PageSize = { width: number; height: number; sharpest?: number };

export type DocumentState = {
  /** NOTE: `opening` until the source has answered once, `reading` while it is still reading the file, then `ready` or `failed`. */
  status: "opening" | "reading" | "ready" | "failed";
  /** NOTE: why the document failed, or why some of its words could not be fetched. */
  error: string | null;
  /** NOTE: the file's id, name and kind, and how many pages it has and how many are read, once the source has answered. */
  summary: DocumentSummary | null;
  /** NOTE: every page's size, with one identity from the moment the document is ready, so a viewer is built once. */
  sizes: ReadonlyArray<PageSize>;
  /** NOTE: every page, with one identity until more words arrive. A page whose words have not arrived is there with none. */
  pages: ReadonlyArray<PageReading>;
  pagesLoaded: number;
  /** NOTE: true once every page's words are here, so what is found in `pages` is found in the whole document. */
  isComplete: boolean;
};

export type OpenDocumentOptions = {
  /** NOTE: how many pages' words are fetched in one run; 10 unless given. */
  batch?: number;
  /** NOTE: how long to wait before asking a source that is still reading the file again; 300 ms unless given. */
  pollMs?: number;
  /** NOTE: fetch every page's words at once, for a caller that needs the whole document more than it needs the first pictures early, as a comparison does. */
  all?: boolean;
};

/** NOTE: what a document's state is before its source has answered, and what a binding shows while it has no document. */
export const NOT_OPEN: DocumentState = { status: "opening", error: null, summary: null, sizes: [], pages: [], pagesLoaded: 0, isComplete: false };

/**
 * NOTE: an open document: the one thing an application holds for it. It owns its source, fetches the words as they
 * are needed, answers questions about the whole document, and hands on the source's pictures. A viewer, a search and
 * a comparison are all given this, so none of them is wired to another by hand.
 * NOTE: words on demand. The pages' sizes arrive first, so the pages can be shown at once; the words of the first run
 * follow. After that a page's words are fetched only when something needs them: the pages near the pane, told with
 * `near`, or the whole document, for a search, a comparison or hidden words. A long document is never read further
 * than it is used, and reading a page in a browser costs a drawing of it as well.
 * INVARIANT: every member that is a function works when handed on by itself, as `document.pageImage`.
 */
export class PagemarkDocument implements Readable<DocumentState> {
  /** NOTE: resolves once the pages' sizes are known. It rejects, with the reason, when the document fails or is closed first. */
  readonly opened: Promise<void>;
  /**
   * NOTE: resolves the first time the screen is said to be idle, the moment for work that should not compete with the
   * first pictures, as fetching every page's words for hidden words does.
   */
  readonly idle: Promise<void>;
  /** NOTE: what the document reads from, for a caller that asks the source something of its own, as how far a handover has come. */
  readonly source: DocumentSource;

  readonly #batch: number;
  readonly #pollMs: number;
  readonly #state = writable<DocumentState>(NOT_OPEN);
  readonly #loaded = new Map<number, PageReading>();
  readonly #runs = new Map<number, Promise<void>>();
  #outline: Reading | null = null;
  #summary: DocumentSummary | null = null;
  #sizes: ReadonlyArray<PageSize> = [];
  #timer: ReturnType<typeof setTimeout> | undefined;
  #rest: Promise<void> | null = null;
  #isClosed = false;
  #settle: { resolve: () => void; reject: (problem: Error) => void } = { resolve: () => undefined, reject: () => undefined };
  #rested: () => void = () => undefined;

  constructor(source: DocumentSource, options: OpenDocumentOptions = {}) {
    this.source = source;
    this.#batch = options.batch ?? 10;
    this.#pollMs = options.pollMs ?? 300;
    this.opened = new Promise<void>((resolve, reject) => {
      this.#settle = { resolve, reject };
    });
    /** NOTE: a caller that never waits for `opened` reads the failure from the state instead. */
    this.opened.catch(() => undefined);
    this.idle = new Promise<void>((resolve) => {
      this.#rested = resolve;
    });
    this.#poll(options.all ?? false).catch((problem: unknown) => this.#fail(problem));
  }

  readonly get = (): DocumentState => this.#state.get();
  readonly subscribe = (listener: () => void): (() => void) => this.#state.subscribe(listener);

  get status(): DocumentState["status"] {
    return this.#state.get().status;
  }

  get sizes(): ReadonlyArray<PageSize> {
    return this.#state.get().sizes;
  }

  get pages(): ReadonlyArray<PageReading> {
    return this.#state.get().pages;
  }

  get isComplete(): boolean {
    return this.#state.get().isComplete;
  }

  /** NOTE: one page with its words, fetched with the run it is in when they are not here yet. */
  readonly page = async (index: number): Promise<PageReading> => {
    await this.opened;
    const count = this.#outline?.pages.length ?? 0;
    if (!Number.isInteger(index) || index < 0 || index >= count) throw new RangeError(`This document has no page ${index + 1}.`);
    if (!this.#loaded.has(index)) await this.#run(Math.floor(index / this.#batch) * this.#batch);
    const page = this.#loaded.get(index);
    if (!page) throw new Error(`Page ${index + 1} did not arrive.`);
    return page;
  };

  /** NOTE: every page with its words, fetching whichever are not here yet. */
  readonly whole = async (): Promise<ReadonlyArray<PageReading>> => {
    await this.opened;
    await this.#fetchRest();
    this.#mustBeOpen();
    return this.#state.get().pages;
  };

  /** NOTE: every place a quote occurs in the whole document, not only in the pages whose words are already here. */
  readonly find = async (quote: string): Promise<Match[]> => findQuote(await this.whole(), quote);

  readonly pageImage: DocumentSource["pageImage"] = (page, scale, signal) => this.source.pageImage(page, scale, signal);
  readonly tile: DocumentSource["tile"] = (page, scale, box, signal) => this.source.tile(page, scale, box, signal);
  readonly release: DocumentSource["release"] = (url) => this.source.release(url);

  /** NOTE: says the pages on screen are sharp, the moment for whatever the source kept back so the first page came first. */
  readonly whenIdle = (): void => {
    if (this.#isClosed) return;
    this.#rested();
    this.source.whenIdle?.();
  };

  /**
   * NOTE: says a reader is at a page, or near several, counted from 0, so the words of the pages around them are
   * fetched, if they are not here, before the reader reaches them: half a run either side, in the runs they are in.
   * It fits a viewer's `pagesNear` event as it is.
   */
  readonly near = (pages: number | ReadonlyArray<number>): void => {
    if (this.#isClosed) return;
    this.opened.then(
      () => {
        const count = this.#outline?.pages.length ?? 0;
        const reach = Math.ceil(this.#batch / 2);
        const runs = new Set<number>();
        for (const page of typeof pages === "number" ? [pages] : pages) {
          if (!Number.isInteger(page) || page < 0 || page >= count) continue;
          const first = Math.max(0, page - reach);
          const last = Math.min(count - 1, page + reach);
          for (let from = Math.floor(first / this.#batch) * this.#batch; from <= last; from += this.#batch) runs.add(from);
        }
        for (const from of runs) this.#run(from).catch(() => undefined);
      },
      () => undefined,
    );
  };

  readonly close = (): void => {
    if (this.#isClosed) return;
    this.#isClosed = true;
    clearTimeout(this.#timer);
    this.#settle.reject(new Error("The document was closed."));
    this.source.close();
  };

  #mustBeOpen(): void {
    if (this.#isClosed) throw new Error("The document was closed.");
  }

  #publish(change: Partial<Pick<DocumentState, "status" | "error">> = {}): void {
    const outline = this.#outline;
    const current = this.#state.get();
    this.#state.set({
      status: change.status ?? current.status,
      error: change.error === undefined ? current.error : change.error,
      summary: this.#summary,
      sizes: this.#sizes,
      pages: outline ? outline.pages.map((stub) => this.#loaded.get(stub.index) ?? stub) : [],
      pagesLoaded: this.#loaded.size,
      isComplete: outline?.status === "ready" && this.#loaded.size >= outline.pages.length,
    });
  }

  #fail(problem: unknown): void {
    if (this.#isClosed) return;
    const error = problem instanceof Error ? problem : new Error(String(problem));
    this.#publish({ status: "failed", error: error.message });
    this.#settle.reject(error);
  }

  async #poll(all: boolean): Promise<void> {
    const next = await this.source.outline();
    if (this.#isClosed) return;
    const { pages: _pages, ...summary } = next;
    this.#outline = next;
    this.#summary = summary;
    if (next.status === "reading") {
      this.#publish({ status: "reading" });
      this.#timer = setTimeout(() => this.#poll(all).catch((problem: unknown) => this.#fail(problem)), this.#pollMs);
      return;
    }
    if (next.status === "failed") {
      this.#fail(new Error(next.error ?? "The document could not be read."));
      return;
    }
    /** NOTE: a photograph's page units are its own pixels, so it has nothing to show past one pixel for each. */
    const sharpness = next.kind === "image" ? { sharpest: 1 } : {};
    this.#sizes = next.pages.map(({ width, height }) => ({ width, height, ...sharpness }));
    this.#publish({ status: "ready" });
    this.#settle.resolve();
    if (all) this.#fetchRest().catch(() => undefined);
    else this.#run(0).catch(() => undefined);
  }

  /** NOTE: one run of pages, asked for once however many are waiting for it. A run that failed may be asked for again. */
  #run(from: number): Promise<void> {
    const known = this.#runs.get(from);
    if (known) return known;
    const run = this.source.pages(from, this.#batch).then(
      (pages) => {
        if (this.#isClosed) return;
        for (const page of pages) this.#loaded.set(page.index, page);
        this.#publish({ error: null });
      },
      (problem: unknown) => {
        this.#runs.delete(from);
        if (!this.#isClosed) this.#publish({ error: problem instanceof Error ? problem.message : String(problem) });
        throw problem;
      },
    );
    this.#runs.set(from, run);
    return run;
  }

  /** NOTE: the runs not here yet, one after another, so a long document never asks for everything at once. */
  #fetchRest(): Promise<void> {
    this.#rest ??= (async () => {
      const count = this.#outline?.pages.length ?? 0;
      for (let from = 0; from < count && !this.#isClosed; from += this.#batch) await this.#run(from);
    })().finally(() => {
      this.#rest = null;
    });
    return this.#rest;
  }
}

/** NOTE: opens the document a source gives. It comes back at once; `opened` and its state say how far it has come. */
export function openDocument(source: DocumentSource, options: OpenDocumentOptions = {}): PagemarkDocument {
  return new PagemarkDocument(source, options);
}
