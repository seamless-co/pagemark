import { callerPort } from "../src/caller-port.ts";
import { serve } from "../src/remote.ts";

const spin = (): never => {
  for (;;);
};

/** NOTE: stands in for an engine given a page it never finishes: it opens, then spins without ever answering. It says which process it is as its page count. */
serve(callerPort(), { open: () => ({ pageCount: process.pid }), pageSize: spin, readPage: spin, drawPage: spin });
