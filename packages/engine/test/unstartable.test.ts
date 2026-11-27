import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test, vi } from "vitest";

import { EngineNotStarted, isolatedEngine } from "../src/isolated.ts";

/** NOTE: how the stand-in fails to start a process: by saying so on the process a moment later, or by throwing at once. */
const start = vi.hoisted(() => ({ fails: "later" as "later" | "at once" }));

/**
 * NOTE: stands in for a machine that cannot start a process. With no open files left, Node hands back a process that
 * was never started and has no pipes at all, and says why a moment later, as an error on that process. With no memory
 * left, it throws there and then.
 */
vi.mock("node:child_process", async (original) => ({
  ...(await original<typeof import("node:child_process")>()),
  spawn: () => {
    if (start.fails === "at once") throw Object.assign(new Error("spawn ENOMEM"), { code: "ENOMEM" });
    const never = Object.assign(new EventEmitter(), { pid: undefined, stdio: undefined, exitCode: -24, signalCode: null, kill: () => false });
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

test("with no memory left to start an engine's process, the caller is refused as for any start that failed", async () => {
  start.fails = "at once";
  try {
    const started = performance.now();
    await assert.rejects(isolatedEngine({ memoryLimit: 500_000_000 })(new Uint8Array([1])), (error: unknown) => error instanceof EngineNotStarted && /could not be started.*ENOMEM/.test(error.message));
    assert.ok(performance.now() - started < 2000, "its caller is not left waiting for a process that never was");
  } finally {
    start.fails = "later";
  }
});
