import {
  parseHtmlJsonStream,
  parseHtmlJsonSync,
  parseHtmlSync,
  streamMarkdown,
} from "@citation-media/html-parser";
import { expect, test } from "vitest";

const url = "https://example.org/article";
const split = (html) =>
  new ReadableStream({
    start(controller) {
      for (const byte of new TextEncoder().encode(html)) {
        controller.enqueue(Uint8Array.of(byte));
      }
      controller.close();
    },
  });
const text = (stream) => new Response(stream).text();

test.each([
  true,
  { contentOnly: true },
  { contentOnly: true, maxLength: 17 },
  { exclude: ".aside", include: "main" },
])("raw and JSON Markdown share a renderer for %j", async (markdown) => {
  const html =
    "  <header>A</header><main><p>😀𐐷 &amp;lt; &lt;i&gt; <em> yes </em> x\\y [x] ☀.</p><div class='aside'>Other</div><pre><code class='language-js'>a\r\n```</code></pre><a href='/x(1)'> link ] </a><table><tr><th>One|two</th></tr></table></main>";
  const opts = { encoding: "utf-8", markdown, url };
  const expected = parseHtmlSync(html, opts).markdown;
  expect(await text(streamMarkdown(split(html), opts, { chunkSize: 3 }))).toBe(
    expected
  );
  expect(await text(streamMarkdown(html, opts))).toBe(expected);
  expect(
    await text(parseHtmlJsonStream(split(html), opts, { chunkSize: 4 }))
  ).toBe(parseHtmlJsonSync(html, opts));
});

test("Markdown exposes a stable prefix before EOF, respects demand and forwards cancellation", async () => {
  let pulls = 0;
  let reason;
  const source = new ReadableStream(
    {
      cancel(value) {
        reason = value;
      },
      pull(controller) {
        pulls += 1;
        controller.enqueue("<p>first</p>");
      },
    },
    { highWaterMark: 0 }
  );
  const reader = streamMarkdown(source, { url }, { chunkSize: 2 }).getReader();
  expect(pulls).toBe(0);
  const first = await reader.read();
  expect(new TextDecoder().decode(first.value)).toBe("fi");
  expect(pulls).toBe(1);
  const second = await reader.read();
  expect(new TextDecoder().decode(second.value)).toBe("rs");
  expect(pulls).toBe(1);
  await reader.cancel("enough");
  expect(reason).toBe("enough");
  expect(source.locked).toBe(false);
});

test("a single text node streams before a closing tag and UTF-16 limits stop on scalar boundaries", async () => {
  let writer;
  const source = new ReadableStream({
    start(controller) {
      writer = controller;
    },
  });
  const reader = streamMarkdown(source, { url }).getReader();
  writer.enqueue(`<p>${"abc ".repeat(20_000)}`);
  let prefix = "";
  const decoder = new TextDecoder();
  while (prefix.length < 10_000) {
    // oxlint-disable-next-line no-await-in-loop -- Stop after the prefix and leave the input open.
    const { done, value } = await reader.read();
    expect(done).toBe(false);
    prefix += decoder.decode(value);
  }
  expect(prefix).toBe("abc ".repeat(20_000).slice(0, prefix.length));
  await reader.cancel();
  expect(
    await text(
      streamMarkdown(split("x🦊next"), {
        encoding: "utf-8",
        markdown: { contentOnly: true, maxLength: 2 },
        url,
      })
    )
  ).toBe("x");
  expect(await text(streamMarkdown("", { url }))).toBe("");
  expect(await text(parseHtmlJsonStream("", { markdown: true, url }))).toBe(
    '{"markdown":""}'
  );
});

test.each([false, true])(
  "text, Markdown and table audits keep their fields across byte chunks (repair %s)",
  async (repairHtml) => {
    const html =
      "<table><input type=HiDdEn><tr><td>Grüße &amp; ☀</td></tr></table><h2>News</h2>";
    const options = {
      encoding: "utf-8",
      markdown: true,
      repairHtml,
      text: true,
      url,
    };
    const combined = parseHtmlSync(html, options);
    expect(combined.text.content).toContain("Grüße & ☀");
    expect(combined.markdown).toContain("## News");
    expect(await text(parseHtmlJsonStream(split(html), options))).toBe(
      JSON.stringify(combined)
    );
    const audit = { diagnostics: true, markdown: true, repairHtml, url };
    expect(parseHtmlSync(html, audit).diagnostics).toEqual([]);
    const misplaced = parseHtmlSync(html.replace("HiDdEn", "text"), audit);
    expect(misplaced.diagnostics.map(({ code }) => code)).toContain(
      "misplaced-table-content"
    );
  }
);
