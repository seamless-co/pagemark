import type { Box } from "pagemark-core";

import { element } from "./dom.ts";
import type { Stage } from "./stage.ts";
import { TILE_PIXELS, type Tile, tileScale, tilesOver } from "./tile-grid.ts";
import type { ViewerOptions } from "./types.ts";
import type { Viewport } from "./viewport.ts";

const MAX_TILE_LOADS = 6;
const MAX_LOAD_FAILURES = 2;
/** NOTE: loaded tiles this many tiles outside the pane are kept, so a short move back shows them with nothing fetched. */
const KEPT_AROUND = 1;
const SAME = 0.01;

type Held = {
  key: string;
  page: number;
  scale: number;
  tile: Tile;
  image: HTMLImageElement | null;
  url: string | null;
  load: AbortController | null;
  failures: number;
};

/** NOTE: what the pages on screen need right now: the scale their tiles are drawn at, the tiles themselves, and the part of the page around the pane. */
type Need = { scale: number; keys: Set<string>; around: Box; middle: { x: number; y: number } };

/**
 * NOTE: keeps the part of a page on screen sharp when a whole picture of the page no longer can be: it lays tiles
 * over the page's picture, only where the pane is, and gives them back as the pane moves on. What it holds is bounded
 * by the pane, however far in the zoom is and however large the page.
 */
export type Tiles = {
  /** NOTE: `needed` is the pixels for each page unit the screen can show; `held` is the scale a page's whole picture is kept at. */
  cover(pages: Iterable<number>, needed: number, held: (page: number) => number): void;
  destroy(): void;
};

type TileOptions = Required<Pick<ViewerOptions, "tileUrl">> & Pick<ViewerOptions, "releaseImage">;

function overlaps(first: Box, second: Box): boolean {
  return first.x < second.x + second.width && second.x < first.x + first.width && first.y < second.y + second.height && second.y < first.y + first.height;
}

