import {
  astToMarkdown,
  parseAstSync,
  parseHtmlJsonSync,
  parseHtmlJsonStream,
  parseHtmlSync,
} from "@citation-media/html-parser";
import { expect, test } from "vitest";

const url = "https://example.org/";
const content = { contentOnly: true };
const body = { ...content, excludeLayout: true };

test("content Markdown keeps link text and leaves other projections intact", () => {
  const html =
    '<h1>Title</h1><p>Read <a href="/news">the <strong>news</strong></a><img src="/ad" alt="Ad"> to&shy;day.</p><p hidden><a href="/draft">Draft</a></p>';
  const config = { hidden: true, images: true, links: true, text: true, url };
  const { markdown, ...rest } = parseHtmlSync(html, {
    ...config,
    markdown: content,
  });
  expect(markdown).toBe("# Title\n\nRead the **news** today.");
  expect(rest).toEqual(parseHtmlSync(html, config));
  expect(rest.links).toHaveLength(2);
  expect(rest.images).toHaveLength(1);
  const ordinary = parseHtmlSync(html, { markdown: true, url }).markdown;
  expect(ordinary).toContain("](https://example.org/news)");
  expect(ordinary).toContain("![Ad](https://example.org/ad)");
});

test("exclusions inherit through descendants and restore on close", () => {
  const html = [
    '<div id="BorlabsCookieBox"><strong>Consent</strong></div>',
    '<div class="x rcb-content-blocker y">Blocked</div>',
    '<div role="dialog"><pre>Modal</pre></div>',
    '<div aria-modal="true">Dialog</div>',
    "<iframe>Fallback</iframe><video>Player</video><map>Map</map>",
    "<template>Template</template><noscript>Script</noscript>",
    "<p hidden>Hidden</p><p hidden=UNTIL-FOUND>Searchable</p>",
    '<div style="opacity:1; DISPLAY : None!important"><p>Invisible</p></div>',
    '<p style="Visibility: hidden;">Collapsed</p>',
    '<p style="--display:none; visibility:hiddenish">Visible</p>',
  ].join("");
  const tree = parseAstSync(html, { url });
  expect(astToMarkdown(tree, content)).toBe("Searchable\n\nVisible");
  expect(astToMarkdown(tree, { ...content, keepHidden: true })).toBe(
    "Hidden\n\nSearchable\n\nInvisible\n\nCollapsed\n\nVisible"
  );
  expect(parseHtmlSync(html, { markdown: content, url }).markdown).toBe(
    astToMarkdown(JSON.stringify(tree), content)
  );
});

test("exclude page layout while retaining headers inside articles and main", () => {
  const html = [
    "<header>Header</header><aside>Sidebar</aside>",
    '<div class="other SITE-footer">Contact</div>',
    '<div data-elementor-type="header">Banner</div>',
    '<div id="Masthead">Logo</div><div role="search">Search</div>',
    "<article><header>Byline</header></article>",
    '<main><header>Lead</header><nav>Menu</nav><span class="sr-only">Skip</span>',
    "<select><option>Option</option></select><p>Article</p></main>",
    "<footer>Footer</footer>",
  ].join("");
  const tree = parseAstSync(html, { url });
  expect(astToMarkdown(tree, content)).toContain("Header");
  expect(astToMarkdown(tree, content)).toContain("Footer");
  expect(astToMarkdown(tree, body)).toBe("Byline\n\nLead\n\nArticle");
  expect(astToMarkdown(tree, { ...body, mainOnly: true })).toBe(
    "Lead\n\nArticle"
  );
});

test("tidy before applying the UTF-16 cap without splitting a scalar", () => {
  const html = "<p>A&shy;B<br><br><br><br>🦊 tail</p>";
  const tree = parseAstSync(html, { url });
  expect(astToMarkdown(tree, content)).toBe("AB\n\n🦊 tail");
  expect(astToMarkdown(tree, { ...content, maxLength: 5 })).toBe("AB\n\n");
  const json = parseHtmlJsonSync(html, {
    markdown: { ...content, maxLength: 6 },
    url,
  });
  expect(JSON.parse(json).markdown).toBe("AB\n\n🦊");
});

test("content tables keep cell boundaries, escaped pipes and captions", () => {
  const html = [
    "<table><caption>Rates</caption><thead><tr><th></th> <th>Price</th></tr></thead>",
    "<tbody><tr><th>Plan | A</th><td><p>€20<br>monthly</p></td></tr>",
    "<tr hidden><td>Draft</td><td>€30</td></tr></tbody></table>",
    "<table><tr><td>Last row</td></tr></table>",
  ].join("");
  const expected =
    "Rates\n\n|  | Price |\n| --- | --- |\n| Plan \\| A | €20<br>monthly |\n\n| Last row |\n| --- |";
  expect(parseHtmlSync(html, { markdown: content, url }).markdown).toBe(
    expected
  );
  expect(astToMarkdown(parseAstSync(html, { url }), content)).toBe(expected);
});

