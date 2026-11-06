# Behaviours and hooks

A behaviour is what a screen does with a reading: search it, compare it, follow the pointer over it. Each is plain
functions in `pagemark/behaviours`, with no framework, and each has a React hook in `pagemark/react` that holds its
state. This page lists both.

`pages` below is a reading's pages, `PageReading[]`. Marks are `ViewerMark[]`, ready to hand to the viewer.

## Words on demand

Fetches a reading in parts: every page's size first, then words ten pages at a time.

| | |
|---|---|
| Function | `loadReading(source, { batch, pollMs, all })` returns a loader with `get()`, `subscribe(listener)`, `loadRest()` and `stop()` |
| Hook | `useReading(source, { all })` |
| Gives | `reading`, `sizes`, `pagesLoaded`, `isComplete`, `error`, and `loadRest()` |

`source` is `{ outline(), pages(from, count) }`. `sizes` is what the viewer takes as `pages`, and keeps one identity
once the document is ready. `all: true` fetches every page's words at once. Without it, the pages past the first
run arrive when `loadRest()` is called. `source` must keep its identity while the same document is open. The options
object need not.

## Page source

Answers the viewer's `imageUrl` and `tileUrl`, whoever is drawing.

| | |
|---|---|
| Function | `createPageSource({ mode, serverUrl, serverTileUrl, openLocal })` |
| Hook | `usePageSource(options)` returns `{ source, engine }` |
| Gives | `source.imageUrl`, `source.tileUrl`, `source.releaseImage`, `source.startLocal()`, `source.stop()` |

`mode` is `"server"`, `"browser"` or `"auto"`. `openLocal` returns a drawer, which `openLocalPdf` gives. `engine` is
`{ engine, error }`, where `engine` is `"off"`, `"loading"`, `"ready"` or `"failed"`. `source.tileUrl` is absent when
whoever draws first in that mode cannot draw one box of a page. `options` must keep its identity.

## Search and step

| | |
|---|---|
| Functions | `quoteSearch(pages, quote, focusIndex)`, `stepFocus(current, by, count)` |
| Hook | `useQuoteSearch(pages, quote, resetKey?)` |
| Gives | `matches`, `marks`, `focused`, `focusedMarkId`, `step(by)`, `focus(index)` |

`focused` is the match in focus, counted from 0, or -1 when there is none. `step` goes round from the last match to
the first. The marks are named `match-<order>`.

## Quote list

| | |
|---|---|
| Functions | `locateQuotes(pages, text)`, `matchMarks(matches, prefix, tone?)`, `markOrder(id, prefix)` |
| Hook | None. `locateQuotes` is one call. |
| Gives | For each line of `text`, `{ quote, matches }` |

`matchMarks` names each mark `<prefix>-<order>`. A match that runs over a page break has a second mark on the next
page, `<prefix>-<order>-next`. `markOrder` returns the order for either.

## Hover a line

| | |
|---|---|
| Functions | `hoveredLine(pages, point, current)`, `hoverMarks(pages, hovered)`, `describeLine(pages, hovered)` |
| Hook | `useHoverLine(pages, resetKey?)` |
| Gives | `hovered`, `marks`, `line`, and `onPointer` for the viewer |

`line` is `{ page, text, source, sourceReason, leastSure, hiddenWords }`. `leastSure` is the lowest confidence OCR
gave any word of the line, or `null` for a line from the text layer.

## Select words

| | |
|---|---|
| Functions | `selectionFromDrag(pages, drag)`, `selectionText(pages, selection)`, `selectionMarks(pages, selection)` |
| Hook | `useSelection(pages, resetKey?)` |
| Gives | `selection`, `text`, `marks`, `clear()`, and `onDrag` for the viewer |

A selection is `{ page, first, last }`, a range of words on one page.

## Read a box

| | |
|---|---|
| Functions | `regionFromDrag(drag)`, `regionReading(pages, region)`, `regionMarks(region, read)` |
| Hook | `useRegion(pages, resetKey?)` |
| Gives | `region`, `read`, `marks`, `clear()`, and `onDrag` for the viewer |

A region is `{ page, box, isFinal }`. `isFinal` is true once the drag has ended. `read` is `{ text, rects, wordCount }`.

## Selectable text

| | |
|---|---|
| Function | `textLines(pages)` |
| Hook | `useSelectableText(pages)` |
| Gives | One list of lines for each page, for the viewer's `text` |

Hidden words are left out, since the text stands for what the page shows. A page keeps the same list while its
reading is the same, so the viewer draws again only the pages whose words arrived.

## Links

| | |
|---|---|
| Function | `viewerLinks(pages)` |
| Hook | `usePageLinks(pages)` |
| Gives | The links every page's reading carries, for the viewer's `links` |

## Hidden words

| | |
|---|---|
| Functions | `hiddenMarks(runs)`, `hiddenReason(run)` |
| Hook | `useHiddenWords(pages)` |
| Gives | `runs`, `marks`, and `count`, the number of hidden words |

## Comparison by words

| | |
|---|---|
| Functions | `comparisonMarks(changes, side)`, `changeMarkId(change, span)`, `changeOf(ids)`, `changeNote(change, side)`, `changeSummary(change)` |
| Hook | `useComparison(before, after)` |
| Gives | `changes`, `marksBefore`, `marksAfter` |

`side` is `"before"` or `"after"`. There is one mark for each run of words, named `change-<change>-<span>`.

## Comparison by paragraph

| | |
|---|---|
| Functions | `paragraphMarks(changes, side)`, `paragraphMarkIds(changes, change, side)`, `paragraphChangeOf(ids)`, `paragraphNote(change, side)`, `paragraphMarkId(change, page)` |
| Hook | `useParagraphComparison(before, after)` |
| Gives | `changes`, `marksBefore`, `marksAfter`, and `focusOf(change, side)` |

There is one mark for each page a change touches on a side, named `paragraph-<change>-<page>`. `focusOf` returns the
ids of one change's marks on one side, to hand a viewer as `focusedMarkId`.

## Linked viewers

| | |
|---|---|
| Function | `linkViewers(viewers, { scroll })` returns the function that unlinks them |
| Hook | `useLinkedViewers(viewers, { scroll })` |
| Gives | Nothing. It keeps the viewers in step. |

A zoom in one viewer is the same zoom in the others. A reader's scroll in one moves the others the same distance.
`scroll: false` links the zoom alone. The hook's list holds the same number of viewers on every render. One that is
not built yet is `null`.

## What every hook shares

- `resetKey` starts a hook over when its value changes, as for a new document.
- A hook that returns `onPointer` or `onDrag` expects you to hand it to the viewer.
- `useReadable(readable, fallback)` reads any behaviour that offers `get` and `subscribe`.

## Related

- [Locate text](../guides/locate-text.md) and [Compare two versions](../guides/compare-versions.md) use these.
- [Viewer](viewer.md) lists the events that feed them.
- Return to the [documentation map](../../README.md#documentation).
