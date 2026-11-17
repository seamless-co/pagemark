import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, test } from "vitest";

import { type Box, compareReadings, findQuote, fold, lineAt, type Match, type PageReading, readRegion } from "pagemark-core";

import { openPdf } from "pagemark-engine";
import { tesseractEngine } from "pagemark-ocr-tesseract";
import type { Converter } from "pagemark-reader";
import { readDocument, type ReadOptions, UnreadableFile } from "pagemark-reader/pipeline";
import { PDFDocument, StandardFonts } from "pdf-lib";

const OUT = path.resolve(import.meta.dirname, "../../../fixtures/out");
/** NOTE: how far, in page units, an OCR box may sit from the same words' box in the digital original. */
const OCR_TOLERANCE = 4;

const ocr = tesseractEngine();
afterAll(() => ocr.close());

const cache = new Map<string, Promise<PageReading[]>>();
function read(name: string, options: Partial<ReadOptions> = {}): Promise<PageReading[]> {
  const key = `${name} ${JSON.stringify(options)}`;
  let pages = cache.get(key);
  if (!pages) {
    pages = readFile(path.join(OUT, name)).then(async (bytes) => (await readDocument(bytes, { openPdf, ocr, ...options })).pages);
    cache.set(key, pages);
  }
  return pages;
}

function middle(box: Box): { x: number; y: number } {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

function assertSamePlaces(actual: Match[], expected: Match[], quote: string): void {
  assert.equal(actual.length, expected.length, `"${quote}" occurs as often`);
  actual.forEach((match, index) => {
    const wanted = expected[index];
    assert.ok(wanted, `"${quote}" has occurrence ${index}`);
    assert.equal(match.page, wanted.page, `"${quote}" is on the same page`);
    const [a, b] = [match.rects[0], wanted.rects[0]];
    assert.ok(a && b);
    const [at, want] = [middle(a), middle(b)];
    assert.ok(Math.abs(at.x - want.x) <= OCR_TOLERANCE && Math.abs(at.y - want.y) <= OCR_TOLERANCE, `"${quote}" #${index} sits at ${JSON.stringify(at)}, wanted ${JSON.stringify(want)}`);
  });
}

test("folding ignores case, accents, punctuation and spacing but keeps every letter", () => {
  assert.equal(fold("Registered—\nNURSE"), "registerednurse");
  assert.equal(fold("São  Paulo, n.º 12"), "saopaulono12");
  assert.notEqual(fold("Lakeside"), fold("Lakesicle"));
});

test("a made-up file carries no date, so it is the same file on every run", async () => {
  for (const name of await readdir(OUT)) {
    if (!name.endsWith(".pdf")) continue;
    const text = (await readFile(path.join(OUT, name))).toString("latin1");
    assert.ok(!/\/(CreationDate|ModDate)\b/.test(text), `${name} has a date stamped into it`);
  }
});

test("a digital page is read from its text layer", async () => {
  const pages = await read("invoice-digital.pdf");
  assert.equal(pages[0]?.source, "layer");
  assert.equal(findQuote(pages, "invoice number: INV-2041").length, 2);
  assert.equal(findQuote(pages, "harbor & pine supply co").length, 1);
  assert.equal(findQuote(pages, "not on this page").length, 0);
});

test("a page stored turned is boxed as a reader sees it", async () => {
  const page = (await read("agreement-digital.pdf"))[3];
  assert.ok(page);
  assert.deepEqual([page.width, page.height], [792, 612]);
  const [match] = findQuote([page], "hourly rate");
  const rect = match?.rects[0];
  assert.ok(rect && rect.width > rect.height, "the words run left to right");
  assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= page.width && rect.y + rect.height <= page.height);
});

test("a garbled text layer is caught and the page is read by OCR in the same places", async () => {
  const garbled = await read("invoice-garbled.pdf");
  const digital = await read("invoice-digital.pdf");
  assert.equal(garbled[0]?.source, "ocr");
  assert.equal(garbled[0]?.sourceReason, "garbled text layer");
  for (const quote of ["Harbor & Pine Supply", "Quarterly bookkeeping review", "Riley Sample"]) {
    assertSamePlaces(findQuote(garbled, quote), findQuote(digital, quote), quote);
  }
});

