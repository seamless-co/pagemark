# pagemark

A proof of concept for locating text on documents: the server reads a document into words with boxes and draws its
pages as images, and the browser shows those pages and marks any quote on them. Terms are defined in
[docs/GLOSSARY.md](docs/GLOSSARY.md).

## Run it

```sh
pnpm install
pnpm fixtures   # writes made-up PDFs and a picture to fixtures/out
pnpm dev        # server on http://localhost:8787, demo on http://localhost:5183
pnpm test       # the layers, the behaviours, and every made-up file's words and boxes
pnpm check:browser   # with `pnpm dev` running: drives the demo in a browser and checks what a reader would see
node scripts/browser-check.ts "zoomed"   # the same, only the checks whose names hold those words
pnpm build:package   # builds the browser-side parts into one tarball, dist/pagemark-<version>.tgz
pnpm check:package   # installs that tarball in a fresh project elsewhere, type-checks, builds and runs it
```

Open the demo and drop a PDF, PNG or JPEG on the upload box.

- Type in the search field to mark a quote; Enter and Shift+Enter step through the matches.
- Paste quotes, one per line, in the right panel and point at one to see it on the page; click it for its next place.
- Move the pointer over the page to see what was read on that line and whether it came from the text layer or OCR.
- Open `resume-hidden.pdf` to see words a reader cannot see listed in the right panel and boxed where they sit.
- Drag across words to select them (Ctrl or Cmd+C copies), or switch to "Drag a box" to read what is inside a rectangle.
- Ctrl or Cmd with the wheel zooms, and the page stays sharp all the way in; the thumbnails on the left jump to a page.
- On a touch screen one finger scrolls, two fingers zoom about the place between them, and a tap shows what was read
  on a line or presses the mark under it.
- Point at a marked quote to see a note above it; the numbered pins beside a quote's places are buttons.
- Choose an earlier version in "Compare with" to see both side by side, with every change listed by paragraph and
  marked; `profile-after.pdf` against `profile-before.pdf` has a reworded sentence and a line that moved.

## Who draws the pages

The viewer asks for a page's picture through `imageUrl(page, scale, signal)`, and for one tile of a page through
`tileUrl(page, scale, box, signal)`, and does not care who answers. The demo's "Drawn by" switch chooses between three
answers:

| Mode | The picture comes from | Good for |
|---|---|---|
| Drawn by the server | `GET /api/documents/:id/pages/:page/image` | A first visit, scans, and callers with no engine |
| Drawn by this browser | `openLocalPdf(bytes, { wasmUrl })` from `pagemark-browser`, which fetches the engine once (2.5 MB compressed) | Long digital PDFs: after the file itself, no page costs a download |
| Server first, then this browser | Server pictures until the engine has loaded in the background, then local drawing | A first visit on a poor connection that turns into a long read |

Words and their boxes come from the server's reading in every mode, so marks land the same way whoever draws.

## Zooming far in

A whole page drawn sharp enough for a close look is a very large picture: a Letter page at the full zoom of a dense
screen is 124 megapixels. So the viewer holds a whole page only up to 6 megapixels, and past that lays tiles over the
part of the page on screen: squares of 512 pixels, each one box of the page drawn at the scale the zoom needs. Tiles
nearest the middle of the pane come first, tiles the pane has left are given back, and the tiles of the zoom before
stay until the new ones are all there. What is held depends on the size of the pane, not on the zoom or the page.

It needs `tileUrl`; a viewer without one is as sharp as its whole pictures and no sharper. A page says how much
detail it has with `sharpest`, the most pixels for each page unit worth drawing: 1 for a photograph, whose units are
its own pixels, so it is not asked for tiles sharper than the picture is. `useReading` sets it.

Measured with `node scripts/zoom.ts agreement-digital.pdf <mode>` in a 1440 by 900 window on a screen of density 2,
zoomed all the way in:

| | Whole pages only | With tiles |
|---|---|---|
| Drawn by the server: pixels of the screen's own the page has | 38 in 100 | all |
| Drawn by the server: held | one page of 17 megapixels | one page of 4 megapixels and 20 tiles of 5 in all |
| Drawn by the server: memory | 90 MB | 80 MB |
| Drawn by this browser: pixels of the screen's own the page has | 28 in 100 | all |
| Drawn by this browser: memory | 329 MB | 200 MB |

