import { pageFinder } from "./page-layers.ts";
import { heldScale } from "./tile-grid.ts";
import { createTiles } from "./tiles.ts";
import type { ViewerOptions } from "./types.ts";
import type { Part, View } from "./view.ts";

const DEFAULT_SCALES = [0.5, 1, 1.5, 2, 2.5, 3, 4, 6];
/** NOTE: an image this share of the screen's own sharpness is drawn rather than the next size up, which costs far more bytes for a difference few can see. */
const SHARPNESS_TOLERANCE = 0.9;
/** NOTE: a page next to the ones on screen is fetched no sharper than this until it comes into view. */
const NEIGHBOUR_MAX_SCALE = 2;
/**
 * NOTE: where tiles can be had, a whole page's picture is held no larger than this. Past it the page costs more to
 * hold than the tiles that cover the pane, which is all a reader sees of a page that large.
 */
const MAX_WHOLE_PIXELS = 6_000_000;
const MAX_SHARP_LOADS = 2;
const MAX_LOAD_FAILURES = 2;
/** NOTE: sharp images wait until scrolling has rested this long, so a page that only flies past costs one small preview. */
const SCROLL_REST_MS = 160;
const SHARPEN_DELAY_MS = 140;

type Fetched = { image: HTMLImageElement; url: string };

type Picture = {
  image: HTMLImageElement;
  loadedScale: number;
  requestedScale: number;
  hasAskedPreview: boolean;
  failures: number;
  loads: AbortController;
  sharpLoad: AbortController | null;
  url: string | null;
};

/**
 * NOTE: owns which picture each page shows: a small one at once, a sharp one for pages on screen and then their
 * neighbours, tiles over the part on screen once a whole picture cannot be sharp enough, and none for pages far away.
 * It asks the caller's `imageUrl` and `tileUrl` for every picture and never draws one itself.
 * NOTE: a page left with no picture after its tries failed is a failed page: its element carries `data-failed`, and
 * it stays so until a retry, a picture that does arrive, or the page going far from view and coming back.
 */
export type Pictures = Part & {
  /** NOTE: the failed pages, counted from 0, in page order. */
  readonly failedPages: ReadonlyArray<number>;
  /** NOTE: tries a failed page again, or every failed page when none is named. */
  retry(page?: number): void;
};

export type PictureOptions = Pick<ViewerOptions, "imageUrl" | "tileUrl" | "releaseImage" | "scales"> & {
  /** NOTE: called each time every page on screen has become as sharp as it needs to be. */
  onIdle?: () => void;
  /** NOTE: called with every failed page each time a page fails or stops being failed. */
  onFailures?: (pages: ReadonlyArray<number>) => void;
  /** NOTE: called with the pages on screen and within a pane's height of it, in page order, each time they change. */
  onNear?: (pages: ReadonlyArray<number>) => void;
};