test("separate adjacent links without splitting labels and buttons into paragraphs", () => {
  const html = [
    '<a href="/a">One</a><a href="/b"><strong>Two</strong></a>.',
    "<p>Form</p><form><label>Email<input></label><button>Send</button></form>",
    "<form><button>Cancel</button></form>",
  ].join("");
  expect(parseHtmlSync(html, { markdown: content, url }).markdown).toBe(
    "One **Two**.\n\nForm\n\nEmailSendCancel"
  );
});

test("suggestions are not body text", () => {
  const html =
    '<p>Choose</p><datalist><option value="A">Alpha</option></datalist>';
  expect(parseHtmlSync(html, { markdown: content, url }).markdown).toBe(
    "Choose"
  );
});

test("content preserves disclosure and address elements with escaped inline text", () => {
  const html = [
    '<details open><summary data-score="1">Where?</summary>',
    '<a href="#location" title="Link">Find &amp; visit</a></details>',
    '<address id="location">Market &amp; Square<br>North</address>',
  ].join("");
  const expected =
    '<details>\n\n<summary>Where?</summary>\n\n<a href="#location">Find &amp; visit</a></details>\n\n<address>Market &amp; Square<br>North</address>';
  const tree = parseAstSync(html, { url });
  expect(parseHtmlSync(html, { markdown: content, url }).markdown).toBe(
    expected
  );
  expect(astToMarkdown(JSON.stringify(tree), content)).toBe(expected);
});

test("content uses accessible link labels and omits empty icon emphasis", () => {
  const html =
    '<a href="/find" aria-label="Search"><svg></svg></a><a href="/home" title="Start">Home</a><i class="icon"></i><strong> </strong>';
  expect(astToMarkdown(parseAstSync(html, { url }), content)).toBe(
    "Search Home"
  );
});

test("content preserves links with bracketed labels and escapes text once", () => {
  const html =
    '<a href="/see">[notes]</a><p>A &lt; B &lt;em&gt; R&amp;D; &amp;amp; &amp;#42;</p>';
  const expected =
    "[\\[notes\\]](https://example.org/see)\n\nA < B \\<em> R&D; \\&amp; \\&#42;";
  expect(parseHtmlSync(html, { markdown: content, url }).markdown).toBe(
    expected
  );
  expect(astToMarkdown(parseAstSync(html, { url }), content)).toBe(expected);
});

test("content code fences capture language once and keep code literal", () => {
  const html =
    '<pre><code class="highlight language-js">if (a &lt; b) run()</code></pre><pre>x</pre>';
  const expected = "```js\nif (a < b) run()\n```\n\n```\nx\n```";
  expect(parseHtmlSync(html, { markdown: content, url }).markdown).toBe(
    expected
  );
});

test("content keeps empty cells and expands bounded column spans", () => {
  const html =
    '<table><tr><th colspan="2">Price</th></tr><tr><td>Basic</td><td></td></tr></table>';
  const expected = "| Price | |\n| --- | --- |\n| Basic | |";
  expect(astToMarkdown(parseAstSync(html, { url }), content)).toBe(expected);
});

test("CSS filters are shared by HTML, stored AST and incremental Markdown only", async () => {
  const html = [
    "Outside<nav><a href='/n'>Menu</a></nav>",
    "<main><article>Intro</article><article><h2>News</h2>",
    "<aside class='ad'>Ad<strong>Nested</strong></aside>",
    "<p>Read <a href='story'>more</a></p></article></main>",
    "<footer>End</footer>",
  ].join("");
  const markdown = {
    exclude: "aside.ad, .promo",
    include: "main > article:nth-of-type(2), aside strong",
    origin: new URL("https://cdn.example.org/path/"),
  };
  const options = {
    ast: true,
    links: true,
    select: { ad: ".ad" },
    selectorStats: true,
    text: true,
    url,
  };
  const { markdown: rendered, ...other } = parseHtmlSync(html, {
    ...options,
    markdown,
  });
  expect(rendered).toBe(
    "## News\n\nRead [more](https://cdn.example.org/path/story)"
  );
  expect(other).toEqual(parseHtmlSync(html, options));
  expect(astToMarkdown(JSON.stringify(other.ast), markdown)).toBe(rendered);
  expect(astToMarkdown(other.ast, { include: ".absent" })).toBe("");
  const input = new ReadableStream({
    start(controller) {
      for (const char of html) {
        controller.enqueue(char);
      }
      controller.close();
    },
  });
  const result = await new Response(
    parseHtmlJsonStream(input, { ...options, markdown }, { chunkSize: 3 })
  ).json();
  expect(result.markdown).toBe(rendered);
  expect(result.selected).toEqual(other.selected);
});

