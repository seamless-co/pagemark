import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";

import { chromium } from "playwright";

import { pack } from "./pack.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const FIXTURES = path.join(ROOT, "fixtures/out");
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm" };

/**
 * NOTE: proves the packed tarball is something another project can pin. A fresh project in a folder of its own, with
 * no link to this workspace, installs the tarball from a file with npm, type-checks against its declarations, builds
 * with its own bundler, and the built files, served by a plain file server, open, read, search and mark a PDF. In
 * Node, the same project reads and draws a PDF with the engine in a process of its own, under a memory limit.
 * The project's application is the demo's no-server page with its imports pointed at the package.
 */
const tarball = await pack();
/**
 * NOTE: to rehearse an install from a registry, `PAGEMARK_INSTALL_AS` is what the fresh project asks for in place
 * of the file, such as `npm:@scope/pagemark@0.3.1`, which keeps the name `pagemark` in its imports, and
 * `PAGEMARK_NPMRC` is what its `.npmrc` holds, such as `@scope:registry=http://localhost:4873/`.
 */
const installAs = process.env.PAGEMARK_INSTALL_AS ?? `file:${tarball}`;
const project = await mkdtemp(path.join(os.tmpdir(), "pagemark-consumer-"));
const run = (command: string, args: string[]) => execFileSync(command, args, { cwd: project, stdio: ["ignore", "ignore", "inherit"] });