Opened and fitted to the pane, before any zoom, memory is about 65 MB and 142 MB, as it was. A tile takes the
server about 4 ms to draw and pack on a digital page, 8 ms on a photograph and 17 ms on a scanned page, and is at most
13 KB. Where tiles meet, the line of pixels on the join differs from its neighbours by 0.01 of a grey level on a
photograph, which is to say no join can be seen.

## What a caller gets

| Layer | For | Offers |
|---|---|---|
| HTTP API | any backend or agent | upload, the reading, page images, one box of a page drawn as sharp as asked, quotes to boxes, what was read inside a box, a page image with marks drawn in, the words a document hides, a comparison of two documents |
| `pagemark-core` | browser or Node code | `findQuote`, `compareReadings`, `compareParagraphs`, `paragraphs`, `hiddenRuns`, `lineAt`, `nearestWord`, `readRegion`, word-range text and boxes |
| `pagemark-viewer` | a UI in any framework | marks in named layers, focus on one mark or several and scroll-to, zoom that stays sharp at any depth, and pointer, drag, press and marks-under-pointer events |
| `pagemark-behaviours` | a UI in any framework | search and step, hover a line, select, read a box, hidden-word marks, comparison marks by words or by paragraph, words on demand, who draws the pages |
| `pagemark-react` | a React UI | `PagemarkViewer`, `PagemarkAttachment`, and a hook for each behaviour |

The viewer draws nothing of its own beyond marks. `viewer.attach(element, place, { placement })` holds any element the
caller supplies at a place on a page, either covering it or beside it, through zoom and scroll; `PagemarkAttachment`
does the same for React children. `viewer.toScreen` and `viewer.toPage` convert between page units and the screen for
a caller that positions things itself. The demo's notes and pins are built this way, in `apps/demo`.

A screen in React is the hooks handed to the viewer:

```tsx
const { reading, sizes, loadRest } = useReading(source);
const pages = reading?.pages ?? [];
const search = useQuoteSearch(pages, quote);
const hover = useHoverLine(pages);

<PagemarkViewer
  pages={sizes}
  imageUrl={(page, scale) => `/api/documents/${id}/pages/${page}/image?scale=${scale}`}
  tileUrl={(page, scale, box) => `/api/documents/${id}/pages/${page}/image?scale=${scale}&x=${box.x}&y=${box.y}&width=${box.width}&height=${box.height}`}
  marks={search.marks}
  focusedMarkId={search.focusedMarkId}
  layers={{ hover: hover.marks }}
  onPointer={hover.onPointer}
  onIdle={loadRest}
/>;
```

Another framework wraps the same functions from `pagemark-behaviours`; none of them knows React.

Words arrive on demand: the pages' sizes first, then the words of the first ten pages, then the rest when `loadRest`
is called, which the example does once the pages on screen are sharp. A document of ten pages or fewer is therefore
complete after the first run. A caller that needs every word before anything else, as a comparison does, asks for
them at once with `useReading(source, { all: true })`, or `loadReading(source, { all: true })`, and waits for
`isComplete`. That options object may be written in place: only what `all` says is looked at, so it need not keep
its identity between renders as `source` must.

## With no server at all

An application that ships as static files can do everything but OCR in the browser. `http://localhost:5183/local.html`
is that application in 140 lines (`apps/demo/src/local.tsx`): choose a PDF and it is opened, drawn, read, searched and
marked by the page alone; the browser check asserts it asks the server for nothing, and the built page works from any
static file server.

```ts
const pdf = await openLocalPdf(await file.arrayBuffer(), { wasmUrl });   // pagemark-browser; wasmUrl is where pdfium.wasm is served
const source = localReading(pdf, { name: file.name });                  // the shape useReading and loadReading take; id and name are optional
const { reading, sizes, loadRest } = useReading(source);                 // pagemark-react
// pdf.imageUrl, pdf.tileUrl and pdf.releaseImage go to the viewer; findQuote, compareReadings and hiddenRuns work on reading.pages
```

Each page is read by the same function the server uses (`readLayerPage` in `pagemark-reader`), so the words, the
boxes, the hidden-word flags and the note on an earlier OCR's layer are the same in both places. What a browser cannot
do is read a scan: such a page comes back with no words and `unread` saying why, for the application to show.

