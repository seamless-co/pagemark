import { findQuote, type Match, type PageReading } from "pagemark-core";

export type LocatedQuote = { quote: string; matches: Match[] };

/** NOTE: a list of quotes, one per line of text, each with every place it occurs. */
export function locateQuotes(pages: ReadonlyArray<PageReading>, text: string): LocatedQuote[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .map((quote) => ({ quote, matches: findQuote(pages, quote) }));
}
