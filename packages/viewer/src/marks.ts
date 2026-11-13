import { clamp, element, placeOver, unionOf } from "./dom.ts";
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

export type MarkOptions = {
  /** NOTE: a mark pressed with the keyboard, told as a pointer's press on it would be: the middle of the mark, and the marks there. */
  onPress?: (point: PagePoint, marks: ReadonlyArray<ViewerMark>) => void;
};

/** NOTE: the keys that step from one mark to another, and how far each goes. */
const STEPS: Readonly<Record<string, number>> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1, Home: Number.NEGATIVE_INFINITY, End: Number.POSITIVE_INFINITY };

/**
 * NOTE: a mark with a label is a button a keyboard reaches. All of them are one stop for the Tab key, however many
 * there are: Tab comes to one mark, the arrow keys and Home and End step between them in reading order, and Enter
 * or the space bar presses the one in hand. Stepping brings a mark into view and changes nothing else, so which
 * mark the caller has in focus stays the caller's to say, as it is under a pointer.
 */
export function createMarks(view: View, options: MarkOptions = {}): Marks {
  const layers = new Map<string, Map<string, DrawnMark>>();
  const hosts = view.pages.map(() => new Map<string, HTMLElement>());
  const own = new Set<HTMLElement>();
  /** NOTE: what the caller asked to have in focus, kept whether or not each mark is drawn yet, so a mark whose layer arrives later is lit when it does. */
  let focusedIds: ReadonlyArray<string> = [];
  /** NOTE: the mark Tab comes to: the one a keyboard last reached, or the caller's mark in focus if that changed since. */
  let stopId: string | null = null;

  const findMark = (id: string): DrawnMark | undefined => {
    for (const drawn of layers.values()) {
      const found = drawn.get(id);
      if (found) return found;
    }
    return undefined;
  };

  /** NOTE: the marks a keyboard reaches, in reading order: by page, then down it, then across. */
  const reachable = (): DrawnMark[] =>
    [...layers.values()]
      .flatMap((drawn) => [...drawn.values()])
      .filter(({ mark, nodes }) => mark.label !== undefined && nodes.length > 0)
      .sort((first, second) => {
        const [a, b] = [first.mark.rects[0], second.mark.rects[0]];
        return first.mark.page - second.mark.page || (a?.y ?? 0) - (b?.y ?? 0) || (a?.x ?? 0) - (b?.x ?? 0);
      });

  /** INVARIANT: exactly one reachable mark takes the Tab key, so the marks are one stop among everything else on the screen. */
  const setStop = () => {
    const all = reachable();
    const stop = all.find(({ mark }) => mark.id === stopId) ?? all.find(({ mark }) => focusedIds.includes(mark.id)) ?? all[0];
    for (const drawn of all) {
      const node = drawn.nodes[0];
      if (node) node.tabIndex = drawn === stop ? 0 : -1;
    }
  };

  const light = () => {
    const targets = focusedIds.flatMap((focused) => findMark(focused) ?? []);
    for (const target of targets) for (const node of target.nodes) node.classList.add("pm-mark-focused");
    return targets;
  };

  const focusMark: Marks["focusMark"] = (id, asked) => {
    for (const focused of focusedIds) for (const node of findMark(focused)?.nodes ?? []) node.classList.remove("pm-mark-focused");
    focusedIds = id === null ? [] : typeof id === "string" ? [id] : [...id];
    const targets = light();
    stopId = targets.find((target) => target.mark.label !== undefined)?.mark.id ?? stopId;
    setStop();
    const first = targets[0];
    const area = first ? unionOf(first.mark.rects) : null;
    if (asked?.reveal && first && area) view.revealRect(first.mark.page, area);
  };

  /** NOTE: the mark an element is the button of, or undefined for any other element. */
  const markOf = (node: EventTarget | null): DrawnMark | undefined => {
    const id = node instanceof HTMLElement ? node.dataset.markId : undefined;
    const drawn = id === undefined ? undefined : findMark(id);
    return drawn && drawn.nodes[0] === node && drawn.mark.label !== undefined ? drawn : undefined;
  };

  const onKey = (event: KeyboardEvent) => {
    const drawn = markOf(event.target);
    if (!drawn) return;
    const step = STEPS[event.key];
    if (step !== undefined) {
      event.preventDefault();
      const all = reachable();
      const next = all[clamp(all.indexOf(drawn) + step, 0, all.length - 1)];
      const area = next ? unionOf(next.mark.rects) : null;
      if (!next || !area) return;
      next.nodes[0]?.focus({ preventScroll: true });
      view.revealRect(next.mark.page, area);
      return;
    }
    const rect = drawn.mark.rects[0];
    if ((event.key !== "Enter" && event.key !== " ") || !rect) return;
    event.preventDefault();
    const point = { page: drawn.mark.page, x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    options.onPress?.(point, marksAt(point));
  };

  /** NOTE: however a mark came to hold the keyboard, by Tab or by an arrow, it is the one Tab comes back to. */
  const onFocus = (event: FocusEvent) => {
    const drawn = markOf(event.target);
    if (!drawn) return;
    stopId = drawn.mark.id;
    setStop();
  };

  const marksAt: Marks["marksAt"] = (point) => {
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
  };

  view.pane.addEventListener("keydown", onKey);
  view.pane.addEventListener("focusin", onFocus);

  return {
    focusMark,

    setLayer(layer, marks) {
      const drawn = new Map<string, DrawnMark>();
      /** NOTE: a layer is drawn afresh, which would drop the keyboard from a mark in it, so the mark of the same id is given it back. */
      const held = markOf(view.pane.ownerDocument.activeElement);
      const heldId = held && layers.get(layer)?.has(held.mark.id) ? held.mark.id : null;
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
        const button = nodes[0];
        if (button && mark.label !== undefined) {
          button.setAttribute("role", "button");
          button.setAttribute("aria-label", mark.label);
        }
        drawn.set(mark.id, { mark, nodes });
      }
      layers.set(layer, drawn);
      light();
      setStop();
      if (heldId !== null) drawn.get(heldId)?.nodes[0]?.focus({ preventScroll: true });
    },

    marksAt,

    destroy() {
      view.pane.removeEventListener("keydown", onKey);
      view.pane.removeEventListener("focusin", onFocus);
      for (const over of own) over.remove();
      own.clear();
      layers.clear();
    },
  };
}
