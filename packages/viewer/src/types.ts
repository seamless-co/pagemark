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
  /**
   * NOTE: what a screen reader says for the mark, such as "Match 2 of 7". A mark with one can be reached with the
   * keyboard and pressed with Enter. One without is drawn and passed over, as a mark that follows the pointer should be.
   */
  label?: string;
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

/** NOTE: what a zoom is held to: the width of the widest page, or a whole page. */
export type ViewerFit = "width" | "page";

/** NOTE: how far the pages are shown turned, clockwise, in degrees. */
export type ViewerRotation = 0 | 90 | 180 | 270;

/** NOTE: how many pages stand side by side: one, or two as in an open book, the first page on the left. */
export type ViewerSpread = "single" | "double";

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
  /** NOTE: names the scrolling pane, which a keyboard reaches, for a screen reader. Left out, the pane has no name. */
  label?: string;
  /** NOTE: what the zoom is held to as the viewer opens: the width of the widest page, the default, or a whole page. */
  fit?: ViewerFit;
};

/**
 * NOTE: what a viewer tells of, and what a listener to each is called with. A listener asks with `viewer.on(name,
 * listener)`, at any time, and any number may ask for the same event.
 */
export type ViewerEvents = {
  /** NOTE: after each zoom, with screen pixels per page unit. */
  zoom: [zoom: number];
  /** NOTE: when the page at the middle of the pane changes. */
  pageInView: [page: number];
  /** NOTE: the point under the pointer while no button is held, or null once it leaves the pages. */
  pointer: [point: PagePoint | null];
  /** NOTE: whenever the set of marks under the pointer changes; empty once it is over none. */
  pointerMarks: [marks: ReadonlyArray<ViewerMark>, point: PagePoint | null];
  /** NOTE: a press that did not become a drag, with the marks under it, each as the caller set it. */
  press: [point: PagePoint, marks: ReadonlyArray<ViewerMark>];
  drag: [drag: ViewerDrag];
  /** NOTE: after every zoom, scroll and resize: for a caller that places its own drawings with `toScreen`, and how two viewers are kept in step. */
  view: [move: ViewMove];
  /** NOTE: each time every page on screen has become as sharp as it needs to be, a good moment for a caller to start its own background downloads. */
  idle: [];
  /** NOTE: every page left with no picture after its tries failed, each time one fails or stops being failed. */
  failures: [pages: ReadonlyArray<number>];
  /** NOTE: the pages on screen and within a pane's height of it, in page order, each time they change: the pages a reader can reach soon, whose words a document fetches. */
  pagesNear: [pages: ReadonlyArray<number>];
};

export type Viewer = {
  /** NOTE: screen pixels per page unit. */
  readonly zoom: number;
  /** NOTE: how far out and how far in the viewer zooms, in screen pixels per page unit; a zoom asked past either stops there. */
  readonly minZoom: number;
  readonly maxZoom: number;
  /** NOTE: the page at the middle of the pane, counted from 0, or -1 until the pane first has a size. */
  readonly pageInView: number;
  readonly pageCount: number;
  /** NOTE: the pages left with no picture after their tries failed, counted from 0. Each page's element carries `data-failed` too. */
  readonly failedPages: ReadonlyArray<number>;
  /** NOTE: tries a failed page again, or every failed page when none is named. */
  retry(page?: number): void;
  /**
   * NOTE: what the zoom is held to while the pane changes size, or null after a zoom the reader chose. A viewer
   * starts held to its `fit` option, the width unless told. It changes only as the viewer zooms, so a listener to
   * `zoom` hears of every change.
   */
  readonly fit: ViewerFit | null;
  /** NOTE: how far every page is shown turned. Like `fit`, it changes only as the viewer zooms. */
  readonly rotation: ViewerRotation;
  /** NOTE: whether pages stand one to a row or two. Like `fit`, it changes only as the viewer zooms. */
  readonly spread: ViewerSpread;
  /**
   * NOTE: the element that scrolls the pages and takes the keyboard. It is the caller's to name, describe and
   * listen on, such as for keys of its own. What is inside it is the viewer's.
   */
  readonly pane: HTMLElement;
  /** NOTE: calls `listener` each time the viewer tells of `event`, until the function it returns is called. */
  on<Name extends keyof ViewerEvents>(event: Name, listener: (...values: ViewerEvents[Name]) => void): () => void;
  /**
   * NOTE: replaces the marks of one named layer; layers are drawn independently, so a hover can change without
   * touching the rest. A mark set again with the boxes it had keeps its elements.
   */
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
  /**
   * NOTE: says which marks a reader is pointing at, by the pointer or from a list beside the pages: every box of
   * each takes `pm-mark-pointed`. It moves nothing and leaves the focus alone, and holds until it is called again.
   */
  pointMark(id: string | ReadonlyArray<string> | null): void;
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
  /** NOTE: zooms until the widest page is as wide as the pane, and keeps it so while the pane changes size. */
  fitWidth(): void;
  /**
   * NOTE: zooms until any page fits the pane whole, puts the page in view in the middle of it, and keeps the zoom
   * so while the pane changes size. Pages of several sizes share the one zoom, at which the largest fits.
   */
  fitPage(): void;
  /**
   * NOTE: shows every page turned a quarter further, clockwise or back, for a scan fed in sideways. A place on a
   * page stays the same place, so marks, text and links turn with their page. What is at the middle of the pane
   * stays there, and a zoom held to the pane is fitted again.
   */
  rotateRight(): void;
  rotateLeft(): void;
  rotateTo(rotation: ViewerRotation): void;
  /**
   * NOTE: stands the pages one to a row or two. Two are a pair as in an open book: the first and second page, the
   * third and fourth, and a last page alone on the left. What is at the middle of the pane stays there, and a zoom
   * held to the pane is fitted again, to the pair. With two to a row, the page in view is the left one of the pair.
   */
  setSpread(spread: ViewerSpread): void;
  /** NOTE: moves the pages under the pane by a distance in page units along the screen, at once and without gliding. */
  moveBy(x: number, y: number): void;
  destroy(): void;
};
