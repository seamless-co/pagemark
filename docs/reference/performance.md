# Performance

What reading, drawing and zooming cost, and how right the readings are, as measured. Use these figures to judge
whether pagemark fits a use, and the commands at the end to measure your own files.

## What these figures stand on

Every figure was measured on one Apple silicon Mac, in Chromium, on the made-up files in `fixtures/out` unless the
row says otherwise. They show the order of a cost, not a promise for other machines, browsers or documents. Two
figures come from a private collection of 344 real PDFs, from which only counts were taken.

## Reading

| What | Cost |
|---|---|
| Reading a digital page from its text layer | About 5 ms, of which about 3 ms is drawing the page once to look for hidden words |
| Reading a 120-page digital PDF | About 550 ms |
| A page's characters with their boxes from the engine's own process, `readPage` | About 5 ms for a page of 2,900 characters |
| The same page's text alone, `readText` | About 0.6 ms |
| Opening a file in the engine's own thread | About 30 ms |
| Opening a file in the engine's own process, as a memory limit asks | About 55 ms |
| A page image of 8 MB copied from the engine's process, where a thread hands it over | About 1 ms more |
| The longest the server's own thread pauses while a document is read | 4 ms |

A scanned page costs the time OCR takes, which depends on the page. In one trial, a photograph of 18 megapixels was
read in about 4 seconds.

## Page images and tiles

| What | Time on the server | Size |
|---|---|---|
| One tile of a digital page | About 4 ms to draw and pack | Up to 13 KB |
| One tile of a photograph | About 8 ms | Up to 13 KB |
| One tile of a scanned PDF page | About 17 ms | Up to 13 KB |
| A whole Letter page at 6 pixels for each page unit | 16 to 124 ms to draw, and about 235 ms to pack | About 520 KB |

## In the browser

Measured in a window of 1440 by 900 pixels on a screen of density 2, on `agreement-digital.pdf`.

| What | Drawn by the server | Drawn by the browser |
|---|---|---|
| Memory with the document fitted to the pane | About 65 MB | About 142 MB |
| Memory zoomed all the way in | About 80 MB | About 200 MB |
| Share of the page on screen that has the screen's own pixels, zoomed all the way in | All of it | All of it |

Drawing in the browser costs about 100 MB more, for the engine and the file it holds. The engine's file is 5.3 MB,
and 2.5 MB compressed, fetched once and then cached. On a slow mobile connection that first fetch takes about 40
seconds, which is why the `auto` mode starts with the server.

Where two tiles meet, the line of pixels on the join differs from its neighbours by 0.01 of a grey level on a
photograph. No join can be seen.

### An engine ended while idle

Measured on the demo's production build with no server, the file read through and left idle, with the engine kept
and with `stopEngineAfterMs` ending it. Memory is the page's process once idle; the next picture is a zoom in on a
short file and the last page of the 120-page one, from the reader's ask to the picture shown. Three rounds each.
The first three files are made-up ones from outside `fixtures/out`.

| File | Memory, engine kept | Memory, engine ended | Next picture, engine kept | Next picture, engine ended |
|---|---|---|---|---|
| A one-page resume with a text layer | 158 MB | 94 MB | 682 to 695 ms | 714 to 724 ms |
| Three 300-dpi scanned pages | 196 MB | 89 MB | 878 to 896 ms | 913 to 932 ms |
| Five phone photographs of pages, 12 megapixels each | 221 MB | 90 MB | 990 to 999 ms | 1,019 to 1,031 ms |
| `agreement-long.pdf`, 120 pages | 268 to 271 MB | 193 to 195 MB | 273 to 280 ms | 279 to 288 ms |

Ending the engine gives back 64 to 131 MB, the more the larger the pages it drew. Starting it again costs the next
picture about 30 ms, since the browser keeps the engine's file compiled. The words already read stay, so finding a
quote starts no engine.

## What React draws

Measured on `agreement-long.pdf`, which has 120 pages, in the demo built with React's profiling build, in a window
of 1440 by 900 pixels. The reader turns the wheel 40 times, zooming in and back out. A frame lasts 16.7 ms.