export function createPictures(view: View, options: PictureOptions): Pictures {
  const { imageUrl, tileUrl } = options;
  const tiles = tileUrl ? createTiles(view, { tileUrl, releaseImage: options.releaseImage }) : null;
  const scales = [...(options.scales ?? DEFAULT_SCALES)].sort((a, b) => a - b);
  const pageIn = pageFinder(view.pages);
  const pictures = view.pages.map((page): Picture => {
    const image = document.createElement("img");
    image.className = "pm-image";
    image.alt = `Page ${page.index + 1}`;
    image.draggable = false;
    page.node.prepend(image);
    return { image, loadedScale: 0, requestedScale: 0, hasAskedPreview: false, failures: 0, loads: new AbortController(), sharpLoad: null, url: null };
  });

  const near = new Set<number>();
  const visible = new Set<number>();
  const kept = new Set<number>();
  const failed = new Set<number>();
  let failedPages: ReadonlyArray<number> = [];

  const tellFailures = () => {
    failedPages = [...failed].sort((first, second) => first - second);
    options.onFailures?.(failedPages);
  };

  /**
   * NOTE: a page is failed once it has nothing to show and no try is left. It stays so through a retry, until a
   * picture arrives or the page goes far from view, so a retry that fails again is no change to tell.
   */
  const judge = (index: number) => {
    const picture = pictures[index];
    const page = view.pages[index];
    if (!picture || !page) return;
    let isFailed = failed.has(index);
    if (picture.loadedScale > 0 || !isHeld(index)) isFailed = false;
    else if (picture.failures >= MAX_LOAD_FAILURES) isFailed = true;
    if (isFailed === failed.has(index)) return;
    if (isFailed) {
      failed.add(index);
      page.node.dataset.failed = "";
    } else {
      failed.delete(index);
      delete page.node.dataset.failed;
    }
    tellFailures();
  };
  let sharpenTimer: ReturnType<typeof setTimeout> | undefined;
  let sharpLoads = 0;
  let isBusy = true;
  let knowsWhatIsOnScreen = false;

  /** NOTE: the pixels for each page unit the screen can show at this zoom. */
  const neededScale = () => view.zoom * (window.devicePixelRatio || 1) * SHARPNESS_TOLERANCE;

  const stepUpTo = (needed: number) => scales.find((scale) => scale >= needed - 0.01) ?? scales[scales.length - 1] ?? 1;

  /** NOTE: a page is asked for no sharper than it has detail to show, and, where tiles can be had, no larger than a whole picture is worth holding. */
  const targetScale = (index: number) => {
    const size = view.pages[index]?.size;
    const wanted = stepUpTo(Math.min(neededScale(), size?.sharpest ?? Number.POSITIVE_INFINITY));
    const asked = visible.has(index) || wanted <= NEIGHBOUR_MAX_SCALE ? wanted : ([...scales].reverse().find((scale) => scale <= NEIGHBOUR_MAX_SCALE) ?? wanted);
    return tiles && size ? heldScale(scales, asked, size, MAX_WHOLE_PIXELS) : asked;
  };

  /** NOTE: a page on screen counts by itself: the watchers tell in no set order, and a picture kept by the browser can be ready before the wider ones have told. */
  const isHeld = (index: number) => visible.has(index) || near.has(index) || kept.has(index);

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

  const show = (index: number, picture: Picture, fetched: Fetched, scale: number) => {
    fetched.image.className = "pm-image";
    fetched.image.alt = picture.image.alt;
    fetched.image.draggable = false;
    fetched.image.dataset.scale = String(scale);
    picture.image.replaceWith(fetched.image);
    picture.image = fetched.image;
    if (picture.url !== null) options.releaseImage?.(picture.url);
    picture.url = fetched.url;
    picture.loadedScale = scale;
    judge(index);
  };

  /** NOTE: a small image shown at once, so a page is never blank while its sharp image travels. */
  const askPreview = (index: number) => {
    const picture = pictures[index];
    const scale = scales[0];
    if (!picture || scale === undefined || picture.loadedScale > 0 || picture.hasAskedPreview) return;
    picture.hasAskedPreview = true;
    const loads = picture.loads;
    fetchImage(index, scale, loads.signal).then(
      (fetched) => {
        if (picture.loadedScale === 0 && isHeld(index)) {
          show(index, picture, fetched, scale);
          return;
        }
        options.releaseImage?.(fetched.url);
        // NOTE: let go of unseen, so the page asks again if it comes back.
        if (!isHeld(index)) picture.hasAskedPreview = false;
      },
      () => {
        if (loads.signal.aborted) return;
        picture.failures += 1;
        judge(index);
      },
    );
  };

  const isSharp = (index: number) => {
    const picture = pictures[index];
    return !picture || picture.failures >= MAX_LOAD_FAILURES || picture.loadedScale >= targetScale(index);
  };

  /** NOTE: a neighbour waits until every page on screen is sharp, so it never shares the connection with one being read. */
  const nextToSharpen = (): number | null => {
    const needs = (index: number) => {
      const picture = pictures[index];
      return picture !== undefined && !isSharp(index) && picture.requestedScale < targetScale(index);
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
    if (performance.now() - view.lastScrollAt < SCROLL_REST_MS) {
      clearTimeout(sharpenTimer);
      sharpenTimer = setTimeout(sharpen, SCROLL_REST_MS);
      return;
    }
    if (knowsWhatIsOnScreen) tiles?.cover(visible, neededScale(), targetScale);
    if ([...visible].every(isSharp)) for (const index of near) askPreview(index);
    while (sharpLoads < MAX_SHARP_LOADS) {
      const index = nextToSharpen();
      const picture = index === null ? undefined : pictures[index];
      if (index === null || !picture) break;
      const scale = targetScale(index);
      picture.requestedScale = scale;
      sharpLoads += 1;
      picture.sharpLoad?.abort();
      const load = new AbortController();
      picture.sharpLoad = load;
      fetchImage(index, scale, load.signal).then(
        (fetched) => {
          if (isHeld(index) && picture.loadedScale < scale) show(index, picture, fetched, scale);
          else {
            options.releaseImage?.(fetched.url);
            if (picture.sharpLoad === load) picture.requestedScale = picture.loadedScale;
          }
          sharpLoads -= 1;
          sharpen();
        },
        () => {
          if (picture.sharpLoad === load) picture.requestedScale = picture.loadedScale;
          if (!load.signal.aborted) picture.failures += 1;
          sharpLoads -= 1;
          judge(index);
          sharpen();
        },
      );
    }
    reportIdle();
  };

  /** NOTE: a page far from view gives its image back, so memory stays bounded however long the document is. */
  const unload = (index: number) => {
    const picture = pictures[index];
    if (!picture) return;
    picture.loads.abort();
    picture.loads = new AbortController();
    picture.sharpLoad?.abort();
    picture.sharpLoad = null;
    if (picture.url !== null) options.releaseImage?.(picture.url);
    picture.url = null;
    picture.image.removeAttribute("src");
    delete picture.image.dataset.scale;
    picture.loadedScale = 0;
    picture.requestedScale = 0;
    picture.hasAskedPreview = false;
    picture.failures = 0;
    judge(index);
  };

  const watch = (pages: Set<number>, rootMargin: string, told: { onLeave?: (index: number) => void; onChange?: () => void } = {}) => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (pages === visible) knowsWhatIsOnScreen = true;
        const before = pages.size;
        let isChanged = false;
        for (const entry of entries) {
          const page = pageIn(entry.target);
          if (!page) continue;
          if (entry.isIntersecting) pages.add(page.index);
          else if (pages.delete(page.index)) {
            isChanged = true;
            told.onLeave?.(page.index);
          }
        }
        if (isChanged || pages.size !== before) told.onChange?.();
        sharpen();
      },
      { root: view.pane, rootMargin },
    );
    for (const page of view.pages) observer.observe(page.node);
    return observer;
  };
  const tellNear = () => options.onNear?.([...near].sort((first, second) => first - second));
  const observers = [watch(visible, "0px"), watch(near, "100% 0px", { onChange: tellNear }), watch(kept, "300% 0px", { onLeave: unload })];

  /** NOTE: a scroll sharpens at once, since `sharpen` itself waits for the pane to rest. A zoom or a resize waits a moment, so several steps draw the last one only. */
  const unwatch = view.onChange((reason) => {
    if (reason === "scroll") {
      sharpen();
      return;
    }
    clearTimeout(sharpenTimer);
    sharpenTimer = setTimeout(sharpen, SHARPEN_DELAY_MS);
  });

  return {
    get failedPages() {
      return failedPages;
    },

    retry(page) {
      for (const index of page === undefined ? [...failed] : [page]) {
        const picture = pictures[index];
        if (!picture || !failed.has(index)) continue;
        picture.failures = 0;
        picture.hasAskedPreview = false;
      }
      sharpen();
    },

    destroy() {
      unwatch();
      clearTimeout(sharpenTimer);
      tiles?.destroy();
      for (const observer of observers) observer.disconnect();
      for (const picture of pictures) {
        picture.loads.abort();
        picture.sharpLoad?.abort();
        if (picture.url !== null) options.releaseImage?.(picture.url);
        picture.image.remove();
      }
    },
  };
}
