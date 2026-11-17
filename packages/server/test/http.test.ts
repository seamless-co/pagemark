import assert from "node:assert/strict";
import { test } from "vitest";

import { type Box, type Change, type Match, type ParagraphChange, paragraphs, type Reading } from "pagemark-core";
import { openPdf } from "pagemark-engine";
import type { OcrEngine } from "pagemark-reader";
import sharp from "sharp";

import { createApp, createDocuments, numberPlace } from "../src/index.ts";

import { memoryStore, upload } from "./support.ts";

/** NOTE: how far a colour channel may drift, on average, where nothing was drawn: the picture is compressed a second time. */
const UNTOUCHED = 4;
/** NOTE: how far a colour channel must move, on average, where a mark was drawn. */
const MARKED = 20;

const noOcr: OcrEngine = {
  name: "none",
  recognize: () => Promise.reject(new Error("a digital page must not reach OCR")),
  close: async () => undefined,
};

const app = createApp(createDocuments({ store: memoryStore(), openPdf, ocr: noOcr }));

const invoice = await upload(app, "invoice-digital.pdf");
const page = invoice.pages[0];
assert.ok(page, "the invoice has a first page");
const base = `/api/documents/${invoice.id}/pages/0`;

type Picture = { data: Buffer; width: number; height: number; channels: number };

async function picture(response: Response): Promise<Picture> {
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(response.headers.get("Content-Type"), "image/webp");
  const { data, info } = await sharp(new Uint8Array(await response.arrayBuffer())).raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, channels: info.channels };
}

/** NOTE: the average red, green and blue inside a box given in page units. */
function colour(image: Picture, box: Box, scale: number): [number, number, number] {
  const sum = [0, 0, 0];
  let count = 0;
  for (let y = Math.ceil(box.y * scale); y < Math.floor((box.y + box.height) * scale); y += 1) {
    for (let x = Math.ceil(box.x * scale); x < Math.floor((box.x + box.width) * scale); x += 1) {
      const at = (y * image.width + x) * image.channels;
      for (let channel = 0; channel < 3; channel += 1) sum[channel] = (sum[channel] ?? 0) + (image.data[at + channel] ?? 0);
      count += 1;
    }
  }
  assert.ok(count > 0, "the box covers at least one pixel");
  return [(sum[0] ?? 0) / count, (sum[1] ?? 0) / count, (sum[2] ?? 0) / count];
}

function drift(a: [number, number, number], b: [number, number, number]): number {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
}

/** NOTE: how many pixels inside a box, given in page units, are plainly a different colour in the two pictures. */
function repainted(a: Picture, b: Picture, box: Box, scale: number): number {
  let count = 0;
  for (let y = Math.max(0, Math.ceil(box.y * scale)); y < Math.min(a.height, Math.floor((box.y + box.height) * scale)); y += 1) {
    for (let x = Math.max(0, Math.ceil(box.x * scale)); x < Math.min(a.width, Math.floor((box.x + box.width) * scale)); x += 1) {
      const at = (y * a.width + x) * a.channels;
      const moved = Math.max(...[0, 1, 2].map((channel) => Math.abs((a.data[at + channel] ?? 0) - (b.data[at + channel] ?? 0))));
      if (moved > 60) count += 1;
    }
  }
  return count;
}

function around(box: Box, by: number): Box {
  return { x: box.x - by, y: box.y - by, width: box.width + 2 * by, height: box.height + 2 * by };
}

async function findAll(quote: string): Promise<Match[]> {
  const found = await app.request(`/api/documents/${invoice.id}/find`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ quotes: [quote] }),
  });
  const [entry] = (await found.json()) as Array<{ matches: Match[] }>;
  return entry?.matches ?? [];
}

async function find(quote: string): Promise<Match> {
  const [match] = await findAll(quote);
  assert.ok(match, `"${quote}" is on the invoice`);
  return match;
}

function query(box: Box): string {
  return `x=${box.x}&y=${box.y}&width=${box.width}&height=${box.height}`;
}

async function wordsIn(box: Box): Promise<number> {
  const read = (await (await app.request(`${base}/region?${query(box)}`)).json()) as { wordCount: number };
  return read.wordCount;
}

/** NOTE: a box near the bottom of the page with no words in it, so a colour drawn there is the mark's own. */
async function emptyBox(row: number): Promise<Box> {
  assert.ok(page);
  const box = { x: 80 + row * 200, y: page.height - 30, width: 120, height: 16 };
  assert.equal(await wordsIn(box), 0, "the box chosen for the test is empty");
  return box;
}

