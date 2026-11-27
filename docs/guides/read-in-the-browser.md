# Read a PDF in the browser

This guide opens a PDF in the reader's own browser, with no server. The page draws the PDF, reads its text layer,
and marks quotes on it. It suits an application that ships as static files.

A browser cannot read a scan, because OCR runs only on a server. A page with no usable text layer comes back with
no words and the reason, which this guide shows you how to handle.

## Before you start

- The package in your project. Follow [Install the package](install-the-package.md).
- A bundler that copies the engine's file, `pdfium.wasm`, to your output, as Vite and webpack 5 do. The file is
  5.3 MB, and 2.5 MB compressed. With another bundler, refer to
  [Serve the engine's file](install-the-package.md#serve-the-engines-file).

## Open and show a PDF

Open the file as a document and show it.

```tsx
import { browserSource } from "pagemark/browser";
import { PagemarkViewer, useDocument, useDocumentState } from "pagemark/react";

const document = useDocument(file.name, () => browserSource(file));
const { pages, error } = useDocumentState(document);

<PagemarkViewer document={document} />;
```

The source starts a worker that holds the engine and the file, when it is first asked for anything. `useDocument`
closes it when the key changes or the component goes. `error` says why a file could not be opened, as with a
password.

`file` can be a `File`, a `Blob` or the bytes. With no React, call `document.close()` yourself when the reader leaves
the document.

From here, everything that works on a reading works unchanged: `findQuote`, `compareParagraphs`, `hiddenRuns`, and
the behaviours built on them.

## Give the engine's memory back

The engine holds its memory for as long as the document is open, whether or not anything is asked of it. A document
left open while the reader works elsewhere, as a pane beside a form, can give that memory back while it sits idle:

```tsx
const document = useDocument(file.name, () => browserSource(file, { stopEngineAfterMs: 60_000 }));
```

After a minute with nothing to draw or read, the engine's worker is ended. What is on screen stays: the pictures it
drew and the words it read are the page's. The next picture the reader needs, a page further on or a sharper zoom,
or words not yet read, starts the engine again first. [Performance](../reference/performance.md#in-the-browser)
gives what each costs.

Choose a time longer than a reader's usual pause, or the engine starts again and again as they read.

## Get every word before anything else

Words arrive ten pages at a time: the first ten, then those near the pane as the reader moves. Code of your own
that needs the whole document first asks for every page at once and waits for `isComplete`. A search and a comparison
fetch what they need themselves.

```tsx
const document = useDocument(file.name, () => browserSource(file), { all: true });
const { pages, isComplete } = useDocumentState(document);
```

## Show pages that could not be read

A page whose text layer is missing or garbled has no words, and `unread` says why.

```tsx
const unread = pages.filter((page) => page.unread);

{unread.length > 0 ? <p>{unread.length} pages could not be read here: {unread[0]?.unread}.</p> : null}
```

Show such a document with no marks and say why, or send it to a server that has OCR.

## Check that it works

- In the browser's network panel, the page fetches your own files and `pdfium.wasm`, and nothing else.
- A PDF with a text layer is searchable. A scan shows its pages and the reason it has no words.
- A document that fails with a `CompileError` did not get the engine's file. Look for the request for `pdfium.wasm`
  in the network panel. If it failed, pass the file's address as `wasmUrl`.

`apps/demo/src/local.tsx` is a complete page built this way. Open `http://localhost:5183/local.html` while
`pnpm dev` runs to try it.

## Related

- [Show a document](show-a-document.md) covers marks, attachments and events.
- [How a document is read](../explanation/how-a-document-is-read.md) explains the trust check behind `unread`.
- Return to the [documentation map](../../README.md#documentation).
