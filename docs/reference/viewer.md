# Viewer

The viewer's options, the calls it offers, its marks and its styles, and the parts it is made of. `createViewer`,
the parts and `viewOver` are exported from `pagemark/viewer`, and `PagemarkViewer` and `PagemarkAttachment` from
`pagemark/react`. To build a screen with the viewer, follow [Show a document](../guides/show-a-document.md). To lay
the parts over a frame of your own, follow [Use the parts in a viewer frame of your own](../guides/use-your-own-frame.md).

## `createViewer(element, options)`

Builds a viewer inside `element` and returns a `Viewer`. The viewer fills the element, so give the element a height.

### Options

| Option | Type | Meaning |
|---|---|---|
| `pages` | `ViewerPage[]` | Required. Each page's `width` and `height` in page units, and optionally `sharpest`. |
| `imageUrl` | `(page, scale, signal) => string \| Promise<string>` | Required. The address of a page image drawn at `scale` pixels for each page unit. |
| `tileUrl` | `(page, scale, box, signal) => string \| Promise<string>` | The address of one box of a page, drawn at exactly `scale`. With it, the page stays sharp at any zoom. |
| `releaseImage` | `(url) => void` | Called when the viewer stops using an address, so a source can free what it made. |
| `scales` | `number[]` | The scales whole pages are asked for at. Default `0.5, 1, 1.5, 2, 2.5, 3, 4, 6`. |
| `label` | string | Names the scrolling pane, which a keyboard reaches, for a screen reader. Left out, the pane has no name. |
| `fit` | `"width"` or `"page"` | What the zoom is held to as the viewer opens. Default `"width"`. `"page"` opens with the first page whole in the pane. |

`signal` aborts once the page or the tile is no longer wanted.

`ViewerPage.sharpest` is the most pixels for each page unit the page has to show. Set it to 1 for a picture file,
whose page units are its own pixels. Leave it out for a PDF.

### Events

`viewer.on(event, listener)` calls `listener` each time the viewer tells of an event. It returns the function that
stops it. You can ask at any time, and any number of listeners can ask for the same event.

```ts
const stop = viewer.on("press", (point, marks) => console.log(point, marks));
stop();
```

| Event | The listener is called with | When |
|---|---|---|
| `zoom` | `zoom`, screen pixels for each page unit | After each zoom |
| `pageInView` | `page` | When the page at the middle of the pane changes |
| `pointer` | `point`, or `null` | As the pointer moves over the pages with no button held, and once it leaves them |
| `pointerMarks` | `marks`, `point` | When the set of marks under the pointer changes |
| `press` | `point`, `marks` | On a press, by click or tap, that did not become a drag, with the marks under it |
| `drag` | `drag` | As a drag starts, moves and ends |
| `view` | `move` | After each zoom, scroll and resize |
| `idle` | Nothing | Each time every page on screen has become as sharp as it needs to be |
| `failures` | `pages` | Each time a page is left with no picture after its tries failed, or stops being so. `pages` is every such page. |
| `pagesNear` | `pages` | Each time the pages on screen and within a pane's height of it change, in page order. A document fetches their words. |

An event tells of a change. Read where the viewer starts from `viewer.zoom` and `viewer.pageInView`.

A `PagePoint` is `{ page, x, y }` in page units. A `ViewerDrag` is `{ phase, page, from, to }`, where `phase` is
`"start"`, `"move"` or `"end"` and `to` is held inside the page the drag started on. A `ViewMove` is
`{ zoom, x, y, byReader }`. `x` and `y` are how far the pages moved, in page units. `byReader` is false for a move
the viewer made itself, such as bringing a mark into view.

### Calls

