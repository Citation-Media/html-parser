import * as api from "@citation-media/html-parser";
import { expect, test } from "vitest";

import { instantiate, linearBytes } from "../../dist/bridge.js";
import { transfer } from "../../dist/transfer.js";

const url = "https://example.org/";
const options = { headings: true, text: true, url };
const nested = (open, close) =>
  `<script type="application/ld+json">${open.repeat(5000)}1${close.repeat(5000)}</script>`;

test("import and independent streams do not initialize the shared parser", async () => {
  expect(api.consentSelectors.length).toBeGreaterThan(0);
  expect(Object.keys(api)).not.toContain("linearBytes");
  expect(linearBytes()).toBe(0);
  const input = "<h1>Hi</h1>";
  const streamed = await new Response(
    api.parseHtmlJsonStream(input, options)
  ).json();
  expect(linearBytes()).toBe(0);
  expect(api.parseHtmlSync(input, options)).toEqual(streamed);
  expect(linearBytes()).toBeGreaterThan(0);
});
test("pages cannot override the output operation", async () => {
  const input = "<b>Hello</b>";
  const pages = [{ input, operation: "tokens", options }];
  expect(await new Response(api.streamHtmlPages(pages)).json()).toEqual([
    api.parseHtmlSync(input, options),
  ]);
});
test("content-only flags require the content renderer", () => {
  for (const markdown of [
    { maxLength: 2 },
    { keepHidden: true },
    { excludeLayout: true },
  ]) {
    expect(() => api.parseHtmlSync("abcdef", { markdown, url })).toThrow(
      TypeError
    );
  }
});
test("single and multi-fragment responses agree across a split Unicode scalar", async () => {
  await Promise.all(
    [65_532, 65_533, 65_534, 65_535, 65_536].map(async (n) => {
      const html = `${"a".repeat(n)}💌`;
      const response = new Response(html, {
        headers: { "content-length": "1" },
      });
      expect(await api.parseHtmlJson(response, options)).toBe(
        api.parseHtmlJsonSync(html, options)
      );
      expect(response.body.locked).toBe(false);
    })
  );
});
test("mixed fragments are rejected even while looking ahead", async () => {
  const source = new ReadableStream({
    start(controller) {
      controller.enqueue("text");
      controller.enqueue(new Uint8Array([65]));
    },
  });
  await expect(api.parseHtml(source, options)).rejects.toThrow(TypeError);
  expect(source.locked).toBe(false);
});
test("a trap surfaces once and the next call gets a fresh parser", () => {
  const wasm = instantiate();
  const trap = new WebAssembly.RuntimeError("original");
  let released = 0;
  const failing = {
    ...wasm,
    blood_free() {
      released += 1;
    },
    parse() {
      throw trap;
    },
  };
  expect(() => transfer(failing, "a", { url }, true)).toThrow(trap);
  expect(released).toBe(0);
  // A null configuration pointer with a length traps inside the module.
  expect(() => wasm.parse(0, 0, 0, 1, 0, 0)).toThrow(WebAssembly.RuntimeError);
  expect(() => wasm.blood_alloc(16, 16)).toThrow(WebAssembly.RuntimeError);
  expect(api.parseHtmlSync("<h1>Hi</h1>", options).text.content).toBe("Hi");
});
test("the deepest accepted input keeps half of the shadow stack free", () => {
  const free = 131_072;
  for (const html of [
    nested('{"a":', "}"),
    nested('{"@graph":[', "]}"),
    nested("[", "]"),
    "<table><tr><td><b><i>".repeat(5000),
    `<a href="https://${"ü".repeat(60)}.${"例え".repeat(20)}.example/">x</a>`,
  ]) {
    const wasm = instantiate();
    // The stack grows down towards address zero.
    new Uint8Array(wasm.memory.buffer, 0, free).fill(165);
    const config = {
      ast: true,
      diagnostics: true,
      head: true,
      hydration: true,
      links: true,
      markdown: true,
      repairHtml: true,
      structuredData: true,
      url,
    };
    transfer(wasm, html, config, true);
    const stack = new Uint8Array(wasm.memory.buffer, 0, free);
    expect(stack.every((byte) => byte === 165)).toBe(true);
  }
});
