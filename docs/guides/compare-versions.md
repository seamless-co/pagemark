# Compare two versions

This guide builds a comparison of two versions of a document: a list of changes, marks on both versions, and two
viewers that stay in step. It tells changes by paragraph, which reads best as a list, and shows where to use changes
by words instead.

## Before you start

You have the two versions open as documents:

```tsx
const beforeDocument = useDocument(beforeId, () => serverSource(`/api/documents/${beforeId}`));
const afterDocument = useDocument(afterId, () => serverSource(`/api/documents/${afterId}`));
```

## List the changes

`useParagraphComparison` makes a comparison from the two documents. It returns the changes, the marks for each side,
the change in hand, and the commands that step through the changes.

```tsx
const comparison = useParagraphComparison(beforeDocument, afterDocument);
const { changes, focused, isPartial, next, previous, focus } = comparison;
```

A comparison needs every word of both versions, and fetches them itself. Until they are here it has no changes and
`isPartial` is true, so show that it is reading and do not say that nothing changed:

```tsx
{isPartial ? "Reading…" : changes.length === 0 ? "No differences" : `Change ${focused + 1} of ${changes.length}`}
```

Each change has a `kind` and two sides, `before` and `after`. Each side has:

- `text`, the paragraph's whole wording, without its list marker.
- `paragraphs`, where the paragraph is: its page, its box and a box for each line.
- `spans`, the words in it that differ, each with its boxes.

```tsx
<ul>
  {changes.map((change, index) => (
    <li key={index}>
      <button aria-current={index === focused} onClick={() => focus(index)}>
        {change.kind}: {change.before.text} → {change.after.text}
      </button>
    </li>
  ))}
</ul>
```

| `kind` | Means | `before` | `after` |
|---|---|---|---|
| `changed` | The paragraph is in both versions and differs | Its wording and the words that differ | The same |
| `added` | The paragraph is only in the later version | Empty | Its wording, all of it differing |
| `removed` | The paragraph is only in the earlier version | Its wording, all of it differing | Empty |
| `moved` | The same words in another place | Its place, with no spans | Its place, with no spans |

A paragraph that moved and changed is `changed`, with both places and the words that differ.

## Leave headings out of the list

A new section comes out as two changes: its heading and its paragraph. To list only the paragraph, leave out a
change that is not `changed` and whose paragraphs are all headings:

```ts
const isHeadingOnly = (change: ParagraphChange) =>
  change.kind !== "changed" && [...change.before.paragraphs, ...change.after.paragraphs].every((paragraph) => paragraph.heading);
```

Keep each change's place among all the changes, since `focus` and the marks go by it.

## Mark both versions and light a change

Hand each viewer its side's marks, and the marks of the change in hand as its focus.

```tsx
<PagemarkViewer document={beforeDocument} marks={comparison.marksBefore} focusedMarkId={comparison.focusedBefore} />
<PagemarkViewer document={afterDocument} marks={comparison.marksAfter} focusedMarkId={comparison.focusedAfter} />
<button onClick={previous}>Previous</button>
<button onClick={next}>Next</button>
```

`next` and `previous` go round from the last change to the first.

Every run of words that differs is lit, on every page the change touches, and each viewer scrolls to the first.
A side where no word differs still has a mark over the paragraph, in the tone `place`, or `moved` for a paragraph
that moved. Both viewers therefore go to the change.

Each mark carries the change it stands for. To find the change a reader pressed, ask the marks from `onPress` for
the one of a paragraph change:

```tsx
onPress={(_point, marks) => {
  const pressed = markOfKind(marks, "paragraph");
  if (pressed) focus(pressed.of.order);
}}
```

`pressed.of.order` is the change's place in `changes`, and `pressed.of.change` is the change itself.

`paragraphNote(change, side)` gives a short note for a tooltip, such as `Was: …` or `Moved here`.

## Keep the two viewers in step

`useLinkedViewers` gives both viewers one zoom, and makes a reader's scroll in one move the other the same distance.

```tsx
const [viewers, setViewers] = useState<{ before: Viewer | null; after: Viewer | null }>({ before: null, after: null });
useLinkedViewers([viewers.before, viewers.after]);

<PagemarkViewer onViewer={(viewer) => setViewers((known) => ({ ...known, before: viewer }))} … />
```

Each viewer keeps its own place. When a change is brought into view, each viewer goes to where that change is on its
own version, and the two scroll together from there. Call `zoomIn()` on one viewer only. Pass `{ scroll: false }` to
link the zoom alone.

## Use changes by words instead

`useComparison` tells each run of words that differs as its own change. It takes the same two documents and returns
the same members as `useParagraphComparison`. Use it when you want fine marks and no list, or when the document has
no paragraphs worth the name, such as a table.

With no documents and no React, `compareReadings` and `compareParagraphs` take the pages of two whole readings, as a
backend has them:

```ts
import { compareReadings } from "pagemark/core";

const changes = compareReadings(before.pages, after.pages);
```

A change by words has `beforeText`, `afterText`, and `before` and `after` spans. Three or more words taken out of
one place and put in another are one change of kind `moved`.

## Check that it works

Compare `fixtures/out/profile-before.pdf` with `fixtures/out/profile-after.pdf`. You get eight changes. The third is
one reworded sentence, the sixth is a list item that moved and changed, and the seventh is a line that moved.

`apps/demo/src/compare.tsx` is a complete comparison screen built this way.

## Related

- [How text is found and compared](../explanation/how-text-is-found-and-compared.md#by-paragraph) explains how
  paragraphs are paired and told apart.
- [Reading format](../reference/reading.md#changes) gives the exact shape of a change.
- Return to the [documentation map](../../README.md#documentation).
