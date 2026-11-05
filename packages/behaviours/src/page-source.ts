import type { Box } from "pagemark-core";

import { type Readable, writable } from "./store.ts";

/** NOTE: who turns a document's pages into pictures: a server, this browser, or a server until this browser's engine has loaded. */
export type DrawMode = "server" | "browser" | "auto";

/** NOTE: something that draws pages in this browser; `openLocalPdf` from `pagemark-browser` gives one. */
export type LocalDrawer = {
  imageUrl(page: number, scale: number, signal?: AbortSignal): Promise<string>;
  /** NOTE: one box of a page, in page units, drawn at exactly `scale`. A drawer without it leaves tiles to the server. */
  tileUrl?(page: number, scale: number, box: Box, signal?: AbortSignal): Promise<string>;
  releaseImage(url: string): void;
  close(): void;
};

export type PageSourceState = { engine: "off" | "loading" | "ready" | "failed"; error: string | null };

/** NOTE: answers the viewer's `imageUrl` and `releaseImage`, whoever is drawing at the moment. */
export type PageSource = Readable<PageSourceState> & {
  imageUrl(page: number, scale: number, signal: AbortSignal): string | Promise<string>;
  /** NOTE: answers the viewer's `tileUrl`. Left out when whoever draws first in this mode cannot draw one box of a page, so the viewer asks for none. */
  tileUrl?: (page: number, scale: number, box: Box, signal: AbortSignal) => string | Promise<string>;
  releaseImage(url: string): void;
  /** NOTE: starts loading this browser's engine. `browser` mode does so at once; `auto` waits to be told, so the engine never competes with the first page. */
  startLocal(): void;
  stop(): void;
};

export type PageSourceOptions = {
  mode: DrawMode;
  serverUrl(page: number, scale: number): string;
  /** NOTE: the address of one box of a page drawn by the server at exactly `scale`. Left out, the server draws whole pages only. */
  serverTileUrl?: (page: number, scale: number, box: Box) => string;
  /** NOTE: left out, every mode draws on the server. */
  openLocal?: () => Promise<LocalDrawer>;
};

export function createPageSource(options: PageSourceOptions): PageSource {
  const state = writable<PageSourceState>({ engine: "off", error: null });
  const { openLocal } = options;
  let local: LocalDrawer | null = null;
  let opening: Promise<LocalDrawer> | null = null;
  let isStopped = false;

  const startLocal = () => {
    if (options.mode === "server" || !openLocal || opening || isStopped) return;
    state.set({ engine: "loading", error: null });
    opening = openLocal();
    opening.then(
      (drawer) => {
        if (isStopped) {
          drawer.close();
          return;
        }
        local = drawer;
        state.set({ engine: "ready", error: null });
      },
      (problem: unknown) => {
        if (!isStopped) state.set({ engine: "failed", error: problem instanceof Error ? problem.message : String(problem) });
      },
    );
  };
  if (options.mode === "browser") startLocal();

  const localTile = (drawer: LocalDrawer, page: number, scale: number, box: Box, signal: AbortSignal): Promise<string> =>
    drawer.tileUrl ? drawer.tileUrl(page, scale, box, signal) : Promise.reject(new Error("What draws the pages here cannot draw part of a page."));

  const tileUrl: PageSource["tileUrl"] = (page, scale, box, signal) => {
    if (local?.tileUrl) return local.tileUrl(page, scale, box, signal);
    if (options.serverTileUrl) return options.serverTileUrl(page, scale, box);
    return opening ? opening.then((drawer) => localTile(drawer, page, scale, box, signal)) : Promise.reject(new Error("Nothing here can draw part of a page."));
  };
  const canTile = options.serverTileUrl !== undefined || (options.mode === "browser" && openLocal !== undefined);

  return {
    get: state.get,
    subscribe: state.subscribe,
    startLocal,
    ...(canTile ? { tileUrl } : {}),

    imageUrl(page, scale, signal) {
      if (local) return local.imageUrl(page, scale, signal);
      if (options.mode === "browser" && opening) return opening.then((drawer) => drawer.imageUrl(page, scale, signal));
      return options.serverUrl(page, scale);
    },

    releaseImage(url) {
      local?.releaseImage(url);
    },

    stop() {
      isStopped = true;
      local?.close();
      local = null;
    },
  };
}
