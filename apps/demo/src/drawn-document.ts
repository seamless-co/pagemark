import { browserSource } from "pagemark-browser";
import type { DocumentSummary } from "pagemark-core";
import { type DocumentSource, type Handover, type HandoverSource, handoverSource, serverSource, splitSource } from "pagemark-document";
import { useDocument, useReadable } from "pagemark-react";
import { useEffect } from "react";

import { documentUrl } from "./api.ts";

/** NOTE: who turns the pages into pictures: the server, this browser, or the server until this browser's engine has arrived. */
export type DrawMode = "server" | "browser" | "auto";
export const DRAW_MODES: ReadonlyArray<DrawMode> = ["server", "browser", "auto"];

const NOT_HANDED_OVER: Handover = { second: "waiting", error: null };
const ENGINE_URL = "/api/engine/pdfium.wasm";

function isHandover(source: DocumentSource): source is HandoverSource {
  return "state" in source;
}

export function initialDrawMode(): DrawMode {
  const asked = new URLSearchParams(window.location.search).get("draw") ?? window.localStorage.getItem("pagemark-draw");
  return DRAW_MODES.find((mode) => mode === asked) ?? "server";
}

/**
 * NOTE: the open document, drawn the way that was chosen. The words always come from the server, which has read
 * the scans; only a PDF's pictures can be this browser's. What kind the file is comes from the list, so the
 * document is opened once, already drawn the right way: `listed` is its entry there, and `isListed` says the list
 * has arrived, for a document the list does not have.
 */
export function useDrawnDocument(id: string | null, listed: DocumentSummary | undefined, isListed: boolean, drawMode: DrawMode, onError: (message: string) => void) {
  const drawnBy: DrawMode = listed?.kind === "pdf" ? drawMode : "server";
  const document = useDocument(id && (listed || isListed) ? `${id} ${drawnBy}` : null, (): DocumentSource => {
    const url = documentUrl(id ?? "");
    const server = serverSource(url);
    if (drawnBy === "server") return server;
    const browser = browserSource(async () => (await fetch(`${url}/file`)).blob(), { wasmUrl: ENGINE_URL });
    if (drawnBy === "auto") return handoverSource(server, browser);
    browser.outline().catch((problem: Error) => onError(`This browser could not draw the pages itself: ${problem.message}`));
    return splitSource({ words: server, pictures: browser });
  });

  const handover = document && isHandover(document.source) ? document.source : null;
  const engine = useReadable(handover?.state ?? null, NOT_HANDED_OVER);

  useEffect(() => {
    if (engine.error) onError(`This browser could not draw the pages itself: ${engine.error}`);
  }, [engine.error, onError]);

  return { document, engine, isDrawnHere: drawnBy !== "server" && (handover === null || engine.second === "ready") };
}
