import { element } from "./dom.ts";
import type { ViewerPage } from "./types.ts";

/**
 * NOTE: one page's place in the document: the element sized to it, and the layers over its picture.
 * INVARIANT: the layers stand in this order, bottom to top: the picture and its tiles, then `text`, the links,
 * `marks` and `attached`. A part that draws the page puts its layer before `text`, so the text a reader selects is
 * never under it. One a reader presses, as a link, goes before `marks`, which take no pointer.
 */
export type StagePage = {
  index: number;
  size: ViewerPage;
  node: HTMLDivElement;
  text: HTMLDivElement;
  marks: HTMLDivElement;
  attached: HTMLDivElement;
};

/**
 * NOTE: the elements every part of the viewer shares: the scrolling pane, one element per page in a column, and a layer
 * for what floats beside a place. It holds no behaviour; the parts add theirs.
 */
export type Stage = {
  scroll: HTMLDivElement;
  floats: HTMLDivElement;
  pages: ReadonlyArray<StagePage>;
  destroy(): void;
};

export function createStage(container: HTMLElement, pages: ReadonlyArray<ViewerPage>): Stage {
  container.classList.add("pm-viewer");
  const scroll = element("pm-scroll");
  scroll.tabIndex = 0;
  const column = element("pm-column");
  const floats = element("pm-floats");
  scroll.append(column, floats);
  const staged = pages.map((size, index): StagePage => {
    const node = element("pm-page");
    node.dataset.page = String(index);
    const text = element("pm-text");
    const marks = element("pm-marks");
    const attached = element("pm-attached-layer");
    node.append(text, marks, attached);
    column.append(node);
    return { index, size, node, text, marks, attached };
  });
  container.replaceChildren(scroll);
  return {
    scroll,
    floats,
    pages: staged,
    destroy: () => {
      container.classList.remove("pm-viewer");
      container.replaceChildren();
    },
  };
}
