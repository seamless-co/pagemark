# How text is found and compared

Finding a quote and comparing two versions both work on the words of a reading, in reading order. This page explains
how a quote is matched, what happens at a page break, how two versions are set against each other, and how a page's
paragraphs are told apart.

## A folded match

A quote rarely arrives exactly as the page has it. It may come from a model, a form or a spreadsheet, with other
capitals, straight quotes for curly ones, or a line break where the page has a space.

pagemark compares folded text. Folding lowers the case, removes accents, and drops everything that is not a letter
or a digit. `Hourly   rate!` and `hourly rate` fold to the same thing. A folded match never accepts a different
letter, so it finds nothing that is merely similar.

A match is a place: its page, the range of words it covers, and one box for each line it runs over. A quote can
start or end inside a word, and the box then covers only that part of the word.

## Over a page break

A sentence that starts at the foot of one page and ends at the head of the next is one match. It has `page`, `rects`
and its words for the part on the first page, and `continued` with the same for the part on the next.

Pages rarely meet cleanly. Between the two halves there may be a heading or a foot that repeats on every page, a
lone page number, or a line printed at the foot of one page and again at the head of the next. pagemark steps over
these. A quote that includes them is found as well, because the pages are first tried as they stand.

## Comparing two versions

A comparison sets the words of two readings against each other and tells what differs.

Lines that are the same in both versions are matched first. Between them, the words are compared one by one. A
paragraph that was only wrapped differently therefore shows its real changes and nothing else.

By words, each run of words that differs is a change: `added`, `removed`, or `changed` when words were replaced by
others. Two changes with one unchanged word between them are told as one. Three or more words taken out of one place
and put in another are one change of kind `moved`, with both places.

## By paragraph

A sentence reworded in several places comes out as several changes by words. They mark the page well and read badly
as a list. By paragraph, everything that differs inside one paragraph is one change, with the paragraph's whole
wording before and after.

To do that, pagemark decides which paragraph before is the same paragraph after. Two paragraphs are the same when a
change replaces words of one with words of the other, or when they keep enough words in common: three in ten of the
shorter one's words.

A paragraph taken out in one place and put in another is one change too. It is `moved` when its words are the same.
It is `changed`, with both places, when it kept at least six words in ten. Reworded further than that, it is told as
one paragraph removed and another added.

## How paragraphs are told apart

A file does not say where its paragraphs are, so pagemark works them out from where the lines sit and how they
begin. It asks six questions of each line, in order.

![A line starts a paragraph when it is higher on the page than the middle of the line before, is in much larger or smaller print, begins with a list marker or a label ending in a colon, sits further below than lines of that print usually do, follows a line that had plenty of room left for its first word, or leaves the left edge the paragraph keeps. Otherwise it continues the paragraph.](../assets/paragraph-rule.svg)

Some of these need a word of explanation:

- **A list marker or a label.** A bullet, a dash, `2.` or `(a)` starts a list item. A capitalised label ending in a
  colon within its first five words, such as `Backend:`, starts a labelled line.
- **Further below than usual.** The usual distance is measured on the page itself, among lines of the same print, so
  loosely set text is not broken at every line.
- **Plenty of room.** A line is broken for want of room. When the first word of the next line would have fitted
  beside the last with room to spare, the next line was not carried over. This is how a short heading stays apart
  from the text under it, however tightly the page is set.
- **The left edge.** A list item keeps the lines that hang under its words or wrap back under its marker. In prose,
  a first line may be set in from the margin.

A paragraph is known for a heading when it is one short line, not a list item, a labelled line or a sentence, and
either stands nearer to the line under it than to the line over it, is in capitals or larger print, or has nothing
over it. This is a reading of the layout, since a reading carries no fonts.

Paragraphs end with their page. Refer to [Limitations](../reference/limitations.md#comparing) for what follows from
that, and from telling paragraphs apart by layout alone.

## Related

- [Locate text](../guides/locate-text.md) and [Compare two versions](../guides/compare-versions.md) put this to use.
- [Reading format](../reference/reading.md) gives the shape of a match, a change and a paragraph.
- Return to the [documentation map](../../README.md#documentation).