test("a box is read over HTTP", async () => {
  const match = await find("Riley Sample");
  const rect = match.rects[0];
  assert.ok(rect);
  const box = { x: rect.x - 1, y: rect.y - 1, width: rect.width + 2, height: rect.height + 2 };
  const response = await app.request(`/api/documents/${invoice.id}/pages/${match.page}/region?${query(box)}`);
  assert.equal(response.status, 200);
  const read = (await response.json()) as { page: number; box: Box; text: string; wordCount: number; rects: Box[] };
  assert.equal(read.text, "Riley Sample");
  assert.equal(read.wordCount, 2);
  assert.equal(read.page, match.page);
  assert.deepEqual(read.box, box);
  assert.equal(read.rects.length, 1);
});

test("a marked page image tints every place a quote occurs on the page and nothing else", async () => {
  const places = (await findAll("Riley Sample")).filter((match) => match.page === 0);
  assert.ok(places.length > 1, "the quote occurs more than once on the page");

  const plain = await picture(await app.request(`${base}/image?scale=2`));
  const response = await app.request(`${base}/marked?scale=2&quote=absent&quote=${encodeURIComponent("Riley Sample")}`);
  assert.equal(response.headers.get("Pagemark-Scale"), "2");
  assert.equal(response.headers.get("Pagemark-Marks"), String(places.length));
  const marked = await picture(response);
  assert.deepEqual([marked.width, marked.height], [plain.width, plain.height]);

  for (const { rects } of places) {
    const rect = rects[0];
    assert.ok(rect);
    const before = colour(plain, rect, 2);
    const after = colour(marked, rect, 2);
    assert.ok(before[2] - after[2] > MARKED, `the words are tinted yellow: blue fell from ${before[2]} to ${after[2]}`);
  }

  const elsewhere = await emptyBox(0);
  assert.ok(drift(colour(plain, elsewhere, 2), colour(marked, elsewhere, 2)) < UNTOUCHED, "the rest of the page is as it was");
});

test("a caller's own marks are drawn in their tone or colour, numbered only when asked", async () => {
  const [red, blue] = [await emptyBox(0), await emptyBox(1)];
  const draw = (label?: number) =>
    app.request(`${base}/marked`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ marks: [{ rects: [red], tone: "removed", label }, { rects: [blue], color: "#0000ff" }] }),
    });
  const response = await draw(7);
  assert.equal(response.headers.get("Pagemark-Marks"), "2");
  assert.equal(response.headers.get("Pagemark-Scale"), "2", "a marked picture is drawn at twice the page's size unless asked otherwise");
  const numbered = await picture(response);
  const unnumbered = await picture(await draw());

  const [r, g, b] = colour(numbered, red, 2);
  assert.ok(r - g > MARKED && r - b > MARKED, `the first mark is red: ${[r, g, b]}`);
  const [r2, , b2] = colour(numbered, blue, 2);
  assert.ok(b2 - r2 > MARKED, `the second mark is blue: ${[r2, b2]}`);

  assert.ok(repainted(numbered, unnumbered, around(red, 14), 2) > 100, "the first mark carries its number beside it");
  assert.equal(repainted(numbered, unnumbered, red, 2), 0, "and the number is not on the mark itself");
  assert.equal(repainted(numbered, unnumbered, around(blue, 14), 2), 0, "the second has none");
});

test("a mark's number keeps off the words when there is room beside the mark", () => {
  const sheet = { width: 600, height: 800 };
  const mark = { x: 100, y: 100, width: 80, height: 12 };
  const above = numberPlace(4, mark, sheet, []);
  assert.equal(above.x, mark.x);
  assert.equal(above.y + above.height, mark.y, "with nothing in the way it sits on top of the mark's left end");

  const lineAbove = { x: 60, y: 86, width: 200, height: 12 };
  const left = numberPlace(4, mark, sheet, [lineAbove]);
  assert.equal(left.x + left.width, mark.x, "a line above sends it to the mark's left");

  const wordBefore = { x: 60, y: 100, width: 38, height: 12 };
  const below = numberPlace(4, mark, sheet, [lineAbove, wordBefore]);
  assert.equal(below.y, mark.y + mark.height, "a word before it as well sends it below");

  const lineBelow = { x: 60, y: 114, width: 200, height: 12 };
  const right = numberPlace(4, mark, sheet, [lineAbove, wordBefore, lineBelow]);
  assert.equal(right.x, mark.x + mark.width, "a line below as well sends it to the mark's right");

  const wordAfter = { x: 182, y: 100, width: 40, height: 12 };
  assert.deepEqual(numberPlace(4, mark, sheet, [lineAbove, wordBefore, lineBelow, wordAfter]), above, "hemmed in on every side, it goes on top");

  const corner = numberPlace(123, { x: 0, y: 0, width: 4, height: 4 }, sheet, []);
  assert.ok(corner.x >= 0 && corner.y >= 0, "at the page's corner it stays on the page");
  assert.ok(numberPlace(123, mark, sheet, []).width > above.width, "a longer number takes a wider place");
});

