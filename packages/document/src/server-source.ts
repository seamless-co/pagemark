import type { PageReading, Reading } from "pagemark-core";

import type { DocumentSource } from "./source.ts";

export type ServerSourceOptions = {
  /** NOTE: what fetches the words, for a caller whose requests carry something of their own, as a session does. The browser fetches the pictures by their address. */
  fetch?: typeof fetch;
};

/**
 * NOTE: a document kept by a pagemark server, at the address the server gives it, such as `/api/documents/<id>`. The
 * server has read it, scans included, and draws its pages, so nothing is fetched to name a picture.
 */
export function serverSource(url: string, options: ServerSourceOptions = {}): DocumentSource {
  const base = url.replace(/\/+$/, "");
  const ask = async <T>(address: string): Promise<T> => {
    const response = await (options.fetch ?? fetch)(address);
    const body = (await response.json()) as T & { error?: string };
    if (!response.ok) throw new Error(body.error ?? `Request failed (${response.status}).`);
    return body;
  };
  const picture = (page: number, scale: number) => `${base}/pages/${page}/image?scale=${scale}`;
  return {
    outline: () => ask<Reading>(base),
    pages: (from, count) => ask<PageReading[]>(`${base}/pages?from=${from}&count=${count}`),
    pageImage: picture,
    tile: (page, scale, box) => `${picture(page, scale)}&x=${box.x}&y=${box.y}&width=${box.width}&height=${box.height}`,
    release: () => undefined,
    close: () => undefined,
  };
}
