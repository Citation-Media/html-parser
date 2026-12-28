import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { buildSync } from "esbuild";
import { unstable_dev as dev } from "wrangler";

const text = { text: { content: "Hi 🦊 History", length: 13 } };
const expected = {
  markdown: "Edited\n\n> History",
  quote: {
    endNode: 5,
    parent: 0,
    previousSibling: 1,
    rule: "quoted",
    startNode: 3,
  },
  streamed: text,
  sync: text,
};

const checkNode = (cwd, script) => {
  const result = execFileSync(
    process.execPath,
    ["--input-type=module", "-e", script],
    {
      cwd,
      encoding: "utf-8",
    }
  );
  assert.deepEqual(JSON.parse(result), expected);
};

const checkWorker = async (cwd) => {
  const worker = await dev(path.join(cwd, "worker.mjs"), {
    compatibilityDate: "2026-08-15",
    experimental: { disableExperimentalWarning: true, watch: false },
    local: true,
    logLevel: "error",
    persist: false,
    port: 0,
  });
  try {
    const response = await worker.fetch("http://localhost/");
    if (!response.ok) {
      throw new Error(await response.text());
    }
    assert.deepEqual(await response.json(), { imports: [], result: expected });
  } finally {
    await worker.stop();
  }
};

export const verifyPackage = async (tarball, wasm) => {
  const cwd = mkdtempSync(path.join(tmpdir(), "html-parser-package-"));
  const file = (name) => path.join(cwd, name);
  try {
    writeFileSync(
      file("package.json"),
      JSON.stringify({ private: true, type: "module" })
    );
    execFileSync(
      "npm",
      [
        "install",
        "--offline",
        "--ignore-scripts",
        "--no-audit",
        "--no-fund",
        "--no-save",
        tarball,
      ],
      { cwd, stdio: "inherit" }
    );
    for (const name of ["consumer.mjs", "worker.mjs"]) {
      copyFileSync(path.join(import.meta.dirname, name), file(name));
    }
    const installed = file("node_modules/@citation-media/html-parser");
    const manifest = JSON.parse(
      readFileSync(path.join(installed, "package.json"), "utf-8")
    );
    for (const key of [
      "scripts",
      "devDependencies",
      "dependencies",
      "optionalDependencies",
      "peerDependencies",
      "bundledDependencies",
      "bundleDependencies",
    ]) {
      assert.deepEqual(Object.keys(manifest[key] ?? {}), [], key);
    }
    assert.ok(
      readFileSync(path.join(installed, "dist/parser.wasm")).equals(wasm)
    );
    copyFileSync("test/wasm/types.ts", file("types.ts"));
    execFileSync(
      path.resolve("node_modules/.bin/tsc"),
      [
        "--noEmit",
        "--strict",
        "--target",
        "es2024",
        "--module",
        "nodenext",
        "types.ts",
      ],
      { cwd, stdio: "inherit" }
    );
    checkNode(
      cwd,
      `
      import { readFileSync } from "node:fs";
      import { consume } from "./consumer.mjs";
      const url = import.meta.resolve("@citation-media/html-parser/parser.wasm");
      const compiled = new WebAssembly.Module(readFileSync(new URL(url)));
      if (WebAssembly.Module.imports(compiled).length) throw new Error("Host imports");
      console.log(JSON.stringify(await consume()));
    `
    );
    // Exercise the browser export with a real bundle and a local asset reader.
    buildSync({
      absWorkingDir: cwd,
      bundle: true,
      entryPoints: ["consumer.mjs"],
      format: "esm",
      outfile: "browser.mjs",
      platform: "browser",
    });
    writeFileSync(file("parser.wasm"), wasm);
    checkNode(
      cwd,
      `
      import { readFileSync } from "node:fs";
      globalThis.fetch = async (url) => new Response(readFileSync(url));
      const { consume } = await import("./browser.mjs");
      console.log(JSON.stringify(await consume()));
    `
    );
    await checkWorker(cwd);
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
};
