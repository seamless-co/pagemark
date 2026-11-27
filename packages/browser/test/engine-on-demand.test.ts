import assert from "node:assert/strict";
import { afterEach, beforeEach, test, vi } from "vitest";

import { engineOnDemand } from "../src/engine-on-demand.ts";

const IDLE_MS = 1_000;

type Engine = { id: number };

/** NOTE: engines made and stopped in order, each with its own id, and a start that waits until the test lets it go. */
function engines() {
  const made: Engine[] = [];
  const stopped: number[] = [];
  let lastId = 0;
  let gate: Promise<void> = Promise.resolve();
  let failNext: Error | null = null;
  return {
    made,
    stopped,
    first: (): Engine => {
      const engine = { id: ++lastId };
      made.push(engine);
      return engine;
    },
    start: async (): Promise<Engine> => {
      await gate;
      if (failNext) {
        const problem = failNext;
        failNext = null;
        throw problem;
      }
      const engine = { id: ++lastId };
      made.push(engine);
      return engine;
    },
    stop: (engine: Engine) => {
      stopped.push(engine.id);
    },
    hold: (): (() => void) => {
      let release = () => undefined as void;
      gate = new Promise<void>((resolve) => (release = resolve));
      return release;
    },
    failOnce: (problem: Error) => {
      failNext = problem;
    },
  };
}

/** NOTE: one job as the document's queue runs it: held while it waits and works, and let go once it is over. */
async function job<E>(on: ReturnType<typeof engineOnDemand<E>>, work: (engine: E) => Promise<void> = async () => undefined): Promise<E> {
  const done = on.hold();
  try {
    const engine = await on.engine();
    await work(engine);
    return engine;
  } finally {
    done();
  }
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test("an engine with nothing to do is stopped once the idle time has passed, and the next job starts it again", async () => {
  const kept = engines();
  const on = engineOnDemand(kept.first(), { start: kept.start, stop: kept.stop, stopAfterMs: IDLE_MS });

  await vi.advanceTimersByTimeAsync(IDLE_MS - 1);
  assert.deepEqual(kept.stopped, [], "it is not stopped a moment early");
  await vi.advanceTimersByTimeAsync(1);
  assert.deepEqual(kept.stopped, [1], "the engine it was given is stopped once nothing has asked it for anything");

  const used = await job(on);
  assert.equal(used.id, 2, "the job is done by a new engine, which it waited for");
  await vi.advanceTimersByTimeAsync(IDLE_MS);
  assert.deepEqual(kept.stopped, [1, 2], "and that one is stopped in turn once idle again");
  on.close();
});

test("an engine is never stopped while a job is waiting for it or working, however long it takes", async () => {
  const kept = engines();
  const on = engineOnDemand(kept.first(), { start: kept.start, stop: kept.stop, stopAfterMs: IDLE_MS });

  let finish = () => undefined as void;
  const long = job(on, () => new Promise<void>((resolve) => (finish = resolve)));
  const queued = on.hold();
  await vi.advanceTimersByTimeAsync(IDLE_MS * 5);
  assert.deepEqual(kept.stopped, [], "a job at work holds the engine");

  finish();
  await long;
  await vi.advanceTimersByTimeAsync(IDLE_MS * 5);
  assert.deepEqual(kept.stopped, [], "a job still waiting its turn holds it too");

  queued();
  await vi.advanceTimersByTimeAsync(IDLE_MS);
  assert.deepEqual(kept.stopped, [1]);
  on.close();
});

test("each job that ends starts the idle time over", async () => {
  const kept = engines();
  const on = engineOnDemand(kept.first(), { start: kept.start, stop: kept.stop, stopAfterMs: IDLE_MS });

  for (let step = 0; step < 5; step += 1) {
    await vi.advanceTimersByTimeAsync(IDLE_MS - 100);
    await job(on);
  }
  assert.deepEqual(kept.stopped, [], "work that keeps coming keeps the engine");
  await vi.advanceTimersByTimeAsync(IDLE_MS);
  assert.deepEqual(kept.stopped, [1]);
  on.close();
});

test("jobs that ask while a stopped engine starts again share the one start", async () => {
  const kept = engines();
  const on = engineOnDemand(kept.first(), { start: kept.start, stop: kept.stop, stopAfterMs: IDLE_MS });
  await vi.advanceTimersByTimeAsync(IDLE_MS);

  const release = kept.hold();
  const asked = [job(on), job(on), job(on)];
  release();
  const used = await Promise.all(asked);
  assert.deepEqual(used.map((engine) => engine.id), [2, 2, 2]);
  assert.equal(kept.made.length, 2, "one engine was started, not one for each job");
  on.close();
});

test("an engine given no idle time runs until it is closed", async () => {
  const kept = engines();
  const on = engineOnDemand(kept.first(), { start: kept.start, stop: kept.stop });

  await job(on);
  await vi.advanceTimersByTimeAsync(IDLE_MS * 1_000);
  assert.deepEqual(kept.stopped, []);
  on.close();
  assert.deepEqual(kept.stopped, [1]);
});

test("an idle time no timer can wait is taken as never, not as at once", async () => {
  for (const stopAfterMs of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 31]) {
    const kept = engines();
    const on = engineOnDemand(kept.first(), { start: kept.start, stop: kept.stop, stopAfterMs });
    await job(on);
    await vi.advanceTimersByTimeAsync(IDLE_MS * 10);
    assert.deepEqual(kept.stopped, [], `stopped with ${stopAfterMs}`);
    on.close();
  }
});

test("a start that fails fails only its own jobs, and the next job tries again", async () => {
  const kept = engines();
  const on = engineOnDemand(kept.first(), { start: kept.start, stop: kept.stop, stopAfterMs: IDLE_MS });
  await vi.advanceTimersByTimeAsync(IDLE_MS);

  kept.failOnce(new Error("The engine's file could not be fetched."));
  await assert.rejects(job(on), /could not be fetched/);
  await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
  assert.deepEqual(kept.stopped, [1], "with no engine running after the failure, there is nothing to stop");
  const used = await job(on);
  assert.equal(used.id, 2);
  await vi.advanceTimersByTimeAsync(IDLE_MS);
  assert.deepEqual(kept.stopped, [1, 2], "the engine that did start is stopped when idle, as any other");
  on.close();
});

test("closing stops the engine at once, and one still starting as soon as it has started; nothing is asked of it again", async () => {
  const kept = engines();
  const on = engineOnDemand(kept.first(), { start: kept.start, stop: kept.stop, stopAfterMs: IDLE_MS });
  on.close();
  assert.deepEqual(kept.stopped, [1]);
  assert.equal(vi.getTimerCount(), 0, "a closed engine leaves no idle time running");
  await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
  assert.deepEqual(kept.stopped, [1]);
  await assert.rejects(on.engine(), /closed/);

  const later = engines();
  const other = engineOnDemand(later.first(), { start: later.start, stop: later.stop, stopAfterMs: IDLE_MS });
  await vi.advanceTimersByTimeAsync(IDLE_MS);
  const release = later.hold();
  const asked = job(other);
  other.close();
  release();
  await assert.rejects(asked, /closed/);
  assert.deepEqual(later.stopped, [1, 2], "the engine that finished starting after the close is stopped, not kept");
});
