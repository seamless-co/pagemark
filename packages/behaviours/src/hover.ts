import { lineAt, lineText, type PageReading } from "pagemark-core";
import type { PagemarkDocument } from "pagemark-document";
import type { PagePoint, ViewerMark } from "pagemark-viewer";

import { Behaviour } from "./behaviour.ts";

export type HoveredLine = { page: number; line: number };

/** NOTE: the line under the pointer; the one given back is `current` itself when nothing changed, so a caller can skip the update. */
export function hoveredLine(pages: ReadonlyArray<PageReading>, point: PagePoint | null, current: HoveredLine | null): HoveredLine | null {
  const page = point ? pages[point.page] : undefined;
  const line = point && page ? lineAt(page, point.x, point.y) : null;
  if (!point || line === null) return null;
  return current && current.page === point.page && current.line === line ? current : { page: point.page, line };
}

export function hoverMarks(pages: ReadonlyArray<PageReading>, hovered: HoveredLine | null): ViewerMark[] {
  const line = hovered ? pages[hovered.page]?.lines[hovered.line] : undefined;
  return hovered && line ? [{ id: "hover", page: hovered.page, rects: [line.box], tone: "hover" }] : [];
}

export type LineDescription = {
  page: number;
  text: string;
  source: PageReading["source"];
  sourceReason?: string;
  /** NOTE: the lowest confidence OCR gave any word of the line, or null for a line taken from the text layer. */
  leastSure: number | null;
  /** NOTE: how many of the line's words a reader cannot see. */
  hiddenWords: number;
};

export function describeLine(pages: ReadonlyArray<PageReading>, hovered: HoveredLine | null): LineDescription | null {
  const page = hovered ? pages[hovered.page] : undefined;
  const line = hovered && page ? page.lines[hovered.line] : undefined;
  if (!hovered || !page || !line) return null;
  let leastSure: number | null = null;
  let hiddenWords = 0;
  for (const word of page.words.slice(line.firstWord, line.lastWord + 1)) {
    if (word.confidence !== undefined) leastSure = Math.min(leastSure ?? 100, word.confidence);
    if (word.hidden) hiddenWords += 1;
  }
  return { page: hovered.page, text: lineText(page, hovered.line), source: page.source, sourceReason: page.sourceReason, leastSure, hiddenWords };
}

export type LineHoverState = { hovered: HoveredLine | null; line: LineDescription | null; marks: ViewerMark[] };

const NO_HOVER: LineHoverState = { hovered: null, line: null, marks: [] };

/** NOTE: follows the pointer over a document's lines: the line under it, marked, and what was read there. Hand `onPointer` to the viewer. */
export class LineHover extends Behaviour<LineHoverState> {
  constructor(document: PagemarkDocument | null) {
    super(document, NO_HOVER);
  }

  readonly onPointer = (point: PagePoint | null): void => {
    const state = this.get();
    const hovered = hoveredLine(this.pages, point, state.hovered);
    if (hovered !== state.hovered) this.change(this.#over(hovered));
  };

  protected follow(state: LineHoverState): LineHoverState {
    return this.#over(state.hovered);
  }

  #over(hovered: HoveredLine | null): LineHoverState {
    const line = describeLine(this.pages, hovered);
    return hovered && line ? { hovered, line, marks: hoverMarks(this.pages, hovered) } : NO_HOVER;
  }
}
