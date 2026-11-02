import { clamp } from "./dom.ts";
import type { Layers } from "./layers.ts";
import type { Stage } from "./stage.ts";
import type { PagePoint, ViewerOptions } from "./types.ts";
import type { Viewport } from "./viewport.ts";

const DRAG_THRESHOLD_PX = 4;

/**
 * NOTE: owns what the pointer does over the pages and reports it in page units: where it is, which marks it is over, a
 * press, and a drag held inside the page it started on. It decides nothing about what those mean.
 */
export type Pointer = {
  /** NOTE: reports again where the pointer is, for when the pages moved under a pointer that did not. */
  report(): void;
  destroy(): void;
};

type PointerOptions = Pick<ViewerOptions, "onPointer" | "onPointerMarks" | "onDrag" | "onPress">;

export function createPointer(stage: Stage, viewport: Viewport, layers: Layers, options: PointerOptions): Pointer {
  const { scroll } = stage;
  let frame = 0;
  let last: { clientX: number; clientY: number } | null = null;
  let press: { pointerId: number; clientX: number; clientY: number; start: PagePoint; isDragging: boolean } | null = null;
  let marksUnder = "";

  const report = () => {
    frame = 0;
    if (press?.isDragging) return;
    const point = last ? viewport.pointAt(last.clientX, last.clientY) : null;
    options.onPointer?.(point);
    const ids = point ? layers.marksAt(point) : [];
    const key = ids.join("\n");
    if (key === marksUnder) return;
    marksUnder = key;
    options.onPointerMarks?.(ids, point);
  };

  const reportSoon = () => {
    if (!frame) frame = requestAnimationFrame(report);
  };

  const dragTo = (start: PagePoint, clientX: number, clientY: number) => {
    const size = stage.pages[start.page]?.size ?? { width: 0, height: 0 };
    const point = viewport.pointOn(start.page, clientX, clientY) ?? start;
    return { x: clamp(point.x, 0, size.width), y: clamp(point.y, 0, size.height) };
  };

  const onDown = (event: PointerEvent) => {
    if (event.button !== 0 || event.pointerType === "touch") return;
    if (event.target instanceof Element && event.target.closest(".pm-float, .pm-attached")) return;
    const start = viewport.pointAt(event.clientX, event.clientY);
    if (!start) return;
    press = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, start, isDragging: false };
    scroll.setPointerCapture(event.pointerId);
  };

  const onMove = (event: PointerEvent) => {
    last = { clientX: event.clientX, clientY: event.clientY };
    if (!press || press.pointerId !== event.pointerId) {
      reportSoon();
      return;
    }
    const from = { x: press.start.x, y: press.start.y };
    if (!press.isDragging) {
      if (Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) < DRAG_THRESHOLD_PX) return;
      press.isDragging = true;
      options.onPointer?.(null);
      options.onDrag?.({ phase: "start", page: press.start.page, from, to: from });
    }
    options.onDrag?.({ phase: "move", page: press.start.page, from, to: dragTo(press.start, event.clientX, event.clientY) });
  };

  const onUp = (event: PointerEvent) => {
    if (!press || press.pointerId !== event.pointerId) return;
    const ended = press;
    press = null;
    if (scroll.hasPointerCapture(event.pointerId)) scroll.releasePointerCapture(event.pointerId);
    if (ended.isDragging) {
      const to = dragTo(ended.start, event.clientX, event.clientY);
      options.onDrag?.({ phase: "end", page: ended.start.page, from: { x: ended.start.x, y: ended.start.y }, to });
    } else {
      options.onPress?.(ended.start, layers.marksAt(ended.start));
    }
    reportSoon();
  };

  const onLeave = () => {
    last = null;
    reportSoon();
  };

  scroll.addEventListener("pointerdown", onDown);
  scroll.addEventListener("pointermove", onMove);
  scroll.addEventListener("pointerup", onUp);
  scroll.addEventListener("pointercancel", onUp);
  scroll.addEventListener("pointerleave", onLeave);

  return {
    report,

    destroy() {
      cancelAnimationFrame(frame);
      scroll.removeEventListener("pointerdown", onDown);
      scroll.removeEventListener("pointermove", onMove);
      scroll.removeEventListener("pointerup", onUp);
      scroll.removeEventListener("pointercancel", onUp);
      scroll.removeEventListener("pointerleave", onLeave);
    },
  };
}
