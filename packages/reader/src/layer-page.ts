import type { PageLink, PageReading } from "pagemark-core";

import { layerWords } from "./layer-words.ts";
import { pageLinks } from "./links.ts";
import type { OpenPdf, PdfPageText } from "./seams.ts";
import { hiddenWords, isUnpaintedLayer } from "./seen.ts";
import { trustLayer } from "./trust.ts";

/** NOTE: how large a trusted page is drawn to look for words nobody can see: enough for fine print to leave a mark, and quick to draw. */
const SEEN_SCALE = 2;
/** NOTE: the share of an unpainted layer's words that must be seen in the picture for it to be an earlier OCR's reading of a scan, and not words hidden on a page. */
const SCAN_SEEN_SHARE = 0.5;

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * NOTE: what a page's own text layer gives. Trusted, it is a finished reading, hidden words flagged, and whether it
 * is an earlier OCR's layer over a scan. Not trusted, it is the reason, and the page is left for OCR or left unread.
 * `text` is what the engine read, for a caller that goes on to OCR the page. `links` are the page's links either way,
 * since they lie over the page whatever its words are read from.
 */
export type LayerPage =
  | { isTrusted: true; reading: PageReading; isScanLayer: boolean; text: PdfPageText; links: PageLink[] }
  | { isTrusted: false; reason: string; size: { index: number; width: number; height: number }; text: PdfPageText; links: PageLink[] };

/**
 * NOTE: reads one page from its text layer alone, the same way wherever it runs: on a server before OCR is considered,
 * and in a browser where there is no OCR to consider. It needs nothing but an open PDF.
 */
export async function readLayerPage(pdf: OpenPdf, index: number): Promise<LayerPage> {
  const text = await pdf.readPage(index);
  const size = { index, width: round(text.width), height: round(text.height) };
  const layer = layerWords(text);
  const trust = trustLayer(text, layer.words);
  const links = pageLinks(text, pdf.pageCount);
  if (!trust.isTrusted) return { isTrusted: false, reason: trust.reason, size, text, links };

  /** NOTE: looked at where the engine drew it when the engine lends it, so no copy of the page is made only to be thrown away. */
  const hidden = pdf.withDrawnPage
    ? pdf.withDrawnPage(index, SEEN_SCALE, undefined, (raster) => hiddenWords(layer.words, text, raster))
    : hiddenWords(layer.words, text, await pdf.drawPage(index, SEEN_SCALE));
  const hiddenCount = hidden.filter(Boolean).length;
  const isScanLayer = isUnpaintedLayer(text) && layer.words.length - hiddenCount >= layer.words.length * SCAN_SEEN_SHARE;
  const reading: PageReading = {
    ...size,
    source: "layer",
    ...(isScanLayer ? { sourceReason: "written by an earlier OCR" } : {}),
    ...(hiddenCount > 0 ? { hiddenWords: hiddenCount } : {}),
    ...(links.length > 0 ? { links } : {}),
    ...layer,
    words: layer.words.map((word, order) => (hidden[order] ? { ...word, hidden: hidden[order] } : word)),
  };
  return { isTrusted: true, reading, isScanLayer, text, links };
}
