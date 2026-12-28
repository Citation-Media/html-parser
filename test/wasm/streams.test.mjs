import {
  astToMarkdown,
  extractFromAst,
  parseAstJson,
  parseAstJsonSync,
  parseAstSync,
  parseHtmlJsonStream,
  parseHtmlJsonSync,
  parseHtmlSync,
  streamHtmlPages,
  streamHtmlTokens,
} from "@citation-media/html-parser";
import { expect, test } from "vitest";

const url = "https://example.org/";
const options = { links: true, text: true, url };
const input = '<a href="/news">💚 Grüße \n &amp; "news"</a>';
const page = { input, options };
const read = (stream) => new Response(stream).text();

test("JSON bytes preserve UTF-8, tiny objects, sentinels and response inputs", async () => {
  const expected = parseHtmlJsonSync(input, options);
  const bytes = parseHtmlJsonStream(new Response(input), options, {
    chunkSize: 1,
  });
  expect(await read(bytes)).toBe(expected);
  expect(await read(parseHtmlJsonStream("", { url }))).toBe("{}");
  await expect(
    read(parseHtmlJsonStream(input, { select: { bad: "a:not(div a)" }, url }))
  ).rejects.toThrow();
  expect(() => parseHtmlJsonStream(input, options, { chunkSize: 0 })).toThrow(
    RangeError
  );
});

test("bytes survive interleaved calls and retain no shared memory views", async () => {
  const html = input.repeat(2500);
  const opts = { ...options, ast: true };
  const expected = parseHtmlJsonSync(html, opts);
  const reader = parseHtmlJsonStream(html, opts, {
    chunkSize: 4096,
  }).getReader();
  const first = await reader.read();
  expect(first.value.length).toBe(4096);
  expect(await read(parseHtmlJsonStream(input, options))).toBe(
    parseHtmlJsonSync(input, options)
  );
  const chunks = [first.value];
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- Deliberately slow reader.
    const { value, done } = await reader.read();
    if (done) {
      break;
    }
    expect(value.length).toBeLessThanOrEqual(4096);
    chunks.push(value);
  }
  expect(await new Blob(chunks).text()).toBe(expected);
});

test("page arrays and NDJSON are lazy, close their source and propagate errors", async () => {
  const json = parseHtmlJsonSync(input, options);
  const pages = [page, page];
  expect(await read(streamHtmlPages([]))).toBe("[]");
  expect(await read(streamHtmlPages([], { format: "ndjson" }))).toBe("");
  expect(await read(streamHtmlPages(pages))).toBe(`[${json},${json}]`);
  expect(await read(streamHtmlPages(pages, { format: "ndjson" }))).toBe(
    `${json}\n${json}\n`
  );
  let consumed = 0;
  let closed = false;
  const crawl = async function* crawl() {
    try {
      consumed += 1;
      yield page;
      consumed += 1;
      yield page;
    } finally {
      closed = true;
    }
  };
  const reader = streamHtmlPages(crawl(), { chunkSize: 3 }).getReader();
  expect(consumed).toBe(0);
  await reader.read();
  await reader.read();
  expect(consumed).toBe(1);
  await reader.cancel();
  expect(closed).toBe(true);
  expect(consumed).toBe(1);
  await expect(
    read(streamHtmlPages([page, { input, options: { url: "broken" } }]))
  ).rejects.toThrow();
});

test("bare AST JSON is directly reusable and markup flags ignore text and comments", async () => {
  const fake =
    '<!-- <i itemscope> --><script>"<i typeof>"</script><div data-a="> vocab"></div>';
  const html = `${fake}<p ITEMTYPE="t">Hello</p><span vocab="v"></span>`;
  const stored = parseAstJsonSync(html, { url });
  expect(JSON.parse(stored)).toEqual(parseAstSync(html, { url }));
  expect(await parseAstJson(new Response(html), { url })).toBe(stored);
  expect(astToMarkdown(stored)).toBe("Hello");
  expect(extractFromAst(stored, { markup: true }).markup).toEqual({
    microdata: true,
    rdfa: true,
  });
  expect(parseHtmlSync(fake, { markup: true, url }).markup).toEqual({
    microdata: false,
    rdfa: false,
  });
});

test("visibility policies, matched counts and capture budgets are independent", () => {
  const html =
    '<template><a href="/x">T</a></template><aside hidden><a href="/y">Y</a></aside>';
  const opts = {
    hidden: "template",
    links: true,
    select: { all: "a", none: "a.missing", readers: "a" },
    selectorHidden: { readers: "default" },
    selectorStats: true,
    url,
  };
  const result = parseHtmlSync(html, opts);
  expect(result.selected.all.map((x) => [x.hidden, x.text])).toEqual([
    [true, ""],
    [false, "Y"],
  ]);
  expect(result.selected.readers.map((x) => x.hidden)).toEqual([true, true]);
  expect(result.links.map((x) => x.hidden)).toEqual([true, false]);
  expect(result.selectorStats.none).toEqual({ matched: 0, truncated: false });
  expect(extractFromAst(parseAstSync(html, { url }), opts)).toEqual(result);
  const counted = parseHtmlSync(html, { ...opts, selectLimit: 0 });
  expect(counted.selected.readers).toEqual([]);
  expect(counted.selectorStats.all).toEqual({ matched: 2, truncated: true });
  const large = parseHtmlSync("<a>1</a>".repeat(201), {
    ...opts,
    context: "main",
    select: { exact: "a:not(.x)", some: "a:not(.a,.b)" },
  });
  expect(large.selected.some).toHaveLength(200);
  expect(large.selectorStats.some).toEqual({ matched: 201, truncated: true });
  expect(
    parseHtmlSync("<a/>".repeat(200), opts).selectorStats.all.truncated
  ).toBe(false);
  expect(() =>
    parseHtmlSync("", { select: { bad: "a:not(:hover)" }, url })
  ).toThrow(SyntaxError);
});

