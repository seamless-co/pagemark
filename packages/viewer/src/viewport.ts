import type { Box } from "pagemark-core";

import { clamp, glide } from "./dom.ts";
import type { Stage, StagePage } from "./stage.ts";
import { turnedBox, turnedSize, unturnedBox, unturnedPoint } from "./turn.ts";
import type { ScreenBox, ViewerFit, ViewerRotation, ViewerSpread } from "./types.ts";
import type { View, ViewChange, ViewShift } from "./view.ts";

export const MIN_ZOOM = 0.15;
export const MAX_ZOOM = 8;
const ZOOM_STEP = 1.25;
const COLUMN_PADDING = 24;
/** CONSTRAINT: the space the stylesheet leaves between two pages, which does not grow with the zoom. */
const PAGE_GAP = 16;
/** NOTE: a move the viewer makes itself is over once no scroll has been heard for this long. */
const OWN_MOVE_REST_MS = 200;
/**
 * NOTE: a move of the viewer's own further than this many panes lands at once. Gliding past dozens of pages shows
 * the reader nothing, and the page they asked for is not drawn sharp until the glide ends.
 */
const GLIDE_WITHIN_PANES = 2;

/**
 * NOTE: the view of pagemark's own viewer. It owns where the pages are: their layout, the zoom, the scroll position,
 * and every conversion between a place on a page and a position on the screen. The parts ask it, as they would ask
 * any view, and none of them reads page offsets itself.
 */
export type Viewport = View & {
  toScreen(page: number, box: Box): ScreenBox | null;
  zoomIn(): void;
  zoomOut(): void;
  zoomTo(zoom: number, anchor?: { x: number; y: number }): void;
  fitWidth(): void;
  fitPage(): void;
  readonly fit: ViewerFit | null;
  rotateTo(rotation: ViewerRotation): void;
  readonly rotation: ViewerRotation;
  setSpread(spread: ViewerSpread): void;
  readonly spread: ViewerSpread;
  /** NOTE: moves the pages under the pane by a distance in page units, at once. */
  moveBy(x: number, y: number): void;
  /** NOTE: the page at the middle of the pane, or -1 before it was first worked out. */
  readonly pageInView: number;
  reportPageInView(): void;
  destroy(): void;
};