export function createTiles(stage: Stage, viewport: Viewport, options: TileOptions): Tiles {
  const held = new Map<string, Held>();
  const layers = new Map<number, HTMLDivElement>();
  let needs = new Map<number, Need>();
  let loading = 0;

  /** NOTE: the part of a page inside the pane, in page units, or null when none of it is. */
  const viewOf = (index: number): Box | null => {
    const page = stage.pages[index];
    const place = page ? viewport.inContent(index, { x: 0, y: 0, width: page.size.width, height: page.size.height }) : null;
    if (!place) return null;
    const pane = viewport.pane();
    const left = Math.max(pane.x, place.x);
    const top = Math.max(pane.y, place.y);
    const right = Math.min(pane.x + pane.width, place.x + place.width);
    const bottom = Math.min(pane.y + pane.height, place.y + place.height);
    if (right <= left || bottom <= top) return null;
    const { zoom } = viewport;
    return { x: (left - place.x) / zoom, y: (top - place.y) / zoom, width: (right - left) / zoom, height: (bottom - top) / zoom };
  };

  const layerOf = (index: number): HTMLDivElement | null => {
    const page = stage.pages[index];
    if (!page) return null;
    const known = layers.get(index);
    if (known) return known;
    const layer = element("pm-tiles");
    page.node.insertBefore(layer, page.marks);
    layers.set(index, layer);
    return layer;
  };

  const remove = (tile: Held) => {
    tile.load?.abort();
    tile.image?.remove();
    if (tile.url !== null) options.releaseImage?.(tile.url);
    held.delete(tile.key);
  };

  const isSettled = (tile: Held | undefined) => tile !== undefined && (tile.image !== null || tile.failures >= MAX_LOAD_FAILURES);

  /** NOTE: tiles of an earlier zoom stay over the page until every tile of this one is there, so zooming never shows the soft picture underneath for a moment. */
  const dropOutgrown = (page: number) => {
    const need = needs.get(page);
    if (!need || ![...need.keys].every((key) => isSettled(held.get(key)))) return;
    for (const tile of [...held.values()]) if (tile.page === page && tile.scale !== need.scale) remove(tile);
  };

  const fetchTile = async (tile: Held, signal: AbortSignal): Promise<{ image: HTMLImageElement; url: string }> => {
    const url = await options.tileUrl(tile.page, tile.scale, tile.tile.box, signal);
    const image = new Image();
    /** NOTE: a browser fetches an image itself and takes no signal, so a tile no longer wanted is stopped by taking its address away. */
    const stop = () => image.removeAttribute("src");
    signal.addEventListener("abort", stop, { once: true });
    try {
      if (signal.aborted) throw new DOMException("The tile is no longer wanted.", "AbortError");
      image.src = url;
      await image.decode();
      if (signal.aborted) throw new DOMException("The tile is no longer wanted.", "AbortError");
    } catch (error) {
      options.releaseImage?.(url);
      throw error;
    } finally {
      signal.removeEventListener("abort", stop);
    }
    return { image, url };
  };

  const show = (tile: Held, image: HTMLImageElement, url: string) => {
    const page = stage.pages[tile.page];
    const layer = layerOf(tile.page);
    if (!page || !layer) return;
    const { box } = tile.tile;
    image.className = "pm-tile";
    image.alt = "";
    image.draggable = false;
    image.dataset.scale = String(tile.scale);
    image.style.left = `${(box.x / page.size.width) * 100}%`;
    image.style.top = `${(box.y / page.size.height) * 100}%`;
    image.style.width = `${(box.width / page.size.width) * 100}%`;
    image.style.height = `${(box.height / page.size.height) * 100}%`;
    layer.append(image);
    tile.image = image;
    tile.url = url;
  };

  /** NOTE: the tile nearest the middle of the pane is fetched first, so what a reader is looking at turns sharp before its surroundings. */
  const nextToLoad = (): Held | null => {
    let nearest: Held | null = null;
    let least = Number.POSITIVE_INFINITY;
    for (const tile of held.values()) {
      const need = needs.get(tile.page);
      if (tile.image || tile.load || tile.failures >= MAX_LOAD_FAILURES || !need?.keys.has(tile.key)) continue;
      const { box } = tile.tile;
      const apart = Math.hypot(box.x + box.width / 2 - need.middle.x, box.y + box.height / 2 - need.middle.y) * viewport.zoom;
      if (apart < least) {
        least = apart;
        nearest = tile;
      }
    }
    return nearest;
  };

  const load = () => {
    for (let tile = nextToLoad(); tile && loading < MAX_TILE_LOADS; tile = nextToLoad()) {
      const wanted = tile;
      const fetching = new AbortController();
      wanted.load = fetching;
      loading += 1;
      fetchTile(wanted, fetching.signal).then(
        ({ image, url }) => {
          loading -= 1;
          wanted.load = null;
          if (held.get(wanted.key) === wanted) {
            show(wanted, image, url);
            dropOutgrown(wanted.page);
          } else {
            options.releaseImage?.(url);
          }
          load();
        },
        () => {
          loading -= 1;
          wanted.load = null;
          if (!fetching.signal.aborted) wanted.failures += 1;
          if (held.get(wanted.key) === wanted) dropOutgrown(wanted.page);
          load();
        },
      );
    }
  };

  return {
    cover(pages, needed, heldScale) {
      needs = new Map();
      for (const index of pages) {
        const page = stage.pages[index];
        const view = page ? viewOf(index) : null;
        if (!page || !view) continue;
        const sharpest = page.size.sharpest ?? Number.POSITIVE_INFINITY;
        if (heldScale(index) >= Math.min(needed, sharpest) - SAME) continue;
        const scale = tileScale(needed, sharpest);
        const margin = (TILE_PIXELS / scale) * KEPT_AROUND;
        const keys = new Set<string>();
        for (const tile of tilesOver(page.size, scale, view)) {
          const key = `${index}/${scale}/${tile.column}/${tile.row}`;
          keys.add(key);
          if (!held.has(key)) held.set(key, { key, page: index, scale, tile, image: null, url: null, load: null, failures: 0 });
        }
        needs.set(index, {
          scale,
          keys,
          around: { x: view.x - margin, y: view.y - margin, width: view.width + margin * 2, height: view.height + margin * 2 },
          middle: { x: view.x + view.width / 2, y: view.y + view.height / 2 },
        });
      }
      for (const tile of [...held.values()]) {
        const need = needs.get(tile.page);
        if (need?.keys.has(tile.key)) continue;
        if (!need || !tile.image || !overlaps(tile.tile.box, need.around)) remove(tile);
      }
      for (const page of needs.keys()) dropOutgrown(page);
      load();
    },

    destroy() {
      for (const tile of [...held.values()]) remove(tile);
      for (const layer of layers.values()) layer.remove();
    },
  };
}