| Call | Does |
|---|---|
| `zoom` | Reads the zoom: screen pixels for each page unit |
| `minZoom`, `maxZoom` | Read how far out and how far in the viewer zooms. A zoom asked past either stops there. |
| `pageInView` | Reads the page at the middle of the pane, from 0, or `-1` until the pane first has a size |
| `pageCount` | Reads how many pages there are |
| `failedPages` | Reads the pages left with no picture after their tries failed, from 0 |
| `retry(page)` | Tries a failed page again, or every failed page when `page` is left out |
| `pane` | The element that scrolls the pages and takes the keyboard, to name, describe or listen on |
| `fit` | Reads what the zoom is held to: `"width"`, `"page"`, or `null` after a zoom the reader chose |
| `rotation` | Reads how far every page is shown turned, clockwise: `0`, `90`, `180` or `270` |
| `spread` | Reads how many pages stand in a row: `"single"`, or `"double"` for two |
| `on(event, listener)` | Listens to one of the [events](#events). Returns the function that stops it. |
| `setMarks(marks)` | Replaces the marks of the default layer |
| `setLayer(layer, marks)` | Replaces the marks of one named layer. A mark set again with the boxes it had [keeps its elements](#marks-set-again). |
| `setText(text)` | Gives the pages text a reader can select. `text` is one list of lines for each page, or `null` for none. |
| `setLinks(links)` | Lays links over the pages |
| `focusMark(id, { reveal })` | Draws a mark in the focus colour. `id` is one id, a list of ids, or `null`. `reveal` scrolls the first into view. |
| `pointMark(id)` | Says which marks a reader is pointing at, by the pointer or from a list beside the pages. `id` is one id, a list of ids, or `null`. Nothing moves, and the focus stays where it is. |
| `revealRect(page, rect)` | Scrolls a box to the middle of the pane |
| `goToPage(page)` | Scrolls to a page. This and `revealRect` glide to a place within two panes. They move at once to a place further away, and for a reader whose system asks for less motion. Asked before the pane is laid out, or while it has no size, as in a dialog that is still opening, either is made at once when the pane has a size. |
| `attach(element, place, { placement, gap })` | Keeps your element at a place. Returns `{ move(place), remove() }`. |
| `toScreen(page, box)` | Where a place is on screen now, in the window's coordinates, or `null` |
| `toPage(clientX, clientY)` | The page point under a screen position, or `null` |
| `zoomIn()`, `zoomOut()` | Zoom by a step of 1.25 about the middle of the pane |
| `zoomTo(zoom, anchor)` | Zoom to a value, about a point in the pane or its middle |
| `fitWidth()` | Fit the widest page to the pane, and keep it fitted when the pane resizes |
| `fitPage()` | Fit a whole page in the pane, put the page in view in the middle of it, and keep it so when the pane resizes |
| `rotateRight()`, `rotateLeft()` | Show every page turned a quarter further, clockwise or back |
| `rotateTo(rotation)` | Show every page turned to `0`, `90`, `180` or `270` |
| `setSpread(spread)` | Stand the pages one to a row, `"single"`, or two, `"double"` |
| `moveBy(x, y)` | Move the pages under the pane by a distance in page units along the screen, at once |
| `destroy()` | Removes the viewer and frees what it holds |

The zoom runs from `minZoom`, 0.15, to `maxZoom`, 8 screen pixels for each page unit. A reader zooms with Ctrl or
Cmd and the wheel, or with two fingers on a touch screen.

While a reader is still zooming with the wheel or two fingers, the pages are stretched about the place the reader
holds, and laid out once, when the wheel has rested or the fingers lift. The `zoom` property, the `zoom` event and
`--pm-zoom` change then, once, however long the zoom took. The pages are shown throughout where they will be laid
out. A pane cannot scroll past the document's edges, and pages narrower than the pane stand in its middle, so there
the point under the hold moves as the reader zooms, and nothing jumps at the end. The page under the hold is shown
exactly. The others stand a little nearer or further until the pages are laid out, since the space between two
pages does not grow with the zoom.

A viewer starts fitted to the width, or to a whole page with `fit: "page"`. In React, `fit` is read only when the
viewer is built, so a later one does not undo the reader's zoom. A zoom of the reader's ends the fit, and so do
`zoomIn()`, `zoomOut()` and `zoomTo()`. `fit` changes only as the viewer zooms, so a listener to `zoom` hears of
every change of it. Every page has the same zoom, so in a document with pages of several sizes `fitPage()` fits the
largest.

A turn is for a scan fed in sideways. It changes how the pages are shown and nothing else: a place on a page is the
same place, so marks, text, links and attachments turn with their page, and every event still tells of page points.
What is at the middle of the pane stays there, and a zoom held to the pane is fitted again, since a turned page is
another shape. Like `fit`, `rotation` changes only as the viewer zooms. A viewer starts upright.

Two pages to a row stand as in an open book: the first page with the second, the third with the fourth, and a last
page alone on the left. The two of a pair meet at one line down the middle of the pane. A zoom held to the pane fits
the widest left page beside the widest right page, so no page of any row runs past the pane. `fitPage()` shows a
whole pair, and `pageInView` is the left page of the pair at the middle of the pane. Like `fit`, `spread` changes only as the viewer zooms. A viewer starts with one page to a row.

In React, [`useViewerControls`](behaviours-and-hooks.md#viewer-controls) gives a bar of your own these readings and
calls as one object.

### Moving the pages

A reader moves the pages by scrolling, with one finger on a touch screen, or with the mouse while holding Space, as
in most PDF readers. A drag on the words selects them, so Space is how a mouse moves the pages without scrolling.

| While the pointer is over the pane and the pane has the keyboard | What happens |
|---|---|
| Space is held | The cursor is an open hand, over the pages and over anything on them |
| Space is held and the reader drags | The pages follow the pointer. Nothing is selected, and the viewer tells no `press` and no `drag`. |
| Space is held and the reader presses a link or an element of yours | Nothing under the pointer hears the press |
| Space is tapped | The pane scrolls a screen on, or a screen back with Shift, as the browser's own Space does |

With the pointer away from the pane, Space scrolls as the browser's does, so a reader on the keyboard alone loses
nothing. While Space is held, the pane carries `data-hand`, which is `ready`, or `moving` while the pages follow
the pointer.

### A page that cannot be drawn

A page whose picture fails is tried again once. When it is still left with nothing to show, it is a failed page:
its element carries `data-failed`, `failedPages` holds it, and `failures` is told. `retry()` tries it again, and
the page stays failed meanwhile, so a retry that fails again tells nothing. It stops being failed once a picture
arrives, or once it goes far from view, and it is tried again when it comes back.

To show a message and a button over a failed page, follow `failures` and [attach](#attachments) your own element
over each page in the list. Call `retry()` from the button.

## Marks and styles

A `ViewerMark` is:

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Tells the mark from every other in the viewer, and names it for focus |
| `page` | number | The page it is on |
| `rects` | `Box[]` | Its boxes, in page units |
| `tone` | string, optional | Names its look |
| `label` | string, optional | What a screen reader says for it. A mark with one is reached with the keyboard. |
| `of` | anything, optional | What the mark stands for, of your own choosing |

The viewer keeps `of` with the mark and never reads it. The `press` and `pointerMarks` events hand back the marks as
you set them, so what a mark stands for is read from the mark, and an id is only an identity.
[Behaviours and hooks](behaviours-and-hooks.md#what-a-mark-stands-for) lists what the marks pagemark makes carry.

Each box of a mark is an element with the class `pm-mark`, and `pm-mark-<tone>` when it has a tone. It carries the
mark's id in `data-mark-id`. A mark in focus also has `pm-mark-focused`, and is drawn in the focus colour whatever
its tone. The tones of a comparison and of hidden words keep their own colour in focus and take the ring alone.

| Class | On | For |
|---|---|---|
| `pm-mark-first`, `pm-mark-last` | The first and the last box of a mark. A mark of one box has both. | A look that opens on one line and closes on another, such as corners rounded only at a mark's ends |
| `pm-mark-focused` | Every box of a mark in focus | The mark in hand, set with `focusMark` |
| `pm-mark-pointed` | Every box of a mark pointed at | The mark a reader points at, set with `pointMark`. It keeps its colour and takes a ring, and a mark in focus keeps the focus's ring. |

The viewer keeps the marks in focus and the marks pointed at by their ids, so a mark drawn later, or drawn anew,
says so when it is. To ring the mark under the pointer, call `pointMark` from the `pointerMarks` event with the mark
you choose among those it gives.

### Marks set again

`setMarks` and `setLayer` take the whole list each time. A mark of the same id whose page and boxes did not change
keeps its elements, and takes a new tone or label where they stand. A mark whose boxes moved is drawn anew, a mark
left out is removed, and the elements stand in the order of the list. So a transition on a mark's look carries
through a list that changed elsewhere, and a list set again costs only what changed.

### Marks and the keyboard

A mark with a `label` is a button: its first box has the role, and the label is its name. A mark without one is
drawn and passed over, as a mark that follows the pointer should be.

| Key | Does |
|---|---|
| Tab | Comes to one mark, however many there are, and leaves them with the next press |
| Arrow keys, Home, End | Step between the marks in reading order, and bring the one reached into view |
| Enter, Space | Press the mark. The viewer tells a `press` at the middle of the mark, as for a pointer. |

Tab comes to the mark the keyboard last reached, or to the mark in focus if `focusMark` was called since. Stepping
changes nothing else: which mark is in focus stays yours to set, from the `press`. A mark keeps the keyboard when
its layer is set again with a mark of the same id. The ring around the mark that holds the keyboard takes its
colour from `--pm-mark-keyboard-ring`.

The stylesheet gives these tones a look. Set the variable on the viewer's element, or any element above it, to
change one.

| Tone | Used for | Variable |
|---|---|---|
| none | A match | `--pm-mark` |
| `quote` | A quote from a list | `--pm-quote` |
| `added`, `removed`, `moved` | Changes in a comparison | `--pm-added`, `--pm-removed`, `--pm-moved` |
| `place` | A paragraph on the side of a comparison where no word differs | `--pm-place` |
| `selection` | Selected words | `--pm-selection` |
| `region` | A dragged box | `--pm-region`, `--pm-region-ring` |
| `hover` | The line under the pointer | `--pm-hover`, `--pm-hover-ring` |
| `hidden` | Words a reader cannot see | `--pm-hidden`, `--pm-hidden-ring`, `--pm-hidden-focused` |
| in focus | The mark in focus | `--pm-mark-focused`, `--pm-mark-focused-ring` |
| pointed at | The mark a reader points at | `--pm-mark-pointed-ring` |

`--pm-backdrop` is the colour behind the pages. A tone of your own needs only a rule for `.pm-mark-<tone>`.

### A rule of your own over the stylesheet's

The variables work from any stylesheet. A rule of your own that has to win over one in `viewer.css`, such as a
tone's own look or a page's shadow, depends on cascade layers.

`viewer.css` is in no layer, and a rule in no layer wins over every rule in a layer, whatever their selectors. An
application that keeps its styles in layers, as Tailwind 4 does, cannot override `viewer.css` from inside one. The
rule is ignored and nothing says so.

Do one of these:

- Read `viewer.css` into a layer that stands before your own, and import it from your stylesheet instead of from
  your script:

  ```css
  @import "pagemark/viewer.css" layer(pagemark);
  ```

- Or keep your overrides in a stylesheet of no layer, read after `viewer.css`.

One rule wins over yours wherever it stands: while Space is held over the pane, everything in it shows the hand's
cursor. Refer to [Moving the pages](#moving-the-pages).

Leave the `padding` and the `gap` of `.pm-column` as they are. The viewer works out a fit from the 24 pixels it
keeps around the pages and the 16 between them, not from the stylesheet, so a rule that changes either moves the
pages and leaves every fit wrong.

## Selectable text

A page is an image, so the viewer lays the page's words over it as text nobody sees. With that text, a reader selects
and copies as on any web page, and a screen reader reads the page.

`setText` takes one list of lines for each page, in page order. A `ViewerTextLine` is:

| Field | Type | Meaning |
|---|---|---|
| `box` | `Box` | The line's box, in page units. Its top and height place every word on the line. |
| `words` | `{ text, box }[]` | The line's words in reading order, each with its own box |

`textLines` makes these lines from a document's pages, and `PagemarkViewer` calls it for the document it is given.
Refer to [Behaviours and hooks](behaviours-and-hooks.md#functions-that-stand-alone).

| When text is set | What happens |
|---|---|
| A drag starts on a word | The browser selects text. `onDrag` is not called. |
| A drag starts anywhere else | `onDrag` is called as before |
| A press does not move | `onPress` is called as before, on a word or off it |
| The reader copies | The clipboard gets the words, with a space between words and a line break between lines and pages |
| A page scrolls far from the pane | Its text is removed, unless the selection starts or ends on it. A copy is still whole. |

`--pm-text-selection` sets the colour of the selection. Give `null` to take the text away, as for a tool that drags a
box over words.

## Links

`setLinks` takes a list of `ViewerLink`. Each has `url` or `toPage`.

| Field | Type | Meaning |
|---|---|---|
| `page` | number | The page the link lies on |
| `box` | `Box` | Where it lies, in page units |
| `url` | string | An address. It opens in a new tab. |
| `toPage` | number | A page to go to, from 0 |
| `label` | string, optional | What a screen reader says for the link. Left out, it is the address, or `Page` and the page's number. |

Each link is an anchor with the class `pm-link`, so a keyboard reaches it and the browser opens it. The viewer checks
an address with `safeLinkUrl` before it draws the link, and draws none for an address that fails. A press on a link
is not reported by `onPress`. `--pm-link-hover` and `--pm-link-focus` set its colours.

`viewerLinks` makes this list from a document's pages, and `PagemarkViewer` calls it for the document it is given.
Refer to [Behaviours and hooks](behaviours-and-hooks.md#functions-that-stand-alone).

## Attachments

`attach` and `PagemarkAttachment` keep an element of yours at a place, which is `{ page, box }`.

| `placement` | The element |
|---|---|
| `over`, the default | Covers the box and scales with the page |
| `above`, `below`, `left`, `right` | Sits beside the box at its own size, `gap` pixels away. It flips to the other side when its own side would leave the pane. |

An element placed `over` a box carries the class `pm-attached`, and one beside a box `pm-float`. Both take the
pointer, so an element over a whole page stops a drag from selecting the words under it. Give it
`pointer-events: none`, with `auto` again on what inside it should take a press.

## Parts

`createViewer` is made of six parts, and each is exported for a frame of your own. A part is made over a
[view](#views) and has `destroy()`, which removes what the part added.

| Part | Made by | Gives |
|---|---|---|
| Pictures | `createPictures(view, { imageUrl, tileUrl, releaseImage, scales, onIdle, onFailures, onNear })` | `failedPages` and `retry(page)`. It fills the pages near the pane, sharpens the ones on screen, and tells `onFailures(pages)` of [pages that cannot be drawn](#a-page-that-cannot-be-drawn). |
| Text | `createText(view)` | `setText(lines)` |
| Links | `createLinks(view)` | `setLinks(links)` |
| Marks | `createMarks(view, { onPress })` | `setLayer(layer, marks)`, `focusMark(id, { reveal })`, `pointMark(id)`, `marksAt(point)`. `onPress(point, marks)` reports a mark pressed with the keyboard. |
| Attachments | `createAttachments(view)` | `attach(element, place, { placement, gap })` |
| Pointer | `createPointer(view, { marksAt, onPointer, onPress, onDrag, onPointerMarks })` | Nothing to call. It reports through its options, and moves the pages with Space held. |

The options and the calls mean what they mean for `createViewer`. `marksAt` is a marks part's own `marksAt`. Left
out, a press and the pointer are over no mark.

Each part lays one layer over a page's element. Whichever part is made first, the layers stand in this order, from
the bottom: the page image, the tiles, the text, the links, the marks, the attachments.

## Views

A view is what a part stands on: the pages' elements, where each is on screen, and word of every change. Its type is
`View`.

| Member | Meaning |
|---|---|
| `pane` | The element that scrolls the pages |
| `pages` | For each page, its `index`, its `size` and its `node`, the element sized to it |
| `zoom` | Screen pixels for each page unit |
| `pointAt(clientX, clientY)` | The point of a page under a screen position, or `null` over no page |
| `pointOn(page, clientX, clientY)` | The point of that page under a screen position, which may lie outside the page |
| `inContent(page, box)` | Where a place sits inside the scrolled content, in pixels |
| `inPage(page, content)` | The box of a page, in page units, that a box of the scrolled content covers: `inContent` the other way |
| `paneBox()` | The part of the scrolled content the pane shows, in the same pixels |
| `revealRect(page, rect)` | Scrolls a place into the middle of the pane |
| `goToPage(page)` | Goes to a page |
| `onChange(listener)` | Calls `listener(reason, shift)` after a zoom, a scroll or a resize. It returns the function that stops it. |
| `floats` | The element that holds attachments placed beside a box |
| `lastScrollAt` | When the pane last scrolled, on the `performance.now()` clock |

`createViewer` makes its own view. `viewOver` makes one over elements you lay out.

A view may show a page's element turned, as the viewer's own does. A part draws in the element in page units as if
it were upright, and what it draws turns with the element. A part that needs a place on the screen asks the view.

### `viewOver(pane, pages, options)`

`pages` is `{ node, size }` for each page, in page order. `options.goToPage(page)` replaces how the view goes to a
page. The view it returns also has `destroy()`.

| Of | The view requires |
|---|---|
| Each page element | The page's width and height times one zoom, the same zoom for every page. No border, no padding, and no transform on it or around it. |
| The pane | An element that scrolls and holds every page element |

The view reads the zoom from the size of the page elements, so you never tell it of a zoom or a scroll.

| The view changes | To |
|---|---|
| The pane and each page element with no `position` | `position: relative` |
| Each page element | `--pm-zoom`, which the text sizes its letters from |
| The pane | One more child, for attachments placed beside a box, once one is attached |

`destroy()` undoes all three.

## `PagemarkViewer`

The React component takes an open document, or the options above as props. It takes a prop for each
[event](#events), named `on` and the event: `onZoom`, `onPageInView`, `onPointer`, `onPointerMarks`, `onPress`,
`onDrag`, `onView`, `onIdle`, `onFailures` and `onPagesNear`. `onZoom` and `onPageInView` are also called once when the viewer is built, with
where it starts. It takes these as well:

| Prop | Type | Meaning |
|---|---|---|
| `document` | `PagemarkDocument` or `null` | The [document](document.md) to show. It brings `pages`, `imageUrl`, `tileUrl`, `releaseImage`, `text` and `links`, and is told when the screen is idle and which pages are near the pane. |
| `marks` | `ViewerMark[]` | The default layer |
| `layers` | `Record<string, ViewerMark[]>` | Further named layers, each replaced on its own when its list changes |
| `focusedMarkId` | string, string[] or `null` | The mark, or marks, in focus. The first is scrolled into view. |
| `pointedMarkId` | string, string[] or `null` | The mark, or marks, a reader is pointing at. Nothing is scrolled. |
| `text` | `ViewerTextLine[][]` or `null` | The lines a reader can select. Left out, they are the document's. `null` shows none. |
| `links` | `ViewerLink[]` | The links over the pages. Left out, they are the document's. |
| `onViewer` | `(viewer \| null) => void` | Called with the `Viewer` once built, and with `null` when it is removed |
| `className` | string | The class of the viewer's element |

Without a document, `pages` and `imageUrl` are required. Anything you pass beside a document replaces what the
document would bring.

`pages`, `imageUrl`, `tileUrl` and `scales`, when you pass them, must keep their identity between renders. A new one
builds the viewer again. A document's own keep theirs. The other props may change freely.

## `PagemarkAttachment`

| Prop | Type | Meaning |
|---|---|---|
| `viewer` | `Viewer \| null` | The viewer from `onViewer` |
| `page`, `box` | number, `Box` | The place |
| `placement`, `gap` | As above | Where the element sits |
| `children` | React nodes | What to show there |

## Related

- [How pages are drawn](../explanation/how-pages-are-drawn.md) explains when the viewer calls `imageUrl` and
  `tileUrl`.
- [Behaviours and hooks](behaviours-and-hooks.md) lists what makes marks for the viewer.
- Return to the [documentation map](../../README.md#documentation).
