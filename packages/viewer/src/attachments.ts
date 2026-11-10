import { clamp, placeOver } from "./dom.ts";
import { pageLayer } from "./page-layers.ts";
import type { Attachment, Place, Placement } from "./types.ts";
import type { Part, View } from "./view.ts";

const PANE_MARGIN = 4;
const DEFAULT_GAP = 6;

type Float = { element: HTMLElement; place: Place; placement: Exclude<Placement, "over">; gap: number };

/** NOTE: owns the caller's own elements held at a place on a page: over it, scaling with the page, or beside it at their own size. */
export type Attachments = Part & {
  /** NOTE: puts the caller's element at a place on a page and keeps it there; the element's content and behaviour stay the caller's. */
  attach(node: HTMLElement, place: Place, options?: { placement?: Placement; gap?: number }): Attachment;
};

export function createAttachments(view: View): Attachments {
  const floats = new Set<Float>();
  const own = new Set<HTMLElement>();

  /** NOTE: beside its place at its own size; it flips to the other side when its side would leave the pane. */
  const placeFloat = (float: Float) => {
    const at = view.inContent(float.place.page, float.place.box);
    if (!at) return;
    const size = { width: float.element.offsetWidth, height: float.element.offsetHeight };
    const pane = view.paneBox();
    const fitsAbove = at.y - float.gap - size.height >= pane.y;
    const fitsBelow = at.y + at.height + float.gap + size.height <= pane.y + pane.height;
    let placement = float.placement;
    if (placement === "above" && !fitsAbove && fitsBelow) placement = "below";
    else if (placement === "below" && !fitsBelow && fitsAbove) placement = "above";
    let x = at.x + at.width / 2 - size.width / 2;
    let y = at.y + at.height / 2 - size.height / 2;
    if (placement === "above") y = at.y - float.gap - size.height;
    else if (placement === "below") y = at.y + at.height + float.gap;
    else if (placement === "left") x = at.x - float.gap - size.width;
    else x = at.x + at.width + float.gap;
    if (placement === "above" || placement === "below") {
      const least = pane.x + PANE_MARGIN;
      x = clamp(x, least, Math.max(least, pane.x + pane.width - size.width - PANE_MARGIN));
    }
    float.element.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    float.element.dataset.placement = placement;
  };

  const floatObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      for (const float of floats) if (float.element === entry.target) placeFloat(float);
    }
  });

  const unwatch = view.onChange(() => {
    for (const float of floats) placeFloat(float);
  });

  const letGo = (float: Float) => {
    floats.delete(float);
    floatObserver.unobserve(float.element);
    float.element.classList.remove("pm-float");
    float.element.style.transform = "";
    float.element.remove();
  };

  return {
    attach(node, place, options) {
      const placement = options?.placement ?? "over";
      if (placement === "over") {
        const put = (to: Place) => {
          const page = view.pages[to.page];
          if (!page) return;
          placeOver(node, to.box, page.size);
          const over = pageLayer(page, "attached");
          own.add(over);
          over.append(node);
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
      view.floats.append(node);
      floats.add(float);
      floatObserver.observe(node);
      placeFloat(float);
      return {
        move: (to) => {
          float.place = to;
          placeFloat(float);
        },
        remove: () => letGo(float),
      };
    },

    destroy() {
      unwatch();
      for (const float of [...floats]) letGo(float);
      floatObserver.disconnect();
      for (const over of own) over.remove();
      own.clear();
    },
  };
}
