import type { Box } from "pagemark-core";

import { element, glide } from "./dom.ts";
import type { ViewerPage } from "./types.ts";
import type { Part, View, ViewChange, ViewPage, ViewShift } from "./view.ts";

/** NOTE: a move the view makes itself is over once no scroll has been heard for this long. */
const OWN_MOVE_REST_MS = 200;
const SAME_ZOOM = 0.0005;

/** NOTE: one page of an application's own frame: the element it laid out for the page, and the page's size in page units. */
export type FramePage = { node: HTMLElement; size: ViewerPage };

export type FrameOptions = {
  /** NOTE: how the frame goes to a page, for a frame that pages its own way. Left out, the pane is scrolled to the page. */
  goToPage?: (page: number) => void;
};

/**
 * NOTE: a view over a frame an application built itself: its own scrolling element and its own page elements, laid
 * out and zoomed its own way. Everything a part asks is measured from those elements, so the application implements
 * nothing and says nothing when it zooms: the view sees the pages change size.
 * CONSTRAINT: each page element's box is the page. It is as wide and as high as the page times one zoom, the same
 * zoom for every page, with no border or padding of its own and no transform on it or around it.
 * CONSTRAINT: `pane` is an element that scrolls and holds every page element. The pane and the page elements are
 * given `position: relative` where they have no position, since the parts lay their layers inside them.
 */
