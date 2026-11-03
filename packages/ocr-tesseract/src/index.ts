import { createRequire } from "node:module";
import path from "node:path";

import { createWorker, type Worker } from "tesseract.js";

import { type OcrEngine, settleEdges, type WordDraft } from "pagemark-reader";

const HAS_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
/** NOTE: below this, a word with no letter or digit is usually a ruled line or a speck read as punctuation. */
const MIN_SYMBOL_CONFIDENCE = 60;

type TesseractBox = { x0: number; y0: number; x1: number; y1: number };
type TesseractWord = { text: string; confidence: number; bbox: TesseractBox; symbols?: Array<{ text: string; bbox: TesseractBox }> };

function draft(word: TesseractWord): WordDraft {
  const box = { x: word.bbox.x0, y: word.bbox.y0, width: word.bbox.x1 - word.bbox.x0, height: word.bbox.y1 - word.bbox.y0 };
  const symbols = word.symbols ?? [];
  let measured: number[] | undefined;
  if (symbols.length > 0 && symbols.length === [...word.text].length) {
    measured = [box.x];
    for (let index = 1; index < symbols.length; index += 1) {
      const previous = symbols[index - 1];
      const symbol = symbols[index];
      const last = measured[measured.length - 1] ?? box.x;
      measured.push(previous && symbol ? Math.max(last, (previous.bbox.x1 + symbol.bbox.x0) / 2) : last);
    }
    measured.push(box.x + box.width);
  }
  return { text: word.text, box, edges: settleEdges(word.text, box, measured), confidence: Math.round(word.confidence) };
}

export function tesseractEngine(language = "eng"): OcrEngine {
  let worker: Promise<Worker> | null = null;
  const start = () => {
    const data = path.dirname(createRequire(import.meta.url).resolve(`@tesseract.js-data/${language}/package.json`));
    return createWorker(language, 1, { langPath: path.join(data, "4.0.0_best_int"), gzip: true, cacheMethod: "none" });
  };
  return {
    name: "tesseract",
    async recognize(image) {
      worker ??= start();
      const { data } = await (await worker).recognize(Buffer.from(image), {}, { blocks: true });
      const lines: WordDraft[][] = [];
      for (const block of data.blocks ?? []) {
        for (const paragraph of block.paragraphs) {
          for (const line of paragraph.lines) {
            const words = (line.words as TesseractWord[])
              .filter((word) => word.text.trim() !== "" && (HAS_LETTER_OR_DIGIT.test(word.text) || word.confidence >= MIN_SYMBOL_CONFIDENCE))
              .map(draft);
            if (words.length > 0) lines.push(words);
          }
        }
      }
      return lines;
    },
    async close() {
      if (worker) await (await worker).terminate();
      worker = null;
    },
  };
}
