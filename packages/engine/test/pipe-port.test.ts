import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { test } from "vitest";

import { type PipeBreak, pipePort } from "../src/pipe-port.ts";

/** NOTE: the bytes a pipe would carry for these messages, as one run. */
function written(messages: unknown[]): Buffer {
  const wire = new PassThrough();
  const pieces: Buffer[] = [];
  wire.on("data", (piece: Buffer) => pieces.push(piece));
  const port = pipePort(new PassThrough(), wire);
  for (const message of messages) port.post(message, []);
  return Buffer.concat(pieces);
}

/** NOTE: the same numbers every run, so a split that breaks the reading breaks it again. */
function dice(seed: number): (sides: number) => number {
  let state = seed;
  return (sides) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state % sides;
  };
}

function reading(limits: { maxBytes?: number } = {}) {
  const from = new PassThrough();
  const taken: unknown[] = [];
  const breaks: PipeBreak[] = [];
  pipePort(from, new PassThrough(), { ...limits, broken: (why) => breaks.push(why) }).listen((message) => taken.push(message));
  return { from, taken, breaks };
}

const MESSAGES = [{ id: 1, method: "open", values: [new Uint8Array([1, 2, 3])] }, "a word", 7, { id: 2, value: { rgba: new Uint8Array(70_000).fill(9), width: 100, height: 175 } }, [], { id: 3, error: "no" }];

test("messages are read back whole and in order, however the pipe cuts them up", () => {
  const wire = written(MESSAGES);
  for (let seed = 1; seed <= 200; seed += 1) {
    const roll = dice(seed);
    const { from, taken, breaks } = reading();
    for (let at = 0; at < wire.length; ) {
      const size = 1 + roll(seed % 3 === 0 ? 3 : 40_000);
      from.emit("data", wire.subarray(at, at + size));
      at += size;
    }
    assert.deepEqual(taken, MESSAGES, `cut by the dice of ${seed}`);
    assert.deepEqual(breaks, []);
  }
});

test("a message longer than may be taken breaks the pipe as its length arrives, before any of it is held", () => {
  const wire = written([{ id: 1, value: new Uint8Array(50_000) }, "after"]);
  const { from, taken, breaks } = reading({ maxBytes: 10_000 });
  from.emit("data", wire.subarray(0, 2));
  from.emit("data", wire.subarray(2, 4));
  assert.deepEqual(breaks, ["too long"], "told with the fourth byte of its length");
  assert.equal(from.destroyed, true, "and nothing more is read from the pipe");
  from.emit("data", wire.subarray(4));
  assert.deepEqual([taken, breaks], [[], ["too long"]], "what comes after is not taken, and the break is told once");
});

test("bytes that are no value, and a message of no length, break the pipe as unreadable", () => {
  const noise = Buffer.from("this is not a value V8 wrote down");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(noise.length, 0);
  const garbled = reading();
  garbled.from.emit("data", Buffer.concat([length, noise, written(["after"])]));
  assert.deepEqual([garbled.taken, garbled.breaks], [[], ["unreadable"]]);

  const empty = reading();
  empty.from.emit("data", Buffer.concat([Buffer.alloc(4), written(["after"])]));
  assert.deepEqual([empty.taken, empty.breaks], [[], ["unreadable"]]);
});