| Where the viewer's zoom and page are held | Components drawn for each turn | React's time for each turn |
|---|---|---|
| In the top component, from `onZoom` and `onPageInView` | 12 | 0.27 ms |
| In the bar and in the list of pages, each with `useViewerControls` | 2 | 0.22 ms |
| The same, on a processor six times slower | 2 | 1.2 ms |
| In the bar with `useViewerControls`, while the list of pages listens to `pageInView` alone | 1 | 0.02 ms |

The bar costs 0.02 ms or less for each turn. Nearly all of the rest is the list of 120 page thumbnails, drawn again
for a zoom it does not show. That is 1% of a frame here and 7% on the slower processor, so the demo leaves it.

A component that is costly to draw and shows the page alone, such as a list of thousands of thumbnails, should
listen to the page itself with `onPageInView` or `viewer.on("pageInView", listener)`.

React's part is small beside what a zoom costs the browser. For each turn of the wheel the main thread works about
8 ms: 0.9 ms of script, of which React's 0.22 ms is a part, 1.6 ms of layout, 1.9 ms of styles, and the rest
painting. A file of 4 pages costs 7 ms, so the cost follows what is on screen and not how long the file is.

| How the pages are shown | Main thread for each turn of the wheel |
|---|---|
| One to a row, upright | 8.0 ms |
| Turned a quarter | 9.6 ms |
| Two to a row | 14.2 ms |

Two to a row costs more because about twice as many pages are on screen. On a processor six times slower, a turn
of the wheel takes longer than a frame, and the zoom is seen to step.

## How right the readings are

| What | Result | Measured on |
|---|---|---|
| Boundaries between the letters of a word read by OCR | About 4 in 100 are more than 1.5 page units off. None is off between a word and the punctuation after it. | Two scanned files, against their digital originals |
| Hidden words | 6 files carry hidden words, 31 words in all. A second renderer agreed on every word taken for seen, and on the hidden ones in all but one file, whose print is very faint. | 344 real PDFs |
| A sentence that runs over a page break | 20 of 21 found | The 292 of those PDFs that have two or more pages |
| Changes told by paragraph | The eight changes a reader would name | The made-up pair `profile-before.pdf` and `profile-after.pdf` |

## Measure it yourself

Start pagemark with `pnpm dev` first.

```sh
# Sharpness, images held and memory while zooming all the way in. The mode is server or browser.
node scripts/zoom.ts agreement-digital.pdf server

# What running the engine in its own thread costs, against running it in the caller's thread.
node packages/server/scripts/stall.ts
```

To measure time, bytes and memory in a browser on a production build, build the demo and serve the build, then run
the measuring script:

```sh
pnpm --filter pagemark-demo exec vite build
pnpm --filter pagemark-demo exec vite preview   # listens on port 5184

node scripts/measure.ts open agreement-long.pdf   # time and bytes to open, on four connection speeds
node scripts/measure.ts use agreement-long.pdf    # memory and main-thread work while searching, scrolling and zooming
```

To measure what React draws, make the build that times React's drawing and serve that:

```sh
pnpm --filter pagemark-demo exec vite build --mode profile
pnpm --filter pagemark-demo exec vite preview

node scripts/measure-renders.ts agreement-long.pdf   # PAGEMARK_CPU=6 stands in for a processor six times slower
```

`PAGEMARK_SHOWN=turned`, `pairs`, or both with a comma between, lays the pages out that way before measuring.

To measure what ending an idle engine gives back and costs, serve the build as above and run, with any PDFs of your own:

```sh
PAGEMARK_DEMO=http://localhost:5184 node scripts/idle-engine.ts 3 fixtures/out/agreement-long.pdf
```

`PAGEMARK_DRAW=browser` or `auto` measures the other drawing modes. The scripts run the full browser, because the
headless shell draws in software and overstates memory several times over. Memory is the footprint macOS charges to
the page's process.

## Related

- [How pages are drawn](../explanation/how-pages-are-drawn.md) explains what keeps these costs down.
- [Limitations](limitations.md) lists what has not been measured.
- Return to the [documentation map](../../README.md#documentation).
