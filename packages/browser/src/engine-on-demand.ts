/**
 * NOTE: an engine kept only while it is used: once nothing has asked it for anything for `stopAfterMs`, it is stopped,
 * giving back what it holds, and the next job starts another, which every job that asks meanwhile waits for.
 * Without `stopAfterMs` it runs until it is closed.
 */
export type EngineOnDemand<E> = {
  /** NOTE: says a job has begun, from the moment it is queued; the engine is not stopped while any job is held. Call what it gives back once the job is over. */
  hold(): () => void;
  /** NOTE: the running engine, started again first if it was stopped. Ask for it under a hold, so the engine is counted down once the job is over. */
  engine(): Promise<E>;
  close(): void;
};

export type EngineOnDemandOptions<E> = {
  start: () => Promise<E>;
  stop: (engine: E) => void;
  stopAfterMs?: number;
};

const CLOSED = "The document was closed.";

/** NOTE: the longest a timer waits; a longer time, as `Infinity`, is waited as none at all. */
const LONGEST_WAIT_MS = 2 ** 31 - 1;

export function engineOnDemand<E>(first: E, options: EngineOnDemandOptions<E>): EngineOnDemand<E> {
  const { start, stop } = options;
  /** NOTE: a time a timer cannot wait, as 0, a negative one, `NaN` or past `LONGEST_WAIT_MS`, is taken as never rather than at once. */
  const asked = options.stopAfterMs;
  const stopAfterMs = asked !== undefined && asked > 0 && asked <= LONGEST_WAIT_MS ? asked : undefined;
  let running: E | null = first;
  let starting: Promise<E> | null = null;
  let held = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isClosed = false;

  const keep = () => {
    clearTimeout(timer);
    timer = undefined;
  };

  /**
   * NOTE: counts down to stopping the running engine. It is called only once nothing is held, and a hold or a close
   * clears it, so a stop never lands on a job at work or in the queue.
   * INVARIANT: a closed engine has none running, so there is nothing to count down for.
   */
  const rest = () => {
    keep();
    const idle = running;
    if (stopAfterMs === undefined || idle === null) return;
    timer = setTimeout(() => {
      timer = undefined;
      running = null;
      stop(idle);
    }, stopAfterMs);
  };

  rest();

  return {
    hold() {
      keep();
      held += 1;
      let isOver = false;
      return () => {
        if (isOver) return;
        isOver = true;
        held -= 1;
        if (held === 0) rest();
      };
    },

    engine() {
      if (isClosed) return Promise.reject(new Error(CLOSED));
      if (running !== null) return Promise.resolve(running);
      starting ??= start().then(
        (made) => {
          starting = null;
          if (isClosed) {
            stop(made);
            throw new Error(CLOSED);
          }
          running = made;
          return made;
        },
        (problem: unknown) => {
          starting = null;
          throw problem;
        },
      );
      return starting;
    },

    close() {
      isClosed = true;
      keep();
      if (running === null) return;
      stop(running);
      running = null;
    },
  };
}
