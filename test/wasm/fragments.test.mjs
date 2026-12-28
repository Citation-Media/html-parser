import {
  annotateAst,
  astToText,
  parseAst,
  parseAstSync,
  parseHtmlJsonSync,
  parseHtmlJsonStream,
  streamHtmlTokens,
} from "@citation-media/html-parser";
// oxlint-disable no-await-in-loop -- Exercise each stream independently.
import { expect, test } from "vitest";

const url = "https://example.org/";
const read = (stream) => new Response(stream).text();
const split = (html, bytes = false) =>
  new ReadableStream({
    start(controller) {
      const parts = bytes ? new TextEncoder().encode(html) : html;
      // oxlint-disable-next-line typescript/prefer-for-of -- Deliberately split surrogate pairs.
      for (let i = 0; i < parts.length; i += 1) {
        const c = parts[i];
        controller.enqueue(bytes ? Uint8Array.of(c) : c);
      }
      controller.close();
    },
  });
test("one-byte and one-code-unit input preserves semantic and lexical results", async () => {
  const html =
    '<!--x--!><h1>Hi</h1><main><div/><a href="x>y">Ü &amp; 🦊</a><script/>A<B</script><p>A < 5<br>B</main><bad';
  const expected = await read(streamHtmlTokens(html));
  for (const bytes of [true, false]) {
    const opt = {
      ast: true,
      context: "main",
      diagnostics: true,
      encoding: "utf-8",
      headings: true,
      inlineCode: true,
      links: true,
      markdown: { contentOnly: true },
      text: true,
      url,
    };
    const json = parseHtmlJsonSync(html, opt);
    expect(JSON.parse(json).diagnostics).toEqual([
      {
        code: "incomplete-tag",
        endByte: new TextEncoder().encode(html).length,
        startByte: new TextEncoder().encode(html).length - 4,
      },
    ]);
    await expect(
      read(parseHtmlJsonStream(split(html, bytes), opt))
    ).resolves.toBe(json);
    await expect(read(streamHtmlTokens(split(html, bytes), opt))).resolves.toBe(
      expected
    );
  }
});
test("visible text and lexical tokens reach readers before the input closes", async () => {
  for (const lexical of [true, false]) {
    let writer;
    const input = new ReadableStream({
      start(controller) {
        writer = controller;
        controller.enqueue("<p>First ");
      },
    });
    const opts = { text: true, url };
    const stream = lexical
      ? streamHtmlTokens(input)
      : parseHtmlJsonStream(input, opts);
    const reader = stream.getReader();
    const first = await reader.read();
    const start = new TextDecoder().decode(first.value);
    expect(start).toContain("First");
    writer.enqueue(" second &amp; third</p>");
    writer.close();
    let out = start;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      out += new TextDecoder().decode(value);
    }
    reader.releaseLock();
    if (lexical) {
      expect(
        JSON.parse(out)
          .map((t) => t.raw)
          .join("")
      ).toBe("<p>First  second &amp; third</p>");
    } else {
      expect(out).toBe(
        parseHtmlJsonSync("<p>First  second &amp; third</p>", opts)
      );
    }
    expect(input.locked).toBe(false);
  }
});
test("AST annotations preserve original ranges and support synthesized table bodies", async () => {
  const html =
    '<table><tr><td>A<tr><td>B</table><blockquote type="cite">C</blockquote>';
  const options = { implicitTbody: true, url };
  const ast = parseAstSync(html, options);
  expect(ast.nodes[1].tag).toBe("tbody");
  expect(parseAstSync(html, { url }).nodes[1].tag).toBe("tr");
  expect(await parseAst(split(html), options)).toEqual(ast);
  const stored = JSON.stringify(ast);
  expect(
    annotateAst(stored, {
      quote: "blockquote[type=cite]",
      row: "tbody > tr:nth-child(2)",
    })
  ).toEqual([
    { endNode: 8, parent: 1, previousSibling: 2, rule: "row", startNode: 5 },
    {
      endNode: 10,
      parent: null,
      previousSibling: 0,
      rule: "quote",
      startNode: 8,
    },
  ]);
  expect(() => annotateAst(ast, { bad: ":hover" })).toThrow(SyntaxError);
  expect(() => annotateAst("{}", {})).toThrow(TypeError);
  expect(
    astToText(parseAstSync("x".repeat(100_001), { url })).content.length
  ).toBe(100_001);
});

