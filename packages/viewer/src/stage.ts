import { element } from "./dom.ts";
import type { ViewerPage } from "./types.ts";
import type { ViewPage } from "./view.ts";

/**
 * NOTE: the frame of pagemark's own viewer: the scrolling pane, one element per page in a column, and a layer for
 * what floats beside a place. It holds no behaviour, and the parts lay their own layers over its pages.
 */
export type Stage = {
  scroll: HTMLDivElement;
  /** NOTE: what holds the pages one under another, and is laid out again at each zoom. */
  column: HTMLDivElement;
  floats: HTMLDivElement;
  pages: ReadonlyArray<StagePage>;
  destroy(): void;
};

/**
 * NOTE: a page of the stage is two elements. `box` is what the column lays out, as large as the page is on the
 * screen. `node` is the sheet inside it, as large as the page itself, which the parts draw in and the stylesheet
 * turns. Unturned, the two are the same size.
 */
export type StagePage = ViewPage & { readonly box: HTMLElement };

export function createStage(container: HTMLElement, pages: ReadonlyArray<ViewerPage>, label?: string): Stage {
  container.classList.add("pm-viewer");
  const scroll = element("pm-scroll");
  scroll.tabIndex = 0;
  if (label !== undefined) {
    scroll.setAttribute("role", "group");
    scroll.setAttribute("aria-label", label);
  }
  const column = element("pm-column");
  const floats = element("pm-floats");
  scroll.append(column, floats);
  const staged = pages.map((size, index): StagePage => {
    const box = element("pm-page");
    box.dataset.page = String(index);
    const node = element("pm-sheet");
    box.append(node);
    column.append(box);
    return { index, size, node, box };
  });
  container.replaceChildren(scroll);
  return {
    scroll,
    column,
    floats,
    pages: staged,
    destroy: () => {
      container.classList.remove("pm-viewer");
      container.replaceChildren();
    },
  };
}
