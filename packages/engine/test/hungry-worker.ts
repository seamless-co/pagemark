import { callerPort } from "../src/caller-port.ts";
import { serve } from "../src/remote.ts";

const CHUNK_BYTES = 16 * 1024 * 1024;
/** NOTE: a gigabyte, far past any limit a test sets, so an engine nobody stops ends by itself and fails its test. */
const CHUNKS = 64;
const held: Buffer[] = [];

const hoard = async () => {
  while (held.length < CHUNKS) {
    held.push(Buffer.alloc(CHUNK_BYTES, 1));
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return { width: 1, height: 1, chars: [] };
};

/** NOTE: stands in for an engine given a file built to use up memory: it opens, then holds more with every moment. It says which process it is as its page count. */
serve(callerPort(), { open: () => ({ pageCount: process.pid }), pageSize: hoard, readPage: hoard, drawPage: hoard });
