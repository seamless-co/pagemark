import { parentPort } from "node:worker_threads";

import type { Call } from "../src/isolated-messages.ts";

/**
 * NOTE: stands in for a thread that says things nobody asked for before it answers, as Node itself does on this
 * channel when a program runs under `node --watch`.
 */
parentPort?.on("message", (call: Call) => {
  parentPort?.postMessage({ "watch:import": ["file:///somewhere.ts"] });
  parentPort?.postMessage("hello");
  parentPort?.postMessage({ id: call.id + 1000, value: "an answer to a question nobody asked" });
  parentPort?.postMessage({ id: call.id, value: call.kind === "open" ? { pageCount: 2 } : { width: 612, height: 792 } });
});
