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
  /** NOTE: the marks a reader is pointing at, by the pointer or from a list beside the pages. It moves nothing and leaves the focus alone. */
  pointMark(id: string | ReadonlyArray<string> | null): void;
  /** NOTE: the marks a point lies on, each as it was set. */
  marksAt(point: PagePoint): ViewerMark[];
};

export type MarkOptions = {
  /** NOTE: a mark pressed with the keyboard, told as a pointer's press on it would be: the middle of the mark, and the marks there. */
  onPress?: (point: PagePoint, marks: ReadonlyArray<ViewerMark>) => void;
};

const idsOf = (id: string | ReadonlyArray<string> | null): ReadonlyArray<string> => (id === null ? [] : typeof id === "string" ? [id] : [...id]);

/** NOTE: whether two marks are drawn by the same boxes on the same page, whatever else differs between them. */
const hasSameBoxes = (one: ViewerMark, other: ViewerMark): boolean =>
  one.page === other.page &&
  one.rects.length === other.rects.length &&
  one.rects.every((rect, at) => {
    const beside = other.rects[at];
    return beside !== undefined && rect.x === beside.x && rect.y === beside.y && rect.width === beside.width && rect.height === beside.height;
  });

/**
 * NOTE: makes a layer's elements the wanted ones, in their order, and touches none that already stands in its place:
 * an element taken out and put back starts its transitions over.
 */
const settle = (host: HTMLElement, wanted: ReadonlyArray<HTMLElement>) => {
  const kept = new Set<Element>(wanted);
  for (const child of [...host.children]) if (!kept.has(child)) child.remove();
  let at = host.firstElementChild;
  for (const node of wanted) {
    if (node === at) at = at.nextElementSibling;
    else host.insertBefore(node, at);
  }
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
  /** NOTE: the mark Tab comes to: the one a keyboard last reached, or the caller's mark in focus if that changed since. */
  let stopId: string | null = null;

  const findMark = (id: string): DrawnMark | undefined => {
    for (const drawn of layers.values()) {
      const found = drawn.get(id);
      if (found) return found;
    }
    return undefined;
  };

  /**
   * NOTE: a state the caller names marks into, as a class on every box of each. The names are kept whether or not
   * each mark is drawn yet, so a mark whose layer arrives later, or is drawn anew, says so when it is.
   */
  const named = (className: string) => {
    let ids: ReadonlyArray<string> = [];
    const say = () => {
      const targets = ids.flatMap((id) => findMark(id) ?? []);
      for (const target of targets) for (const node of target.nodes) node.classList.add(className);
      return targets;
    };
    return {
      has: (id: string) => ids.includes(id),
      say,
      name(next: ReadonlyArray<string>) {
        for (const id of ids) for (const node of findMark(id)?.nodes ?? []) node.classList.remove(className);
        ids = next;
        return say();
      },
    };
  };
  const inFocus = named("pm-mark-focused");
  const pointedAt = named("pm-mark-pointed");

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
    const stop = all.find(({ mark }) => mark.id === stopId) ?? all.find(({ mark }) => inFocus.has(mark.id)) ?? all[0];
    for (const drawn of all) {
      const node = drawn.nodes[0];
      if (node) node.tabIndex = drawn === stop ? 0 : -1;
    }
  };

  const focusMark: Marks["focusMark"] = (id, asked) => {
    const targets = inFocus.name(idsOf(id));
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

  /** NOTE: what a mark's boxes say of it beyond their place: its tone, which is first and which last, and, on the first, the button it is. */
  const dress = (nodes: ReadonlyArray<HTMLElement>, mark: ViewerMark, was?: ViewerMark) => {
    for (const node of nodes) {
      if (was?.tone !== undefined && was.tone !== mark.tone) node.classList.remove(`pm-mark-${was.tone}`);
      if (mark.tone) node.classList.add(`pm-mark-${mark.tone}`);
    }
    nodes[0]?.classList.add("pm-mark-first");
    nodes.at(-1)?.classList.add("pm-mark-last");
    const button = nodes[0];
    if (!button) return;
    if (mark.label === undefined) {
      for (const name of ["role", "aria-label", "tabindex"]) button.removeAttribute(name);
      return;
    }
    button.setAttribute("role", "button");
    button.setAttribute("aria-label", mark.label);
  };

  return {
    focusMark,

    pointMark(id) {
      pointedAt.name(idsOf(id));
    },

    /**
     * NOTE: a mark set again with the boxes it had keeps its elements, and takes a new tone or name where they
     * stand, so a look that eases is not cut short by a list that changed elsewhere. Any other mark is drawn anew.
     */
    setLayer(layer, marks) {
      const before = layers.get(layer);
      const drawn = new Map<string, DrawnMark>();
      const wanted = new Map<HTMLElement, HTMLElement[]>();
      const held = markOf(view.pane.ownerDocument.activeElement);
      const heldId = held && before?.has(held.mark.id) ? held.mark.id : null;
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
        /** NOTE: an id set twice in one list is two marks to draw, and only the first can take the elements the id had. */
        const had = drawn.has(mark.id) ? undefined : before?.get(mark.id);
        const stays = had !== undefined && hasSameBoxes(had.mark, mark) ? had : undefined;
        const nodes =
          stays?.nodes ??
          mark.rects.map((rect) => {
            const node = element("pm-mark");
            node.dataset.markId = mark.id;
            placeOver(node, rect, page.size);
            return node;
          });
        dress(nodes, mark, stays?.mark);
        drawn.set(mark.id, { mark, nodes });
        const inHost = wanted.get(host);
        if (inHost) inHost.push(...nodes);
        else wanted.set(host, [...nodes]);
      }
      for (const pageHosts of hosts) {
        const host = pageHosts.get(layer);
        if (host) settle(host, wanted.get(host) ?? []);
      }
      layers.set(layer, drawn);
      inFocus.say();
      pointedAt.say();
      setStop();
      /** NOTE: a mark drawn anew would drop the keyboard it held, so the mark of the same id is given it back. */
      const button = heldId === null ? undefined : drawn.get(heldId)?.nodes[0];
      if (button && button !== view.pane.ownerDocument.activeElement) button.focus({ preventScroll: true });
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
