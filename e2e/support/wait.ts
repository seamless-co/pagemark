/**
 * NOTE: reads a value again until it holds, or until `timeout` runs out, and gives back the last one read either way.
 * A check waits for what a fixed wait stood for, and its own assertion still says what did not hold.
 */
export async function until<T>(read: () => Promise<T>, holds: (value: T) => boolean, timeout = 15_000): Promise<T> {
  const giveUpAt = Date.now() + timeout;
  for (;;) {
    const value = await read();
    if (holds(value) || Date.now() >= giveUpAt) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
