import { parentPort } from "node:worker_threads";

import type { Call } from "../src/isolated-messages.ts";

const PAGE_MS = 60;

/** NOTE: stands in for an engine whose every page takes a while, but always finishes. */
parentPort?.on("message", (call: Call) => {
  if (call.kind === "open") {
    parentPort?.postMessage({ id: call.id, value: { pageCount: 9 } });
    return;
  }
  const until = performance.now() + PAGE_MS;
  while (performance.now() < until);
  parentPort?.postMessage({ id: call.id, value: { width: 1, height: 1, chars: [] } });
});
