import type { Box } from "pagemark-core";

import { clamp } from "./dom.ts";
import type { Stage } from "./stage.ts";
import type { PagePoint, ScreenBox } from "./types.ts";

const MIN_ZOOM = 0.15;
const MAX_ZOOM = 8;
const ZOOM_STEP = 1.25;
const COLUMN_PADDING = 24;

export type ViewChange = "zoom" | "scroll" | "resize";

/**
 * NOTE: owns where the pages are: their layout, the zoom, the scroll position, and every conversion between a place
 * on a page and a position on the screen. The other parts ask it; none of them reads page offsets itself.
 */
export type Viewport = {
  /** NOTE: screen pixels per page unit. */
  readonly zoom: number;
  /** NOTE: when the pane last scrolled, on the `performance.now()` clock. */
  readonly lastScrollAt: number;
  /** NOTE: the point of `page` under a screen position, which may lie outside the page's own box. */
  pointOn(page: number, clientX: number, clientY: number): PagePoint | null;
  /** NOTE: the page point under a screen position, or null when it is over no page. */
  pointAt(clientX: number, clientY: number): PagePoint | null;
  toScreen(page: number, box: Box): ScreenBox | null;
  /** NOTE: where a place sits inside the scrolled content, in pixels from its top-left corner. */
  inContent(page: number, box: Box): Box | null;
  /** NOTE: the part of the scrolled content the pane shows, in the same pixels as `inContent`. */
  pane(): Box;
  revealRect(page: number, rect: Box): void;
  goToPage(page: number): void;
  zoomIn(): void;
  zoomOut(): void;
  zoomTo(zoom: number, anchor?: { x: number; y: number }): void;
  fitWidth(): void;
  reportPageInView(): void;
  /** NOTE: called after a zoom has been laid out, once per frame while scrolling, and after a resize that did not zoom. */
  onChange(listener: (reason: ViewChange) => void): void;
  destroy(): void;
};

