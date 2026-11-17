import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

import type { Reading } from "pagemark-core";

import type { createApp, Store } from "../src/index.ts";

const OUT = path.resolve(import.meta.dirname, "../../../fixtures/out");

type App = ReturnType<typeof createApp>;

export function fixture(name: string) {
  return readFile(path.join(OUT, name));
}

/** NOTE: a store that keeps what it is given in memory, and can say which keys it holds for a document. */
export function memoryStore(): Store & { keysOf: (id: string) => string[] } {
  const kept = new Map<string, Map<string, Uint8Array>>();
  return {
    ids: async () => [...kept.keys()],
    get: async (id, key) => kept.get(id)?.get(key) ?? null,
    put: async (id, key, bytes) => {
      const pieces = kept.get(id) ?? new Map<string, Uint8Array>();
      pieces.set(key, bytes);
      kept.set(id, pieces);
    },
    keysOf: (id) => [...(kept.get(id)?.keys() ?? [])].sort(),
  };
}

/** NOTE: a document's reading once it is no longer being read, whether it was read or failed. */
export async function settled(app: App, id: string): Promise<Reading> {
  for (;;) {
    const reading = (await (await app.request(`/api/documents/${id}/reading`)).json()) as Reading;
    if (reading.status !== "reading") return reading;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** NOTE: adds a file, the fixture of that name unless its bytes are given, and waits until it is no longer being read. */
export async function upload(app: App, name: string, bytes?: Uint8Array): Promise<Reading> {
  const added = await app.request(`/api/documents?name=${name}`, { method: "POST", body: bytes ? new Uint8Array(bytes) : await fixture(name) });
  assert.equal(added.status, 201, await added.clone().text());
  return settled(app, ((await added.json()) as { id: string }).id);
}
