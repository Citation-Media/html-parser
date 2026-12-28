import { transformHtmlStream } from "@citation-media/html-parser";
import { expect, test } from "vitest";

const render = (source, rules, chunkSize) =>
  new Response(
    transformHtmlStream(source, { encoding: "utf-8", rules }, { chunkSize })
  ).text();
const split = (html) =>
  new ReadableStream({
    start(controller) {
      for (const byte of new TextEncoder().encode(html)) {
        controller.enqueue(Uint8Array.of(byte));
      }
      controller.close();
    },
  });
test("transforms preserve untouched source and escape text and attributes once", async () => {
  const input =
    "<html><main><p onclick='x' title=1 TITLE=2>A<b>before</b></p><p><i>later</i></p><aside>ad</aside></main><!--🍄--><end";
  const rules = [
    {
      removeAttributes: ["onclick"],
      selector: "main > p:first-child",
      setAttributes: { title: '🌳<&"' },
    },
    { replaceText: "<b> & 🎂", selector: "p:nth-of-type(2)" },
    { selector: "p b", unwrap: true },
    { remove: true, selector: "aside" },
  ];
  const expected =
    '<html><main><p title="🌳&lt;&amp;&quot;">Abefore</p><p>&lt;b&gt; &amp; 🎂</p></main><!--🍄--><end';
  expect(await render(split(input), rules, 1)).toBe(expected);
  expect(await render(input, rules)).toBe(expected);
  expect(await render(split(input), [])).toBe(input);
});

test("transforms pull only on demand and cancel the original input", async () => {
  let pulls = 0;
  let reason;
  const source = new ReadableStream(
    {
      cancel(value) {
        reason = value;
      },
      pull(c) {
        pulls += 1;
        c.enqueue("<p>first</p>");
      },
    },
    { highWaterMark: 0 }
  );
  const reader = transformHtmlStream(
    source,
    { rules: [{ selector: "p", unwrap: true }] },
    { chunkSize: 3 }
  ).getReader();
  const decoder = new TextDecoder();
  expect(pulls).toBe(0);
  const first = await reader.read();
  expect(decoder.decode(first.value)).toBe("fir");
  const second = await reader.read();
  expect(decoder.decode(second.value)).toBe("st");
  expect(pulls).toBe(1);
  await reader.cancel("finished");
  expect(reason).toBe("finished");
  expect(source.locked).toBe(false);
});

test("malformed rules fail without silently discarding data", async () => {
  await expect(
    render("<p>foo", [{ remove: true, selector: "p:unknown" }])
  ).rejects.toThrow(SyntaxError);
  await expect(
    render("<p>foo", [{ remove: true, selector: "p", unwrap: true }])
  ).rejects.toThrow(TypeError);
  await expect(
    render("<p>foo", [{ selector: "p", setAttributes: { "a b": "x" } }])
  ).rejects.toThrow(TypeError);
  await expect(
    render("<style>foo", [{ replaceText: "unsafe", selector: "style" }])
  ).rejects.toThrow(TypeError);
});

test("transform output survives growth and byte-encoded responses", async () => {
  const text = "ä🌳".repeat(9000);
  const input = "<p>x</p>".repeat(32);
  expect(await render(input, [{ replaceText: text, selector: "p" }], 512)).toBe(
    `<p>${text}</p>`.repeat(32)
  );
  const response = new Response(
    Uint8Array.of(60, 98, 62, 128, 60, 47, 98, 62),
    { headers: { "content-type": "text/html; charset=windows-1252" } }
  );
  expect(
    await new Response(
      transformHtmlStream(response, {
        rules: [{ selector: "b", unwrap: true }],
      })
    ).text()
  ).toBe("€");
});

test("rewritten attributes remain separate and unwrapping raw text fails", async () => {
  const html = "<p a=1 drop='2'c=x><svg><path d=M drop='x'/></svg>";
  const rule = { removeAttributes: ["drop"], selector: "*" };
  expect(await render(split(html), [rule], 2)).toBe(
    "<p a=1 c=x><svg><path d=M /></svg>"
  );
  await expect(
    render("<script><b>x</b></script>", [{ selector: "script", unwrap: true }])
  ).rejects.toThrow(TypeError);
});