export function viewOver(pane: HTMLElement, pages: ReadonlyArray<FramePage>, options: FrameOptions = {}): View & Part {
  const staged = pages.map((page, index): ViewPage => ({ index, size: page.size, node: page.node }));
  const listeners = new Set<(reason: ViewChange, shift: ViewShift) => void>();
  const STILL: ViewShift = { x: 0, y: 0, byReader: true };
  const positioned: HTMLElement[] = [];
  let zoom = 1;
  let floats: HTMLDivElement | null = null;
  let lastScrollAt = 0;
  let scrollFrame = 0;
  let told = { left: pane.scrollLeft, top: pane.scrollTop };
  let lastHit: ViewPage | null = null;
  let isOwnMove = false;
  let ownMoveTimer: ReturnType<typeof setTimeout> | undefined;

  const notify = (reason: ViewChange, shift: ViewShift = STILL) => {
    for (const listener of [...listeners]) listener(reason, shift);
  };

  const ownMove = () => {
    isOwnMove = true;
    clearTimeout(ownMoveTimer);
    ownMoveTimer = setTimeout(() => {
      isOwnMove = false;
    }, OWN_MOVE_REST_MS);
  };

  for (const node of [pane, ...staged.map((page) => page.node)]) {
    if (getComputedStyle(node).position !== "static") continue;
    node.style.position = "relative";
    positioned.push(node);
  }

  /** NOTE: the zoom is read from the first page that has a size, since the frame, not the view, decides it. */
  const measuredZoom = () => {
    for (const page of staged) {
      const { width } = page.node.getBoundingClientRect();
      if (width > 0 && page.size.width > 0) return width / page.size.width;
    }
    return zoom;
  };

  /** NOTE: the text over a page sizes its letters from this, as it does from the pane's in pagemark's own viewer. */
  const publishZoom = () => {
    for (const page of staged) page.node.style.setProperty("--pm-zoom", String(zoom));
  };

  const pointOn: View["pointOn"] = (index, clientX, clientY) => {
    const page = staged[index];
    if (!page) return null;
    const bounds = page.node.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return null;
    return { page: index, x: ((clientX - bounds.left) / bounds.width) * page.size.width, y: ((clientY - bounds.top) / bounds.height) * page.size.height };
  };

  const isOver = (page: ViewPage, clientX: number, clientY: number) => {
    const bounds = page.node.getBoundingClientRect();
    return clientX >= bounds.left && clientX <= bounds.right && clientY >= bounds.top && clientY <= bounds.bottom;
  };

  /** NOTE: a pointer mostly stays over the page it was last over, so that page is asked first. */
  const pointAt: View["pointAt"] = (clientX, clientY) => {
    if (!lastHit || !isOver(lastHit, clientX, clientY)) lastHit = staged.find((page) => isOver(page, clientX, clientY)) ?? null;
    return lastHit ? pointOn(lastHit.index, clientX, clientY) : null;
  };

  const inContent: View["inContent"] = (index, box) => {
    const page = staged[index];
    if (!page) return null;
    const bounds = page.node.getBoundingClientRect();
    const frame = pane.getBoundingClientRect();
    return {
      x: bounds.left - frame.left - pane.clientLeft + pane.scrollLeft + box.x * zoom,
      y: bounds.top - frame.top - pane.clientTop + pane.scrollTop + box.y * zoom,
      width: box.width * zoom,
      height: box.height * zoom,
    };
  };

  const inPage: View["inPage"] = (index, content) => {
    const origin = inContent(index, { x: 0, y: 0, width: 0, height: 0 });
    return origin ? { x: (content.x - origin.x) / zoom, y: (content.y - origin.y) / zoom, width: content.width / zoom, height: content.height / zoom } : null;
  };

  const onScroll = () => {
    lastScrollAt = performance.now();
    if (isOwnMove) ownMove();
    if (scrollFrame) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      const shift = { x: (pane.scrollLeft - told.left) / zoom, y: (pane.scrollTop - told.top) / zoom, byReader: !isOwnMove };
      told = { left: pane.scrollLeft, top: pane.scrollTop };
      notify("scroll", shift);
    });
  };

  /** NOTE: a page that changed size is the frame zooming; the pane alone changing size is a resize. */
  const resizeObserver = new ResizeObserver(() => {
    const next = measuredZoom();
    if (Math.abs(next - zoom) <= SAME_ZOOM * zoom) {
      notify("resize");
      return;
    }
    zoom = next;
    publishZoom();
    told = { left: pane.scrollLeft, top: pane.scrollTop };
    notify("zoom");
  });

  zoom = measuredZoom();
  publishZoom();
  resizeObserver.observe(pane);
  for (const page of staged) resizeObserver.observe(page.node);
  pane.addEventListener("scroll", onScroll, { passive: true });

  const scrollTo = (place: Box, align: "middle" | "top") => {
    ownMove();
    pane.scrollTo({
      left: align === "middle" ? place.x + place.width / 2 - pane.clientWidth / 2 : pane.scrollLeft,
      top: align === "middle" ? place.y + place.height / 2 - pane.clientHeight / 2 : place.y,
      behavior: glide(),
    });
  };

  return {
    pane,
    pages: staged,
    pointOn,
    pointAt,
    inContent,
    inPage,
    get zoom() {
      return zoom;
    },
    get lastScrollAt() {
      return lastScrollAt;
    },
    /** NOTE: made when first asked for, so a frame that attaches nothing beside a place gets no element it did not ask for. */
    get floats() {
      if (!floats) {
        floats = element("pm-floats");
        pane.append(floats);
      }
      return floats;
    },

    paneBox: () => ({ x: pane.scrollLeft, y: pane.scrollTop, width: pane.clientWidth, height: pane.clientHeight }),

    revealRect(index, rect) {
      const place = inContent(index, rect);
      if (place) scrollTo(place, "middle");
    },

    goToPage(index) {
      const page = staged[index];
      if (!page) return;
      if (options.goToPage) {
        options.goToPage(index);
        return;
      }
      const place = inContent(index, { x: 0, y: 0, width: page.size.width, height: page.size.height });
      if (place) scrollTo(place, "top");
    },

    onChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    destroy() {
      listeners.clear();
      cancelAnimationFrame(scrollFrame);
      clearTimeout(ownMoveTimer);
      resizeObserver.disconnect();
      pane.removeEventListener("scroll", onScroll);
      floats?.remove();
      for (const page of staged) page.node.style.removeProperty("--pm-zoom");
      for (const node of positioned) node.style.position = "";
    },
  };
}
