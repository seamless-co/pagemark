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
 * `maxBytes`, so the side that reads holds no more of what the other sends than that, whatever it sends.
 */
export function pipePort(from: Readable, to: Writable, limits: PipeLimits = {}): Port {
  const listeners = new Set<(message: unknown) => void>();
  let pieces: Buffer[] = [];
  let held = 0;
  let wanted: number | null = null;
  let isBroken = false;

  const take = (bytes: number): Buffer => {
    const all = pieces.length === 1 && pieces[0] ? pieces[0] : Buffer.concat(pieces);
    pieces = all.length > bytes ? [all.subarray(bytes)] : [];
    held = all.length - bytes;
    return all.subarray(0, bytes);
  };

  const giveUp = (why: PipeBreak) => {
    isBroken = true;
    pieces = [];
    held = 0;
    from.destroy();
    limits.broken?.(why);
  };

  from.on("data", (piece: Buffer) => {
    if (isBroken) return;
    pieces.push(piece);
    held += piece.length;
    for (;;) {
      if (wanted === null) {
        if (held < LENGTH_BYTES) return;
        wanted = take(LENGTH_BYTES).readUInt32BE(0);
        if (limits.maxBytes !== undefined && wanted > limits.maxBytes) return giveUp("too long");
      }
      if (held < wanted) return;
      const written = take(wanted);
      wanted = null;
      let message: unknown;
      try {
        message = deserialize(written);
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
