import assert from "node:assert/strict";
import { test } from "vitest";

import { openPdf } from "pagemark-engine";
import { EngineStopped, type OcrEngine, type PdfEngine } from "pagemark-reader";

import { createApp, createDocuments, type DocumentsOptions } from "../src/index.ts";

import { fixture, memoryStore, settled, upload } from "./support.ts";

/** NOTE: an OCR that reads nothing, slowly, and counts how many pages it was asked for and how many at the same moment. */
function countingOcr(waitMs = 0): OcrEngine & { calls: number; mostAtOnce: number } {
  let running = 0;
  const ocr = {
    name: "counting",
    calls: 0,
    mostAtOnce: 0,
    async recognize() {
      ocr.calls += 1;
      running += 1;
      ocr.mostAtOnce = Math.max(ocr.mostAtOnce, running);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      running -= 1;
      return [];
    },
    close: async () => undefined,
  };
  return ocr;
}

function server(options: Partial<DocumentsOptions> = {}, app: Parameters<typeof createApp>[1] = {}) {
  const ocr = countingOcr();
  const documents = createDocuments({ store: memoryStore(), openPdf, ocr, ...options });
  return { app: createApp(documents, app), documents, ocr };
}

test("a file larger than the limit is refused and nothing of it is kept", async () => {
  const { app, documents } = server({}, { maxUploadBytes: 2000 });
  const bytes = await fixture("invoice-digital.pdf");
  assert.ok(bytes.byteLength > 2000);

  const declared = await app.request("/api/documents?name=invoice.pdf", { method: "POST", body: bytes, headers: { "Content-Length": String(bytes.byteLength) } });
  assert.equal(declared.status, 413);
  assert.match(((await declared.json()) as { error: string }).error, /2 KB/, "the refusal says how large a file may be");

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(bytes));
      controller.close();
    },
  });
  const undeclared = await app.request("/api/documents?name=invoice.pdf", { method: "POST", body: stream, duplex: "half" } as RequestInit);
  assert.equal(undeclared.status, 413, "a file that does not say its size is counted as it arrives");
  assert.deepEqual(documents.list(), []);

  const small = server({}, { maxUploadBytes: bytes.byteLength });
  assert.equal((await upload(small.app, "invoice-digital.pdf")).status, "ready", "a file exactly at the limit is read");
});

test("a request that is not a file may not be large either", async () => {
  const { app } = server();
  const invoice = await upload(app, "invoice-digital.pdf");
  const quotes = JSON.stringify({ quotes: ["x".repeat(2_000_000)] });
  const response = await app.request(`/api/documents/${invoice.id}/find`, { method: "POST", headers: { "Content-Type": "application/json" }, body: quotes });
  assert.equal(response.status, 413);
});

test("a PDF with more pages than the limit fails with the reason", async () => {
  const { app } = server({ limits: { maxPages: 3 } });
  const agreement = await upload(app, "agreement-digital.pdf");
  assert.equal(agreement.status, "failed");
  assert.match(agreement.error ?? "", /4 pages/);
  assert.match(agreement.error ?? "", /at most 3/);
  assert.equal(agreement.pages.length, 0, "none of it was read");

  const allowed = server({ limits: { maxPages: 4 } });
  assert.equal((await upload(allowed.app, "agreement-digital.pdf")).status, "ready", "a PDF exactly at the limit is read");
});

test("a picture with more pixels than the limit fails with the reason, before OCR sees it", async () => {
  const { app, ocr } = server({ limits: { maxPicturePixels: 1_000_000 } });
  const photo = await upload(app, "invoice-photo.jpg");
  assert.equal(photo.status, "failed");
  assert.match(photo.error ?? "", /megapixels/);
  assert.equal(ocr.calls, 0);

  const allowed = server();
  assert.equal((await upload(allowed.app, "invoice-photo.jpg")).status, "ready");
  assert.equal(allowed.ocr.calls, 1);
});

test("only so many documents are read at the same moment, and the rest wait their turn", async () => {
  const scans = ["agreement-scan.pdf", "invoice-photo.jpg", "invoice-garbled.pdf"];
  for (const [atOnce, expected] of [
    [1, 1],
    [3, 3],
  ] as const) {
    const ocr = countingOcr(40);
    const documents = createDocuments({ store: memoryStore(), openPdf, ocr, limits: { maxReadingsAtOnce: atOnce } });
    const app = createApp(documents);
    const added = await Promise.all(scans.map(async (name) => app.request(`/api/documents?name=${name}`, { method: "POST", body: await fixture(name) })));
    const ids = await Promise.all(added.map(async (response) => ((await response.json()) as { id: string }).id));
    assert.deepEqual(
      documents.list().map((entry) => entry.status),
      ["reading", "reading", "reading"],
      "a document that waits is shown as being read",
    );
    const readings = await Promise.all(ids.map((id) => settled(app, id)));
    assert.deepEqual(
      readings.map((reading) => reading.status),
      ["ready", "ready", "ready"],
    );
    assert.equal(ocr.mostAtOnce, expected, `with ${atOnce} at once`);
  }
});

test("a page the engine gives up on fails the document with the reason", async () => {
  const givesUpOnPageTwo: PdfEngine = async (data) => {
    const pdf = await openPdf(data);
    return { ...pdf, readPage: async (index) => (index === 1 ? Promise.reject(new EngineStopped("The PDF engine took longer than 30 seconds on page 2 and was stopped.")) : pdf.readPage(index)) };
  };
  const { app } = server({ openPdf: givesUpOnPageTwo });
  const agreement = await upload(app, "agreement-digital.pdf");
  assert.equal(agreement.status, "failed");
  assert.match(agreement.error ?? "", /longer than 30 seconds on page 2/);
  assert.equal((await app.request("/api/documents")).status, 200, "and the server goes on answering");
});

test("a picture the engine gives up on is answered with the reason, and the next request starts afresh", async () => {
  let opened = 0;
  let isRead = false;
  /** NOTE: reading a page draws it once, to look for words nobody can see, so the engine gives up only once the reading is done. */
  const givesUpDrawing: PdfEngine = async (data) => {
    opened += 1;
    const pdf = await openPdf(data);
    return {
      ...pdf,
      drawPage: async (index, scale) => (isRead ? Promise.reject(new EngineStopped("The PDF engine took longer than 30 seconds on page 1 and was stopped.")) : pdf.drawPage(index, scale)),
    };
  };
  const { app } = server({ openPdf: givesUpDrawing });
  const invoice = await upload(app, "invoice-digital.pdf");
  assert.equal(invoice.status, "ready");
  isRead = true;
  const openedToRead = opened;

  const first = await app.request(`/api/documents/${invoice.id}/pages/0/image`);
  assert.equal(first.status, 504);
  assert.match(((await first.json()) as { error: string }).error, /longer than 30 seconds/);
  assert.equal(opened, openedToRead + 1);

  assert.equal((await app.request(`/api/documents/${invoice.id}/pages/0/image`)).status, 504);
  assert.equal(opened, openedToRead + 2, "a stopped engine is not kept for the next request");
});
