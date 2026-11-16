# Install the package

This guide puts pagemark's browser side into another project. You build one package file, copy it into your project,
and pin it there. Nothing links back to this repository.

The package holds the parts that run in a browser. The server and OCR are not in it. Refer to
[Limitations](../reference/limitations.md#packaging) for what that leaves out.

## Build the package

From this repository's root:

```sh
pnpm build:package
```

This writes `dist/pagemark-<version>.tgz`. To prove the file stands alone, run `pnpm check:package`. It installs the
file in a fresh project elsewhere, type-checks and builds that project, and runs it in a browser.

> Use `pnpm build:package`, not `pnpm pack`. `pnpm pack` is pnpm's own command and packs the whole repository.

## Pin it in your project

1. Copy the file into your project, for example into `vendor/`.

2. Add it to your `package.json`, with the engine at the exact version the package depends on.

   ```json
   {
     "dependencies": {
       "pagemark": "file:vendor/pagemark-0.3.1.tgz",
       "@hyzyla/pdfium": "3.0.0"
     }
   }
   ```

3. Install. Your lockfile records the file's hash, so a clean checkout installs the same bytes.

Commit the file with your project, so a build on another machine installs the same bytes and fetches nothing.

Each release also carries its file. To pin a release by its address instead of copying the file, use the address
in place of `file:vendor/…`:

```json
"pagemark": "https://github.com/glwbr/pagemark/releases/download/v0.3.1/pagemark-0.3.1.tgz"
```

That works for as long as the repository can be read without signing in.

## Import what you need

The package has a path for each part.

```ts
import { compareParagraphs, findQuote } from "pagemark/core";
import { openDocument, serverSource } from "pagemark/document";
import { browserSource } from "pagemark/browser";
import { createViewer } from "pagemark/viewer";
import { linkViewers, quoteSearch } from "pagemark/behaviours";
import { PagemarkViewer, useDocument } from "pagemark/react";
import "pagemark/viewer.css";
```

| Path | For |
|---|---|
| `pagemark/core` | The reading format, and finding, locating and comparing |
| `pagemark/viewer` and `pagemark/viewer.css` | The viewer, with no framework |
| `pagemark/behaviours` | Search, hover, selection, comparison and the rest, with no framework |
| `pagemark/react` | The React component and hooks. React is needed only if you import this. |
| `pagemark/document` | The open document, and the sources that need no engine: a server, a split and a handover |
| `pagemark/browser` | The source that opens a PDF in the reader's own browser |
| `pagemark/reader`, `pagemark/engine` | What `pagemark/browser` is built on |

## Serve the engine's file

Only `pagemark/browser` needs this. The engine is a WebAssembly file, `pdfium.wasm`, in `@hyzyla/pdfium`. Your
bundler has to copy it to your output and give you its address. With Vite:

```ts
import wasmUrl from "@hyzyla/pdfium/pdfium.wasm?url";
```

The worker fetches it as plain bytes, so any static file server will do. Follow
[Read a PDF in the browser](read-in-the-browser.md) to use it.

## Move to a newer version

Build the package again, replace the file in your project, and change the file name in `package.json`. Read the
release's notes for anything that changed shape.

## Related

- [Show a document](show-a-document.md) is the next step for most projects.
- Return to the [documentation map](../../README.md#documentation).