What has to be served: the application's own files, and `pdfium.wasm` from the `@hyzyla/pdfium` package (5.3 MB,
2.5 MB compressed). `openLocalPdf` hands the bytes it is given to its worker, so pass a copy to keep them.

## Using it from another project

`pnpm build:package` writes `dist/pagemark-<version>.tgz`: the parts that run in a browser as plain JavaScript modules with
type declarations, in one package. A project copies that file into its own folder and pins it there, with nothing
linked to this one:

```json
{
  "dependencies": {
    "pagemark": "file:vendor/pagemark-0.2.1.tgz",
    "@hyzyla/pdfium": "3.0.0"
  }
}
```

Each release of this repository carries the same file. The repository is private, so its address answers only those
signed in to it, which a build on another machine usually is not; a copy in the project needs no sign-in.

```ts
import { findQuote } from "pagemark/core";
import { localReading, openLocalPdf } from "pagemark/browser";
import { PagemarkViewer, useReading } from "pagemark/react";
import "pagemark/viewer.css";
```

Its parts are `pagemark/core`, `/browser`, `/viewer`, `/behaviours`, `/react`, and `/reader` and `/engine`, which the
browser part is built on. It depends on `@hyzyla/pdfium` at an exact version, and on React only if `pagemark/react`
is used. A project that wants the address of `pdfium.wasm` from its own bundler lists `@hyzyla/pdfium` itself, at
that same version, as above.

It is one package with a path for each part, and not a package for each part, because parts that depend on each other
by name would be looked up in the public registry by whoever installs them, and those names are not ours there.

`pnpm check:package` is the proof that it can be pinned: a fresh project in a folder of its own installs the tarball
with npm, type-checks against the declarations with library checks on, builds with its own bundler, and the built
files, served by a plain file server, open, read, search and mark a PDF while asking no other machine for anything.

## For a caller with no browser

An agent, a script or another backend works over HTTP alone. `$ID` is the `id` an upload answers with.

```sh
# where each quote occurs: its page and one box per line, in page units
curl -s -X POST localhost:8787/api/documents/$ID/find \
  -H 'Content-Type: application/json' -d '{"quotes":["hourly rate","Schedule B"]}'

# what was read inside a box on page 0
curl -s "localhost:8787/api/documents/$ID/pages/0/region?x=72&y=100&width=200&height=40"

# a closer look: that box alone, drawn at 8 pixels for each page unit
curl -s "localhost:8787/api/documents/$ID/pages/0/image?scale=8&x=72&y=100&width=200&height=40" -o part.webp

# page 0 as a picture, with every place each quote occurs marked and numbered by the quote's order
curl -s "localhost:8787/api/documents/$ID/pages/0/marked?quote=hourly%20rate&quote=Schedule%20B" -o page.webp

# the same picture with the caller's own marks, here what a comparison said was removed
curl -s -X POST "localhost:8787/api/documents/$ID/pages/0/marked" -H 'Content-Type: application/json' \
  -d '{"marks":[{"rects":[{"x":72,"y":100,"width":200,"height":14}],"tone":"removed","label":1}]}' -o page.webp

# what changed between two documents, with the boxes of each change on both
curl -s "localhost:8787/api/compare?before=$EARLIER&after=$ID"

# the same told by paragraph: each paragraph that differs, with its wording and its place before and after
curl -s "localhost:8787/api/compare?before=$EARLIER&after=$ID&by=paragraph"

# what the document says that a reader cannot see: each stretch of hidden words, its page, boxes and why
curl -s "localhost:8787/api/documents/$ID/hidden"
```

A marked page image is for a caller that looks at pictures, such as a model checking where its edit landed:

- A mark is `rects` (boxes in page units), and optionally a `tone` (`focused`, `quote`, `added`, `removed`, `moved`,
  `selection`, `region`, `hover`, `hidden`; the viewer's default looks), a `color` as `#rrggbb` instead of a tone, and a `label`,
  a whole number from 0 to 999 drawn beside the mark where it covers no word if there is room.
- `POST` takes `marks`, `quotes`, or both. `GET` takes `quote` as often as needed.
- `scale` is how many pixels one page unit takes, 2 unless given. The answer's `Pagemark-Scale` header says what was
  used, so a position in the picture divided by it is a place on the page; `Pagemark-Marks` says how many marks were
  drawn, which is 0 when no quote was found on that page.
- A request that makes no sense is answered with 400 and the reason; a page or document that is not there with 404.
  One picture takes at most 500 marks, 5,000 boxes and 200 quotes.

A page image given a box (`x`, `y`, `width` and `height`, in page units) is that box alone, at exactly the `scale`
asked for, up to 64. A whole page is drawn no sharper than 24 megapixels allow, about 6 for a Letter page; a box has no
such ceiling, so a signature or a line of small print can be looked at as closely as needed. The box must lie inside
the page and come to at most 4 megapixels. Parts are drawn when asked for, in about 4 ms each on a digital page and
16 ms on a scanned one, and are not kept.

## Quotes over a page break

A sentence that starts at the foot of one page and ends at the head of the next is found as one match: it has `page`,
`rects` and its words for the part on the first page, and `continued` with the same for the part on the next.
`matchParts(match)` gives both. The viewer marks both parts, and a marked page image carries the part on its page.

What stands between the two halves is stepped over: a heading or a foot that repeats from page to page, a lone page
number, and a line printed at the foot of one page and again at the head of the next. A quote that includes any of
those is found as well, since the pages are first tried as they stand.

Over 344 real PDFs from a private collection, counting only: 292 have two or more pages, and in 15 a sentence plainly runs over a page break.
Quoting the words either side of each such break finds 20 of 21; the one left is a three-line foot the count itself
took for a sentence. Quotes wholly on one page are counted exactly as before at all 568 breaks tried.

## Comparing two versions

`compareReadings(before, after)` tells what changed by words: each run of words that was added, removed or replaced
is a `Change` with its boxes on both sides. Words taken out of one place and put in another, three or more of them,
are one change of kind `moved`, with both places.

A sentence reworded in several places comes out of that as several changes, which mark the page well and read badly
as a list. `compareParagraphs(before, after)` tells the same differences by paragraph: everything that differs inside
one paragraph is one `ParagraphChange`, and each side of it has

- `paragraphs`: where the paragraph is, its page, its box and a box for each line, also on a side where no word in it
  changed, so both sides can be shown and brought into view;
- `text`: the paragraph's whole wording, without its list marker;
- `spans`: the words in it that differ, each with its boxes.

A paragraph taken out in one place and put in another is one change too: `moved` when its words are the same, with
no spans, and `changed` when they are not, with the words that differ and both places.

On a screen, `useParagraphComparison(before, after)` gives the changes, each side's marks and `focusOf(change, side)`,
the ids to hand that side's viewer as `focusedMarkId`. A viewer takes several marks in focus at once, so the change
in hand is lit in every place it differs, on every page it touches, and the first is brought into view. A side
where no word differs still has a mark over the paragraph (tone `place`, or `moved`), so both viewers go to the
change. `paragraphMarks`, `paragraphMarkIds`, `paragraphChangeOf` and `paragraphNote` in `pagemark-behaviours` are
the same without React, and `apps/demo/src/compare.tsx` is a comparison screen built from them in 100 lines.

Two viewers side by side are kept in step with `useLinkedViewers([first, second])`, or `linkViewers` without React:
a zoom in one is the same zoom in the other, and a reader's scroll in one moves the other the same distance on the
page. Each keeps its own place, so when a change is brought into view, each viewer goes to where that change is on
its own version, and the two then scroll together from there. `{ scroll: false }` links the zoom alone. It is built
on two calls every viewer has: `watchView(listener)`, told of each zoom and move and whether a reader made it, and
`moveBy(x, y)`.

`paragraphs(page)` is how a page's paragraphs are found, from where its lines sit and how they begin, since a file
does not say. A line starts a paragraph when it begins with a list marker (a bullet, a dash, `2.`, `(a)`) or with a
label ending in a colon (`Backend: ...`), when it sits further below the last line than lines of that print usually
do on the page, when the line before it had plenty of room left for its first word, when it is in larger or smaller
print, when it starts a new column, or when it leaves the left edge the paragraph keeps. A list item takes the lines that hang under its words or wrap back under its marker; a first
line of prose may be set in. A heading with its dates at the far edge of the same line is one line of one paragraph.

A section heading is always a paragraph of its own, however tightly the page is set, and is told as one: `heading`
is true on a paragraph that is one short line, not a list item, a labelled line or a sentence, and that stands
nearer to the line under it than to the line over it, is in capitals or larger print, or has nothing over it. A new
section therefore comes out of a comparison as two changes, its heading and its paragraph, and a caller listing
changes can leave out the one whose `paragraphs[0].heading` is true. It is a reading of the layout, since a reading
carries no fonts: a heading set midway between its neighbours in ordinary letters is not known for one.

On the made-up pair `profile-before.pdf` and `profile-after.pdf`, a resume with a reworded list item, a line that
moved, a list item that moved and changed, and one taken out and one put in, the page is 22 paragraphs, and the
comparison is 10 changes by words and 8 by paragraph, each of the 8 the one a reader would name.

## Words a reader cannot see

A file can carry words that are not on the page a reader looks at: white print, print marked not to be painted, print
with something painted over it, print off the edge of the page, print too small to read. They are read like any other
words, so a quote can still be found among them, and each carries `hidden`: `"unseen"` when the drawn page shows
nothing where the word sits, `"tiny"` when its box is under 2 units high. A page's `hiddenWords` says how many it has,
`hiddenRuns(pages)` gathers them into stretches, and nothing is dropped: what to do about them is the caller's decision.

It is judged by looking. Each page with a trusted text layer is drawn once and a word is seen when two points inside
its box, or just around it, can be told apart. That takes about 3 ms a page (120 pages read in about 550 ms instead of
230 ms) and needs no knowledge of how the word was hidden. Only words with a letter or a digit can be hidden, since
real files carry bullets and separators that show nothing.

Run over 344 real PDFs from a private collection, counting only: 6 files carry hidden words, 31 words in all (white print, print off the
page, tiny print, print that draws as nothing). A second renderer, macOS's own, was asked about the same places: it
agreed on every word taken for seen, and on the hidden ones in all but one file, whose print is so faint that the two
renderers fall on either side of the line.

## Scans that already carry words

A scanner often saves the page as a picture with the words an OCR read written over it, marked not to be painted. Such
a page is recognised (its text is unpainted and sits on something to see) and says so: `source` is `"layer"` and
`sourceReason` is `"written by an earlier OCR"`. By default those words are believed, as any PDF reader's search
believes them, so what that OCR misread stays misread. `scanLayers: "reread"` on `readDocument`, or
`PAGEMARK_SCAN_LAYERS=reread` on the server, sets them aside and reads the picture again.

## Limits

Each has a default, so a server that sets none of them is still limited.

| Limit | Default | Set with | Past it |
|---|---|---|---|
| Size of an uploaded file | 50 MB | `PAGEMARK_MAX_UPLOAD_MB`, or `createApp(documents, { maxUploadBytes })` | Refused with 413 as it arrives; nothing is kept |
| Size of any other request | 1 MB | fixed | Refused with 413 |
| Pages in a PDF | 2,000 | `PAGEMARK_MAX_PAGES`, or `limits.maxPages` | The document fails with the reason; none of it is read |
| Pixels in a picture | 50 megapixels | `PAGEMARK_MAX_PICTURE_MEGAPIXELS`, or `limits.maxPicturePixels` | The document fails with the reason, before the picture is unpacked |
| Time the engine may take to open a file, or to read or draw one page | 30 seconds | `PAGEMARK_ENGINE_SECONDS`, or `isolatedEngine({ timeoutMs })` | The engine's thread is ended. While reading, the document fails with the reason; for a page image, the answer is 504 with the reason |
| Documents read at the same moment | 2 | `PAGEMARK_MAX_READINGS`, or `limits.maxReadingsAtOnce` | Later uploads wait their turn, shown as being read |
| Marks, boxes and quotes in one request | 500, 5,000 and 200 | fixed | Refused with 400 and the reason |
| One box of a page, as a picture | 4 megapixels, at a scale up to 64 | fixed | Refused with 400 and the reason |

`readDocument` takes the page and pixel limits as `limits` and has none unless given.

PDFium's calls block until they finish and cannot be interrupted, so the server runs it in a thread of its own for each
open file (`isolatedEngine` from `pagemark-engine/isolated`). A page that never finishes then stops only that thread.
`node packages/server/scripts/stall.ts` measures what this costs against the engine in the caller's thread: on this
machine, reading 120 pages takes about 230 ms instead of 150 ms, opening a file about 30 ms instead of 5 ms, drawing a
page the same, and the server's own thread never pauses longer than 4 ms where it paused up to 24 ms.

## Layout

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) draws how these fit and states the rules they keep.

