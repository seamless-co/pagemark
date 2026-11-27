import { type ChildProcess, execFile, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import type { Duplex } from "node:stream";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { Worker } from "node:worker_threads";

import { EngineStopped, type OpenPdf } from "pagemark-reader";

import { CALLER_PIPE } from "./caller-port.ts";
import type { EngineThread } from "./engine-thread.ts";
import { type PipeBreak, pipePort } from "./pipe-port.ts";
import { nodePort, type Port, remote, transfer } from "./remote.ts";

const DEFAULT_TIMEOUT_MS = 30_000;
const MIB = 1024 * 1024;
const MB = 1_000_000;
const HAS_PROC = existsSync("/proc/self/status");
/**
 * NOTE: how often an engine's process is asked what it holds: forty times a second where the system keeps it in a
 * file, as Linux does, which costs next to nothing to read, and ten where a program has to be run to find out.
 */
const MEMORY_SAMPLE_MS = HAS_PROC ? 25 : 100;
/**
 * NOTE: the share of a memory limit given to the engine's JavaScript. The rest is left for PDFium, whose memory is
 * WebAssembly's, which no setting of Node's bounds.
 */
const SCRIPT_SHARE = 0.6;
/** NOTE: room for the largest picture the server draws, a page of 24 megapixels, with what is written round it. */
const DEFAULT_MAX_ANSWER_BYTES = 128 * MB;

export type IsolatedOptions = {
  /** NOTE: the longest the engine may take to open a file, or to read or draw one page, before it is stopped. */
  timeoutMs?: number;
  /**
   * NOTE: the most memory the engine may hold for one file, in bytes, before it is stopped. Given, the engine runs in
   * a process of its own and not in a thread, since a thread's memory is the caller's own and cannot be told apart
   * from it. That process is started with none of the caller's environment.
   * TRADEOFF: the process is asked what it holds many times a second and not all the time, so it can pass the limit
   * by what it takes between two looks, at the very worst up to the 2 GB PDFium may take at all. The limit decides
   * when a file fails, and a machine still needs room for that worst. On Linux the process asks to be the first
   * ended should the machine run short. It is also slower to start than a thread, and every answer is copied across.
   */
  memoryLimit?: number;
  /**
   * NOTE: the longest answer taken from an engine in a process of its own, in bytes, before it is stopped: a page's
   * characters, or its picture. An answer is copied into the caller's memory, which the memory limit does not watch,
   * so this is what bounds what a file can make the caller hold. Left out, it is 128 MB.
   */
  maxAnswerBytes?: number;
  /** NOTE: the most characters read from one page; a page that holds more is read up to there and says so. Left out, a page is read whole. */
  maxPageChars?: number;
  /** NOTE: the caller's way to give up: once it is aborted, every file this engine has open is stopped at once, and none is opened after. */
  signal?: AbortSignal;
  /** NOTE: the script the engine runs, as a thread or as a process. Only tests replace it, to stand in for an engine that hangs, dies or takes too much. */
  worker?: URL;
};

/** NOTE: a file open in an engine apart, which always reads a page's text alone. */
export type IsolatedPdf = OpenPdf & Required<Pick<OpenPdf, "readText">>;

/**
 * NOTE: thrown when the engine's process could not be started at all, as on a machine that has run out of processes
 * or of open files. The file had no part in it, so the same file may well be read a moment later.
 */
export class EngineNotStarted extends EngineStopped {}

/**
 * NOTE: thrown when the engine ended and neither its caller nor a limit of its own had stopped it. `exitCode` is set
 * when it ended by itself, as on a page that crashes it, and `signal` when a signal ended its process: SIGKILL when
 * something outside did, as a machine short of memory does. A thread has no signal.
 */
export class EngineDied extends EngineStopped {
  readonly exitCode: number | null;
  readonly signal: NodeJS.Signals | null;

  constructor(message: string, exitCode: number | null, signal: NodeJS.Signals | null) {
    super(message);
    this.exitCode = exitCode;
    this.signal = signal;
  }
}

/** NOTE: an engine running apart from the caller: how to reach it, how it says it has stopped, and how to end it. */
type Apart = {
  port: Port;
  /** NOTE: `tell` is called with the reason when the engine can answer no more, however that came about. */
  whenStopped(tell: (reason: EngineStopped) => void): void;
  /** NOTE: ends the engine now; settled once it is gone, and what it held with it. */
  end(): Promise<void>;
};

const died = (error: unknown) => new EngineStopped(`The PDF engine stopped: ${error instanceof Error ? error.message : String(error)}`);
const gone = (exitCode: number | null, signal: NodeJS.Signals | null) => new EngineDied("The PDF engine stopped before it answered.", exitCode, signal);
const notStarted = (error: unknown) => new EngineNotStarted(`The PDF engine's process could not be started: ${error instanceof Error ? error.message : String(error)}`);
const UNREACHABLE: Port = { post: () => undefined, listen: () => () => undefined };
const BROKEN: Record<PipeBreak, (maxAnswerBytes: number) => string> = {
  "too long": (maxAnswerBytes) => `The PDF engine answered with more than ${Math.round(maxAnswerBytes / MB)} MB and was stopped.`,
  unreadable: () => "The PDF engine gave an answer that could not be read and was stopped.",
};

function inThread(script: URL): Apart {
  const worker = new Worker(script);
  return {
    port: nodePort(worker),
    whenStopped(tell) {
      worker.on("error", (error: unknown) => tell(died(error)));
      worker.on("exit", (exitCode) => tell(gone(exitCode, null)));
    },
    end: async () => {
      await worker.terminate();
    },
  };
}

const execFileAsync = promisify(execFile);

/**
 * NOTE: the memory a process holds, in bytes, from /proc where there is one, as on Linux, and from `ps` elsewhere. Null
 * when it cannot be told.
 * NOTE: /proc is read there and then, and not by the threads Node keeps for reading files, where the look would wait
 * behind whatever work the caller has given them, a picture being encoded among it.
 */
async function residentBytes(pid: number): Promise<number | null> {
  try {
    if (HAS_PROC) {
      const kib = /^VmRSS:\s+(\d+) kB$/m.exec(readFileSync(`/proc/${pid}/status`, "utf8"))?.[1];
      return kib ? Number(kib) * 1024 : null;
    }
    const { stdout } = await execFileAsync("ps", ["-o", "rss=", "-p", String(pid)]);
    return stdout.trim() ? Number(stdout.trim()) * 1024 : null;
  } catch {
    return null;
  }
}

/**
 * NOTE: the engine in a process of its own, watched from outside for what it holds. PDFium's memory is WebAssembly's,
 * which nothing inside the process bounds, so the process is asked what it holds and ended once that passes the
 * limit. It inherits no environment, so nothing the caller keeps there reaches code that reads a stranger's file.
 * NOTE: it is reached over a pipe of its own, and not the channel Node gives a process it starts, which takes in a
 * message of any length before saying it has one.
 */
function inProcess(script: URL, memoryLimit: number, maxAnswerBytes: number): Apart {
  const heapMiB = Math.max(16, Math.floor((memoryLimit * SCRIPT_SHARE) / MIB));
  let child: ChildProcess;
  try {
    child = spawn(process.execPath, [`--max-old-space-size=${heapMiB}`, fileURLToPath(script)], {
      /** NOTE: with glibc, fewer of its memory pools, so what the process holds stays near what it uses. Other C libraries take no notice of it. */
      env: { MALLOC_ARENA_MAX: "2" },
      stdio: ["ignore", "ignore", "ignore", "pipe"],
    });
  } catch (error) {
    /** NOTE: Node says some failures to start on the process it hands back, and throws the others, a machine out of memory among them. Both are the same to a caller. */
    const reason = notStarted(error);
    return { port: UNREACHABLE, whenStopped: (tell) => tell(reason), end: async () => undefined };
  }
  let isOver = false;
  let watch: NodeJS.Timeout | undefined;
  /** NOTE: what stopped the engine before anyone asked to be told, kept for when they do. */
  let already: EngineStopped | undefined;
  let told: (reason: EngineStopped) => void = (reason) => {
    already ??= reason;
  };
  /**
   * INVARIANT: the process is listened to for an error from the moment it is asked for. A process that could not be
   * started says so there and nowhere else, and an error nobody listens for ends the caller's own process.
   * NOTE: such a process never exits, having never run, so its failing to start is its leaving too.
   */
  const left = new Promise<void>((resolve) => {
    child.once("exit", () => resolve());
    child.on("error", (error: unknown) => {
      if (child.pid !== undefined) return told(died(error));
      isOver = true;
      resolve();
      told(notStarted(error));
    });
  });
  /** NOTE: with no open files left to give, a process is started with no pipes at all. */
  const pipe = child.stdio?.[CALLER_PIPE] as Duplex | null | undefined;
  /** NOTE: the pipe breaks when the engine is ended in the middle of writing or of being written to, which is no news. */
  pipe?.on("error", () => undefined);
  const port = pipe
    ? pipePort(pipe, pipe, {
        maxBytes: maxAnswerBytes,
        broken: (why) => {
          isOver = true;
          told(new EngineStopped(BROKEN[why](maxAnswerBytes)));
        },
      })
    : UNREACHABLE;
  return {
    port,
    whenStopped(tell) {
      told = tell;
      if (already) return tell(already);
      const sample = async () => {
        const held = child.pid === undefined ? null : await residentBytes(child.pid);
        if (child.exitCode !== null || child.signalCode !== null) return;
        if (held !== null && held > memoryLimit) {
          isOver = true;
          tell(new EngineStopped(`The PDF engine held more than ${Math.round(memoryLimit / MB)} MB of memory and was stopped.`));
          return;
        }
        watch = setTimeout(() => void sample(), MEMORY_SAMPLE_MS);
      };
      void sample();
      child.on("exit", (exitCode, signal) => {
        clearTimeout(watch);
        if (!isOver) tell(gone(exitCode, signal));
      });
    },
    end: async () => {
      clearTimeout(watch);
      child.kill("SIGKILL");
      await left;
    },
  };
}

/**
 * NOTE: the file as it is sent to the engine. A thread is handed memory, which is then no longer the sender's, so it
 * is given a copy of its own and the caller's bytes stay theirs to keep or store. A process is sent a copy by the
 * pipe itself, so the caller's own bytes go as they are.
 * WARNING: `data.slice()` would not do for the copy: on a Node Buffer it shares the memory, which would then be
 * handed away.
 * INVARIANT: the copy is made here and named nowhere else, so nothing holds it once it is sent, however long the
 * file stays open.
 */
function handedOver(data: Uint8Array, toThread: boolean): Uint8Array {
  if (!toThread) return data;
  const copy = new Uint8Array(data);
  return transfer(copy, [copy.buffer]);
}

/**
 * NOTE: the same engine, apart from the caller for each open file: in a thread of its own, or, given a memory limit,
 * in a process of its own. PDFium's calls block until they finish and cannot be interrupted, so in the caller's
 * thread a page that never finishes stops everything; here it stops only its own thread or process, which is then
 * ended.
 * TRADEOFF: every answer crosses to the caller. From a thread that costs a copy of a page's characters and nothing
 * for its picture, and a file is slower to open by the time a thread takes to start. From a process everything is
 * copied, the file going in and each picture coming out, and a process takes longer to start.
 */
export function isolatedEngine(options: IsolatedOptions = {}): (data: Uint8Array) => Promise<IsolatedPdf> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const script = options.worker ?? new URL("./isolated-worker.ts", import.meta.url);
  const { memoryLimit, maxPageChars, signal } = options;
  const maxAnswerBytes = options.maxAnswerBytes ?? DEFAULT_MAX_ANSWER_BYTES;

  return async (data) => {
    const gaveUp = () => new EngineStopped("The caller gave up on the file, and the PDF engine was stopped.");
    if (signal?.aborted) throw gaveUp();
    const apart = memoryLimit === undefined ? inThread(script) : inProcess(script, memoryLimit, maxAnswerBytes);
    const engine = remote<EngineThread>(apart.port);
    let stopped: EngineStopped | null = null;
    let turn: Promise<unknown> = Promise.resolve();

    /** NOTE: stopping refuses whoever is waiting on the engine with the reason, and whoever asks after. */
    const giveUp = () => stop(gaveUp());
    const stop = (reason: EngineStopped) => {
      if (stopped) return;
      stopped = reason;
      signal?.removeEventListener("abort", giveUp);
      engine.stop(reason);
      void apart.end();
    };

    signal?.addEventListener("abort", giveUp, { once: true });
    apart.whenStopped(stop);

    /** INVARIANT: one call is with the engine at a time, so the time limit measures that call alone and never its wait behind others. */
    const inTurn = <T>(what: string, ask: () => Promise<T>): Promise<T> => {
      const send = async () => {
        if (stopped) throw stopped;
        const timer = setTimeout(() => stop(new EngineStopped(`The PDF engine took longer than ${timeoutMs / 1000} seconds on ${what} and was stopped.`)), timeoutMs);
        try {
          return await ask();
        } finally {
          clearTimeout(timer);
        }
      };
      const answer = turn.then(send);
      turn = answer.catch(() => undefined);
      return answer;
    };

    const close = async () => {
      stop(new EngineStopped("The file was closed."));
      await apart.end();
    };

    let pageCount: number;
    try {
      ({ pageCount } = await inTurn("opening the file", () => engine.call.open(handedOver(data, memoryLimit === undefined), { maxPageChars })));
    } catch (error) {
      await close();
      throw error;
    }

    const page = (index: number) => `page ${index + 1}`;
    const pdf: IsolatedPdf = {
      pageCount,
      pageSize: (index) => inTurn(page(index), () => engine.call.pageSize(index)),
      readPage: (index) => inTurn(page(index), () => engine.call.readPage(index)),
      readText: (index) => inTurn(page(index), () => engine.call.readText(index)),
      drawPage: (index, scale, part) => inTurn(page(index), () => engine.call.drawPage(index, scale, part)),
      close,
    };
    return pdf;
  };
}
