# Architecture

pagemark is nine packages around one core. One column of packages reads and draws documents, the other shows them on
a screen, and both speak the reading format that the core defines. This page explains how the packages depend on each
other, which parts can be replaced, and the rules that keep it that way.

The [container diagram in the README](../../README.md#how-the-parts-fit) shows where these parts run: in the reader's
browser, on a server, or both.

## The packages

![On the screen side, pagemark-react wraps pagemark-behaviours, which makes marks for pagemark-viewer, which places boxes from pagemark-core. The behaviours read documents from pagemark-document, and pagemark-browser is one of its sources. On the reading side, pagemark-browser and pagemark-server run pagemark-engine, the server also uses pagemark-ocr-tesseract, both implement shapes owned by pagemark-reader, and the reader builds readings in the core's format.](../assets/packages.svg)

A package may use the packages further down its own column, and nothing else. The arrows show the dependency each
package exists for.

| Package | Holds |
|---|---|
| `pagemark-core` | The reading format. Finding a quote, locating words, comparing versions, telling paragraphs apart, gathering hidden words. |
| `pagemark-reader` | The shapes of the engine, the OCR and the converter. `readLayerPage` reads one page from its text layer, the same way on a server and in a browser. `readDocument` adds OCR and runs on a server. |
| `pagemark-engine` | PDFium behind the reader's `PdfEngine` shape. It runs in the caller's thread, or with `pagemark-engine/isolated` in a thread of its own. |
| `pagemark-ocr-tesseract` | Tesseract behind the reader's `OcrEngine` shape. |
| `pagemark-server` | The HTTP API, and `createDocuments`, which reads each upload and keeps readings and page images in a store. |
| `pagemark-document` | The open document, which fetches words as they are needed and answers for the whole file. The shape of its source, and the sources that need no engine: a server, a split between two sources, and a handover from one to another. |
| `pagemark-browser` | The source that draws a PDF's pages and reads its text layer in the reader's own browser, in a worker. |
| `pagemark-viewer` | The viewer: page images, tiles, selectable text, links, marks, attachments, zoom and pointer. |
| `pagemark-behaviours` | What a screen does with a reading: search, hover, selection, comparison. |
| `pagemark-react` | `PagemarkViewer`, `PagemarkAttachment`, and `useBehaviour`, the one hook that binds any behaviour. |

`apps/demo` is an application built from the hooks. Only an application chooses implementations:
`packages/server/src/main.ts` is the one place that names PDFium, Tesseract and the folder store.

## The rules

1. **Dependencies point down only.** A package uses what is below it in the diagram, never what is above or beside
   it. `test/layers.test.ts` lists what each package may import and fails on anything else, so a new package has to be
   given its place there.
2. **The core owns the format and the logic.** Nothing in the core knows about PDFs, OCR, the network or the screen.
   It runs unchanged in Node.js and in a browser.
3. **Anything heavy, replaceable or opinionated sits behind a seam.** The reader owns each seam's shape and is handed
   an implementation. It never imports one.
4. **The viewer draws only what it is handed: page images, lines of text, links, marks and attachments.** It knows
   nothing of readings. A feature such as comparison or notes is a behaviour built on top of it.
5. **A behaviour is written once, with no framework.** It holds its own state and says when it changes. One React
   hook, or any other binding, follows any of them the same way.

## What sits behind a seam

A seam is a small shape that one side owns and the other implements. It lets you replace a part without touching
its callers. Refer to [Extend pagemark](../guides/extend-pagemark.md) to write an implementation of your own.

| Concern | Where it lives | Why |
|---|---|---|
| Reading format, find, locate, compare | In the core | It is small and pure, and it is the one thing every caller shares. |
| PDF engine | Its own package behind `PdfEngine`. PDFium is what an application wires in. | One engine on the server and in the browser keeps boxes and page images aligned. |
| Trust check | In the reader | It decides when OCR runs, whichever OCR is used. |
| OCR | Its own package behind `OcrEngine`. Tesseract is what an application wires in. | It is megabytes in size, and a caller may already have its own. |
| Converter, for Word files and others | A `Converter` shape the reader calls first. No implementation ships. | It needs a system install, and its output differs where fonts differ. |
| Storage | A `Store` shape in the server. A local folder is what an application wires in. | Every deployment keeps files somewhere different. |
| Where an open document comes from | A `DocumentSource` shape in `pagemark-document`. A server, the browser engine, or a mix is what an application wires in. | A screen should work the same with a server, without one, or with both. |

## The viewer's parts

![An application builds the viewer and sets its text, links and marks. Pictures asks the document source for page images and tiles and asks the Viewport for the zoom. Text and links lay each page's words and links over it, and a link asks the Viewport to go to a page. Layers asks the Viewport where a place is. Pointer asks the Viewport for page points and asks Layers which marks are under a point.](../assets/viewer-parts.svg)

`createViewer` composes six parts over one stage, the scrolling pane with one element for each page. It is the only
place that knows all six. The diagram draws Text and Links as one box, since both lay what the application hands
them over a page.

| Part | Owns | Others ask it |
|---|---|---|
| Viewport | Page layout, zoom, scroll position, and whether a move was the reader's or its own | Where a place is on screen, which page a point is on, to bring a place into view |
| Pictures | Which page image each page shows, and the tiles over the part on screen | Nothing. It listens to the viewport. |
| Text | Each page's words as text laid over the page image, for the browser to select, copy and read aloud | Nothing. The pointer leaves a drag that starts on a word to the browser. |
| Links | The file's links as anchors over each page, checked before they are drawn | Nothing. A link to a page asks the viewport to go there. |
| Layers | Marks by named layer, and attachments over or beside a place | Which marks are under a point |
| Pointer | Hover, press and drag, told in page units | Nothing. It uses the viewport and the layers. |

The viewer never fetches or draws a page itself. It asks the document's source, so the same viewer works with
a server, with the browser engine, or with both. [How pages are drawn](how-pages-are-drawn.md) explains what it asks
for and when.

## The engine runs in a thread of its own

PDFium's calls block until they finish and cannot be interrupted. A page that never finishes would stop everything
else in the same thread. The server therefore opens each file in a worker thread, through
`pagemark-engine/isolated`, with a time limit on every call. A call that runs past the limit ends that thread, and
only that document fails. The browser engine runs in a web worker for the same reason, so the page stays responsive
while a page is drawn.

## One package for other projects

The packages that run in a browser are also built into a single package, `pagemark`, with a path for each part.
A project outside this repository pins that one file. Follow [Install the package](../guides/install-the-package.md)
to build it and use it.

## Related

- [How a document is read](how-a-document-is-read.md) follows a file through the reader.
- [Behaviours and hooks](../reference/behaviours-and-hooks.md) lists every behaviour and the hook that binds them.
- Return to the [documentation map](../../README.md#documentation).
