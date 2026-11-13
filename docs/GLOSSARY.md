# pagemark Glossary

pagemark links what was read from a document to the place on the page where it sits, in both directions, for any
application that shows documents beside data taken from them.

## Language

### Reading a document

**Reading**:
What the library knows about a document after reading it: every page's words, their boxes and how they were obtained.
_Avoid_: Extraction, parse, text layer

**Document**:
A file opened to be shown and searched: the one thing an application holds for it, which knows where its words and
page images come from.
_Avoid_: File handle, session, loader

**Outline**:
A reading without its words: the document's state and every page's size, enough to lay the pages out.
_Avoid_: Summary, metadata, skeleton

**Text layer**:
The text a PDF file itself carries for a page, which may be absent or wrong.
_Avoid_: Embedded text, hidden text

**Source**:
Where a page's words came from: the file's own text layer, or OCR of the page image.
_Avoid_: Origin, method, engine

**Trust check**:
The decision, made page by page, whether a text layer can be used or the page must be read by OCR instead.
_Avoid_: Validation, quality gate, garbled check

**Scan layer**:
A text layer that an earlier OCR wrote over a picture of the page, so its words are someone else's reading of it.
_Avoid_: Searchable PDF, sandwich PDF, OCR layer

**Word**:
The smallest piece of a reading that has a box: a run of characters with no space inside it.
_Avoid_: Token, span, run

**Hidden word**:
A word a file carries that a reader cannot see: the page shows nothing where it sits, or it is too small to read.
_Avoid_: Invisible text, white text, keyword stuffing

**Line**:
The words that sit side by side on one row of a page.
_Avoid_: Row, sentence, block

**Paragraph**:
A run of lines that belong together on a page: a paragraph of prose, one item of a list, a heading.
_Avoid_: Block, section, chunk

**Box**:
A rectangle on one page, measured from the top-left corner of the page as a reader sees it.
_Avoid_: Rect, bbox, region, coordinates

**Engine**:
The program that opens a PDF, reads its text layer and draws its pages. It is the same one wherever it runs.
_Avoid_: Renderer, parser, PDF library

**Page image**:
A page drawn as a picture at a given sharpness, which is what a reader is shown.
_Avoid_: Render, raster, thumbnail, preview

**Tile**:
One square piece of a page drawn as a picture at a given sharpness. Tiles side by side show the part of a page on
screen far sharper than a page image of the whole page could be held.
_Avoid_: Chunk, patch, crop, slice

**Source**:
Where an open document's words and page images come from: a server, the reader's own browser, or a mix of the two.
_Avoid_: Page source, reading source, provider, loader

### Locating

**Quote**:
Text someone wants found on the pages, typed or supplied by the calling application.
_Avoid_: Query, search term, snippet, value

**Folded match**:
A comparison that ignores case, accents, punctuation, spacing and line breaks, and never accepts a different letter.
_Avoid_: Fuzzy match, loose match, normalised match

**Match**:
One place where a quote occurs in a reading, on one page or running from the end of one page onto the next.
_Avoid_: Hit, result, occurrence, anchor

**Mark**:
A match or a region drawn over the page for a reader to see. It carries what it stands for, so a press on it leads
back to the match or the change.
_Avoid_: Highlight, annotation, overlay

**Region**:
A rectangle a reader drags on a page to ask what was read inside it.
_Avoid_: Selection, area, crop

### Building on a page

**Place**:
A box on one page, the address everything on a page is positioned by.
_Avoid_: Location, position, coordinates, anchor

**Attachment**:
Something the calling application supplies and the viewer keeps at a place, such as a note, a pin or a button.
_Avoid_: Tooltip, popover, overlay, widget

**Fit**:
What a zoom is held to while the pane changes size: the width of the widest page, or a whole page.
_Avoid_: Scale mode, zoom mode, auto zoom

**Rotation**:
How far every page is shown turned, a quarter at a time. It changes how a page is shown and not where anything on it is.
_Avoid_: Orientation, angle

**Spread**:
How many pages stand side by side in a row: one, or two as in an open book.
_Avoid_: Page layout, view mode, columns

**Frame**:
What lays out, zooms and scrolls the pages on a screen. pagemark has one, and an application may keep its own.
_Avoid_: Shell, container, chrome

**View**:
What a frame tells of itself: where its pages are, and every zoom, scroll and resize.
_Avoid_: Viewport, canvas, stage

**Part**:
One thing the viewer does over the pages, made over a view: pictures, text, links, marks, attachments or the pointer.
_Avoid_: Plugin, module, layer

**Behaviour**:
What a screen does with a document, written once with no framework: search, hover, selection, comparison. It holds
its own state and says when the state changes.
_Avoid_: Feature, plugin, controller

**Comparison**:
The list of changes between two versions of the same document.
_Avoid_: Diff, delta, redline

**Change**:
One difference in a comparison: words added, words removed, words replaced by others, or words moved to another
place. A comparison is told by words, where each run of words that differs is a change, or by paragraph, where
everything that differs inside one paragraph is a change.
_Avoid_: Edit, hunk, revision
