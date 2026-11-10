/**
 * NOTE: the events of one thing: who listens to each, and telling them. Each event has a name and the values its
 * listeners are called with, so a listener is checked against the event it asks for.
 * INVARIANT: listeners hear an event in the order they asked. One taken away while an event is being told still
 * hears that one, so no listener's leaving changes what another hears.
 */
export type Events<Told extends { [Name in keyof Told]: unknown[] }> = {
  /** NOTE: calls `listener` each time the event is told, until the function it returns is called. */
  on<Name extends keyof Told>(name: Name, listener: (...values: Told[Name]) => void): () => void;
  emit<Name extends keyof Told>(name: Name, ...values: Told[Name]): void;
  clear(): void;
};

type Listener = (...values: unknown[]) => void;

export function createEvents<Told extends { [Name in keyof Told]: unknown[] }>(): Events<Told> {
  const asked = new Map<keyof Told, ReadonlyArray<{ listener: Listener }>>();

  return {
    /** NOTE: each asking is kept as its own entry, so the same function asked for twice hears twice and stops one at a time. */
    on(name, listener) {
      const asking = { listener: listener as unknown as Listener };
      asked.set(name, [...(asked.get(name) ?? []), asking]);
      return () => {
        asked.set(name, (asked.get(name) ?? []).filter((each) => each !== asking));
      };
    },

    emit(name, ...values) {
      for (const { listener } of asked.get(name) ?? []) listener(...values);
    },

    clear() {
      asked.clear();
    },
  };
}
