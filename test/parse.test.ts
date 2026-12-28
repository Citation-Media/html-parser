import { parseHtml } from "@citation-media/html-parser";
import { describe, expect, test } from "vitest";

const url = "https://example.com/";

const sample = `
  <html lang="de">
    <head>
      <title>Beispiel &amp; Co.</title>
      <meta name="description" content="Wir bauen Websites.">
      <link rel="canonical" href="/start">
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">
      <script src="/app.js"></script>
      <script type="text/plain" data-cookieconsent="marketing" src="https://www.googletagmanager.com/gtm.js"></script>
    </head>
    <body>
      <a href="https://example.com">Example</a>
      <a href="/relative-link">Relative Link</a>
      <a>Invalid Link</a>
      <img src="https://example.com/image.png" alt="Example Image" />
      <img src="/relative-image.png" alt="Relative Image" />
      <img alt="Invalid Image" />
      <a href="https://example.com">Example</a>
      <img src="https://example.com/image.png" alt="Example Image" />
      <a href="https://example-image.com"><img src="https://example.com/image1.png" alt="Example Image" /></a>
      <iframe src="https://www.youtube.com/embed/x"></iframe>
    </body>
  </html>`;

describe("ids", () => {
  test("lists every id and each link's name once, in page order, regardless of context", async () => {
    const { ids } = await parseHtml(
      `<header id="top"><a name="start"></a></header>
      <main><h2 id="team">Team</h2><p id="team">Again</p>
      <a href="#team" name="">Team</a><div name="not-a-target"></div></main>`,
      { context: "main", ids: true, url }
    );
    expect(ids).toEqual(["top", "start", "team"]);
  });

  test("leaves ids out unless asked", async () => {
    const { ids } = await parseHtml('<p id="a"></p>', { url });
    expect(ids).toBeUndefined();
  });
});

describe("links", () => {
  test("deduplicates, counts, resolves, and sorts by count", async () => {
    const { links } = await parseHtml(sample, { links: true, url });
    expect(
      links?.map(({ count, text, url: href }) => ({ count, href, text }))
    ).toEqual([
      { count: 2, href: "https://example.com/", text: "Example" },
      {
        count: 1,
        href: "https://example.com/relative-link",
        text: "Relative Link",
      },
      { count: 1, href: "https://example-image.com/", text: "" },
    ]);
  });

  test("classifies links and filters by kind and downloads", async () => {
    const html = `
      <a href="/about">About</a>
      <a href="https://shop.example.com/">Shop</a>
      <a href="https://other.org/">Other</a>
      <a href="/files/price-list.PDF">Prices</a>
      <a href="#top">Top</a>
      <a href="mail:Team@Example.com">Mail</a>
      <a href="MAILTO:TEAM@EXAMPLE.COM">Mail again</a>
      <a href="tel:+49211123">Call</a>`;
    const { links } = await parseHtml(html, { links: true, url });
    const kinds = Object.fromEntries(
      links?.map(({ kind, url: href }) => [href, kind]) ?? []
    );
    expect(kinds).toMatchObject({
      "https://example.com/about": "internal",
      "https://example.com/files/price-list.PDF": "internal",
      "https://other.org/": "external",
      "https://shop.example.com/": "internal",
      "mailto:team@example.com": "special",
      "tel:+49211123": "special",
    });
    expect(
      links?.find(({ url: href }) => href.startsWith("mailto:"))?.count
    ).toBe(2);
    expect(links?.find(({ url: href }) => href.endsWith("#top"))?.kind).toBe(
      "anchor"
    );

    const external = await parseHtml(html, {
      links: { kinds: ["external"] },
      url,
    });
    expect(external.links?.map(({ url: href }) => href)).toEqual([
      "https://other.org/",
    ]);
    const pages = await parseHtml(html, {
      links: { kinds: ["internal"], resources: false },
      url,
    });
    expect(pages.links?.map(({ url: href }) => href)).not.toContain(
      "https://example.com/files/price-list.PDF"
    );
  });

  test("lowercases a mail link's addresses, not its subject", async () => {
    const { links } = await parseHtml(
      '<a href="mailto:Team@Example.com?subject=Anfrage Website&body=Hallo?">Mail</a>',
      { links: true, url }
    );
    expect(links?.[0]?.url).toBe(
      "mailto:team@example.com?subject=Anfrage Website&body=Hallo?"
    );
  });

  test("keeps the case of paths, which servers treat as case-sensitive", async () => {
    const { links } = await parseHtml(
      '<a href="/Downloads/Flyer.pdf">Flyer</a>',
      {
        links: true,
        url: "https://Example.com/",
      }
    );
    expect(links?.[0]?.url).toBe("https://example.com/Downloads/Flyer.pdf");
    expect(links?.[0]?.resource).toBe(true);
  });

  test("skips Cloudflare's e-mail obfuscation links and keeps labels and targets", async () => {
    const { links } = await parseHtml(
      '<a href="/cdn-cgi/l/email-protection#abc">[email&#160;protected]</a><a href="https://x.org" target="_blank" rel="noopener" aria-label="X öffnen"><svg></svg></a>',
      { links: true, url }
    );
    expect(links).toEqual([
      {
        count: 1,
        kind: "external",
        label: "X öffnen",
        rel: "noopener",
        resource: false,
        target: "_blank",
        text: "",
        url: "https://x.org/",
      },
    ]);
  });
});

