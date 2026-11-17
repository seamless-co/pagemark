# Use the parts in a viewer frame of your own

This guide lays pagemark's page images, selectable text, links and marks over pages that your own application lays
out, zooms and scrolls. Use it when you already have a viewer frame, with its own bar and its own zoom, and want what
pagemark draws over a page. To use pagemark's whole viewer, follow [Show a document](show-a-document.md).

## Before you start

- You have an open document. [Show a document](show-a-document.md#show-the-pages) opens one.
- Your frame has one element that scrolls, the pane, and inside it one element for each page.
- You import `pagemark/viewer.css` once. It styles what the parts add and nothing of your frame.

## Size each page element

Give each page element the page's width and height times your zoom. `document.sizes` has every page's size in page
units, as soon as `document.opened` resolves.

```ts
function layOut(zoom: number) {
  document.sizes.forEach((size, index) => {
    nodes[index].style.width = `${size.width * zoom}px`;
    nodes[index].style.height = `${size.height * zoom}px`;
  });
}
```

The element's box has to be the page: no border, no padding, and no CSS transform on it or around it. Every page has
the same zoom.

## Make a view over your elements

```ts
import { viewOver } from "pagemark/viewer";

const view = viewOver(
  pane,
  document.sizes.map((size, index) => ({ node: nodes[index], size })),
);
```

A view tells the parts where the pages are. You do not tell it when you zoom or scroll, because it watches the
elements you gave it. To zoom, call your own `layOut` and nothing else.

If your frame goes to a page its own way, pass `{ goToPage: (page) => … }` as the third argument. A link to a page
then calls it. Left out, the view scrolls your pane to the page.

## Attach the parts you want

Each part is made over the view and works without the others. Leave out the ones your frame already does.

```ts
import { textLines, viewerLinks } from "pagemark/behaviours";
import { createLinks, createMarks, createPictures, createText } from "pagemark/viewer";

const pictures = createPictures(view, {
  imageUrl: document.pageImage,
  tileUrl: document.tile,
  releaseImage: document.release,
  onIdle: document.whenIdle,
});
const text = createText(view);
const links = createLinks(view);
const marks = createMarks(view);

const showWords = () => {
  text.setText(textLines(document.pages));
  links.setLinks(viewerLinks(document.pages));
};
document.subscribe(showWords);
showWords();
```

Tell the document which page your frame shows at the middle of its pane, with `document.near(page)`, each time it
changes. The document then fetches the words around it, which the text and the links need.

The pages now show their images, sharp at any zoom, and a reader can select and copy their text and follow their
links.

## Mark what a behaviour finds

A behaviour gives marks, and the marks part draws them. This works with no framework:

```ts
import { Search } from "pagemark/behaviours";

const search = new Search(document);
search.subscribe(() => {
  const found = search.get();
  marks.setLayer("marks", found.marks);
  marks.focusMark(found.focusedMarkIds, { reveal: true });
});
search.set("hourly rate");
```

In React, take the marks from `useSearch` and hand them to `marks.setLayer` in an effect.

A reader can step through these marks with the keyboard. To hear of one pressed with Enter, make the part with
`createMarks(view, { onPress })`. [Viewer](../reference/viewer.md#marks-and-the-keyboard) lists the keys.

## Report what the pointer does

The pointer part reports a hover, a press and a drag in page units. Give it the marks part's `marksAt`, so a press
says which marks are under it.

```ts
import { LineHover } from "pagemark/behaviours";
import { createPointer } from "pagemark/viewer";

const hover = new LineHover(document);
hover.subscribe(() => marks.setLayer("hover", hover.get().marks));

const pointer = createPointer(view, {
  marksAt: marks.marksAt,
  onPointer: hover.onPointer,
  onPress: (point, pressed) => console.log(point, pressed),
});
```

## Hold an element of your own at a place

```ts
import { createAttachments } from "pagemark/viewer";

const attachments = createAttachments(view);
const held = attachments.attach(label, { page: 0, box }, { placement: "above" });
```

The element keeps its place through every scroll and zoom. `held.move(place)` moves it, and `held.remove()` takes it
away.

## Let go

When the document or the frame goes, call `destroy()` on each part and then on the view. Each removes what it added
to your elements.

## See it working

`apps/demo/src/frame.ts` is a whole frame built this way, with a bar of its own. Start pagemark with `pnpm dev` and
open `http://localhost:5183/frame.html`.

## Related

- [Viewer](../reference/viewer.md#parts) lists every part, what a view has, and what `viewOver` requires of your
  elements.
- [Architecture](../explanation/architecture.md#the-viewers-parts) explains why the parts know a view and nothing
  else.
- Return to the [documentation map](../../README.md#documentation).
