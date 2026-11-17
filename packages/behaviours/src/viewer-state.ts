import type { Readable } from "pagemark-document";
import type { Viewer, ViewerFit, ViewerRotation, ViewerSpread } from "pagemark-viewer";

/** NOTE: what a bar over a viewer shows. */
export type ViewerState = {
  /** NOTE: screen pixels per page unit. */
  zoom: number;
  /** NOTE: what the zoom is held to while the pane changes size, or null after a zoom the reader chose. */
  fit: ViewerFit | null;
  /** NOTE: how far every page is shown turned, clockwise, in degrees. */
  rotation: ViewerRotation;
  /** NOTE: whether pages stand one to a row or two. */
  spread: ViewerSpread;
  /** NOTE: the page at the middle of the pane, counted from 0. Of two to a row, it is the left one. */
  page: number;
  pageCount: number;
  /** NOTE: false once the zoom is as far in as the viewer goes, so a bar can stand its button down. */
  canZoomIn: boolean;
  /** NOTE: false once the zoom is as far out as the viewer goes. */
  canZoomOut: boolean;
};

/** NOTE: the state to show while no viewer is built. */
export const NO_VIEWER: ViewerState = { zoom: 1, fit: null, rotation: 0, spread: "single", page: 0, pageCount: 0, canZoomIn: false, canZoomOut: false };

/**
 * NOTE: the part of a viewer its state is read from, so a test, or a caller's own viewer, can stand in for one. One
 * that gives no `minZoom` or `maxZoom` has no end that way.
 */
export type WatchableViewer = Pick<Viewer, "zoom" | "fit" | "rotation" | "spread" | "pageInView" | "pageCount"> & Partial<Pick<Viewer, "minZoom" | "maxZoom">> & {
  on(event: "zoom" | "pageInView", listener: () => void): () => void;
};

/** NOTE: a viewer's fit, rotation and spread change only as it zooms, so these two tell of everything in the state. */
const WATCHED = ["zoom", "pageInView"] as const;
const KEYS = ["zoom", "fit", "rotation", "spread", "page", "pageCount", "canZoomIn", "canZoomOut"] as const satisfies ReadonlyArray<keyof ViewerState>;

/**
 * NOTE: a viewer's zoom, fit, rotation, spread and page as one state that says when it changes. A viewer tells of them in two events; a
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
    const next: ViewerState = {
      zoom: viewer.zoom,
      fit: viewer.fit,
      rotation: viewer.rotation,
      spread: viewer.spread,
      page,
      pageCount: viewer.pageCount,
      canZoomIn: viewer.maxZoom === undefined || viewer.zoom < viewer.maxZoom,
      canZoomOut: viewer.minZoom === undefined || viewer.zoom > viewer.minZoom,
    };
    if (known && KEYS.every((key) => known?.[key] === next[key])) return known;
    known = next;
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