test("nothing to mark gives the page as it is", async () => {
  const response = await app.request(`${base}/marked?scale=1&quote=absent`);
  assert.equal(response.headers.get("Pagemark-Marks"), "0");
  const marked = await picture(response);
  const plain = await picture(await app.request(`${base}/image?scale=1`));
  assert.deepEqual([marked.width, marked.height], [plain.width, plain.height]);
  assert.ok(page);
  for (const { box } of page.lines) assert.ok(drift(colour(plain, box, 1), colour(marked, box, 1)) < UNTOUCHED, `the line at ${box.y} is as it was`);
  const whole = { x: 0, y: 0, width: page.width, height: page.height };
  assert.ok(drift(colour(plain, whole, 1), colour(marked, whole, 1)) < UNTOUCHED, "and so is the page around them");
});

test("a request that makes no sense is refused with a reason", async () => {
  const post = (url: string, body: string) => app.request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body });
  const box = { x: 10, y: 10, width: 10, height: 10 };
  const refused: Array<[string, Promise<Response> | Response]> = [
    ["a box with a letter for a number", app.request(`${base}/region?x=a&y=1&width=5&height=5`)],
    ["a box with no size", app.request(`${base}/region?x=1&y=1&width=0&height=5`)],
    ["a box with a side missing", app.request(`${base}/region?x=1&y=1&width=5`)],
    ["marks that are not a list", post(`${base}/marked`, JSON.stringify({ marks: "all of them" }))],
    ["a mark with no boxes", post(`${base}/marked`, JSON.stringify({ marks: [{ rects: [] }] }))],
    ["a box given as text", post(`${base}/marked`, JSON.stringify({ marks: [{ rects: [{ ...box, x: "10" }] }] }))],
    ["a tone nobody defined", post(`${base}/marked`, JSON.stringify({ marks: [{ rects: [box], tone: "sparkly" }] }))],
    ["a colour that is not a colour", post(`${base}/marked`, JSON.stringify({ marks: [{ rects: [box], color: 'red"/><script>' }] }))],
    ["a number that is not whole", post(`${base}/marked`, JSON.stringify({ marks: [{ rects: [box], label: 1.5 }] }))],
    ["more marks than a page can hold", post(`${base}/marked`, JSON.stringify({ marks: Array.from({ length: 501 }, () => ({ rects: [box] })) }))],
    ["quotes that are not text", post(`${base}/marked`, JSON.stringify({ quotes: [1, 2] }))],
    ["a body that is not JSON", post(`${base}/marked`, "{ marks: ")],
    ["a scale that is not a number", app.request(`${base}/marked?scale=big&quote=Riley`)],
    ["a search with no quotes", post(`/api/documents/${invoice.id}/find`, JSON.stringify({}))],
  ];
  for (const [what, request] of refused) {
    const response = await request;
    assert.equal(response.status, 400, what);
    const { error } = (await response.json()) as { error: string };
    assert.ok(error.length > 0, `${what} is refused with a reason`);
  }
  const tone = await post(`${base}/marked`, JSON.stringify({ marks: [{ rects: [box], tone: "sparkly" }] }));
  assert.match(((await tone.json()) as { error: string }).error, /removed/, "the refusal names the tones there are");
});

test("a page or a document that is not there is not found", async () => {
  for (const url of [
    `/api/documents/${invoice.id}/pages/99/region?x=1&y=1&width=5&height=5`,
    `/api/documents/${invoice.id}/pages/99/marked?quote=Riley`,
    `/api/documents/${invoice.id}/pages/one/marked?quote=Riley`,
    "/api/documents/nobody/pages/0/region?x=1&y=1&width=5&height=5",
    "/api/documents/nobody/pages/0/marked?quote=Riley",
  ]) {
    assert.equal((await app.request(url)).status, 404, url);
  }
});

