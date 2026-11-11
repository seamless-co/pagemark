import { parentPort } from "node:worker_threads";

import { nodePort, serve } from "../src/remote.ts";

const spin = (): never => {
  for (;;);
};

/** NOTE: stands in for an engine given a page it never finishes: it opens, then spins without ever answering. */
if (parentPort) serve(nodePort(parentPort), { open: () => ({ pageCount: 3 }), pageSize: spin, readPage: spin, drawPage: spin });
