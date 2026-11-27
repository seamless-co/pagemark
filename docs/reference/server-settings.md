# Server settings

The environment variables the server reads when it starts, and every limit it keeps. To start and configure a
server, follow [Run the server](../guides/run-the-server.md).

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `PAGEMARK_PORT` | `8787` | The port the server listens on |
| `PAGEMARK_DATA` | `.data` in the repository's root | The folder documents are kept in |
| `PAGEMARK_OCR_LANGUAGE` | `eng` | The Tesseract language code OCR reads |
| `PAGEMARK_SCAN_LAYERS` | `keep` | `keep` believes a scan's earlier OCR. `reread` sets it aside and reads the page image again. |
| `PAGEMARK_MAX_UPLOAD_MB` | `50` | The largest file accepted, in megabytes |
| `PAGEMARK_MAX_PAGES` | `2000` | The most pages a PDF may have |
| `PAGEMARK_MAX_PICTURE_MEGAPIXELS` | `50` | The most pixels a picture file may have, in millions |
| `PAGEMARK_MAX_READINGS` | `2` | How many documents are read at the same moment |
| `PAGEMARK_ENGINE_SECONDS` | `30` | The longest the engine may take to open a file, or to read or draw one page |
| `PAGEMARK_ENGINE_MEMORY_MB` | None | The most memory the engine may hold for one file, in megabytes. Set, each file's engine runs in a process of its own. |

A value that is not a number above 0 is ignored, and the default applies.

## Limits

Each limit but the engine's memory has a default, so a server that sets none is still limited in everything else.

| Limit | Default | Set with | Past it |
|---|---|---|---|
| Size of an uploaded file | 50 MB | `PAGEMARK_MAX_UPLOAD_MB`, or `createApp(documents, { maxUploadBytes })` | Refused with `413` as it arrives. Nothing is kept. |
| Size of any other request | 1 MB | Fixed | Refused with `413` |
| Pages in a PDF | 2,000 | `PAGEMARK_MAX_PAGES`, or `limits.maxPages` | The document fails with the reason. None of it is read. |
| Pixels in a picture file | 50 megapixels | `PAGEMARK_MAX_PICTURE_MEGAPIXELS`, or `limits.maxPicturePixels` | The document fails with the reason, before the picture is unpacked |
| Time for the engine to open a file, or to read or draw one page | 30 seconds | `PAGEMARK_ENGINE_SECONDS`, or `isolatedEngine({ timeoutMs })` | The engine's thread is ended. While reading, the document fails with the reason. For a page image, the answer is `504`. |
| Memory the engine holds for one file | None | `PAGEMARK_ENGINE_MEMORY_MB`, or `isolatedEngine({ memoryLimit })` in bytes | The engine's process is ended. While reading, the document fails with the reason. For a page image, the answer is `504`. |
| One answer from an engine in a process of its own | 128 MB | `isolatedEngine({ maxAnswerBytes })` | The engine's process is ended before the answer is taken in, with the same outcome |
| Characters read from one page | None | `isolatedEngine({ maxPageChars })`, or `openPdf(bytes, { maxPageChars })` | The page is read up to there, and its text says it was cut |
| Documents read at the same moment | 2 | `PAGEMARK_MAX_READINGS`, or `limits.maxReadingsAtOnce` | Later uploads wait their turn, shown as `reading` |
| Quotes in one request | 200 | Fixed | Refused with `400` |
| Marks and boxes in one marked page image | 500 and 5,000 | Fixed | Refused with `400` |
| A whole page image | 24 megapixels, and 16,000 pixels on a side | Fixed | Drawn at a lower scale |
| One box of a page, as an image | 4 megapixels, at a scale up to 64 | Fixed | Refused with `400` |

`limits` is the option of `createDocuments`. `readDocument`, the reader with no server, takes the page and pixel
limits as `limits` and has none unless given.

## What is kept, and where

Under `PAGEMARK_DATA`, each document has a folder named by its id. It holds the uploaded file, the reading, and
each whole page image that was asked for. One box of a page is drawn on request and not kept.

## Related

- [HTTP API](http-api.md#refusals) lists the status of each refusal.
- [Architecture](../explanation/architecture.md#the-engine-runs-apart-from-its-caller) explains the engine's time
  and memory limits.
- Return to the [documentation map](../../README.md#documentation).
