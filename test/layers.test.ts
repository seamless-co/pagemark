import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "..");

/**
 * NOTE: the architecture's first rule, written down so a test can hold the code to it: what each package may import.
 * A package that is not listed fails, so a new one has to be given its place here and in `docs/explanation/architecture.md`.
 */
const MAY_USE: Record<string, ReadonlyArray<string>> = {
  "pagemark-core": [],
  "pagemark-reader": ["pagemark-core"],
  "pagemark-engine": ["pagemark-reader"],
  "pagemark-ocr-tesseract": ["pagemark-reader"],
  "pagemark-server": ["pagemark-core", "pagemark-reader", "pagemark-engine", "pagemark-ocr-tesseract"],
  "pagemark-document": ["pagemark-core"],
  "pagemark-browser": ["pagemark-core", "pagemark-document", "pagemark-reader", "pagemark-engine"],
  "pagemark-viewer": ["pagemark-core"],
  "pagemark-behaviours": ["pagemark-core", "pagemark-document", "pagemark-viewer"],
  "pagemark-react": ["pagemark-core", "pagemark-document", "pagemark-viewer", "pagemark-behaviours"],
  "pagemark-demo": ["pagemark-core", "pagemark-document", "pagemark-viewer", "pagemark-behaviours", "pagemark-react", "pagemark-browser"],
};

/** NOTE: packages that must run with no framework, so any binding can wrap them. */
const FRAMEWORK_FREE = ["pagemark-core", "pagemark-document", "pagemark-reader", "pagemark-viewer", "pagemark-behaviours", "pagemark-browser"];
const FRAMEWORKS = ["react", "react-dom", "vue", "@angular/core", "svelte", "solid-js"];
/** NOTE: the workspace's test runner, which every package's tests import and no package ships. */
const TEST_RUNNER = "vitest";

/** NOTE: `imported` is every package named anywhere in the package; `shipped` only what its `src` names, which is what a caller receives. */
type Package = { name: string; dir: string; declared: string[]; imported: Map<string, string>; shipped: Map<string, string> };

async function sourceFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true }).catch(() => []);
  return entries.filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name)).map((entry) => path.join(entry.parentPath, entry.name));
}

function packageOf(specifier: string): string {
  const [scopeOrName = "", name] = specifier.split("/");
  return scopeOrName.startsWith("@") && name ? `${scopeOrName}/${name}` : scopeOrName;
}

async function readPackage(dir: string): Promise<Package> {
  const manifest = JSON.parse(await readFile(path.join(dir, "package.json"), "utf8")) as {
    name: string;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
  };
  const imported = new Map<string, string>();
  const shipped = new Map<string, string>();
  for (const folder of ["src", "scripts", "test"]) {
    for (const file of await sourceFiles(path.join(dir, folder))) {
      const source = await readFile(file, "utf8");
      for (const [, specifier = ""] of source.matchAll(/(?:(?:from|import)\s+|import\s*\(\s*)"([^".][^"]*)"/g)) {
        imported.set(packageOf(specifier), path.relative(ROOT, file));
        if (folder === "src") shipped.set(packageOf(specifier), path.relative(ROOT, file));
      }
    }
  }
  return {
    name: manifest.name,
    dir: path.relative(ROOT, dir),
    declared: Object.keys({ ...manifest.dependencies, ...manifest.devDependencies, ...manifest.peerDependencies }),
    imported,
    shipped,
  };
}

async function packages(): Promise<Package[]> {
  const found: Package[] = [];
  for (const group of ["packages", "apps"]) {
    for (const entry of await readdir(path.join(ROOT, group), { withFileTypes: true })) {
      if (entry.isDirectory()) found.push(await readPackage(path.join(ROOT, group, entry.name)));
    }
  }
  return found;
}

const all = await packages();

test("every package has a place in the layers", () => {
  assert.deepEqual(all.map((entry) => entry.name).sort(), Object.keys(MAY_USE).sort());
});

test("a package uses only what is below it", () => {
  for (const { name, dir, declared, imported } of all) {
    const allowed = MAY_USE[name] ?? [];
    for (const dependency of declared.filter((entry) => entry.startsWith("pagemark-"))) {
      assert.ok(allowed.includes(dependency), `${dir}/package.json depends on ${dependency}, which ${name} may not use`);
    }
    for (const [used, file] of imported) {
      if (used.startsWith("pagemark-")) assert.ok(allowed.includes(used), `${file} imports ${used}, which ${name} may not use`);
    }
  }
});

test("core depends on nothing", () => {
  const core = all.find((entry) => entry.name === "pagemark-core");
  assert.ok(core);
  assert.deepEqual(core.declared, []);
  assert.deepEqual([...core.shipped.keys()], [], "not even something built into Node, since core also runs in a browser");
  assert.deepEqual(
    [...core.imported.keys()].filter((used) => !used.startsWith("node:") && used !== TEST_RUNNER),
    [],
  );
});

test("nothing below the bindings knows a framework", () => {
  for (const { name, dir, declared, imported } of all.filter((entry) => FRAMEWORK_FREE.includes(entry.name))) {
    for (const framework of FRAMEWORKS) {
      assert.ok(!declared.includes(framework), `${dir}/package.json depends on ${framework}, but ${name} is framework-free`);
      assert.ok(!imported.has(framework), `${imported.get(framework)} imports ${framework}, but ${name} is framework-free`);
    }
  }
});
