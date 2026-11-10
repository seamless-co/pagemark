import { element } from "./dom.ts";
import type { ViewerPage } from "./types.ts";
import type { ViewPage } from "./view.ts";

/**
 * NOTE: the frame of pagemark's own viewer: the scrolling pane, one element per page in a column, and a layer for
 * what floats beside a place. It holds no behaviour, and the parts lay their own layers over its pages.
 */
export type Stage = {
  scroll: HTMLDivElement;
  floats: HTMLDivElement;
  pages: ReadonlyArray<ViewPage>;
  destroy(): void;
};

export function createStage(container: HTMLElement, pages: ReadonlyArray<ViewerPage>): Stage {
  container.classList.add("pm-viewer");
  const scroll = element("pm-scroll");
  scroll.tabIndex = 0;
  const column = element("pm-column");
  const floats = element("pm-floats");
  scroll.append(column, floats);
  const staged = pages.map((size, index): ViewPage => {
    const node = element("pm-page");
    node.dataset.page = String(index);
    column.append(node);
    return { index, size, node };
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
