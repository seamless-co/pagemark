import type { Viewer, ViewMove } from "pagemark-viewer";

/** NOTE: the part of a viewer a link needs, so a test, or a caller's own viewer, can stand in for one. */
export type LinkableViewer = Pick<Viewer, "zoom" | "zoomTo" | "moveBy"> & {
  on(event: "view", listener: (move: ViewMove) => void): () => void;
};

/** NOTE: two zooms this close, as a share of the zoom, are the same zoom; a viewer following another must not be told to follow back. */
const SAME_ZOOM = 0.0005;

/**
 * NOTE: keeps viewers side by side in step: a zoom in one is the same zoom in the others, and a reader's scroll in
 * one moves the others the same distance on the page. Each keeps its own place, so two versions whose words sit at
 * different heights stay on the same change while they are read, and a viewer that brings its own mark into view
 * takes nobody with it. It returns the function that unlinks them.
 */
export function linkViewers(viewers: ReadonlyArray<LinkableViewer>, options: { scroll?: boolean } = {}): () => void {
  const movesTogether = options.scroll ?? true;
  const stops = viewers.map((leader) =>
    leader.on("view", (move) => {
      for (const follower of viewers) {
        if (follower === leader) continue;
        if (Math.abs(follower.zoom - move.zoom) > move.zoom * SAME_ZOOM) follower.zoomTo(move.zoom);
        if (movesTogether && move.byReader && (move.x !== 0 || move.y !== 0)) follower.moveBy(move.x, move.y);
      }
    }),
  );
  return () => {
    for (const stop of stops) stop();
  };
}
