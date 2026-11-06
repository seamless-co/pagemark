# Reading format

A reading is what pagemark knows about a document. This page lists its shape, and the shapes worked out from it: a
match, a region reading, a hidden run, a paragraph and a change. All of them are exported from `pagemark/core`.

![A reading has many page readings. A page reading has many words and many lines. A line points at its first and last word. A match and a paragraph are worked out from a reading and name a page by its index.](../assets/reading-model.svg)

Solid lines are lists a record holds. Dashed lines are references by index: a line names its words, and a match or a
paragraph names its page.

## Units and positions

Every position is in page units, measured from the top-left corner of the page as a reader sees it.

- For a PDF page, one unit is one point, 1/72 inch. A page stored turned is measured as it is shown, upright.
- For a picture file, one unit is one pixel of the picture, turned upright.

A `Box` is `{ x, y, width, height }` in those units. Pages, words and lines are counted from 0.

## `Reading`

| Field | Type | Meaning |
|---|---|---|
| `id` | string | The first 16 hexadecimal digits of the SHA-256 of the file's bytes |
| `name` | string | The file's name as it was uploaded |
| `kind` | `"pdf"` or `"image"` | A PDF, or a picture file |
| `status` | `"reading"`, `"ready"` or `"failed"` | Where the reading stands |
| `error` | string, optional | Why the reading failed |
| `pageCount` | number | How many pages the document has |
| `pagesRead` | number | How many have been read so far |
| `pages` | `PageReading[]` | The pages, in order |

A `DocumentSummary` is a reading without `pages`. An outline is a reading whose pages have no words yet: their
`text` is empty and their `words` and `lines` are empty lists.

## `PageReading`

| Field | Type | Meaning |
|---|---|---|
| `index` | number | The page's number, from 0 |
| `width`, `height` | number | The page's size in page units |
| `source` | `"layer"` or `"ocr"` | Where the words came from: the text layer, or OCR |
| `sourceReason` | string, optional | Why, in words you can show a reader |
| `hiddenWords` | number, optional | How many of the page's words a reader cannot see |
| `unread` | string, optional | Why the page has no words though it may show some |
| `links` | `PageLink[]`, optional | The links the file lays over the page. Absent when it has none. |
| `text` | string | The page's words joined by spaces, and its lines by line breaks |
| `words` | `Word[]` | The words, in reading order |
| `lines` | `Line[]` | The lines, in reading order |

`sourceReason` is one of:

| Value | `source` | Meaning |
|---|---|---|
| `"no text layer"` | `ocr` | The page carries fewer than eight characters of text |
| `"garbled text layer"` | `ocr` | The text layer failed the trust check |
| `"earlier OCR's text layer set aside"` | `ocr` | A scan layer, read again because scan layers are set to reread |
| `"picture"` | `ocr` | The file is a picture |
| `"written by an earlier OCR"` | `layer` | A scan layer, kept |

`unread` is set only by a reader that could not read the page, as a browser cannot read a scan. Its value is the
reason the text layer was not trusted.

## `PageLink`

A link is a box and where it leads. It has `url` or `page`, never both.

| Field | Type | Meaning |
|---|---|---|
| `box` | `Box` | Where the link lies |
| `url` | string | A web, mail or telephone address |
| `page` | number | A page of the same document, from 0 |

A file is not trusted with where it sends a reader. `safeLinkUrl(address)`, exported from `pagemark/core`, returns
the address when it starts with `http:`, `https:`, `mailto:` or `tel:`, and `null` for any other, such as one that
would run a script. An address written as `www.example.com` is taken for a web address. A link whose address fails,
or that leads to a page the file does not have, is left out of the reading.

## `Word`

| Field | Type | Meaning |
|---|---|---|
| `text` | string | The word's characters, with no space inside |
| `box` | `Box` | Where the word sits |
| `edges` | number[], optional | The x of every boundary between characters, one more than the word has characters |
| `line` | number | The index of the word's line |
| `start`, `end` | number | Where the word sits in the page's `text` |
| `confidence` | number, optional | How sure OCR was, from 0 to 100. Absent for a word from the text layer. |
| `hidden` | `"unseen"` or `"tiny"`, optional | Why a reader cannot see the word. Absent for a word they can see. |

