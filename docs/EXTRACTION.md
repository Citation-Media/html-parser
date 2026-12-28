# Extraction reference

Request any combination of fields in `parseHtml` or `parseHtmlSync`. The JSON methods accept the same extraction options. See the [API reference](API.md) for all return types, streaming, recovery and source diagnostics.

## Fields

| Option | Returned data or behavior |
| --- | --- |
| `url` | Required absolute page URL. The first valid `<base href>` in the head changes subsequent relative resolution. Link classification uses the original page. |
| `encoding` | Byte decoding checks a BOM first, then this label, the response charset and the first 1,024 bytes for a meta charset. UTF-8 is the fallback. See [byte input](API.md#choose-a-first-call). |
| `links` | Links with absolute URLs, text, count, kind, resource flag and optional attributes. Pass `{ kinds: ["internal"], resources: false }` to omit external links and downloads. |
| `images` | URL, alt, width, height, loading, presence of srcset and up to 20 candidate URLs. A missing alt is `null` and an empty alt is `""`. |
| `resources` | Script metadata, frames, link tags and media references. |
| `meta` | Title, description, language, canonical, robots, viewport, generator, an absolute image URL and metadata properties. |
| `head` | Head elements in page order with priority weights and rule findings. [Head and source checks](API.md#site-check-and-source-positions) serve different purposes. |
| `headings` | Up to 200 headings and the full `headingCounts` for levels 1 through 6. |
| `classPrefixes` | Counts of elements with a matching class prefix, for example `["wp-block-", "elementor-"]`. |
| `context` | Limit content to matching subtrees. Fall back to the full page if nothing matches. Global fields and `select` still inspect the document. |
| `structuredData` | Expanded JSON-LD lists and `@graph` items, plus invalid blocks. `readStructuredData(blocks)` accepts already collected strings. `maxBlockLength` is 524,288 UTF-16 units. |
| `markup` | Presence of Microdata and RDFa markers. |
| `styles` | Stylesheet URLs, inline CSS blocks and style attributes with their element names. |
| `hydration` | A detected framework, payload measurements and relevant island data, or `null`. |
| `positions` | Estimates for images and Astro islands based on source order and visible content. |
| `hidden` | Visibility flags on links, images and headings. Accepts `true`, `"template"` or a callback. |
| `text` | Collapsed visible text and total length. The default content cap is 100,000 UTF-16 units. Use `{ maxLength: 0 }` to count only. |
| `inlineCode` | Inline script bodies, counts of inline styles and event handlers, JavaScript URLs and form actions. |
| `ids` | Up to 5,000 distinct IDs and named anchor targets in page order. |
| `markdown` | Render Markdown with `true` or [declarative options](API.md#markdown-options). |
| `select` | Named CSS selectors produce records of tag, attributes and text in `selected`. `selectorStats` adds counts and truncation flags. `selectLimit` caps retained elements per rule. |
| `forms` | Action, method, fields, labels, button texts and optional visibility. Only controls inside a form are included. |
| `ast` | An editable [version 1 tree](AST.md#version-1-format). |

## URL and visibility rules

Links are grouped by URL and sorted by count. The kinds are `internal`, `external`, `anchor` and `special`. A same-page fragment is an anchor. A root-relative `/#team` on a different path leads to the home page. Non-HTTP schemes such as `mailto:` and `tel:` are special. The file extension determines whether a target is a resource. The exported helpers are `absoluteUrl`, `linkKind`, `isResource`, `siteOf` and `specialProtocol`.

The default visibility rule accounts for templates, closed dialogs, hidden attributes, `inert`, `aria-hidden` and inline `display: none` or `visibility: hidden`. `hiddenFromReaders` exempts the main landmark from the accessibility hiding heuristic. Repeated links and images are hidden only if all occurrences are hidden. A callback such as `(tag, attrs, hidden) => hidden || attrs.class === "ad"` requires an additional inspection pass. Use `hidden: "template"` for template-only handling.

Position estimates use `first-screen`, `below`, `hidden` and `unknown`. The estimate considers preceding text, earlier images, hidden ancestors, header placement and carousel markers. CSS, fonts, viewport and layout can change actual positions.

## Selectors and head rules

Use tag names, IDs, classes, attribute tests, descendant and child combinators, comma-separated alternatives, `:not()`, `:first-child`, `:nth-child()`, `:first-of-type` and `:nth-of-type()`. CSS escapes work in IDs and classes. Unsupported selectors such as `:last-child` or `:hover` raise a syntax error. A retained match has a text sample of at most 2,000 UTF-16 units and the default and maximum count is 200 per key. Use [AST annotations](API.md#mailbodystructure-and-custom-rules) for full subtree ranges.

`head.elements` lists tags with their attributes, weight and optional inline size or title. `head.issues` contains the rule, severity, message and optional element index. For example, `head: { rules: { "render-blocking-script": "off", "too-many-preloads": ["info", { max: 10 }] } }` changes the checks on one page. Source diagnostics use the original HTML and are requested separately.

## Hydration and CSS

Hydration markers cover Astro islands, Next.js Pages and App Router data, Nuxt, SvelteKit, Remix and Angular. These are markup heuristics. The library never starts the framework.

Pass CSS to `readStyles` with an origin for each source. Fetch external stylesheets separately when required.

```ts
import { parseHtmlSync, readStyles } from "@citation-media/html-parser";

const page = parseHtmlSync(html, { url, styles: true });
if (page.styles) {
  const map = readStyles([
    ...page.styles.blocks.map(({ css, id }) => ({
      css,
      origin: `inline#${id ?? ""}`,
    })),
    ...page.styles.attributes.map(({ css, element }) => ({
      css,
      element,
      origin: "attribute",
    })),
  ]);
  console.log(map.variables, map.colors, map.fonts, map.fontFaces, map.imports);
}
```

`readDeclarations(css, origin)` exposes declarations with selectors and at-rules. The CSS reader extracts authored values without computing a cascade. `parseColor`, `colorsIn`, `toHex` and `colorDistance` handle color values and comparison.

## Cleaning

`cleanHtml` returns a promise of HTML and buffers a complete page. It removes EXIF, XMP and binary-looking text. For incremental edits see [transformHtmlStream](API.md#stream-markdown-and-rewrite-html). Neither function is an HTML sanitizer.

```ts
import { cleanHtml } from "@citation-media/html-parser";

const cleaned = await cleanHtml(page, {
  url: "https://example.org/",
  remove: { scripts: true, comments: true, cookieConsent: true },
  links: { kinds: ["internal"] },
  context: "main",
});
```

The `remove` flags are `scripts`, `styles`, `comments`, `cookieConsent`, `ariaHidden`, `images`, `classes`, `ids`, `meta`, `linkTags` and `hyphenation`. The styles flag also removes style attributes and inline SVG. `consentSelectors` exposes the banner selectors. Filtered links retain their text.
