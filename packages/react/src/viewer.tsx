import { textLines, viewerLinks } from "pagemark-behaviours";
import type { Box } from "pagemark-core";
import { NOT_OPEN, type PagemarkDocument } from "pagemark-document";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { createViewer, type Placement, type Viewer, type ViewerEvents, type ViewerLink, type ViewerMark, type ViewerOptions, type ViewerTextLine } from "pagemark-viewer";

import { useReadable } from "./hooks.ts";

const NO_LINKS: ReadonlyArray<ViewerLink> = [];

/**
 * NOTE: a viewer is given an open `document`, or `pages` and `imageUrl` of the caller's own. A document brings its
 * pages' sizes, its pictures, the text a reader selects and its links, and is told when the screen is idle.
 * Anything given beside it replaces what it would bring: `text={null}` shows no text to select, as for a tool that
 * drags a box over words.
 */
/**
 * NOTE: a prop for each of the viewer's events, named `on` and the event: `onZoom`, `onPress`, `onView`. Each is
 * called with what the event tells. They are made from the viewer's own list of events, so the two cannot differ.
 */
export type PagemarkViewerEvents = { [Name in keyof ViewerEvents as `on${Capitalize<Name>}`]?: (...values: ViewerEvents[Name]) => void };

export type PagemarkViewerProps = Omit<ViewerOptions, "pages" | "imageUrl"> &
  PagemarkViewerEvents & {
  document?: PagemarkDocument | null;
  pages?: ViewerOptions["pages"];
  imageUrl?: ViewerOptions["imageUrl"];
  marks?: ReadonlyArray<ViewerMark>;
  /** NOTE: further named layers of marks, each replaced on its own when its list changes. */
  layers?: Readonly<Record<string, ReadonlyArray<ViewerMark>>>;
  /** NOTE: the mark, or the marks, drawn in the focus colour; the first is scrolled to the middle of the pane. */
  focusedMarkId?: string | ReadonlyArray<string> | null;
  /** NOTE: the marks a reader is pointing at, as from a list beside the pages. They take a ring and nothing moves. */
  pointedMarkId?: string | ReadonlyArray<string> | null;
  /** NOTE: the lines of each page a reader can select and copy. Left out, they are the document's; with no document, the pages have no text to select. */
  text?: ReadonlyArray<ReadonlyArray<ViewerTextLine> | undefined> | null;
  /** NOTE: the links laid over the pages. Left out, they are the document's. */
  links?: ReadonlyArray<ViewerLink>;
  onViewer?: (viewer: Viewer | null) => void;
  className?: string;
};

/**
 * CONSTRAINT: `pages`, `imageUrl` and `tileUrl`, when given, must keep their identity between renders, since a new
 * one builds the viewer again. A document's own keep theirs.
 */
