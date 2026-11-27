import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "vitest";

import { EngineStopped } from "pagemark-reader";

import { openPdf } from "../src/index.ts";
import { isolatedEngine } from "../src/isolated.ts";

const OUT = path.resolve(import.meta.dirname, "../../../fixtures/out");
const stub = (name: string) => new URL(`./${name}-worker.ts`, import.meta.url);
const MB = 1_000_000;
/** NOTE: room for Node itself and for PDFium with an ordinary file open. */
const ROOMY = 500 * MB;

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** NOTE: a process told to end is gone a moment later, not at once. */
async function hasGone(pid: number): Promise<boolean> {
  for (let tries = 0; tries < 100 && isRunning(pid); tries += 1) await new Promise((resolve) => setTimeout(resolve, 20));
  return !isRunning(pid);
}

test("an engine given a memory limit reads and draws exactly what the engine in this thread does", async () => {
  const bytes = await readFile(path.join(OUT, "agreement-digital.pdf"));
  const here = await openPdf(bytes);
  const there = await isolatedEngine({ memoryLimit: ROOMY })(bytes);
  try {
    assert.equal(there.pageCount, here.pageCount);
    for (let index = 0; index < here.pageCount; index += 1) {
      assert.deepEqual(await there.pageSize(index), await here.pageSize(index));
      assert.deepEqual(await there.readPage(index), await here.readPage(index));
    }
    const [drawnHere, drawnThere] = [await here.drawPage(1, 1.5), await there.drawPage(1, 1.5)];
    assert.deepEqual([drawnThere.width, drawnThere.height], [drawnHere.width, drawnHere.height]);
    assert.equal(Buffer.compare(drawnThere.rgba, drawnHere.rgba), 0, "every pixel is the same");
    assert.equal(bytes.byteLength > 0, true, "the caller's bytes are still theirs");
  } finally {
    await here.close();
    await there.close();
  }
});

test("an engine that holds more memory than it may is stopped, and everyone waiting on it is told why", async () => {
  const pdf = await isolatedEngine({ memoryLimit: 200 * MB, worker: stub("hungry") })(new Uint8Array([1]));
  const engine = pdf.pageCount;
  assert.notEqual(engine, process.pid, "the engine is a process of its own");
  const started = performance.now();
  const first = Promise.resolve(pdf.readPage(0));
  const second = Promise.resolve(pdf.drawPage(1, 2));
  await assert.rejects(first, (error: unknown) => error instanceof EngineStopped && /200 MB of memory/.test(error.message));
  await assert.rejects(second, EngineStopped, "what was waiting behind it is refused too");
  assert.ok(performance.now() - started < 5000, "it was stopped as it passed its limit, not when its time was up");
  assert.ok(await hasGone(engine), "its process is gone, and what it held with it");
  await assert.rejects(Promise.resolve(pdf.pageSize(0)), EngineStopped);
  await pdf.close();
});

test("the real engine is stopped when a picture asked of it takes more than its memory, which is PDFium's and not Node's to bound", async () => {
  const pdf = await isolatedEngine({ memoryLimit: 250 * MB })(await readFile(path.join(OUT, "agreement-digital.pdf")));
  const small = await pdf.drawPage(0, 1);
  assert.ok(small.rgba.byteLength > 0, "a picture within its memory is drawn");
  /** NOTE: sixteen times the page each way is some 500 MB of picture, about twice what the engine may hold. */
  await assert.rejects(Promise.resolve(pdf.drawPage(0, 16)), (error: unknown) => error instanceof EngineStopped && /250 MB of memory/.test(error.message));
  await pdf.close();
});

test("a page that never finishes stops an engine in a process of its own, and the process is ended", async () => {
  const pdf = await isolatedEngine({ timeoutMs: 150, memoryLimit: ROOMY, worker: stub("hungry") })(new Uint8Array([1]));
  const engine = pdf.pageCount;
  await pdf.close();
  assert.ok(await hasGone(engine), "closing the file ends its process");

  const stuck = await isolatedEngine({ timeoutMs: 150, memoryLimit: ROOMY, worker: stub("stuck") })(new Uint8Array([1]));
  await assert.rejects(Promise.resolve(stuck.readPage(0)), (error: unknown) => error instanceof EngineStopped && /page 1/.test(error.message) && /longer than/.test(error.message));
  await assert.rejects(Promise.resolve(stuck.readPage(1)), EngineStopped);
  await stuck.close();
});

test("an engine that dies in a process of its own tells its callers instead of leaving them waiting", async () => {
  const pdf = await isolatedEngine({ timeoutMs: 5000, memoryLimit: ROOMY, worker: stub("dying") })(new Uint8Array([1]));
  const started = performance.now();
  await assert.rejects(Promise.resolve(pdf.readPage(0)), (error: unknown) => error instanceof EngineStopped && /before it answered/.test(error.message));
  assert.ok(performance.now() - started < 1000, "they were told as it died, not when its time was up");
});

test("an engine in a process of its own is given none of the caller's environment", async () => {
  process.env.PAGEMARK_TEST_SECRET = "what the caller knows";
  try {
    const pdf = await isolatedEngine({ memoryLimit: ROOMY, worker: stub("environment") })(new Uint8Array([1]));
    const seen = await pdf.pageSize(0);
    await pdf.close();
    assert.equal(seen.height, 0, "the caller's secret is not there");
    assert.ok(seen.width <= 2, `it is started with next to nothing: ${seen.width} names`);
  } finally {
    delete process.env.PAGEMARK_TEST_SECRET;
  }
});

test("an engine in the middle of a page that never finishes ends when its caller is gone", async () => {
  const caller = fileURLToPath(new URL("./vanishing-caller.ts", import.meta.url));
  const engine = Number(execFileSync(process.execPath, [caller], { encoding: "utf8" }).trim());
  try {
    assert.ok(engine > 0 && engine !== process.pid, "the caller said which process its engine was");
    assert.ok(await hasGone(engine), "nobody is left to stop it, so it ends by itself");
  } finally {
    if (isRunning(engine)) process.kill(engine, "SIGKILL");
  }
});