## `Line`

| Field | Type | Meaning |
|---|---|---|
| `box` | `Box` | The box around the line's words |
| `firstWord`, `lastWord` | number | The range of the line's words, both included |

## Matches

`findQuote(pages, quote)` returns `Match[]`, and `findQuoteOnPage(page, quote)` the matches on one page.

| Field | Type | Meaning |
|---|---|---|
| `page` | number | The page the match starts on |
| `firstWord`, `lastWord` | number | The range of words the match covers on that page |
| `rects` | `Box[]` | One box for each line the match runs over. A box covers part of a word when the match starts or ends inside it. |
| `continued` | `MatchPart`, optional | The rest of a match that runs onto the next page, with the same four fields |

`matchParts(match)` returns the part on the first page and, when there is one, the part on the next.
`fold(text)` returns the folded text that matching compares.

## Region readings

`readRegion(page, box)` returns the words whose centre lies inside a box.

| Field | Type | Meaning |
|---|---|---|
| `text` | string | Those words in reading order, with a line break wherever the page has one |
| `rects` | `Box[]` | One box for each run of words on a line |
| `wordCount` | number | How many words are inside |

Related calls: `lineAt(page, x, y)` and `nearestWord(page, x, y)` return an index or `null`. `lineText`,
`wordRangeText` and `wordRangeRects` return the text or the boxes of a line or a range of words.

## Hidden runs

`hiddenRuns(pages)` returns `HiddenRun[]`: hidden words that follow one another on one line and are hidden for the
same reason, taken together.

| Field | Type | Meaning |
|---|---|---|
| `page` | number | The page |
| `firstWord`, `lastWord` | number | The range of words |
| `hidden` | `"unseen"` or `"tiny"` | Why they are hidden |
| `text` | string | The words |
| `rects` | `Box[]` | Their boxes |

## Paragraphs

`paragraphs(page)` returns the page's `Paragraph[]`, in reading order.

| Field | Type | Meaning |
|---|---|---|
| `page` | number | The page |
| `firstLine`, `lastLine` | number | The range of lines, both included |
| `firstWord`, `lastWord` | number | The range of words, the list marker among them |
| `box` | `Box` | The box around the whole paragraph |
| `rects` | `Box[]` | One box for each line |
| `text` | string | The words with one space between, without the list marker |
| `marker` | string, optional | What a list item begins with, such as `•` or `2.` |
| `heading` | `true`, optional | Set when the paragraph is set as a heading is |

`heading` is a reading of the layout, not something the file says.
[How text is found and compared](../explanation/how-text-is-found-and-compared.md#how-paragraphs-are-told-apart)
gives the rule.

## Changes

`compareReadings(before, after)` returns `Change[]`, the differences by words.

| Field | Type | Meaning |
|---|---|---|
| `kind` | `"added"`, `"removed"`, `"changed"` or `"moved"` | What happened to the words |
| `before`, `after` | `Span[]` | The runs of words on each side. `added` has no `before`, and `removed` has no `after`. |
| `beforeText`, `afterText` | string | The words on each side. They are equal for `moved`. |

A `Span` is `{ page, firstWord, lastWord, rects, text }`: a run of words on one page, with one box for each line.

`compareParagraphs(before, after)` returns `ParagraphChange[]`, the differences by paragraph.

| Field | Type | Meaning |
|---|---|---|
| `kind` | `"added"`, `"removed"`, `"changed"` or `"moved"` | What happened to the paragraph |
| `before`, `after` | `ParagraphSide` | The paragraph as it was, and as it is |

A `ParagraphSide` has:

| Field | Type | Meaning |
|---|---|---|
| `paragraphs` | `Paragraph[]` | Where it is. Empty on a side that has no such paragraph. |
| `text` | string | The whole wording, one paragraph to a line, list markers left out |
| `spans` | `Span[]` | The words that differ. Empty where nothing inside the paragraph changed, and for a paragraph that only moved. |

## Related

- [How a document is read](../explanation/how-a-document-is-read.md) explains `source`, `hidden` and `unread`.
- [HTTP API](http-api.md) returns these shapes as JSON.
- Return to the [documentation map](../../README.md#documentation).
