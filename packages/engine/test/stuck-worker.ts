import { parentPort } from "node:worker_threads";

import type { Call } from "../src/isolated-messages.ts";

/** NOTE: stands in for an engine given a page it never finishes: it opens, then spins without ever answering. */
parentPort?.on("message", (call: Call) => {
  if (call.kind === "open") parentPort?.postMessage({ id: call.id, value: { pageCount: 3 } });
  else for (;;);
});
