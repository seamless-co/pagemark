# Architecture

![The layers of pagemark](architecture.svg)

The diagram is generated: edit `docs/architecture.py` and run it to rewrite `architecture.svg`.

## The rules

1. **Dependencies point down only.** A part may use what is below it in the diagram, never what is above or beside it.
2. **Core owns the format and the logic.** Nothing in core knows about PDFs, OCR, the network or the screen.
3. **Anything heavy, replaceable or opinionated sits behind a seam**, as its own package: PDF engine, OCR, converter,
   storage. The reader is handed an implementation; it never imports one.
4. **The viewer draws only pictures, marks and attachments.** Features such as compare or notes are behaviours built
   on top of it.
5. **A behaviour is written once without a framework.** A React hook, or any other binding, only wraps it.

## What is embedded and what is separate

| Concern | Decision | Why |
|---|---|---|
| Reading format, find, locate, compare | Embedded, in core | Small, pure, and the one thing every caller shares |
| PDF engine (PDFium) | Embedded as the default, behind the `OpenPdf` shape | The library is about PDFs, and one engine on both sides keeps boxes and pictures aligned |
| Trust check | Embedded, in the reader | It is the policy for when OCR runs, and does not depend on which OCR is used |
| OCR | Separate package behind `OcrEngine`; Tesseract is the default one an app wires in | Replaceable, sized in megabytes, and a caller may already have its own |
| Converter (Word and others to PDF) | Separate package behind a `Converter` shape; none ships by default | It needs a system install, differs from the original where fonts differ, and callers often have one already |
| Storage | Separate behind a `Store` shape; a local folder is the default | Every deployment keeps files somewhere different |

## What is tangled today

Two files do too much, and both work:

- **`packages/viewer/src/viewer.ts`** holds zoom, picture loading, marks, attachments and pointer handling in one
  function. It splits into four parts that `createViewer` composes:

  | Part | Owns | Others may ask it |
  |---|---|---|
  | Viewport | page layout, zoom, fit, scroll position | where a place is on screen, which page a point is on, bring a place into view |
  | Pictures | which picture each page shows, small then sharp, unloading | nothing; it listens to the viewport |
  | Layers | marks by named layer, attachments over or beside a place | which marks are under a point |
  | Pointer | hover, press and drag, reported in page units | nothing; it uses the viewport and layers |

- **`apps/demo/src/app.tsx`** holds every behaviour as ad hoc state. Each becomes a framework-free behaviour in a
  package of its own, with a React hook that only wraps it:

  | Behaviour | Takes | Gives | React hook |
  |---|---|---|---|
  | Words on demand | a document's address | the outline at once, then words page by page | `useReading` |
  | Picture source | a document and a mode | `imageUrl` and `releaseImage` for server, browser or both | `usePageSource` |
  | Search and step | a reading and a quote | matches, the one in focus, next and previous, marks | `useQuoteSearch` |
  | Hover a line | viewer and reading | the line under the pointer and its mark | `useHoverLine` |
  | Select and copy | viewer and reading | the selected words, their mark, copy | `useSelection` |
  | Read a box | viewer and reading | the box, the words inside it, their marks | `useRegion` |
  | Compare | two readings | the changes and each side's marks | `useComparison` |

  Notes and pins need no behaviour: they are attachments a caller renders itself.

## Where a new feature attaches

| Feature | Attaches to |
|---|---|
| Word files as input | A converter package, and the reader's first step |
| Another OCR, or more languages | An OCR package; nothing else changes |
| A page picture with marks drawn in, for agents | Delivery, using core to find the marks and the engine to draw |
| Masking sensitive regions | A step in the reader that runs before any picture is drawn or stored |
| Drawing only the part on screen at deep zoom | The Pictures part and the picture source |
| Touch gestures | The Pointer part |
| Rotate, fit to page | The Viewport part |
| Writing marks into the PDF itself | A composer package beside the reader, using the engine |
| A bucket instead of a folder | A storage package |
