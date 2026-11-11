import assert from "node:assert/strict";
import { test } from "node:test";

import { type Port, remote, serve, transfer } from "../src/remote.ts";

type Listener = (message: unknown) => void;

/**
 * NOTE: two ends of a channel in one thread, for trying the remote without a thread. A message arrives later and as a
 * copy, and memory marked for transfer is taken from the sender, as between real threads.
 */
function channel() {
  const listeners = { caller: new Set<Listener>(), thread: new Set<Listener>() };
  const sent: Array<{ to: "caller" | "thread"; message: unknown; transfer: ArrayBuffer[] }> = [];
  const end = (own: "caller" | "thread", other: "caller" | "thread"): Port => ({
    post(message, memory) {
      sent.push({ to: other, message, transfer: memory });
      const arrived = structuredClone(message, { transfer: memory });
      queueMicrotask(() => {
        for (const listener of [...listeners[other]]) listener(arrived);
      });
    },
    listen(listener) {
      listeners[own].add(listener);
      return () => {
        listeners[own].delete(listener);
      };
    },
  });
  return { caller: end("caller", "thread"), thread: end("thread", "caller"), sent, listeners };
}

const later = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));
const stillWaiting = Symbol("still waiting");
const settledWithin = (promise: Promise<unknown>, ms = 30) => Promise.race([promise, later(ms).then(() => stillWaiting)]);

type Sums = {
  add(a: number, b: number): number;
  double(value: number): Promise<number>;
  fail(how: "throw" | "reject" | "string"): number;
  slow(ms: number, value: string): Promise<string>;
  never(): Promise<void>;
};

const sums: Sums = {
  add: (a, b) => a + b,
  double: async (value) => {
    await later();
    return value * 2;
  },
  fail: (how) => {
    if (how === "throw") throw new Error("there is no such page");
    if (how === "reject") return Promise.reject(new Error("the file is locked")) as unknown as number;
    throw "a bare word";
  },
  slow: async (ms, value) => {
    await later(ms);
    return value;
  },
  never: () => new Promise(() => undefined),
};

test("a call on the remote runs there and answers here with what it gave, at once or later", async () => {
  const { caller, thread } = channel();
  serve(thread, sums);
  const { call } = remote<Sums>(caller);
  assert.equal(await call.add(2, 3), 5);
  assert.equal(await call.double(4), 8);
});

test("what goes wrong there is the reason here", async () => {
  const { caller, thread } = channel();
  serve(thread, sums);
  const { call } = remote<Sums>(caller);
  await assert.rejects(call.fail("throw"), /there is no such page/);
  await assert.rejects(call.fail("reject"), /the file is locked/);
  await assert.rejects(call.fail("string"), /a bare word/);
  assert.equal(await call.add(1, 1), 2, "and the next call is answered as before");
});

test("each call gets its own answer, whichever finishes first", async () => {
  const { caller, thread } = channel();
  serve(thread, sums);
  const { call } = remote<Sums>(caller);
  const answers = await Promise.all([call.slow(30, "first asked"), call.slow(1, "second asked"), call.add(1, 2)]);
  assert.deepEqual(answers, ["first asked", "second asked", 3]);
});

test("a method the other side was not given is refused and never run", async () => {
  const { caller, thread } = channel();
  serve(thread, sums);
  const { call } = remote<Sums & { missing(): void; toString(): string; constructor(): void; hasOwnProperty(name: string): boolean }>(caller);
  await assert.rejects(call.missing(), /no missing/);
  await assert.rejects(call.toString(), /no toString/, "nor one every object has");
  await assert.rejects(call.constructor(), /no constructor/);
  await assert.rejects(call.hasOwnProperty("add"), /no hasOwnProperty/);
});

test("memory marked for it is handed over and not copied, in a call and in an answer", async () => {
  const { caller, thread, sent } = channel();
  type Pictures = { length(bytes: Uint8Array): number; draw(size: number): { rgba: Uint8Array; width: number } };
  const pictures: Pictures = {
    length: (bytes) => bytes.byteLength,
    draw: (size) => {
      const rgba = new Uint8Array(size).fill(7);
      return transfer({ rgba, width: size }, [rgba.buffer]);
    },
  };
  serve(thread, pictures);
  const { call } = remote<Pictures>(caller);

  const bytes = new Uint8Array([1, 2, 3, 4]);
  assert.equal(await call.length(transfer(bytes, [bytes.buffer])), 4, "the other side has the bytes");
  assert.equal(bytes.byteLength, 0, "and this side no longer does");

  const kept = new Uint8Array([1, 2, 3]);
  assert.equal(await call.length(kept), 3);
  assert.equal(kept.byteLength, 3, "bytes not marked are copied, and stay");

  const drawn = await call.draw(6);
  assert.deepEqual([...drawn.rgba], [7, 7, 7, 7, 7, 7]);
  const answer = sent.find((each) => each.to === "caller" && each.transfer.length > 0);
  assert.equal(answer?.transfer.length, 1, "the picture's memory came across with the answer");
});

test("what arrives that is neither a call nor an answer is passed over, on both sides", async () => {
  const { caller, thread, listeners } = channel();
  serve(thread, sums);
  const { call } = remote<Sums>(caller);
  const answer = call.slow(10, "the answer");
  const junk = [{ "watch:import": ["file:///somewhere.ts"] }, "hello", null, 7, { id: 999, value: "an answer to a question nobody asked" }, { id: "1", value: 1 }, { id: 1 }];
  for (const message of junk) for (const listener of [...listeners.caller, ...listeners.thread]) listener(message);
  assert.equal(await answer, "the answer");
});

test("stopped, everyone waiting is told why, later calls are refused at once, and nothing is listened to", async () => {
  const { caller, thread, listeners } = channel();
  serve(thread, sums);
  const { call, stop } = remote<Sums>(caller);
  const [first, second] = [call.never(), call.never()];
  await later();
  const why = new Error("The file was closed.");
  stop(why);
  await assert.rejects(first, (error) => error === why);
  await assert.rejects(second, (error) => error === why);
  await assert.rejects(call.add(1, 2), (error) => error === why);
  assert.equal(listeners.caller.size, 0);
  stop(new Error("again"));
  await assert.rejects(call.add(1, 2), (error) => error === why, "the first reason stands");
});

test("a served thing can stop answering", async () => {
  const { caller, thread, listeners } = channel();
  const stopServing = serve(thread, sums);
  const { call } = remote<Sums>(caller);
  assert.equal(await call.add(1, 2), 3);
  stopServing();
  assert.equal(listeners.thread.size, 0);
  assert.equal(await settledWithin(call.add(1, 2)), stillWaiting);
});

test("the remote is not taken for a promise", { timeout: 2000 }, async () => {
  const { caller } = channel();
  const made = remote<Sums>(caller);
  assert.equal(await Promise.resolve(made.call), made.call);
});