export function createViewport(stage: Stage, options: { onPageInView?: (page: number) => void }): Viewport {
  const { scroll, pages } = stage;
  const widestPage = Math.max(1, ...pages.map((page) => page.size.width));
  const listeners: Array<(reason: ViewChange) => void> = [];
  let zoom = 1;
  let isFitToWidth = true;
  let scrollFrame = 0;
  let pageInView = -1;
  let lastScrollAt = 0;

  const notify = (reason: ViewChange) => {
    for (const listener of listeners) listener(reason);
  };

  const fitZoom = () => {
    const available = scroll.clientWidth - COLUMN_PADDING * 2;
    return available > 0 ? available / widestPage : 1;
  };

  const layout = () => {
    for (const page of pages) {
      page.node.style.width = `${page.size.width * zoom}px`;
      page.node.style.height = `${page.size.height * zoom}px`;
    }
  };

  const pageAt = (contentY: number) => {
    let nearest = 0;
    for (const page of pages) {
      if (page.node.offsetTop <= contentY) nearest = page.index;
      else break;
    }
    return nearest;
  };

  const pointOn: Viewport["pointOn"] = (index, clientX, clientY) => {
    const page = pages[index];
    if (!page) return null;
    const bounds = scroll.getBoundingClientRect();
    return {
      page: index,
      x: (clientX - bounds.left + scroll.scrollLeft - page.node.offsetLeft) / zoom,
      y: (clientY - bounds.top + scroll.scrollTop - page.node.offsetTop) / zoom,
    };
  };

  const pointAt: Viewport["pointAt"] = (clientX, clientY) => {
    const bounds = scroll.getBoundingClientRect();
    const point = pointOn(pageAt(clientY - bounds.top + scroll.scrollTop), clientX, clientY);
    const size = point ? pages[point.page]?.size : undefined;
    if (!point || !size) return null;
    return point.x >= 0 && point.y >= 0 && point.x <= size.width && point.y <= size.height ? point : null;
  };

  const inContent: Viewport["inContent"] = (index, box) => {
    const page = pages[index];
    if (!page) return null;
    return { x: page.node.offsetLeft + box.x * zoom, y: page.node.offsetTop + box.y * zoom, width: box.width * zoom, height: box.height * zoom };
  };

  const reportPageInView = () => {
    const index = pageAt(scroll.scrollTop + scroll.clientHeight / 2);
    if (index === pageInView) return;
    pageInView = index;
    options.onPageInView?.(index);
  };

  /** NOTE: the page point under `anchor` stays under it, so a zoom never moves what the reader is looking at. */
  const applyZoom = (next: number, anchor?: { x: number; y: number }) => {
    const at = anchor ?? { x: scroll.clientWidth / 2, y: scroll.clientHeight / 2 };
    const held = pages[pageAt(scroll.scrollTop + at.y)];
    const unitX = held ? (scroll.scrollLeft + at.x - held.node.offsetLeft) / zoom : 0;
    const unitY = held ? (scroll.scrollTop + at.y - held.node.offsetTop) / zoom : 0;
    zoom = clamp(next, MIN_ZOOM, MAX_ZOOM);
    layout();
    if (held) {
      scroll.scrollLeft = held.node.offsetLeft + unitX * zoom - at.x;
      scroll.scrollTop = held.node.offsetTop + unitY * zoom - at.y;
    }
    notify("zoom");
  };

  const onWheel = (event: WheelEvent) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    const bounds = scroll.getBoundingClientRect();
    const delta = clamp(event.deltaY, -40, 40);
    isFitToWidth = false;
    applyZoom(zoom * Math.exp(-delta * 0.01), { x: event.clientX - bounds.left, y: event.clientY - bounds.top });
  };

  /** NOTE: two fingers down: how far apart they were and the zoom at that moment, and where the middle between them was last. */
  let pinch: { distance: number; zoom: number; x: number; y: number } | null = null;

  const between = (event: TouchEvent) => {
    const [a, b] = [event.touches[0], event.touches[1]];
    if (!a || !b) return null;
    const bounds = scroll.getBoundingClientRect();
    return { distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2 - bounds.left, y: (a.clientY + b.clientY) / 2 - bounds.top };
  };

  const onTouchStart = (event: TouchEvent) => {
    const span = event.touches.length === 2 ? between(event) : null;
    pinch = span && span.distance > 0 ? { ...span, zoom } : null;
  };

  /**
   * NOTE: two fingers zoom about the place between them, and carry the pages along when they move together. One
   * finger is left to the browser, which scrolls.
   * CONSTRAINT: the browser's own two-finger zoom is turned off with `touch-action` in the stylesheet, and its
   * two-finger scroll by cancelling the move; a move it will not let be cancelled is one it is already scrolling.
   */
  const onTouchMove = (event: TouchEvent) => {
    const span = pinch && event.touches.length === 2 ? between(event) : null;
    if (!pinch || !span) return;
    if (event.cancelable) {
      event.preventDefault();
      scroll.scrollLeft -= span.x - pinch.x;
      scroll.scrollTop -= span.y - pinch.y;
    }
    pinch.x = span.x;
    pinch.y = span.y;
    isFitToWidth = false;
    applyZoom(pinch.zoom * (span.distance / pinch.distance), { x: span.x, y: span.y });
  };

  const onTouchEnd = (event: TouchEvent) => {
    if (event.touches.length < 2) pinch = null;
  };

  const onScroll = () => {
    lastScrollAt = performance.now();
    if (scrollFrame) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      reportPageInView();
      notify("scroll");
    });
  };

  const resizeObserver = new ResizeObserver(() => {
    if (isFitToWidth) applyZoom(fitZoom(), { x: 0, y: 0 });
    else notify("resize");
  });
  resizeObserver.observe(scroll);
  scroll.addEventListener("wheel", onWheel, { passive: false });
  scroll.addEventListener("scroll", onScroll, { passive: true });
  scroll.addEventListener("touchstart", onTouchStart, { passive: true });
  scroll.addEventListener("touchmove", onTouchMove, { passive: false });
  scroll.addEventListener("touchend", onTouchEnd, { passive: true });
  scroll.addEventListener("touchcancel", onTouchEnd, { passive: true });

  zoom = fitZoom();
  layout();

  return {
    get zoom() {
      return zoom;
    },
    get lastScrollAt() {
      return lastScrollAt;
    },
    pointOn,
    pointAt,
    inContent,
    reportPageInView,

    toScreen(index, box) {
      const place = inContent(index, box);
      if (!place) return null;
      const bounds = scroll.getBoundingClientRect();
      return { left: bounds.left - scroll.scrollLeft + place.x, top: bounds.top - scroll.scrollTop + place.y, width: place.width, height: place.height };
    },

    pane: () => ({ x: scroll.scrollLeft, y: scroll.scrollTop, width: scroll.clientWidth, height: scroll.clientHeight }),

    revealRect(index, rect) {
      const place = inContent(index, rect);
      if (!place) return;
      scroll.scrollTo({
        left: place.x + place.width / 2 - scroll.clientWidth / 2,
        top: place.y + place.height / 2 - scroll.clientHeight / 2,
        behavior: "smooth",
      });
    },

    goToPage(index) {
      const page = pages[index];
      if (page) scroll.scrollTo({ top: page.node.offsetTop - COLUMN_PADDING / 2, behavior: "smooth" });
    },

    zoomIn() {
      isFitToWidth = false;
      applyZoom(zoom * ZOOM_STEP);
    },

    zoomOut() {
      isFitToWidth = false;
      applyZoom(zoom / ZOOM_STEP);
    },

    zoomTo(next, anchor) {
      isFitToWidth = false;
      applyZoom(next, anchor);
    },

    fitWidth() {
      isFitToWidth = true;
      applyZoom(fitZoom());
    },

    onChange(listener) {
      listeners.push(listener);
    },

    destroy() {
      cancelAnimationFrame(scrollFrame);
      resizeObserver.disconnect();
      scroll.removeEventListener("wheel", onWheel);
      scroll.removeEventListener("touchstart", onTouchStart);
      scroll.removeEventListener("touchmove", onTouchMove);
      scroll.removeEventListener("touchend", onTouchEnd);
      scroll.removeEventListener("touchcancel", onTouchEnd);
      scroll.removeEventListener("scroll", onScroll);
    },
  };
}
