# pagemark

pagemark links what was read from a document to the place on the page where it sits, in both directions. Give it a
PDF or a picture of a page, and it answers two questions: where on the page is this text, and what text is at this
place. It also shows the pages in a web application, with marks on them.

It is a proof of concept that works end to end. The browser side is one package, on npm as `@seamless-co/pagemark`.

## What you can do with it

- **Read a document.** A PDF, PNG or JPEG becomes a reading: every page's words, each with its box on the page. A
  page's words come from its text layer when that can be trusted, and from OCR when it cannot.
- **Show the pages.** A viewer shows page images with marks and your own attachments over them. It stays sharp
  however far a reader zooms in, and a reader selects and copies its text as on any web page.
- **Find a quote.** A quote is found wherever it occurs, whatever its case, accents, punctuation or line breaks, and
  also when it runs from one page onto the next.
- **Ask what is at a place.** Read the words inside a box, the line under the pointer, or the words a reader drags
  across.
- **Flag hidden words.** Words a file carries that a reader cannot see are marked as hidden, with the reason.
- **Compare two versions.** Changes are told by words or by paragraph, including text that moved.
- **Work with no viewer.** A backend or an agent does all of this over HTTP, and can ask for a page image with marks
  drawn into it.
- **Work with no server.** A browser alone opens, draws, reads and marks a PDF. It cannot read a scan.

## How the parts fit

![A reader uses the viewer and behaviours in a browser, which get page images, tiles and words from a browser engine or from the server. A backend or agent calls the server, which uses an engine thread, OCR and a store.](docs/assets/container-diagram.svg)

The viewer and the behaviours run in the page and never read a file themselves. They ask a source for the document's
words, page images and tiles. A source can be the server, an engine running in the reader's own browser, or a mix
of the two, so the same screen works with a server, without one, or with both.

The server reads each upload once, keeps the reading, and answers from it. Refer to
[Architecture](docs/explanation/architecture.md) for the packages behind these parts and the rules they keep.

## Run it

You need Node.js 26.11 and pnpm 12.11. The repository pins both in `mise.toml`, so `mise install` sets them up.

```sh
pnpm install
pnpm fixtures   # writes made-up PDFs and a photograph to fixtures/out
pnpm dev        # the server on http://localhost:8787 and the demo on http://localhost:5183
```

Open the demo and drop a file from `fixtures/out` on the upload box. [Get started](docs/get-started.md) walks you
through a first reading, a first mark, and the same question asked over HTTP.

## Documentation

Terms such as reading, text layer, mark and tile are defined in the [glossary](docs/GLOSSARY.md).

| To | Read |
|---|---|
| Learn pagemark by using it | [Get started](docs/get-started.md) |
| Put a viewer on a page of your own | [Show a document](docs/guides/show-a-document.md) |
| Keep your own viewer frame and lay pagemark over its pages | [Use the parts in a viewer frame of your own](docs/guides/use-your-own-frame.md) |
| Read and show a PDF with no server | [Read a PDF in the browser](docs/guides/read-in-the-browser.md) |
| Find quotes, read a box, select words, list hidden words | [Locate text](docs/guides/locate-text.md) |
| Build a comparison screen | [Compare two versions](docs/guides/compare-versions.md) |
| Call pagemark from a backend or an agent | [Use the HTTP API](docs/guides/use-the-http-api.md) |
| Use pagemark from another project | [Install the package](docs/guides/install-the-package.md) |
| Run and configure the server | [Run the server](docs/guides/run-the-server.md) |
| Replace the OCR, the engine or the storage, or add a feature | [Extend pagemark](docs/guides/extend-pagemark.md) |
| Change pagemark itself | [Contribute](docs/guides/contribute.md) |

| To look up | Read |
|---|---|
| The shape of a reading, a match and a change | [Reading format](docs/reference/reading.md) |
| Every endpoint, its parameters and its answers | [HTTP API](docs/reference/http-api.md) |
| What an open document offers | [Document](docs/reference/document.md) |
| Where a document's words and page images come from | [Sources](docs/reference/sources.md) |
| The viewer's options, calls, marks, styles and parts | [Viewer](docs/reference/viewer.md) |
| Each behaviour and the React hooks | [Behaviours and hooks](docs/reference/behaviours-and-hooks.md) |
| Environment variables and limits | [Server settings](docs/reference/server-settings.md) |
| What reading, drawing and zooming cost | [Performance](docs/reference/performance.md) |
| What pagemark does not do | [Limitations](docs/reference/limitations.md) |

| To understand | Read |
|---|---|
| The packages, the seams between them and the rules they keep | [Architecture](docs/explanation/architecture.md) |
| Where a page's words come from, and what a hidden word is | [How a document is read](docs/explanation/how-a-document-is-read.md) |
| Who draws a page, and how it stays sharp | [How pages are drawn](docs/explanation/how-pages-are-drawn.md) |
| How a quote is matched and how versions are compared | [How text is found and compared](docs/explanation/how-text-is-found-and-compared.md) |

## Repository layout

| Path | Holds |
|---|---|
| `packages/core` | The reading format, and finding, locating and comparing. No dependencies. |
| `packages/reader` | Turns a file into a reading. Owns the shapes of the engine, the OCR and the converter it is handed. |
| `packages/engine` | PDFium behind the reader's engine shape, in Node.js and in a browser worker, and the remote that reaches it in a thread or a process of its own. |
| `packages/ocr-tesseract` | Tesseract behind the reader's OCR shape. |
| `packages/server` | The HTTP API, the documents it keeps, and page images with marks drawn in. |
| `packages/document` | The open document, the shape of its source, and the sources that need no engine. |
| `packages/browser` | The source that opens a PDF in the reader's own browser. |
| `packages/viewer` | The viewer, and the parts it is made of, with no framework. |
| `packages/behaviours` | Search, hover, selection, comparison and the rest, with no framework. |
| `packages/react` | The React component, the attachment, and a hook for each behaviour. |
| `apps/demo` | A demo built from the hooks, a second page that works with no server, and a third with a frame of its own. |
| `docs` | This documentation, its diagrams, and the script that draws them. |

## Licence

MIT. Refer to [LICENSE](LICENSE).
