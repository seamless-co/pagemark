# Behaviours and hooks

A behaviour is what a screen does with a document: search it, follow the pointer over it, read a box of it. Each is
an object in `pagemark/behaviours` that holds its own state, with no framework. Each has a React hook in
`pagemark/react`. This page lists the behaviours, their hooks, and the functions that stand alone.

## What every behaviour has

A behaviour is made for one document, as in `new Search(document)`, and a comparison for two. `document` can be
`null` while no document is open, and the behaviour then has nothing.

| Member | Meaning |
|---|---|
| `get()` | The state. It keeps its identity until something changes. |
| `subscribe(listener)` | Calls `listener` when the state changes. It returns the function that stops it. |
| `set(inputs)` | Takes what a caller hands it from outside, as a search takes its quote. A behaviour with no inputs does nothing. |
| `stateFor(inputs)` | The state it would have for those inputs, with nothing changed. A behaviour with no inputs returns its own state. |

A behaviour watches its document only while something is subscribed to it, so it needs no closing. A new document
needs a new behaviour, which is how the state starts over. Every member that is a function works when you hand it on
by itself, as in `onPointer={hover.onPointer}`. The `marks` in a state are `ViewerMark[]`, ready for the viewer.

## In React

Each behaviour has a hook that takes the document and returns one object: the behaviour's state and its commands.

```tsx
const search = useSearch(document, quote);
const hover = useLineHover(document);

<PagemarkViewer
  document={document}
  marks={search.marks}
  focusedMarkId={search.focusedMarkIds}
  layers={{ hover: hover.marks }}
  onPointer={hover.onPointer}
/>
<button onClick={search.next}>Next</button>
```

A hook makes a new behaviour when the document changes, and follows its state from then on. The object is new when
the state changes. Each command keeps its identity for as long as the document is the same, so it is safe in a list
of dependencies.

## Search

| | |
|---|---|
| Class | `Search` |
| Hook | `useSearch(document, quote)` |
| State | `quote`, `matches`, `marks`, `focused`, `focusedMarkIds`, `isPartial` |
| Commands | `next()`, `previous()`, `focus(index)` |
| Inputs | The quote, a string, for `set(quote)` and `stateFor(quote)` |

`focused` is the match in focus, counted from 0, or -1 when there is none. `next` goes round from the last match to
the first. Each mark carries its match. `focusedMarkIds` are the ids of the marks of the match in focus, to hand a
viewer as `focusedMarkId`: one, or two for a match that runs over a page break.

Setting a quote shows what is found in the words already here, and fetches the rest of the document's words.
`isPartial` is true while some have not arrived, so no match is not yet "not found".

The hook is given the quote, so what it returns has no `set`. It returns the matches of a new quote in the same
render that gives it the quote, because it reads `stateFor(quote)` during the render and sets the quote after.

## Line hover

| | |
|---|---|
| Class | `LineHover` |
| Hook | `useLineHover(document)` |
| State | `hovered`, `line`, `marks` |
| Commands | `onPointer(point)`, for the viewer's `onPointer` |

`line` is `{ page, text, source, sourceReason, leastSure, hiddenWords }`. `leastSure` is the lowest confidence OCR
gave any word of the line, or `null` for a line from the text layer.

## Word selection

| | |
|---|---|
| Class | `WordSelection` |
| Hook | `useWordSelection(document)` |
| State | `range`, `text`, `marks` |
| Commands | `onDrag(drag)`, for the viewer's `onDrag`, and `clear()` |

A range is `{ page, first, last }`, a run of whole words on one page. This is the application's own selection, kept
as a mark. The browser's own selection needs no behaviour. Refer to [Viewer](viewer.md#selectable-text).

## Box selection

| | |
|---|---|
| Class | `BoxSelection` |
| Hook | `useBoxSelection(document)` |
| State | `region`, `read`, `marks` |
| Commands | `onDrag(drag)`, for the viewer's `onDrag`, and `clear()` |

