import { parseHtmlJsonSync } from "@citation-media/html-parser";
import { expect, test } from "vitest";

import { instantiate } from "../../dist/bridge.js";
import { transfer } from "../../dist/transfer.js";

const encoder = new TextEncoder();
const url = "https://example.org/";

test("in-place UTF-16 conversion matches TextEncoder at every SIMD lane", () => {
  const wasm = instantiate();
  const ptr = wasm.blood_alloc(1024, 16);
  try {
    const bytes = new Uint8Array(wasm.memory.buffer, ptr, 1024);
    const units = new DataView(bytes.buffer, ptr);
    for (const wide of [
      "\0",
      "\u007F",
      "\u0080",
      "\u07FF",
      "\u0800",
      "\uFFFF",
      "\uD800",
      "\uDFFF",
      "🦊",
      "\uD800🦊\uDFFF",
    ]) {
      for (let lane = 0; lane < 32; lane += 1) {
        const s = "a".repeat(lane) + wide + "z".repeat(32);
        const first = s.length + (s.length % 2);
        const capacity = first + 2 * s.length;
        bytes.fill(165);
        for (let i = 0; i < s.length; i += 1) {
          // oxlint-disable-next-line unicorn/prefer-code-point -- Copy individual UTF-16 code units, including unpaired surrogates.
          units.setUint16(16 + first + i * 2, s.charCodeAt(i), true);
        }
        const n = wasm.utf8(ptr + 16, capacity, first, s.length);
        expect(bytes.subarray(16, 16 + n)).toEqual(encoder.encode(s));
        expect(bytes[15]).toBe(165);
        expect(bytes[16 + capacity]).toBe(165);
      }
    }
    bytes.fill(165);
    expect(wasm.utf8(ptr, 95, 32, 32)).toBe(0);
    expect(wasm.utf8(ptr, 96, 31, 32)).toBe(0);
    expect(bytes.every((b) => b === 165)).toBe(true);
  } finally {
    wasm.blood_free(ptr, 1024);
  }
});

test("script payloads, byte offsets and dense fallback match a full UTF-8 transfer", () => {
  const wasm = instantiate();
  const options = { headings: true, links: true, markdown: true, url };
  const full = {
    ...options,
    ast: true,
    inlineCode: true,
    sourceLocations: true,
  };
  for (const body of [
    "é / München > ☀ ".repeat(800),
    `\uD800${`Paris 🌳 ${"a".repeat(118)}`.repeat(100)}\uDFFF`,
    `ü${'let a = "東京";'.repeat(2500)}`,
    `ä${"a".repeat(9000)}${"漢".repeat(8000)}`,
    `${"a".repeat(3000)}\uD800🦊\uDFFF${"a".repeat(3000)}`,
    "🎉".repeat(1500),
    `☀${"b".repeat(8191)}\uD800`,
  ]) {
    const html = `<script>${
      body
    }<!--<script></script>--></script><h2><a href="/news">Café</a></h2>`;
    for (const config of [options, full]) {
      // Supply literal UTF-8, bypassing both the string bridge and charset sniffing.
      const expected = transfer(wasm, encoder.encode(html), config, true);
      expect(parseHtmlJsonSync(html, config)).toBe(expected);
      expect(transfer({ ...wasm, utf8: undefined }, html, config, true)).toBe(
        expected
      );
    }
  }
});

test("sparse non-ASCII text uses the in-place converter when supported", () => {
  const wasm = instantiate();
  let conversions = 0;
  const observed = {
    ...wasm,
    utf8(...args) {
      conversions += 1;
      return wasm.utf8(...args);
    },
  };
  const options = { markdown: true, text: true, url };
  for (const [piece, eligible] of [
    ["a".repeat(128), false],
    ["漢🌍".repeat(48), false],
    [`\uD800é☀${"a".repeat(125)}`, true],
  ]) {
    const html = `<p>${piece.repeat(100)}</p>`;
    conversions = 0;
    expect(transfer(observed, html, options, true)).toBe(
      transfer(wasm, encoder.encode(html), options, true)
    );
    expect(conversions).toBe(eligible && globalThis.Buffer?.from ? 1 : 0);
  }
});
