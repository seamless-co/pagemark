import assert from "node:assert/strict";
import { test } from "node:test";

import { createEvents } from "../src/events.ts";

type Told = { moved: [x: number, y: number]; rested: [] };

test("a listener hears the event it asked for, with what the event was told with, until it stops", () => {
  const events = createEvents<Told>();
  const heard: string[] = [];
  const stop = events.on("moved", (x, y) => heard.push(`moved ${x},${y}`));
  events.on("rested", () => heard.push("rested"));

  events.emit("moved", 3, 4);
  events.emit("rested");
  assert.deepEqual(heard, ["moved 3,4", "rested"]);

  stop();
  stop();
  events.emit("moved", 5, 6);
  events.emit("rested");
  assert.deepEqual(heard, ["moved 3,4", "rested", "rested"], "once stopped, a listener hears no more, and stopping twice is the same as once");
});

test("several listeners hear an event in the order they asked, and one that stops while it is told spares the rest", () => {
  const events = createEvents<Told>();
  const heard: string[] = [];
  const stops: Array<() => void> = [];
  stops.push(events.on("rested", () => heard.push("first")));
  stops.push(
    events.on("rested", () => {
      heard.push("second");
      stops[0]?.();
      stops[2]?.();
    }),
  );
  stops.push(events.on("rested", () => heard.push("third")));

  events.emit("rested");
  assert.deepEqual(heard, ["first", "second", "third"], "a listener taken away while an event is told still hears that one");
  events.emit("rested");
  assert.deepEqual(heard, ["first", "second", "third", "second"]);
});

test("the same listener asked for twice hears twice, and each asking stops on its own", () => {
  const events = createEvents<Told>();
  let heard = 0;
  const listener = () => {
    heard += 1;
  };
  const stopFirst = events.on("rested", listener);
  events.on("rested", listener);
  events.emit("rested");
  assert.equal(heard, 2);
  stopFirst();
  events.emit("rested");
  assert.equal(heard, 3);
});

test("cleared, nothing is heard, and an event nobody listens to is told to nobody", () => {
  const events = createEvents<Told>();
  let heard = 0;
  events.on("moved", () => {
    heard += 1;
  });
  events.clear();
  events.emit("moved", 1, 1);
  events.emit("rested");
  assert.equal(heard, 0);
});
