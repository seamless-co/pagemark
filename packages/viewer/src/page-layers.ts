import { element } from "./dom.ts";
import type { ViewPage } from "./view.ts";

/**
 * INVARIANT: a page's layers stand in this order, bottom to top, whichever part asks for its own first: the tiles
 * over the page's picture, then the text, the links, the marks and the caller's attachments. What draws the page
 * lies under the text a reader selects. A link, which a reader presses, lies under the marks, which take no pointer.
 */
const ORDER = ["tiles", "text", "links", "marks", "attached"] as const;

export type PageLayer = (typeof ORDER)[number];

const CLASS: Record<PageLayer, string> = { tiles: "pm-tiles", text: "pm-text", links: "pm-links", marks: "pm-marks", attached: "pm-attached-layer" };

const childOf = (page: ViewPage, layer: PageLayer) => page.node.querySelector<HTMLDivElement>(`:scope > .${CLASS[layer]}`);

/** NOTE: one part's layer over one page, made when first asked for. A part keeps what this gives it. */
export function pageLayer(page: ViewPage, layer: PageLayer): HTMLDivElement {
  const known = childOf(page, layer);
  if (known) return known;
  const node = element(CLASS[layer]);
  const above = ORDER.slice(ORDER.indexOf(layer) + 1)
    .map((later) => childOf(page, later))
    .find((found) => found !== null);
  page.node.insertBefore(node, above ?? null);
  return node;
}

/** NOTE: which page an element is, or lies inside. Parts ask this and never read an attribute a frame may not have set. */
export function pageFinder(pages: ReadonlyArray<ViewPage>): (node: Element | null) => ViewPage | null {
  const known = new Map<Element, ViewPage>(pages.map((page) => [page.node, page]));
  return (node) => {
    for (let at = node; at; at = at.parentElement) {
      const page = known.get(at);
      if (page) return page;
    }
    return null;
  };
}
