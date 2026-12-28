import * as api from "@citation-media/html-parser";
import { expect, test } from "vitest";

import { linearBytes } from "../../dist/bridge.js";

const url = "https://example.org/";
const options = { headings: true, text: true, url };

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
