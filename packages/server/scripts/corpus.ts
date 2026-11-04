import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { openPdf } from "pagemark-engine";
import { tesseractEngine } from "pagemark-ocr-tesseract";
import { readDocument } from "pagemark-reader/pipeline";

/** NOTE: prints counts only, never a file's name or words, because a corpus may describe real people. */
const [folder, minutes = "8"] = process.argv.slice(2);
if (!folder) throw new Error("usage: corpus.ts <folder> [minutes]");
const deadline = Date.now() + Number(minutes) * 60_000;
const files = (await readdir(folder, { recursive: true })).filter((name) => /\.(pdf|png|jpe?g)$/i.test(name)).sort();
const ocr = tesseractEngine();
const pages = new Map<string, number>();
const failures = new Map<string, number>();
/** NOTE: what kind of word was taken for hidden, said without the word: why, whether it has a letter or digit, and how long it is. */
const hidden = new Map<string, number>();
const hiddenPerFile: number[] = [];
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
let read = 0;
let words = 0;
let slowest = 0;
const started = Date.now();
for (const name of files) {
  if (Date.now() > deadline) break;
  const began = Date.now();
  try {
    const result = await readDocument(await readFile(path.join(folder, name)), { openPdf, ocr });
    let hiddenHere = 0;
    for (const page of result.pages) {
      const key = page.source === "layer" ? `text layer${page.sourceReason ? `: ${page.sourceReason}` : ""}` : `OCR: ${page.sourceReason}`;
      pages.set(key, (pages.get(key) ?? 0) + 1);
      words += page.words.length;
      for (const word of page.words) {
        if (!word.hidden) continue;
        hiddenHere += 1;
        const length = [...word.text].length;
        const kind = `${word.hidden}, ${LETTER_OR_DIGIT.test(word.text) ? "with a letter or digit" : "symbols only"}, ${length <= 2 ? "1 or 2 characters" : "3 or more characters"}`;
        hidden.set(kind, (hidden.get(kind) ?? 0) + 1);
      }
    }
    hiddenPerFile.push(hiddenHere);
    read += 1;
  } catch (error) {
    const reason = (error instanceof Error ? error.message : String(error)).slice(0, 60);
    failures.set(reason, (failures.get(reason) ?? 0) + 1);
  }
  slowest = Math.max(slowest, Date.now() - began);
}
await ocr.close();
console.log(
  JSON.stringify(
    {
      files: files.length,
      read,
      failed: Object.fromEntries(failures),
      pages: Object.fromEntries(pages),
      words,
      hiddenWordsInEachFile: hiddenPerFile,
      hiddenWordsByKind: Object.fromEntries(hidden),
      seconds: Math.round((Date.now() - started) / 1000),
      slowestFileMs: slowest,
    },
    null,
    1,
  ),
);