| Path | Holds |
|---|---|
| `packages/core` | The reading format, quote matching, locating and comparing; no dependencies |
| `packages/reader` | Turns a file into a reading: text layer to words, the trust check, OCR when needed; owns the shapes of the PDF engine, OCR and converter it is handed |
| `packages/engine` | PDFium behind the reader's `PdfEngine` shape: reads a page's characters and draws pages, in Node and in a browser worker; `pagemark-engine/isolated` runs it in a thread of its own with a time limit |
| `packages/ocr-tesseract` | Tesseract behind the reader's `OcrEngine` shape |
| `packages/server` | The HTTP API, documents kept in a store (a folder under `.data/` by default), page images with marks drawn in, and the one file that chooses the engines |
| `packages/browser` | Opens a PDF in the browser itself: a background worker draws its pages and reads its text layer, and `localReading` gives that reading in the shape the words-on-demand behaviour takes |
| `packages/viewer` | The framework-free viewer: viewport, pictures, layers and pointer |
| `packages/behaviours` | Framework-free behaviours built on the viewer and core |
| `packages/react` | The React component, attachment and hooks |
| `apps/demo` | A Vite and React app built from the hooks, and `local.html`, the same parts with no server |
| `fixtures/out` | The made-up test files, written by `packages/server/scripts/fixtures.ts` |

