import { createLayers } from "./layers.ts";
import { createLinks } from "./links.ts";
import { createPictures } from "./pictures.ts";
import { createPointer } from "./pointer.ts";
import { createStage } from "./stage.ts";
import { createText } from "./text.ts";
import type { Viewer, ViewerOptions, ViewMove } from "./types.ts";
import { createViewport } from "./viewport.ts";

const DEFAULT_LAYER = "marks";

/**
 * NOTE: the viewer is six parts over one stage, and this is the only place that knows all of them: the viewport says
 * where the pages are, pictures fills them, text lays their words over them for a reader to select, links lays the
 * file's links over them, layers draws over them, and the pointer reports what a reader does on them.
 * CONSTRAINT: the order the parts hear of a change is part of the behaviour: floats are placed before a caller is told
 * the view changed, and pictures are asked for last.
 */
export function createViewer(container: HTMLElement, options: ViewerOptions): Viewer {
  const stage = createStage(container, options.pages);
  const viewport = createViewport(stage, { onPageInView: (page) => options.onPageInView?.(page) });
  const layers = createLayers(stage, viewport);
  const text = createText(stage);
  const links = createLinks(stage, viewport);
  const pointer = createPointer(stage, viewport, layers, options);
  const pictures = createPictures(stage, viewport, options);
  const watchers = new Set<(move: ViewMove) => void>();

  viewport.onChange((reason, shift) => {
    if (reason === "scroll") pointer.report();
    layers.placeFloats();
    if (reason === "zoom") options.onZoom?.(viewport.zoom);
    options.onViewChange?.();
    if (reason === "zoom" || reason === "resize") pictures.sharpenSoon();
    if (reason === "scroll") pictures.sharpen();
    for (const watcher of watchers) watcher({ zoom: viewport.zoom, ...shift });
  });
  options.onZoom?.(viewport.zoom);
  viewport.reportPageInView();

  return {
    get zoom() {
      return viewport.zoom;
    },
    setLayer: layers.setLayer,
    setMarks: (marks) => layers.setLayer(DEFAULT_LAYER, marks),
    setText: text.setText,
    setLinks: links.setLinks,
    focusMark: layers.focusMark,
    attach: layers.attach,
    revealRect: viewport.revealRect,
    toScreen: viewport.toScreen,
    toPage: viewport.pointAt,
    goToPage: viewport.goToPage,
    zoomIn: viewport.zoomIn,
    zoomOut: viewport.zoomOut,
    zoomTo: viewport.zoomTo,
    fitWidth: viewport.fitWidth,
    moveBy: viewport.moveBy,
    watchView(listener) {
      watchers.add(listener);
      return () => {
        watchers.delete(listener);
      };
    },

    destroy() {
      watchers.clear();
      pictures.destroy();
      pointer.destroy();
      layers.destroy();
      text.destroy();
      links.destroy();
      viewport.destroy();
      stage.destroy();
    },
  };
}
