# Install the package

This guide puts pagemark's browser side into another project. The package is on npm as `@seamless-co/pagemark`,
under the MIT licence.

The package holds the parts that run in a browser, and one path for Node.js: the engine apart from its caller. The
server and OCR are not in it. Refer to [Limitations](../reference/limitations.md#packaging) for what that leaves
out.

## Install it

Install it under the name `pagemark`, which every import in this documentation uses.

```sh
npm install pagemark@npm:@seamless-co/pagemark
```

With pnpm, run `pnpm add pagemark@npm:@seamless-co/pagemark`. Your `package.json` then names the package behind the
name:

```json
{
  "dependencies": {
    "pagemark": "npm:@seamless-co/pagemark@^0.7.0"
  }
}
```

To import it by its own name instead, install `@seamless-co/pagemark` and write `@seamless-co/pagemark/react` where
this documentation writes `pagemark/react`.

If your project pinned a file of the package before, move it with the command above rather than by editing
`package.json`. After an edit, a bare `npm install` can keep the old file, because the lockfile still names it.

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
| `pagemark/engine/isolated` | In Node.js only: the engine in a thread of its own or, given a memory limit, in a process of its own |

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

Install the newest version under the same name, then read its notes on the
[releases page](https://github.com/seamless-co/pagemark/releases) for anything that changed shape.

```sh
npm install pagemark@npm:@seamless-co/pagemark@latest
```

## Use a build that is not released

To try code that no release holds yet, build the package from this repository's root.

```sh
pnpm build:package
```

This writes `dist/seamless-co-pagemark-<version>.tgz`. To prove the file stands alone, run `pnpm check:package`. It
installs the file in a fresh project elsewhere, type-checks and builds that project, and runs it in a browser.

> Use `pnpm build:package`, not `pnpm pack`. `pnpm pack` is pnpm's own command and packs the whole repository.

Copy the file into your project, for example into `vendor/`, and name it in place of the version:

```json
"pagemark": "file:vendor/seamless-co-pagemark-0.7.0.tgz"
```

Commit the file with your project, so a build on another machine installs the same bytes.

## Related

- [Show a document](show-a-document.md) is the next step for most projects.
- Return to the [documentation map](../../README.md#documentation).