export function createViewport(stage: Stage, options: { onPageInView?: (page: number) => void; fit?: ViewerFit }): Viewport {
  const { scroll, pages } = stage;
  const listeners = new Set<(reason: ViewChange, shift: ViewShift) => void>();
  const STILL: ViewShift = { x: 0, y: 0, byReader: true };
  let zoom = 1;
  /** INVARIANT: every change of this is followed at once by a zoom, which is how a listener hears of it. */
  let fit: ViewerFit | null = options.fit ?? "width";
  /** INVARIANT: like `fit`, every change of this is followed at once by a zoom being told. */
  let rotation: ViewerRotation = 0;
  /** INVARIANT: like `fit`, every change of this is followed at once by a zoom being told. */
  let spread: ViewerSpread = "single";
  let scrollFrame = 0;
  let pageInView = -1;
  let lastScrollAt = 0;
  /** NOTE: where the pane was when a scroll was last told of, so the next one can say how far it went. */
  let told = { left: 0, top: 0 };
  let isOwnMove = false;
  let ownMoveTimer: ReturnType<typeof setTimeout> | undefined;
  /** NOTE: true once the pane has been laid out at a size; until then the pages have no place to scroll to. */
  let isLaidOut = false;
  /**
   * NOTE: a move asked for before the pane was laid out, made at once when it is. A scroll asked of a pane with no
   * size goes nowhere, and one asked before the first layout is undone by the zoom fitted to the pane, so neither is
   * tried until then.
   */
  let sentTo: { page: number; rect?: Box } | null = null;

  const notify = (reason: ViewChange, shift: ViewShift = STILL) => {
    for (const listener of [...listeners]) listener(reason, shift);
  };

  /** NOTE: a scroll the viewer starts itself, at once or gliding, is its own until the pane has come to rest. */
  const ownMove = () => {
    isOwnMove = true;
    clearTimeout(ownMoveTimer);
    ownMoveTimer = setTimeout(() => {
      isOwnMove = false;
    }, OWN_MOVE_REST_MS);
  };

  /** NOTE: a page as it stands on the screen: as wide as it is high once turned a quarter. */
  const shown = (page: StagePage) => turnedSize(page.size, rotation);

  const across = () => (spread === "double" ? 2 : 1);

  const rowCount = () => Math.ceil(pages.length / across());

  /** NOTE: the pages that stand side by side, by the row's place from the top: one page, or a pair of an open book. */
  const row = (order: number): StagePage[] => pages.slice(order * across(), (order + 1) * across());

  const topOf = (order: number) => Math.min(...row(order).map((page) => page.box.offsetTop));

  /** NOTE: where the pane scrolls to for a page: its row a little below the top, so the page's edge shows. */
  const scrollTopFor = (index: number) => topOf(Math.floor(index / across())) - COLUMN_PADDING / 2;

  const hasSize = () => scroll.clientWidth > 0 && scroll.clientHeight > 0;

  /** NOTE: the viewer's own move to a place in the content: a glide when it is near, at once when it is far. */
  const moveTo = (place: { left?: number; top: number }) => {
    ownMove();
    const isFar = Math.abs(place.top - scroll.scrollTop) > scroll.clientHeight * GLIDE_WITHIN_PANES;
    scroll.scrollTo({ ...place, behavior: isFar ? "instant" : glide() });
  };

  /**
   * NOTE: the widest page of each side and the tallest page of all decide, so every row fits at the one zoom the
   * pages share. Two to a row, the pages of a pair meet at one line down the middle, so the room the pages need is
   * the widest left page beside the widest right page, though no row may hold both.
   * NOTE: the space between the two pages of a pair stays as it is at every zoom, so it is taken from the pane
   * before the pages share it.
   */
  const fittedZoom = (held: ViewerFit) => {
    const sides = Array.from({ length: Math.min(across(), pages.length) }, (_, side) => Math.max(1, ...pages.filter((page) => page.index % across() === side).map((page) => shown(page).width)));
    const width = scroll.clientWidth - COLUMN_PADDING * 2 - Math.max(0, sides.length - 1) * PAGE_GAP;
    const height = scroll.clientHeight - COLUMN_PADDING * 2;
    const byWidth = width > 0 ? width / Math.max(1, sides.reduce((sum, side) => sum + side, 0)) : 1;
    return held === "page" && height > 0 ? Math.min(byWidth, height / Math.max(1, ...pages.map((page) => shown(page).height))) : byWidth;
  };

  const layout = () => {
    scroll.style.setProperty("--pm-zoom", String(zoom));
    scroll.dataset.rotation = String(rotation);
    scroll.dataset.spread = spread;
    for (const page of pages) {
      const size = shown(page);
      page.box.style.width = `${size.width * zoom}px`;
      page.box.style.height = `${size.height * zoom}px`;
      page.node.style.width = `${page.size.width * zoom}px`;
      page.node.style.height = `${page.size.height * zoom}px`;
    }
  };

  /**
   * NOTE: the page at a place in the content: of the last row that starts at or above it, the page it is over or
   * nearer to. Rows start further down one after another, so the row is found by halving.
   */
  const pageAt = (contentX: number, contentY: number) => {
    let [low, high] = [0, rowCount() - 1];
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (topOf(middle) <= contentY) low = middle;
      else high = middle - 1;
    }
    const [left, right] = row(low);
    if (!left) return 0;
    return right && contentX >= (left.box.offsetLeft + left.box.offsetWidth + right.box.offsetLeft) / 2 ? right.index : left.index;
  };

  const pointOn: Viewport["pointOn"] = (index, clientX, clientY) => {
    const page = pages[index];
    if (!page) return null;
    const bounds = scroll.getBoundingClientRect();
    const across = (clientX - bounds.left + scroll.scrollLeft - page.box.offsetLeft) / zoom;
    const down = (clientY - bounds.top + scroll.scrollTop - page.box.offsetTop) / zoom;
    return { page: index, ...unturnedPoint(page.size, rotation, { x: across, y: down }) };
  };

  const pointAt: Viewport["pointAt"] = (clientX, clientY) => {
    const bounds = scroll.getBoundingClientRect();
    const point = pointOn(pageAt(clientX - bounds.left + scroll.scrollLeft, clientY - bounds.top + scroll.scrollTop), clientX, clientY);
    const size = point ? pages[point.page]?.size : undefined;
    if (!point || !size) return null;
    return point.x >= 0 && point.y >= 0 && point.x <= size.width && point.y <= size.height ? point : null;
  };

  const inContent: Viewport["inContent"] = (index, box) => {
    const page = pages[index];
    if (!page) return null;
    const turned = turnedBox(page.size, rotation, box);
    return { x: page.box.offsetLeft + turned.x * zoom, y: page.box.offsetTop + turned.y * zoom, width: turned.width * zoom, height: turned.height * zoom };
  };

  const inPage: Viewport["inPage"] = (index, content) => {
    const page = pages[index];
    if (!page) return null;
    const turned = { x: (content.x - page.box.offsetLeft) / zoom, y: (content.y - page.box.offsetTop) / zoom, width: content.width / zoom, height: content.height / zoom };
    return unturnedBox(page.size, rotation, turned);
  };

  /**
   * NOTE: of a pair, the page in view is the left one, whichever of the two the middle of the pane is over.
   * CONSTRAINT: a pane with no size has no middle, and its pages all stand at the top, so it has no page in view.
   */
  const reportPageInView = () => {
    if (!hasSize()) return;
    const index = pageAt(0, scroll.scrollTop + scroll.clientHeight / 2);
    if (index === pageInView) return;
    pageInView = index;
    options.onPageInView?.(index);
  };

  /**
   * NOTE: what follows every new layout. Keeping a place through it may have scrolled the pane, which is not the
   * pages moving, and the page at the middle of the pane may be another though the pane did not scroll at all.
   */
  const settle = () => {
    told = { left: scroll.scrollLeft, top: scroll.scrollTop };
    reportPageInView();
    notify("zoom");
  };

  /** NOTE: the page point under `anchor` stays under it, so a zoom never moves what the reader is looking at. */
  const applyZoom = (next: number, anchor?: { x: number; y: number }) => {
    const at = anchor ?? { x: scroll.clientWidth / 2, y: scroll.clientHeight / 2 };
    const held = pages[pageAt(scroll.scrollLeft + at.x, scroll.scrollTop + at.y)];
    const unitX = held ? (scroll.scrollLeft + at.x - held.box.offsetLeft) / zoom : 0;
    const unitY = held ? (scroll.scrollTop + at.y - held.box.offsetTop) / zoom : 0;
    zoom = clamp(next, MIN_ZOOM, MAX_ZOOM);
    layout();
    if (held) {
      scroll.scrollLeft = held.box.offsetLeft + unitX * zoom - at.x;
      scroll.scrollTop = held.box.offsetTop + unitY * zoom - at.y;
    }
    settle();
  };

  /** NOTE: fitting a page is for seeing one whole, so the page in view is put in the middle of the pane as well as made to fit it. */
  const fitToPage = () => {
    const held = pages[pageInView] ?? pages[pageAt(0, scroll.scrollTop + scroll.clientHeight / 2)];
    applyZoom(fittedZoom("page"));
    if (!held) return;
    ownMove();
    scroll.scrollTop = held.box.offsetTop - (scroll.clientHeight - shown(held).height * zoom) / 2;
  };

  /**
   * NOTE: lays the pages out another way: turned, or two to a row. The point of a page at the middle of the pane is
   * there again afterwards, as a zoom keeps the point under its anchor. A zoom held to the pane is fitted again,
   * since the pages now take another shape.
   */
  const layOutAgain = (change: () => void) => {
    const middle = { x: scroll.clientWidth / 2, y: scroll.clientHeight / 2 };
    const bounds = scroll.getBoundingClientRect();
    const kept = pointOn(pageAt(scroll.scrollLeft + middle.x, scroll.scrollTop + middle.y), bounds.left + middle.x, bounds.top + middle.y);
    change();
    if (fit === "page") {
      fitToPage();
    } else {
      if (fit) zoom = clamp(fittedZoom(fit), MIN_ZOOM, MAX_ZOOM);
      layout();
      const place = kept ? inContent(kept.page, { x: kept.x, y: kept.y, width: 0, height: 0 }) : null;
      if (place) {
        scroll.scrollLeft = place.x - middle.x;
        scroll.scrollTop = place.y - middle.y;
      }
      settle();
    }
  };

  const onWheel = (event: WheelEvent) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    const bounds = scroll.getBoundingClientRect();
    const delta = clamp(event.deltaY, -40, 40);
    fit = null;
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
    fit = null;
    applyZoom(pinch.zoom * (span.distance / pinch.distance), { x: span.x, y: span.y });
  };

  const onTouchEnd = (event: TouchEvent) => {
    if (event.touches.length < 2) pinch = null;
  };

  const onScroll = () => {
    lastScrollAt = performance.now();
    if (isOwnMove) ownMove();
    if (scrollFrame) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      reportPageInView();
      const shift = { x: (scroll.scrollLeft - told.left) / zoom, y: (scroll.scrollTop - told.top) / zoom, byReader: !isOwnMove };
      told = { left: scroll.scrollLeft, top: scroll.scrollTop };
      notify("scroll", shift);
    });
  };

  /** NOTE: the move kept for the first layout, made at once, since a reader opening a document there should not watch it glide. */
  const makeSentMove = (sent: { page: number; rect?: Box }) => {
    if (fit) zoom = clamp(fittedZoom(fit), MIN_ZOOM, MAX_ZOOM);
    layout();
    ownMove();
    const place = sent.rect ? inContent(sent.page, sent.rect) : null;
    if (place) {
      scroll.scrollLeft = place.x + place.width / 2 - scroll.clientWidth / 2;
      scroll.scrollTop = place.y + place.height / 2 - scroll.clientHeight / 2;
    } else {
      scroll.scrollTop = scrollTopFor(sent.page);
    }
    settle();
  };

  const resizeObserver = new ResizeObserver(() => {
    if (!hasSize()) return;
    isLaidOut = true;
    const sent = sentTo;
    sentTo = null;
    if (sent) makeSentMove(sent);
    else if (fit === "page") fitToPage();
    else if (fit) applyZoom(fittedZoom(fit), { x: 0, y: 0 });
    else notify("resize");
  });
  resizeObserver.observe(scroll);
  scroll.addEventListener("wheel", onWheel, { passive: false });
  scroll.addEventListener("scroll", onScroll, { passive: true });
  scroll.addEventListener("touchstart", onTouchStart, { passive: true });
  scroll.addEventListener("touchmove", onTouchMove, { passive: false });
  scroll.addEventListener("touchend", onTouchEnd, { passive: true });
  scroll.addEventListener("touchcancel", onTouchEnd, { passive: true });

  zoom = fittedZoom(fit);
  layout();

  return {
    pane: scroll,
    floats: stage.floats,
    pages,
    get zoom() {
      return zoom;
    },
    get lastScrollAt() {
      return lastScrollAt;
    },
    get pageInView() {
      return pageInView;
    },
    get fit() {
      return fit;
    },
    get rotation() {
      return rotation;
    },
    get spread() {
      return spread;
    },
    pointOn,
    pointAt,
    inContent,
    inPage,
    reportPageInView,

    toScreen(index, box) {
      const place = inContent(index, box);
      if (!place) return null;
      const bounds = scroll.getBoundingClientRect();
      return { left: bounds.left - scroll.scrollLeft + place.x, top: bounds.top - scroll.scrollTop + place.y, width: place.width, height: place.height };
    },

    paneBox: () => ({ x: scroll.scrollLeft, y: scroll.scrollTop, width: scroll.clientWidth, height: scroll.clientHeight }),

    revealRect(index, rect) {
      if (!pages[index]) return;
      if (!isLaidOut || !hasSize()) {
        sentTo = { page: index, rect };
        return;
      }
      const place = inContent(index, rect);
      if (!place) return;
      moveTo({ left: place.x + place.width / 2 - scroll.clientWidth / 2, top: place.y + place.height / 2 - scroll.clientHeight / 2 });
    },

    goToPage(index) {
      if (!pages[index]) return;
      if (!isLaidOut || !hasSize()) {
        sentTo = { page: index };
        return;
      }
      moveTo({ top: scrollTopFor(index) });
    },

    moveBy(x, y) {
      ownMove();
      scroll.scrollLeft += x * zoom;
      scroll.scrollTop += y * zoom;
    },

    zoomIn() {
      fit = null;
      applyZoom(zoom * ZOOM_STEP);
    },

    zoomOut() {
      fit = null;
      applyZoom(zoom / ZOOM_STEP);
    },

    zoomTo(next, anchor) {
      fit = null;
      applyZoom(next, anchor);
    },

    fitWidth() {
      fit = "width";
      applyZoom(fittedZoom("width"));
    },

    fitPage() {
      fit = "page";
      fitToPage();
    },

    rotateTo(next) {
      if (next === rotation) return;
      layOutAgain(() => {
        rotation = next;
      });
    },

    setSpread(next) {
      if (next === spread) return;
      layOutAgain(() => {
        spread = next;
      });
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
      scroll.removeEventListener("wheel", onWheel);
      scroll.removeEventListener("touchstart", onTouchStart);
      scroll.removeEventListener("touchmove", onTouchMove);
      scroll.removeEventListener("touchend", onTouchEnd);
      scroll.removeEventListener("touchcancel", onTouchEnd);
      scroll.removeEventListener("scroll", onScroll);
    },
  };
}