try {
  const demo = JSON.parse(await readFile(path.join(ROOT, "apps/demo/package.json"), "utf8")) as { dependencies: Record<string, string>; devDependencies: Record<string, string> };
  const workspace = JSON.parse(await readFile(path.join(ROOT, "package.json"), "utf8")) as { devDependencies: Record<string, string> };
  const pick = (from: Record<string, string>, names: string[]) => Object.fromEntries(names.map((name) => [name, from[name] ?? "*"]));
  await mkdir(path.join(project, "src"));
  await writeFile(
    path.join(project, "package.json"),
    JSON.stringify({
      name: "pagemark-consumer",
      private: true,
      type: "module",
      dependencies: { pagemark: installAs, ...pick(demo.dependencies, ["react", "react-dom"]) },
      devDependencies: { ...pick(demo.devDependencies, ["@types/react", "@types/react-dom", "@vitejs/plugin-react", "vite"]), ...pick(workspace.devDependencies, ["typescript"]) },
    }),
  );
  await writeFile(path.join(project, "index.html"), '<!doctype html><html lang="en"><head><meta charset="utf-8" /><title>consumer</title></head><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>');
  await writeFile(path.join(project, "vite.config.ts"), 'import react from "@vitejs/plugin-react";\nimport { defineConfig } from "vite";\n\nexport default defineConfig({ plugins: [react()] });\n');
  await writeFile(path.join(project, "src/vite-env.d.ts"), '/// <reference types="vite/client" />\n');
  await writeFile(
    path.join(project, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { target: "ES2023", module: "ESNext", moduleResolution: "Bundler", lib: ["ES2023", "DOM", "DOM.Iterable"], jsx: "react-jsx", strict: true, noEmit: true, skipLibCheck: false }, include: ["src"] }),
  );
  const page = await readFile(path.join(ROOT, "apps/demo/src/local.tsx"), "utf8");
  await writeFile(path.join(project, "src/main.tsx"), page.replace(/"pagemark-viewer\/viewer\.css"/, '"pagemark/viewer.css"').replace(/"pagemark-([a-z]+)"/g, '"pagemark/$1"'));
  await cp(path.join(ROOT, "apps/demo/src/app.css"), path.join(project, "src/app.css"));

  if (process.env.PAGEMARK_NPMRC) await writeFile(path.join(project, ".npmrc"), `${process.env.PAGEMARK_NPMRC}\n`);
  run("npm", ["install", "--no-audit", "--no-fund", "--loglevel", "error"]);
  console.log(`✔ installed ${installAs.startsWith("file:") ? "from the tarball" : `as ${installAs}`} with npm, in a project with no link to this workspace`);
  run("npx", ["tsc", "-p", "."]);
  console.log("✔ type-checked against the package's declarations");
  await writeFile(
    path.join(project, "bounded.mjs"),
    [
      'import { readFile } from "node:fs/promises";',
      'import { isolatedEngine } from "pagemark/engine/isolated";',
      "const pdf = await isolatedEngine({ memoryLimit: 500_000_000 })(await readFile(process.argv[2]));",
      "const [page, picture] = [await pdf.readPage(0), await pdf.drawPage(0, 1)];",
      "await pdf.close();",
      "console.log(JSON.stringify({ pages: pdf.pageCount, characters: page.chars.length, pixels: picture.rgba.length / 4 }));",
    ].join("\n"),
  );
  const bounded = JSON.parse(execFileSync("node", ["bounded.mjs", path.join(FIXTURES, "resume-hidden.pdf")], { cwd: project, encoding: "utf8" })) as { pages: number; characters: number; pixels: number };
  assert.ok(bounded.pages >= 1 && bounded.characters > 100 && bounded.pixels > 100_000, "the engine read and drew the file in a process of its own");
  console.log(`✔ in Node, the engine in a process of its own, under a memory limit, read ${bounded.characters} characters and drew a page`);
  run("npx", ["vite", "build", "--logLevel", "error"]);
  const built = path.join(project, "dist");
  const sizes = await Promise.all((await readdir(path.join(built, "assets"))).map(async (name) => `${name.replace(/-[\w-]{8}\./, ".")} ${Math.round((await stat(path.join(built, "assets", name))).size / 1000)} kB`));
  console.log(`✔ built with the project's own bundler: ${sizes.join(", ")}`);

  const server = createServer(async (request, response) => {
    const name = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
    const file = path.join(built, name === "/" ? "index.html" : name);
    try {
      const bytes = await readFile(file);
      response.writeHead(200, { "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream" }).end(bytes);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const browser = await chromium.launch({ channel: "chromium" });
  try {
    const tab = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const elsewhere: string[] = [];
    const problems: string[] = [];
    tab.on("request", (request) => {
      if (!request.url().startsWith(origin) && !/^(blob|data):/.test(request.url())) elsewhere.push(request.url());
    });
    tab.on("pageerror", (error) => problems.push(String(error)));
    await tab.goto(origin);
    await tab.setInputFiles('input[type="file"]', path.join(FIXTURES, "resume-hidden.pdf"));
    await tab.waitForSelector(".pm-page .pm-image[data-scale]", { timeout: 30_000 });
    await tab.waitForSelector(".runs li button");
    assert.equal(await tab.locator(".runs li button").count(), 6, "the hidden words are listed");
    await tab.fill('input[type="search"]', "contract tests");
    await tab.waitForFunction(() => document.querySelector(".count")?.textContent?.trim() === "1 of 1", undefined, { timeout: 15_000 });
    assert.ok((await tab.locator('[data-mark-id="match-0"]').count()) >= 1, "the quote is marked");
    const pane = await tab.locator(".pm-scroll").boundingBox();
    assert.ok(pane);
    await tab.mouse.move(pane.x + pane.width / 2, pane.y + pane.height / 2);
    await tab.keyboard.down("Control");
    for (let turn = 0; turn < 8; turn += 1) {
      await tab.mouse.wheel(0, -40);
      await tab.waitForTimeout(40);
    }
    await tab.keyboard.up("Control");
    await tab.waitForFunction(
      () => {
        const tiles = [...document.querySelectorAll<HTMLImageElement>(".pm-tile")];
        return tiles.length > 0 && tiles.every((tile) => tile.src.startsWith("blob:"));
      },
      undefined,
      { timeout: 20_000 },
    );
    assert.deepEqual(elsewhere, [], "nothing was asked of any other machine");
    assert.deepEqual(problems, [], "the page reported no errors");
    console.log("✔ served as plain files, it opened, read, searched, marked and zoomed far into a PDF, and asked no other machine for anything");
  } finally {
    await browser.close();
    server.close();
  }
  console.log(`\nthe package is ready to pin: ${tarball}`);
} finally {
  await rm(project, { recursive: true, force: true });
}
