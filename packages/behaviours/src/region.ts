import { type Box, type PageReading, readRegion, type RegionReading } from "pagemark-core";
import type { PagemarkDocument } from "pagemark-document";
import type { ViewerDrag, ViewerMark } from "pagemark-viewer";

import { Behaviour } from "./behaviour.ts";

/** NOTE: a rectangle dragged on one page; `isFinal` once the drag has ended. */
export type Region = { page: number; box: Box; isFinal: boolean };

export function regionFromDrag(drag: ViewerDrag): Region {
  const box: Box = {
    x: Math.min(drag.from.x, drag.to.x),
    y: Math.min(drag.from.y, drag.to.y),
    width: Math.abs(drag.to.x - drag.from.x),
    height: Math.abs(drag.to.y - drag.from.y),
  };
  return { page: drag.page, box, isFinal: drag.phase === "end" };
}

export function regionReading(pages: ReadonlyArray<PageReading>, region: Region | null): RegionReading | null {
  const page = region ? pages[region.page] : undefined;
  return region && page ? readRegion(page, region.box) : null;
}

/** NOTE: the box itself, and over it the words it caught. */
export function regionMarks(region: Region | null, read: RegionReading | null): ViewerMark[] {
  if (!region) return [];
  const box: ViewerMark = { id: "region", page: region.page, rects: [region.box], tone: "region" };
  return read ? [box, { id: "region-words", page: region.page, rects: read.rects, tone: "selection" }] : [box];
}

export type BoxSelectionState = { region: Region | null; read: RegionReading | null; marks: ViewerMark[] };

const NO_BOX: BoxSelectionState = { region: null, read: null, marks: [] };

/** NOTE: a box a reader drags on a page, and the words inside it, whatever their order on the page. Hand `onDrag` to the viewer. */
export class BoxSelection extends Behaviour<BoxSelectionState> {
  constructor(document: PagemarkDocument | null) {
    super(document, NO_BOX);
  }

  readonly onDrag = (drag: ViewerDrag): void => this.change(this.#of(regionFromDrag(drag)));
  readonly clear = (): void => this.change(NO_BOX);

  protected follow(state: BoxSelectionState): BoxSelectionState {
    return this.#of(state.region);
  }

  #of(region: Region | null): BoxSelectionState {
    if (!region) return NO_BOX;
    const read = regionReading(this.pages, region);
    return { region, read, marks: regionMarks(region, read) };
  }
}
