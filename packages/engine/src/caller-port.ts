import { writeFileSync } from "node:fs";
import { Socket } from "node:net";
import { parentPort, Worker } from "node:worker_threads";

import { pipePort } from "./pipe-port.ts";
import { nodePort, type Port } from "./remote.ts";

/** NOTE: where an engine's process finds the pipe to its caller, after its input, its output and its errors. */
export const CALLER_PIPE = 3;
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
 * NOTE: on Linux, a machine short of memory ends the process it is told matters least. The engine's process says that
 * is itself, so it is ended before its caller and before anything else running there. Elsewhere there is nothing to say.
 */
function askToBeEndedFirst(): void {
  try {
    writeFileSync("/proc/self/oom_score_adj", "1000");
  } catch {
    return;
  }
}

/**
 * NOTE: the engine's end of the channel to whoever started it: their thread's port when it runs as a thread of
 * theirs, and the pipe it was started with when it runs as a process.
 * NOTE: a process whose caller has gone has nobody left to answer, and nobody left to stop it, so it ends by itself.
 * It sees the pipe close when it is free to. In the middle of a page that never finishes it sees nothing, so a
 * thread of its own looks for the caller as well.
 */
export function callerPort(): Port {
  if (parentPort) return nodePort(parentPort);
  askToBeEndedFirst();
  const pipe = new Socket({ fd: CALLER_PIPE });
  pipe.once("close", () => process.exit());
  new Worker(WATCH_FOR_CALLER, { eval: true }).unref();
  return pipePort(pipe, pipe);
}
