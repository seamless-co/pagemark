import assert from "node:assert/strict";
import { test } from "node:test";

import type { ViewerFit, ViewerRotation, ViewerSpread } from "pagemark-viewer";

import { viewerState, type WatchableViewer } from "../src/index.ts";

type Told = "zoom" | "pageInView";

/** NOTE: stands in for a viewer: it holds what a viewer holds, and tells of a change as a viewer does. */
function fakeViewer() {
  const listeners = new Map<Told, Set<() => void>>();
  const held = { zoom: 1.5, fit: "width" as ViewerFit | null, rotation: 0 as ViewerRotation, spread: "single" as ViewerSpread, pageInView: 0, pageCount: 4 };
  const limits = { minZoom: 0.15, maxZoom: 8 };
  const viewer: WatchableViewer = {
    get zoom() {
      return held.zoom;
    },
    get fit() {
      return held.fit;
    },
    get rotation() {
      return held.rotation;
    },
    get spread() {
      return held.spread;
    },
    get pageInView() {
      return held.pageInView;
    },
    pageCount: held.pageCount,
    ...limits,
    on(event, listener) {
      const asked = listeners.get(event) ?? new Set();
      listeners.set(event, asked);
      asked.add(listener);
      return () => asked.delete(listener);
    },
  };
  return {
    viewer,
    listening: () => [...listeners.values()].reduce((count, asked) => count + asked.size, 0),
    change(event: Told, next: Partial<typeof held>) {
      Object.assign(held, next);
      for (const listener of listeners.get(event) ?? []) listener();
    },
  };
}

test("a viewer's zoom, fit and page are one state, the same one until any of them changes", () => {
  const fake = fakeViewer();
  const state = viewerState(fake.viewer);
  assert.deepEqual(state.get(), { zoom: 1.5, fit: "width", rotation: 0, spread: "single", page: 0, pageCount: 4, canZoomIn: true, canZoomOut: true });
  assert.equal(state.get(), state.get(), "asked twice with nothing changed, it is the very same state");

  let told = 0;
  const stop = state.subscribe(() => (told += 1));
  const before = state.get();
  fake.change("zoom", { zoom: 2 });
  assert.deepEqual([told, state.get().zoom], [1, 2]);
  assert.notEqual(state.get(), before, "a change makes a new state, which is how a component knows to draw again");

  fake.change("zoom", { fit: null });
  fake.change("pageInView", { pageInView: 3 });
  assert.deepEqual([told, state.get()], [3, { zoom: 2, fit: null, rotation: 0, spread: "single", page: 3, pageCount: 4, canZoomIn: true, canZoomOut: true }], "a zoom that only let go of the fit is a change too");

  fake.change("zoom", { rotation: 90 });
  assert.deepEqual([told, state.get().rotation], [4, 90], "and so is one that only turned the pages");

  fake.change("zoom", { spread: "double" });
  assert.deepEqual([told, state.get().spread], [5, "double"], "or stood them two to a row");

  fake.change("zoom", { zoom: 2 });
  assert.equal(told, 5, "told of a zoom that changed nothing, it tells nobody");

  stop();
  fake.change("zoom", { zoom: 3 });
  assert.equal(told, 5, "one that stopped listening hears no more");
  assert.equal(state.get().zoom, 3, "what it holds is still the viewer's own, read when asked");
});

test("a viewer is listened to only while its state is, by however many", () => {
  const fake = fakeViewer();
  const state = viewerState(fake.viewer);
  assert.equal(fake.listening(), 0, "making the state asks nothing of the viewer");
  const [first, second] = [state.subscribe(() => undefined), state.subscribe(() => undefined)];
  assert.equal(fake.listening(), 2, "two listeners share one listener to each of the viewer's two events");
  first();
  assert.equal(fake.listening(), 2);
  second();
  assert.equal(fake.listening(), 0, "the last to leave lets go of the viewer");
});

test("before a viewer has worked out its page, the page is the first", () => {
  const fake = fakeViewer();
  fake.change("pageInView", { pageInView: -1 });
  assert.equal(viewerState(fake.viewer).get().page, 0);
});

test("at either end of the zoom, the state says the viewer goes no further that way", () => {
  const fake = fakeViewer();
  const state = viewerState(fake.viewer);
  let told = 0;
  state.subscribe(() => (told += 1));
  fake.change("zoom", { zoom: 8 });
  assert.deepEqual([state.get().canZoomIn, state.get().canZoomOut], [false, true], "all the way in, only out is left");
  fake.change("zoom", { zoom: 0.15 });
  assert.deepEqual([state.get().canZoomIn, state.get().canZoomOut], [true, false], "all the way out, only in is left");
  assert.equal(told, 2);
});

test("a viewer of the caller's own that says no limits can zoom either way at any zoom", () => {
  const fake = fakeViewer();
  const { minZoom: _least, maxZoom: _most, ...unlimited } = fake.viewer;
  const state = viewerState({ ...unlimited, zoom: 1000 });
  assert.deepEqual([state.get().canZoomIn, state.get().canZoomOut], [true, true]);
});
