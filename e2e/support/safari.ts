import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { test } from "@playwright/test";

/**
 * NOTE: the part of Playwright's page that the checks use, over Safari's own driver, since Playwright drives a WebKit
 * of its own and not Safari. It needs Safari's remote automation allowed once (`safaridriver --enable`, and Develop >
 * Allow Remote Automation). What the driver cannot give skips the check that asked for it, with the reason.
 */
function notInSafari(reason: string): never {
  test.skip(true, reason);
  throw new Error(reason);
}

type Step = { selector?: string; hasText?: string; has?: Step[]; nth?: number; held?: number };
type Point = { x: number; y: number };
type FileToSet = string | { name: string; mimeType: string; buffer: Buffer };

const PORT = 4723 + Math.floor(Math.random() * 1000);
const DRIVER = `http://localhost:${PORT}`;
const WAIT_MS = 30_000;

/** NOTE: Playwright's key names as WebDriver sends them. */
const KEYS: Record<string, string> = {
  Enter: "",
  Tab: "",
  Escape: "",
  Space: " ",
  Backspace: "",
  Delete: "",
  ArrowLeft: "",
  ArrowUp: "",
  ArrowRight: "",
  ArrowDown: "",
  PageUp: "",
  PageDown: "",
  Home: "",
  End: "",
  Shift: "",
  Control: "",
  Alt: "",
  Meta: "",
  ControlOrMeta: "",
};

function keyOf(name: string): string {
  if (KEYS[name]) return KEYS[name];
  if (/^Key[A-Z]$/.test(name)) return name.slice(3).toLowerCase();
  if (/^Digit\d$/.test(name)) return name.slice(5);
  if ([...name].length === 1) return name;
  throw new Error(`no WebDriver key for ${name}`);
}