test("nested buttons remain diagnosable after automatic HTML recovery", async () => {
  const prefix = "🦊<button>first<em><";
  const html = `${prefix}BuTToN title="a>b">second</button></button>`;
  const opts = { ast: true, diagnostics: true, repairHtml: true, url };
  const expected = parseHtmlJsonSync(html, opts);
  const startByte = new TextEncoder().encode(prefix).length;
  const result = JSON.parse(expected);
  expect(result.diagnostics).toEqual([
    { code: "nested-button", endByte: startByte + 6, startByte },
  ]);
  expect(result.ast.nodes[1].end).toBe(4);
  // The still-active em is reconstructed around the second button.
  expect(result.ast.nodes[4]).toMatchObject({ end: 7, tag: "em" });
  expect(result.ast.nodes[5]).toMatchObject({ end: 7, tag: "button" });
  expect(await read(parseHtmlJsonStream(split(html, true), opts))).toBe(
    expected
  );
});

test("HTML repairs precede extraction, selectors and Markdown in every input mode", async () => {
  const cases = [
    ["<p><b>A</p>B", "<p><b>A</b></p><b>B</b>"],
    ["<b><i>x</b>y</i>", "<b><i>x</i></b><i>y</i>"],
    ["<form id=a><form id=b>X</form>Y</form>", "<form id=a>X</form>Y"],
    ["<textarea>\r\n💌</textarea>", "<textarea>💌</textarea>"],
    [
      "<table>left<tr><td>cell</td></tr>right</table>",
      "leftright<table><tr><td>cell</td></tr></table>",
    ],
    [
      '<main><table><a href="/news">news</a><tr><td>x</td></tr></table></main>',
      '<main><a href="/news">news</a><table><tr><td>x</td></tr></table></main>',
    ],
  ];
  const opts = {
    ast: true,
    forms: true,
    implicitTbody: true,
    links: true,
    markdown: true,
    repairHtml: true,
    select: { bold: "b", forms: "form", links: "main > a", rows: "tbody > tr" },
    text: true,
    url,
  };
  for (const [source, repaired] of cases) {
    const expected = parseHtmlJsonSync(repaired, opts);
    expect(parseHtmlJsonSync(source, opts)).toBe(expected);
    expect(await read(parseHtmlJsonStream(split(source, true), opts))).toBe(
      expected
    );
  }
});

test("foreign CDATA leaves references and markup literal across byte boundaries", async () => {
  const html = "<svg><g><![CDATA[💌 <a>&amp;]]]></g></svg><p>end</p>";
  const ast = parseAstSync(html, { url });
  expect(ast.nodes[2].value).toBe("💌 <a>&amp;]");
  expect(await parseAst(split(html, true), { url })).toEqual(ast);
  const tokens = await new Response(streamHtmlTokens(split(html, true))).json();
  expect(tokens.map(({ raw }) => raw).join("")).toBe(html);
  expect(tokens.filter(({ type }) => type === "open").length).toBe(3);
});

