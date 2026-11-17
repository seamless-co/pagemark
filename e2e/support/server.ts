import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import type { Reading } from "../../packages/core/src/index.ts";

/** NOTE: where the demo and the server the checks drive are, and the made-up files the server is given. */
export const DEMO = process.env.PAGEMARK_DEMO ?? "http://localhost:5183";
export const API = process.env.PAGEMARK_API ?? "http://localhost:8787";
export const FIXTURES = path.resolve(import.meta.dirname, "../../fixtures/out");

type Summary = { id: string; name: string; status: string };

export async function documents(): Promise<Summary[]> {
  return (await (await fetch(`${API}/api/documents`)).json()) as Summary[];
}

/** NOTE: gives the server every made-up file it has not read yet, and waits until it has read all of them. */
export async function uploadFixtures(): Promise<void> {
  const known = new Set((await documents()).map((entry) => entry.name));
  for (const name of await readdir(FIXTURES)) {
    if (known.has(name)) continue;
    await fetch(`${API}/api/documents?name=${encodeURIComponent(name)}`, { method: "POST", body: await readFile(path.join(FIXTURES, name)) });
  }
  for (let attempt = 0; attempt < 240; attempt += 1) {
    if ((await documents()).every((entry) => entry.status !== "reading")) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("The made-up files were not read in time.");
}

let named: Promise<Map<string, string>> | undefined;

/** NOTE: the id the server gave a made-up file. The files are given to it once, before the first check. */
export async function idOf(name: string): Promise<string> {
  named ??= documents().then((all) => new Map(all.map((entry) => [entry.name, entry.id])));
  const id = (await named).get(name);
  assert.ok(id, `${name} is uploaded`);
  return id;
}

export async function reading(id: string): Promise<Reading> {
  return (await (await fetch(`${API}/api/documents/${id}/reading`)).json()) as Reading;
}
