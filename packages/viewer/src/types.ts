import type { Box } from "pagemark-core";

export type ViewerPage = {
  width: number;
  height: number;
  /**
   * NOTE: the most pixels for each page unit the page has to show: 1 for a photograph, whose units are its own pixels.
   * Left out, the page can be drawn as sharp as asked, as a PDF's can.
   */
  sharpest?: number;
};

export type ViewerMark<Of = unknown> = {
  /** NOTE: tells the mark from every other in the viewer, and names it to bring it into focus. It says nothing of what the mark is. */
  id: string;
  page: number;
  rects: ReadonlyArray<Box>;
  /** NOTE: names the mark's look; it becomes the class `pm-mark-<tone>`. */
  tone?: string;
  /** NOTE: what the mark stands for, of the caller's own choosing. The viewer keeps it with the mark and never reads it. */
  of?: Of;
};

/**
 * NOTE: one line of a page's text, for a reader to select: its words in reading order, each at its own box, and the
 * line's box, whose top and height every word on it shares.
 */
export type ViewerTextLine = {
  box: Box;
  words: ReadonlyArray<{ text: string; box: Box }>;
};

/**
 * NOTE: a link over a page, as a PDF's own: where it lies, and where it leads, an address or another page counted
 * from 0. `label` is what a screen reader says for it; left out, it is the address, or the page's number.
 */
export type ViewerLink = { page: number; box: Box; label?: string } & ({ url: string } | { toPage: number });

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

/** NOTE: one change of what the pane shows. */
export type ViewMove = {
  /** NOTE: screen pixels per page unit, after the change. */
  zoom: number;
  /** NOTE: how far the pages moved under the pane, in page units; both are 0 for a zoom or a resize. */
  x: number;
  y: number;
  /** NOTE: false for a move the viewer made itself: bringing a mark into view, going to a page, or `moveBy`. */
  byReader: boolean;
};

export type ViewerOptions = {
  pages: ReadonlyArray<ViewerPage>;
  /**
   * NOTE: the address of a page's image drawn at `scale` pixels per page unit. It may be a plain address a server
   * answers, or a promise of one for a source that draws the page itself and hands back an object address. `signal`
   * aborts once the page is no longer wanted.
   */
  imageUrl: (page: number, scale: number, signal: AbortSignal) => string | Promise<string>;
  /**
   * NOTE: the address of the image of one box of a page, in page units, drawn at exactly `scale`. Given, the viewer
   * stays sharp however far in it is zoomed: it keeps a whole page's picture to a modest size and lays tiles of this
   * over the part on screen. Left out, a page is as sharp as its whole picture and no sharper.
   */
  tileUrl?: (page: number, scale: number, box: Box, signal: AbortSignal) => string | Promise<string>;
  /** NOTE: called when the viewer stops using an address `imageUrl` or `tileUrl` gave, so a source can free what it made for it. */
  releaseImage?: (url: string) => void;
  scales?: ReadonlyArray<number>;
  onZoom?: (zoom: number) => void;
  onPageInView?: (page: number) => void;
  /** NOTE: the point under the pointer while no button is held, or null once it leaves the pages. */
  onPointer?: (point: PagePoint | null) => void;
  onDrag?: (drag: ViewerDrag) => void;
  /** NOTE: a press that did not become a drag, with the marks under it, each as the caller set it. */
  onPress?: (point: PagePoint, marks: ReadonlyArray<ViewerMark>) => void;
  /** NOTE: called whenever the set of marks under the pointer changes; empty once it is over none. */
  onPointerMarks?: (marks: ReadonlyArray<ViewerMark>, point: PagePoint | null) => void;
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
  /**
   * NOTE: lays links over the pages. One with an address opens it in a new tab, and only when the address is a web,
   * mail or telephone address; one to a page goes there. A press on a link is the browser's and is not reported.
   */
  setLinks(links: ReadonlyArray<ViewerLink>): void;
  /**
   * NOTE: gives the pages text a reader can select and copy as on any web page, and a screen reader can read: one
   * list of lines for each page, in page order. A page left out, or `null` for all of them, has none. A drag that
   * starts on a word then selects text and is not reported by `onDrag`.
   */
  setText(text: ReadonlyArray<ReadonlyArray<ViewerTextLine> | undefined> | null): void;
  /** NOTE: several marks may be in focus at once, as the pieces of one change are; `reveal` brings the first into view. */
  focusMark(id: string | ReadonlyArray<string> | null, options?: { reveal?: boolean }): void;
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
  /** NOTE: moves the pages under the pane by a distance in page units, at once and without gliding. */
  moveBy(x: number, y: number): void;
  /** NOTE: calls `listener` after every zoom, scroll and resize, until the function it returns is called; how two viewers are kept in step. */
  watchView(listener: (move: ViewMove) => void): () => void;
  destroy(): void;
};
