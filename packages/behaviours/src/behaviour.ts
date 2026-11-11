import type { PageReading } from "pagemark-core";
import type { PagemarkDocument, Readable } from "pagemark-document";

const NO_PAGES: ReadonlyArray<PageReading> = [];

/**
 * NOTE: what a screen does with a document, as one object: it holds its own state, says when the state changes, and
 * takes commands. A framework binds to any of them the same way, through `get` and `subscribe`, so a behaviour is
 * written once and its state lives here and not in a component.
 * NOTE: it watches its document only while something is listening to it, and catches up when asked for its state.
 * So it needs no closing: one that nobody listens to holds on to nothing.
 * NOTE: it is made for one document, or for none yet, and a comparison for two. A new document gets a new
 * behaviour, which is how its state starts over.
 * NOTE: `Inputs` is what a caller hands it from outside, as a search is handed its quote. Most take none.
 * INVARIANT: every member that is a function works when handed on by itself, as `search.next`.
 */
export abstract class Behaviour<State, Inputs = void> implements Readable<State> {
  /** NOTE: the documents it was made for, in the order given: one for most behaviours, two for a comparison. */
  protected readonly documents: ReadonlyArray<PagemarkDocument | null>;
  readonly #listeners = new Set<() => void>();
  #state: State;
  #followed: { pages: ReadonlyArray<ReadonlyArray<PageReading>>; isComplete: boolean } | null = null;
  #unwatch: ReadonlyArray<() => void> | null = null;

  constructor(document: PagemarkDocument | null | ReadonlyArray<PagemarkDocument | null>, initial: State) {
    this.documents = Array.isArray(document) ? (document as ReadonlyArray<PagemarkDocument | null>) : [document as PagemarkDocument | null];
    this.#state = initial;
  }

  readonly get = (): State => {
    this.#follow();
    return this.#state;
  };

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    if (!this.#unwatch) {
      this.#unwatch = this.documents.flatMap((document) => (document ? [document.subscribe(() => this.#follow())] : []));
      this.watched();
    }
    return () => {
      this.#listeners.delete(listener);
      if (this.#listeners.size > 0) return;
      for (const unwatch of this.#unwatch ?? []) unwatch();
      this.#unwatch = null;
    };
  };

  /**
   * NOTE: the state this behaviour would have for `inputs`, with nothing changed and nobody told. A binding that is
   * handed inputs draws this at once and sets them after, so a screen never shows the state of inputs it no longer
   * has. A behaviour that takes none says its own state.
   * INVARIANT: asked again with nothing changed, it is the same object, and `set` takes that object for the state. A
   * binding compares states by identity, and would draw again for an equal one.
   */
  readonly stateFor: (inputs: Inputs) => State = () => this.get();

  /** NOTE: takes inputs from outside. A behaviour that takes none has nothing to do. */
  readonly set: (inputs: Inputs) => void = () => undefined;

  /** NOTE: the document, for a behaviour made for one: the first it was given. */
  protected get document(): PagemarkDocument | null {
    return this.documents[0] ?? null;
  }

  /** NOTE: the document's pages as they are now, with whatever words have arrived; none with no document. */
  protected get pages(): ReadonlyArray<PageReading> {
    return this.document?.pages ?? NO_PAGES;
  }

  /** NOTE: whether every word that will arrive is here, in every document. With no document none will, so there is nothing to wait for. */
  protected get isComplete(): boolean {
    return this.documents.every((document) => document?.isComplete ?? true);
  }

  /** NOTE: called when someone starts listening, for a behaviour that has something to fetch once it is being shown. */
  protected watched(): void {}

  /** NOTE: takes a new state and tells whoever listens. The same state again tells nobody. */
  protected change(next: State): void {
    if (next === this.#state) return;
    this.#state = next;
    for (const listener of [...this.#listeners]) listener();
  }

  /** NOTE: what the state becomes when a document's words have changed under it. */
  protected abstract follow(state: State): State;

  #follow(): void {
    const pages = this.documents.map((document) => document?.pages ?? NO_PAGES);
    const { isComplete } = this;
    const known = this.#followed;
    if (known && known.isComplete === isComplete && known.pages.every((each, order) => each === pages[order])) return;
    this.#followed = { pages, isComplete };
    this.change(this.follow(this.#state));
  }
}
