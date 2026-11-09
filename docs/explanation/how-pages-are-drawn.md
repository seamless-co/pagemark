# How pages are drawn

The viewer shows a page as a page image, and never draws one itself. It asks the application for the address of each
image it needs. This page explains who answers, which images the viewer asks for and when, and how a page stays
sharp when a reader zooms far in.

## Who draws

The viewer calls two functions the application gives it:

- `imageUrl(page, scale, signal)` for a whole page drawn at `scale` pixels for each page unit.
- `tileUrl(page, scale, box, signal)` for one box of a page drawn at exactly `scale`.

Both are answered by the document's source. A source draws on the server, which sends the page, or with the browser
engine, in the reader's own browser:

| Source | Page images come from | Good for |
|---|---|---|
| `serverSource` | The server | A first visit, scans, and a browser that should fetch no engine |
| `browserSource` | The browser engine, once it has loaded | Long digital PDFs. After the file itself, no page costs a download. |
| `handoverSource` | The server until the engine has loaded in the background, then the browser | A first visit that turns into a long read |

Words and their boxes come from one reading whoever draws, so marks land in the same place. [Sources](../reference/sources.md)
lists each source and what it needs.

## Small first, then sharp

A page shows a small image at once and a sharp one after it. The viewer follows a few rules so that a slow
connection serves what is being read first:

- Pages on screen are sharpened before their neighbours.
- A sharp image waits until scrolling has rested, so a page that flies past costs one small image.
- A neighbour is fetched no sharper than twice the page's size until it comes into view.
- A page more than three screens away gives its image back, so memory does not grow with the length of the document.

The sharpness a page needs is the zoom multiplied by the screen's pixel density. The viewer asks for the first scale
on its ladder that reaches it, so a page is asked for at a handful of sizes and each can be cached.

## Tiles, for zooming far in

A whole page drawn sharp enough for a close look is a very large image. A Letter page at the viewer's full zoom, on a
screen of density 2, would be 124 megapixels. No browser should hold that for every page on screen.

So the viewer holds a whole page only up to 6 megapixels. Past that, it lays tiles over the part of the page that is
on screen. A tile is a square of 512 pixels: one box of the page, drawn at the scale the zoom needs.

![When a reader zooms far in, the viewer asks the document source for the whole page at a modest scale and then for one tile for each part of the page under the pane. The page source has the server or the browser engine draw each box. When the reader scrolls, the viewer gives back the tiles left behind and asks for the next.](../assets/zoom-sequence.svg)

- Tiles nearest the middle of the pane are fetched first.
- Tiles the pane has left are given back. One ring of tiles around the pane is kept, so a short move back needs no
  fetch.
- The tiles of the zoom before stay until the new ones are all there, so zooming never shows the soft page image
  underneath for a moment.

What the viewer holds therefore depends on the size of the pane, not on the zoom or the size of the page.

A tile's box depends only on the page and the scale, so the same tile is asked for by the same address every time,
and a cache can keep it. The server draws a tile when it is asked for and does not keep it, because a page has no
end of boxes.

Tiles need `tileUrl`. A viewer without it is as sharp as its whole page images and no sharper.

## A page that has no more detail

A photograph has only its own pixels, and drawing it larger adds none. A page says so with `sharpest`, the most
pixels for each page unit worth drawing. It is 1 for a picture file, whose page units are its own pixels. The viewer
then asks for nothing sharper. The words-on-demand behaviour sets it from the reading.

## Related

- [Show a document](../guides/show-a-document.md) wires a viewer to a source.
- [Viewer](../reference/viewer.md) lists every option, including `scales`, `tileUrl` and `sharpest`.
- [Performance](../reference/performance.md) gives the cost of an image and of a tile.
- Return to the [documentation map](../../README.md#documentation).
