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
```

Open the demo and drop a PDF, PNG or JPEG on the upload box.

- Type in the search field to mark a quote; Enter and Shift+Enter step through the matches.
- Paste quotes, one per line, in the right panel and point at one to see it on the page; click it for its next place.
- Move the pointer over the page to see what was read on that line and whether it came from the text layer or OCR.
- Drag across words to select them (Ctrl or Cmd+C copies), or switch to "Drag a box" to read what is inside a rectangle.
- Ctrl or Cmd with the wheel zooms; the thumbnails on the left jump to a page.
- Point at a marked quote to see a note above it; the numbered pins beside a quote's places are buttons.
- Choose an earlier version in "Compare with" to see both side by side, with every change listed and marked.

## Who draws the pages

The viewer asks for a page's picture through `imageUrl(page, scale, signal)` and does not care who answers. The demo's
"Drawn by" switch chooses between three answers:

| Mode | The picture comes from | Good for |
|---|---|---|
| Drawn by the server | `GET /api/documents/:id/pages/:page/image` | A first visit, scans, and callers with no engine |
| Drawn by this browser | `openLocalPdf(bytes, { wasmUrl })` from `pagemark-browser`, which fetches the engine once (2.5 MB compressed) | Long digital PDFs: after the file itself, no page costs a download |
| Server first, then this browser | Server pictures until the engine has loaded in the background, then local drawing | A first visit on a poor connection that turns into a long read |

Words and their boxes come from the server's reading in every mode, so marks land the same way whoever draws.

## What a caller gets

| Layer | For | Offers |
|---|---|---|
| HTTP API | any backend or agent | upload, the reading, page images, `POST /api/documents/:id/find` (quotes to boxes), `GET /api/compare?before=&after=` |
| `pagemark-core` | browser or Node code | `findQuote`, `compareReadings`, `lineAt`, `nearestWord`, `readRegion`, word-range text and boxes |
| `pagemark-viewer` | a UI in any framework | marks in named layers, focus and scroll-to, zoom, and pointer, drag, press and marks-under-pointer events |
| `pagemark-behaviours` | a UI in any framework | search and step, hover a line, select, read a box, comparison marks, words on demand, who draws the pages |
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
  marks={search.marks}
  focusedMarkId={search.focusedMarkId}
  layers={{ hover: hover.marks }}
  onPointer={hover.onPointer}
  onIdle={loadRest}
/>;
```

Another framework wraps the same functions from `pagemark-behaviours`; none of them knows React.

## Layout

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) draws how these fit and states the rules they keep.

| Path | Holds |
|---|---|
| `packages/core` | The reading format, quote matching, locating and comparing; no dependencies |
| `packages/reader` | Turns a file into a reading: text layer to words, the trust check, OCR when needed; owns the shapes of the PDF engine, OCR and converter it is handed |
| `packages/engine` | PDFium behind the reader's `PdfEngine` shape: reads a page's characters and draws pages, in Node and in a browser worker |
| `packages/ocr-tesseract` | Tesseract behind the reader's `OcrEngine` shape |
| `packages/server` | The HTTP API, documents kept in a store (a folder under `.data/` by default), and the one file that chooses the engines |
| `packages/browser` | Opens a PDF in the browser itself: a background worker draws its pages and reads its text layer |
| `packages/viewer` | The framework-free viewer: viewport, pictures, layers and pointer |
| `packages/behaviours` | Framework-free behaviours built on the viewer and core |
| `packages/react` | The React component, attachment and hooks |
| `apps/demo` | A Vite and React app built from the hooks |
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

## Made-up files

| File | Page kind |
|---|---|
| `invoice-digital.pdf`, `agreement-digital.pdf` | Digital, with a table, a diagonal stamp and a page stored turned |
| `invoice-garbled.pdf` | A text layer whose font map prints symbols for some letters |
| `agreement-scan.pdf` | Page images with no text layer |
| `invoice-photo.jpg` | A tilted, blurred photograph of a page |
| `newsletter-two-columns.pdf` | Two columns of text |

Not made yet: a scan that carries an older OCR layer, and a digital page with words inside a picture.

## Known gaps

- Text nobody can see (white, tiny or hidden behind a picture) is read like any other text.
- Words inside a picture on a page whose text layer is trusted are missed.
- A scan fed in sideways is read as it lies; nothing turns it upright.
- Turned text, such as a diagonal stamp, gets a loose box and each of its words becomes its own line.
- A selection or a quote cannot run from one page onto the next.
- The trust check's thresholds are first guesses, not yet tuned against real files.
- PDFium runs inside the server process with no limit on time or memory, so a hostile or huge file can stall it.
- Pages are sharp up to the largest image the server will draw (24 megapixels); there is no tiling beyond that.
- Zooming far in loads one large image per page on screen, so memory grows with zoom; tiling would bound it. A page
  drawn in the browser is held to 10 megapixels and turns soft past that.
- Drawing in the browser costs about 100 MB more memory than server pictures, for the engine and the file it holds.
- A browser must fetch the engine before it can draw anything itself, about 40 seconds on a slow 3G first visit.
- Every thumbnail of a long document is fetched in the background, about 5 KB each.
- Page images are fetched by the browser as pictures, so the viewer cannot cancel one that is no longer needed.
- OCR reads one language: English, unless `PAGEMARK_OCR_LANGUAGE` names another whose data is installed. Only English
  has been tried.
