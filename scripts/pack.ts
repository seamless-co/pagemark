import { execFileSync } from "node:child_process";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const EMIT = path.join(ROOT, "dist/emit");
const PACKAGE = path.join(ROOT, "dist/package");

/**
 * NOTE: what goes in the package: the parts that run in a browser, and with the engine the one path that needs Node,
 * the engine apart from its caller in a thread or a process of its own. Reading with OCR and the HTTP server stay out.
 */
const PARTS = ["core", "document", "reader", "engine", "browser", "viewer", "behaviours", "react"] as const;
/** NOTE: one part naming another, whole or by one of its files, as `pagemark-engine/remote`. */
const BETWEEN_PARTS = new RegExp(`(["'])pagemark-(${PARTS.join("|")})(?:/([a-z-]+))?\\1`, "g");
const OWN_FILE = /(["'])(\.\.?\/[^"']+)\.tsx?\1/g;

const README = `# @seamless-co/pagemark

Locates text on PDF pages and marks it, in the browser. The [pagemark repository](https://github.com/seamless-co/pagemark)
says what each part does and how to use it.

\`\`\`sh
npm install pagemark@npm:@seamless-co/pagemark
\`\`\`

That installs it under the name \`pagemark\`, which the imports below use.

\`\`\`ts
import { findQuote } from "pagemark/core";
import { browserSource } from "pagemark/browser";
import { PagemarkViewer, useDocument } from "pagemark/react";
import "pagemark/viewer.css";
\`\`\`

Parts: \`pagemark/core\`, \`pagemark/document\`, \`pagemark/browser\`, \`pagemark/viewer\`, \`pagemark/behaviours\`,
\`pagemark/react\`, and \`pagemark/reader\` and \`pagemark/engine\`, which the browser part is built on.

In Node.js, \`pagemark/engine/isolated\` runs the engine apart from its caller, in a thread of its own or, given a
memory limit, in a process of its own, with a time limit on every call.

\`browserSource\` finds the engine's file, \`pdfium.wasm\`, beside the engine's code, where a bundler that follows
\`new URL(…, import.meta.url)\` copies it. With another bundler, serve the file from the \`@hyzyla/pdfium\` package, at
the exact version this package depends on, and pass its address as \`wasmUrl\`.

MIT licence. Refer to \`LICENSE\`.
`;

/**
 * NOTE: builds the parts above into one package another project can pin: plain JavaScript modules with type
 * declarations, in one tarball, depending only on what is published elsewhere.
 * TRADEOFF: one package with a path for each part, and not one package for each part. Parts that depend on each
 * other by name would be looked up in the public registry by whoever installs them, where the names are not ours.
 */
export async function pack(): Promise<string> {
  await rm(EMIT, { recursive: true, force: true });
  await rm(PACKAGE, { recursive: true, force: true });
  execFileSync("npx", ["tsc", "-p", "tsconfig.pack.json"], { cwd: ROOT, stdio: "inherit" });

  for (const part of PARTS) {
    const from = path.join(EMIT, part, "src");
    const to = path.join(PACKAGE, part);
    await mkdir(to, { recursive: true });
    for (const name of await readdir(from)) {
      const text = await readFile(path.join(from, name), "utf8");
      await writeFile(path.join(to, name), text.replace(BETWEEN_PARTS, (_, quote: string, other: string, file?: string) => `${quote}../${other}/${file ?? "index"}.js${quote}`).replace(OWN_FILE, "$1$2.js$1"));
    }
  }
  await cp(path.join(ROOT, "packages/viewer/src/viewer.css"), path.join(PACKAGE, "viewer/viewer.css"));

  const workspace = JSON.parse(await readFile(path.join(ROOT, "package.json"), "utf8")) as { version: string };
  const engine = JSON.parse(await readFile(path.join(ROOT, "packages/engine/package.json"), "utf8")) as { dependencies: Record<string, string> };
  const manifest = {
    name: "@seamless-co/pagemark",
    version: workspace.version,
    description: "Locates text on PDF pages and marks it, in the browser.",
    license: "MIT",
    repository: { type: "git", url: "git+https://github.com/seamless-co/pagemark.git" },
    publishConfig: { access: "public" },
    type: "module",
    sideEffects: ["*.css"],
    exports: {
      ...Object.fromEntries(PARTS.map((part) => [`./${part}`, { types: `./${part}/index.d.ts`, default: `./${part}/index.js` }])),
      "./engine/isolated": { types: "./engine/isolated.d.ts", default: "./engine/isolated.js" },
      "./viewer.css": "./viewer/viewer.css",
    },
    dependencies: { "@hyzyla/pdfium": engine.dependencies["@hyzyla/pdfium"] },
    peerDependencies: { react: ">=18", "react-dom": ">=18" },
    peerDependenciesMeta: { react: { optional: true }, "react-dom": { optional: true } },
  };
  await writeFile(path.join(PACKAGE, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  await writeFile(path.join(PACKAGE, "README.md"), README);
  await cp(path.join(ROOT, "LICENSE"), path.join(PACKAGE, "LICENSE"));

  const [packed] = JSON.parse(execFileSync("npm", ["pack", "--json", "--pack-destination", path.join(ROOT, "dist")], { cwd: PACKAGE, encoding: "utf8" })) as Array<{ filename: string }>;
  if (!packed) throw new Error("npm did not say what it packed.");
  return path.join(ROOT, "dist", packed.filename);
}

if (process.argv[1] === import.meta.filename) console.log(`packed ${await pack()}`);