describe("images", () => {
  test("deduplicates, resolves, and tells missing from empty alt texts", async () => {
    const { images } = await parseHtml(
      `${sample}<img src="/deco.svg" alt=""><img src="/photo.jpg" width="800" height="600" loading="lazy" srcset="/photo-2x.jpg 2x">`,
      { images: true, url }
    );
    expect(images?.map(({ alt, url: src }) => [src, alt])).toEqual([
      ["https://example.com/image.png", "Example Image"],
      ["https://example.com/relative-image.png", "Relative Image"],
      ["https://example.com/image1.png", "Example Image"],
      ["https://example.com/deco.svg", ""],
      ["https://example.com/photo.jpg", null],
    ]);
    expect(images?.at(-1)).toMatchObject({
      height: "600",
      loading: "lazy",
      srcset: true,
      width: "800",
    });
  });
});

describe("attributes", () => {
  test("decodes entities in URLs and texts, as a DOM parser would", async () => {
    const { images, links } = await parseHtml(
      '<a href="/s?a=1&amp;b=2" aria-label="Caf&eacute; &amp; Bar">x</a><a href="mailto:&#x69;&#x6e;&#x66;&#x6f;@example.com">Mail</a><img src="/i.png?w=1&amp;h=2" alt="Tom &amp; Jerry">',
      { images: true, links: true, url }
    );
    expect(links?.map(({ url: href }) => href)).toEqual([
      "https://example.com/s?a=1&b=2",
      "mailto:info@example.com",
    ]);
    expect(images?.[0]).toMatchObject({
      alt: "Tom & Jerry",
      url: "https://example.com/i.png?w=1&h=2",
    });
  });

  test("takes lazy-loaded images from data-src and keeps every image", async () => {
    const html = `<img src="data:image/svg+xml,%3Csvg%3E" data-src="/real.jpg" alt="Real">${Array.from({ length: 600 }, (_, index) => `<img src="/i${index}.png">`).join("")}`;
    const { images } = await parseHtml(html, { images: true, url });
    expect(images?.[0]).toMatchObject({
      alt: "Real",
      url: "https://example.com/real.jpg",
    });
    expect(images).toHaveLength(601);
  });
});

describe("resources and meta", () => {
  test("lists scripts with their attributes, frames, and link elements", async () => {
    const { resources } = await parseHtml(sample, { resources: true, url });
    expect(resources?.scripts).toEqual([
      {
        attributes: ["src"],
        head: true,
        src: "https://example.com/app.js",
        type: undefined,
      },
      {
        attributes: ["type", "data-cookieconsent", "src"],
        head: true,
        src: "https://www.googletagmanager.com/gtm.js",
        type: "text/plain",
      },
    ]);
    expect(resources?.frames).toEqual(["https://www.youtube.com/embed/x"]);
    expect(resources?.links.map(({ rel }) => rel)).toEqual([
      "canonical",
      "stylesheet",
    ]);
  });

  test("keeps the type of link elements that have one", async () => {
    const html = `<head>
      <link rel="alternate" type="text/markdown" href="/start.md">
      <link rel="alternate" type="application/rss+xml" href="/feed.xml">
      <link rel="preconnect" href="https://fonts.gstatic.com">
    </head>`;
    const { resources } = await parseHtml(html, { resources: true, url });
    expect(resources?.links).toEqual([
      {
        href: "https://example.com/start.md",
        rel: "alternate",
        type: "text/markdown",
      },
      {
        href: "https://example.com/feed.xml",
        rel: "alternate",
        type: "application/rss+xml",
      },
      { href: "https://fonts.gstatic.com/", rel: "preconnect" },
    ]);
  });

  test("reads title, description, language, and canonical URL", async () => {
    const { meta } = await parseHtml(sample, { meta: true, url });
    expect(meta).toMatchObject({
      canonical: "https://example.com/start",
      description: "Wir bauen Websites.",
      language: "de",
      title: "Beispiel & Co.",
    });
  });

  test("reads the canonical URL from a rel in any case or among other tokens", async () => {
    const upper = await parseHtml('<link rel="Canonical" href="/a">', {
      meta: true,
      url,
    });
    expect(upper.meta?.canonical).toBe("https://example.com/a");
    const tokens = await parseHtml(
      '<link rel="canonical nofollow" href="/b"><link rel="alternate" href="/c">',
      { meta: true, url }
    );
    expect(tokens.meta?.canonical).toBe("https://example.com/b");
  });

  test("counts elements by class prefix, such as page builders", async () => {
    const { classCounts } = await parseHtml(
      '<div class="brxe-section"><div class="x brxe-block"></div><p class="wp-block-paragraph"></p><span class="noelementor-x"></span></div>',
      { classPrefixes: ["brxe-", "wp-block-", "elementor-"], url }
    );
    expect(classCounts).toEqual({
      "brxe-": 2,
      "elementor-": 0,
      "wp-block-": 1,
    });
  });
});

