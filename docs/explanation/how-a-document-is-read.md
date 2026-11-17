# How a document is read

A reading is what pagemark knows about a document: every page's words, each with its box, and how those words were
obtained. This page explains where a page's words come from, why some pages are read by OCR, what a hidden word is,
and what happens between an upload and the words appearing on screen.

## Two sources of words

A PDF page can carry its own text, the text layer. When it does, the words and their positions are exact, and
reading them takes a few milliseconds. But a text layer can be missing, as on a scan, or wrong, as when a font maps
its letters to the wrong characters. A reader would then search for words the page does not show.

So pagemark decides page by page. A page's `source` is `"layer"` when its words came from the text layer, and `"ocr"`
when the page was drawn as an image and OCR read the words from it. `sourceReason` says why, in words you can show a
reader.

![A picture file is read by OCR. A PDF page with no text layer, or one that fails the trust check, is read by OCR. A scan layer is read by OCR only when scan layers are set to reread. Otherwise the words come from the text layer and each is checked against the drawn page.](../assets/reading-flow.svg)

## The trust check

The trust check decides whether a text layer can be used. It fails a page in two cases:

- **No text layer.** The page has fewer than eight characters of text.
- **Garbled text layer.** Too many characters have no usable letter, or too many words have a symbol where a letter
  belongs, such as `Ma<e` for `Made`. Links, addresses and words that hold digits are not counted, since they hold
  symbols by nature.

A page that fails is read by OCR, and its `sourceReason` is `"no text layer"` or `"garbled text layer"`. The
thresholds are first settings and have not been tuned on real files. Refer to
[Limitations](../reference/limitations.md#reading) for what that means in practice.

## Reading by OCR

For OCR, the page is drawn at 300 pixels per inch, held to 3,600 pixels on its longer side, and handed to the OCR
engine. Each word comes back with a box and a `confidence` from 0 to 100. A picture file, such as a photograph of a
page, is always read this way, and its page units are its own pixels.

OCR places a word well but its letters less well. pagemark settles the boundaries between a word's letters so that
part of a word can still be boxed, as a quote that ends inside a word needs.

## Hidden words

A file can carry words that are not on the page a reader looks at: white print, print marked not to be painted,
print with something painted over it, print off the edge of the page, print too small to read. Such words are read
like any others, so a quote is still found among them. Each one carries `hidden`:

- `"unseen"` when the drawn page shows nothing where the word sits.
- `"tiny"` when the word's box is less than 2 page units high.

It is judged by looking. Every page with a trusted text layer is drawn once, and a word counts as seen when two
points in or just around its box can be told apart. This needs no knowledge of how the word was hidden. Only a word
with a letter or a digit can be hidden, because bullets and separators often draw as nothing.

pagemark drops nothing. What to do about hidden words is your decision. Follow
[Locate text](../guides/locate-text.md#list-the-words-a-reader-cannot-see) to list and mark them.

## Scan layers

A scanner often saves a page as a picture with the words an earlier OCR read written over it, marked not to be
painted. That is a scan layer. pagemark recognises it, because nearly all of the page's text is unpainted and sits
over something that can be seen, and says so: `source` is `"layer"` and `sourceReason` is
`"written by an earlier OCR"`.

By default those words are believed, as any PDF reader's search believes them. What that earlier OCR misread stays
misread. Set scan layers to `reread` to set them aside and read the page image again. Refer to
[Server settings](../reference/server-settings.md) for the setting.

## From an upload to words on screen

![The application uploads a file and gets an id at once while the server reads the pages. It asks for the outline until the document is ready, fetches the words of the first pages, and builds the viewer. The viewer fetches page images. As the reader moves on, it tells the application which pages are near the pane, and the application fetches the words of those pages.](../assets/open-document-sequence.svg)

An upload is answered at once with the document's id. Reading goes on afterwards, since OCR on a long scan takes
time. The application asks for the outline, which is the reading without its words, until the document is ready.

Words then arrive on demand. The outline carries every page's size, so the viewer can lay the pages out before any
word arrives. The words of the first ten pages follow. After that come the words of the pages near the pane as the
reader moves, and every page's words only for what needs the whole document: a search as soon as it is asked, and
hidden words once the pages on screen are sharp. Words never hold up the page images a reader is waiting for.

## The states of a document

![An uploaded file starts as reading and becomes ready when every page is read, or failed when it could not be read. Uploading it again, to be read again, takes it back to reading.](../assets/document-status.svg)

A document's `status` is `reading`, `ready` or `failed`. A failed document carries `error`, the reason in words you
can show. A document is identified by the hash of its bytes, so uploading the same file again returns the same
document. It is read again only when the earlier reading failed, or when the upload asks for it. A document has no
final state, because nothing deletes one.

A file fails when it is not a PDF, PNG or JPEG, when it has more pages or pixels than the limits allow, or when the
engine is stopped for taking too long on a page. Refer to [Server settings](../reference/server-settings.md#limits)
for the limits.

## Related

- [Reading format](../reference/reading.md) lists every field of a reading.
- [How text is found and compared](how-text-is-found-and-compared.md) explains what is done with the words.
- Return to the [documentation map](../../README.md#documentation).
