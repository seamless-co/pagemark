/**
 * NOTE: every position is in page units from the top-left corner of the upright page, as a reader sees it. A PDF page's
 * unit is the point (1/72 inch); a picture's unit is its own pixel.
 */
export type Box = { x: number; y: number; width: number; height: number };

export type PageSource = "layer" | "ocr";

export type Word = {
  text: string;
  box: Box;
  /** NOTE: the x of every character boundary, one more than the word has characters, so part of a word can be boxed. */
  edges?: number[];
  line: number;
  /** NOTE: where the word sits in the page's `text`. */
  start: number;
  end: number;
  /** NOTE: how sure OCR was of the word, from 0 to 100; absent for a word taken from the text layer. */
  confidence?: number;
  /**
   * NOTE: why a reader cannot see the word though the file carries it: "unseen" when the page shows nothing where it
   * sits, "tiny" when it is too small to read. Absent for a word a reader can see.
   */
  hidden?: "unseen" | "tiny";
};

export type Line = {
  box: Box;
  firstWord: number;
  lastWord: number;
};

/**
 * NOTE: a link a PDF lays over a page: where it lies, and where it leads. `url` is an address a browser may follow
 * safely, as `safeLinkUrl` decides; `page` is another page of the same document, counted from 0.
 */
export type PageLink = { box: Box; url: string } | { box: Box; page: number };

export type PageReading = {
  index: number;
  width: number;
  height: number;
  source: PageSource;
  /** NOTE: what is worth knowing about where the words came from, in words a reader can be shown: why OCR read the page, or that its text layer is an earlier OCR's. */
  sourceReason?: string;
  /** NOTE: how many of the page's words a reader cannot see; absent when they can see every one. */
  hiddenWords?: number;
  /**
   * NOTE: why the page has no words though it may well show some: whoever read it could not, as a browser cannot read
   * a scan. Absent for a page that was read, including one that is simply blank.
   */
  unread?: string;
  /** NOTE: the links the file lays over the page; absent when it has none. */
  links?: PageLink[];
  /** NOTE: the page's words joined by spaces and its lines by line breaks. */
  text: string;
  words: Word[];
  lines: Line[];
};

export type ReadingStatus = "reading" | "ready" | "failed";

export type DocumentSummary = {
  id: string;
  name: string;
  kind: "pdf" | "image";
  status: ReadingStatus;
  error?: string;
  pageCount: number;
  pagesRead: number;
};

export type Reading = DocumentSummary & {
  pages: PageReading[];
};

/** NOTE: the part of a match that lies on one page: its words and one box per line it runs over. */
export type MatchPart = {
  page: number;
  firstWord: number;
  lastWord: number;
  rects: Box[];
};

/** NOTE: one place a quote occurs. It starts on `page`; when it runs over a page break, `continued` is the rest of it, on the page after. */
export type Match = MatchPart & { continued?: MatchPart };
