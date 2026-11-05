import type { PagePart } from "pagemark-reader";

/** NOTE: what the caller's thread asks the engine's thread, and what comes back. */
export type Ask =
  | { kind: "open"; data: Uint8Array }
  | { kind: "size"; index: number }
  | { kind: "read"; index: number }
  | { kind: "draw"; index: number; scale: number; part?: PagePart };

export type Call = Ask & { id: number };

export type Reply = { id: number; value: unknown } | { id: number; error: string };
