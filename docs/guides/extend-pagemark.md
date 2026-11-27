# Extend pagemark

This guide replaces one of pagemark's parts with your own, or adds a feature in the place made for it. Each
replaceable part sits behind a seam: a small shape that pagemark owns and you implement.

[Architecture](../explanation/architecture.md#what-sits-behind-a-seam) explains why these parts are separate.

## Use your own OCR

Implement `OcrEngine` from `pagemark-reader` and pass it as `ocr`.

```ts
import type { OcrEngine } from "pagemark-reader";

const ocr: OcrEngine = {
  name: "my-ocr",
  async recognize(image) {
    const lines = await myService.read(image);
    return lines.map((line) => line.words.map((word) => ({ text: word.text, box: word.box, confidence: word.confidence })));
  },
  close: async () => undefined,
};
```

`recognize` is given an encoded page image and returns lines of words. Each word has its text and its box in the
image's pixels. `confidence`, from 0 to 100, and `edges`, the x of each boundary between its letters, are optional.

## Keep documents somewhere else

Implement `Store` from `pagemark-server` and pass it as `store`. A store keeps named pieces under a document's id.

```ts
import type { Store } from "pagemark-server";

const store: Store = {
  ids: () => bucket.listFolders(),
  get: (id, key) => bucket.read(`${id}/${key}`),
  put: (id, key, bytes) => bucket.write(`${id}/${key}`, bytes),
};
```

`get` returns `null` for a piece that is not there.

## Read files that are not PDFs or pictures

Implement `Converter` from `pagemark-reader` and pass it as `converter`. The reader calls it first for a file that
is neither a PDF nor a picture, then reads the PDF it returns.

```ts
import type { Converter } from "pagemark-reader";

const converter: Converter = {
  accepts: (_bytes, name) => name.endsWith(".docx"),
  toPdf: (bytes) => office.convert(bytes),
};
```

No converter ships with pagemark. The pages are drawn from the converted PDF, so they look as your converter made
them.

## Use another PDF engine

Implement `PdfEngine` from `pagemark-reader`: a function that opens a file's bytes and returns its page count and
four calls.

| Call | Returns |
|---|---|
| `pageSize(index)` | The page's width and height in page units |
| `readPage(index)` | Every character of the text layer, boxed in page units from the top-left of the upright page. Optionally the page's links, each with its box and its address or page. |
| `drawPage(index, scale, part?)` | The page, or one box of it, as RGBA pixels at `scale` pixels for each page unit |
| `close()` | Nothing. It frees the file. |
| `readText(index)` | Optional. The page's text as one string, without where any of it sits, for a caller that sends or indexes a page's words and marks nothing on it. |
| `withDrawnPage(index, scale, part, use)` | Optional. Draws as `drawPage` does and hands the pixels to `use` where the engine drew them, with no copy, returning what `use` returns. |

Each call may answer at once or with a promise, except `withDrawnPage`, which answers at once. pagemark's own
engine gives `readText`, and nothing of pagemark's reader calls it: reading a document needs each character's box.
Give `withDrawnPage` only for an engine that runs in the caller's thread: the browser's engine then draws a page
with no copy left for its worker to collect. `use` must not call the engine, whose memory may move. Use one engine on the server and in
the browser, so that boxes and page images agree.

## Add a behaviour

A behaviour is what a screen does with a document, such as search or selection. Write it once with no framework,
then give it a hook.

1. Add a class to `packages/behaviours` that extends `Behaviour<State>`. Its state holds the marks and whatever
   else the screen needs. `follow(state)` returns the state for the words the document has now.
2. Write what the reader does as arrow functions that call `this.change(next)`, so each works when handed on by
   itself.
3. Test it in `packages/behaviours/test`. Behaviours run without a browser, on a document opened from
   `readingSource`.
4. Add its hook to `packages/react/src/hooks.ts`. The hook hands the class to `useBaseBehaviour`, which does the
   binding, and returns the state and the commands as one object. It holds no logic.

[Behaviours and hooks](../reference/behaviours-and-hooks.md#a-behaviour-of-your-own) lists what the base class
gives.

## Add a package

Give a new package its place in `test/layers.test.ts`, which lists what each package may import. The test fails for
a package that is not listed, and for one that imports what it may not.

## Find where a feature attaches

| Feature | Attaches to |
|---|---|
| Word files as input | A converter, as above |
| Another OCR, or more languages | An OCR engine, as above |
| A bucket in place of a folder | A store, as above |
| Masking sensitive regions | A step in the reader that runs before any page is drawn or kept |
| Selecting with a finger | The viewer's Pointer part |
| Rotating a page, fitting a page to the pane | pagemark's own view, in `packages/viewer/src/viewport.ts` |
| A toolbar, a page layout or a zoom of your own | A frame of your own, with the parts over it |
| Writing marks into the PDF itself | A new package beside the reader, using the engine |

## Related

- [Contribute](contribute.md) covers the tests a change has to pass.
- Return to the [documentation map](../../README.md#documentation).
