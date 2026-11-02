import type { Box } from "pagemark-core";

export type ViewerPage = { width: number; height: number };

export type ViewerMark = {
  id: string;
  page: number;
  rects: ReadonlyArray<Box>;
  /** NOTE: names the mark's look; it becomes the class `pm-mark-<tone>`. */
  tone?: string;
};

/** NOTE: a place on a page, in page units from the page's top-left corner. */
export type PagePoint = { page: number; x: number; y: number };

export type ViewerDrag = {
  phase: "start" | "move" | "end";
  page: number;
  from: { x: number; y: number };
  /** NOTE: held inside the page the drag started on. */
  to: { x: number; y: number };
};

/** NOTE: `over` covers the place and scales with the page; the others sit beside it at the element's own size. */
export type Placement = "over" | "above" | "below" | "left" | "right";

export type Place = { page: number; box: Box };

/** NOTE: an element of the caller's own, held at a place on a page through zoom and scroll. */
export type Attachment = {
  move(place: Place): void;
  remove(): void;
};

export type ScreenBox = { left: number; top: number; width: number; height: number };

export type ViewerOptions = {
  pages: ReadonlyArray<ViewerPage>;
  /**
   * NOTE: the address of a page's image drawn at `scale` pixels per page unit. It may be a plain address a server
   * answers, or a promise of one for a source that draws the page itself and hands back an object address. `signal`
   * aborts once the page is no longer wanted.
   */
  imageUrl: (page: number, scale: number, signal: AbortSignal) => string | Promise<string>;
  /** NOTE: called when the viewer stops using an address `imageUrl` gave, so a source can free what it made for it. */
  releaseImage?: (url: string) => void;
  scales?: ReadonlyArray<number>;
  onZoom?: (zoom: number) => void;
  onPageInView?: (page: number) => void;
  /** NOTE: the point under the pointer while no button is held, or null once it leaves the pages. */
  onPointer?: (point: PagePoint | null) => void;
  onDrag?: (drag: ViewerDrag) => void;
  /** NOTE: a press that did not become a drag, with the marks under it. */
  onPress?: (point: PagePoint, markIds: ReadonlyArray<string>) => void;
  /** NOTE: called whenever the set of marks under the pointer changes; empty once it is over none. */
  onPointerMarks?: (markIds: ReadonlyArray<string>, point: PagePoint | null) => void;
  /** NOTE: called after a zoom, scroll or resize, for a caller that places its own drawings with `toScreen`. */
  onViewChange?: () => void;
  /** NOTE: called each time every page on screen has become as sharp as it needs to be, a good moment for a caller to start its own background downloads. */
  onIdle?: () => void;
};

export type Viewer = {
  /** NOTE: screen pixels per page unit. */
  readonly zoom: number;
  /** NOTE: replaces the marks of one named layer; layers are drawn independently, so a hover can change without touching the rest. */
  setLayer(layer: string, marks: ReadonlyArray<ViewerMark>): void;
  setMarks(marks: ReadonlyArray<ViewerMark>): void;
  focusMark(id: string | null, options?: { reveal?: boolean }): void;
  revealRect(page: number, rect: Box): void;
  /** NOTE: puts the caller's element at a place on a page and keeps it there; the element's content and behaviour stay the caller's. */
  attach(element: HTMLElement, place: Place, options?: { placement?: Placement; gap?: number }): Attachment;
  /** NOTE: where a place on a page is on the screen right now, in the window's coordinates. */
  toScreen(page: number, box: Box): ScreenBox | null;
  /** NOTE: the point of a page under a screen position, or null when it is over no page. */
  toPage(clientX: number, clientY: number): PagePoint | null;
  goToPage(page: number): void;
  zoomIn(): void;
  zoomOut(): void;
  zoomTo(zoom: number, anchor?: { x: number; y: number }): void;
  fitWidth(): void;
  destroy(): void;
};