test("a scan is read by OCR in the same places as its digital original", async () => {
  const scan = await read("agreement-scan.pdf");
  const digital = await read("agreement-digital.pdf");
  assert.deepEqual(
    scan.map((page) => [page.source, page.sourceReason]),
    digital.map(() => ["ocr", "no text layer"]),
  );
  for (const quote of ["hourly rate", "twelve months", "Schedule B", "seventy-two hours"]) {
    assertSamePlaces(findQuote(scan, quote), findQuote(digital, quote), quote);
  }
});

test("inside a word read by OCR, a mark ends where the letters do", async () => {
  const beforePunctuation: number[] = [];
  const inside: number[] = [];
  for (const [scanned, original] of [
    ["agreement-scan.pdf", "agreement-digital.pdf"],
    ["invoice-garbled.pdf", "invoice-digital.pdf"],
  ] as const) {
    const [scan, digital] = [await read(scanned), await read(original)];
    scan.forEach((page, index) => {
      for (const word of page.words) {
        const letters = [...word.text].length;
        const twin = digital[index]?.words.find((other) => other.text === word.text && Math.abs(other.box.x - word.box.x) < OCR_TOLERANCE && Math.abs(other.box.y - word.box.y) < OCR_TOLERANCE + 2);
        if (page.source !== "ocr" || !twin?.edges || letters < 2) continue;
        assert.equal(word.edges?.length, letters + 1, `"${word.text}" has a boundary for every letter`);
        for (let at = 1; at < letters; at += 1) inside.push(Math.abs((word.edges?.[at] ?? 0) - (twin.edges[at] ?? 0)));
        const lettersOnly = [...word.text.replace(/[^\p{L}\p{N}]+$/u, "")].length;
        if (lettersOnly > 0 && lettersOnly < letters) beforePunctuation.push(Math.abs((word.edges?.[lettersOnly] ?? 0) - (twin.edges[lettersOnly] ?? 0)));
      }
    });
  }
  assert.ok(beforePunctuation.length > 50 && inside.length > 2000, "enough words were compared to mean something");
  const worst = Math.max(...beforePunctuation);
  assert.ok(worst <= 2, `a mark that stops before a word's punctuation is at most ${worst.toFixed(2)} units off`);
  const far = inside.filter((error) => error > 1.5).length / inside.length;
  assert.ok(far <= 0.08, `${(far * 100).toFixed(1)}% of the boundaries inside words are more than 1.5 units off`);
});

test("words a reader cannot see are still read, and each says why it cannot be seen", async () => {
  const [page] = await read("resume-hidden.pdf");
  assert.ok(page);
  assert.equal(page.source, "layer");
  const hiddenIn = (quote: string) => {
    const [match] = findQuote([page], quote);
    assert.ok(match, `"${quote}" is read`);
    return page.words.slice(match.firstWord, match.lastWord + 1).map((word) => word.hidden ?? "seen");
  };
  assert.deepEqual(hiddenIn("kubernetes rust golang leadership"), ["unseen", "unseen", "unseen", "unseen"], "white on white");
  assert.deepEqual(hiddenIn("almost white words"), ["unseen", "unseen", "unseen"], "so pale it might as well be white");
  assert.deepEqual(hiddenIn("expert ninja rockstar"), ["unseen", "unseen", "unseen"], "marked not to be painted");
  assert.deepEqual(hiddenIn("certified scrum oracle"), ["unseen", "unseen", "unseen"], "painted over");
  assert.deepEqual(hiddenIn("offpage keywords here"), ["unseen", "unseen", "unseen"], "off the edge of the page");
  assert.deepEqual(hiddenIn("synergy blockchain quantum"), ["tiny", "tiny", "tiny"], "too small to read");
  assert.deepEqual(hiddenIn("References available on request."), ["seen", "seen", "seen", "seen"], "grey, and readable");
  assert.deepEqual(hiddenIn("Riley Sample"), ["seen", "seen"]);
  assert.deepEqual(hiddenIn("Introduced contract tests across 12 services."), ["seen", "seen", "seen", "seen", "seen", "seen"]);

  const hidden = page.words.filter((word) => word.hidden).length;
  assert.equal(hidden, 19, "and nothing else on the page is taken for hidden");
  assert.equal(page.hiddenWords, 19, "the page says how many, for a caller that has not fetched its words");
});

