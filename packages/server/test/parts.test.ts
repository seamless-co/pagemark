import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";

import type { Box, Reading } from "pagemark-core";
import { openPdf } from "pagemark-engine";
import type { OcrEngine } from "pagemark-reader";
import sharp from "sharp";

import { createApp, createDocuments, type Store } from "../src/index.ts";

const OUT = path.resolve(import.meta.dirname, "../../../fixtures/out");
/** NOTE: how many times closer a part must be to the whole picture where it belongs than a few pixels to the side. */
const TIMES_CLOSER = 3;
const PIXELS_OVER = 6;

const readsNothing: OcrEngine = { name: "nothing", recognize: async () => [], close: async () => undefined };

function server() {
  const kept = new Map<string, Map<string, Uint8Array>>();
  const store: Store = {
    ids: async () => [...kept.keys()],
    get: async (id, key) => kept.get(id)?.get(key) ?? null,
    put: async (id, key, bytes) => {
      const pieces = kept.get(id) ?? new Map<string, Uint8Array>();
      pieces.set(key, bytes);
      kept.set(id, pieces);
    },
  };
  const app = createApp(createDocuments({ store, openPdf, ocr: readsNothing }));
  return { app, keysOf: (id: string) => [...(kept.get(id)?.keys() ?? [])].sort() };
}

type App = ReturnType<typeof createApp>;

