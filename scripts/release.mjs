import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { verifyPackage } from "../test/package/verify.mjs";

const staging = mkdtempSync(".build-release-");
const file = (name) => path.resolve(staging, name);
const asset = "parser.wasm";
const licenses = [
  "LICENSE",
  "licenses/Blood.txt",
  "licenses/Unhead.txt",
  "licenses/Unicode.txt",
  "licenses/Blood-notices.md",
];

try {
  // A published consumer needs neither the toolchain nor a prepare hook.
  // Leave the development manifest untouched while packing the public files.
  const source = file("package");
  mkdirSync(source);
  const manifest = JSON.parse(readFileSync("package.json", "utf-8"));
  delete manifest.devDependencies;
  delete manifest.scripts;
  for (const name of manifest.files) {
    cpSync(name, path.join(source, name), { recursive: true });
  }
  writeFileSync(
    path.join(source, "package.json"),
    `${JSON.stringify(manifest, null, 2)}\n`
  );
  // Build once, test the actual archive, publish exactly those bytes.
  const [pack] = JSON.parse(
    execFileSync(
      "npm",
      [
        "pack",
        "--json",
        "--ignore-scripts",
        "--pack-destination",
        path.resolve(staging),
      ],
      { cwd: source, encoding: "utf-8" }
    )
  );
  rmSync(source, { recursive: true });
  const files = pack.files.map(({ path: name }) => name);
  assert.equal(pack.name, "@citation-media/html-parser");
  for (const required of [
    "dist/index.js",
    "dist/index.d.ts",
    "dist/parser.wasm",
    "dist/parser.wasm.d.ts",
    "docs/WASM.md",
    ...licenses,
  ]) {
    assert.ok(files.includes(required), required);
  }
  assert.deepEqual(
    files.filter((name) => name.endsWith(".wasm")),
    ["dist/parser.wasm"]
  );
  for (const name of files) {
    assert.match(
      name,
      /^(?:(?:docs|licenses|dist)\/[^/]+|package\.json|LICENSE|README\.md|CHANGELOG\.md)$/u
    );
  }
  const wasm = readFileSync("dist/parser.wasm");
  await verifyPackage(file(pack.filename), wasm);
  writeFileSync(file(asset), wasm);
  const notices = licenses
    .map((name) => readFileSync(name, "utf-8"))
    .join("\n");
  writeFileSync(file("LICENSES.txt"), notices);
  const checksums = [pack.filename, asset, "LICENSES.txt"].map((name) => {
    const hash = createHash("sha256")
      .update(readFileSync(file(name)))
      .digest("hex");
    return `${hash}  ${name}\n`;
  });
  writeFileSync(file("SHA256SUMS"), checksums.join(""));
  rmSync("release", { force: true, recursive: true });
  renameSync(staging, "release");
  console.log(
    `Verified ${pack.id} (${pack.size} bytes), ${wasm.length} bytes of Wasm`
  );
  console.log(checksums.join(""));
} finally {
  rmSync(staging, { force: true, recursive: true });
}
