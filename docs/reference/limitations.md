# Limitations

What pagemark does not do, and what it does only within bounds. Read this before you rely on a behaviour that your
use depends on.

## Reading

- **Scans are read only on a server.** A browser has no OCR. A page it cannot read comes back with no words and the
  reason.
- **A document open in the browser keeps its engine until it is closed,** even while nobody reads it. After heavy use
  the engine holds about 120 MB in Chromium, and only closing the document gives that back.
- **OCR reads one language at a time.** It is English unless the server is set to another language whose data is
  installed. Only English has been tried.
- **A scan fed in sideways is read as it lies.** The viewer can show it turned, but nothing turns it for the reading.
- **Words inside a picture on a digital page are missed.** A page whose text layer is trusted is not also read by
  OCR.
- **The trust check's thresholds are first settings.** They have not been tuned on real files, so a page may be sent
  to OCR that did not need it, or kept when its text layer is subtly wrong.
- **Turned text gets a loose box.** Each word of a diagonal stamp becomes its own line.
- **A password-protected PDF is refused.** There is no way to give a password.
- **Only the links a file declares are links.** An address written as plain text is not one. A link to a place
  inside a page goes to the top of that page, and a link to another file is left out.
- **Only PDF, PNG and JPEG are read.** Word files and others need a converter, and none ships.
- **A word hidden behind a photograph is taken for seen**, since the photograph gives its place something to show.
  Print fainter than about one part in eight is taken for unseen.
- **Inside a word read by OCR, the letter boundaries are estimates.** A quote that ends inside such a word may be
  boxed a little wide or narrow.

## Locating

- **A quote that runs over more than one page break is not found.** Neither is one with a heading between its
  halves that appears on that page only.
- **Words marked with `WordSelection` cannot run from one page onto the next.** The browser's own selection can, when
  the viewer is given text.
- **Matching is by letters and digits.** It does not know that two different words mean the same.

## Comparing

- **Only words are compared.** A changed picture, a moved table rule or a new font is not a change.
- **Paragraphs are told apart by layout alone.** A reading carries no fonts, so bold or italic print is not a cue.
  Lines with nothing to tell them apart count as one paragraph: the same edge, the same spacing, a full line above,
  no marker and no label.
- **A paragraph ends with its page.** One that runs onto the next page counts as two.
- **A paragraph that moved and changed is paired only if it kept six words in ten.** Reworded further, it is told as
  one paragraph removed and another added.
- **A heading in ordinary letters, set midway between its neighbours, is not known for a heading.**
- **Paragraphs were built on made-up pages.** They were then tried by one other project on two resumes of its own.
  Other kinds of document set lists and headings in more ways than these.

## The viewer

- **The page is an image.** Selection, copy and a screen reader work only when the viewer is given the page's text.
- **A mark over several lines has a ring around each line when it is in focus.** The rings darken where two meet.
  For one ring around the whole, add a mark of your own whose one box is the box around the lines.
- **A mark put in focus is always brought to the middle of the pane,** even when it is already in view, as after a
  press on that same mark.
- **Marks were tried with the keyboard, not with a screen reader.** Their roles and names are set, and what a
  screen reader makes of them has not been heard. The labels pagemark gives its own marks are in English.
- **The text is drawn for the pages near the pane.** The browser's find and its select-all reach those pages alone. A
  copy of a selection made by dragging or with Shift is whole.
- **A triple click selects one word**, where a web page would select the paragraph.
- **In Firefox, once a text field on the page has had the keyboard, a drag over a page selects nothing.** Firefox
  stops extending a selection of text that sits inside a pane that cannot itself be selected, and the viewer's pane
  cannot.
- **In Firefox and WebKit, Safari's engine, a selection dragged past the end of a line into the page's margin jumps
  back to the page's first word.** Chromium holds it at the last word passed.
