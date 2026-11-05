import type { Box, PageReading } from "pagemark-core";

export type Request = { id: number } & (
  | { kind: "open"; data: ArrayBuffer; wasmUrl: string }
  | { kind: "draw"; page: number; scale: number; part?: Box }
  | { kind: "read"; page: number }
  | { kind: "close" }
);

export type Result =
  | { kind: "open"; pages: Array<{ width: number; height: number }> }
  | { kind: "draw"; picture: Blob }
  | { kind: "read"; reading: PageReading; isTrusted: boolean; reason?: string }
  | { kind: "close" };

export type Answer = { id: number; result?: Result; error?: string };
