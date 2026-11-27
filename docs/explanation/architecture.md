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
| `pagemark-engine` | PDFium behind the reader's `PdfEngine` shape. It runs in the caller's thread, or with `pagemark-engine/isolated` apart from it: in a thread of its own or, given a memory limit, in a process of its own. |
| `pagemark-ocr-tesseract` | Tesseract behind the reader's `OcrEngine` shape. |
| `pagemark-server` | The HTTP API, and `createDocuments`, which reads each upload and keeps readings and page images in a store. |
| `pagemark-document` | The open document, which fetches words as they are needed and answers for the whole file. The shape of its source, and the sources that need no engine: a server, a split between two sources, and a handover from one to another. |
| `pagemark-browser` | The source that draws a PDF's pages and reads its text layer in the reader's own browser, in a worker. |
| `pagemark-viewer` | The viewer: page images, tiles, selectable text, links, marks, attachments, zoom and pointer. |
| `pagemark-behaviours` | What a screen does with a reading: search, hover, selection, comparison. |
| `pagemark-react` | `PagemarkViewer`, `PagemarkAttachment`, and a hook for each behaviour. |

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
5. **A behaviour is written once, with no framework.** It holds its own state and says when it changes. A React
   hook, or any other binding, only follows it.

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

![A view says where the pages are and tells of every change. pagemark's own frame is one view. A frame an application built itself becomes a view when viewOver measures its elements. Six parts are made over a view: Pictures, Text, Links, Marks, Attachments and Pointer. Each asks the view where the pages are and hears of every change. Pictures also asks the document source for page images and tiles, and Pointer asks Marks which marks are under a point.](../assets/viewer-parts.svg)

The viewer is one view and six parts made over it. The view says where the pages are, and each part knows the view
and nothing else of the frame around it. `createViewer` is the only place that knows all six.

| Part | Owns | What it asks beside the view |
|---|---|---|
| Pictures | Which page image each page shows, and the tiles over the part on screen | The document's source, for every image |
| Text | Each page's words as text laid over the page image, for the browser to select, copy and read aloud | Nothing |
| Links | The file's links as anchors over each page, checked before they are drawn | Nothing |
| Marks | Marks by named layer, and which of them are in focus | Nothing |
| Attachments | An application's own elements, held over a place or beside it | Nothing |
| Pointer | Hover, press and drag, told in page units | The marks part, for the marks under a point |

Because a part knows only the view, the same part works in two kinds of frame. pagemark's own frame lays out the
pages, zooms and scrolls them, and is a view. An application that already has a frame, with its own zoom and its own
bar, keeps it: `viewOver` measures the frame's elements into a view, and the application makes the parts it wants
over that. [Use the parts in a viewer frame of your own](../guides/use-your-own-frame.md) shows how.

A part hears of a zoom, a scroll or a resize from the view, in the order the parts were made. `createViewer` makes
them in the order the behaviour needs: the pointer and the attachments first, then the application is told, and the
pictures are asked for last.

No part fetches or draws a page itself. Pictures asks the document's source, so the same viewer works with a
server, with the browser engine, or with both. [How pages are drawn](how-pages-are-drawn.md) explains what it asks
for and when.

## The engine runs apart from its caller

PDFium's calls block until they finish and cannot be interrupted. A page that never finishes would stop everything
else in the same thread. The server therefore opens each file in a worker thread, through
`pagemark-engine/isolated`, with a time limit on every call. A call that runs past the limit ends that thread, and
only that document fails. The browser engine runs in a web worker for the same reason, so the page stays responsive
while a page is drawn.

A thread bounds time and not memory. PDFium's memory is WebAssembly's, which no setting of Node.js bounds, and a
thread's memory is the caller's own and cannot be told apart from it. So `isolatedEngine` given a `memoryLimit` runs
the engine in a process of its own instead. The process is asked what it holds many times a second, forty on Linux,
and is ended once that passes the limit, and only that document fails. Between two looks it can take more, at the
very worst up to the 2 GB PDFium may take at all, so the limit decides when a file fails and the machine still needs
room for that worst. On Linux the process asks to be the first ended should the machine run short of memory, so it
goes before its caller does. It is started with none of the caller's environment, so nothing kept there reaches
code that reads a stranger's file. A process whose caller has gone ends by itself, even
in the middle of a page that never finishes. A caller that gives up aborts the `signal` it gave `isolatedEngine`,
and every file that engine has open is stopped at once, in a thread or in a process.

An engine that was stopped refuses its caller with `EngineStopped`, and the reason in words. When its process could
not be started at all, as on a machine out of processes or of open files, the error is `EngineNotStarted`, a kind of
`EngineStopped`: the file had no part in it, so a caller can tell it apart and try the same file again. When the
engine ended and nothing of pagemark's had stopped it, the error is `EngineDied`, with the exit code it ended with or
the signal that ended it: `SIGKILL` when something outside did, as a machine short of memory does.

What such a process answers is not believed either. Its answers are copied into the caller's memory, which the
memory limit does not watch. So the caller reads an answer's length first and takes it in only when that is within
`maxAnswerBytes`; a longer one, or one that is no value at all, ends the process. `maxPageChars` bounds a page's
characters at their source: the engine reads no more than that many from one page, and says when a page holds more.

A thread and a process are reached the same way, through `pagemark-engine/remote`. The engine's side serves one
object, and the caller's side holds a remote of it: an object with the same methods, each of which sends its call
across and answers with what comes back. A thread is reached over its own port, and a process over a pipe.

![Code in the caller's thread calls readPage on the remote. The remote keeps a promise under a new id and posts a message with that id, the method's name and its values to the engine's thread. There, serve runs the method of that name on the engine and posts back a message with the same id and what the engine gave. The remote finds the promise it kept under that id and resolves it, and the caller has its answer.](../assets/remote-call-sequence.svg)

Two threads share no objects, so one cannot call a function of the other. All that crosses is a message. The remote
turns a call into a message and its answer back into a promise, and matches the two by an id, since answers may
come back in any order. Neither side writes a message by hand, so a new method is added to the object and to
its type and nowhere else. The rules of each side stay beside it and out of the remote: the server's one call at a
time and its time limit, and the browser's dropping of a page nobody wants any more.

| | Serves | Holds the remote |
|---|---|---|
| On the server, in a thread or a process | `isolated-worker.ts`: open a file, then a page's size, its characters, its picture | `isolated.ts` |
| In the browser | `worker.ts`: open a file, then a page's picture ready to show, and its words read and judged | `local-pdf.ts` |

Between threads, memory that is large is handed over, not copied. In the browser the file goes in as a `Blob`,
which the engine reads a piece at a time, so it never sits whole in the engine's memory. On the server the file's
bytes go in, and a page's pixels come out. Two processes share no memory, so to and from a process both are copied.
[Performance](../reference/performance.md#reading) gives what that costs.

## One package for other projects

The packages that run in a browser are also built into a single package with a path for each part, published on npm
as `@seamless-co/pagemark`. It holds one path that needs Node.js as well, `pagemark/engine/isolated`. Follow
[Install the package](../guides/install-the-package.md) to install it and use it.

## Related

- [How a document is read](how-a-document-is-read.md) follows a file through the reader.
- [Behaviours and hooks](../reference/behaviours-and-hooks.md) lists every behaviour and its hook.
- Return to the [documentation map](../../README.md#documentation).