test("Markdown scope intersects main, respects exclusions and keeps context independent", () => {
  const html =
    "<article>Outside</article><main><article><p>Yes</p><p hidden>Hidden</p><p>No</p></article></main>";
  const markdown = {
    contentOnly: true,
    exclude: "p:nth-of-type(3)",
    include: "article",
    mainOnly: true,
  };
  const result = parseHtmlSync(html, {
    context: ".missing",
    markdown,
    text: true,
    url,
  });
  expect(result.markdown).toBe("Yes");
  expect(result.text.content).toContain("Outside");
  expect(
    astToMarkdown(parseAstSync(html, { url }), {
      ...markdown,
      keepHidden: true,
    })
  ).toBe("Yes\n\nHidden");
});

test("rejects unknown or malformed Markdown options across output modes", async () => {
  const ast = parseAstSync("<p>Test</p>", { url });
  for (const markdown of [
    { plugins: [] },
    { include: [] },
    { exclude: " " },
    { contentOnly: "yes" },
    { mainOnly: 1 },
    { origin: 1 },
    { keepHidden: false },
    { excludeLayout: false },
    null,
    [],
  ]) {
    expect(() => astToMarkdown(ast, markdown)).toThrow(TypeError);
    expect(() => parseHtmlJsonSync("", { markdown, url })).toThrow(TypeError);
  }
  for (const maxLength of [-1, 0.1, Number.NaN, Number.POSITIVE_INFINITY]) {
    expect(() => astToMarkdown(ast, { contentOnly: true, maxLength })).toThrow(
      RangeError
    );
  }
  const bad = { markdown: { include: "main:hover" }, url };
  expect(() => parseHtmlSync("", bad)).toThrow(SyntaxError);
  await expect(
    new Response(parseHtmlJsonStream("<p>Hello", bad)).text()
  ).rejects.toThrow("Unsupported selector");
  await expect(
    new Response(
      parseHtmlJsonStream("", { markdown: { plugins: [] }, url })
    ).text()
  ).rejects.toThrow("Unsupported Markdown option");
});

test("hydration and text lengths count UTF-16 units at every SIMD alignment", async () => {
  const part = "ä☀🦊𐀀";
  const blocks = Array.from({ length: 32 }, (_, i) =>
    JSON.stringify({ value: "x".repeat(i) + part.repeat(43) })
  );
  const scripts = blocks
    .map(
      (payload) =>
        `<script id="__NEXT_DATA__" type="application/json">${payload}</script>`
    )
    .join("");
  const text = part.repeat(4100);
  const html = `<main><p>${text}</p>${scripts}</main>`;
  const options = { hydration: true, text: { maxLength: 3 }, url };
  const expected = parseHtmlSync(html, options);
  expect(expected.hydration.payloadBytes).toBe(blocks.join("").length);
  expect(expected.text.length).toBe(text.length);
  expect(expected.text.content).toBe("ä☀");
  const input = new ReadableStream({
    start(controller) {
      const bytes = new TextEncoder().encode(html);
      for (let i = 0; i < bytes.length; i += 257) {
        controller.enqueue(bytes.subarray(i, i + 257));
      }
      controller.close();
    },
  });
  const result = await new Response(
    parseHtmlJsonStream(input, { ...options, encoding: "utf-8" })
  ).json();
  expect(result).toEqual(expected);
});

test.each([
  [3, "Caf"],
  [4, "Caf"],
  [5, "Cafe\u0301"],
  [13, "Cafe\u0301 "],
  [14, "Cafe\u0301 👩‍👩‍👧"],
  [17, "Cafe\u0301 👩‍👩‍👧"],
  [18, "Cafe\u0301 👩‍👩‍👧🇩🇪"],
])(
  "a cap of %i keeps visible characters whole",
  async (maxLength, expected) => {
    const html = "<p>Cafe\u0301 <span>👩‍👩‍👧</span>🇩🇪🇫🇷</p>";
    const text = { text: { maxLength }, url };
    const markdown = { markdown: { contentOnly: true, maxLength }, url };
    expect(parseHtmlSync(html, text).text).toEqual({
      content: expected.trimEnd(),
      length: 22,
    });
    expect(parseHtmlSync(html, markdown).markdown).toBe(expected);
    const streamed = (options) => {
      const source = new ReadableStream({
        start(controller) {
          for (const byte of new TextEncoder().encode(html)) {
            controller.enqueue(new Uint8Array([byte]));
          }
          controller.close();
        },
      });
      return new Response(parseHtmlJsonStream(source, options)).json();
    };
    expect(await Promise.all([text, markdown].map(streamed))).toEqual(
      [text, markdown].map((options) => parseHtmlSync(html, options))
    );
  }
);
