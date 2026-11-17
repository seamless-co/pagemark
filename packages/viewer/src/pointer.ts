import { clamp, glide } from "./dom.ts";
import type { PagePoint, ViewerDrag, ViewerMark } from "./types.ts";
import type { Part, View } from "./view.ts";

const DRAG_THRESHOLD_PX = 4;
/**
 * NOTE: a finger that comes down and lifts again within this distance and this long has tapped; further or longer, it
 * scrolled or rested. Space let go within this long, having moved nothing, was tapped too.
 */
const TAP_MOVE_PX = 10;
const TAP_MS = 500;
/** NOTE: how much of the pane a tap of Space scrolls, as far as Chromium scrolls for it. */
const SCREEN_STEP = 0.875;

/**
 * NOTE: owns what the pointer does over the pages and reports it in page units: where it is, which marks it is over, a
 * press, and a drag held inside the page it started on. It decides nothing about what those mean.
 * NOTE: while Space is held with the pointer over the pane, a press is a hand instead: it moves the pages and is not
 * reported, as in most PDF readers.
 */
export type Pointer = Part;

export type PointerOptions = {
  /** NOTE: the marks a point lies on, as a marks part's `marksAt` gives them. Left out, a press and the pointer are over none. */
  marksAt?: (point: PagePoint) => ViewerMark[];
  /** NOTE: the point under the pointer while no button is held, or null once it leaves the pages. */
  onPointer?: (point: PagePoint | null) => void;
  /** NOTE: called whenever the set of marks under the pointer changes; empty once it is over none. */
  onPointerMarks?: (marks: ReadonlyArray<ViewerMark>, point: PagePoint | null) => void;
  onDrag?: (drag: ViewerDrag) => void;
  /** NOTE: a press that did not become a drag, with the marks under it. */
  onPress?: (point: PagePoint, marks: ReadonlyArray<ViewerMark>) => void;
};

const NO_MARKS = (): ViewerMark[] => [];

