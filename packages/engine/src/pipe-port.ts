import type { Readable, Writable } from "node:stream";
import { deserialize, serialize } from "node:v8";

import type { Port } from "./remote.ts";

const LENGTH_BYTES = 4;

/** NOTE: why a pipe stopped carrying messages: one was longer than may be taken, or could not be read back as a value. */
export type PipeBreak = "too long" | "unreadable";

export type PipeLimits = {
  /** NOTE: the longest message taken in, in bytes. Left out, any length is taken. */
  maxBytes?: number;
  /** NOTE: called once, when a message breaks a limit or is no value. Nothing more is taken from the pipe after. */
  broken?: (why: PipeBreak) => void;
};

/**
 * NOTE: a port over a pipe between two processes, which share no memory, so every message is copied across. Each is
 * written as its length and then itself, as V8 writes a value down.
 * CONSTRAINT: the other end is not believed. A message is taken in only once its length is known to be within
 * `maxBytes`, so the side that reads holds no more bytes of what the other sends than that, whatever it sends.
 * TRADEOFF: the bound is on a message as written. Read back as a value, a page's characters take about twice their
 * bytes and a picture no more than its own. A message built to grow, as a list of empty objects is, takes some thirty
 * times its bytes, which only another end that has been taken over would send.
 */
export function pipePort(from: Readable, to: Writable, limits: PipeLimits = {}): Port {
  const listeners = new Set<(message: unknown) => void>();
  /** NOTE: what is being filled: a message's length, and then the message, each in memory of exactly its size. */
  let filling = Buffer.alloc(LENGTH_BYTES);
  let filled = 0;
  let isLength = true;
  let isBroken = false;

  const giveUp = (why: PipeBreak) => {
    isBroken = true;
    filling = Buffer.alloc(0);
    from.destroy();
    limits.broken?.(why);
  };

  /** INVARIANT: a message is held once, in the memory made for it when its length arrived, never as its pieces and then again whole. */
  from.on("data", (piece: Buffer) => {
    let at = 0;
    while (!isBroken && at < piece.length) {
      const taken = piece.copy(filling, filled, at, at + Math.min(piece.length - at, filling.length - filled));
      at += taken;
      filled += taken;
      if (filled < filling.length) return;
      const whole = filling;
      filled = 0;
      if (isLength) {
        const length = whole.readUInt32BE(0);
        if (limits.maxBytes !== undefined && length > limits.maxBytes) return giveUp("too long");
        if (length === 0) return giveUp("unreadable");
        [filling, isLength] = [Buffer.allocUnsafe(length), false];
        continue;
      }
      [filling, isLength] = [Buffer.alloc(LENGTH_BYTES), true];
      let message: unknown;
      try {
        message = deserialize(whole);
      } catch {
        return giveUp("unreadable");
      }
      for (const listener of listeners) listener(message);
    }
  });

  return {
    post(message) {
      const written = serialize(message);
      const length = Buffer.alloc(LENGTH_BYTES);
      length.writeUInt32BE(written.length, 0);
      to.write(length);
      to.write(written);
    },
    listen(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
