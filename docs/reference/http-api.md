# HTTP API

The server's endpoints, their parameters and their answers. Every answer is JSON unless it is an image or a file.
The shapes named here are defined in [Reading format](reading.md). For task-by-task examples, follow
[Use the HTTP API](../guides/use-the-http-api.md).

All paths are under the server's address, `http://localhost:8787` by default. Pages are counted from 0, and boxes
are in page units.

## Documents

| Request | Answer |
|---|---|
| `GET /api/documents` | `DocumentSummary[]`, every document the server keeps |
| `POST /api/documents?name=<file name>` | `201` with the document's `DocumentSummary` |
| `GET /api/documents/:id` | The outline: the `Reading` with page sizes and no words |
| `GET /api/documents/:id/reading` | The whole `Reading` |
| `GET /api/documents/:id/pages?from=<n>&count=<n>` | `PageReading[]`, the words of a run of pages |
| `GET /api/documents/:id/file` | The PDF or the picture the pages are drawn from |

### `POST /api/documents`

The body is the file's bytes. The server answers at once and reads the file afterwards.

| Parameter | Default | Meaning |
|---|---|---|
| `name` | `document.pdf` | The file's name |
| `reread` | Not set | `1` reads again a document that was already read |

Uploading bytes the server already has returns the existing document. It is read again when the earlier reading
failed, or when `reread=1`.

### `GET /api/documents/:id/pages`

| Parameter | Default | Meaning |
|---|---|---|
| `from` | `0` | The first page to return |
| `count` | `10` | How many pages to return |

## Locating

| Request | Answer |
|---|---|
| `POST /api/documents/:id/find` | For each quote, `{ quote, matches }`, where `matches` is `Match[]` |
| `GET /api/documents/:id/pages/:page/region?x=&y=&width=&height=` | `{ page, box, text, rects, wordCount }` |
| `GET /api/documents/:id/hidden` | `HiddenRun[]` |
| `GET /api/compare?before=<id>&after=<id>` | `Change[]`, or `ParagraphChange[]` with `by=paragraph` |

### `POST /api/documents/:id/find`

The body is `{ "quotes": ["…", "…"] }`, with at most 200 quotes. The answer has one entry for each quote, in the
same order. A quote that is not found has an empty `matches`.

### `GET /api/compare`

| Parameter | Default | Meaning |
|---|---|---|
| `before`, `after` | Required | The ids of the earlier and the later document |
| `by` | `word` | `word` for each run of words that differs, `paragraph` for each paragraph that differs |

## Page images

Every image is WebP.

| Request | Answer |
|---|---|
| `GET /api/documents/:id/pages/:page/image?scale=<n>` | The whole page |
| `GET /api/documents/:id/pages/:page/image?scale=<n>&x=&y=&width=&height=` | One box of the page |
| `GET /api/documents/:id/pages/:page/marked?quote=<text>` | The page with every place each quote occurs marked |
| `POST /api/documents/:id/pages/:page/marked` | The page with the marks and quotes in the body |

### A whole page

`scale` is how many pixels one page unit takes, 1 unless given. The server draws at the nearest scale it offers that
is not below what you ask: 0.25, 0.5, 1, 1.5, 2, 2.5, 3, 4 or 6. It goes lower when the image would pass 24
megapixels or 16,000 pixels on a side. A picture file is never drawn larger than it is.

### One box of a page

With `x`, `y`, `width` and `height`, the image is that box alone, at exactly the `scale` asked for. All four are
required together. The box must lie inside the page, the scale must be above 0 and at most 64, and the image must
come to at most 4 megapixels. The server draws it on request and does not keep it.

### A marked page

| Parameter | Where | Meaning |
|---|---|---|
| `quote` | Query of `GET`, as often as needed | A quote to mark wherever it occurs on the page |
| `quotes` | Body of `POST` | The same, as a list |
| `marks` | Body of `POST` | Marks of your own |
| `scale` | Query | Pixels for each page unit, 2 unless given |

A mark in `marks` has:

| Field | Meaning |
|---|---|
| `rects` | One or more boxes, required |
| `tone` | `focused`, `quote`, `added`, `removed`, `moved`, `selection`, `region`, `hover` or `hidden` |
| `color` | A colour as `#rrggbb`, used in place of a tone |
| `label` | A whole number from 0 to 999, drawn beside the mark where it covers no word if there is room |

A quote's marks are numbered by the quote's order, from 1. One request takes at most 500 marks, 5,000 boxes and 200
quotes.

The answer carries two headers:

| Header | Meaning |
|---|---|
| `Pagemark-Scale` | The pixels each page unit took. Divide a position in the image by it to get a place on the page. |
| `Pagemark-Marks` | How many marks were drawn. It is 0 when no quote was found on the page. |

## The engine's file

`GET /api/engine/pdfium.wasm` returns the engine for a browser that draws pages itself.

## Refusals

A refusal is JSON, `{ "error": "…" }`, with a sentence that says what was wrong.

| Status | When |
|---|---|
| `400` | A parameter is missing or makes no sense, or a request is past a fixed limit |
| `404` | The document or the page is not there |
| `413` | An upload is larger than the upload limit, or another request is larger than 1 MB |
| `415` | The uploaded file is not a PDF, PNG or JPEG |
| `504` | The engine took longer than its time limit on a page and was stopped |
| `500` | Anything else. The error is logged by the server. |

[Server settings](server-settings.md#limits) lists every limit and how to change it.

## Related

- Return to the [documentation map](../../README.md#documentation).
