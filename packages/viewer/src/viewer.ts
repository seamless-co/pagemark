import { createAttachments } from "./attachments.ts";
import { createEvents } from "./events.ts";
import { createLinks } from "./links.ts";
import { createMarks } from "./marks.ts";
import { createPictures } from "./pictures.ts";
import { createPointer } from "./pointer.ts";
import { createStage } from "./stage.ts";
import { createText } from "./text.ts";
import type { Viewer, ViewerEvents, ViewerOptions, ViewerRotation } from "./types.ts";
import { createViewport, MAX_ZOOM, MIN_ZOOM } from "./viewport.ts";

const DEFAULT_LAYER = "marks";

/**
 * NOTE: pagemark's own viewer is one view and six parts over it, and this is the only place that knows all of them.
 * The view says where the pages are. Pictures fills them, text lays their words over them for a reader to select,
 * links lays the file's links over them, marks and attachments draw over them, and the pointer reports what a reader
 * does on them. Each part knows the view alone, so an application can make the same parts over a view of its own.
 * NOTE: everything a part reports is told here as one of the viewer's events, which a caller listens to with `on`.
 * CONSTRAINT: the parts hear of a change in the order they are made here, and that order is part of the behaviour:
 * the pointer and the floats first, then the caller, and pictures are asked for last.
 */
export function createViewer(container: HTMLElement, options: ViewerOptions): Viewer {
  const events = createEvents<ViewerEvents>();
  const stage = createStage(container, options.pages, options.label);
  const view = createViewport(stage, { onPageInView: (page) => events.emit("pageInView", page), fit: options.fit });
  const marks = createMarks(view, { onPress: (point, under) => events.emit("press", point, under) });
  const text = createText(view);
  const links = createLinks(view);
  const pointer = createPointer(view, {
    marksAt: marks.marksAt,
    onPointer: (point) => events.emit("pointer", point),
    onPointerMarks: (under, point) => events.emit("pointerMarks", under, point),
    onDrag: (drag) => events.emit("drag", drag),
    onPress: (point, under) => events.emit("press", point, under),
  });
  const attachments = createAttachments(view);
  view.onChange((reason, shift) => {
    if (reason === "zoom") events.emit("zoom", view.zoom);
    events.emit("view", { zoom: view.zoom, ...shift });
  });
  const pictures = createPictures(view, {
    ...options,
    onIdle: () => events.emit("idle"),
    onFailures: (pages) => events.emit("failures", pages),
    onNear: (pages) => events.emit("pagesNear", pages),
  });
  view.reportPageInView();

  return {
    get zoom() {
      return view.zoom;
    },
    get pageInView() {
      return view.pageInView;
    },
    pageCount: options.pages.length,
    get failedPages() {
      return pictures.failedPages;
    },
    retry: pictures.retry,
    minZoom: MIN_ZOOM,
    maxZoom: MAX_ZOOM,
    pane: view.pane,
    get fit() {
      return view.fit;
    },
    get rotation() {
      return view.rotation;
    },
    get spread() {
      return view.spread;
    },
    on: events.on,
    setLayer: marks.setLayer,
    setMarks: (drawn) => marks.setLayer(DEFAULT_LAYER, drawn),
    setText: text.setText,
    setLinks: links.setLinks,
    focusMark: marks.focusMark,
    pointMark: marks.pointMark,
    attach: attachments.attach,
    revealRect: view.revealRect,
    toScreen: view.toScreen,
    toPage: view.pointAt,
    goToPage: view.goToPage,
    zoomIn: view.zoomIn,
    zoomOut: view.zoomOut,
    zoomTo: view.zoomTo,
    fitWidth: view.fitWidth,
    fitPage: view.fitPage,
    rotateRight: () => view.rotateTo(((view.rotation + 90) % 360) as ViewerRotation),
    rotateLeft: () => view.rotateTo(((view.rotation + 270) % 360) as ViewerRotation),
    rotateTo: view.rotateTo,
    setSpread: view.setSpread,
    moveBy: view.moveBy,

    destroy() {
      events.clear();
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