const MIME: Record<string, string> = { ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg" };

/**
 * NOTE: finds the elements of a chain of steps, in the page. It knows CSS, `xpath=`, `text=` and the pseudo-classes
 * `:text()`, `:text-is()` and `:has-text()` at the end of a selector, as far as the checks use them.
 */
const RESOLVE = String(function resolve(chain: Step[], root: Document | Element): Element[] {
  const squash = (text: string | null) => (text ?? "").replace(/\s+/g, " ").trim();
  const holds = (element: Element, words: string) => squash(element.textContent).toLowerCase().includes(squash(words).toLowerCase());
  const smallest = (found: Element[], words: string) => found.filter((element) => ![...element.children].some((child) => holds(child, words)));
  const query = (base: Document | Element, selector: string): Element[] => {
    if (selector.startsWith("xpath=")) {
      const result = document.evaluate(selector.slice(6), base, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
      return Array.from({ length: result.snapshotLength }, (_, index) => result.snapshotItem(index) as Element);
    }
    if (selector.startsWith("text=")) return smallest([...base.querySelectorAll("body *")].filter((element) => holds(element, selector.slice(5))), selector.slice(5));
    const pseudo = /^(.*?):(text-is|text|has-text)\((["'])(.*)\3\)$/.exec(selector);
    if (!pseudo) return [...base.querySelectorAll(selector)];
    const [, css, kind, , words] = pseudo as unknown as [string, string, string, string, string];
    const found = [...base.querySelectorAll(css || "*")];
    if (kind === "text-is") return found.filter((element) => squash(element.textContent) === squash(words));
    const holding = found.filter((element) => holds(element, words));
    return kind === "text" ? smallest(holding, words) : holding;
  };
  let found: Element[] = [root as Element];
  for (const step of chain) {
    if (step.held !== undefined) {
      found = [(window as unknown as { __pmHeld: Element[] }).__pmHeld[step.held] as Element];
      continue;
    }
    let next = step.selector === undefined ? found : [...new Set(found.flatMap((base) => query(base, step.selector as string)))];
    if (step.hasText !== undefined) next = next.filter((element) => holds(element, step.hasText as string));
    if (step.has) next = next.filter((element) => resolve(step.has as Step[], element).length > 0);
    if (step.nth !== undefined) next = step.nth < 0 ? next.slice(step.nth) : next.slice(step.nth, step.nth + 1);
    found = next;
  }
  return found;
});

/** NOTE: runs in the page for every call: finds the elements, runs the check's function on them, and keeps the page's errors. */
const RUN = `
const done = arguments[arguments.length - 1];
const [resolveSource, chain, isAll, source, arg] = arguments;
if (!window.__pmProblems) {
  window.__pmProblems = [];
  addEventListener("error", (event) => { if (!String(event.message).startsWith("ResizeObserver loop")) window.__pmProblems.push(String(event.error ?? event.message)); });
  addEventListener("unhandledrejection", (event) => window.__pmProblems.push(String(event.reason)));
  const error = console.error.bind(console);
  console.error = (...parts) => { window.__pmProblems.push(parts.map(String).join(" ")); error(...parts); };
}
try {
  const run = (0, eval)("(" + source + ")");
  let value;
  if (chain) {
    const found = (0, eval)("(" + resolveSource + ")")(chain, document);
    if (!isAll && found.length === 0) { done({ isMissing: true, href: location.href }); return; }
    value = run(isAll ? found : found[0], arg);
  } else {
    value = run(arg);
  }
  Promise.resolve(value).then(
    (value) => done({ value: value === undefined ? null : value, href: location.href }),
    (error) => done({ error: String(error && error.stack ? error.stack : error) }),
  );
} catch (error) {
  done({ error: String(error && error.stack ? error.stack : error) });
}`;

async function driver(method: string, url: string, body?: unknown): Promise<unknown> {
  const response = await fetch(`${DRIVER}${url}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const { value } = (await response.json()) as { value: { error?: string; message?: string } | null };
  if (value && typeof value === "object" && "error" in value && value.error) {
    if (value.error === "unsupported operation") notInSafari(`Safari's driver: ${value.message}`);
    throw new Error(`Safari's driver: ${value.error}: ${value.message}`);
  }
  return value;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class SafariLocator {
  private readonly page: SafariPage;
  readonly chain: Step[];

  constructor(page: SafariPage, chain: Step[]) {
    this.page = page;
    this.chain = chain;
  }

  locator(selector: string, options: { hasText?: string; has?: SafariLocator } = {}) {
    return new SafariLocator(this.page, [...this.chain, { selector, hasText: options.hasText, has: options.has?.chain }]);
  }
  filter({ hasText, has }: { hasText?: string; has?: SafariLocator }) {
    return new SafariLocator(this.page, [...this.chain, { hasText, has: has?.chain }]);
  }
  nth(index: number) {
    return new SafariLocator(this.page, [...this.chain, { nth: index }]);
  }
  first() {
    return this.nth(0);
  }
  last() {
    return this.nth(-1);
  }

  count() {
    return this.page.onAll(this.chain, (found: Element[]) => found.length);
  }
  evaluate<T>(run: (element: never, arg: never) => T, arg?: unknown) {
    return this.page.onOne<T>(this.chain, run, arg);
  }
  evaluateAll<T>(run: (elements: never, arg: never) => T, arg?: unknown) {
    return this.page.onAll<T>(this.chain, run, arg);
  }
  innerText() {
    return this.page.onOne<string>(this.chain, (element: HTMLElement) => element.innerText);
  }
  allInnerTexts() {
    return this.page.onAll<string[]>(this.chain, (found: HTMLElement[]) => found.map((element) => element.innerText));
  }
  /** NOTE: the element itself, kept by the page, so a check can ask of it after the page has moved on. */
  async elementHandle() {
    const held = await this.page.onOne<number>(this.chain, (element: Element) => {
      const page = window as unknown as { __pmHeld?: Element[] };
      page.__pmHeld ??= [];
      return page.__pmHeld.push(element) - 1;
    });
    return new SafariLocator(this.page, [{ held }]);
  }
  textContent() {
    return this.page.onOne<string | null>(this.chain, (element: Element) => element.textContent);
  }
  getAttribute(name: string) {
    return this.page.onOne<string | null>(this.chain, (element: Element, wanted: string) => element.getAttribute(wanted), name);
  }
  boundingBox() {
    return this.page.onOne(this.chain, (element: Element) => {
      const box = element.getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height };
    });
  }
  isVisible() {
    return this.page.onAll<boolean>(this.chain, (found: Element[]) => found.length > 0 && found[0]!.getClientRects().length > 0);
  }
  async waitFor({ state = "visible", timeout = WAIT_MS }: { state?: "attached" | "detached" | "visible" | "hidden"; timeout?: number } = {}) {
    await this.page.until(
      () =>
        this.page.onAll(
          this.chain,
          (found: Element[], wanted: string) => {
            const isShown = found.length > 0 && found[0]!.getClientRects().length > 0 && getComputedStyle(found[0]!).visibility !== "hidden";
            return wanted === "attached" ? found.length > 0 : wanted === "detached" ? found.length === 0 : wanted === "visible" ? isShown : !isShown;
          },
          state,
        ),
      timeout,
      `${JSON.stringify(this.chain)} to be ${state}`,
    );
  }
  scrollIntoViewIfNeeded() {
    return this.page.onOne(this.chain, (element: Element & { scrollIntoViewIfNeeded?: () => void }) => (element.scrollIntoViewIfNeeded ? element.scrollIntoViewIfNeeded() : element.scrollIntoView({ block: "center" })));
  }
  async click(options: { position?: Point } = {}) {
    await this.waitFor();
    await this.scrollIntoViewIfNeeded();
    const box = (await this.boundingBox()) as { x: number; y: number; width: number; height: number };
    await this.page.mouse.click(box.x + (options.position?.x ?? box.width / 2), box.y + (options.position?.y ?? box.height / 2));
  }
  async hover() {
    await this.waitFor();
    const box = (await this.boundingBox()) as { x: number; y: number; width: number; height: number };
    await this.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  }
  async focus() {
    await this.waitFor({ state: "attached" });
    await this.page.onOne(this.chain, (element: HTMLElement) => element.focus());
  }
  async fill(value: string) {
    await this.waitFor();
    await this.page.onOne(
      this.chain,
      (element: HTMLInputElement | HTMLTextAreaElement, text: string) => {
        element.focus();
        const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, text);
        element.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
        element.dispatchEvent(new Event("change", { bubbles: true }));
      },
      value,
    );
  }
  async press(key: string) {
    await this.focus();
    await this.page.keyboard.press(key);
  }
  async selectOption(wanted: string | { label?: string; value?: string }) {
    await this.waitFor();
    await this.page.onOne(
      this.chain,
      (element: HTMLSelectElement, choice: { label?: string; value?: string }) => {
        const option = [...element.options].find((each) => (choice.label !== undefined ? each.label === choice.label || each.text === choice.label : each.value === choice.value));
        if (!option) throw new Error(`no option ${JSON.stringify(choice)}`);
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(element, option.value);
        element.dispatchEvent(new Event("input", { bubbles: true }));
        element.dispatchEvent(new Event("change", { bubbles: true }));
      },
      typeof wanted === "string" ? { value: wanted } : wanted,
    );
  }
  async setInputFiles(files: FileToSet | FileToSet[]) {
    const read = await Promise.all(
      (Array.isArray(files) ? files : [files]).map(async (file) =>
        typeof file === "string"
          ? { name: path.basename(file), mimeType: MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream", data: (await readFile(file)).toString("base64") }
          : { name: file.name, mimeType: file.mimeType, data: file.buffer.toString("base64") },
      ),
    );
    await this.waitFor({ state: "attached" });
    await this.page.onOne(
      this.chain,
      (element: HTMLInputElement, given: { name: string; mimeType: string; data: string }[]) => {
        const transfer = new DataTransfer();
        for (const file of given) transfer.items.add(new File([Uint8Array.from(atob(file.data), (letter) => letter.charCodeAt(0))], file.name, { type: file.mimeType }));
        element.files = transfer.files;
        element.dispatchEvent(new Event("input", { bubbles: true }));
        element.dispatchEvent(new Event("change", { bubbles: true }));
      },
      read,
    );
  }
}

class SafariPage {
  private readonly session: string;
  private href = "about:blank";
  private at: Point = { x: 0, y: 0 };

  constructor(session: string) {
    this.session = session;
  }

  private call(method: string, url: string, body?: unknown) {
    return driver(method, `/session/${this.session}${url}`, body);
  }

  private async execute<T>(chain: Step[] | null, isAll: boolean, run: unknown, arg: unknown): Promise<{ isMissing?: boolean; value?: T }> {
    const result = (await this.call("POST", "/execute/async", { script: RUN, args: [RESOLVE, chain, isAll, String(run), arg ?? null] })) as { isMissing?: boolean; value?: T; error?: string; href?: string };
    if (result.error) throw new Error(result.error);
    if (result.href) this.href = result.href;
    return result;
  }

  async until<T>(read: () => Promise<T>, timeout: number, what: string): Promise<T> {
    const end = Date.now() + timeout;
    for (;;) {
      const value = await read();
      if (value) return value;
      if (Date.now() > end) throw new Error(`Timed out after ${timeout} ms waiting for ${what}`);
      await pause(100);
    }
  }

  /** NOTE: runs `run` on the first element of the chain, waiting for one to be there as Playwright does. */
  async onOne<T>(chain: Step[], run: unknown, arg?: unknown): Promise<T> {
    const end = Date.now() + WAIT_MS;
    for (;;) {
      const result = await this.execute<T>(chain, false, run, arg);
      if (!result.isMissing) return result.value as T;
      if (Date.now() > end) throw new Error(`Timed out waiting for ${JSON.stringify(chain)}`);
      await pause(100);
    }
  }

  async onAll<T>(chain: Step[], run: unknown, arg?: unknown): Promise<T> {
    return (await this.execute<T>(chain, true, run, arg)).value as T;
  }

  locator(selector: string, options: { hasText?: string; has?: SafariLocator } = {}) {
    return new SafariLocator(this, []).locator(selector, options);
  }

  async evaluate<T>(run: unknown, arg?: unknown): Promise<T> {
    return (await this.execute<T>(null, false, run, arg)).value as T;
  }

  async waitForFunction(run: unknown, arg?: unknown, { timeout = WAIT_MS }: { timeout?: number } = {}) {
    return this.until(() => this.evaluate(run, arg), timeout, "a function to hold");
  }

  async waitForSelector(selector: string, { state, timeout }: { state?: "attached" | "detached" | "visible" | "hidden"; timeout?: number } = {}) {
    await this.locator(selector).waitFor({ state, timeout });
    return this.locator(selector);
  }

  waitForTimeout(ms: number) {
    return pause(ms);
  }

  async goto(url: string) {
    await this.call("POST", "/url", { url });
    await this.evaluate(() => undefined);
  }

  url() {
    return this.href;
  }

  async setViewportSize({ width, height }: { width: number; height: number }) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const inner = await this.evaluate<[number, number]>(() => [innerWidth, innerHeight]);
      if (inner[0] === width && inner[1] === height) return;
      const outer = (await this.call("GET", "/window/rect")) as { width: number; height: number };
      await this.call("POST", "/window/rect", { x: 0, y: 0, width: outer.width + width - inner[0], height: outer.height + height - inner[1] });
    }
  }

  click(selector: string, options?: { position?: Point }) {
    return this.locator(selector).click(options);
  }
  fill(selector: string, value: string) {
    return this.locator(selector).fill(value);
  }
  press(selector: string, key: string) {
    return this.locator(selector).press(key);
  }
  hover(selector: string) {
    return this.locator(selector).hover();
  }
  focus(selector: string) {
    return this.locator(selector).focus();
  }
  selectOption(selector: string, wanted: string | { label?: string; value?: string }) {
    return this.locator(selector).selectOption(wanted);
  }
  setInputFiles(selector: string, files: FileToSet | FileToSet[]) {
    return this.locator(selector).setInputFiles(files);
  }

  tap(): never {
    notInSafari("Safari's driver has no touch");
  }
  emulateMedia(): never {
    notInSafari("Safari's driver cannot ask for less motion");
  }
  get touchscreen(): never {
    return notInSafari("Safari's driver has no touch");
  }
  workers(): never {
    notInSafari("Safari's driver does not show the page's workers");
  }
  context(): never {
    notInSafari("Safari's driver has no browser context to watch for tabs or to send touches through");
  }
  route(): never {
    notInSafari("Safari's driver cannot answer the page's requests");
  }
  on(event: string): void {
    if (event === "pageerror" || event === "console") return;
    notInSafari(`Safari's driver does not tell the page's ${event} events`);
  }

  private pointer(actions: unknown[]) {
    return this.call("POST", "/actions", { actions: [{ type: "pointer", id: "mouse", parameters: { pointerType: "mouse" }, actions }] });
  }
  private keys(actions: unknown[]) {
    return this.call("POST", "/actions", { actions: [{ type: "key", id: "keyboard", actions }] });
  }
  private moveTo = (point: Point) => ({ type: "pointerMove", origin: "viewport", x: Math.round(point.x), y: Math.round(point.y), duration: 0 });

  readonly mouse = {
    move: async (x: number, y: number, { steps = 1 }: { steps?: number } = {}) => {
      const from = this.at;
      const moves = Array.from({ length: steps }, (_, index) => this.moveTo({ x: from.x + ((x - from.x) * (index + 1)) / steps, y: from.y + ((y - from.y) * (index + 1)) / steps }));
      await this.pointer(moves);
      this.at = { x, y };
    },
    down: ({ button = "left" }: { button?: "left" | "right" | "middle" } = {}) => this.pointer([{ type: "pointerDown", button: { left: 0, middle: 1, right: 2 }[button] }]),
    up: ({ button = "left" }: { button?: "left" | "right" | "middle" } = {}) => this.pointer([{ type: "pointerUp", button: { left: 0, middle: 1, right: 2 }[button] }]),
    click: async (x: number, y: number) => {
      await this.pointer([this.moveTo({ x, y }), { type: "pointerDown", button: 0 }, { type: "pointerUp", button: 0 }]);
      this.at = { x, y };
    },
    wheel: (): never => {
      notInSafari("Safari's driver turns the wheel by steps of its own, with no key held");
    },
  };

  readonly keyboard = {
    down: (key: string) => this.keys([{ type: "keyDown", value: keyOf(key) }]),
    /** NOTE: Safari's driver keeps a key held across calls but drops a lift sent in a call of its own, so the lift is a release of every held key. */
    up: async (key: string) => {
      await this.keys([{ type: "keyUp", value: keyOf(key) }]);
      await this.call("DELETE", "/actions");
    },
    press: (combo: string) => {
      const names = combo.split("+");
      const held = names.slice(0, -1).map(keyOf);
      const key = keyOf(names.at(-1)!);
      return this.keys([...held.map((value) => ({ type: "keyDown", value })), { type: "keyDown", value: key }, { type: "keyUp", value: key }, ...held.reverse().map((value) => ({ type: "keyUp", value }))]);
    },
  };

  async problems(): Promise<string[]> {
    return (await this.evaluate<string[]>(() => (window as unknown as { __pmProblems?: string[] }).__pmProblems ?? [])) ?? [];
  }

  async close() {
    await this.call("POST", "/actions/release").catch(() => undefined);
    await driver("DELETE", `/session/${this.session}`).catch(() => undefined);
  }
}

export type { SafariPage };

/** NOTE: starts Safari's driver; each `open` is a window of its own, as a Playwright context is, opened at `start`. */
export async function startSafari(start: string) {
  const process: ChildProcess = spawn("/usr/bin/safaridriver", ["-p", String(PORT)], { stdio: "ignore" });
  await new Promise<void>((resolve, reject) => {
    const end = Date.now() + 10_000;
    const poll = () =>
      fetch(`${DRIVER}/status`)
        .then(() => resolve())
        .catch(() => (Date.now() > end ? reject(new Error("Safari's driver did not start. Run `safaridriver --enable` once.")) : setTimeout(poll, 200)));
    poll();
  });
  return {
    version: /Safari (\S+)/.exec(execFileSync("/usr/bin/safaridriver", ["--version"], { encoding: "utf8" }))?.[1] ?? "",
    async open(viewport: { width: number; height: number }): Promise<SafariPage> {
      const made = (await driver("POST", "/session", { capabilities: { alwaysMatch: { browserName: "safari" } } })) as { sessionId: string };
      const page = new SafariPage(made.sessionId);
      await driver("POST", `/session/${made.sessionId}/timeouts`, { script: 120_000, pageLoad: 60_000 });
      await page.goto(start);
      await page.evaluate(() => localStorage.clear());
      await page.setViewportSize(viewport);
      return page;
    },
    async close() {
      process.kill();
    },
  };
}