`readDocument(bytes, { openPdf, ocr })` from `pagemark-reader/pipeline` reads a file into pages of words with boxes
without the HTTP API or storage. Another OCR replaces Tesseract by implementing `OcrEngine` and being passed as `ocr`;
a `converter` passed the same way lets the reader take files it cannot open itself.

## Checking by hand

```sh
cd packages/server
node scripts/overlay.ts ../../fixtures/out/invoice-digital.pdf 0 "invoice number" overlay.png
```

writes the page with every text-layer word, line and match boxed, which shows whether the boxes sit on the words.

`node scripts/walkthrough.ts <folder> <document id> [quote]`, `node scripts/walkthrough-features.ts <folder>
<document id>` and `node scripts/walkthrough-compare.ts <folder>` drive the running demo in a headless browser and save
screenshots to the folder.

## Measuring the browser cost

Build the demo and serve the build (`pnpm --filter pagemark-demo exec vite build`, then `vite preview` in
`apps/demo`, which listens on port 5184), then:

```sh
node scripts/measure.ts open agreement-long.pdf   # time and bytes to open, on four connection speeds
node scripts/measure.ts use agreement-long.pdf    # memory and main-thread work while searching, scrolling and zooming
node scripts/memory.ts <document id>              # memory after scrolling through a document several times
node scripts/zoom.ts agreement-digital.pdf server # sharpness, pictures held and memory while zooming all the way in (against `pnpm dev`)
```

`PAGEMARK_DRAW=browser` or `auto` measures the other drawing modes, and `PAGEMARK_WARM_WITH=<another document id>`
opens that document first so the app and the engine are already cached, as on a later visit.

They run in the full browser, because the stripped-down headless one draws in software and overstated memory several
times over. Memory is the footprint macOS charges to the page's process.

How the viewer keeps the cost down:

- The pages' sizes arrive first (under 1 KB), so pages appear before any of their words do; words follow ten pages at a
  time, compressed, once the pages on screen are sharp.
- Each page shows a small image at once and a sharp one after it; pages on screen come before their neighbours.
- Sharp images wait until scrolling rests, so a page that flies past costs one small image.
- A page more than three screens away gives its image back.
- A whole page is held up to 6 megapixels; zoomed in past that, only the tiles under the pane are fetched and held.

## Made-up files

