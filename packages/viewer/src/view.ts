import type { Box } from "pagemark-core";

import type { PagePoint, ViewerPage } from "./types.ts";

export type ViewChange = "zoom" | "scroll" | "resize";

/** NOTE: how far the pages moved under the pane, in page units, and whether a reader moved them. */
export type ViewShift = { x: number; y: number; byReader: boolean };

/**
 * NOTE: one page's place in a view: the element sized to it, which every part lays its own layer over. A view may
 * show the element turned; what is laid in it turns with it, and the view's own conversions say where it is.
 */
export type ViewPage = { readonly index: number; readonly size: ViewerPage; readonly node: HTMLElement };

/**
 * NOTE: what every part of a viewer stands on: the pages' elements, where each is on the screen, and word of every
 * change. A part knows nothing else of the frame around it, so the same part works in pagemark's own viewer and in a
 * frame an application built itself.
 * NOTE: pagemark's viewer makes one with its own layout and zoom. `viewOver` makes one over elements an application
 * lays out.
 */
export type View = {
  /** NOTE: the element that scrolls the pages. A part listens on it, and watches which pages are near it. */
  readonly pane: HTMLElement;
  /** NOTE: the element that holds what floats beside a place, inside the scrolled content. */
  readonly floats: HTMLElement;
  readonly pages: ReadonlyArray<ViewPage>;
  /** NOTE: screen pixels per page unit. */
  readonly zoom: number;
  /** NOTE: when the pane last scrolled, on the `performance.now()` clock. */
  readonly lastScrollAt: number;
  /** NOTE: the point of `page` under a screen position, which may lie outside the page's own box. */
  pointOn(page: number, clientX: number, clientY: number): PagePoint | null;
  /** NOTE: the page point under a screen position, or null when it is over no page. */
  pointAt(clientX: number, clientY: number): PagePoint | null;
  /** NOTE: where a place sits inside the scrolled content, in pixels from its top-left corner. */
  inContent(page: number, box: Box): Box | null;
  /** NOTE: the box of `page`, in page units, that a box of the scrolled content covers: `inContent` the other way. It may reach past the page. */
  inPage(page: number, content: Box): Box | null;
  /** NOTE: the part of the scrolled content the pane shows, in the same pixels as `inContent`. */
  paneBox(): Box;
  revealRect(page: number, rect: Box): void;
  goToPage(page: number): void;
  /**
   * NOTE: calls `listener` after a zoom has been laid out, once per frame while scrolling, and after a resize that
   * did not zoom, until the function it returns is called.
   * INVARIANT: listeners hear of a change in the order they were added, so a viewer orders its parts by the order it
   * makes them in.
   */
  onChange(listener: (reason: ViewChange, shift: ViewShift) => void): () => void;
};

/** NOTE: what every part is: something made over a view that lets go of it when asked. */
export type Part = { destroy(): void };