test("no word of an ordinary file is taken for hidden", async () => {
  for (const name of ["invoice-digital.pdf", "agreement-digital.pdf", "newsletter-two-columns.pdf", "resume-before.pdf", "resume-after.pdf", "agreement-long.pdf"]) {
    const pages = await read(name);
    assert.deepEqual(
      pages.flatMap((page) => page.words.filter((word) => word.hidden).map((word) => `${word.text} on page ${page.index + 1}`)),
      [],
      name,
    );
    assert.ok(pages.every((page) => page.hiddenWords === undefined && page.sourceReason === undefined), name);
  }
});

test("a scan that carries an earlier OCR's words says so, and is believed unless asked otherwise", async () => {
  const digital = await read("agreement-digital.pdf");
  const kept = await read("agreement-scan-layer.pdf");
  assert.deepEqual(
    kept.map((page) => [page.source, page.sourceReason]),
    digital.map(() => ["layer", "written by an earlier OCR"]),
  );
  assert.ok(
    kept.every((page) => page.words.every((word) => !word.hidden)),
    "its words are not hidden: a reader sees them in the picture",
  );
  for (const quote of ["hourly rate", "twelve months", "Schedule B"]) assertSamePlaces(findQuote(kept, quote), findQuote(digital, quote), quote);
  const misread = "written notice before the end";
  assert.equal(findQuote(digital, misread).length, 2);
  assert.equal(findQuote(kept, misread).length, 0, "what the earlier OCR misread stays misread");

  const reread = await read("agreement-scan-layer.pdf", { scanLayers: "reread" });
  assert.deepEqual(
    reread.map((page) => [page.source, page.sourceReason]),
    digital.map(() => ["ocr", "earlier OCR's text layer set aside"]),
  );
  assertSamePlaces(findQuote(reread, misread), findQuote(digital, misread), misread);

  const scan = await read("agreement-scan.pdf", { scanLayers: "reread" });
  assert.deepEqual(
    scan.map((page) => page.sourceReason),
    digital.map(() => "no text layer"),
    "a scan with no words of its own is read by OCR either way",
  );
});

test("a sentence that runs over a page break is found as one quote", async () => {
  const letter = await read("letter-page-breaks.pdf");
  const [numbered, ...more] = findQuote(letter, "the pilot should continue through the winter season before any decision");
  assert.equal(more.length, 0);
  assert.ok(numbered?.continued, "over the lone page number at the top of the second page");
  assert.deepEqual([numbered.page, numbered.continued.page], [0, 1]);
  const [plain] = findQuote(letter, "until then the current arrangement stays as it is");
  assert.ok(plain?.continued, "and over a break with nothing in between");
  assert.deepEqual([plain.page, plain.continued.page], [1, 2]);

  const report = await read("report-page-breaks.pdf");
  const [grew, ...others] = findQuote(report, "Revenue from recurring contracts grew by eleven percent over the previous quarter");
  assert.equal(others.length, 0);
  assert.ok(grew?.continued, "over the foot of one page and the heading of the next");
  assert.deepEqual([grew.page, grew.continued.page], [0, 1]);
  const foot = report[0]?.lines.at(-1);
  const heading = report[1]?.lines[0];
  assert.ok(foot && heading);
  assert.ok(
    grew.rects.every((rect) => rect.y + rect.height < foot.box.y),
    "its first part stops above the foot",
  );
  assert.ok(
    grew.continued.rects.every((rect) => rect.y > heading.box.y + heading.box.height),
    "and its second starts below the heading",
  );
  const [ships] = findQuote(report, "depends on whether the payroll module ships");
  assert.deepEqual([ships?.page, ships?.continued?.page], [1, 2]);

  assert.deepEqual(
    findQuote(report, "Page 2 of 3").map((match) => [match.page, match.continued === undefined]),
    [
      [1, true],
      [2, true],
    ],
    "what stands at the foot of a page is still found there, once",
  );
  assert.equal(findQuote(report, "Quarterly report").length, 3);
});

test("a photographed page is read by OCR", async () => {
  const pages = await read("invoice-photo.jpg");
  assert.equal(pages.length, 1);
  assert.equal(pages[0]?.source, "ocr");
  assert.equal(findQuote(pages, "Payroll reconciliation").length, 1);
  assert.equal(findQuote(pages, "INV-2041").length, 2);
  for (const match of findQuote(pages, "INV-2041")) {
    const word = pages[match.page]?.words[match.firstWord];
    const [rect] = match.rects;
    assert.ok(word && rect && rect.height <= word.box.height * 1.5, `a mark on a sloping line is as tall as its word: ${rect?.height} against ${word?.box.height}`);
  }
});