const DEFAULT_SCALES = [0.5, 1, 1.5, 2, 2.5, 3, 4, 6];
/** NOTE: an image this share of the screen's own sharpness is drawn rather than the next size up, which costs far more bytes for a difference few can see. */
const SHARPNESS_TOLERANCE = 0.9;
/** NOTE: a page next to the ones on screen is fetched no sharper than this until it comes into view. */
const NEIGHBOUR_MAX_SCALE = 2;
const MAX_SHARP_LOADS = 2;
const MAX_LOAD_FAILURES = 2;
/** NOTE: sharp images wait until scrolling has rested this long, so a page that only flies past costs one small preview. */
const SCROLL_REST_MS = 160;
const DEFAULT_LAYER = "marks";
const MIN_ZOOM = 0.15;
const MAX_ZOOM = 8;
const ZOOM_STEP = 1.25;
const COLUMN_PADDING = 24;
const SHARPEN_DELAY_MS = 140;
const DRAG_THRESHOLD_PX = 4;

function element(className: string): HTMLDivElement {
  const node = document.createElement("div");
  node.className = className;
  return node;
}

function unionOf(rects: ReadonlyArray<Box>): Box | null {
  const first = rects[0];
  if (!first) return null;
  let left = first.x;
  let top = first.y;
  let right = first.x + first.width;
  let bottom = first.y + first.height;
  for (const rect of rects) {
    left = Math.min(left, rect.x);
    top = Math.min(top, rect.y);
    right = Math.max(right, rect.x + rect.width);
    bottom = Math.max(bottom, rect.y + rect.height);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

type DrawnMark = { mark: ViewerMark; nodes: HTMLElement[] };

type Fetched = { image: HTMLImageElement; url: string };

type Float = { element: HTMLElement; place: Place; placement: Exclude<Placement, "over">; gap: number };

const PANE_MARGIN = 4;

export function createViewer(container: HTMLElement, options: ViewerOptions): Viewer {
  const { pages, imageUrl } = options;
  const scales = [...(options.scales ?? DEFAULT_SCALES)].sort((a, b) => a - b);
  const widestPage = Math.max(1, ...pages.map((page) => page.width));

  container.classList.add("pm-viewer");
  const scroll = element("pm-scroll");
  scroll.tabIndex = 0;
  const column = element("pm-column");
  const floatLayer = element("pm-floats");
  scroll.append(column, floatLayer);

  const pageNodes = pages.map((page, index) => {
    const node = element("pm-page");
    node.dataset.page = String(index);
    const image = document.createElement("img");
    image.className = "pm-image";
    image.alt = `Page ${index + 1}`;
    image.draggable = false;
    const marks = element("pm-marks");
    const attached = element("pm-attached-layer");
    node.append(image, marks, attached);
    column.append(node);
    return { node, image, marks, attached, page, loadedScale: 0, requestedScale: 0, hasAskedPreview: false, failures: 0, loads: new AbortController(), sharpLoad: null as AbortController | null, url: null as string | null, layers: new Map<string, HTMLElement>() };
  });
  container.replaceChildren(scroll);

  let zoom = 1;
  let isFitToWidth = true;
  let sharpenTimer: ReturnType<typeof setTimeout> | undefined;
  let scrollFrame = 0;
  let pointerFrame = 0;
  let pageInView = -1;
  let focusedId: string | null = null;
  let lastPointer: { clientX: number; clientY: number } | null = null;
  let press: { pointerId: number; clientX: number; clientY: number; start: PagePoint; isDragging: boolean } | null = null;
  let marksUnder = "";
  const layers = new Map<string, Map<string, DrawnMark>>();
  const near = new Set<number>();
  const visible = new Set<number>();
  const kept = new Set<number>();
  let sharpLoads = 0;
  let isBusy = true;
  let knowsWhatIsOnScreen = false;
  let lastScrollAt = 0;
  const floats = new Set<Float>();

  const fitZoom = () => {
    const available = scroll.clientWidth - COLUMN_PADDING * 2;
    return available > 0 ? available / widestPage : 1;
  };

  const layout = () => {
    for (const entry of pageNodes) {
      entry.node.style.width = `${entry.page.width * zoom}px`;
      entry.node.style.height = `${entry.page.height * zoom}px`;
    }
  };

  /** NOTE: beside its place at its own size; it flips to the other side when its side would leave the pane. */
  const placeFloat = (float: Float) => {
    const entry = pageNodes[float.place.page];
    if (!entry) return;
    const left = entry.node.offsetLeft + float.place.box.x * zoom;
    const top = entry.node.offsetTop + float.place.box.y * zoom;
    const width = float.place.box.width * zoom;
    const height = float.place.box.height * zoom;
    const own = { width: float.element.offsetWidth, height: float.element.offsetHeight };
    const viewTop = scroll.scrollTop;
    const viewBottom = viewTop + scroll.clientHeight;
    const fitsAbove = top - float.gap - own.height >= viewTop;
    const fitsBelow = top + height + float.gap + own.height <= viewBottom;
    let placement = float.placement;
    if (placement === "above" && !fitsAbove && fitsBelow) placement = "below";
    else if (placement === "below" && !fitsBelow && fitsAbove) placement = "above";
    let x = left + width / 2 - own.width / 2;
    let y = top + height / 2 - own.height / 2;
    if (placement === "above") y = top - float.gap - own.height;
    else if (placement === "below") y = top + height + float.gap;
    else if (placement === "left") x = left - float.gap - own.width;
    else x = left + width + float.gap;
    if (placement === "above" || placement === "below") {
      const least = scroll.scrollLeft + PANE_MARGIN;
      x = clamp(x, least, Math.max(least, scroll.scrollLeft + scroll.clientWidth - own.width - PANE_MARGIN));
    }
    float.element.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    float.element.dataset.placement = placement;
  };

  const placeFloats = () => {
    for (const float of floats) placeFloat(float);
  };

  const floatObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      for (const float of floats) if (float.element === entry.target) placeFloat(float);
    }
  });

  const wantedScale = () => {
    const needed = zoom * (window.devicePixelRatio || 1) * SHARPNESS_TOLERANCE;
    return scales.find((scale) => scale >= needed - 0.01) ?? scales[scales.length - 1] ?? 1;
  };

  const targetScale = (index: number) => {
    const wanted = wantedScale();
    if (visible.has(index) || wanted <= NEIGHBOUR_MAX_SCALE) return wanted;
    return [...scales].reverse().find((scale) => scale <= NEIGHBOUR_MAX_SCALE) ?? wanted;
  };

  const isHeld = (index: number) => near.has(index) || kept.has(index);

  /**
   * NOTE: the fetched image itself takes the page's place, so nothing is downloaded a second time even where the
   * browser's cache is off, and it is decoded before it is shown, so swapping it in never stalls the page.
   * TRADEOFF: drawing into a canvas the viewer owns was tried, to give memory back explicitly on unload; in Chromium it
   * held about twice the memory of image elements after reading through a long document, so images stay.
   */
  const fetchImage = async (index: number, scale: number, signal: AbortSignal): Promise<Fetched> => {
    const url = await imageUrl(index, scale, signal);
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
    } catch (error) {
      options.releaseImage?.(url);
      throw error;
    }
    return { image, url };
  };

  const show = (entry: (typeof pageNodes)[number], fetched: Fetched, scale: number) => {
    fetched.image.className = "pm-image";
    fetched.image.alt = entry.image.alt;
    fetched.image.draggable = false;
    fetched.image.dataset.scale = String(scale);
    entry.image.replaceWith(fetched.image);
    entry.image = fetched.image;
    if (entry.url !== null) options.releaseImage?.(entry.url);
    entry.url = fetched.url;
    entry.loadedScale = scale;
  };

  /** NOTE: a small image shown at once, so a page is never blank while its sharp image travels. */
  const askPreview = (index: number) => {
    const entry = pageNodes[index];
    const scale = scales[0];
    if (!entry || scale === undefined || entry.loadedScale > 0 || entry.hasAskedPreview) return;
    entry.hasAskedPreview = true;
    fetchImage(index, scale, entry.loads.signal).then(
      (fetched) => {
        if (entry.loadedScale === 0 && isHeld(index)) show(entry, fetched, scale);
        else options.releaseImage?.(fetched.url);
      },
      () => undefined,
    );
  };

  const isSharp = (index: number) => {
    const entry = pageNodes[index];
    return !entry || entry.failures >= MAX_LOAD_FAILURES || entry.loadedScale >= targetScale(index);
  };

  /** NOTE: a neighbour waits until every page on screen is sharp, so it never shares the connection with one being read. */
  const nextToSharpen = (): number | null => {
    const needs = (index: number) => {
      const entry = pageNodes[index];
      return entry !== undefined && !isSharp(index) && entry.requestedScale < targetScale(index);
    };
    const inOrder = (pages: Set<number>) => [...pages].sort((first, second) => first - second);
    if (!knowsWhatIsOnScreen) return null;
    const onScreen = inOrder(visible).find(needs);
    if (onScreen !== undefined) return onScreen;
    if (![...visible].every(isSharp)) return null;
    return inOrder(near).find(needs) ?? null;
  };

  const reportIdle = () => {
    const isIdle = visible.size > 0 && [...visible].every(isSharp);
    if (isIdle && isBusy) options.onIdle?.();
    isBusy = !isIdle;
  };

  /**
   * NOTE: pages on screen are sharpened before their neighbours, a few at a time, so a slow connection serves what is
   * being read first. Asking a page for a sharper picture drops its earlier request, so zooming through several steps
   * draws the last one only.
   */
  const sharpen = () => {
    for (const index of visible) askPreview(index);
    if (performance.now() - lastScrollAt < SCROLL_REST_MS) {
      clearTimeout(sharpenTimer);
      sharpenTimer = setTimeout(sharpen, SCROLL_REST_MS);
      return;
    }
    if ([...visible].every(isSharp)) for (const index of near) askPreview(index);
    while (sharpLoads < MAX_SHARP_LOADS) {
      const index = nextToSharpen();
      const entry = index === null ? undefined : pageNodes[index];
      if (index === null || !entry) break;
      const scale = targetScale(index);
      entry.requestedScale = scale;
      sharpLoads += 1;
      entry.sharpLoad?.abort();
      const load = new AbortController();
      entry.sharpLoad = load;
      fetchImage(index, scale, load.signal).then(
        (fetched) => {
          if (isHeld(index) && entry.loadedScale < scale) show(entry, fetched, scale);
          else options.releaseImage?.(fetched.url);
          sharpLoads -= 1;
          sharpen();
        },
        () => {
          if (entry.sharpLoad === load) entry.requestedScale = entry.loadedScale;
          if (!load.signal.aborted) entry.failures += 1;
          sharpLoads -= 1;
          sharpen();
        },
      );
    }
    reportIdle();
  };

  /** NOTE: a page far from view gives its image back, so memory stays bounded however long the document is. */
  const unload = (index: number) => {
    const entry = pageNodes[index];
    if (!entry) return;
    entry.loads.abort();
    entry.loads = new AbortController();
    entry.sharpLoad?.abort();
    entry.sharpLoad = null;
    if (entry.url !== null) options.releaseImage?.(entry.url);
    entry.url = null;
    entry.image.removeAttribute("src");
    delete entry.image.dataset.scale;
    entry.loadedScale = 0;
    entry.requestedScale = 0;
    entry.hasAskedPreview = false;
  };

  const sharpenSoon = () => {
    clearTimeout(sharpenTimer);
    sharpenTimer = setTimeout(sharpen, SHARPEN_DELAY_MS);
  };

  const pageAt = (contentY: number) => {
    let nearest = 0;
    for (const [index, entry] of pageNodes.entries()) {
      if (entry.node.offsetTop <= contentY) nearest = index;
      else break;
    }
    return nearest;
  };

  /** NOTE: the point of `page` under a screen position, which may lie outside the page's own box. */
  const pointOn = (page: number, clientX: number, clientY: number): PagePoint | null => {
    const entry = pageNodes[page];
    if (!entry) return null;
    const bounds = scroll.getBoundingClientRect();
    return {
      page,
      x: (clientX - bounds.left + scroll.scrollLeft - entry.node.offsetLeft) / zoom,
      y: (clientY - bounds.top + scroll.scrollTop - entry.node.offsetTop) / zoom,
    };
  };

  const pointAt = (clientX: number, clientY: number): PagePoint | null => {
    const bounds = scroll.getBoundingClientRect();
    const point = pointOn(pageAt(clientY - bounds.top + scroll.scrollTop), clientX, clientY);
    const size = point ? pageNodes[point.page]?.page : undefined;
    if (!point || !size) return null;
    return point.x >= 0 && point.y >= 0 && point.x <= size.width && point.y <= size.height ? point : null;
  };

  const marksAt = (point: PagePoint): string[] => {
    const ids: string[] = [];
    for (const drawn of layers.values()) {
      for (const { mark } of drawn.values()) {
        if (mark.page !== point.page) continue;
        const isUnder = mark.rects.some(
          (rect) => point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height,
        );
        if (isUnder) ids.push(mark.id);
      }
    }
    return ids;
  };

  const reportPageInView = () => {
    const index = pageAt(scroll.scrollTop + scroll.clientHeight / 2);
    if (index === pageInView) return;
    pageInView = index;
    options.onPageInView?.(index);
  };

  const reportPointer = () => {
    pointerFrame = 0;
    if (press?.isDragging) return;
    const point = lastPointer ? pointAt(lastPointer.clientX, lastPointer.clientY) : null;
    options.onPointer?.(point);
    const ids = point ? marksAt(point) : [];
    const key = ids.join("\n");
    if (key === marksUnder) return;
    marksUnder = key;
    options.onPointerMarks?.(ids, point);
  };

  const reportPointerSoon = () => {
    if (!pointerFrame) pointerFrame = requestAnimationFrame(reportPointer);
  };

  const applyZoom = (next: number, anchor?: { x: number; y: number }) => {
    const clamped = clamp(next, MIN_ZOOM, MAX_ZOOM);
    const at = anchor ?? { x: scroll.clientWidth / 2, y: scroll.clientHeight / 2 };
    const index = pageAt(scroll.scrollTop + at.y);
    const held = pageNodes[index];
    const unitX = held ? (scroll.scrollLeft + at.x - held.node.offsetLeft) / zoom : 0;
    const unitY = held ? (scroll.scrollTop + at.y - held.node.offsetTop) / zoom : 0;
    zoom = clamped;
    layout();
    if (held) {
      scroll.scrollLeft = held.node.offsetLeft + unitX * zoom - at.x;
      scroll.scrollTop = held.node.offsetTop + unitY * zoom - at.y;
    }
    placeFloats();
    options.onZoom?.(zoom);
    options.onViewChange?.();
    sharpenSoon();
  };

  const onWheel = (event: WheelEvent) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    const bounds = scroll.getBoundingClientRect();
    const delta = clamp(event.deltaY, -40, 40);
    isFitToWidth = false;
    applyZoom(zoom * Math.exp(-delta * 0.01), { x: event.clientX - bounds.left, y: event.clientY - bounds.top });
  };

  const onScroll = () => {
    lastScrollAt = performance.now();
    if (scrollFrame) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      reportPageInView();
      reportPointer();
      placeFloats();
      options.onViewChange?.();
      sharpen();
    });
  };

  const dragTo = (start: PagePoint, clientX: number, clientY: number) => {
    const size = pageNodes[start.page]?.page ?? { width: 0, height: 0 };
    const point = pointOn(start.page, clientX, clientY) ?? start;
    return { x: clamp(point.x, 0, size.width), y: clamp(point.y, 0, size.height) };
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || event.pointerType === "touch") return;
    if (event.target instanceof Element && event.target.closest(".pm-float, .pm-attached")) return;
    const start = pointAt(event.clientX, event.clientY);
    if (!start) return;
    press = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, start, isDragging: false };
    scroll.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: PointerEvent) => {
    lastPointer = { clientX: event.clientX, clientY: event.clientY };
    if (!press || press.pointerId !== event.pointerId) {
      reportPointerSoon();
      return;
    }
    const from = { x: press.start.x, y: press.start.y };
    if (!press.isDragging) {
      if (Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) < DRAG_THRESHOLD_PX) return;
      press.isDragging = true;
      options.onPointer?.(null);
      options.onDrag?.({ phase: "start", page: press.start.page, from, to: from });
    }
    options.onDrag?.({ phase: "move", page: press.start.page, from, to: dragTo(press.start, event.clientX, event.clientY) });
  };

  const onPointerUp = (event: PointerEvent) => {
    if (!press || press.pointerId !== event.pointerId) return;
    const ended = press;
    press = null;
    if (scroll.hasPointerCapture(event.pointerId)) scroll.releasePointerCapture(event.pointerId);
    if (ended.isDragging) {
      const to = dragTo(ended.start, event.clientX, event.clientY);
      options.onDrag?.({ phase: "end", page: ended.start.page, from: { x: ended.start.x, y: ended.start.y }, to });
    } else {
      options.onPress?.(ended.start, marksAt(ended.start));
    }
    reportPointerSoon();
  };

  const onPointerLeave = () => {
    lastPointer = null;
    reportPointerSoon();
  };

  const watch = (pages: Set<number>, rootMargin: string, onLeave?: (index: number) => void) => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (pages === visible) knowsWhatIsOnScreen = true;
        for (const entry of entries) {
          const index = Number((entry.target as HTMLElement).dataset.page);
          if (entry.isIntersecting) pages.add(index);
          else if (pages.delete(index)) onLeave?.(index);
        }
        sharpen();
      },
      { root: scroll, rootMargin },
    );
    for (const entry of pageNodes) observer.observe(entry.node);
    return observer;
  };
  const visibleObserver = watch(visible, "0px");
  const nearObserver = watch(near, "100% 0px");
  const keepObserver = watch(kept, "300% 0px", unload);

  const resizeObserver = new ResizeObserver(() => {
    if (isFitToWidth) {
      applyZoom(fitZoom(), { x: 0, y: 0 });
      return;
    }
    placeFloats();
    options.onViewChange?.();
  });
  resizeObserver.observe(scroll);

  scroll.addEventListener("wheel", onWheel, { passive: false });
  scroll.addEventListener("scroll", onScroll, { passive: true });
  scroll.addEventListener("pointerdown", onPointerDown);
  scroll.addEventListener("pointermove", onPointerMove);
  scroll.addEventListener("pointerup", onPointerUp);
  scroll.addEventListener("pointercancel", onPointerUp);
  scroll.addEventListener("pointerleave", onPointerLeave);

  zoom = fitZoom();
  layout();
  options.onZoom?.(zoom);
  reportPageInView();

  const revealRect = (page: number, rect: Box) => {
    const entry = pageNodes[page];
    if (!entry) return;
    const centerX = entry.node.offsetLeft + (rect.x + rect.width / 2) * zoom;
    const centerY = entry.node.offsetTop + (rect.y + rect.height / 2) * zoom;
    scroll.scrollTo({ left: centerX - scroll.clientWidth / 2, top: centerY - scroll.clientHeight / 2, behavior: "smooth" });
  };

  const findMark = (id: string): DrawnMark | undefined => {
    for (const drawn of layers.values()) {
      const found = drawn.get(id);
      if (found) return found;
    }
    return undefined;
  };

  const focusMark: Viewer["focusMark"] = (id, focusOptions) => {
    if (focusedId) for (const node of findMark(focusedId)?.nodes ?? []) node.classList.remove("pm-mark-focused");
    const target = id ? findMark(id) : undefined;
    focusedId = target ? id : null;
    if (!target) return;
    for (const node of target.nodes) node.classList.add("pm-mark-focused");
    const area = unionOf(target.mark.rects);
    if (focusOptions?.reveal && area) revealRect(target.mark.page, area);
  };

  const setLayer: Viewer["setLayer"] = (layer, marks) => {
    const drawn = new Map<string, DrawnMark>();
    for (const entry of pageNodes) entry.layers.get(layer)?.replaceChildren();
    for (const mark of marks) {
      const entry = pageNodes[mark.page];
      if (!entry) continue;
      let host = entry.layers.get(layer);
      if (!host) {
        host = element("pm-layer");
        host.dataset.layer = layer;
        entry.layers.set(layer, host);
        entry.marks.append(host);
      }
      const nodes: HTMLElement[] = [];
      for (const rect of mark.rects) {
        const node = element(mark.tone ? `pm-mark pm-mark-${mark.tone}` : "pm-mark");
        node.dataset.markId = mark.id;
        node.style.left = `${(rect.x / entry.page.width) * 100}%`;
        node.style.top = `${(rect.y / entry.page.height) * 100}%`;
        node.style.width = `${(rect.width / entry.page.width) * 100}%`;
        node.style.height = `${(rect.height / entry.page.height) * 100}%`;
        host.append(node);
        nodes.push(node);
      }
      drawn.set(mark.id, { mark, nodes });
    }
    layers.set(layer, drawn);
    const kept = focusedId;
    focusedId = null;
    if (kept) focusMark(kept);
  };

  const attach: Viewer["attach"] = (node, place, attachOptions) => {
    const placement = attachOptions?.placement ?? "over";
    if (placement === "over") {
      const put = (to: Place) => {
        const entry = pageNodes[to.page];
        if (!entry) return;
        node.style.left = `${(to.box.x / entry.page.width) * 100}%`;
        node.style.top = `${(to.box.y / entry.page.height) * 100}%`;
        node.style.width = `${(to.box.width / entry.page.width) * 100}%`;
        node.style.height = `${(to.box.height / entry.page.height) * 100}%`;
        entry.attached.append(node);
      };
      node.classList.add("pm-attached");
      put(place);
      return {
        move: put,
        remove: () => {
          node.classList.remove("pm-attached");
          node.remove();
        },
      };
    }
    const float: Float = { element: node, place, placement, gap: attachOptions?.gap ?? 6 };
    node.classList.add("pm-float");
    floatLayer.append(node);
    floats.add(float);
    floatObserver.observe(node);
    placeFloat(float);
    return {
      move: (to) => {
        float.place = to;
        placeFloat(float);
      },
      remove: () => {
        floats.delete(float);
        floatObserver.unobserve(node);
        node.classList.remove("pm-float");
        node.style.transform = "";
        node.remove();
      },
    };
  };

  const toScreen: Viewer["toScreen"] = (page, box) => {
    const entry = pageNodes[page];
    if (!entry) return null;
    const bounds = scroll.getBoundingClientRect();
    return {
      left: bounds.left - scroll.scrollLeft + entry.node.offsetLeft + box.x * zoom,
      top: bounds.top - scroll.scrollTop + entry.node.offsetTop + box.y * zoom,
      width: box.width * zoom,
      height: box.height * zoom,
    };
  };

  return {
    get zoom() {
      return zoom;
    },
    attach,
    toScreen,
    toPage: (clientX, clientY) => pointAt(clientX, clientY),
    setLayer,
    setMarks: (marks) => setLayer(DEFAULT_LAYER, marks),
    focusMark,
    revealRect,

    goToPage(page) {
      const entry = pageNodes[page];
      if (entry) scroll.scrollTo({ top: entry.node.offsetTop - COLUMN_PADDING / 2, behavior: "smooth" });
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

    destroy() {
      clearTimeout(sharpenTimer);
      cancelAnimationFrame(scrollFrame);
      cancelAnimationFrame(pointerFrame);
      nearObserver.disconnect();
      keepObserver.disconnect();
      visibleObserver.disconnect();
      resizeObserver.disconnect();
      floatObserver.disconnect();
      floats.clear();
      for (const entry of pageNodes) {
        entry.loads.abort();
        entry.sharpLoad?.abort();
        if (entry.url !== null) options.releaseImage?.(entry.url);
      }
      scroll.removeEventListener("wheel", onWheel);
      scroll.removeEventListener("scroll", onScroll);
      scroll.removeEventListener("pointerdown", onPointerDown);
      scroll.removeEventListener("pointermove", onPointerMove);
      scroll.removeEventListener("pointerup", onPointerUp);
      scroll.removeEventListener("pointercancel", onPointerUp);
      scroll.removeEventListener("pointerleave", onPointerLeave);
      container.classList.remove("pm-viewer");
      container.replaceChildren();
    },
  };
}
