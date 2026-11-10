# Compare two versions

This guide builds a comparison of two versions of a document: a list of changes, marks on both versions, and two
viewers that stay in step. It tells changes by paragraph, which reads best as a list, and shows where to use changes
by words instead.

## Before you start

You have two documents with every page's words loaded. A comparison needs the whole of both. Open each with `all`,
and wait for `isComplete`:

```tsx
const beforeDocument = useDocument(beforeId, () => serverSource(`/api/documents/${beforeId}`), { all: true });
const afterDocument = useDocument(afterId, () => serverSource(`/api/documents/${afterId}`), { all: true });
const before = useDocumentState(beforeDocument);
const after = useDocumentState(afterDocument);
const ready = before.isComplete && after.isComplete;
```

## List the changes

`useParagraphComparison` returns the changes, the marks for each side, and a function that says which marks belong
to one change.

```tsx
const { changes, marksBefore, marksAfter, focusOf } = useParagraphComparison(ready ? before : null, ready ? after : null);
```

Each change has a `kind` and two sides, `before` and `after`. Each side has:

- `text`, the paragraph's whole wording, without its list marker.
- `paragraphs`, where the paragraph is: its page, its box and a box for each line.
- `spans`, the words in it that differ, each with its boxes.

```tsx
<ul>
  {changes.map((change, index) => (
    <li key={index}>
      <button onClick={() => setActive(index)}>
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

Keep each change's index among all the changes, since `focusOf` and the marks are named by it.

## Mark both versions and light a change

Hand each viewer its side's marks, and the ids of the change in hand as its focus.

```tsx
<PagemarkViewer document={beforeDocument} marks={marksBefore} focusedMarkId={focusOf(active, "before")} />
<PagemarkViewer document={afterDocument} marks={marksAfter} focusedMarkId={focusOf(active, "after")} />
```

Every run of words that differs is lit, on every page the change touches, and each viewer scrolls to the first.
A side where no word differs still has a mark over the paragraph, in the tone `place`, or `moved` for a paragraph
that moved. Both viewers therefore go to the change.

Each mark carries the change it stands for. To find the change a reader pressed, ask the marks from `onPress` for
the one of a paragraph change:

```tsx
onPress={(_point, marks) => {
  const pressed = markOfKind(marks, "paragraph");
  if (pressed) setActive(pressed.of.order);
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

`useComparison` and `compareReadings` tell each run of words that differs as its own change. Use them when you want
fine marks and no list, or when the document has no paragraphs worth the name, such as a table.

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