test("several quotes are looked for at once, and a document's outline comes first and its words a few pages at a time", async () => {
  const agreement = await upload(app, "agreement-digital.pdf");
  const found = await app.request(`/api/documents/${agreement.id}/find`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ quotes: ["hourly rate", "not in this file"] }) });
  assert.deepEqual(
    ((await found.json()) as Array<{ quote: string; matches: Match[] }>).map((entry) => [entry.quote, entry.matches.length]),
    [
      ["hourly rate", 3],
      ["not in this file", 0],
    ],
    "each quote is answered in the order asked, one found nowhere too",
  );

  const outline = (await (await app.request(`/api/documents/${agreement.id}`)).json()) as Reading;
  assert.deepEqual(
    outline.pages.map((entry) => [entry.width, entry.height, entry.words.length]),
    agreement.pages.map((entry) => [entry.width, entry.height, 0]),
    "the outline carries every page's size and none of its words",
  );
  const pages = (await (await app.request(`/api/documents/${agreement.id}/pages?from=1&count=2`)).json()) as Reading["pages"];
  assert.deepEqual(pages.map((entry) => [entry.index, entry.words.length > 100]), [[1, true], [2, true]], "the pages asked for come with their words");
  assert.deepEqual(pages, agreement.pages.slice(1, 3), "the same words the whole reading has");
});

test("what a document hides is listed with where and why, and its outline says how much", async () => {
  const hidden = await upload(app, "resume-hidden.pdf");
  const response = await app.request(`/api/documents/${hidden.id}/hidden`);
  assert.equal(response.status, 200);
  const runs = (await response.json()) as Array<{ page: number; text: string; hidden: string; rects: Box[] }>;
  assert.deepEqual(
    runs.map((run) => [run.text, run.hidden]),
    [
      ["kubernetes rust golang leadership", "unseen"],
      ["almost white words", "unseen"],
      ["synergy blockchain quantum", "tiny"],
      ["expert ninja rockstar", "unseen"],
      ["certified scrum oracle", "unseen"],
      ["offpage keywords here", "unseen"],
    ],
  );
  assert.ok(runs.every((run) => run.page === 0 && run.rects.length === 1));

  const outline = (await (await app.request(`/api/documents/${hidden.id}`)).json()) as Reading;
  assert.equal(outline.pages[0]?.hiddenWords, 19);
  assert.equal(outline.pages[0]?.words.length, 0);

  assert.deepEqual(await (await app.request(`/api/documents/${invoice.id}/hidden`)).json(), [], "a document that hides nothing has an empty list");
  assert.equal((await app.request("/api/documents/nobody/hidden")).status, 404);

  const marked = await app.request(`/api/documents/${hidden.id}/pages/0/marked`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ marks: runs.filter((run) => run.rects[0] && run.rects[0].x >= 0).map((run, order) => ({ rects: run.rects, tone: "hidden", label: order + 1 })) }),
  });
  assert.equal(marked.headers.get("Pagemark-Marks"), "5", "and each place can be drawn into a page image for a caller to look at");
});

test("a quote over a page break is answered with both parts, and each page's image carries its part", async () => {
  const letter = await upload(app, "letter-page-breaks.pdf");
  const quote = "should continue through the winter season";
  const found = await app.request(`/api/documents/${letter.id}/find`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ quotes: [quote] }) });
  const [entry] = (await found.json()) as Array<{ matches: Match[] }>;
  assert.equal(entry?.matches.length, 1);
  assert.deepEqual([entry?.matches[0]?.page, entry?.matches[0]?.continued?.page], [0, 1]);
  for (const pageIndex of [0, 1]) {
    const marked = await app.request(`/api/documents/${letter.id}/pages/${pageIndex}/marked?quote=${encodeURIComponent(quote)}`);
    assert.equal(marked.headers.get("Pagemark-Marks"), "1", `page ${pageIndex + 1} carries its part of the quote`);
  }
  const elsewhere = await app.request(`/api/documents/${letter.id}/pages/2/marked?quote=${encodeURIComponent(quote)}`);
  assert.equal(elsewhere.headers.get("Pagemark-Marks"), "0");
});

