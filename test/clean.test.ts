import { cleanHtml } from "@citation-media/html-parser";
import { expect, test } from "vitest";

const url = "https://example.com/";

test("removes what is asked and always strips EXIF and binary data", async () => {
  const html = `<html><head><meta name="x" content="y"><link rel="stylesheet" href="/a.css"><style>p{}</style></head>
    <body><!-- note --><p id="a" class="b" style="color:red">Text&shy;teil<wbr></p>
    <script>alert(1)</script><svg></svg><img src="/i.png"><div aria-hidden="true">hidden</div>
    <div id="brlbs-cmpnt-dialog">Cookies</div>
    <span class="elementor-icon"><!--?xpacket begin="" id="W5M0Mp"?--><x:xmpmeta><rdf:RDF>blob</rdf:RDF></x:xmpmeta>ExifII*\u0000\u0000 Photoshop 3.0 8BIM</span></body></html>`;
  const cleaned = await cleanHtml(html, {
    remove: {
      ariaHidden: true,
      classes: true,
      comments: true,
      cookieConsent: true,
      hyphenation: true,
      ids: true,
      images: true,
      linkTags: true,
      meta: true,
      scripts: true,
      styles: true,
    },
    url,
  });
  for (const gone of [
    "<meta",
    "<link",
    "<style",
    "note",
    'id="a"',
    'class="b"',
    "color:red",
    "&shy;",
    "<wbr",
    "<script",
    "<svg",
    "<img",
    "hidden",
    "Cookies",
    "xpacket",
    "xmpmeta",
    "ExifII",
    "8BIM",
  ]) {
    expect(cleaned).not.toContain(gone);
  }
  expect(cleaned).toContain("<p>Textteil</p>");
});

test("keeps the main landmark an open dialog marked aria-hidden, removes what is hidden for good", async () => {
  const cleaned = await cleanHtml(
    `<body><header aria-hidden="true">Kopf</header>
    <main aria-hidden="true"><p>Inhalt</p></main>
    <div aria-hidden="true">Klon</div><div inert>Menü</div><span class="sr-only">Nur vorgelesen</span>
    <div id="BorlabsCookieBox">Cookies</div><div id="Footer-CookieBanner">Banner</div>
    <div class="cmplz-cookiebanner">Complianz</div></body>`,
    { remove: { ariaHidden: true, cookieConsent: true }, url }
  );
  expect(cleaned).toContain("Inhalt");
  for (const gone of [
    "Kopf",
    "Klon",
    "Menü",
    "Nur vorgelesen",
    "Cookies",
    "Banner",
    "Complianz",
  ]) {
    expect(cleaned).not.toContain(gone);
  }
});

test("removes soft hyphens however the source writes them", async () => {
  const html =
    "<p>Bar&shy;rie&#173;re&#xAD;frei&#x00ad;heit­en &amp; &#1730;</p>";
  expect(await cleanHtml(html, { remove: { hyphenation: true }, url })).toBe(
    "<p>Barrierefreiheiten &amp; &#1730;</p>"
  );
  expect(await cleanHtml(html, { url })).toBe(html);
});

test("filters links by where a <base href> leads them", async () => {
  const cleaned = await cleanHtml(
    '<head><base href="https://other.org/"></head><a href="x">Out</a> <a href="https://example.com/y">In</a>',
    { links: { kinds: ["internal"] }, url }
  );
  expect(cleaned).toBe(
    '<head><base href="https://other.org/"></head>Out <a href="https://example.com/y">In</a>'
  );
});

test("keeps everything but EXIF data by default", async () => {
  const cleaned = await cleanHtml(
    '<p class="b"><!-- c --><script>x</script>Text</p>',
    { url }
  );
  expect(cleaned).toBe('<p class="b"><!-- c --><script>x</script>Text</p>');
});

test("unwraps links that the filter does not keep and limits to a context", async () => {
  const cleaned = await cleanHtml(
    '<header><a href="/h">Head</a></header><main><a href="/in">In</a> <a href="https://out.org">Out</a></main>',
    { context: "main", links: { kinds: ["internal"] }, url }
  );
  expect(cleaned).toBe('<main><a href="/in">In</a> Out</main>');
});
