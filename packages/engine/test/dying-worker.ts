import { parentPort } from "node:worker_threads";

import type { Call } from "../src/isolated-messages.ts";

/** NOTE: stands in for an engine that crashes on a page. */
parentPort?.on("message", (call: Call) => {
  if (call.kind === "open") parentPort?.postMessage({ id: call.id, value: { pageCount: 1 } });
  else process.exit(3);
});
