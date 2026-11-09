import type { DocumentSummary, Reading } from "pagemark-core";

async function json<T>(response: Response): Promise<T> {
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? `Request failed (${response.status}).`);
  return body;
}

/** NOTE: where the server keeps a document; a server source is made from it. */
export function documentUrl(id: string): string {
  return `/api/documents/${id}`;
}

export async function listDocuments(): Promise<DocumentSummary[]> {
  return json(await fetch("/api/documents"));
}

export async function uploadDocument(file: File): Promise<DocumentSummary> {
  return json(await fetch(`/api/documents?name=${encodeURIComponent(file.name)}`, { method: "POST", body: file }));
}

export async function getReading(id: string): Promise<Reading> {
  return json(await fetch(`${documentUrl(id)}/reading`));
}
