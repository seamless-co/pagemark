import type { Readable } from "pagemark-document";
import type { Viewer, ViewerFit } from "pagemark-viewer";

/** NOTE: what a bar over a viewer shows. */
export type ViewerState = {
  /** NOTE: screen pixels per page unit. */
  zoom: number;
  /** NOTE: what the zoom is held to while the pane changes size, or null after a zoom the reader chose. */
  fit: ViewerFit | null;
  /** NOTE: the page at the middle of the pane, counted from 0. */
  page: number;
  pageCount: number;
};

/** NOTE: the state to show while no viewer is built. */
export const NO_VIEWER: ViewerState = { zoom: 1, fit: null, page: 0, pageCount: 0 };

/** NOTE: the part of a viewer its state is read from, so a test, or a caller's own viewer, can stand in for one. */
export type WatchableViewer = Pick<Viewer, "zoom" | "fit" | "pageInView" | "pageCount"> & {
  on(event: "zoom" | "pageInView", listener: () => void): () => void;
};

/** NOTE: a viewer's fit changes only as it zooms, so these two tell of all four. */
const WATCHED = ["zoom", "pageInView"] as const;

/**
 * NOTE: a viewer's zoom, fit and page as one state that says when it changes. A viewer tells of them in two events; a
 * bar shows them together, and a framework follows one state more easily than several events.
 * NOTE: it holds nothing of its own. Asked, it reads the viewer, and gives the state it gave before while that is
 * still true. It listens to the viewer only while something listens to it.
 */
export function viewerState(viewer: WatchableViewer): Readable<ViewerState> {
  const listeners = new Set<() => void>();
  let stops: Array<() => void> = [];
  let known: ViewerState | null = null;

  const get = (): ViewerState => {
    const page = Math.max(0, viewer.pageInView);
    if (known && known.zoom === viewer.zoom && known.fit === viewer.fit && known.page === page && known.pageCount === viewer.pageCount) return known;
    known = { zoom: viewer.zoom, fit: viewer.fit, page, pageCount: viewer.pageCount };
    return known;
  };

  const tell = () => {
    const before = known;
    if (get() === before) return;
    for (const listener of [...listeners]) listener();
  };

  return {
    get,
    subscribe(listener) {
      if (listeners.size === 0) {
        get();
        stops = WATCHED.map((event) => viewer.on(event, tell));
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size > 0) return;
        for (const stop of stops) stop();
        stops = [];
      };
    },
  };
}
