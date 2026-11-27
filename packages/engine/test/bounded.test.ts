import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { getEventListeners } from "node:events";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "vitest";

import { EngineStopped } from "pagemark-reader";

import { openPdf } from "../src/index.ts";
import { EngineDied, EngineNotStarted, isolatedEngine } from "../src/isolated.ts";

const OUT = path.resolve(import.meta.dirname, "../../../fixtures/out");
const stub = (name: string) => new URL(`./${name}-worker.ts`, import.meta.url);
const MB = 1_000_000;
/** NOTE: room for Node itself and for PDFium with an ordinary file open. */
const ROOMY = 500 * MB;
/** NOTE: long enough for a process to start on a slow machine, since opening a file is timed too, and short enough to wait out. */
const A_SHORT_TIME_MS = 1000;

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
  await assert.rejects(first, (error: unknown) => error instanceof EngineStopped && !(error instanceof EngineDied) && /200 MB of memory/.test(error.message));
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
  const pdf = await isolatedEngine({ timeoutMs: 5000, memoryLimit: ROOMY, worker: stub("hungry") })(new Uint8Array([1]));
  const engine = pdf.pageCount;
  await pdf.close();
  assert.ok(await hasGone(engine), "closing the file ends its process");

  const stuck = await isolatedEngine({ timeoutMs: A_SHORT_TIME_MS, memoryLimit: ROOMY, worker: stub("stuck") })(new Uint8Array([1]));
  await assert.rejects(Promise.resolve(stuck.readPage(0)), (error: unknown) => error instanceof EngineStopped && !(error instanceof EngineDied) && /page 1/.test(error.message) && /longer than/.test(error.message));
  assert.ok(await hasGone(stuck.pageCount), "its time being up ends its process, with nobody closing the file");
  await assert.rejects(Promise.resolve(stuck.readPage(1)), EngineStopped);
  await stuck.close();
});

test("an engine that dies in a process of its own tells its callers instead of leaving them waiting", async () => {
  const pdf = await isolatedEngine({ timeoutMs: 5000, memoryLimit: ROOMY, worker: stub("dying") })(new Uint8Array([1]));
  const started = performance.now();
  await assert.rejects(Promise.resolve(pdf.readPage(0)), (error: unknown) => error instanceof EngineDied && /before it answered/.test(error.message) && error.exitCode === 3 && error.signal === null);
  assert.ok(performance.now() - started < 1000, "they were told as it died, not when its time was up");
});

test("an engine ended by something outside tells its caller what ended it", async () => {
  const pdf = await isolatedEngine({ timeoutMs: 5000, memoryLimit: ROOMY, worker: stub("stuck") })(new Uint8Array([1]));
  const reading = Promise.resolve(pdf.readPage(0));
  process.kill(pdf.pageCount, "SIGKILL");
  await assert.rejects(reading, (error: unknown) => error instanceof EngineDied && error.signal === "SIGKILL" && error.exitCode === null);
  await pdf.close();
});

test.skipIf(!existsSync("/proc/self/oom_score_adj"))("on Linux, an engine in a process of its own asks to be the first ended when the machine runs short of memory", async () => {
  const pdf = await isolatedEngine({ memoryLimit: ROOMY, worker: stub("expendable") })(new Uint8Array([1]));
  await pdf.close();
  assert.equal(pdf.pageCount, 1000, "the most a process can ask for");
});