A region is `{ page, box, isFinal }`. `isFinal` is true once the drag has ended. `read` is
`{ text, rects, wordCount }`.

## Hidden words

| | |
|---|---|
| Class | `HiddenWords` |
| Hook | `useHiddenWords(document)` |
| State | `runs`, `marks`, `count` |
| Commands | None |

`count` is the number of hidden words. Hidden words can be on any page, so once something listens the behaviour
asks for the whole document, as soon as the screen is idle, and the state fills in as its words arrive. `hiddenReason(run)` says
why a run is hidden, in words you can show a reader.

## Functions that stand alone

These take pages, a list of `PageReading`, and hold no state.

| Function | Gives |
|---|---|
| `locateQuotes(pages, text)` | For each line of `text`, `{ quote, matches }` |
| `matchMarks(matches, group, tone)` | A mark for each match. A match that runs over a page break has a second mark on the next page. `group` names these marks apart from others in the viewer. |
| `quoteMarks(located, tone)` | A mark for each match of each quote `locateQuotes` gave. The tone is `quote` when left out. |
| `markOfKind(marks, kind)` | The first of `marks` that stands for a thing of `kind`, or `null` |
| `markIds(marks, order)` | The ids of every mark that stands for the thing at `order`, to hand a viewer as `focusedMarkId` |
| `textLines(pages)` | The lines a viewer lets a reader select. A viewer given a document needs no call. |
| `viewerLinks(pages)` | The links a viewer lays over the pages. A viewer given a document needs no call. |
| `documentViewerOptions(document)` | What `createViewer` needs of a document |

`textLines` leaves hidden words out, since the text stands for what the page shows. A page keeps the same list of
lines while its reading is the same, so the viewer draws again only the pages whose words arrived.

## What a mark stands for

Every mark made here carries what it stands for in `of`. A viewer hands the marks back on a press and on a hover,
and `markOfKind(marks, kind)` picks the one you ask for, typed. An id is only an identity: nothing reads one to find
out what a mark is.

| `kind` | Made by | `of` also has |
|---|---|---|
| `match` | `matchMarks`, and `Search` with the group `match` | `group`, `order`, `match` |
| `quote` | `quoteMarks` | `quote`, the quote's place in the list, and `order`, `text`, `match` |
| `hidden` | `HiddenWords` | `order`, `run` |
| `change` | `comparisonMarks` | `order`, `span`, `side`, `change` |
| `paragraph` | `paragraphMarks` | `order`, `side`, `change` |

`order` is the place of the match, the run or the change in the list it came from. The marks of a line under the
pointer, of selected words and of a dragged box carry nothing.

