import type { Box } from "pagemark-core";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { createViewer, type Placement, type Viewer, type ViewerLink, type ViewerMark, type ViewerOptions, type ViewerTextLine } from "pagemark-viewer";

export type PagemarkViewerProps = ViewerOptions & {
  marks?: ReadonlyArray<ViewerMark>;
  /** NOTE: further named layers of marks, each replaced on its own when its list changes. */
  layers?: Readonly<Record<string, ReadonlyArray<ViewerMark>>>;
  /** NOTE: the mark, or the marks, drawn in the focus colour; the first is scrolled to the middle of the pane. */
  focusedMarkId?: string | ReadonlyArray<string> | null;
  /** NOTE: the lines of each page a reader can select and copy, as `useSelectableText` gives them; left out, the pages have no text to select. */
  text?: ReadonlyArray<ReadonlyArray<ViewerTextLine> | undefined> | null;
  /** NOTE: the links laid over the pages, as `usePageLinks` gives them. */
  links?: ReadonlyArray<ViewerLink>;
  onViewer?: (viewer: Viewer | null) => void;
  className?: string;
};

/** CONSTRAINT: `pages`, `imageUrl` and `tileUrl` must keep their identity between renders, since a new one builds the viewer again. */
export function PagemarkViewer({ pages, imageUrl, tileUrl, scales, marks, layers, focusedMarkId, text, links, onViewer, className, ...events }: PagemarkViewerProps) {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const drawnLayers = useRef(new Map<string, ReadonlyArray<ViewerMark>>());
  const handlers = useRef({ ...events, onViewer });
  handlers.current = { ...events, onViewer };

  useEffect(() => {
    if (!host.current) return undefined;
    const created = createViewer(host.current, {
      pages,
      imageUrl,
      tileUrl,
      scales,
      releaseImage: (url) => handlers.current.releaseImage?.(url),
      onZoom: (zoom) => handlers.current.onZoom?.(zoom),
      onPageInView: (page) => handlers.current.onPageInView?.(page),
      onPointer: (point) => handlers.current.onPointer?.(point),
      onDrag: (drag) => handlers.current.onDrag?.(drag),
      onPress: (point, ids) => handlers.current.onPress?.(point, ids),
      onPointerMarks: (ids, point) => handlers.current.onPointerMarks?.(ids, point),
      onViewChange: () => handlers.current.onViewChange?.(),
      onIdle: () => handlers.current.onIdle?.(),
    });
    viewer.current = created;
    drawnLayers.current = new Map();
    handlers.current.onViewer?.(created);
    return () => {
      created.destroy();
      viewer.current = null;
      handlers.current.onViewer?.(null);
    };
  }, [pages, imageUrl, tileUrl, scales]);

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
