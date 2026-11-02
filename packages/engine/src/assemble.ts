import type { Box, Line, PageReading, Word } from "pagemark-core";

export type WordDraft = { text: string; box: Box; edges?: number[]; confidence?: number };

function union(a: Box, b: Box): Box {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

/** NOTE: a page's text, words and lines from its words grouped line by line, in reading order. */
export function assemble(groups: ReadonlyArray<ReadonlyArray<WordDraft>>): Pick<PageReading, "text" | "words" | "lines"> {
  const words: Word[] = [];
  const lines: Line[] = [];
  let text = "";
  for (const group of groups) {
    const first = group[0];
    if (!first) continue;
    if (lines.length > 0) text += "\n";
    const line: Line = { box: first.box, firstWord: words.length, lastWord: words.length };
    group.forEach((draft, index) => {
      if (index > 0) text += " ";
      line.box = union(line.box, draft.box);
      line.lastWord = words.length;
      words.push({ ...draft, line: lines.length, start: text.length, end: text.length + draft.text.length });
      text += draft.text;
    });
    lines.push(line);
  }
  return { text, words, lines };
}
