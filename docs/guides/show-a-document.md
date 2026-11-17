# Show a document

This guide puts a viewer on a page of your own: the pages of a document, marks over them, and your own elements kept
at a place. It uses React first and shows the same thing with no framework at the end.

## Before you start

- A document your code can reach. Either a pagemark server has read it, as in [Get started](../get-started.md), or
  your page opens the file itself, as in [Read a PDF in the browser](read-in-the-browser.md).
- The package in your project. Follow [Install the package](install-the-package.md). Inside this repository, the same
  parts are named `pagemark-react`, `pagemark-viewer` and so on.

## Show the pages

1. Import the viewer's styles once.

   ```ts
   import "pagemark/viewer.css";
   ```

   If your application keeps its styles in cascade layers, as Tailwind 4 does, read
   [a rule of your own over the stylesheet's](../reference/viewer.md#a-rule-of-your-own-over-the-stylesheets)
   before you override anything in it.

2. Open the document from a source. This source asks a pagemark server.

   ```tsx
   import { serverSource } from "pagemark/document";
   import { PagemarkViewer, useDocument } from "pagemark/react";

   const document = useDocument(id, () => serverSource(`/api/documents/${id}`));
   ```

   `useDocument` closes the document, and its source, when `id` changes or the component goes.

3. Render the viewer.

   ```tsx
   return <PagemarkViewer className="viewer" document={document} />;
   ```

4. Give the viewer's element a height. The viewer fills the element it is given and scrolls inside it.

   ```css
   .viewer {
     height: 100vh;
   }
   ```

The pages appear as soon as the outline arrives, before any word does. The words past the first ten pages are
fetched for the pages around the one the reader is at, as they read. The document brings everything the viewer
needs, so there is nothing to keep in `useMemo`.

## Show pages from addresses of your own

Without a document, give the viewer the pages' sizes and a function that returns the address of a page image. Give
it `tileUrl` as well to keep the page sharp when zoomed far in.

```tsx
const imageUrl = useCallback((page: number, scale: number) => `/pages/${page}.webp?scale=${scale}`, []);

<PagemarkViewer pages={sizes} imageUrl={imageUrl} tileUrl={tileUrl} />;
```

`pages`, `imageUrl` and `tileUrl` must keep their identity between renders. A new one builds the viewer again.
[How pages are drawn](../explanation/how-pages-are-drawn.md#tiles-for-zooming-far-in) explains what the viewer asks
for.

## Put marks on the pages

A mark is an id, a page and one or more boxes in page units. `tone` names its look.

```tsx
const search = useSearch(document, quote);

<PagemarkViewer document={document} marks={search.marks} focusedMarkId={search.focusedMarkIds} />;
```

- `marks` is the default layer. `layers` takes further named layers, each replaced on its own, so a hover mark can
  change without redrawing the rest.
- `focusedMarkId` draws a mark in the focus colour and scrolls it into view. Pass a list of ids to focus several
  marks at once. The first is the one brought into view.
- To style a tone, set its CSS variable or its class. Refer to [Viewer](../reference/viewer.md#marks-and-styles).

## Text and links

A document brings the text a reader selects and the PDF's own links. A reader drags across words to select them and
copies with the keyboard or the menu. This works on a scanned page too, when its reading came from OCR. A link to an
address opens in a new tab, and a link to another page goes there.

Turn the text off while a tool of your own drags over words, such as a box, because a drag that starts on a word
belongs to the browser.

```tsx
<PagemarkViewer document={document} text={isDraggingBoxes ? null : undefined} />;
```

Only web, mail and telephone addresses become links. [Reading](../reference/reading.md#pagelink) explains why.

## Keep your own element at a place

An attachment is an element of yours that the viewer keeps at a place through zoom and scroll: a note, a pin, a
button.

```tsx
const [viewer, setViewer] = useState<Viewer | null>(null);

<PagemarkViewer pages={sizes} imageUrl={imageUrl} onViewer={setViewer} />
<PagemarkAttachment viewer={viewer} page={0} box={box} placement="above">
  <div className="note">Check this figure</div>
</PagemarkAttachment>
```

`placement` is `over`, which covers the box and scales with the page, or `above`, `below`, `left` or `right`, which
sit beside the box at the element's own size. An attachment beside a place flips to the other side when its own
side would leave the pane.

## React to the reader

The viewer reports what the reader does in page units, so your code never converts from the screen.

| Prop | Called with | Use it to |
|---|---|---|
| `onPointer` | The point under the pointer, or `null` | Show the line under the pointer |
| `onPress` | The point, and the marks under it | Open what a mark stands for |
| `onPointerMarks` | The marks under the pointer | Show a note beside a mark |
| `onDrag` | The start and current point of a drag | Select words, or read a box |
| `onZoom`, `onPageInView` | The zoom, or the page in view | Update a toolbar |
| `onView` | How the pages moved: `{ zoom, x, y, byReader }` | Place drawings of your own with `toScreen` |
| `onIdle` | Nothing | Start your own downloads once the pages on screen are sharp |
| `onFailures` | Every page that could not be drawn | Show a message and a retry over those pages |

## Add a bar of your own

The viewer has no bar. It has the commands a bar needs, and `useViewerControls` hands them to your component
together with what the bar shows. Keep the viewer from `onViewer` and give it to the bar.

```tsx
import { PagemarkViewer, useViewerControls } from "pagemark/react";
import type { Viewer } from "pagemark/viewer";

function Bar({ viewer }: { viewer: Viewer | null }) {
  const { zoom, fit, page, pageCount, zoomIn, zoomOut, fitWidth, fitPage, rotateRight } = useViewerControls(viewer);
  return (
    <div className="bar">
      Page {page + 1} of {pageCount}
      <button onClick={zoomOut}>−</button>
      {Math.round(zoom * 100)}%
      <button onClick={zoomIn}>+</button>
      <button onClick={fitWidth} aria-pressed={fit === "width"}>Fit width</button>
      <button onClick={fitPage} aria-pressed={fit === "page"}>Fit page</button>
      <button onClick={rotateRight}>Turn right</button>
    </div>
  );
}

const [viewer, setViewer] = useState<Viewer | null>(null);

<PagemarkViewer document={document} onViewer={setViewer} />
<Bar viewer={viewer} />
```

The bar can sit anywhere on the screen, and more than one component can use the hook on the same viewer. A list of
pages uses `page` and `goToPage(page)` from it.
[Viewer controls](../reference/behaviours-and-hooks.md#viewer-controls) lists everything it returns.

## Choose who draws the pages

To let the reader's browser draw the pages, open the document from a browser source. To start with the server and
switch once the browser's engine has loaded, hand both to a handover.

```tsx
import { browserSource } from "pagemark/browser";
import { handoverSource, serverSource } from "pagemark/document";

const url = `/api/documents/${id}`;
const document = useDocument(id, () =>
  handoverSource(
    serverSource(url),
    browserSource(async () => (await fetch(`${url}/file`)).blob(), { wasmUrl }),
  ),
);
```

The engine loads only once the pages on screen are sharp, so it never competes with the first page. The words always
come from the server, which has read the scans. [Sources](../reference/sources.md) lists every source, and
[How pages are drawn](../explanation/how-pages-are-drawn.md#who-draws) compares them.

## Without React

Open the document, wait for its pages' sizes, and build the viewer from it. Listen to what the reader does with
`viewer.on`.

```ts
import { documentViewerOptions, markIds, markOfKind, matchMarks, textLines, viewerLinks } from "pagemark/behaviours";
import { openDocument, serverSource } from "pagemark/document";
import { createViewer } from "pagemark/viewer";
import "pagemark/viewer.css";

const document = openDocument(serverSource(`/api/documents/${id}`));
await document.opened;
const viewer = createViewer(element, documentViewerOptions(document));
viewer.on("idle", document.whenIdle);
viewer.on("pageInView", document.near);
document.subscribe(() => {
  viewer.setText(textLines(document.pages));
  viewer.setLinks(viewerLinks(document.pages));
});

const marks = matchMarks(await document.find("hourly rate"), "match");
viewer.setMarks(marks);
viewer.focusMark(markIds(marks, 0), { reveal: true });
viewer.on("press", (_point, pressed) => console.log(markOfKind(pressed, "match")?.of.match));
viewer.on("zoom", (zoom) => console.log(`${Math.round(zoom * 100)}%`));

viewer.destroy();
document.close();
```

`viewer.on("pageInView", document.near)` lets the document fetch the words around the page the reader is at, so
the text they select is there when they arrive. Call `destroy()` and `close()` when the element goes away. `destroy()` stops every listener.

## Check that it works

- The pages appear before their words arrive, and each turns sharp shortly after it comes into view.
- A mark sits on its words at every zoom.
- With `tileUrl`, the page stays sharp when you zoom all the way in.

## Related

- [Locate text](locate-text.md) adds search, selection, a dragged box and hidden words.
- [Use the parts in a viewer frame of your own](use-your-own-frame.md) keeps your own frame and lays pagemark over
  its pages.
- [Viewer](../reference/viewer.md) lists every option and call.
- Return to the [documentation map](../../README.md#documentation).