async function upload(app: App, name: string, bytes?: Uint8Array): Promise<Reading> {
  const added = await app.request(`/api/documents?name=${name}`, { method: "POST", body: bytes ? new Uint8Array(bytes) : await readFile(path.join(OUT, name)) });
  assert.equal(added.status, 201, await added.clone().text());
  const { id } = (await added.json()) as { id: string };
  for (;;) {
    const reading = (await (await app.request(`/api/documents/${id}/reading`)).json()) as Reading;
    if (reading.status !== "reading") return reading;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function partUrl(id: string, page: number, scale: number, box: Partial<Box>): string {
  const sides = Object.entries(box)
    .map(([side, value]) => `${side}=${value}`)
    .join("&");
  return `/api/documents/${id}/pages/${page}/image?scale=${scale}&${sides}`;
}

type Pixels = { data: Buffer; width: number; height: number };

async function pixelsOf(picture: Uint8Array, cut?: { left: number; top: number; width: number; height: number }): Promise<Pixels> {
  const decoded = cut ? sharp(picture).extract(cut) : sharp(picture);
  const { data, info } = await decoded.removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

function distance(first: Pixels, second: Pixels): number {
  assert.deepEqual([first.width, first.height], [second.width, second.height]);
  let total = 0;
  for (let at = 0; at < first.data.length; at += 1) total += Math.abs((first.data[at] ?? 0) - (second.data[at] ?? 0));
  return total / first.data.length;
}

function hasInkAndPaper({ data }: Pixels): boolean {
  let darkest = 255;
  let lightest = 0;
  for (const level of data) {
    darkest = Math.min(darkest, level);
    lightest = Math.max(lightest, level);
  }
  return darkest < 80 && lightest > 200;
}

/** NOTE: both pictures are compressed with loss, so they are held to being far closer where the part belongs than a few pixels to either side. */
async function assertPartOfWhole(part: Uint8Array, whole: Uint8Array, place: { left: number; top: number; width: number; height: number }, what: string): Promise<void> {
  const drawn = await pixelsOf(part);
  assert.deepEqual([drawn.width, drawn.height], [place.width, place.height], `${what}: the picture is the size of the box at that scale`);
  assert.ok(hasInkAndPaper(drawn), `${what}: there are words in what was drawn`);
  const here = distance(drawn, await pixelsOf(whole, place));
  for (const over of [-PIXELS_OVER, PIXELS_OVER]) {
    const beside = distance(drawn, await pixelsOf(whole, { ...place, left: place.left + over }));
    const below = distance(drawn, await pixelsOf(whole, { ...place, top: place.top + over }));
    assert.ok(here * TIMES_CLOSER < Math.min(beside, below), `${what}: ${here.toFixed(2)} apart where it belongs, ${beside.toFixed(2)} beside and ${below.toFixed(2)} below`);
  }
}

test("a box of a page is drawn alone, as the whole page's picture has it", async () => {
  const { app } = server();
  const agreement = await upload(app, "agreement-digital.pdf");
  for (const page of [0, 3]) {
    const whole = new Uint8Array(await (await app.request(`/api/documents/${agreement.id}/pages/${page}/image?scale=2`)).arrayBuffer());
    const response = await app.request(partUrl(agreement.id, page, 2, { x: 48, y: 64, width: 256, height: 128 }));
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal(response.headers.get("Content-Type"), "image/webp");
    assert.match(response.headers.get("Cache-Control") ?? "", /immutable/);
    await assertPartOfWhole(new Uint8Array(await response.arrayBuffer()), whole, { left: 96, top: 128, width: 512, height: 256 }, `page ${page + 1}`);
  }
});

test("a small box is drawn far sharper than any whole page is", async () => {
  const { app } = server();
  const agreement = await upload(app, "agreement-digital.pdf");
  const word = agreement.pages[0]?.words[0];
  assert.ok(word);
  const response = await app.request(partUrl(agreement.id, 0, 32, { x: word.box.x, y: word.box.y - 2, width: 16, height: 16 }));
  assert.equal(response.status, 200, await response.clone().text());
  const drawn = await pixelsOf(new Uint8Array(await response.arrayBuffer()));
  assert.deepEqual([drawn.width, drawn.height], [512, 512]);
  assert.ok(hasInkAndPaper(drawn));
});

test("a part of a page is drawn when asked for and not kept", async () => {
  const { app, keysOf } = server();
  const agreement = await upload(app, "agreement-digital.pdf");
  const before = keysOf(agreement.id);
  for (const column of [0, 1, 2, 3]) {
    const response = await app.request(partUrl(agreement.id, 0, 8, { x: column * 64, y: 64, width: 64, height: 64 }));
    assert.equal(response.status, 200);
  }
  assert.deepEqual(keysOf(agreement.id), before, "however many parts are asked for, the store holds what it held");
});

test("a box of a photograph is cut from the picture as it is seen", async () => {
  const { app } = server();
  const upright = await readFile(path.join(OUT, "invoice-photo.jpg"));
  const photo = await upload(app, "invoice-photo.jpg");
  const size = photo.pages[0];
  assert.ok(size);
  const box = { x: Math.round(size.width * 0.25), y: Math.round(size.height * 0.2), width: 400, height: 300 };
  const whole = await sharp(upright).rotate().webp({ lossless: true }).toBuffer();

  const same = await app.request(partUrl(photo.id, 0, 1, box));
  assert.equal(same.status, 200, await same.clone().text());
  await assertPartOfWhole(new Uint8Array(await same.arrayBuffer()), whole, { left: box.x, top: box.y, width: 400, height: 300 }, "at the picture's own size");

  const smaller = await app.request(partUrl(photo.id, 0, 0.5, box));
  assert.deepEqual(await sharp(new Uint8Array(await smaller.arrayBuffer())).metadata().then(({ width, height }) => [width, height]), [200, 150]);

  /** NOTE: a camera held sideways stores the picture lying down with a note to turn it; a page's units are those of the picture once turned. */
  const lyingDown = await sharp(upright).rotate(90).withMetadata({ orientation: 8 }).jpeg({ quality: 95 }).toBuffer();
  const turned = await upload(app, "invoice-turned.jpg", lyingDown);
  assert.deepEqual([turned.pages[0]?.width, turned.pages[0]?.height], [size.width, size.height], "the page is as wide and as tall as the picture is seen");
  const fromTurned = await app.request(partUrl(turned.id, 0, 1, box));
  assert.equal(fromTurned.status, 200, await fromTurned.clone().text());
  await assertPartOfWhole(new Uint8Array(await fromTurned.arrayBuffer()), whole, { left: box.x, top: box.y, width: 400, height: 300 }, "from a picture stored lying down");
});

test("a part that cannot be drawn is refused with the reason", async () => {
  const { app } = server();
  const agreement = await upload(app, "agreement-digital.pdf");
  const page = agreement.pages[0];
  assert.ok(page);
  const refused = async (url: string, status: number, reason: RegExp) => {
    const response = await app.request(url);
    assert.equal(response.status, status, url);
    assert.match(((await response.json()) as { error: string }).error, reason, url);
  };
  const box = { x: 48, y: 64, width: 64, height: 64 };

  await refused(partUrl(agreement.id, 0, 8, { x: 48, y: 64, width: 64 }), 400, /x, y, width and height/);
  await refused(partUrl(agreement.id, 0, 8, { ...box, width: 0 }), 400, /above 0/);
  await refused(partUrl(agreement.id, 0, 0, box), 400, /scale/);
  await refused(partUrl(agreement.id, 0, 65, box), 400, /up to 64/);
  await refused(partUrl(agreement.id, 0, 8, { ...box, x: page.width - 10 }), 400, /outside the page/);
  await refused(partUrl(agreement.id, 0, 8, { ...box, y: -5 }), 400, /outside the page/);
  await refused(partUrl(agreement.id, 0, 16, { x: 0, y: 0, width: page.width, height: page.height }), 400, /megapixels/);
  await refused(partUrl(agreement.id, 9, 8, box), 404, /No page 9/);
  await refused(partUrl("nothing", 0, 8, box), 404, /./);

  const atTheEdge = await app.request(partUrl(agreement.id, 0, 8, { x: page.width - 20, y: page.height - 30, width: 20, height: 30 }));
  assert.equal(atTheEdge.status, 200, "a box that ends where the page ends is drawn");
});
