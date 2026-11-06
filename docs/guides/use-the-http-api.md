# Use the HTTP API

This guide calls pagemark from a backend, a script or an agent, with no browser. You upload a document, ask where
text is and what is at a place, and fetch page images to look at.

## Before you start

- A running server. `pnpm dev` starts one on `http://localhost:8787`. Refer to [Run the server](run-the-server.md)
  to configure it.
- The examples use `curl` and call the server `localhost:8787`.

## Upload a document and wait for its reading

1. Send the file's bytes. Name the file in `name`.

   ```sh
   curl -s -X POST --data-binary @agreement.pdf "localhost:8787/api/documents?name=agreement.pdf"
   ```

   The answer comes at once, with the document's `id` and `"status": "reading"`.

2. Ask for the document until its status is `ready`.

   ```sh
   curl -s localhost:8787/api/documents/$ID
   ```

   A scan takes longer than a digital PDF, because every page goes through OCR. If the status is `failed`, `error`
   says why.

The id is the hash of the file's bytes. Uploading the same file again returns the same document and does not read
it twice.

## Find where text is

Send the quotes you are looking for. Each comes back with every place it occurs.

```sh
curl -s -X POST localhost:8787/api/documents/$ID/find \
  -H 'Content-Type: application/json' \
  -d '{"quotes":["hourly rate","Schedule B"]}'
```

A match has its `page`, counted from 0, and `rects`, one box for each line, in page units. A quote that is not in the
document comes back with no matches.

## Read what is at a place

Ask for the words inside a box on a page.

```sh
curl -s "localhost:8787/api/documents/$ID/pages/0/region?x=72&y=100&width=200&height=40"
```

## Look at a page

Ask for a page as an image. `scale` is how many pixels one page unit takes.

```sh
curl -s "localhost:8787/api/documents/$ID/pages/0/image?scale=2" -o page.webp
```

To look closer, ask for one box of the page. It is drawn at exactly the scale you ask for, up to 64.

```sh
curl -s "localhost:8787/api/documents/$ID/pages/0/image?scale=8&x=72&y=100&width=200&height=40" -o part.webp
```

## Check a place by looking at it

Ask for a page with marks drawn into it. With `quote`, every place each quote occurs on that page is marked and
numbered by the quote's order.

```sh
curl -s "localhost:8787/api/documents/$ID/pages/0/marked?quote=hourly%20rate&quote=Schedule%20B" -o marked.webp
```

To draw marks of your own, post them. A mark is one or more boxes, and optionally a tone, a colour and a number.

```sh
curl -s -X POST "localhost:8787/api/documents/$ID/pages/0/marked" \
  -H 'Content-Type: application/json' \
  -d '{"marks":[{"rects":[{"x":72,"y":100,"width":200,"height":14}],"tone":"removed","label":1}]}' \
  -o marked.webp
```

The `Pagemark-Scale` header says how many pixels one page unit took. Divide a position in the image by it to get a
place on the page. The `Pagemark-Marks` header says how many marks were drawn, which is 0 when no quote was found on
that page.

## Compare two documents

```sh
curl -s "localhost:8787/api/compare?before=$EARLIER&after=$ID&by=paragraph"
```

`by=paragraph` tells each paragraph that differs, with its wording and its place in both documents. Leave it out to
get each run of words that differs.

## List what a reader cannot see

```sh
curl -s localhost:8787/api/documents/$ID/hidden
```

Each entry is a stretch of hidden words, with its page, its boxes, its text and whether it is `unseen` or `tiny`.
The document's outline also carries `hiddenWords` on each page that has any.

## When a request is refused

A refusal is JSON with `error`, a sentence that says what was wrong.

| Status | Means |
|---|---|
| 400 | The request makes no sense, such as a box with no width |
| 404 | The document or the page is not there |
| 413 | The upload or the request is larger than the server allows |
| 415 | The file is not a PDF, PNG or JPEG |
| 504 | The engine took too long on a page and was stopped |

## Related

- [HTTP API](../reference/http-api.md) lists every endpoint, parameter and answer.
- [Server settings](../reference/server-settings.md#limits) gives the limits behind the refusals.
- Return to the [documentation map](../../README.md#documentation).
