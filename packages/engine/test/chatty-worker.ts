import { parentPort } from "node:worker_threads";

/**
 * NOTE: stands in for a thread that says things nobody asked for before it answers, as Node itself does on this
 * channel when a program runs under `node --watch`. It speaks to the channel by hand, since what it says is not what
 * anything that serves would say.
 */
parentPort?.on("message", (call: { id: number; method: string }) => {
  parentPort?.postMessage({ "watch:import": ["file:///somewhere.ts"] });
  parentPort?.postMessage("hello");
  parentPort?.postMessage({ id: call.id + 1000, value: "an answer to a question nobody asked" });
  parentPort?.postMessage({ id: call.id, value: call.method === "open" ? { pageCount: 2 } : { width: 612, height: 792 } });
});
