# Document

An open document is the one object an application holds for a file. It owns its source, fetches words as they are
needed, answers questions about the whole document, and hands on its page images. This page lists what it offers.
To put one on a screen, follow [Show a document](../guides/show-a-document.md).

## Open a document

`openDocument(source, options)` is exported from `pagemark/document`. It returns a `PagemarkDocument` at once, and
the document's state says how far it has come. `source` is any [source](sources.md). Closing the document closes its
source.

| Option | Default | Meaning |
|---|---|---|
| `batch` | 10 | How many pages' words are fetched in one run |
| `pollMs` | 300 | How long to wait before asking again a source that is still reading the file |
| `all` | `false` | Fetch every page's words at once, for a caller that needs the whole document before anything else, as a comparison does |

## How the words arrive

1. The outline arrives: the document's status and every page's size. The pages can be shown now.
2. The words of the first run of pages follow.
3. After that, a page's words arrive only when something needs them: the pages near the pane, once `near(pages)` is
   called, or every page, when `find`, `whole` or `page` needs them.

A long document is never read further than it is used. The words past the first run never compete with the first
page images for a slow connection, and in a browser that draws its own pages, reading a page costs a drawing of it
too. A search and a comparison ask for the whole document themselves, and hidden words do once the screen is idle.

## State

`document.get()` returns the state, and `document.subscribe(listener)` calls `listener` when it changes. The state
keeps its identity until something changes, and so does each of its lists.

| Field | Type | Meaning |
|---|---|---|
| `status` | `"opening"`, `"reading"`, `"ready"` or `"failed"` | `opening` until the source has answered once, and `reading` while the source is still reading the file |
| `error` | string or `null` | Why the document failed, or why some words could not be fetched |
| `summary` | `DocumentSummary` or `null` | The file's id, name and kind, how many pages it has and how many are read |
| `sizes` | `{ width, height, sharpest? }[]` | Every page's size. It is empty until the document is ready, and keeps one identity from then on. |
| `pages` | `PageReading[]` | Every page. A page whose words have not arrived is there with none. |
| `pagesLoaded` | number | How many pages have their words |
| `isComplete` | boolean | True once every page's words are here, so what is found in `pages` is found in the whole document |

`document.status`, `document.sizes`, `document.pages` and `document.isComplete` read the same fields.

## Members

| Member | Returns | Meaning |
|---|---|---|
| `opened` | A promise | Resolves once the pages' sizes are known. It rejects with the reason when the document fails or is closed first. |
| `find(quote)` | A promise of `Match[]` | Every place a quote occurs in the whole document. It fetches the words it has to look in. |
| `page(index)` | A promise of a `PageReading` | One page with its words, fetched with its run when they are not here yet |
| `whole()` | A promise of `PageReading[]` | Every page with its words |
| `pageImage`, `tile`, `release` | As the [source's](sources.md#what-every-source-has) | They fit the viewer's `imageUrl`, `tileUrl` and `releaseImage` |
| `near(pages)` | Nothing | Says a reader is at a page, or near several, from 0. The document fetches the words of the pages around them, half a run either side, when they are not here. It fits the viewer's `pagesNear` event. |
| `whenIdle()` | Nothing | Says the pages on screen are sharp, and tells the source, for what it kept back so the first page came first |
| `idle` | A promise | Resolves the first time `whenIdle()` is called, for work of your own that should wait for the first pictures |
| `source` | The source | For asking the source something of its own, such as how far a handover has come |
| `close()` | Nothing | Stops fetching and closes the source |

Every member that is a function works when you hand it on by itself, as in `imageUrl={document.pageImage}`.

## In React

| Hook | Gives |
|---|---|
| `useDocument(key, source, options)` | A document made for `key` and closed, with its source, when the key changes or the component goes. It is `null` until made, and for a `null` key. |
| `useDocumentState(document)` | The document's state, following its changes |

`key` names what is open, as a document's id does, so you keep no identity yourself. `source` is a function that
makes the source. `<PagemarkViewer document={document} />` shows the document. Refer to
[Viewer](viewer.md#pagemarkviewer).

## With no framework

`documentViewerOptions(document)`, exported from `pagemark/behaviours`, gives what `createViewer` needs of a
document: `pages`, `imageUrl`, `tileUrl` and `releaseImage`. Call it once the document has opened, since the sizes
are not known before. Then tell the document when the screen is idle, with `viewer.on("idle", document.whenIdle)`,
and which pages are near the pane, with `viewer.on("pagesNear", document.near)`. `PagemarkViewer` does both itself.

## Related

- [Sources](sources.md) lists where a document can come from.
- [Reading format](reading.md) gives the shape of a page, a word and a match.
- Return to the [documentation map](../../README.md#documentation).
