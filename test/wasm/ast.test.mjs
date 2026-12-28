import {
  astToMarkdown,
  astToText,
  extractFromAst,
  parseAst,
  parseAstSync,
  parseHtmlJson,
  parseHtmlJsonSync,
  parseHtmlSync,
} from "@citation-media/html-parser";
import { expect, test } from "vitest";

import { options } from "../../bench/options.mjs";

const url = "https://example.org/a/";
const document = (html) => parseAstSync(html, { url });
// oxlint-disable-next-line unicorn/prefer-structured-clone -- Verify the persisted JSON wire format.
const store = (ast) => JSON.parse(JSON.stringify(ast));

test("trees preserve source order, implicit ends, raw scripts and duplicate attributes", () => {
  const html =
    '<UL><li>A &amp; B<li CLASS="x" class=y disabled>🦊<br></ul><!-- note --><script>&amp;</script>';
  const tree = document(html);
  expect(tree).toEqual({
    nodes: [
      { end: 6, tag: "ul", type: "element" },
      { end: 3, tag: "li", type: "element" },
      { type: "text", value: "A & B" },
      {
        attributes: [
          { key: "class", value: "x" },
          { key: "disabled", value: "" },
        ],
        end: 6,
        tag: "li",
        type: "element",
      },
      { type: "text", value: "🦊" },
      { end: 6, tag: "br", type: "element" },
      { end: 8, tag: "script", type: "element" },
      { type: "text", value: "&amp;" },
    ],
    url,
    version: 1,
  });
  expect(document("").nodes).toEqual([]);
  expect(parseHtmlSync(html, { url })).toEqual({});
});

test("replay uses stored structure and edited values without decoding them again", () => {
  const tree = store(document('<p><a href="x&amp;y">A &amp;lt;</a></p>'));
  expect(astToMarkdown(tree)).toBe("[A &lt;](https://example.org/a/x&y)");
  tree.nodes[1].attributes[0].value = "/edited";
  tree.nodes[2].value = "<b>literal</b> &amp; 🦊";
  const old = store(tree);
  const projected = extractFromAst(tree, {
    links: true,
    text: true,
    url: new URL("https://other.example/"),
  });
  expect(projected.links[0].url).toBe("https://other.example/edited");
  expect(projected.text.content).toBe(tree.nodes[2].value);
  expect(tree).toEqual(old);
});

test("replay keeps base changes, context fallback, selectors, hidden callbacks and labels", () => {
  const html =
    '<head><base href="/docs/"></head><main><form><label for=q>Q</label><input id=q></form><a class="hide" href="next">Next</a></main>';
  const config = {
    ...options,
    context: ".missing",
    hidden: (tag, attrs, hidden) => attrs.class === "hide" || hidden,
    markdown: true,
    select: { links: "main > a", rows: "form input" },
    url,
  };
  expect(extractFromAst(document(html), config)).toEqual(
    parseHtmlSync(html, config)
  );
});

test("async trees honor response encodings and split UTF-8 bytes", async () => {
  const latin = new Response(new Uint8Array([0x63, 0x61, 0x66, 0xe9]), {
    headers: { "content-type": "text/html;charset=windows-1252" },
  });
  expect(await parseAst(latin, { url })).toEqual(document("café"));
  const bytes = new TextEncoder().encode("<p>🦊 &amp; tea");
  const input = new ReadableStream({
    start(controller) {
      for (const byte of bytes) {
        controller.enqueue(Uint8Array.of(byte));
      }
      controller.close();
    },
  });
  const ast = await parseAst(input, { url });
  expect(astToText(ast, { maxLength: 2 })).toEqual({
    content: "🦊",
    length: 8,
  });
});

