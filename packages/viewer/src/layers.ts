import { clamp, element, placeOver, unionOf } from "./dom.ts";
import type { Stage } from "./stage.ts";
import type { Attachment, Place, Placement, PagePoint, ViewerMark } from "./types.ts";
import type { Viewport } from "./viewport.ts";

const PANE_MARGIN = 4;
const DEFAULT_GAP = 6;

type DrawnMark = { mark: ViewerMark; nodes: HTMLElement[] };

type Float = { element: HTMLElement; place: Place; placement: Exclude<Placement, "over">; gap: number };

/**
 * NOTE: owns everything drawn over a page's picture: marks, kept in named layers so one can change without the rest,
 * and attachments, the caller's own elements held over a place or beside it.
 */
export type Layers = {
  setLayer(layer: string, marks: ReadonlyArray<ViewerMark>): void;
  focusMark(id: string | ReadonlyArray<string> | null, options?: { reveal?: boolean }): void;
  marksAt(point: PagePoint): string[];
  attach(node: HTMLElement, place: Place, options?: { placement?: Placement; gap?: number }): Attachment;
  placeFloats(): void;
  destroy(): void;
};

export function createLayers(stage: Stage, viewport: Viewport): Layers {
  const layers = new Map<string, Map<string, DrawnMark>>();
  const hosts = stage.pages.map(() => new Map<string, HTMLElement>());
  const floats = new Set<Float>();
  /** NOTE: what the caller asked to have in focus, kept whether or not each mark is drawn yet, so a mark whose layer arrives later is lit when it does. */
  let focusedIds: ReadonlyArray<string> = [];

  /** NOTE: beside its place at its own size; it flips to the other side when its side would leave the pane. */
  const placeFloat = (float: Float) => {
    const at = viewport.inContent(float.place.page, float.place.box);
    if (!at) return;
    const own = { width: float.element.offsetWidth, height: float.element.offsetHeight };
    const pane = viewport.pane();
    const fitsAbove = at.y - float.gap - own.height >= pane.y;
    const fitsBelow = at.y + at.height + float.gap + own.height <= pane.y + pane.height;
    let placement = float.placement;
    if (placement === "above" && !fitsAbove && fitsBelow) placement = "below";
    else if (placement === "below" && !fitsBelow && fitsAbove) placement = "above";
    let x = at.x + at.width / 2 - own.width / 2;
    let y = at.y + at.height / 2 - own.height / 2;
    if (placement === "above") y = at.y - float.gap - own.height;
    else if (placement === "below") y = at.y + at.height + float.gap;
    else if (placement === "left") x = at.x - float.gap - own.width;
    else x = at.x + at.width + float.gap;
    if (placement === "above" || placement === "below") {
      const least = pane.x + PANE_MARGIN;
      x = clamp(x, least, Math.max(least, pane.x + pane.width - own.width - PANE_MARGIN));
    }
    float.element.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    float.element.dataset.placement = placement;
  };

  const placeFloats = () => {
    for (const float of floats) placeFloat(float);
  };

  const floatObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      for (const float of floats) if (float.element === entry.target) placeFloat(float);
    }
  });

  const findMark = (id: string): DrawnMark | undefined => {
    for (const drawn of layers.values()) {
      const found = drawn.get(id);
      if (found) return found;
    }
    return undefined;
  };

  const focusMark: Layers["focusMark"] = (id, options) => {
    for (const focused of focusedIds) for (const node of findMark(focused)?.nodes ?? []) node.classList.remove("pm-mark-focused");
    focusedIds = id === null ? [] : typeof id === "string" ? [id] : [...id];
    const targets = focusedIds.flatMap((focused) => findMark(focused) ?? []);
    for (const target of targets) for (const node of target.nodes) node.classList.add("pm-mark-focused");
    const first = targets[0];
    const area = first ? unionOf(first.mark.rects) : null;
    if (options?.reveal && first && area) viewport.revealRect(first.mark.page, area);
  };

  return {
    focusMark,
    placeFloats,

    setLayer(layer, marks) {
      const drawn = new Map<string, DrawnMark>();
      for (const pageHosts of hosts) pageHosts.get(layer)?.replaceChildren();
      for (const mark of marks) {
        const page = stage.pages[mark.page];
        const pageHosts = hosts[mark.page];
        if (!page || !pageHosts) continue;
        let host = pageHosts.get(layer);
        if (!host) {
          host = element("pm-layer");
          host.dataset.layer = layer;
          pageHosts.set(layer, host);
          page.marks.append(host);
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
      const ids: string[] = [];
      for (const drawn of layers.values()) {
        for (const { mark } of drawn.values()) {
          if (mark.page !== point.page) continue;
          const isUnder = mark.rects.some(
            (rect) => point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height,
          );
          if (isUnder) ids.push(mark.id);
        }
      }
      return ids;
    },

    attach(node, place, options) {
      const placement = options?.placement ?? "over";
      if (placement === "over") {
        const put = (to: Place) => {
          const page = stage.pages[to.page];
          if (!page) return;
          placeOver(node, to.box, page.size);
          page.attached.append(node);
        };
        node.classList.add("pm-attached");
        put(place);
        return {
          move: put,
          remove: () => {
            node.classList.remove("pm-attached");
            node.remove();
          },
        };
      }
      const float: Float = { element: node, place, placement, gap: options?.gap ?? DEFAULT_GAP };
      node.classList.add("pm-float");
      stage.floats.append(node);
      floats.add(float);
      floatObserver.observe(node);
      placeFloat(float);
      return {
        move: (to) => {
          float.place = to;
          placeFloat(float);
        },
        remove: () => {
          floats.delete(float);
          floatObserver.unobserve(node);
          node.classList.remove("pm-float");
          node.style.transform = "";
          node.remove();
        },
      };
    },

    destroy() {
      floatObserver.disconnect();
      floats.clear();
    },
  };
}
