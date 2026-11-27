import type { OpenPdf } from "pagemark-reader";

/**
 * NOTE: what the engine's thread serves, and what the caller's thread holds a remote of: one file, opened first and
 * then asked page by page. It is the engine's own `OpenPdf` with the opening put in front of it.
 */
export type EngineThread = Pick<OpenPdf, "pageSize" | "readPage" | "drawPage"> & Required<Pick<OpenPdf, "readText">> & {
  open(data: Uint8Array, limits?: { maxPageChars?: number }): Promise<{ pageCount: number }>;
};