export function createPointer(view: View, options: PointerOptions): Pointer {
  const scroll = view.pane;
  const marksAt = options.marksAt ?? NO_MARKS;
  let frame = 0;
  let last: { clientX: number; clientY: number } | null = null;
  let press: { pointerId: number; clientX: number; clientY: number; start: PagePoint; isDragging: boolean; isOnText: boolean } | null = null;
  /** NOTE: a drag that started on a word is the browser's own selection until the button lifts; nothing is reported under it. */
  let isSelectingText = false;
  /** NOTE: a finger that is down and has not yet moved or stayed too long to be a tap. One finger drags nothing: it scrolls, which the browser does. */
  let finger: { pointerId: number; clientX: number; clientY: number; downAt: number } | null = null;
  let isLastFromFinger = false;
  let marksUnder = "";
  /** NOTE: Space held down over the pane, since when, and whether a hand has pressed under it, which makes it no tap. */
  let space: { downAt: number; isUsed: boolean } | null = null;
  let hand: { pointerId: number; clientX: number; clientY: number } | null = null;

  const showHand = () => {
    if (hand) scroll.dataset.hand = "moving";
    else if (space) scroll.dataset.hand = "ready";
    else delete scroll.dataset.hand;
  };

  const report = () => {
    frame = 0;
    if (press?.isDragging || hand) return;
    const point = last ? view.pointAt(last.clientX, last.clientY) : null;
    options.onPointer?.(point);
    const under = point ? marksAt(point) : [];
    const key = under.map((mark) => mark.id).join("\n");
    if (key === marksUnder) return;
    marksUnder = key;
    options.onPointerMarks?.(under, point);
  };

  const reportSoon = () => {
    if (!frame) frame = requestAnimationFrame(report);
  };

  const dragTo = (start: PagePoint, clientX: number, clientY: number) => {
    const size = view.pages[start.page]?.size ?? { width: 0, height: 0 };
    const point = view.pointOn(start.page, clientX, clientY) ?? start;
    return { x: clamp(point.x, 0, size.width), y: clamp(point.y, 0, size.height) };
  };

  const onDown = (event: PointerEvent) => {
    if (event.target instanceof Element && event.target.closest(".pm-float, .pm-attached, .pm-link")) return;
    if (event.pointerType === "touch") {
      finger = event.isPrimary ? { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, downAt: event.timeStamp } : null;
      return;
    }
    if (event.button !== 0) return;
    const start = view.pointAt(event.clientX, event.clientY);
    if (!start) return;
    const isOnText = event.target instanceof Element && event.target.closest(".pm-word") !== null;
    press = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, start, isDragging: false, isOnText };
    /** CONSTRAINT: capturing the pointer would take the drag from the browser, which is the one selecting the text. */
    if (!isOnText) scroll.setPointerCapture(event.pointerId);
  };

  /**
   * NOTE: heard before any element under the pointer, so a press with Space held reaches no word, link or attachment.
   * The pane then holds the pointer, so the click that ends the press is the pane's and follows nothing under it.
   */
  const onHandDown = (event: PointerEvent) => {
    if (!space || event.pointerType === "touch" || event.button !== 0) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    space.isUsed = true;
    hand = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY };
    scroll.setPointerCapture(event.pointerId);
    options.onPointer?.(null);
    showHand();
  };

  const onHandUp = (event: PointerEvent) => {
    hand = null;
    if (scroll.hasPointerCapture(event.pointerId)) scroll.releasePointerCapture(event.pointerId);
    showHand();
    reportSoon();
  };

  /** NOTE: with the pointer away from the pane, as for a reader on the keyboard alone, Space scrolls as it always has. */
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== " " || event.target !== scroll || event.ctrlKey || event.metaKey || event.altKey) return;
    if (!space && (!last || isLastFromFinger)) return;
    event.preventDefault();
    if (space) return;
    space = { downAt: event.timeStamp, isUsed: false };
    showHand();
  };

  const onKeyUp = (event: KeyboardEvent) => {
    if (event.key !== " " || !space) return;
    const held = space;
    space = null;
    showHand();
    if (held.isUsed || event.timeStamp - held.downAt > TAP_MS) return;
    scroll.scrollBy({ top: (event.shiftKey ? -1 : 1) * scroll.clientHeight * SCREEN_STEP, behavior: glide() });
  };

  /** NOTE: Space let go while the pane had lost the keyboard is never heard, so losing it lets Space go. */
  const onBlur = () => {
    space = null;
    showHand();
  };

  const onMove = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    isLastFromFinger = false;
    if (hand?.pointerId === event.pointerId) {
      scroll.scrollBy({ left: hand.clientX - event.clientX, top: hand.clientY - event.clientY, behavior: "instant" });
      hand.clientX = event.clientX;
      hand.clientY = event.clientY;
    }
    last = { clientX: event.clientX, clientY: event.clientY };
    if (isSelectingText || hand) return;
    if (!press || press.pointerId !== event.pointerId) {
      reportSoon();
      return;
    }
    const from = { x: press.start.x, y: press.start.y };
    if (!press.isDragging) {
      if (Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) < DRAG_THRESHOLD_PX) return;
      if (press.isOnText) {
        press = null;
        isSelectingText = true;
        options.onPointer?.(null);
        return;
      }
      press.isDragging = true;
      options.onPointer?.(null);
      options.onDrag?.({ phase: "start", page: press.start.page, from, to: from });
    }
    options.onDrag?.({ phase: "move", page: press.start.page, from, to: dragTo(press.start, event.clientX, event.clientY) });
  };

  const onTap = (event: PointerEvent) => {
    const tapped = finger;
    finger = null;
    if (event.type !== "pointerup" || !tapped || tapped.pointerId !== event.pointerId) return;
    if (event.timeStamp - tapped.downAt > TAP_MS || Math.hypot(event.clientX - tapped.clientX, event.clientY - tapped.clientY) > TAP_MOVE_PX) return;
    const point = view.pointAt(event.clientX, event.clientY);
    last = point ? { clientX: event.clientX, clientY: event.clientY } : null;
    isLastFromFinger = true;
    if (point) options.onPress?.(point, marksAt(point));
    reportSoon();
  };

  const onUp = (event: PointerEvent) => {
    if (event.pointerType === "touch") {
      onTap(event);
      return;
    }
    if (hand?.pointerId === event.pointerId) {
      onHandUp(event);
      return;
    }
    if (!press || press.pointerId !== event.pointerId) return;
    const ended = press;
    press = null;
    if (scroll.hasPointerCapture(event.pointerId)) scroll.releasePointerCapture(event.pointerId);
    if (ended.isDragging) {
      const to = dragTo(ended.start, event.clientX, event.clientY);
      options.onDrag?.({ phase: "end", page: ended.start.page, from: { x: ended.start.x, y: ended.start.y }, to });
    } else {
      options.onPress?.(ended.start, marksAt(ended.start));
    }
    reportSoon();
  };

  /** NOTE: a selection may end with the pointer anywhere, so the lift is heard on the window and not on the pane alone. */
  const onLift = () => {
    if (!isSelectingText) return;
    isSelectingText = false;
    reportSoon();
  };

  const onLeave = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    last = null;
    reportSoon();
  };

  scroll.addEventListener("pointerdown", onHandDown, { capture: true });
  scroll.addEventListener("pointerdown", onDown);
  scroll.addEventListener("pointermove", onMove);
  scroll.addEventListener("pointerup", onUp);
  scroll.addEventListener("pointercancel", onUp);
  scroll.addEventListener("pointerleave", onLeave);
  scroll.addEventListener("keydown", onKeyDown);
  scroll.addEventListener("keyup", onKeyUp);
  scroll.addEventListener("blur", onBlur);
  window.addEventListener("pointerup", onLift);
  window.addEventListener("pointercancel", onLift);

  /** NOTE: when the pages move under a pointer that did not, where it is is reported again. A finger is gone once it has tapped, so its place is forgotten. */
  const unwatch = view.onChange((reason) => {
    if (reason !== "scroll") return;
    if (isLastFromFinger) last = null;
    report();
  });

  return {
    destroy() {
      unwatch();
      cancelAnimationFrame(frame);
      delete scroll.dataset.hand;
      scroll.removeEventListener("pointerdown", onHandDown, { capture: true });
      scroll.removeEventListener("pointerdown", onDown);
      scroll.removeEventListener("pointermove", onMove);
      scroll.removeEventListener("pointerup", onUp);
      scroll.removeEventListener("pointercancel", onUp);
      scroll.removeEventListener("pointerleave", onLeave);
      scroll.removeEventListener("keydown", onKeyDown);
      scroll.removeEventListener("keyup", onKeyUp);
      scroll.removeEventListener("blur", onBlur);
      window.removeEventListener("pointerup", onLift);
      window.removeEventListener("pointercancel", onLift);
    },
  };
}
