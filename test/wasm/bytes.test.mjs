import {
  cleanHtml,
  parseAst,
  parseAstJson,
  parseAstJsonSync,
  parseAstSync,
  parseHtml,
  parseHtmlJson,
  parseHtmlJsonStream,
  parseHtmlJsonSync,
  parseHtmlSync,
  streamHtmlPages,
  streamHtmlTokens,
  streamMarkdown,
  transformHtmlStream,
} from "@citation-media/html-parser";
import { expect, test } from "vitest";

const url = "https://example.org/";
const encode = (text) => new TextEncoder().encode(text);
const read = (stream) => new Response(stream).text();
const html = "<h1>10 €</h1><p>Café</p>";
const bytes = Uint8Array.of(
  42,
  ...encode("<h1>10 "),
  0x80,
  ...encode("</h1><p>Caf"),
  0xe9,
  ...encode("</p>"),
  42
).subarray(1, -1);
const options = { encoding: "windows-1252", url };

test("a byte view uses its own bounds and encoding in all buffered projections", async () => {
  const view = new Uint8Array(bytes);
  const fields = {
    ...options,
    ast: true,
    headings: true,
    sourceLocations: true,
    text: true,
  };
  const expected = parseHtmlSync(html, fields);
  expect(parseHtmlSync(bytes, fields)).toEqual(expected);
  expect(await parseHtml(bytes, fields)).toEqual(expected);
  expect(await parseHtmlJson(bytes, fields)).toBe(
    parseHtmlJsonSync(html, fields)
  );
  expect(parseHtmlJsonSync(bytes, fields)).toBe(
    parseHtmlJsonSync(html, fields)
  );
  const ast = parseAstSync(html, options);
  expect(parseAstSync(bytes, options)).toEqual(ast);
  expect(await parseAst(bytes, options)).toEqual(ast);
  expect(parseAstJsonSync(bytes, options)).toBe(
    parseAstJsonSync(html, options)
  );
  expect(await parseAstJson(bytes, options)).toBe(
    parseAstJsonSync(html, options)
  );
  expect(bytes).toEqual(view);
});

test("byte buffers preserve BOM precedence, meta sniffing and invalid UTF-8 replacement", async () => {
  const fields = { text: true, url };
  const bom = Uint8Array.of(0xff, 0xfe, 0x41, 0, 0x42, 0);
  expect(parseHtmlSync(bom, { ...options, text: true })).toEqual(
    parseHtmlSync("AB", fields)
  );
  const meta = Uint8Array.of(
    ...encode("<meta charset=windows-1252>"),
    ...bytes
  );
  expect(await parseHtml(meta, fields)).toEqual(parseHtmlSync(html, fields));
  const bad = Uint8Array.of(0x61, 0xff, 0x62, 0xc3);
  expect(await parseHtml(bad, fields)).toEqual(parseHtmlSync("a�b�", fields));
  expect(await parseHtml(new Uint8Array(), fields)).toEqual(
    parseHtmlSync("", fields)
  );
});

test("streaming a byte view uses the same decoder for each output", async () => {
  const fields = { ...options, text: true };
  const expected = parseHtmlJsonSync(html, fields);
  expect(await read(parseHtmlJsonStream(bytes, fields, { chunkSize: 1 }))).toBe(
    expected
  );
  expect(
    await read(
      streamHtmlPages([
        { input: bytes, options: fields },
        { input: html, options: fields },
      ])
    )
  ).toBe(`[${expected},${expected}]`);
  expect(await read(streamMarkdown(bytes, options))).toBe(
    await read(streamMarkdown(html, options))
  );
  expect(await read(streamHtmlTokens(bytes, options))).toBe(
    await read(streamHtmlTokens(html))
  );
  const rules = [{ selector: "h1", unwrap: true }];
  expect(
    await read(
      transformHtmlStream(bytes, { encoding: options.encoding, rules })
    )
  ).toBe("10 €<p>Café</p>");
  expect(await read(streamHtmlTokens(new Uint8Array()))).toBe("[]");
});

test("UTF-8 split across the input window is decoded once in large byte buffers", async () => {
  const text = `${"a".repeat(65_532)}🔎€`;
  const input = `<p>${text}</p>`;
  const source = encode(input);
  const fields = { text: true, url };
  const expected = parseHtmlJsonSync(input, fields);
  expect(parseHtmlJsonSync(source, fields)).toBe(expected);
  expect(await read(parseHtmlJsonStream(source, fields))).toBe(expected);
  expect(await read(streamMarkdown(source, { url }))).toBe(text);
});

test("byte views also work with the visibility callback and cleaning", async () => {
  const fields = { ...options, hidden: (tag) => tag === "p", text: true };
  expect(await read(parseHtmlJsonStream(bytes, fields))).toBe(
    parseHtmlJsonSync(html, fields)
  );
  const input = `${html}<script>x</script>`;
  const clean = { remove: { scripts: true }, url };
  expect(await cleanHtml(encode(input), clean)).toBe(
    await cleanHtml(input, clean)
  );
  expect(await cleanHtml(bytes, options)).toBe(await cleanHtml(html, { url }));
});
