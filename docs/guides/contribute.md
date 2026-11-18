# Contribute

This guide is for changing pagemark itself: how to run its checks, what each check proves, and the conventions a
change follows.

## Set up

```sh
mise install     # Node.js and pnpm at the versions in mise.toml
pnpm install
pnpm fixtures    # the made-up documents, in fixtures/out
```

## Run the checks

| Command | Proves | Needs |
|---|---|---|
| `pnpm typecheck` | The types hold across every package | Nothing |
| `pnpm test` | The layers, the core, the reader, the engine, the behaviours and the server behave as their tests say | Nothing |
| `pnpm check:browser` | A reader sees the right thing: marks on their words, sharp pages, a working comparison | `pnpm dev` running |
| `pnpm check:package` | The package installs and runs in a project elsewhere | Nothing |

Run all four before you commit a change that touches code. The unit tests run with Vitest, and the browser checks
with Playwright's test runner.

While you work, `pnpm vitest` runs the unit tests again each time a file they cover changes. To run only some browser
checks, pass words from their names:

```sh
pnpm check:browser -g "zoomed"
```

`pnpm check:browser` runs the checks in Chromium. Each browser is a project, so name the ones you want:

```sh
pnpm exec playwright test --project=firefox --project=webkit
```

Firefox and WebKit are Playwright's own builds. `pnpm check:safari` runs the checks in the Safari installed on a Mac,
through Safari's own driver, one at a time, in a window that must stay in view. Allow that once: run
`sudo safaridriver --enable`. Then, in Safari, turn on Settings > Advanced > Show features for web developers, and
Develop > Allow Remote Automation.

A check that needs what a browser cannot give, such as touches outside Chromium, is told as skipped, with the reason.
A check of a known limit of one browser is marked as failing there, and Playwright says so the day it passes. A
failed check leaves a trace in `test-results`; open it with `pnpm exec playwright show-trace <its trace.zip>`.

## Write a test first

Write the test, watch it fail, then make it pass. Afterwards, break the code on purpose and check that the test
catches it. A test that still passes against broken code proves nothing.

Put a test where the code runs:

- Logic in the core or a behaviour: a unit test beside the package, with a page laid out in the test.
- Reading and HTTP: a test in `packages/server/test` against the made-up files.
- Anything a reader sees: a check in the `e2e/*.spec.ts` file for that part of the demo, which drives the demo in a
  browser.
- What the demo cannot show, as a viewer made in a pane that is not laid out yet, or a picture that cannot be had:
  a check that builds the parts by hand on a blank page, with `openBlank` and `openBare` from `e2e/support/bare.ts`.

### Write a browser check

A check imports `test` from `e2e/support/test.ts`, never from Playwright itself. That `test` gives the check its page
in any browser, Safari included, skips what a browser cannot do, and fails the check if the page reports an error.

Take what checks share from `e2e/support` before you write it again:

| Module | Holds |
|---|---|
| `server.ts` | Where the demo and the server are, a made-up file's id by its name, and its reading |
| `demo.ts` | Opening a file in the demo, in its page with no server, or beside an earlier version; its panels, its count of matches, and a mark checked against its words |
| `layout.ts` | The viewer's own room and gaps, and the names of a page and a word |
| `geometry.ts` | Boxes on screen, read once they come to rest or held to another box edge by edge, the seen part of a pane and how far it has scrolled, and where a place on a page lies, upright or turned |
| `input.ts` | A drag, as a reader makes it |
| `text.ts` | The selection, a copy, and text with its spaces squashed |
| `bare.ts` | A blank page at the demo's address, and a viewer built on it by hand |
| `wait.ts` | A value read again until it holds, in place of a fixed wait |

A helper that only one file uses stays in that file. Once a second file needs it, move it to `e2e/support`.

Tag a check that selects text by dragging with `DRAGS_TO_SELECT`, since Safari's driver cannot. For a known limit
of one browser, call `test.fail` with the browser and the reason, in a check that holds that limit alone.

## Use the made-up files

`pnpm fixtures` writes these to `fixtures/out`. They are the same on every run, so a file's id never changes.
Never add a real document.

