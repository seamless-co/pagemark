import { parentPort, Worker } from "node:worker_threads";

import { nodePort, type Port, processPort } from "./remote.ts";

const CALLER_WATCH_MS = 500;

/**
 * NOTE: run in a thread of the engine's process, it ends that process once the caller's is gone: a process with no
 * parent is handed to another, and so its parent's number changes.
 */
const WATCH_FOR_CALLER = `
const { pid, ppid } = process;
setInterval(() => {
  if (process.ppid !== ppid) process.kill(pid, "SIGKILL");
}, ${CALLER_WATCH_MS});
`;

/**
 * NOTE: the engine's end of the channel to whoever started it: their thread's port when it runs as a thread of
 * theirs, and its own process's channel when it runs as a process.
 * NOTE: a process whose caller has gone has nobody left to answer, and nobody left to stop it, so it ends by itself.
 * It hears the channel close when it is free to. In the middle of a page that never finishes it hears nothing, so a
 * thread of its own looks for the caller as well.
 */
export function callerPort(): Port {
  if (parentPort) return nodePort(parentPort);
  process.once("disconnect", () => process.exit());
  new Worker(WATCH_FOR_CALLER, { eval: true }).unref();
  return processPort(process);
}