test("an engine in a process of its own is given none of the caller's environment", async () => {
  process.env.PAGEMARK_TEST_SECRET = "what the caller knows";
  try {
    const pdf = await isolatedEngine({ memoryLimit: ROOMY, worker: stub("environment") })(new Uint8Array([1]));
    const seen = await pdf.pageSize(0);
    await pdf.close();
    assert.equal(seen.height, 0, "the caller's secret is not there");
    assert.ok(seen.width <= 2, `it is started with next to nothing: ${seen.width} names`);
    assert.ok(pdf.pageCount > 250 && pdf.pageCount < 450, `its JavaScript may hold a share of its 500 MB and what V8 adds for new objects, where it would hold gigabytes unbounded: ${pdf.pageCount} MB`);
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

test("an engine that answers with more than it may is stopped before the caller has taken the answer in", async () => {
  const pdf = await isolatedEngine({ memoryLimit: ROOMY, maxAnswerBytes: 8 * MB, worker: stub("loud") })(new Uint8Array([1]));
  const engine = pdf.pageCount;
  assert.deepEqual(await pdf.pageSize(0), { width: 612, height: 792 }, "an answer within its size is taken");
  const before = process.memoryUsage().arrayBuffers;
  let most = before;
  const watch = setInterval(() => (most = Math.max(most, process.memoryUsage().arrayBuffers)), 1);
  await assert.rejects(Promise.resolve(pdf.drawPage(0, 1)), (error: unknown) => error instanceof EngineStopped && /answered with more than 8 MB/.test(error.message));
  clearInterval(watch);
  assert.ok(most - before < 32 * MB, `the caller never held what the engine sent: ${Math.round((most - before) / MB)} MB at most`);
  assert.ok(await hasGone(engine), "its process is ended");
  await pdf.close();
});

test("an engine whose answer is no value at all is stopped, and its caller told", async () => {
  await assert.rejects(isolatedEngine({ memoryLimit: ROOMY, worker: stub("garbled") })(new Uint8Array([1])), (error: unknown) => error instanceof EngineStopped && /could not be read/.test(error.message));
});

test("an engine told how many characters a page may give reads that many and says the page holds more", async () => {
  const bytes = await readFile(path.join(OUT, "agreement-digital.pdf"));
  const whole = await openPdf(bytes);
  const here = await openPdf(bytes, { maxPageChars: 100 });
  const there = await isolatedEngine({ memoryLimit: ROOMY, maxPageChars: 100 })(bytes);
  const thread = await isolatedEngine({ maxPageChars: 100 })(bytes);
  try {
    const all = await whole.readPage(0);
    assert.ok(all.chars.length > 100 && all.isCut === undefined, "a page read whole says nothing of a cut");
    for (const pdf of [here, there, thread]) {
      const page = await pdf.readPage(0);
      assert.deepEqual(page.chars, all.chars.slice(0, 100), "the first hundred, as the page has them");
      assert.equal(page.isCut, true);
    }
  } finally {
    for (const pdf of [whole, here, there, thread]) await pdf.close();
  }
});

test("an engine whose caller gives up is stopped at once, in the middle of a page or before a file is open", async () => {
  const caller = new AbortController();
  const pdf = await isolatedEngine({ timeoutMs: 5000, memoryLimit: ROOMY, signal: caller.signal, worker: stub("stuck") })(new Uint8Array([1]));
  const engine = pdf.pageCount;
  const page = Promise.resolve(pdf.readPage(0));
  const started = performance.now();
  setTimeout(() => caller.abort(), 50);
  await assert.rejects(page, (error: unknown) => error instanceof EngineStopped && /gave up/.test(error.message));
  assert.ok(performance.now() - started < 1000, "it was not left to run out its time");
  assert.ok(await hasGone(engine), "its process is ended");

  await assert.rejects(isolatedEngine({ signal: caller.signal })(new Uint8Array([1])), (error: unknown) => error instanceof EngineStopped && /gave up/.test(error.message));

  const impatient = new AbortController();
  const opening = isolatedEngine({ timeoutMs: 5000, memoryLimit: ROOMY, signal: impatient.signal, worker: stub("sleepy") })(new Uint8Array([1]));
  const asked = performance.now();
  setTimeout(() => impatient.abort(), 50);
  await assert.rejects(opening, (error: unknown) => error instanceof EngineStopped && /gave up/.test(error.message));
  assert.ok(performance.now() - asked < 1000, "a file still being opened is given up on at once too");
});

test("a file the engine stopped leaves nothing of itself on the caller's signal", async () => {
  const caller = new AbortController();
  const pdf = await isolatedEngine({ timeoutMs: A_SHORT_TIME_MS, memoryLimit: ROOMY, signal: caller.signal, worker: stub("stuck") })(new Uint8Array([1]));
  await assert.rejects(Promise.resolve(pdf.readPage(0)), EngineStopped);
  assert.equal(getEventListeners(caller.signal, "abort").length, 0, "though nobody closed the file");
  await pdf.close();
});

test("an engine whose process cannot be started refuses its caller, and says the file had no part in it", async () => {
  const node = process.execPath;
  Object.defineProperty(process, "execPath", { value: path.join(OUT, "no-such-node"), configurable: true });
  try {
    const started = performance.now();
    await assert.rejects(isolatedEngine({ memoryLimit: ROOMY })(new Uint8Array([1])), (error: unknown) => error instanceof EngineNotStarted && error instanceof EngineStopped && /could not be started/.test(error.message));
    assert.ok(performance.now() - started < 2000, "its caller is not left waiting for a process that never was");
  } finally {
    Object.defineProperty(process, "execPath", { value: node, configurable: true });
  }
});
