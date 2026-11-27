import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "vitest";

import { EngineStopped } from "pagemark-reader";

import { openPdf } from "../src/index.ts";
import { EngineDied, isolatedEngine } from "../src/isolated.ts";

const OUT = path.resolve(import.meta.dirname, "../../../fixtures/out");
const stub = (name: string) => new URL(`./${name}-worker.ts`, import.meta.url);
/** NOTE: a timer may fire a moment before its time is up on the clock the test reads. */
const TIMER_SLACK_MS = 10;
/** NOTE: long enough for a thread to start on a slow machine, since opening a file is timed too, and short enough to wait out. */
const A_SHORT_TIME_MS = 1000;

/** NOTE: the longest this thread went without running a timer while the work was under way. */
async function longestStall(work: () => Promise<unknown>): Promise<number> {
  let last = performance.now();
  let longest = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    longest = Math.max(longest, now - last);
    last = now;
  }, 5);
  try {
    await work();
  } finally {
    clearInterval(timer);
  }
  return longest;
}

test("an engine in its own thread reads and draws exactly what the engine in this thread does", async () => {
  const bytes = await readFile(path.join(OUT, "agreement-digital.pdf"));
  const here = await openPdf(bytes);
  const there = await isolatedEngine()(bytes);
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

test("a file that cannot be opened is refused with the engine's reason", async () => {
  await assert.rejects(isolatedEngine()(new TextEncoder().encode("%PDF-1.7 and then nothing a PDF has")), /could not open/);
});

test("a page that never finishes stops the engine, and everyone waiting on it is told why", async () => {
  const pdf = await isolatedEngine({ timeoutMs: A_SHORT_TIME_MS, worker: stub("stuck") })(new Uint8Array([1]));
  const started = performance.now();
  let first: Promise<unknown> = Promise.resolve();
  let second: Promise<unknown> = Promise.resolve();
  const stall = await longestStall(async () => {
    first = Promise.resolve(pdf.readPage(0));
    second = Promise.resolve(pdf.drawPage(1, 2));
    await Promise.allSettled([first, second]);
  });
  const took = performance.now() - started;
  await assert.rejects(first, (error: unknown) => error instanceof EngineStopped && /page 1/.test(error.message) && /longer than/.test(error.message));
  await assert.rejects(second, EngineStopped, "what was waiting behind it is refused too");
  assert.ok(took >= A_SHORT_TIME_MS - TIMER_SLACK_MS && took < 3 * A_SHORT_TIME_MS, `it was given its time and no more: ${Math.round(took)} ms`);
  assert.ok(stall < 100, `this thread kept running while the engine was stuck: longest pause ${Math.round(stall)} ms`);

  const again = performance.now();
  await assert.rejects(Promise.resolve(pdf.readPage(2)), EngineStopped);
  assert.ok(performance.now() - again < 50, "once stopped, it refuses at once instead of trying again");
  await pdf.close();
});

test("pages waiting their turn are not mistaken for one slow page", async () => {
  const pdf = await isolatedEngine({ timeoutMs: 200, worker: stub("slow") })(new Uint8Array([1]));
  const started = performance.now();
  const pages = await Promise.all(Array.from({ length: 6 }, (_, index) => pdf.readPage(index)));
  assert.equal(pages.length, 6);
  assert.ok(performance.now() - started > 200, "together they took longer than one page may");
  await pdf.close();
});

test("an engine that dies tells its callers instead of leaving them waiting", async () => {
  const pdf = await isolatedEngine({ timeoutMs: 5000, worker: stub("dying") })(new Uint8Array([1]));
  const started = performance.now();
  await assert.rejects(Promise.resolve(pdf.readPage(0)), (error: unknown) => error instanceof EngineDied && /before it answered/.test(error.message) && error.exitCode === 3 && error.signal === null);
  const took = performance.now() - started;
  assert.ok(took < 1000, `they were told as it died, not when its time was up: ${Math.round(took)} ms`);
});

test("only the answer to the question asked is taken for an answer", async () => {
  const pdf = await isolatedEngine({ worker: stub("chatty") })(new Uint8Array([1]));
  assert.equal(pdf.pageCount, 2);
  assert.deepEqual(await pdf.pageSize(0), { width: 612, height: 792 });
  await pdf.close();
});
