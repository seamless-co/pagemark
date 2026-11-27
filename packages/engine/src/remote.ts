/**
 * NOTE: calling a thing that lives in another thread as if it were here. One side serves an object. The other holds
 * a remote of it, whose every method sends the call across and answers with what came back. Neither side writes a
 * message by hand, so adding a method means adding it to the object and to its type, and nothing else.
 * NOTE: it knows no kind of thread. A `Port` is made from a browser's worker, from Node's, or from a process of its
 * own, and the rest is the same.
 */

/** NOTE: one end of a channel between two threads. */
export type Port = {
  /** NOTE: sends a message. The memory listed is handed over to the other thread, and is no longer the sender's. */
  post(message: unknown, memory: ArrayBuffer[]): void;
  /** NOTE: calls `listener` with each message that arrives, until the function it returns is called. */
  listen(listener: (message: unknown) => void): () => void;
};

/** NOTE: the same methods, each answering later, since every answer crosses between threads. */
export type Remote<Served> = {
  readonly [Name in keyof Served]: Served[Name] extends (...values: infer Values) => infer Answer ? (...values: Values) => Promise<Awaited<Answer>> : never;
};

type Call = { id: number; method: string; values: unknown[] };
type Reply = { id: number; value: unknown } | { id: number; error: string };

const handedOver = new WeakMap<object, ArrayBuffer[]>();

/**
 * NOTE: marks a value whose memory is handed to the other thread with it, not copied: a file's bytes going in, a
 * page's picture coming out. The sender's own view of that memory is empty afterwards.
 */
export function transfer<Value extends object>(value: Value, memory: ArrayBuffer[]): Value {
  handedOver.set(value, memory);
  return value;
}

const memoryOf = (value: unknown): ArrayBuffer[] => (typeof value === "object" && value !== null ? (handedOver.get(value) ?? []) : []);

const isRecord = (message: unknown): message is Record<string, unknown> => typeof message === "object" && message !== null;

/**
 * NOTE: answers every call that arrives on `port` by running the method of that name on `served`. It returns the
 * function that stops it answering.
 * CONSTRAINT: only a method `served` has as its own is run. A name every object answers to, such as `constructor`,
 * is refused like any name it was not given.
 */
export function serve(port: Port, served: object): () => void {
  const methods = served as Record<string, unknown>;
  return port.listen((message) => {
    if (!isRecord(message) || typeof message.id !== "number" || typeof message.method !== "string" || !Array.isArray(message.values)) return;
    const { id, method, values } = message as Call;
    const run = async () => {
      const own = Object.hasOwn(methods, method) ? methods[method] : undefined;
      if (typeof own !== "function") throw new Error(`The other thread has no ${method}.`);
      return (own as (...given: unknown[]) => unknown).apply(served, values);
    };
    run().then(
      (value) => port.post({ id, value } satisfies Reply, memoryOf(value)),
      (error: unknown) => port.post({ id, error: error instanceof Error ? error.message : String(error) } satisfies Reply, []),
    );
  });
}

/**
 * NOTE: a remote of what the other end of `port` serves. `call` has its methods. `stop` ends it: everyone waiting on
 * an answer is refused with the reason given, and so is every call after.
 * WARNING: other things arrive on a channel besides answers. Node reports the files a thread imports there when a
 * program runs under `node --watch`. Only a reply that carries the id of a call still waiting is taken for an answer.
 */
export function remote<Served extends object>(port: Port): { call: Remote<Served>; stop(reason: Error): void } {
  const waiting = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
  let stopped: Error | null = null;
  let lastId = 0;

  const unlisten = port.listen((message) => {
    if (!isRecord(message) || typeof message.id !== "number") return;
    const asked = waiting.get(message.id);
    if (!asked || !("value" in message || typeof message.error === "string")) return;
    waiting.delete(message.id);
    if (typeof message.error === "string") asked.reject(new Error(message.error));
    else asked.resolve(message.value);
  });

  const send = (method: string, values: unknown[]) =>
    new Promise<unknown>((resolve, reject) => {
      if (stopped) {
        reject(stopped);
        return;
      }
      lastId += 1;
      waiting.set(lastId, { resolve, reject });
      port.post({ id: lastId, method, values } satisfies Call, values.flatMap(memoryOf));
    });

  /** CONSTRAINT: it answers to no `then`, or anything that awaits it would take it for a promise and call that across the threads. */
  const call = new Proxy(
    {},
    {
      get: (_target, method) =>
        typeof method === "string" && method !== "then" ? (...values: unknown[]) => send(method, values) : undefined,
    },
  ) as Remote<Served>;

  return {
    call,
    stop(reason) {
      if (stopped) return;
      stopped = reason;
      unlisten();
      for (const asked of waiting.values()) asked.reject(reason);
      waiting.clear();
    },
  };
}

/** NOTE: a port over a browser's worker, or over a worker's own `self`. */
export function webPort(end: {
  postMessage(message: unknown, transfer: Transferable[]): void;
  addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
  removeEventListener(type: "message", listener: (event: MessageEvent) => void): void;
}): Port {
  return {
    post: (message, memory) => end.postMessage(message, memory),
    listen(listener) {
      const onMessage = (event: MessageEvent) => listener(event.data);
      end.addEventListener("message", onMessage);
      return () => end.removeEventListener("message", onMessage);
    },
  };
}

/** NOTE: a port over one of Node's worker threads, or over a thread's own `parentPort`. */
export function nodePort(end: {
  postMessage(message: unknown, transfer: ArrayBuffer[]): void;
  on(event: "message", listener: (message: unknown) => void): unknown;
  off(event: "message", listener: (message: unknown) => void): unknown;
}): Port {
  return {
    post: (message, memory) => end.postMessage(message, memory),
    listen(listener) {
      end.on("message", listener);
      return () => {
        end.off("message", listener);
      };
    },
  };
}

/**
 * NOTE: a port over a process started with a channel to it, or over such a process's own `process`. Two processes
 * share no memory, so what a thread would be handed is copied across instead.
 */
export function processPort(end: {
  send?(message: unknown): unknown;
  on(event: "message", listener: (message: unknown) => void): unknown;
  off(event: "message", listener: (message: unknown) => void): unknown;
}): Port {
  return {
    post: (message) => {
      end.send?.(message);
    },
    listen(listener) {
      end.on("message", listener);
      return () => {
        end.off("message", listener);
      };
    },
  };
}
