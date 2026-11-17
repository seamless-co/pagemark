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

2. Add it to your `package.json`.

   ```json
   {
     "dependencies": {
       "pagemark": "file:vendor/pagemark-0.4.0.tgz"
     }
   }
   ```

3. Install. Your lockfile records the file's hash, so a clean checkout installs the same bytes.

Commit the file with your project, so a build on another machine installs the same bytes and fetches nothing.

Each release also carries its file. To pin a release by its address instead of copying the file, use the address
in place of `file:vendor/…`:

```json
"pagemark": "https://github.com/glwbr/pagemark/releases/download/v0.4.0/pagemark-0.4.0.tgz"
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

Only `pagemark/browser` needs this. The engine is a WebAssembly file, `pdfium.wasm`, that installs with the package.
A bundler that follows `new URL(…, import.meta.url)`, as Vite and webpack 5 do, copies it to your output beside the
engine, and the engine finds it there. You write nothing.

Pass the file's address as `wasmUrl` when your bundler does not copy it, as esbuild does not, or to serve the file
from somewhere else. Take the file from the `@hyzyla/pdfium` package, at the exact version this package depends on,
since the engine runs only the file built with it.

```ts
browserSource(file, { wasmUrl: "/engine/pdfium.wasm" });
```

A server that gives `.wasm` files the type `application/wasm`, as most do, lets the browser compile the engine while
it downloads. Under another type, the engine still loads, more slowly, and the browser logs an error. Follow
[Read a PDF in the browser](read-in-the-browser.md) to use it.

## Move to a newer version

Build the package again, replace the file in your project, and change the file name in `package.json`. Read the
release's notes for anything that changed shape.

## Related

- [Show a document](show-a-document.md) is the next step for most projects.
- Return to the [documentation map](../../README.md#documentation).
