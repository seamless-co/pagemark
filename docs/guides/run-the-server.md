# Run the server

This guide starts the pagemark server, points it at your own storage and limits, and shows how to use the same
parts inside a Node.js application of your own.

## Before you start

You need Node.js 26.11 and pnpm 12.11, and `pnpm install` run once in the repository. The server runs TypeScript
directly, so there is no build step.

## Start it

```sh
pnpm --filter pagemark-server dev
```

The server listens on `http://localhost:8787` and restarts when its source changes. `pnpm dev` from the root starts
it together with the demo.

To check that it is up, list its documents:

```sh
curl -s localhost:8787/api/documents
```

## Configure it

Set environment variables before you start it. Every one has a default, so a server that sets none is still
limited.

```sh
PAGEMARK_PORT=9000 \
PAGEMARK_DATA=/var/lib/pagemark \
PAGEMARK_MAX_UPLOAD_MB=20 \
pnpm --filter pagemark-server dev
```

| To | Set |
|---|---|
| Listen on another port | `PAGEMARK_PORT` |
| Keep documents in another folder | `PAGEMARK_DATA` |
| Accept smaller or larger uploads | `PAGEMARK_MAX_UPLOAD_MB` |
| Refuse long PDFs or very large pictures | `PAGEMARK_MAX_PAGES`, `PAGEMARK_MAX_PICTURE_MEGAPIXELS` |
| Read more or fewer documents at the same moment | `PAGEMARK_MAX_READINGS` |
| Give a slow page more or less time | `PAGEMARK_ENGINE_SECONDS` |
| Stop a file that takes too much memory | `PAGEMARK_ENGINE_MEMORY_MB` |
| Read scans that carry an earlier OCR's words again | `PAGEMARK_SCAN_LAYERS=reread` |
| Read another language by OCR | `PAGEMARK_OCR_LANGUAGE` |

[Server settings](../reference/server-settings.md) lists each variable with its default and what happens past each
limit.

## Know where documents are kept

The server keeps each document in a folder named by the document's id, under `PAGEMARK_DATA`. The folder holds the
uploaded file, the reading, and each page image that was asked for. Tiles are not kept.

Nothing removes a document. To forget one, stop the server and delete its folder.

## Read another language

OCR reads English unless `PAGEMARK_OCR_LANGUAGE` names another language. The value is a Tesseract language code,
such as `por`, and that language's data has to be installed where the server finds it. Only English has been tried.
The text layer of a digital PDF needs no language setting.

## Use the parts in your own Node.js application

The server is two pieces you can use directly: `createDocuments`, which reads and keeps documents, and `createApp`,
which puts HTTP in front of it. `packages/server/src/main.ts` is the whole wiring.

```ts
import { serve } from "@hono/node-server";
import { isolatedEngine } from "pagemark-engine/isolated";
import { tesseractEngine } from "pagemark-ocr-tesseract";
import { createApp, createDocuments, folderStore } from "pagemark-server";

const documents = createDocuments({
  store: folderStore("/var/lib/pagemark"),
  openPdf: isolatedEngine({ timeoutMs: 30_000, memoryLimit: 640_000_000 }),
  ocr: tesseractEngine("eng"),
  limits: { maxPages: 500 },
});
await documents.load();
serve({ fetch: createApp(documents, { maxUploadBytes: 20_000_000 }).fetch, port: 8787 });
```

To read a file with no HTTP and no storage, call the reader:

```ts
import { openPdf } from "pagemark-engine";
import { readDocument } from "pagemark-reader/pipeline";

const { pages } = await readDocument(bytes, { openPdf, ocr });
```

These server-side packages are used from inside this repository. They are not in the package that other projects
install.

## Related

- [Extend pagemark](extend-pagemark.md) replaces the store, the OCR or the engine with your own.
- [HTTP API](../reference/http-api.md) lists what the server answers.
- Return to the [documentation map](../../README.md#documentation).
