# Locate text

This guide covers both directions of locating: from text to a place on the page, and from a place to the text there.
Each task works on a reading's pages, so it runs the same in a browser and in Node.js.

## Before you start

You have a document's pages. In a browser, `useDocumentState(document).pages` or `document.pages` gives them. On a
server, `GET /api/documents/:id/reading` does. The examples call them `pages`.

## Find a quote

`findQuote` returns every place a quote occurs. Each match has its page, its range of words and one box for each
line it runs over.

```ts
import { findQuote } from "pagemark/core";

const matches = findQuote(pages, "hourly rate");
```

The match is folded: case, accents, punctuation, spacing and line breaks are ignored, and a different letter never
matches. A quote that folds to fewer than two characters finds nothing.

In React, `useSearch` adds a mark for each match and keeps one match in focus:

```tsx
const search = useSearch(document, quote);

<PagemarkViewer document={document} marks={search.marks} focusedMarkId={search.focusedMarkIds} />
<button onClick={search.next}>Next</button>
```

`search.matches.length` is the count, and `search.focused` is the match in focus, counted from 0. While the document
is still being read, `search.isPartial` is true and the count covers the pages read so far.

## Find several quotes

`locateQuotes` takes text with one quote on each line and returns each quote with its matches. A quote with no
match is in the list with none, so you can say that it was not found.

```ts
import { locateQuotes, quoteMarks } from "pagemark/behaviours";

const located = locateQuotes(pages, "hourly rate\nSchedule B");
const marks = quoteMarks(located);
```

Each mark carries the quote it stands for, so a press on a mark leads back to the quote with no id to read:

```tsx
onPress={(_point, pressed) => {
  const mark = markOfKind(pressed, "quote");
  if (mark) console.log(mark.of.text, mark.of.quote, mark.of.order);
}}
```

`mark.of.quote` is the quote's place in the list, and `mark.of.order` the place among that quote's matches. To bring
one match into focus, hand the viewer `markIds(marks, order)` for the marks of one quote.

## Handle a quote that runs over a page break

A match that starts on one page and ends on the next has `continued`, the part on the next page. `matchParts`
gives both parts as a list, so the same code handles either case.

```ts
import { matchParts } from "pagemark/core";

for (const part of matchParts(match)) console.log(part.page, part.rects);
```

`matchMarks` already makes a mark for each part.

## Read what is inside a box

`readRegion` returns the words whose centre lies inside a box, in reading order.

```ts
import { readRegion } from "pagemark/core";

const { text, wordCount, rects } = readRegion(pages[0], { x: 72, y: 100, width: 200, height: 40 });
```

To let a reader drag the box, hand `useBoxSelection`'s `onDrag` to the viewer while a drag means a box. Turn the
viewer's text off meanwhile, so a drag that starts on a word is not the browser's:

```tsx
const box = useBoxSelection(document);

<PagemarkViewer document={document} text={null} layers={{ region: box.marks }} onDrag={box.onDrag} />
<pre>{box.read?.text}</pre>
```

## Let a reader select words

A reader selects and copies text with the browser's own selection whenever the viewer has a document. That needs
nothing from you.

To keep what a reader picked as a mark of your own, with its words and boxes, use `useWordSelection`. It turns a
drag into the words between where it began and where it is now, in reading order.

```tsx
const selected = useWordSelection(document);

<PagemarkViewer document={document} text={null} layers={{ selection: selected.marks }} onDrag={selected.onDrag} />
```

`selected.text` is the text and `selected.range` the words. `selected.clear()` puts the selection down.

A viewer has one `onDrag`. Hand it the word selection's or the box selection's, depending on what a drag means at
that moment.

## Show what was read under the pointer

`useLineHover` follows the pointer and describes the line under it.

```tsx
const hover = useLineHover(document);

<PagemarkViewer document={document} layers={{ hover: hover.marks }} onPointer={hover.onPointer} />
{hover.line ? <p>{hover.line.text} ({hover.line.source})</p> : null}
```

`hover.line` carries the line's text, its `source`, the reason when there is one, the lowest confidence OCR gave any
of its words, and how many of its words are hidden.

## List the words a reader cannot see

`hiddenRuns` gathers hidden words into stretches, each with its page, its boxes, its text and why it is hidden.

```ts
import { hiddenReason } from "pagemark/behaviours";
import { hiddenRuns } from "pagemark/core";

for (const run of hiddenRuns(pages)) console.log(run.page, run.text, hiddenReason(run));
```

In React, `useHiddenWords(document)` gives the runs, a mark for each, and the count of hidden words. A page's
`hiddenWords` says how many it has without reading its words, which is enough to warn a reader early.

[How a document is read](../explanation/how-a-document-is-read.md#hidden-words) explains how a word is judged
hidden.

## Related

- [How text is found and compared](../explanation/how-text-is-found-and-compared.md) explains the folded match and
  page breaks.
- [Behaviours and hooks](../reference/behaviours-and-hooks.md) lists what each behaviour and its hook give.
- Return to the [documentation map](../../README.md#documentation).
