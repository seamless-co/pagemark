import type { Box, DocumentSummary, PageReading, Reading } from "pagemark-core";

async function json<T>(response: Response): Promise<T> {
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? `Request failed (${response.status}).`);
  return body;
}

export async function listDocuments(): Promise<DocumentSummary[]> {
  return json(await fetch("/api/documents"));
}

export async function uploadDocument(file: File): Promise<DocumentSummary> {
  return json(await fetch(`/api/documents?name=${encodeURIComponent(file.name)}`, { method: "POST", body: file }));
}

/** NOTE: the document's pages without their words, which is all the viewer needs to start. */
export async function getOutline(id: string): Promise<Reading> {
  return json(await fetch(`/api/documents/${id}`));
}

export async function getPageReadings(id: string, from: number, count: number): Promise<PageReading[]> {
  return json(await fetch(`/api/documents/${id}/pages?from=${from}&count=${count}`));
}

export async function getReading(id: string): Promise<Reading> {
  return json(await fetch(`/api/documents/${id}/reading`));
}

export function pageImageUrl(id: string, page: number, scale: number): string {
  return `/api/documents/${id}/pages/${page}/image?scale=${scale}`;
}

export function pageTileUrl(id: string, page: number, scale: number, box: Box): string {
  return `/api/documents/${id}/pages/${page}/image?scale=${scale}&x=${box.x}&y=${box.y}&width=${box.width}&height=${box.height}`;
}
