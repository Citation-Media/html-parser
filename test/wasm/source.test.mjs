import {
  extractFromAst,
  parseHtmlJsonStream,
  parseHtmlJsonSync,
} from "@citation-media/html-parser";
import { expect, test } from "vitest";

const url = "https://example.org/";
const source = (html) =>
  new ReadableStream({
    start(controller) {
      for (const byte of new TextEncoder().encode(html)) {
        controller.enqueue(Uint8Array.of(byte));
      }
      controller.close();
    },
  });

test("detailed diagnostics and raw attribute locations use decoded UTF-8 bytes", async () => {
  const html =
    "☀\r\nÄ <IMG data-x='🎉>' disabled x='' SRC=/a src=/b>\r<p id='a'>hey</p>\n💬<i id=a><a";
  const config = {
    ast: true,
    diagnostics: "detailed",
    select: { pictures: "img" },
    sourceLocations: true,
    url,
  };
  const json = parseHtmlJsonSync(html, config);
  expect(
    await new Response(
      parseHtmlJsonStream(source(html), { ...config, encoding: "utf-8" })
    ).text()
  ).toBe(json);
  const bytes = new TextEncoder().encode(html);
  const read = ({ startByte, endByte }) =>
    new TextDecoder().decode(bytes.slice(startByte, endByte));
  const result = JSON.parse(json);
  const { ast, diagnostics, sourceLocations, selected } = result;
  expect(diagnostics.map((d) => [d.code, read(d)])).toEqual([
    ["duplicate-attribute", "src"],
    ["missing-alt", "IMG"],
    ["duplicate-id", "a"],
    ["incomplete-tag", "<a"],
    ["unclosed-tag", "i"],
  ]);
  expect(diagnostics[1]).toMatchObject({ columnByte: 5, line: 2 });
  expect(diagnostics.at(-1)).toMatchObject({ columnByte: 6, line: 4 });
  const image = sourceLocations[selected.pictures[0].sourceIndex];
  expect(read(image)).toBe("<IMG data-x='🎉>' disabled x='' SRC=/a src=/b>");
  expect(image).toMatchObject({
    astIndex: 1,
    columnByte: 4,
    line: 2,
    tag: "img",
  });
  expect(ast.nodes[image.astIndex].tag).toBe("img");
  expect(image.attributes.map(read)).toEqual([
    "data-x",
    "disabled",
    "x",
    "SRC",
    "src",
  ]);
  expect(
    image.attributes.map((a) =>
      a.valueStartByte === undefined
        ? null
        : read({ endByte: a.valueEndByte, startByte: a.valueStartByte })
    )
  ).toEqual(["🎉>", null, "", "/a", "/b"]);
  expect(() => extractFromAst(ast, { sourceLocations: true })).toThrow(
    TypeError
  );
});

test("source index remains in source order after foster parenting and ignored starts", async () => {
  const html =
    "<table><div id=f>Before</div><tr><td>Cell</table><form><form></form>";
  const opts = {
    ast: true,
    diagnostics: "detailed",
    implicitTbody: true,
    repairHtml: true,
    sourceLocations: true,
    url,
  };
  const json = parseHtmlJsonSync(html, opts);
  expect(
    await new Response(
      parseHtmlJsonStream(source(html), { ...opts, encoding: "utf-8" })
    ).text()
  ).toBe(json);
  const { sourceLocations: locations, ast, diagnostics } = JSON.parse(json);
  expect(locations.map((t) => t.tag)).toEqual([
    "table",
    "div",
    "tr",
    "td",
    "form",
    "form",
  ]);
  expect(locations[1].astIndex).toBeLessThan(locations[0].astIndex);
  expect(locations.at(-1).astIndex).toBeUndefined();
  expect(
    locations.every(
      (t) => t.astIndex === undefined || ast.nodes[t.astIndex].tag === t.tag
    )
  ).toBe(true);
  expect(diagnostics).toContainEqual(
    expect.objectContaining({
      code: "nested-form",
      columnByte: html.lastIndexOf("<form>") + 2,
      line: 1,
    })
  );
});

test("root siblings use the same positions across all projections and byte splits", async () => {
  const html = "<br> text <p>A</p><!-- gap --><p>B</p>";
  const opts = {
    encoding: "utf-8",
    markdown: { include: "p:nth-child(3)" },
    select: {
      first: "p:first-child",
      second: "p:nth-of-type(2)",
      third: "p:nth-child(3)",
    },
    sourceLocations: true,
    url,
  };
  const expected = parseHtmlJsonSync(html, opts);
  const { markdown, selected } = JSON.parse(expected);
  expect(markdown).toBe("B");
  expect(selected.first).toEqual([]);
  expect(selected.second).toMatchObject([{ sourceIndex: 2, text: "B" }]);
  expect(selected.third).toEqual(selected.second);
  expect(
    await new Response(parseHtmlJsonStream(source(html), opts)).text()
  ).toBe(expected);
});
