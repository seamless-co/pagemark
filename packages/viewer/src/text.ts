import { pageFinder, pageLayer } from "./page-layers.ts";
import { type TextPoint, textBetween } from "./text-between.ts";
import type { ViewerTextLine } from "./types.ts";
import type { Part, View, ViewPage } from "./view.ts";

/** NOTE: how far past the pane a page keeps its words, so a selection can run on while the pages scroll under it. */
const KEPT_AROUND = "100% 0px";
const MEASURED_AT_PX = 100;
const FONT = "sans-serif";

type PagesText = ReadonlyArray<ReadonlyArray<ViewerTextLine> | undefined>;

/**
 * NOTE: owns the text a reader can select: each word of a page as text of its own, laid exactly over the word in the
 * page's picture and left unseen, so the browser's own selection, copy and screen reader work on a page that is an image.
 * NOTE: a word's element holds the word alone, so what the browser lights is the word's own box. The spaces and line
 * breaks a copy needs stand between the words, at no size.
 * CONSTRAINT: only words take the pointer. Were the layer to take it too, a drag through a gap between lines or a
 * margin would jump the selection to the page's first or last word.
 */
export type SelectableText = Part & {
  /**
   * NOTE: gives the pages text a reader can select and copy as on any web page, and a screen reader can read: one
   * list of lines for each page, in page order. A page left out, or `null` for all of them, has none.
   */
  setText(text: PagesText | null): void;
};