- **The zoom stops at 8 screen pixels for each page unit**, about 600% as other readers count it.
- **A mouse moves the pages only with Space held.** A plain drag selects words or reports a drag, and there is no
  hand tool to keep. Space reaches the viewer only while its pane has the keyboard.
- **Touch covers scrolling, zooming and tapping.** A box cannot be dragged with a finger, and selecting text with a
  finger has not been tried. Touch was tried with touches sent to desktop Chromium, not on a phone or a tablet.
- **Two pages to a row start with the first page.** A cover cannot stand alone, as it does in a printed book.
- **Every page is turned together, and the turn is not kept.** One page cannot be turned alone, and a document opens
  upright each time.
- **The space around and between pages is fixed.** A stylesheet cannot change it without putting every fit out.
- **Every page has the same zoom.** In a document with pages of several sizes, fit to page fits the largest, and a
  smaller page is shown smaller than the pane.
- **A frame of your own must not transform its pages.** The parts measure each page element's box, so a frame that
  zooms with a CSS transform, turns a page, or gives pages different zooms is not supported.
- **The browser checks run in Chromium, Firefox and WebKit.** Safari itself has had one run through its own driver,
  which cannot select text by dragging or turn the wheel as asked, so those were tried in WebKit alone. Touch was
  tried in Chromium alone.
- **A letter that lies across two tiles can sit one pixel apart in each.** It has not been seen on screen.

## The server

- **There is no sign-in.** Anyone who can reach the server can read every document it keeps. Put it behind your own
  application.
- **Nothing deletes a document.** There is no endpoint for it, and no expiry.
- **Documents are kept in a folder.** A bucket or a database needs a store of your own.
- **The engine's memory is not bounded unless you set a limit.** The time limit stops a slow page, but not a file
  built to use up memory. Set `PAGEMARK_ENGINE_MEMORY_MB`, or give `isolatedEngine` a `memoryLimit`, to run each
  file's engine in a process that is ended once it holds more.
- **A memory limit can be passed between two looks.** The process is asked what it holds forty times a second on
  Linux and ten elsewhere, so a file built for it can take more in between, at the very worst up to the 2 GB PDFium
  may take at all. Leave the machine room for that worst, and not only for the limit.
- **The engine's process bounds time and memory. It is not a sandbox.** Code that took that process over would run
  as the caller's own user.
- **`maxAnswerBytes` bounds an answer as it is written, not as it is read back.** Read back as a value, a page's
  characters take about twice their bytes and a picture its own. An answer built to grow takes some thirty times its
  bytes, which only a process that a file had taken over would send.
- **A page cut at `maxPageChars` is read as if it ended there.** Its text says `isCut`, and nothing downstream acts
  on that yet: a search of the page misses what was left out.
- **Every open file has an engine thread or process of its own**, which is simple, and wasteful when many documents
  are open.
- **A tile already being drawn is finished** even when the browser no longer wants it.
- **A marked page image is of a whole page.** Marks cannot be drawn into one box of it.
- **A document read by an earlier version keeps its old reading** until it is read again. The reading carries no
  version.

## Packaging

- **The package holds the browser side, and the engine apart from its caller.** The server, the reader with OCR, and
  the Tesseract engine are used from inside this repository.
- **No check runs on its own.** The tests and the browser checks are run by hand before a commit.

## What has not been proven

- The engine's time limit is proven with stand-ins that hang or die, not with a real PDF built to be slow.
- The engine's memory limit is proven with a stand-in that holds more and more, and with the real engine asked for a
  picture larger than its limit, not with a real PDF built to use up memory. One tried, a page holding a picture of
  144 megapixels, was drawn within a limit of 268 MB.
- The largest document tried has 120 pages.
- Costs were measured on one machine. Refer to [Performance](performance.md#what-these-figures-stand-on).

## Related

- [Extend pagemark](../guides/extend-pagemark.md#find-where-a-feature-attaches) shows where several of these would
  be added.
- Return to the [documentation map](../../README.md#documentation).
