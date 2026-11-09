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

2. Make a source for the document. A source gives the words, the page images and the tiles. This one asks a
   pagemark server.

   ```tsx
   import { serverSource } from "pagemark/document";
   import { PagemarkViewer, useReading, useSource } from "pagemark/react";

   const source = useSource(id, () => serverSource(`/api/documents/${id}`));
   const { reading, sizes, loadRest } = useReading(source);
   ```

   `useSource` closes the source when `id` changes or the component goes.

3. Render the viewer from the source.

   ```tsx
   if (!source) return null;
   return <PagemarkViewer className="viewer" pages={sizes} imageUrl={source.pageImage} tileUrl={source.tile} releaseImage={source.release} onIdle={loadRest} />;
   ```

4. Give the viewer's element a height. The viewer fills the element it is given and scrolls inside it.

   ```css
   .viewer {
     height: 100vh;
   }
   ```

The pages appear as soon as the outline arrives, before any word does. `onIdle={loadRest}` fetches the words past
the first ten pages once the pages on screen are sharp.

> `pages`, `imageUrl` and `tileUrl` must keep their identity between renders. A new one builds the viewer again.
> A source from `useSource` and the `sizes` from `useReading` do. Keep a function of your own in `useCallback`.

## Keep the page sharp when zoomed far in

Give the viewer `tileUrl` as well. It then fetches only the part of the page on screen at the sharpness the zoom
needs.

```tsx
const tileUrl = useCallback(
  (page: number, scale: number, box: Box) =>
    `/api/documents/${id}/pages/${page}/image?scale=${scale}&x=${box.x}&y=${box.y}&width=${box.width}&height=${box.height}`,
  [id],
);

<PagemarkViewer pages={sizes} imageUrl={imageUrl} tileUrl={tileUrl} />;
```

[How pages are drawn](../explanation/how-pages-are-drawn.md#tiles-for-zooming-far-in) explains what the viewer asks
for.

## Put marks on the pages

A mark is an id, a page and one or more boxes in page units. `tone` names its look.

```tsx
const pages = reading?.pages ?? [];
const search = useQuoteSearch(pages, quote);

<PagemarkViewer pages={sizes} imageUrl={imageUrl} marks={search.marks} focusedMarkId={search.focusedMarkId} />;
```

- `marks` is the default layer. `layers` takes further named layers, each replaced on its own, so a hover mark can
  change without redrawing the rest.
- `focusedMarkId` draws a mark in the focus colour and scrolls it into view. Pass a list of ids to focus several
  marks at once. The first is the one brought into view.
- To style a tone, set its CSS variable or its class. Refer to [Viewer](../reference/viewer.md#marks-and-styles).

## Let readers select and copy text

Hand the viewer the reading's words as lines of text.

```tsx
import { useSelectableText } from "pagemark/react";

const text = useSelectableText(reading?.pages ?? []);

<PagemarkViewer pages={sizes} imageUrl={imageUrl} text={text} />;
```

A reader now drags across words to select them and copies with the keyboard or the menu. This works on a scanned page
too, when its reading came from OCR. Leave `text` out while a tool of your own drags over words, such as a box, because
a drag that starts on a word belongs to the browser.

## Make the PDF's links work

Hand the viewer the links the reading carries.

```tsx
import { usePageLinks } from "pagemark/react";

const links = usePageLinks(reading?.pages ?? []);

<PagemarkViewer pages={sizes} imageUrl={imageUrl} links={links} />;
```

A link to an address opens it in a new tab, and a link to another page goes there. Only web, mail and telephone
addresses become links. [Reading](../reference/reading.md#pagelink) explains why.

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
| `onPress` | The point, and the ids of the marks under it | Open a mark |
| `onPointerMarks` | The ids of the marks under the pointer | Show a note beside a mark |
| `onDrag` | The start and current point of a drag | Select words, or read a box |
| `onZoom`, `onPageInView` | The zoom, or the page in view | Update a toolbar |

To zoom or scroll from your own controls, keep the viewer from `onViewer` and call `zoomIn()`, `zoomOut()`,
`fitWidth()` or `goToPage(page)`.

## Choose who draws the pages

To let the reader's browser draw the pages, make a browser source. To start with the server and switch once the
browser's engine has loaded, hand both to a handover.

```tsx
import { browserSource } from "pagemark/browser";
import { handoverSource, serverSource } from "pagemark/document";

const url = `/api/documents/${id}`;
const source = useSource(id, () =>
  handoverSource(
    serverSource(url),
    browserSource(async () => (await fetch(`${url}/file`)).blob(), { wasmUrl }),
  ),
);
const { sizes, loadRest } = useReading(source);
const onIdle = useCallback(() => {
  loadRest();
  source?.start();
}, [loadRest, source]);

{source ? <PagemarkViewer pages={sizes} imageUrl={source.pageImage} tileUrl={source.tile} releaseImage={source.release} onIdle={onIdle} /> : null}
```

The engine loads only after `start` is called, so it never competes with the first page. The words always come from
the server, which has read the scans. [Sources](../reference/sources.md) lists every source, and
[How pages are drawn](../explanation/how-pages-are-drawn.md#who-draws) compares them.

## Without React

`createViewer` takes an element and the same options. The behaviours are plain functions.

```ts
import { quoteSearch } from "pagemark/behaviours";
import { createViewer } from "pagemark/viewer";
import "pagemark/viewer.css";

const viewer = createViewer(element, { pages: sizes, imageUrl, tileUrl });
const search = quoteSearch(reading.pages, "hourly rate", 0);
viewer.setMarks(search.marks);
viewer.focusMark(search.focusedMarkId, { reveal: true });

viewer.destroy();
```

Call `destroy()` when the element goes away.

## Check that it works

- The pages appear before their words arrive, and each turns sharp shortly after it comes into view.
- A mark sits on its words at every zoom.
- With `tileUrl`, the page stays sharp when you zoom all the way in.

## Related

- [Locate text](locate-text.md) adds search, selection, a dragged box and hidden words.
- [Viewer](../reference/viewer.md) lists every option and call.
- Return to the [documentation map](../../README.md#documentation).
