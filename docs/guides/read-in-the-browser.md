# Read a PDF in the browser

This guide opens a PDF in the reader's own browser, with no server. The page draws the PDF, reads its text layer,
and marks quotes on it. It suits an application that ships as static files.

A browser cannot read a scan, because OCR runs only on a server. A page with no usable text layer comes back with
no words and the reason, which this guide shows you how to handle.

## Before you start

- The package in your project. Follow [Install the package](install-the-package.md).
- A way to serve one extra file: `pdfium.wasm`, from the `@hyzyla/pdfium` package. It is 5.3 MB, and 2.5 MB
  compressed.

## Open and show a PDF

1. Get the address your bundler gives the engine's file. With Vite:

   ```ts
   import wasmUrl from "@hyzyla/pdfium/pdfium.wasm?url";
   ```

2. Open the PDF. `openLocalPdf` starts a worker that holds the engine and the file.

   ```ts
   import { localReading, openLocalPdf } from "pagemark/browser";

   const pdf = await openLocalPdf(await file.arrayBuffer(), { wasmUrl });
   ```

   `openLocalPdf` hands the bytes to its worker. Pass a copy if you need them afterwards.

3. Turn it into a reading source and show it.

   ```tsx
   const source = useMemo(() => localReading(pdf), [pdf]);
   const { reading, sizes, loadRest } = useReading(source);

   <PagemarkViewer pages={sizes} imageUrl={pdf.imageUrl} tileUrl={pdf.tileUrl} releaseImage={pdf.releaseImage} onIdle={loadRest} />;
   ```

   `localReading(pdf, { id, name })` takes an id and a name when your application shows or tells apart several
   documents. Both are optional.

4. Close it when the reader leaves the document.

   ```ts
   pdf.close();
   ```

From here, everything that works on a reading works unchanged: `findQuote`, `compareParagraphs`, `hiddenRuns`, and
the hooks built on them.

## Get every word before anything else

Words arrive ten pages at a time, and the pages past the first ten only when `loadRest` is called. A comparison
needs the whole reading first. Ask for every page at once and wait for `isComplete`:

```tsx
const { reading, isComplete } = useReading(source, { all: true });
```

## Show pages that could not be read

A page whose text layer is missing or garbled has no words, and `unread` says why.

```tsx
const unread = (reading?.pages ?? []).filter((page) => page.unread);

{unread.length > 0 ? <p>{unread.length} pages could not be read here: {unread[0]?.unread}.</p> : null}
```

Show such a document with no marks and say why, or send it to a server that has OCR.

## Check that it works

- In the browser's network panel, the page fetches your own files and `pdfium.wasm`, and nothing else.
- A PDF with a text layer is searchable. A scan shows its pages and the reason it has no words.

`apps/demo/src/local.tsx` is a complete page built this way. Open `http://localhost:5183/local.html` while
`pnpm dev` runs to try it.

## Related

- [Show a document](show-a-document.md) covers marks, attachments and events.
- [How a document is read](../explanation/how-a-document-is-read.md) explains the trust check behind `unread`.
- Return to the [documentation map](../../README.md#documentation).