test("lines stay inside their column, and a quote is found across a line break", async () => {
  const page = (await read("newsletter-two-columns.pdf"))[0];
  assert.ok(page);
  const gutter = 306;
  const body = page.lines.slice(1);
  assert.ok(body.length > 20);
  for (const line of body) {
    const isLeft = line.box.x + line.box.width < gutter;
    const isRight = line.box.x > gutter;
    assert.ok(isLeft || isRight, `line at y ${line.box.y} crosses the gutter`);
  }
  const upper = body[3];
  const lower = body[4];
  assert.ok(upper && lower);
  const quote = `${page.words[upper.lastWord]?.text} ${page.words[lower.firstWord]?.text} ${page.words[lower.firstWord + 1]?.text}`;
  const wrapped = findQuote([page], quote).find((match) => match.rects.length === 2);
  assert.ok(wrapped, `"${quote}" is found over two lines`);
});

test("a point finds its line and a box reads the words inside it", async () => {
  const page = (await read("invoice-digital.pdf"))[0];
  assert.ok(page);
  const [match] = findQuote([page], "Riley Sample");
  const rect = match?.rects[0];
  assert.ok(rect);
  const at = middle(rect);
  const line = lineAt(page, at.x, at.y);
  assert.ok(line !== null);
  assert.equal(page.words.slice(page.lines[line]?.firstWord, (page.lines[line]?.lastWord ?? 0) + 1).map((word) => word.text).join(" "), "Riley Sample");
  const region = readRegion(page, { x: rect.x - 2, y: rect.y - 2, width: 200, height: 46 });
  assert.equal(region.text, "Riley Sample\nHarbor & Pine Supply Co.\nriley.sample@example.com");
});

test("two versions of a resume differ only where they were edited", async () => {
  const before = await read("resume-before.pdf");
  const after = await read("resume-after.pdf");
  const changes = compareReadings(before, after);
  const has = (kind: string, beforeText: string, afterText: string) =>
    changes.some((change) => change.kind === kind && change.beforeText.includes(beforeText) && change.afterText.includes(afterText));
  assert.ok(has("added", "", "and ledger"), "the summary gained two words");
  assert.ok(has("changed", "5", "8"), "the team size changed");
  assert.ok(has("changed", "service.", "cutting invoice errors by 40%."), "the first bullet gained a result");
  assert.ok(has("removed", "Maintained legacy cron jobs.", ""), "a bullet was removed");
  assert.ok(has("added", "", "Introduced contract tests across 12 services."), "a bullet was added");
  assert.ok(has("added", "", "TypeScript,"), "a skill was added");
  assert.ok(changes.length <= 8, `${changes.length} changes for six edits`);
  for (const change of changes) {
    assert.ok(!`${change.beforeText} ${change.afterText}`.includes("Riley Sample"), "an untouched line is never reported");
    for (const span of [...change.before, ...change.after]) assert.ok(span.rects.length > 0, "every change can be drawn");
  }
  assert.deepEqual(compareReadings(before, before), []);
});

test("a file the reader cannot open goes through the converter it was handed", async () => {
  const note = new TextEncoder().encode("Riley Sample approved the quarterly review.");
  const converter: Converter = {
    accepts: (_bytes, name) => name.endsWith(".txt"),
    toPdf: async (bytes) => {
      const pdf = await PDFDocument.create();
      const font = await pdf.embedFont(StandardFonts.Helvetica);
      pdf.addPage([612, 792]).drawText(new TextDecoder().decode(bytes), { x: 72, y: 700, size: 12, font });
      return pdf.save();
    },
  };
  const read = await readDocument(note, { openPdf, ocr, converter, name: "note.txt" });
  assert.equal(read.kind, "pdf");
  assert.ok(read.rendition, "the PDF the pages came from is handed back, to draw pictures from");
  assert.equal(findQuote(read.pages, "approved the quarterly review").length, 1);
  await assert.rejects(readDocument(note, { openPdf, ocr, name: "note.txt" }), UnreadableFile);
  await assert.rejects(readDocument(note, { openPdf, ocr, converter, name: "note.bin" }), UnreadableFile);
});