| File | Page kind |
|---|---|
| `invoice-digital.pdf`, `agreement-digital.pdf` | Digital, with a table, a diagonal stamp and a page stored turned |
| `invoice-garbled.pdf` | A text layer whose font map prints symbols for some letters |
| `agreement-scan.pdf` | Page images with no text layer |
| `agreement-scan-layer.pdf` | The same page images with an earlier OCR's words written over them, two of them misread |
| `resume-hidden.pdf` | A resume with words hidden six ways, and a pale grey line that can be read |
| `profile-before.pdf`, `profile-after.pdf` | Two versions of a resume laid out the ways that make paragraphs hard to tell apart: list items whose second line hangs under the first, lines that share an edge and each begin with a label, a heading with its dates at the far edge, and a new heading right under a list |
| `report-page-breaks.pdf` | Sentences that run over page breaks, with a heading above and a page number below every page |
| `letter-page-breaks.pdf` | Sentences that run over page breaks with nothing between, and with a lone page number between |
| `invoice-photo.jpg` | A tilted, blurred photograph of a page |
| `newsletter-two-columns.pdf` | Two columns of text |

Not made yet: a digital page with words inside a picture.

## Known gaps

- A word hidden behind a photograph is taken for seen, since the photograph gives its place something to show.
- Print fainter than about one part in eight is taken for unseen; a reader with sharp eyes might still make it out.
- A page that cannot be drawn fails the reading, since looking for hidden words needs the page drawn.
- A document read before hidden words were looked for has none flagged until it is read again.
- Words inside a picture on a page whose text layer is trusted are missed.
- A scan fed in sideways is read as it lies; nothing turns it upright.
- Turned text, such as a diagonal stamp, gets a loose box and each of its words becomes its own line.
- The tarball holds the browser side only. Reading with OCR and the HTTP server are not packaged. It is attached to
  this repository's releases, which are private, and is not in the npm registry; it is marked private so it is not
  published there by accident.
- A selection cannot run from one page onto the next.
- Paragraphs are found from layout alone. They were built on made-up pages and then tried by one other project on
  two resumes of its own, where every list item and labelled line came out right; other kinds of document set lists
  and headings in more ways than these. A paragraph that runs onto the next page counts as two, and lines with
  nothing to tell them apart (the same edge, the same spacing, a full line above, no marker and no label) count as
  one.
- A paragraph that moved and changed is recognised when it keeps six words in ten; reworded further, it is told as
  one paragraph taken out and another put in.
- On a touch screen words cannot be selected and a box cannot be dragged, since one finger scrolls. Touch was tried
  with touches sent to desktop Chromium, not on a phone or a tablet.
- A quote over a page break is not found when a heading that appears on that one page only stands in between, or when
  the quote runs over more than one break.
- When a match over a page break is in focus, only its part on the first page is drawn as focused.
- The trust check's thresholds are first guesses, not yet tuned against real files.
- The engine's time limit is proven with stand-ins that hang or die, not with a real PDF built to be slow.
- The engine's memory is bounded only by WebAssembly's own ceiling, so the time limit stops a slow page but not a file
  built to use up memory.
- Every open file has an engine thread of its own, which is simple and wasteful when many documents are open at once.
- The zoom stops at 8 screen pixels for each page unit, about 600% as other readers count it. Tiles could go further;
  the limit has not been raised.
- A letter that lies across two tiles can sit one pixel apart in each, since PDFium sets a letter on a whole pixel
  counted from where a drawing starts. The engine's tests measure it; it has not been seen in a screenshot.
- A tile the pane has moved away from is no longer fetched by the browser, but a server already drawing it finishes.
- A marked page image is of a whole page; marks cannot yet be drawn into one box of it.
- Tiles on a photograph were tried by hand, on a made-up one of 18 megapixels; the browser check zooms into PDFs only.
- Drawing in the browser costs about 100 MB more memory than server pictures, for the engine and the file it holds.
- A browser must fetch the engine before it can draw anything itself, about 40 seconds on a slow 3G first visit.
- Every thumbnail of a long document is fetched in the background, about 5 KB each.
- Page images are fetched by the browser as pictures, so the viewer cannot cancel one that is no longer needed.
- Inside a word read by OCR the letter boundaries are estimates: Tesseract's own where they agree with how wide the
  letters usually are, and that width where they do not. Against two scanned files' originals, about 4 in 100 are
  still more than 1.5 units off, none of them between a word and the punctuation after it.
- A marked page image is compressed a second time, so it is very slightly softer than the plain page image.
- OCR reads one language: English, unless `PAGEMARK_OCR_LANGUAGE` names another whose data is installed. Only English
  has been tried.
- Headless Chrome run with `--virtual-time-budget` never shows a page drawn in the browser, since the engine's worker
  does not finish under virtual time. A screenshot taken that way has to wait in real time instead.