test("audits retain nested elements and table text unless repairHtml is requested", async () => {
  const html =
    "💚<form><form></form></form><p><b>A</p>B</b><button><button></button></button><table>bad<tr><td>X</td></tr></table>";
  const opts = {
    ast: true,
    diagnostics: true,
    select: { buttons: "button button", forms: "form form" },
    url,
  };
  const source = parseHtmlJsonSync(html, opts);
  const audit = JSON.parse(source);
  expect(audit.ast).toEqual(parseAstSync(html, { url }));
  expect(audit.selected.buttons).toHaveLength(1);
  expect(audit.selected.forms).toHaveLength(1);
  const bytes = new TextEncoder().encode(html);
  expect(
    audit.diagnostics.map(({ code, startByte, endByte }) => [
      code,
      new TextDecoder().decode(bytes.slice(startByte, endByte)),
    ])
  ).toEqual([
    ["nested-form", "form"],
    ["misnested-formatting", "p"],
    ["nested-button", "button"],
    ["misplaced-table-content", "bad"],
  ]);
  expect(await read(parseHtmlJsonStream(split(html, true), opts))).toBe(source);
  const repair = { ...opts, repairHtml: true };
  const fixed = parseHtmlJsonSync(html, repair);
  const projected = JSON.parse(fixed);
  expect(projected.diagnostics).toEqual(audit.diagnostics);
  expect(projected.selected.buttons).toEqual([]);
  expect(projected.selected.forms).toEqual([]);
  expect(projected.ast).toEqual(await parseAst(split(html, true), repair));
  expect(await read(parseHtmlJsonStream(split(html, true), repair))).toBe(
    fixed
  );
});

test("block promotion changes selectors while preserving source diagnostics", async () => {
  const html = "💚<b class=x>lead<p>A</b>B";
  const opts = {
    ast: true,
    diagnostics: true,
    markdown: true,
    select: { original: "b > p", promoted: "p > b.x" },
    url,
  };
  const audit = JSON.parse(parseHtmlJsonSync(html, opts));
  expect(audit.selected.original).toHaveLength(1);
  expect(audit.selected.promoted).toHaveLength(0);
  const repair = { ...opts, repairHtml: true };
  const fixed = JSON.parse(
    await read(parseHtmlJsonStream(split(html, true), repair))
  );
  expect(fixed).toEqual(JSON.parse(parseHtmlJsonSync(html, repair)));
  expect(fixed.selected.original).toHaveLength(0);
  expect(fixed.selected.promoted).toHaveLength(1);
  expect(fixed.ast).toEqual(
    parseAstSync("💚<b class=x>lead</b><p><b class=x>A</b>B</p>", { url })
  );
  expect(fixed.diagnostics).toEqual(audit.diagnostics);
  const startByte = new TextEncoder().encode("💚<b class=x>lead<p>A</").length;
  expect(fixed.diagnostics).toEqual([
    { code: "misnested-formatting", endByte: startByte + 1, startByte },
  ]);
});

test("foreign integration points restore HTML text rules and return to CDATA", async () => {
  const html =
    "<svg><foreignObject><textarea><i>ü</i>&amp;</textarea><span/>Z</foreignObject><g><![CDATA[&amp;]]></g></svg><math><mi><mglyph/><span/>A</mi></math>";
  const opts = { repairHtml: true, url };
  const tree = await parseAst(split(html, true), opts);
  expect(tree).toEqual(parseAstSync(html, opts));
  expect(
    tree.nodes.filter(({ type }) => type === "text").map(({ value }) => value)
  ).toEqual(["<i>ü</i>&", "Z", "&amp;", "A"]);
  expect(
    tree.nodes.filter(({ tag }) => tag === "span").map(({ end }) => end)
  ).toEqual([6, 13]);
  expect(tree.nodes[10]).toEqual({ end: 11, tag: "mglyph", type: "element" });
  const tokens = await new Response(streamHtmlTokens(split(html, true))).json();
  expect(tokens.map(({ raw }) => raw).join("")).toBe(html);
});

test("repairHtml fragment handles div contents independently of document audit", async () => {
  const html =
    "<html><head><title>T</title></head><body><table><td>A</table></body></html>";
  const options = { repairHtml: "fragment", url };
  const expected = parseAstSync(
    "<title>T</title><table><tbody><tr><td>A</td></tr></tbody></table>",
    { url }
  );
  expect(parseAstSync(html, options)).toEqual(expected);
  expect(
    await parseAst(split(html, true), { ...options, encoding: "utf-8" })
  ).toEqual(expected);
  expect(parseAstSync(html, { repairHtml: true, url }).nodes[0].tag).toBe(
    "html"
  );
});