| File | What it is for |
|---|---|
| `invoice-digital.pdf`, `agreement-digital.pdf` | Digital pages, with a table, a diagonal stamp and a page stored turned |
| `agreement-long.pdf` | 120 pages, for timing and for pages far from view |
| `invoice-garbled.pdf` | A text layer whose font map prints symbols for some letters |
| `agreement-scan.pdf` | Page images with no text layer |
| `agreement-scan-layer.pdf` | The same page images with an earlier OCR's words written over them, two of them misread |
| `invoice-photo.jpg` | A tilted, blurred photograph of a page |
| `resume-before.pdf`, `resume-after.pdf` | Two versions of a short resume |
| `resume-hidden.pdf` | A resume with words hidden six ways, and a pale grey line that can be read |
| `profile-before.pdf`, `profile-after.pdf` | Two versions of a resume laid out the ways that make paragraphs hard to tell apart |
| `report-page-breaks.pdf`, `letter-page-breaks.pdf` | Sentences that run over page breaks, with and without a heading and a page number between |
| `newsletter-two-columns.pdf` | Two columns of text |
| `brochure-two-shapes.pdf` | Wide and tall pages in turn, for pages that stand two to a row |

To add one, write it in `packages/server/scripts/fixtures.ts` with made-up names and wording.

## Look at what the code sees

| Command | Shows |
|---|---|
| `node packages/server/scripts/overlay.ts <file> <page> "<quote>" out.png` | A page with every word, line and match boxed |
| `node scripts/zoom.ts <name> [mode] [folder]` | Sharpness, images held and memory while zooming all the way in |
| `node scripts/measure.ts open <name>` and `use <name>` | Time, bytes, memory and main-thread work in a browser |
| `node scripts/memory.ts <id>` | Memory after scrolling through a document |
| `node packages/server/scripts/stall.ts` | What running the engine in its own thread costs |
| `node packages/server/scripts/corpus.ts <folder>` | Counts over a folder of real files. It prints counts only, never a name or a word. |

Run `overlay.ts` from `packages/server`. The browser scripts need `pnpm dev` running, and `measure.ts` needs a built
demo. Refer to [Performance](../reference/performance.md#measure-it-yourself) for how to run them.

## Follow the conventions

- **Layers.** A package imports only what `test/layers.test.ts` allows. Refer to
  [Architecture](../explanation/architecture.md#the-rules).
- **Comments.** A comment says why, never what. It starts with a tag: `NOTE:`, `CONSTRAINT:`, `TRADEOFF:`,
  `WARNING:`, `INVARIANT:`, `TODO:`, `FIXME:` or `HACK:`.
- **Commits.** One logical change in each, named `<type>(<scope>): <subject>`, with tests passing.
- **Words.** Use the terms in the [glossary](../GLOSSARY.md), in code and in prose.

## Publish a release

A release is a version on npm and a release on GitHub with its notes.

1. Set the version in the root `package.json` and in the examples of
   [Install the package](install-the-package.md), and commit them as `chore: release <version>`.
2. Run the four checks.
3. Build the package with `pnpm build:package`.
4. Sign in with `npm login`, as an owner of the `seamless-co` organisation on npm, and publish the file. npm asks
   for your security key.

   ```sh
   npm publish dist/seamless-co-pagemark-<version>.tgz
   ```

5. Push, tag the commit `v<version>`, and make a GitHub release from the tag. Attach the file, and write the notes
   under **Added**, **Changed**, **Removed**, **Fixed** and **Known**.

## Change a diagram

The diagrams in `docs/assets` are drawn by `docs/assets/draw.py`. Every position is placed by hand.

1. Edit the diagram's function and run `python3 docs/assets/draw.py`. It warns about text that is likely to run past
   its box.
2. Render the diagrams in light and dark mode, and look at them:

   ```sh
   node scripts/render-diagrams.ts "$PWD/docs/assets" /tmp/diagrams
   ```

3. Check that no label sits on a line or a box, and that the `<desc>` still says what the diagram shows.

## Related

- [Extend pagemark](extend-pagemark.md) shows where a new feature attaches.
- Return to the [documentation map](../../README.md#documentation).
