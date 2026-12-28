import { parseHtmlSync } from "@citation-media/html-parser";
import { expect, test } from "vitest";

import { options } from "../../bench/options.mjs";
import { linearBytes } from "../../dist/bridge.js";

test("the Blood build handles buffer growth, Unicode offsets and dense tags", () => {
  const before = linearBytes();
  const dense = "<b>🦊</b>".repeat(12_000);
  const html = `<main>${dense}<a HREF="/one?a=1&amp;b=2" href="/two">über</a><img src=x alt=""></main>`;
  const first = parseHtmlSync(html, options);
  expect(first).toMatchObject({
    images: [{ alt: "", position: "below" }],
    links: [{ text: "über", url: "https://example.com/one?a=1&b=2" }],
    text: { content: `${"🦊".repeat(12_000)}über`, length: 24_004 },
  });
  expect(linearBytes()).toBeGreaterThan(before);
  expect(parseHtmlSync(html, options)).toEqual(first);
});

test("quoted delimiters, raw text, comments and implicit list ends", () => {
  const html = `<style> a { color: red } </style><!-- <img src=x> -->
    <ul><li>one<li><a href="/news" title="a > b">two &amp; three</a></ul>
    <script>if (a < b) log("<i> &amp;")</script><img src=one><img alt="" src=two>`;
  expect(parseHtmlSync(html, options)).toMatchObject({
    images: [{ alt: null }, { alt: "" }],
    inlineCode: { scripts: ['if (a < b) log("<i> &amp;")'] },
    links: [{ text: "two & three", url: "https://example.com/news" }],
    styles: { blocks: [{ css: " a { color: red } " }] },
    text: { content: "one two & three", length: 15 },
  });
});

test("the package retains the 0.9 runtime exports and URL semantics", async () => {
  const api = await import("@citation-media/html-parser");
  for (const name of [
    "cleanHtml",
    "colorDistance",
    "colorsIn",
    "parseColor",
    "toHex",
    "hiddenFromReaders",
    "hidesContent",
    "parseHtml",
    "parseHtmlSync",
    "readStructuredData",
    "readDeclarations",
    "readStyles",
    "absoluteUrl",
    "isResource",
    "linkKind",
    "siteOf",
    "specialProtocol",
  ]) {
    expect(api[name], name).toBeTypeOf("function");
  }
  expect(api.consentSelectors).toHaveLength(36);
  expect(api.maxBlockLength).toBe(524_288);
  const base = new URL("https://www.example.co.uk/a/");
  for (const [href, resolved, kind, resource, protocol] of [
    ["#team", "https://www.example.co.uk/a/#team", "anchor", false],
    [
      "../file.PDF?q=1",
      "https://www.example.co.uk/file.PDF?q=1",
      "internal",
      true,
    ],
    [
      "mailto:USER@example.org",
      "mailto:user@example.org",
      "special",
      false,
      "mailto:",
    ],
    ["//other.test/x", "https://other.test/x", "external", false],
  ]) {
    expect(api.absoluteUrl(href, base)).toBe(resolved);
    expect(api.linkKind(href, resolved, base)).toBe(kind);
    expect(api.isResource(resolved)).toBe(resource);
    expect(api.specialProtocol(href)).toBe(protocol);
  }
  expect(api.siteOf(base.hostname)).toBe("example.co.uk");
});

test("nested selectors, labels, hidden duplicates and structured data", () => {
  const html = `<html><head><title>Resources</title>
  <meta name="description" content="Tools">
  <base href="/docs/"></head><body>
  <nav hidden><a href="faq">FAQ</a></nav>
  <main><section class="block-list"><h2>Questions</h2>
  <a href="faq">Frequently asked</a><img src="diagram.png" alt="">
  <form action="find"><label for="q">Term</label><input id="q" name="term"><button>Go</button></form>
  </section></main>
  <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebPage"}]}</script></body></html>`;
  const config = {
    ...options,
    classPrefixes: ["block-"],
    select: { links: "a[href]", section: "main > section" },
  };
  expect(parseHtmlSync(html, config)).toMatchObject({
    classCounts: { "block-": 1 },
    forms: [
      {
        action: "https://example.com/docs/find",
        fields: [{ label: "Term", name: "term" }],
      },
    ],
    links: [
      {
        count: 2,
        hidden: false,
        text: "FAQ",
        url: "https://example.com/docs/faq",
      },
    ],
    selected: {
      links: [{ hidden: true }, { hidden: false }],
      section: [{ text: "Questions Frequently asked TermGo" }],
    },
    structuredData: {
      items: [{ "@context": "https://schema.org", "@type": "WebPage" }],
    },
  });
});