Each of these marks also has a `label`, which makes it a button a
[keyboard reaches](viewer.md#marks-and-the-keyboard) and a screen reader names:

| Mark | Label |
|---|---|
| A match | `Match 2 of 7` |
| A quote from a list | `Quote "hourly rate", place 2 of 3` |
| Hidden words | `Hidden words "Total due": nothing shows where it sits` |
| A change, by words or by paragraph | `Change 3 of 12. Was: thirty days` |

A match that runs over a page break, and a change of several pieces, has the label on its first mark alone, so a
reader stops once at it. The labels are in English. To say something else, give the marks your own `label` before
you hand them to the viewer. A mark of your own can carry anything in `of`, and
`markOfKind` passes it over.

## Comparison

A comparison is one object made from two documents, the earlier version and the later.

| | By words | By paragraph |
|---|---|---|
| Class | `WordComparison` | `ParagraphComparison` |
| Hook | `useComparison(before, after)` | `useParagraphComparison(before, after)` |
| A change is | A `Change`: one run of words that differs | A `ParagraphChange`: one paragraph that differs |
| A mark stands for | `{ kind: "change", order, span, side, change }` | `{ kind: "paragraph", order, side, change }` |
| There is one mark | For each run of words | For each page a change touches on a side |

Both have the same state and commands.

| State | Meaning |
|---|---|
| `changes` | What changed, in reading order |
| `marksBefore`, `marksAfter` | Each side's marks |
| `focused` | The change in hand, counted from 0, or -1 when there is none |
| `focusedBefore`, `focusedAfter` | The ids of the marks the change in hand has on each side, to hand a viewer as `focusedMarkId` |
| `isPartial` | True while either version's words have not all arrived |

| Command | Does |
|---|---|
| `next()`, `previous()` | Takes the next or the previous change in hand, going round |
| `focus(index)` | Takes one change in hand |

`before` and `after` are documents, or `null`. A comparison tells of no change until every word of both versions is
here, since a page still to come would be told as a page taken out. It fetches what is missing once something
subscribes to it, and `isPartial` is true while it waits. With a version missing it has nothing and waits for
nothing.

These functions hold no state and take changes you already have, as `compareReadings` and `compareParagraphs` in
`pagemark/core` give them.

| Function | Gives |
|---|---|
| `comparisonMarks(changes, side)`, `paragraphMarks(changes, side)` | The marks of one side. `side` is `"before"` or `"after"`. |
| `changeNote(change, side)`, `paragraphNote(change, side)` | A short note for a tooltip, such as `Was: …` or `Moved here` |
| `changeSummary(change)` | One line for a list of changes by words |

To tell changes another way, extend `Comparison` and give it `compare(before, after)` and `marks(changes, side)`.

## Viewer controls

| | |
|---|---|
| Function | `viewerState(viewer)` returns the state, with `get()` and `subscribe(listener)` |
| Hook | `useViewerControls(viewer)` |
| State | `zoom`, `fit`, `rotation`, `spread`, `page`, `pageCount`, `canZoomIn`, `canZoomOut` |
| Commands | `zoomIn()`, `zoomOut()`, `zoomTo(zoom)`, `fitWidth()`, `fitPage()`, `rotateLeft()`, `rotateRight()`, `setSpread(spread)`, `goToPage(page)`, from the hook |

Use these for a bar of your own over the viewer: the bar shows the state and binds its buttons to the commands, and
holds nothing itself. `zoom` is screen pixels for each page unit. `fit` is `"width"`, `"page"`, or `null` after a
zoom the reader chose. `rotation` is how far the pages are shown turned, clockwise: `0`, `90`, `180` or `270`. `spread` is
`"single"` for one page to a row and `"double"` for two. `page` is the page at the middle of the pane, counted from
0, and with two to a row it is the left page of the pair. `canZoomIn` and `canZoomOut` are false once the zoom is
at the viewer's `maxZoom` or `minZoom`, so a bar can stand that button down.

The hook returns the state and the commands as one object. Its viewer may be `null` while none is built: the state
is then `{ zoom: 1, fit: null, rotation: 0, spread: "single", page: 0, pageCount: 0, canZoomIn: false, canZoomOut: false }`
and the commands do nothing. Each command keeps its identity while the state changes, and ignores what a button's
press would hand it, so `onClick={zoomIn}` is safe.

The commands are the viewer's own [calls](viewer.md#calls). Without React, call them on the viewer and follow
`viewerState(viewer)`.

A component that uses the hook is drawn again each time any of the state changes.
[Performance](performance.md#what-react-draws) has what that costs. A component that only acts can call the viewer
and is never drawn again for it.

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

A behaviour that takes inputs names their type second, as in `Behaviour<State, string>`, and overrides `set` and
`stateFor`. `stateFor` returns the same object when asked again with nothing changed, and `set` takes that object
for the state.

In React, make it once for a document and follow it with `useReadable`, which follows anything that has `get` and
`subscribe`:

```tsx
const outline = useMemo(() => new Outline(document), [document]);
const state = useReadable(outline);
```

## Related

- [Locate text](../guides/locate-text.md) and [Compare two versions](../guides/compare-versions.md) use these.
- [Document](document.md) lists what a behaviour reads from.
- [Viewer](viewer.md) lists the events that feed them.
- Return to the [documentation map](../../README.md#documentation).
