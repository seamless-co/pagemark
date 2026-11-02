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
};

export type Line = {
  box: Box;
  firstWord: number;
  lastWord: number;
};

export type PageReading = {
  index: number;
  width: number;
  height: number;
  source: PageSource;
  /** NOTE: why a page was read by OCR, in words a reader can be shown. */
  sourceReason?: string;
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

/** NOTE: one place a quote occurs: its words and one box per line it runs over. */
export type Match = {
  page: number;
  firstWord: number;
  lastWord: number;
  rects: Box[];
};
