# Get started

In this tutorial you run pagemark on your machine, read a made-up agreement, mark a quote on its pages, and then ask
the server the same question with no browser. It takes about ten minutes and changes nothing outside the repository.

## Before you start

You need Node.js 26.11 and pnpm 12.11. The repository pins both in `mise.toml`, so `mise install` sets them up.

## 1. Start pagemark

From the repository's root:

```sh
pnpm install
pnpm fixtures
pnpm dev
```

`pnpm fixtures` writes made-up documents to `fixtures/out`. `pnpm dev` starts the server on `http://localhost:8787`
and the demo on `http://localhost:5183`. Leave it running.

## 2. Read a document

1. Open `http://localhost:5183`.
2. Drop `fixtures/out/agreement-digital.pdf` on the upload box.

The four pages appear. The server has read the file into a reading: every page's words, each with its box.

## 3. Mark a quote

1. Type `hourly rate` in the search field.

   The count beside the field reads `1 of 3`, and the first place is marked on the page.

2. Press Enter.

   The viewer scrolls to the second place, on page 2. Shift+Enter goes back.

3. Type `HOURLY   RATE!` instead.

   The same three places are found. A quote is matched whatever its case, punctuation and spacing.

## 4. See where the words came from

1. Move the pointer over a line of the page.

   The right panel shows what was read on that line, and that it came from the text layer.

2. Drop `fixtures/out/agreement-scan.pdf` on the upload box and move the pointer over a line.

   The same agreement, stored as pictures of its pages, has no text layer. The panel shows that OCR read the line,
   and how sure it was.

## 5. Zoom in

Open `agreement-digital.pdf` again from the list on the left. Hold Ctrl, or Cmd on a Mac, and turn the wheel over
the page until it stops zooming.

The words stay sharp at every step. The viewer fetches only the part of the page that is on screen.

## 6. Ask the server, with no browser

Open a second terminal. First find the document's id:

```sh
ID=$(curl -s localhost:8787/api/documents | node -e '
  let text = "";
  process.stdin.on("data", (piece) => (text += piece)).on("end", () => {
    console.log(JSON.parse(text).find((entry) => entry.name === "agreement-digital.pdf").id);
  });')
echo $ID
```

Ask where the quote is:

```sh
curl -s -X POST localhost:8787/api/documents/$ID/find \
  -H 'Content-Type: application/json' \
  -d '{"quotes":["hourly rate"]}'
```

The answer lists three matches, on pages 0, 1 and 3. Pages are counted from 0. Each match has one box per line, in
page units. This is the first, with its numbers rounded:

```json
{ "page": 0, "firstWord": 130, "lastWord": 131, "rects": [{ "x": 131.77, "y": 378.4, "width": 51.97, "height": 10.8 }] }
```

Now ask for the first page as an image, with the quote marked on it:

```sh
curl -s "localhost:8787/api/documents/$ID/pages/0/marked?quote=hourly%20rate" -o page.webp
```

Open `page.webp`. The page has a numbered mark where the quote sits. This is how an agent checks a place by looking
at it.

## 7. Compare two versions

1. In the demo, drop `fixtures/out/profile-before.pdf` and then `fixtures/out/profile-after.pdf` on the upload box.
2. With `profile-after.pdf` open, choose `profile-before.pdf` in **Compare with**.

Both versions appear side by side with eight changes listed. The third is a sentence that was reworded in several
places, told as one change with its wording before and after. The seventh is a line that moved.

## Where to go next

- To put a viewer on a page of your own, follow [Show a document](guides/show-a-document.md).
- To call pagemark from a backend or an agent, follow [Use the HTTP API](guides/use-the-http-api.md).
- To understand why one page was read from its text layer and another by OCR, read
  [How a document is read](explanation/how-a-document-is-read.md).
- For every other page, return to the [documentation map](../README.md#documentation).