describe("context", () => {
  const sections = `
    <header><a href="/header-link">Header Link</a><img src="/header.png" alt="Header"></header>
    <main class="content">
      <article id="article1"><h1>Article 1</h1><a href="/article1-link">Article 1 Link</a><img src="/article1.png" alt="Article 1 Image"></article>
      <article id="article2"><h1>Article 2</h1><a href="/article2-link">Article 2 Link</a><img src="/article2.png" alt="Article 2 Image"></article>
    </main>
    <footer><a href="/footer-link">Footer Link</a></footer>`;

  test("collects only inside matching elements", async () => {
    const one = await parseHtml(sections, {
      context: "#article1",
      images: true,
      links: true,
      url,
    });
    expect(one.links?.map(({ url: href }) => href)).toEqual([
      "https://example.com/article1-link",
    ]);
    expect(one.images?.map(({ alt }) => alt)).toEqual(["Article 1 Image"]);
    const both = await parseHtml(sections, {
      context: "article",
      headings: true,
      links: true,
      url,
    });
    expect(both.links).toHaveLength(2);
    expect(both.headings?.map(({ text }) => text)).toEqual([
      "Article 1",
      "Article 2",
    ]);
  });

  test("counts headings per level beyond the list's limit", async () => {
    const html = `<h1>A</h1>${"<h2>x</h2>".repeat(300)}<h1>B</h1>`;
    const { headings, headingCounts } = await parseHtml(html, {
      headings: true,
      url,
    });
    expect(headings).toHaveLength(200);
    expect(headingCounts).toEqual([2, 300, 0, 0, 0, 0]);
  });

  test("ends a context that shares its element with a link", async () => {
    const { links } = await parseHtml(sections, {
      context: "main a",
      links: true,
      url,
    });
    expect(links?.map(({ url: href }) => href)).toEqual([
      "https://example.com/article1-link",
      "https://example.com/article2-link",
    ]);
  });

  test("ends a context that shares its element with a heading", async () => {
    const { headings, headingCounts } = await parseHtml(
      "<h2>Before</h2><article><h2>Inside</h2><p>Text</p></article><h2>After</h2>",
      { context: "article h2", headings: true, url }
    );
    expect(headings).toEqual([{ level: 2, text: "Inside" }]);
    expect(headingCounts).toEqual([0, 1, 0, 0, 0, 0]);
  });

  test("collects from navigation, footers, and hidden elements alike", async () => {
    const { headings, links } = await parseHtml(
      `<nav><a href="/start">Start</a></nav>
       <div aria-hidden="true"><h1>Barriere&shy;freiheit</h1></div>
       <div role="dialog"><a href="/datenschutz">Datenschutz</a></div>
       <footer><a href="/impressum">Impressum</a></footer>`,
      { headings: true, links: true, url }
    );
    expect(links?.map(({ text }) => text)).toEqual([
      "Start",
      "Datenschutz",
      "Impressum",
    ]);
    expect(headings).toEqual([{ level: 1, text: "Barrierefreiheit" }]);
  });

  test("returns empty results for an empty page", async () => {
    expect(
      await parseHtml("", { headings: true, images: true, links: true, url })
    ).toEqual({
      headingCounts: [0, 0, 0, 0, 0, 0],
      headings: [],
      images: [],
      links: [],
    });
  });

  test("falls back to the whole page when nothing matches", async () => {
    const { links } = await parseHtml(sections, {
      context: ".missing",
      links: true,
      url,
    });
    expect(links).toHaveLength(4);
  });
});
