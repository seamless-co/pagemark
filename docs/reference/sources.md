# Sources

A source is where an open document's words and page images come from. This page lists the sources pagemark has, what
each one needs, and the members they share. To put one on a screen, follow
[Show a document](../guides/show-a-document.md).

## The sources

| Source | Imported from | Words come from | Page images come from |
|---|---|---|---|
| `serverSource(url, { fetch })` | `pagemark/document` | The server's reading, scans included | The server |
| `browserSource(file, { wasmUrl, stopEngineAfterMs, id, name })` | `pagemark/browser` | The PDF's text layer, read in the browser | The engine in the browser |
| `splitSource({ words, pictures })` | `pagemark/document` | The `words` source | The `pictures` source |
| `handoverSource(first, second)` | `pagemark/document` | The `first` source, always | `first` until `second` has opened, then `second` |
| `readingSource(reading)` | `pagemark/document` | A reading you already have | Nowhere. Asking for one fails. |

### `serverSource`

`url` is the address the server gives the document, such as `/api/documents/<id>`. `fetch` replaces the function
that fetches the words, for a request that has to carry something of your own. The browser fetches page images by
their address, so they carry only what the browser sends by itself.

### `browserSource`

`file` is a `Blob`, a `File`, an `ArrayBuffer` or a `Uint8Array`. It can also be a function that returns one, or a
promise of one, for a file that should be fetched only if the source is used. `wasmUrl` is the address of the
engine's file, for a bundler that does not copy it. Left out, the engine finds the file beside its own code.
[Serve the engine's file](../guides/install-the-package.md#serve-the-engines-file) says when to pass it. `id` and
`name` are for an application that shows or tells apart several documents. Left out, they are a `File`'s own name.

`stopEngineAfterMs` ends the engine's worker once it has had nothing to draw or read for that many milliseconds,
which gives back the memory the engine holds. The pictures it drew stay shown, and the words already read stay in the
document. The next picture or page of words asked for starts the engine again, and comes that much later. A start
that fails, as when the engine's script is no longer served, fails that picture as any other, and the next try starts
it again. Values that are not a positive number of milliseconds, as `0` or `Infinity`, keep the engine running. Left
out, the engine runs until the document is closed. [Give the engine's memory back](../guides/read-in-the-browser.md#give-the-engines-memory-back)
says when to pass it.

The file is opened when the source is first asked for anything, and once. A file that cannot be opened, as with a
password, rejects every call with the reason. A page with no usable text layer has no words, and its `unread` says
why, because a browser has no OCR.

Pictures are WebP, or PNG in a browser that cannot write WebP, such as Safari.

The engine reads the file from a `Blob` a piece at a time, as it needs them, and keeps a few pieces of a megabyte.
A large file is then not held a second time in the engine's memory. Bytes you pass are copied into a `Blob` of their
own first, so yours stay yours. A `File` a reader chose is read from the disk as pages need it, so a file changed or
moved on the disk after it was chosen can make its later pages fail. Pass its bytes, `await file.arrayBuffer()`, to
hold the file as it was when chosen.

### `handoverSource`

It has two members of its own.

| Member | Meaning |
|---|---|
| `whenIdle()` | Starts opening `second`. A document calls it once the pages on screen are sharp, so the engine never competes with the first page. |
| `state` | `{ second, error }`, with `get()` and `subscribe(listener)`. `second` is `"waiting"`, `"opening"`, `"ready"` or `"failed"`. |

When `second` fails to open, `first` goes on drawing and `error` says why.

### `readingSource`

`reading` is a whole `Reading`, such as one your own backend made. The source has no page images, so split it with a
source that draws: `splitSource({ words: readingSource(reading), pictures: browserSource(file, options) })`.

## What every source has

| Member | Returns | Meaning |
|---|---|---|
| `outline()` | A promise of a `Reading` | The document's state and every page's size, with no words |
| `pages(from, count)` | A promise of `PageReading[]` | The readings of a run of pages |
| `pageImage(page, scale, signal)` | An address, or a promise of one | A picture of a page at `scale` pixels for each page unit. It fits the viewer's `imageUrl`. |
| `tile(page, scale, box, signal)` | An address, or a promise of one | A picture of one box of a page at exactly `scale`. It fits the viewer's `tileUrl`. |
| `release(url)` | Nothing | Frees a picture the source made. It fits the viewer's `releaseImage`. |
| `close()` | Nothing | Frees everything the source holds |

Every member works when you hand it on by itself, as in `imageUrl={source.pageImage}`. A source ignores an address
it did not make, so a mix of sources can tell each of them to release it.

A source of your own is any object with these six members. Its type is `DocumentSource`, exported from
`pagemark/document`.

## Open a document from a source

An application rarely calls a source itself. It opens a [document](document.md) from one, and the document fetches
the words, hands on the page images, and closes the source with itself.

A source may also have `whenIdle()`. A document calls it once the pages on screen are sharp, for a source that keeps
something back so the first page comes first.

## Related

- [How pages are drawn](../explanation/how-pages-are-drawn.md#who-draws) compares drawing on the server and in the
  browser.
- [Read a PDF in the browser](../guides/read-in-the-browser.md) uses `browserSource` with no server.
- Return to the [documentation map](../../README.md#documentation).
