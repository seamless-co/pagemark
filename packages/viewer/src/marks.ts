import { element, placeOver, unionOf } from "./dom.ts";
import { pageLayer } from "./page-layers.ts";
import type { PagePoint, ViewerMark } from "./types.ts";
import type { Part, View } from "./view.ts";

type DrawnMark = { mark: ViewerMark; nodes: HTMLElement[] };

/** NOTE: owns the marks drawn over the pages, kept in named layers so one can change without the rest. */
export type Marks = Part & {
  /** NOTE: replaces the marks of one named layer. */
  setLayer(layer: string, marks: ReadonlyArray<ViewerMark>): void;
  /** NOTE: several marks may be in focus at once, as the pieces of one change are; `reveal` brings the first into view. */
  focusMark(id: string | ReadonlyArray<string> | null, options?: { reveal?: boolean }): void;
  /** NOTE: the marks a point lies on, each as it was set. */
  marksAt(point: PagePoint): ViewerMark[];
};

export function createMarks(view: View): Marks {
  const layers = new Map<string, Map<string, DrawnMark>>();
  const hosts = view.pages.map(() => new Map<string, HTMLElement>());
  const own = new Set<HTMLElement>();
  /** NOTE: what the caller asked to have in focus, kept whether or not each mark is drawn yet, so a mark whose layer arrives later is lit when it does. */
  let focusedIds: ReadonlyArray<string> = [];

  const findMark = (id: string): DrawnMark | undefined => {
    for (const drawn of layers.values()) {
      const found = drawn.get(id);
      if (found) return found;
    }
    return undefined;
  };

  const focusMark: Marks["focusMark"] = (id, options) => {
    for (const focused of focusedIds) for (const node of findMark(focused)?.nodes ?? []) node.classList.remove("pm-mark-focused");
    focusedIds = id === null ? [] : typeof id === "string" ? [id] : [...id];
    const targets = focusedIds.flatMap((focused) => findMark(focused) ?? []);
    for (const target of targets) for (const node of target.nodes) node.classList.add("pm-mark-focused");
    const first = targets[0];
    const area = first ? unionOf(first.mark.rects) : null;
    if (options?.reveal && first && area) view.revealRect(first.mark.page, area);
  };

  return {
    focusMark,

    setLayer(layer, marks) {
      const drawn = new Map<string, DrawnMark>();
      for (const pageHosts of hosts) pageHosts.get(layer)?.replaceChildren();
      for (const mark of marks) {
        const page = view.pages[mark.page];
        const pageHosts = hosts[mark.page];
        if (!page || !pageHosts) continue;
        let host = pageHosts.get(layer);
        if (!host) {
          host = element("pm-layer");
          host.dataset.layer = layer;
          pageHosts.set(layer, host);
          const over = pageLayer(page, "marks");
          own.add(over);
          over.append(host);
        }
        const nodes: HTMLElement[] = [];
        for (const rect of mark.rects) {
          const node = element(mark.tone ? `pm-mark pm-mark-${mark.tone}` : "pm-mark");
          node.dataset.markId = mark.id;
          placeOver(node, rect, page.size);
          host.append(node);
          nodes.push(node);
        }
        drawn.set(mark.id, { mark, nodes });
      }
      layers.set(layer, drawn);
      focusMark(focusedIds);
    },

    marksAt(point) {
      const under: ViewerMark[] = [];
      for (const drawn of layers.values()) {
        for (const { mark } of drawn.values()) {
          if (mark.page !== point.page) continue;
          const isUnder = mark.rects.some(
            (rect) => point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height,
          );
          if (isUnder) under.push(mark);
        }
      }
      return under;
    },

    destroy() {
      for (const over of own) over.remove();
      own.clear();
      layers.clear();
    },
  };
}