test("Markdown preserves list numbering, nested bullets, code fences and literal labels", () => {
  const html =
    '<aside>Skip</aside><main><ol start=3><li>A<ul><li>X</ul></li><li value=7>B</ol><p><code>a`b</code></p><pre><code>one\n```\ntwo</code></pre><a href="/(p)">[x]</a></main>';
  const md = astToMarkdown(document(html), { mainOnly: true });
  expect(md).toBe(
    parseHtmlSync(html, { markdown: { mainOnly: true }, url }).markdown
  );
  expect(md).not.toContain("Skip");
  expect(md).toContain("3. A\n   - X\n7. B");
  expect(md).toContain("``a`b``");
  expect(md).toContain("````\none\n```\ntwo\n````");
  expect(md).toContain("[\\[x\\]](https://example.org/%28p%29)");
});

test("invalid serialized trees fail before returning partial output", () => {
  const tree = document("<p><b>x</b></p>tail");
  for (const patch of [
    { end: 0 },
    { end: 4 },
    { end: 12 },
    { tag: "img" },
    { type: "unknown" },
    {
      attributes: [
        { key: "id", value: "1" },
        { key: "ID", value: "2" },
      ],
    },
  ]) {
    const bad = store(tree);
    Object.assign(bad.nodes[1], patch);
    expect(() => astToText(bad)).toThrow(TypeError);
  }
  expect(() => astToText({ ...tree, version: 2 })).toThrow(TypeError);
  expect(() => extractFromAst(tree, { context: "a:hover" })).toThrow(
    SyntaxError
  );
  expect(astToText(tree).content).toBe("x tail");
});

test("complete stored projections match the direct parser on mixed content", () => {
  const html =
    '<!doctype html><main><h1>Title</h1><a href="/x">Link</a><script type="application/ld+json">{"@type":"Book"}</script><style>.x {color:red}</style><img src="/x.jpg"><form><label>Q<input></label></form></main>';
  const config = { ...options, markdown: true };
  const { ast, ...fields } = parseHtmlSync(html, { ...config, ast: true });
  expect(fields).toEqual(parseHtmlSync(html, config));
  expect(extractFromAst(store(ast), config)).toEqual(fields);
});

test("serialized responses match object output and preserve validation errors", async () => {
  const html = '<main><h1>☀</h1><a href="x">A &amp; B</a></main>';
  const config = { ...options, ast: true, markdown: true };
  const json = parseHtmlJsonSync(html, config);
  expect(JSON.parse(json)).toEqual(parseHtmlSync(html, config));
  expect(await parseHtmlJson(new Response(html), config)).toBe(json);
  expect(() => parseHtmlJsonSync(html, { context: ":hover", url })).toThrow(
    SyntaxError
  );
  expect(() => parseHtmlJsonSync(html, { url: "invalid" })).toThrow(RangeError);
});

test("stored JSON replays directly, including URL defaults and callbacks", () => {
  const ast = document('<a href="next">Next</a>');
  const json = JSON.stringify(ast);
  expect(astToMarkdown(json)).toBe("[Next](https://example.org/a/next)");
  expect(extractFromAst(json, { hidden: () => true, links: true })).toEqual(
    extractFromAst(ast, { hidden: () => true, links: true })
  );
  expect(() => astToText("{")).toThrow(TypeError);
  expect(() =>
    astToText('{"version":2,"nodes":[],"url":"https://example.org"}')
  ).toThrow(TypeError);
});

test("stored projections honor value edits, reordered keys and late invalid ends", () => {
  const ast = document('<p class="résumé">A &amp; B 🦊</p><p>final</p>');
  const reordered = { nodes: ast.nodes, url: ast.url, version: ast.version };
  const expected = astToText(ast);
  expect(astToText(JSON.stringify(reordered, null, 2))).toEqual(expected);
  expect(astToText(JSON.stringify(ast))).toEqual(expected);
  ast.nodes[3].value = 'edited "💌"';
  expect(astToText(JSON.stringify(ast)).content).toContain(ast.nodes[3].value);
  ast.nodes[2].end = 99;
  expect(() => astToText(JSON.stringify(ast))).toThrow(TypeError);
  expect(() => astToText(JSON.stringify(reordered, null, 2))).toThrow(
    TypeError
  );
});
