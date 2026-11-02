/**
 * NOTE: the smallest thing a framework can follow: a value that can be read now and listened to for changes. A
 * behaviour that changes over time is one of these, so React, Vue or plain code can all bind to it the same way.
 */
export type Readable<T> = {
  get(): T;
  subscribe(listener: () => void): () => void;
};

export type Writable<T> = Readable<T> & {
  set(next: T | ((current: T) => T)): void;
};

export function writable<T>(initial: T): Writable<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set(next) {
      const updated = typeof next === "function" ? (next as (current: T) => T)(value) : next;
      if (Object.is(updated, value)) return;
      value = updated;
      for (const listener of [...listeners]) listener();
    },
  };
}