export function createText(view: View): SelectableText {
  let text: PagesText = [];
  const drawn = new Map<number, ReadonlyArray<ViewerTextLine>>();
  const layers = new Map<number, HTMLDivElement>();
  const pageIn = pageFinder(view.pages);
  const near = new Set<number>();
  const widths = new Map<string, number>();
  const context = document.createElement("canvas").getContext("2d");
  if (context) context.font = `${MEASURED_AT_PX}px ${FONT}`;

  /** NOTE: how wide a word is for each unit of its font size, in the font the layer is set in. */
  const widthOf = (word: string) => {
    let width = widths.get(word);
    if (width === undefined) {
      width = context ? context.measureText(word).width / MEASURED_AT_PX : word.length / 2;
      widths.set(word, width);
    }
    return width;
  };

  const layerOf = (page: ViewPage) => {
    let layer = layers.get(page.index);
    if (!layer) {
      layer = pageLayer(page, "text");
      layers.set(page.index, layer);
    }
    return layer;
  };

  const clear = (index: number) => {
    if (!drawn.has(index)) return;
    layers.get(index)?.replaceChildren();
    drawn.delete(index);
  };

  const draw = (index: number) => {
    const page = view.pages[index];
    const lines = text[index];
    if (!page || !lines || lines.length === 0) {
      clear(index);
      return;
    }
    if (drawn.get(index) === lines) return;
    const nodes: Node[] = [];
    lines.forEach((line, lineIndex) => {
      line.words.forEach((word, wordIndex) => {
        const natural = widthOf(word.text) * line.box.height;
        const node = document.createElement("span");
        node.className = "pm-word";
        node.textContent = word.text;
        node.dataset.line = String(lineIndex);
        node.dataset.word = String(wordIndex);
        node.style.left = `${(word.box.x / page.size.width) * 100}%`;
        node.style.top = `${(line.box.y / page.size.height) * 100}%`;
        node.style.fontSize = `calc(var(--pm-zoom) * ${line.box.height}px)`;
        if (natural > 0) node.style.transform = `scaleX(${word.box.width / natural})`;
        nodes.push(node);
        if (wordIndex < line.words.length - 1) nodes.push(document.createTextNode(" "));
      });
      nodes.push(document.createElement("br"));
    });
    layerOf(page).replaceChildren(...nodes);
    drawn.set(index, lines);
  };

  /** NOTE: the page whose text holds a node, or null for a node anywhere else, in a page's own content included. */
  const pageOf = (node: Node | null): ViewPage | null => {
    const layer = (node instanceof Element ? node : node?.parentElement)?.closest(".pm-text");
    const page = layer ? pageIn(layer) : null;
    return page && layers.get(page.index) === layer ? page : null;
  };

  /**
   * NOTE: a page a selection starts or ends on keeps its words however far it scrolls, or the selection would go with
   * them. That holds for a selection of nothing too: it is the place a Shift and a press further on extend from.
   */
  const holdsSelectionEnd = (index: number) => {
    const selection = document.getSelection();
    const layer = layers.get(index);
    if (!selection || !layer) return false;
    return layer.contains(selection.anchorNode) || layer.contains(selection.focusNode);
  };

  const sync = (index: number) => {
    if (near.has(index)) draw(index);
    else if (!holdsSelectionEnd(index)) clear(index);
  };

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const page = pageIn(entry.target);
        if (!page) continue;
        if (entry.isIntersecting) near.add(page.index);
        else near.delete(page.index);
        sync(page.index);
      }
    },
    { root: view.pane, rootMargin: KEPT_AROUND },
  );
  for (const page of view.pages) observer.observe(page.node);

  const onSelectionChange = () => {
    for (const index of [...drawn.keys()]) if (!near.has(index)) sync(index);
  };

  /** NOTE: a press anywhere but on a word puts the selection down, as a click beside a paragraph does. */
  const onDown = (event: PointerEvent) => {
    if (event.target instanceof Element && event.target.closest(".pm-word, .pm-float, .pm-attached, .pm-link")) return;
    const selection = document.getSelection();
    if (selection && !selection.isCollapsed && pageOf(selection.anchorNode) && pageOf(selection.focusNode)) selection.removeAllRanges();
  };

  const wordsOf = (page: ViewPage) => [...(layers.get(page.index)?.querySelectorAll<HTMLElement>(".pm-word") ?? [])];

  const pointAt = (page: ViewPage, node: HTMLElement, offset: number): TextPoint => ({
    page: page.index,
    line: Number(node.dataset.line),
    word: Number(node.dataset.word),
    offset,
  });

  /** NOTE: how many of a word's characters come before an end of the selection; `otherwise` when that end lies outside the word. */
  const charsBefore = (word: HTMLElement, container: Node, offset: number, otherwise: number) => {
    if (container === word) return offset === 0 ? 0 : (word.textContent ?? "").length;
    return word.contains(container) ? offset : otherwise;
  };

  /**
   * NOTE: what a copy takes is read from the lines the viewer was given, not from the page: the pages between a
   * selection's two ends give their words back as they scroll away, so the page alone would copy a selection with a hole.
   */
  const onCopy = (event: ClipboardEvent) => {
    const selection = document.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed || !event.clipboardData) return;
    const range = selection.getRangeAt(0);
    const firstPage = pageOf(range.startContainer);
    const lastPage = pageOf(range.endContainer);
    if (!firstPage || !lastPage) return;
    const first = wordsOf(firstPage).find((node) => range.intersectsNode(node));
    const last = wordsOf(lastPage).findLast((node) => range.intersectsNode(node));
    if (!first || !last) return;
    const from = pointAt(firstPage, first, charsBefore(first, range.startContainer, range.startOffset, 0));
    const to = pointAt(lastPage, last, charsBefore(last, range.endContainer, range.endOffset, (last.textContent ?? "").length));
    event.clipboardData.setData("text/plain", textBetween(text, from, to));
    event.preventDefault();
  };

  document.addEventListener("selectionchange", onSelectionChange);
  view.pane.addEventListener("pointerdown", onDown);
  view.pane.addEventListener("copy", onCopy);

  return {
    setText(next) {
      text = next ?? [];
      for (const index of [...drawn.keys()]) if (text[index] !== drawn.get(index)) clear(index);
      for (const index of near) draw(index);
    },

    destroy() {
      observer.disconnect();
      document.removeEventListener("selectionchange", onSelectionChange);
      view.pane.removeEventListener("pointerdown", onDown);
      view.pane.removeEventListener("copy", onCopy);
      for (const layer of layers.values()) layer.remove();
      layers.clear();
      drawn.clear();
    },
  };
}
