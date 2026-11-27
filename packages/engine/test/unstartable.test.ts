import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test, vi } from "vitest";

import { EngineNotStarted, isolatedEngine } from "../src/isolated.ts";

/**
 * NOTE: stands in for a machine with no open files left to give. Node then hands back a process that was never
 * started and has no pipes at all, and says why a moment later, as an error on that process.
 */
vi.mock("node:child_process", async (original) => ({
  ...(await original<typeof import("node:child_process")>()),
  spawn: () => {
    const never = Object.assign(new EventEmitter(), { pid: undefined, stdio: undefined, exitCode: null, signalCode: null, kill: () => false });
    setImmediate(() => never.emit("error", Object.assign(new Error("spawn node EMFILE"), { code: "EMFILE" })));
    return never;
  },
}));

test("with no open files left to start an engine's process, the caller is refused and its own process goes on", async () => {
  const uncaught: unknown[] = [];
  const note = (error: unknown) => uncaught.push(error);
  process.on("uncaughtException", note);
  try {
    await assert.rejects(isolatedEngine({ memoryLimit: 500_000_000 })(new Uint8Array([1])), (error: unknown) => error instanceof EngineNotStarted && /EMFILE/.test(error.message));
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(uncaught, [], "the error was heard, and nothing was left to end the caller");
  } finally {
    process.off("uncaughtException", note);
  }
});
