export type { Box, DocumentSummary, Line, Match, MatchPart, PageReading, PageSource, Reading, ReadingStatus, Word } from "./types.ts";
export { findQuote, findQuoteOnPage, fold, matchParts, MIN_FOLDED_QUOTE } from "./find.ts";
export { lineAt, lineText, nearestWord, rangeRects, readRegion, wordRangeRects, wordRangeText } from "./locate.ts";
export type { RegionReading } from "./locate.ts";
export { hiddenRuns } from "./hidden.ts";
export type { HiddenRun } from "./hidden.ts";
export { compareReadings } from "./compare.ts";
export type { Change, Span } from "./compare.ts";
