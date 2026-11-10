# Behaviours and hooks

A behaviour is what a screen does with a document: search it, follow the pointer over it, read a box of it. Each is
an object in `pagemark/behaviours` that holds its own state, with no framework. One React hook in `pagemark/react`
binds any of them. This page lists the behaviours, the hook, and the functions that stand alone.

## What every behaviour has

A behaviour is made for one document, as in `new Search(document)`. `document` can be `null` while no document is
open, and the behaviour then has nothing.

| Member | Meaning |
|---|---|
| `get()` | The state. It keeps its identity until something changes. |
| `subscribe(listener)` | Calls `listener` when the state changes. It returns the function that stops it. |

A behaviour watches its document only while something is subscribed to it, so it needs no closing. A new document
needs a new behaviour, which is how the state starts over. Every member that is a function works when you hand it on
by itself, as in `onPointer={hover.onPointer}`. The `marks` in a state are `ViewerMark[]`, ready for the viewer.

## In React

`useBehaviour(Type, document, inputs)` returns the state and the behaviour.

```tsx
const [found, search] = useBehaviour(Search, document, { quote });

<PagemarkViewer document={document} marks={found.marks} focusedMarkId={found.focusedMarkId} />
<button onClick={search.next}>Next</button>
```

The hook follows the state as it changes and makes a new behaviour when the document changes. `inputs` is for a
behaviour that takes some, as a search takes its quote. Leave it out for the others.

## Search

| | |
|---|---|
| Class | `Search` |
| State | `quote`, `matches`, `marks`, `focused`, `focusedMarkId`, `isPartial` |
| Commands | `setQuote(quote)`, `next()`, `previous()`, `focus(index)` |
| Inputs | `{ quote }` |

`focused` is the match in focus, counted from 0, or -1 when there is none. `next` goes round from the last match to
the first. The marks are named `match-<order>`.

Setting a quote shows what is found in the words already here, and fetches the rest of the document's words.
`isPartial` is true while some have not arrived, so no match is not yet "not found".

## Line hover

| | |
|---|---|
| Class | `LineHover` |
| State | `hovered`, `line`, `marks` |
| Commands | `onPointer(point)`, for the viewer's `onPointer` |

`line` is `{ page, text, source, sourceReason, leastSure, hiddenWords }`. `leastSure` is the lowest confidence OCR
gave any word of the line, or `null` for a line from the text layer.

## Word selection

| | |
|---|---|
| Class | `WordSelection` |
| State | `range`, `text`, `marks` |
| Commands | `onDrag(drag)`, for the viewer's `onDrag`, and `clear()` |

A range is `{ page, first, last }`, a run of whole words on one page. This is the application's own selection, kept
as a mark. The browser's own selection needs no behaviour. Refer to [Viewer](viewer.md#selectable-text).

## Box selection

| | |
|---|---|
| Class | `BoxSelection` |
| State | `region`, `read`, `marks` |
| Commands | `onDrag(drag)`, for the viewer's `onDrag`, and `clear()` |

A region is `{ page, box, isFinal }`. `isFinal` is true once the drag has ended. `read` is
`{ text, rects, wordCount }`.

## Hidden words

| | |
|---|---|
| Class | `HiddenWords` |
| State | `runs`, `marks`, `count` |
| Commands | None |

`count` is the number of hidden words. The state fills in as the document's words arrive. `hiddenReason(run)` says
why a run is hidden, in words you can show a reader.

## Functions that stand alone

These take pages, a list of `PageReading`, and hold no state.

| Function | Gives |
|---|---|
| `locateQuotes(pages, text)` | For each line of `text`, `{ quote, matches }` |
| `matchMarks(matches, prefix, tone)` | A mark for each match, named `<prefix>-<order>`. A match that runs over a page break has a second mark on the next page, `<prefix>-<order>-next`. |
| `markOrder(id, prefix)` | The order a mark's id names, for either of those |
| `textLines(pages)` | The lines a viewer lets a reader select. A viewer given a document needs no call. |
| `viewerLinks(pages)` | The links a viewer lays over the pages. A viewer given a document needs no call. |
| `documentViewerOptions(document)` | What `createViewer` needs of a document |

`textLines` leaves hidden words out, since the text stands for what the page shows. A page keeps the same list of
lines while its reading is the same, so the viewer draws again only the pages whose words arrived.

## Comparison by words

| | |
|---|---|
| Functions | `comparisonMarks(changes, side)`, `changeMarkId(change, span)`, `changeOf(ids)`, `changeNote(change, side)`, `changeSummary(change)` |
| Hook | `useComparison(before, after)` |
| Gives | `changes`, `marksBefore`, `marksAfter` |

`before` and `after` are anything that holds pages, such as a document's state. `side` is `"before"` or `"after"`.
There is one mark for each run of words, named `change-<change>-<span>`.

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

## A behaviour of your own

Extend `Behaviour<State>`. Call `super(document, initialState)`, and implement `follow(state)`, which returns the
state for the document's words as they are now. Inside the class, `this.pages` is the document's pages,
`this.isComplete` says whether every word has arrived, and `this.change(next)` takes a new state and tells whoever
listens. Write each command as an arrow function, so it works when handed on by itself.

## Related

- [Locate text](../guides/locate-text.md) and [Compare two versions](../guides/compare-versions.md) use these.
- [Document](document.md) lists what a behaviour reads from.
- [Viewer](viewer.md) lists the events that feed them.
- Return to the [documentation map](../../README.md#documentation).