test("two versions are compared by paragraph, each difference with both wordings and both places", async () => {
  const [before, after] = [await upload(app, "profile-before.pdf"), await upload(app, "profile-after.pdf")];
  const told = paragraphs(before.pages[0] ?? assert.fail("the page was read"));
  assert.equal(told.length, 22, "the page's paragraphs are told apart: headings, a heading with its dates, list items, labelled lines");
  assert.deepEqual(
    told.filter((paragraph) => paragraph.heading).map((paragraph) => paragraph.text),
    ["Morgan Example", "SUMMARY", "EXPERIENCE", "SKILLS", "EDUCATION"],
    "the title and the section headings are known for headings; a heading with its dates, a list item and a labelled line are not",
  );

  const response = await app.request(`/api/compare?before=${before.id}&after=${after.id}&by=paragraph`);
  assert.equal(response.status, 200);
  const changes = (await response.json()) as ParagraphChange[];
  assert.deepEqual(
    changes.map((change) => [change.kind, change.before.text.slice(0, 44), change.after.text.slice(0, 44)]),
    [
      ["changed", "Platform engineer with nine years building i", "Platform engineer with nine years building i"],
      ["changed", "Harbor & Pine Supply Co., Principal Engineer", "Harbor & Pine Supply Co., Principal Engineer"],
      ["changed", "Raised invoice match accuracy to 97% by chec", "Reached 97% match accuracy on supplier invoi"],
      ["removed", "Wrote the runbook for month-end close", ""],
      ["added", "", "Cut the month-end close from five days to tw"],
      ["changed", "Kept the legacy tariff importer alive throug", "Kept the legacy tariff importer alive throug"],
      ["moved", "Messaging: Kafka, outbox tables, idempotent ", "Messaging: Kafka, outbox tables, idempotent "],
      ["changed", "Practices: runbooks, blameless reviews, pair", "Practices: runbooks, blameless reviews, pair"],
    ],
  );
  const words = (side: ParagraphChange["before"]) => side.spans.map((span) => span.text);
  const [, heading, reworded, , , swapped, moved] = changes;
  assert.deepEqual([words(heading?.before ?? assert.fail()), words(heading?.after ?? assert.fail())], [["2031"], ["2032"]], "a heading with its dates at the far edge is one line of one paragraph");
  assert.equal(reworded?.before.text, "Raised invoice match accuracy to 97% by checking every rule change against a sample set");
  assert.equal(reworded?.after.text, "Reached 97% match accuracy on supplier invoices with typed rules and a sample set checking every rule change");
  assert.ok((reworded?.before.spans.length ?? 0) >= 2, "a reworded sentence is one difference though its words differ in several places");
  assert.deepEqual([words(swapped?.before ?? assert.fail()), words(swapped?.after ?? assert.fail())], [["two"], ["three"]], "a list item that moved and changed says what changed");
  assert.ok((swapped?.before.paragraphs[0]?.box.y ?? 0) > (swapped?.after.paragraphs[0]?.box.y ?? 0), "and where it was and is: lower before, higher now");
  assert.deepEqual([moved?.before.spans, moved?.after.spans, moved?.before.paragraphs.length, moved?.after.paragraphs.length], [[], [], 1, 1]);
  assert.ok((moved?.before.paragraphs[0]?.box.y ?? 0) < (moved?.after.paragraphs[0]?.box.y ?? 0));

  const byWords = (await (await app.request(`/api/compare?before=${before.id}&after=${after.id}`)).json()) as Change[];
  assert.ok(byWords.length > changes.length, "the same differences by words are more, and smaller");
  assert.deepEqual(
    byWords.filter((change) => change.kind === "moved").map((change) => change.beforeText),
    ["Messaging: Kafka, outbox tables, idempotent consumers"],
  );
  assert.deepEqual((await (await app.request(`/api/compare?before=${before.id}&after=${after.id}&by=word`)).json()) as Change[], byWords);

  const refused = await app.request(`/api/compare?before=${before.id}&after=${after.id}&by=sentence`);
  assert.equal(refused.status, 400);
  assert.match(((await refused.json()) as { error: string }).error, /`word` or `paragraph`/);
});

test("two versions of a resume compared by words differ in six places", async () => {
  const [before, after] = [await upload(app, "resume-before.pdf"), await upload(app, "resume-after.pdf")];
  const changes = (await (await app.request(`/api/compare?before=${before.id}&after=${after.id}`)).json()) as Change[];
  assert.equal(changes.length, 6);
});
