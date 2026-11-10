import assert from "node:assert/strict";
import { test } from "node:test";

import type { Reading } from "pagemark-core";

import { type DocumentSource, handoverSource, readingSource, serverSource, splitSource } from "../src/index.ts";

const BOX = { x: 64, y: 128, width: 64, height: 64 };
const settled = () => new Promise((resolve) => setTimeout(resolve, 5));

const outlineOf = (name: string): Reading => ({ id: name, name, kind: "pdf", status: "ready", pageCount: 0, pagesRead: 0, pages: [] });

/** NOTE: a source that says who it is in everything it answers, and keeps what it was asked. */
function fake(name: string, opening: () => Promise<void> = async () => undefined): DocumentSource & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    outline: async () => {
      calls.push("outline");
      await opening();
      return outlineOf(name);
    },
    pages: async (from, count) => {
      calls.push(`pages ${from}+${count}`);
      return [];
    },
    pageImage: (page, scale) => `${name}/${page}@${scale}`,
    tile: (page, scale, box) => `${name}/${page}@${scale}/${box.x},${box.y}`,
    release: (url) => {
      calls.push(`release ${url}`);
    },
    close: () => {
      calls.push("close");
    },
  };
}

test("a server source asks the server for words and names the pictures it would draw", async () => {
  const asked: string[] = [];
  const answer = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response;
  const source = serverSource("/api/documents/abc/", {
    fetch: async (address) => {
      asked.push(String(address));
      return String(address).includes("/pages") ? answer([{ index: 3 }]) : answer(outlineOf("abc"));
    },
  });
  assert.equal((await source.outline()).id, "abc");
  assert.deepEqual(await source.pages(3, 10), [{ index: 3 }]);
  assert.deepEqual(asked, ["/api/documents/abc", "/api/documents/abc/pages?from=3&count=10"]);
  assert.equal(source.pageImage(2, 1.5), "/api/documents/abc/pages/2/image?scale=1.5", "a picture is an address, with nothing fetched to name it");
  assert.equal(source.tile(2, 8, BOX), "/api/documents/abc/pages/2/image?scale=8&x=64&y=128&width=64&height=64");
  assert.equal(asked.length, 2);
});

test("a server's refusal is thrown in the server's own words", async () => {
  const refuses = (body: unknown, status: number) => serverSource("/api/documents/gone", { fetch: async () => ({ ok: false, status, json: async () => body }) as Response });
  await assert.rejects(refuses({ error: "No such document." }, 404).outline(), /No such document\./);
  await assert.rejects(refuses({}, 502).pages(0, 10), /502/);
});

test("a source's members work when handed on by themselves", async () => {
  const { pageImage, tile, release, close } = serverSource("/api/documents/abc");
  assert.equal(pageImage(0, 1), "/api/documents/abc/pages/0/image?scale=1");
  assert.equal(tile(0, 4, BOX), "/api/documents/abc/pages/0/image?scale=4&x=64&y=128&width=64&height=64");
  release("anything");
  close();
});

test("a split source takes its words from one source and its pictures from another", async () => {
  const [words, pictures] = [fake("server"), fake("browser")];
  const source = splitSource({ words, pictures });
  assert.equal((await source.outline()).id, "server");
  await source.pages(0, 10);
  assert.deepEqual(words.calls, ["outline", "pages 0+10"]);
  assert.equal(source.pageImage(1, 2), "browser/1@2");
  assert.equal(source.tile(1, 8, BOX), "browser/1@8/64,128");
  assert.deepEqual(pictures.calls, [], "the one that draws is never asked for words");
  source.release("blob:1");
  source.close();
  assert.deepEqual(pictures.calls, ["release blob:1", "close"]);
  assert.deepEqual(words.calls.slice(2), ["release blob:1", "close"], "each is told, and ignores what is not its own");
});

test("a handover draws from the first source until the second has opened, and never moves the words", async () => {
  const [first, second] = [fake("server"), fake("browser")];
  const source = handoverSource(first, second);
  assert.deepEqual(source.state.get(), { second: "waiting", error: null });
  assert.equal(source.pageImage(0, 1), "server/0@1");
  assert.equal(source.tile(0, 8, BOX), "server/0@8/64,128");
  assert.deepEqual(second.calls, [], "the second is not opened until it is asked for, so it never competes with the first page");

  source.whenIdle();
  source.whenIdle();
  assert.equal(source.state.get().second, "opening");
  assert.equal(source.pageImage(1, 1), "server/1@1", "the first still draws while the second opens");
  await settled();
  assert.deepEqual(second.calls, ["outline"], "the second is opened once");
  assert.deepEqual(source.state.get(), { second: "ready", error: null });
  assert.equal(source.pageImage(2, 1), "browser/2@1");
  assert.equal(source.tile(2, 8, BOX), "browser/2@8/64,128");

  assert.equal((await source.outline()).id, "server");
  await source.pages(10, 10);
  assert.deepEqual(first.calls, ["outline", "pages 10+10"], "the words still come from the first, which may have read what the second cannot");
  source.release("blob:2");
  source.close();
  assert.deepEqual(second.calls.slice(1), ["release blob:2", "close"]);
  assert.deepEqual(first.calls.slice(2), ["release blob:2", "close"]);
});

test("a handover says when its state changes, and stays with the first source when the second cannot open", async () => {
  const source = handoverSource(fake("server"), fake("browser", () => Promise.reject(new Error("no wasm"))));
  const seen: string[] = [];
  source.state.subscribe(() => seen.push(source.state.get().second));
  source.whenIdle();
  await settled();
  assert.deepEqual(seen, ["opening", "failed"]);
  assert.deepEqual(source.state.get(), { second: "failed", error: "no wasm" });
  assert.equal(source.pageImage(0, 1), "server/0@1");
});

test("a handover closed while its second source opens does not take it up afterwards", async () => {
  let open: () => void = () => undefined;
  const second = fake("browser", () => new Promise<void>((resolve) => (open = resolve)));
  const source = handoverSource(fake("server"), second);
  source.whenIdle();
  await settled();
  source.close();
  open();
  await settled();
  assert.equal(source.state.get().second, "opening", "nothing is told after the close");
  assert.equal(source.pageImage(0, 1), "server/0@1");
});

test("a reading a caller already has is a source of its words, and has no pictures", async () => {
  const page = (index: number, text: string) => ({ index, width: 612, height: 792, source: "layer" as const, text, words: [{ text, box: BOX, line: 0, start: 0, end: text.length }], lines: [{ box: BOX, firstWord: 0, lastWord: 0 }] });
  const reading: Reading = { ...outlineOf("mine"), pageCount: 3, pagesRead: 3, pages: [page(0, "one"), page(1, "two"), page(2, "three")] };
  const source = readingSource(reading);
  const outline = await source.outline();
  assert.deepEqual(outline.pages.map((each) => [each.index, each.width, each.words.length]), [[0, 612, 0], [1, 612, 0], [2, 612, 0]], "the outline has every page's size and no words");
  assert.deepEqual((await source.pages(1, 5)).map((each) => each.text), ["two", "three"]);
  await assert.rejects(Promise.resolve().then(() => source.pageImage(0, 1)), /no pictures/);
  const drawn = splitSource({ words: source, pictures: fake("browser") });
  assert.equal(drawn.pageImage(0, 2), "browser/0@2", "split with a source that draws, it is a whole document");
  source.release("anything");
  source.close();
});
