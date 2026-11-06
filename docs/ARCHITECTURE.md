# Architecture

![The layers of pagemark](architecture.svg)

The diagram is generated: edit `docs/architecture.py` and run it to rewrite `architecture.svg`.

## The rules

1. **Dependencies point down only.** A part may use what is below it in the diagram, never what is above or beside it.
   `test/layers.test.ts` lists what each package may import and fails on anything else, so a new package has to be
   given its place there.
2. **Core owns the format and the logic.** Nothing in core knows about PDFs, OCR, the network or the screen.
3. **Anything heavy, replaceable or opinionated sits behind a seam**, as its own package: PDF engine, OCR, converter,
   storage. The reader owns each seam's shape and is handed an implementation; it never imports one. An implementation
   imports the shape and nothing else of the reader.
4. **The viewer draws only pictures, marks and attachments.** Features such as compare or notes are behaviours built
   on top of it.
5. **A behaviour is written once without a framework.** A React hook, or any other binding, only wraps it.

## The packages

| Layer | Package | Holds |
|---|---|---|
| Bindings | `pagemark-react` | `PagemarkViewer`, `PagemarkAttachment`, and one hook per behaviour |
| Behaviours | `pagemark-behaviours` | Search, hover, selection, read a box, hidden-word marks, quote list, comparison marks, words on demand, picture source |
| Viewer | `pagemark-viewer` | Viewport, pictures, layers and pointer, composed by `createViewer` |
| Delivery | `pagemark-server` | The HTTP API, `createDocuments`, which reads on upload and keeps readings and pictures in a store, and page images with marks drawn in for callers with no viewer |
| Delivery | `pagemark-browser` | A worker that draws a PDF's pages, and reads its text layer, in the reader's own browser, with no server needed |
| Reader | `pagemark-reader` | The seams' shapes; `readLayerPage`, which reads one page from its text layer the same way on a server and in a browser (words, the trust check, the look for hidden words); and `readDocument`, which adds OCR and is for a server |
| Seams | `pagemark-engine` | PDFium behind the `PdfEngine` shape, in the caller's thread, or with `pagemark-engine/isolated` in a thread of its own that is ended when a page takes too long |
| Seams | `pagemark-ocr-tesseract` | Tesseract behind the `OcrEngine` shape |
| Core | `pagemark-core` | The reading format, find a quote, locate, compare, gather hidden words |

The parts that run in a browser (core, reader, engine, browser, viewer, behaviours, react) are also built into one
package, `pagemark`, with a path for each, by `scripts/pack.ts`; `scripts/check-package.ts` installs it in a project
elsewhere to prove it stands alone.

Only an application chooses implementations: `packages/server/src/main.ts` is the one place that names PDFium,
Tesseract and the folder store.

## What is embedded and what is separate

| Concern | Decision | Why |
|---|---|---|
| Reading format, find, locate, compare | Embedded, in core | Small, pure, and the one thing every caller shares |
| PDF engine (PDFium) | Its own package behind the `PdfEngine` shape, and the default an application wires in | The library is about PDFs, and one engine on both sides keeps boxes and pictures aligned |
| Trust check | Embedded, in the reader | It is the policy for when OCR runs, and does not depend on which OCR is used |
| OCR | Separate package behind `OcrEngine`; Tesseract is the default one an app wires in | Replaceable, sized in megabytes, and a caller may already have its own |
| Converter (Word and others to PDF) | A `Converter` shape the reader calls first when handed one; none ships | It needs a system install, differs from the original where fonts differ, and callers often have one already |
| Storage | Separate behind a `Store` shape; a local folder is the default | Every deployment keeps files somewhere different |

## The viewer's parts

`createViewer` composes four parts over one stage and is the only place that knows all of them:

| Part | Owns | Others may ask it |
|---|---|---|
| Viewport | page layout, zoom by wheel or two fingers, fit, scroll position, and whether a move was a reader's or its own | where a place is on screen, which page a point is on, bring a place into view, move by a distance |
| Pictures | which picture each page shows, small then sharp; tiles over the part on screen once a whole page cannot be sharp enough; unloading | nothing; it listens to the viewport |
| Layers | marks by named layer, attachments over or beside a place | which marks are under a point |
| Pointer | hover, press by click or tap, and drag, reported in page units | nothing; it uses the viewport and layers |

## The behaviours

Each is plain functions, or a value that can be read and listened to, in `pagemark-behaviours`. They run without a
browser, which is how `packages/behaviours/test` checks them. `pagemark-react` wraps each in a hook.

| Behaviour | Takes | Gives | React hook |
|---|---|---|---|
| Words on demand | where a document's outline and pages come from | the pages' sizes at once, then words a run of pages at a time | `useReading` |
| Picture source | a mode, a server's addresses for a page and for a tile, a way to open the file locally | `imageUrl`, `tileUrl` and `releaseImage` for server, browser or both | `usePageSource` |
| Search and step | a reading and a quote | matches, the one in focus, next and previous, marks | `useQuoteSearch` |
| Hover a line | a reading and the pointer's place | the line under the pointer, its mark and what was read there | `useHoverLine` |
| Select and copy | a reading and a drag | the selected words, their text and their mark | `useSelection` |
| Read a box | a reading and a drag | the box, the words inside it, their marks | `useRegion` |
| Compare | two readings | the changes, by words or by paragraph, each side's marks, and the marks that light one change whole | `useComparison`, `useParagraphComparison` |
| Hidden words | a reading | every stretch of words a reader cannot see, and a mark for each | `useHiddenWords` |
| Linked viewers | two or more viewers | one zoom for all, and a reader's scroll in one repeated in the others | `useLinkedViewers` |
| Quote list | a reading and quotes, one per line | every place each quote occurs | none; `locateQuotes` is one call |

Notes and pins need no behaviour: they are attachments a caller renders itself. A comparison screen is not shipped
either; `apps/demo/src/compare.tsx` builds one from two viewers, `useComparison` and an attachment.

## Where a new feature attaches

| Feature | Attaches to |
|---|---|
| Word files as input | A converter package, and the reader's first step |
| Another OCR, or more languages | An OCR package; nothing else changes |
| Masking sensitive regions | A step in the reader that runs before any picture is drawn or stored |
| Selecting with a finger | The Pointer part |
| Rotate, fit to page | The Viewport part |
| Writing marks into the PDF itself | A composer package beside the reader, using the engine |
| A bucket instead of a folder | A storage package |