test("returns oversized results and releases the output between calls", () => {
  const html = '<a href="x">x</a>'.repeat(2) + "<img src=x>".repeat(3);
  const config = {
    images: true,
    links: true,
    url: `https://example.com/${"p".repeat(6000)}/`,
  };
  const url = `${config.url}x`;
  expect(parseHtmlSync(html, config)).toMatchObject({
    images: [{ alt: null, url }],
    links: [{ count: 2, text: "x", url }],
  });
  expect(parseHtmlSync("", { url: options.url })).toEqual({});
});

test("links keep WHATWG resolution, site boundaries and fragments", () => {
  const hrefs = [
    "/a+b/path.PDF?a=1&amp;b=2",
    "/icons/file.JPEG#large",
    "//cdn.other.org/asset.webp",
    "/\\other.org/path",
    "/a/../b",
    "/a/%2e%2e/c",
    "/Grüße/東京",
    "/foo\tbar?x=space here",
    "#section",
    "/#section",
    "https://sub.example.co.uk:9443/a",
    "https://example.net/a",
    "mailto:HELP@example.org",
  ];
  const links = hrefs.map((href) => `<a href="${href}">Go</a>`).join("");
  for (const url of [
    "https://example.co.uk/",
    "http://example.co.uk:8080/a",
    "https://user:test@example.co.uk/",
    "https://bücher.example/",
  ]) {
    for (const base of [
      "",
      '<head><base href="https://other.example:444/sub/"></head>',
    ]) {
      const config = { links: true, url };
      const { links: result } = parseHtmlSync(base + links, config);
      const origin = base ? "https://other.example:444/sub/" : url;
      const urls = hrefs.map(
        (href) =>
          new URL(href.replace("&amp;", "&").replace("HELP", "help"), origin)
            .href
      );
      expect(result.map((link) => link.url).toSorted()).toEqual(
        [...new Set(urls)].toSorted()
      );
      expect(result.reduce((sum, link) => sum + link.count, 0)).toBe(
        hrefs.length
      );
      expect(result.filter((link) => link.resource)).toHaveLength(3);
      expect(result.find((link) => link.url === urls[8]).kind).toBe(
        base ? "external" : "anchor"
      );
      expect(result.find((link) => link.url === urls[10]).kind).toBe(
        url.includes("example.co.uk") ? "internal" : "external"
      );
    }
  }
});

test("indexed attributes preserve duplicates, source order and missing values", () => {
  const attrs = Array.from({ length: 20 }, (_, i) => `data-${i}="${i}"`).join(
    " "
  );
  const html = `<script ${attrs} src="/file.js" defer></script><a ${attrs} href="/first" HREF="/second">Read</a><img ${attrs} src="/x" alt="">`;
  const config = {
    images: true,
    links: true,
    resources: true,
    select: { all: "a, img" },
    url: options.url,
  };
  const result = parseHtmlSync(html, config);
  const names = Array.from({ length: 20 }, (_, i) => `data-${i}`);
  expect(result.resources.scripts[0].attributes).toEqual([
    ...names,
    "src",
    "defer",
  ]);
  expect(Object.keys(result.selected.all[0].attributes)).toEqual([
    ...names,
    "href",
  ]);
  expect(result.selected.all[0].attributes.href).toBe("/first");
  expect(result.links[0].url).toBe("https://example.com/first");
  expect(result.images[0].alt).toBe("");
});

test("captured descendants and position hints stay scoped to each ancestor", () => {
  const html = `<main><section><h2>One <a href="/news">two <i>three</i></a> four</h2><p>  Five  \n six</p></section>
 <div class="card" id="carousel"><img src="first.jpg"></div>
 <div class="card" id="regular"><img src="second.jpg"></div>
 <div class="card" hidden><img src="third.jpg"></div></main>`;
  const config = { ...options, select: { all: "section, h2, a" } };
  const result = parseHtmlSync(html, config);
  expect(result.selected.all.map(({ text }) => text)).toEqual([
    "One two three four Five six",
    "One two three four",
    "two three",
  ]);
  expect(result.images.map(({ position }) => position)).toEqual([
    "unknown",
    "unknown",
    "hidden",
  ]);
});
