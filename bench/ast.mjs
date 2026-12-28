// oxlint-disable no-await-in-loop -- Keep runtimes and timing batches isolated.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { unstable_dev as dev } from "wrangler";

import { options } from "./options.mjs";
import { pages } from "./pages.mjs";

const markdown = { markdown: true, url: options.url };
const modes = {
  direct: markdown,
  json: { ast: true, url: options.url },
  reuse: markdown,
  together: { ...options, markdown: true },
};
const median = (values) =>
  values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
const directory = mkdtempSync(path.join(tmpdir(), "html-parser-bench-"));
process.on("exit", () => rmSync(directory, { force: true, recursive: true }));
const corpus = pages(process.argv[2]).map(([key, html], index) => {
  const file = path.join(directory, `ast-${index}.html`);
  writeFileSync(file, html);
  return {
    file,
    html,
    key,
    n: Math.min(150, Math.max(2, Math.ceil(500_000 / html.length))),
  };
});
assert.ok(corpus.length);
const binary = path.join(directory, "ast-bench");
execFileSync(
  "blood",
  [
    "build",
    "astbench.main",
    "--release",
    "--opt",
    "3",
    "--frozen",
    "-o",
    binary,
  ],
  { stdio: "inherit" }
);
const report = { native: [], worker: [] };
const fresh = () => Object.fromEntries(Object.keys(modes).map((k) => [k, []]));
const totals = (rows) =>
  Object.fromEntries(
    Object.keys(rows[0].samples).map((k) => [
      k,
      rows.reduce((sum, r) => sum + median(r.samples[k]), 0),
    ])
  );

for (const { file, key, n } of corpus) {
  const allocations = {};
  const samples = { ...fresh(), typed: [] };
  for (const [mode, config] of Object.entries({ ...modes, typed: markdown })) {
    const raw = execFileSync(
      binary,
      [file, String(n), JSON.stringify(config), mode],
      { encoding: "utf-8" }
    );
    const result = JSON.parse(raw);
    assert.ok(result.checksum > 0);
    samples[mode] = result.samples.map((ns) => ns / n / 1e6);
    allocations[mode] = result.allocations / (n * 9);
  }
  report.native.push({ allocations, key, n, samples });
}
console.log("Native ms", totals(report.native));
const worker = await dev("bench/ast-worker.mjs", {
  config: "bench/wrangler.json",
  experimental: { disableExperimentalWarning: true, watch: false },
  local: true,
  logLevel: "error",
  persist: false,
  port: 0,
});
const send = async (route, body = "") => {
  const result = await worker.fetch(`http://localhost/${route}`, {
    body,
    method: "POST",
  });
  if (!result.ok) {
    throw new Error(await result.text());
  }
  return result.json();
};
try {
  for (const { html, key, n } of corpus) {
    const { direct, replay, nodes, astBytes, raw, stringify, storedReplay } =
      await send("load", html);
    assert.deepStrictEqual(replay, direct, key);
    assert.deepStrictEqual(storedReplay, direct, key);
    assert.deepStrictEqual(JSON.parse(raw), JSON.parse(stringify), key);
    const sizes = { json: nodes, raw: raw.length, stringify: stringify.length };
    const samples = { ...fresh(), raw: [], stored: [], stringify: [] };
    const names = Object.keys(samples);
    for (let i = -1; i < 9; i += 1) {
      const iterations = i < 0 ? 3 : n;
      for (const mode of i % 2 ? names : names.toReversed()) {
        const start = performance.now();
        const count = await send(`${mode}?n=${iterations}`);
        const ms = (performance.now() - start) / iterations;
        assert.equal(
          count,
          iterations * (sizes[mode] ?? direct.markdown.length)
        );
        if (i >= 0) {
          samples[mode].push(ms);
        }
      }
    }
    report.worker.push({
      astBytes,
      bytes: Buffer.byteLength(html),
      key,
      n,
      nodes,
      samples,
    });
    console.log(key, { astBytes, nodes });
  }
} finally {
  await worker.stop();
}
console.log("Worker ms", totals(report.worker));
mkdirSync("bench/dist", { recursive: true });
writeFileSync("bench/dist/ast-results.json", JSON.stringify(report, null, 2));
