import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { transfer } from "../src/transfer.js";
import { addSuspension } from "./asyncify.mjs";
import { prepareRelease } from "./wasm-release.mjs";

// Keep compiler intermediates and partial builds out of the npm package.
const staging = mkdtempSync(".build-");
const raw = path.resolve(staging, "unoptimized.wasm");
const output = path.resolve(staging, "parser.wasm");
try {
  // Frozen mode is offline. Populate a cold cache from the committed lock
  // before making the compiler verify the dependency receipts.
  const lock = readFileSync("package.lock");
  execFileSync("blood", ["pkg", "fetch"], { stdio: "inherit" });
  assert.ok(
    lock.equals(readFileSync("package.lock")),
    "Blood dependency lock changed"
  );
  execFileSync(
    "blood",
    [
      "build",
      "transport",
      "--frozen",
      "--release",
      "--symbols",
      "--opt",
      "z",
      "--lto",
      "full",
      "--emit",
      "cdylib",
      "--target",
      "wasm32-unknown-unknown",
      // Every stream owns an instance. The deepest accepted input uses less
      // than 128 KiB, so do not reserve the default 1 MiB for each of them.
      "--wasm-stack-size",
      "262144",
      "-o",
      raw,
    ],
    { cwd: "wasm", stdio: "inherit" }
  );
  const verify = prepareRelease(raw, output);
  execFileSync(
    "node_modules/.bin/wasm-opt",
    [
      "-Oz",
      "--enable-simd",
      "--enable-bulk-memory",
      "--enable-nontrapping-float-to-int",
      "--enable-sign-ext",
      "--strip-debug",
      "--strip-producers",
      "--strip-target-features",
      output,
      "-o",
      output,
    ],
    { stdio: "inherit" }
  );
  addSuspension(output);
  const compiled = new WebAssembly.Module(readFileSync(output));
  assert.deepEqual(
    WebAssembly.Module.imports(compiled),
    [],
    "Host imports in parser.wasm"
  );
  const wasm = verify(compiled);
  wasm.__wasm_call_ctors();
  // Derive the public constant from Blood without instantiating on JS import.
  const selectors = transfer(
    wasm,
    "",
    { operation: "consent", url: "https://localhost/" },
    true
  );
  assert.ok(Array.isArray(JSON.parse(selectors)));
  writeFileSync(
    path.resolve(staging, "consent.js"),
    `export const consentSelectors = ${selectors};\n`
  );
  for (const name of [
    "bridge.js",
    "browser.js",
    "index.d.ts",
    "index.js",
    "node.js",
    "parser.wasm.d.ts",
    "transfer.js",
    "worker.js",
  ]) {
    copyFileSync(path.resolve("src", name), path.resolve(staging, name));
  }
  rmSync(raw);
  rmSync("dist", { force: true, recursive: true });
  renameSync(staging, "dist");
} finally {
  rmSync(staging, { force: true, recursive: true });
}
