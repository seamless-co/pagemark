import { createAttachments } from "./attachments.ts";
import { createLinks } from "./links.ts";
import { createMarks } from "./marks.ts";
import { createPictures } from "./pictures.ts";
import { createPointer } from "./pointer.ts";
import { createStage } from "./stage.ts";
import { createText } from "./text.ts";
import type { Viewer, ViewerOptions, ViewMove } from "./types.ts";
import { createViewport } from "./viewport.ts";

const DEFAULT_LAYER = "marks";

/**
 * NOTE: pagemark's own viewer is one view and six parts over it, and this is the only place that knows all of them.
 * The view says where the pages are. Pictures fills them, text lays their words over them for a reader to select,
 * links lays the file's links over them, marks and attachments draw over them, and the pointer reports what a reader
 * does on them. Each part knows the view alone, so an application can make the same parts over a view of its own.
 * CONSTRAINT: the parts hear of a change in the order they are made here, and that order is part of the behaviour:
 * the pointer and the floats first, then the caller, and pictures are asked for last.
 */
export function createViewer(container: HTMLElement, options: ViewerOptions): Viewer {
  const stage = createStage(container, options.pages);
  const view = createViewport(stage, { onPageInView: (page) => options.onPageInView?.(page) });
  const marks = createMarks(view);
  const text = createText(view);
  const links = createLinks(view);
  const pointer = createPointer(view, { ...options, marksAt: marks.marksAt });
  const attachments = createAttachments(view);
  view.onChange((reason) => {
    if (reason === "zoom") options.onZoom?.(view.zoom);
    options.onViewChange?.();
  });
  const pictures = createPictures(view, options);
  const watchers = new Set<(move: ViewMove) => void>();
  view.onChange((_reason, shift) => {
    for (const watcher of watchers) watcher({ zoom: view.zoom, ...shift });
  });
  options.onZoom?.(view.zoom);
  view.reportPageInView();

  return {
    get zoom() {
      return view.zoom;
    },
    setLayer: marks.setLayer,
    setMarks: (drawn) => marks.setLayer(DEFAULT_LAYER, drawn),
    setText: text.setText,
    setLinks: links.setLinks,
    focusMark: marks.focusMark,
    attach: attachments.attach,
    revealRect: view.revealRect,
    toScreen: view.toScreen,
    toPage: view.pointAt,
    goToPage: view.goToPage,
    zoomIn: view.zoomIn,
    zoomOut: view.zoomOut,
    zoomTo: view.zoomTo,
    fitWidth: view.fitWidth,
    moveBy: view.moveBy,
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
      attachments.destroy();
      marks.destroy();
      text.destroy();
      links.destroy();
      view.destroy();
      stage.destroy();
    },
  };
}