test("selection excludes raw text even when other collectors need it", () => {
  const html =
    "<head><title>News</title><style>x</style></head><script>1</script><noscript>2</noscript>";
  const result = parseHtmlSync(html, {
    head: true,
    inlineCode: true,
    meta: true,
    select: { raw: "title,script,style,noscript" },
    url,
  });
  expect(result.selected.raw.map((x) => x.text)).toEqual(["", "", "", ""]);
  expect(result.meta.title).toBe("News");
});

test("token JSON preserves offsets and raw text through batch boundaries", async () => {
  const script = 'a < b && "<p>🦊\n\\\u0000"'.repeat(8500);
  const html = `<!--x--><SCRIPT>${script}</sCript><br/>🦊<i`;
  const tokens = JSON.parse(await read(streamHtmlTokens(html)));
  expect(tokens.map((token) => token.type)).toEqual([
    "declaration",
    "open",
    "text",
    "close",
    "empty",
    "text",
    "incomplete",
  ]);
  expect(tokens.map((token) => token.raw).join("")).toBe(html);
  const bytes = new TextEncoder().encode(html);
  for (const token of tokens) {
    expect(new TextDecoder().decode(bytes.slice(token.start, token.end))).toBe(
      token.raw
    );
  }
  expect(await read(streamHtmlTokens(""))).toBe("[]");
  const reader = streamHtmlTokens("<p>hi</p>".repeat(100_000)).getReader();
  const { value } = await reader.read();
  expect(value.length).toBeLessThan(90_000);
  await reader.cancel();
});

test("cancelling a pending page releases the input reader", async () => {
  let reason;
  const { promise: pulled, resolve: started } = Promise.withResolvers();
  const body = new ReadableStream(
    {
      cancel(value) {
        reason = value;
      },
      pull() {
        started();
      },
    },
    { highWaterMark: 0 }
  );
  const reader = parseHtmlJsonStream(body, options).getReader();
  const reading = reader.read();
  await pulled;
  await reader.cancel("end");
  const completed = await reading;
  expect(completed.done).toBe(true);
  expect(body.locked).toBe(false);
  expect(reason).toBe("end");
});

test("byte readers can bring a buffer and observe EOF", async () => {
  const reader = parseHtmlJsonStream(input, options).getReader({
    mode: "byob",
  });
  const bytes = [];
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- BYOB reads are sequential.
    const { value, done } = await reader.read(new Uint8Array(32));
    if (done) {
      break;
    }
    bytes.push(...value);
  }
  expect(new TextDecoder().decode(new Uint8Array(bytes))).toBe(
    parseHtmlJsonSync(input, options)
  );
});

test("visible text length ignores a leading BOM and preserves internal NBSP", () => {
  const html = "\uFEFF<!doctype html><main>\u00A0A\u00A0B</main>";
  expect(parseHtmlSync(html, options).text).toEqual({
    content: "A\u00A0B",
    length: 3,
  });
  expect(
    extractFromAst(parseAstSync(html, { url }), { text: { maxLength: 0 } }).text
  ).toEqual({ content: "", length: 3 });
});

test("string input preserves surrogate pairs at successive Wasm buffer edges", async () => {
  const html = `${"a".repeat(65_503)}💌${"b".repeat(65_531)}💚\n&copy; "quoted" \\ end`;
  for (const text of [true, { maxLength: 65_506 }]) {
    const opts = { ast: true, text, url };
    const expected = parseHtmlJsonSync(html, opts);
    // oxlint-disable-next-line no-await-in-loop -- Check one isolated parser at a time.
    expect(await read(parseHtmlJsonStream(html, opts))).toBe(expected);
    expect(JSON.parse(expected).ast.nodes[0].value).toBe(
      html.replace("&copy;", "©")
    );
  }
});

test.each(["main", "article"])(
  "stream decoding survives selecting or dropping the fallback for %s",
  async (context) => {
    const html = '<p>avant</p><main><a href="/news">Café €</a></main>';
    const config = { ...options, context, encoding: "windows-1252" };
    const source = new ReadableStream({
      start(controller) {
        for (const char of html) {
          controller.enqueue(
            Uint8Array.of(char === "€" ? 128 : char.codePointAt(0))
          );
        }
        controller.close();
      },
    });
    const text = await read(parseHtmlJsonStream(source, config));
    expect(text).toBe(parseHtmlJsonSync(html, config));
    expect(JSON.parse(text).links[0].text).toBe("Café €");
  }
);