export function PagemarkViewer(props: PagemarkViewerProps) {
  const { document, scales, label, fit, marks, layers, focusedMarkId, pointedMarkId, onViewer, className, pages: ownPages, imageUrl: ownImageUrl, tileUrl: ownTileUrl, text: ownText, links: ownLinks, ...events } = props;
  const read = useReadable(document ?? null, NOT_OPEN);
  const pages = ownPages ?? read.sizes;
  const imageUrl = ownImageUrl ?? document?.pageImage;
  const tileUrl = ownTileUrl ?? document?.tile;
  const brought = useMemo(() => (document ? { text: textLines(read.pages), links: viewerLinks(read.pages) } : null), [document, read.pages]);
  const text = ownText === undefined ? (brought?.text ?? null) : ownText;
  const links = ownLinks ?? brought?.links ?? NO_LINKS;

  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const drawnLayers = useRef(new Map<string, ReadonlyArray<ViewerMark>>());
  const told = {
    ...events,
    onViewer,
    releaseImage: events.releaseImage ?? document?.release,
    /** NOTE: the document fetches the words of the pages near the pane, so the text a reader selects is there when they arrive. */
    onPagesNear: (pages: ReadonlyArray<number>) => {
      document?.near(pages);
      events.onPagesNear?.(pages);
    },
    onIdle: () => {
      document?.whenIdle();
      events.onIdle?.();
    },
  };
  const handlers = useRef(told);
  handlers.current = told;
  /** NOTE: the fit a viewer opens with; a later one does not build the viewer again, since the reader may have zoomed since. */
  const opensWith = useRef(fit);
  opensWith.current = fit;

  useEffect(() => {
    if (!host.current || !imageUrl || pages.length === 0) return undefined;
    const created = createViewer(host.current, { pages, imageUrl, tileUrl, scales, fit: opensWith.current, releaseImage: (url) => handlers.current.releaseImage?.(url) });
    created.on("zoom", (zoom) => handlers.current.onZoom?.(zoom));
    created.on("pageInView", (page) => handlers.current.onPageInView?.(page));
    created.on("pointer", (point) => handlers.current.onPointer?.(point));
    created.on("pointerMarks", (under, point) => handlers.current.onPointerMarks?.(under, point));
    created.on("press", (point, under) => handlers.current.onPress?.(point, under));
    created.on("drag", (drag) => handlers.current.onDrag?.(drag));
    created.on("view", (move) => handlers.current.onView?.(move));
    created.on("idle", () => handlers.current.onIdle?.());
    created.on("failures", (pages) => handlers.current.onFailures?.(pages));
    created.on("pagesNear", (pages) => handlers.current.onPagesNear?.(pages));
    /** NOTE: an event tells of a change, so where the viewer starts is told to these two props here. */
    handlers.current.onZoom?.(created.zoom);
    handlers.current.onPageInView?.(created.pageInView);
    viewer.current = created;
    drawnLayers.current = new Map();
    handlers.current.onViewer?.(created);
    return () => {
      created.destroy();
      viewer.current = null;
      handlers.current.onViewer?.(null);
    };
  }, [pages, imageUrl, tileUrl, scales]);

  /** NOTE: a name is set on the pane and not given when the viewer is made, so a new name does not build the viewer again. */
  useEffect(() => {
    const pane = viewer.current?.pane;
    if (!pane || label === undefined) return undefined;
    pane.setAttribute("role", "group");
    pane.setAttribute("aria-label", label);
    return () => {
      pane.removeAttribute("role");
      pane.removeAttribute("aria-label");
    };
  }, [label, pages, imageUrl, tileUrl, scales]);

  useEffect(() => {
    viewer.current?.setMarks(marks ?? []);
  }, [marks, pages, imageUrl, tileUrl, scales]);

  useEffect(() => {
    const current = viewer.current;
    if (!current) return;
    const wanted = layers ?? {};
    for (const name of drawnLayers.current.keys()) {
      if (!(name in wanted)) {
        current.setLayer(name, []);
        drawnLayers.current.delete(name);
      }
    }
    for (const [name, list] of Object.entries(wanted)) {
      if (drawnLayers.current.get(name) === list) continue;
      current.setLayer(name, list);
      drawnLayers.current.set(name, list);
    }
  }, [layers, pages, imageUrl, tileUrl, scales]);

  useEffect(() => {
    viewer.current?.setText(text ?? null);
  }, [text, pages, imageUrl, tileUrl, scales]);

  useEffect(() => {
    viewer.current?.setLinks(links ?? []);
  }, [links, pages, imageUrl, tileUrl, scales]);

  /** NOTE: a list of ids is a new list on every render, so the focus follows what the ids are and not which list holds them. */
  const focusKey = typeof focusedMarkId === "string" ? focusedMarkId : (focusedMarkId ?? []).join("\n");
  useEffect(() => {
    viewer.current?.focusMark(focusKey === "" ? null : focusKey.split("\n"), { reveal: true });
  }, [focusKey, marks, pages, imageUrl, tileUrl, scales]);

  /** NOTE: the viewer keeps the marks pointed at through a new list of marks, so this follows the ids alone. */
  const pointKey = typeof pointedMarkId === "string" ? pointedMarkId : (pointedMarkId ?? []).join("\n");
  useEffect(() => {
    viewer.current?.pointMark(pointKey === "" ? null : pointKey.split("\n"));
  }, [pointKey, pages, imageUrl, tileUrl, scales]);

  return <div ref={host} className={className} />;
}

export type PagemarkAttachmentProps = {
  viewer: Viewer | null;
  page: number;
  box: Box;
  placement?: Placement;
  gap?: number;
  children: ReactNode;
};

/** NOTE: renders its children at a place on a page; what they are and how they behave is up to the caller. */
export function PagemarkAttachment({ viewer, page, box, placement, gap, children }: PagemarkAttachmentProps) {
  const [host] = useState(() => document.createElement("div"));
  const { x, y, width, height } = box;
  useEffect(() => {
    if (!viewer) return undefined;
    const attachment = viewer.attach(host, { page, box: { x, y, width, height } }, { placement, gap });
    return () => attachment.remove();
  }, [viewer, host, page, x, y, width, height, placement, gap]);
  return createPortal(children, host);
}
