import { parentPort } from "node:worker_threads";

import { nodePort, serve } from "../src/remote.ts";

const PAGE_MS = 60;

const page = () => {
  const until = performance.now() + PAGE_MS;
  while (performance.now() < until);
  return { width: 1, height: 1, chars: [] };
};

/** NOTE: stands in for an engine whose every page takes a while, but always finishes. */
if (parentPort) serve(nodePort(parentPort), { open: () => ({ pageCount: 9 }), pageSize: page, readPage: page, drawPage: page });
