# Changelog

## 0.12.0 (2027-01-01)

- Building the package and using the native Blood packages now requires Blood 0.0.30. The JavaScript API, the AST format and the zero-import Wasm module are unchanged.
- `parser.wasm` is 11% smaller, 9% with gzip.

## 0.11.0 (2026-12-30)

- Building the package and using the native Blood packages now requires Blood 0.0.28. The JavaScript API, the AST format and the zero-import Wasm module are unchanged.
- A new WebAssembly instance starts with 448 KiB of memory instead of 1,152 KiB. Every concurrent stream owns an instance and saves about 700 KiB.
- After a trap, the parser no longer calls into the failed instance to release memory. The original error reaches the caller and the next call uses a new instance. Hosts using `parser.wasm` directly must drop the instance after a trap, since `blood_alloc` and `blood_free` now trap too.
- Shortened text no longer splits visible characters. With a decomposed `é`, a limit of 4 turned `Café` into `Cafe` and now returns `Caf`. Flags and joined emoji such as families or skin tones stay whole too. This applies to `text.maxLength`, `markdown.maxLength`, selected text and button labels, in buffered and streamed calls. The result can end a few units below the limit.
- Windows-1252 and Latin-1 pages decode faster. Runs of ASCII are copied whole instead of one character at a time.
- Unquoted attribute values are scanned with SIMD up to the end of the input.

## 0.10.1 (2026-12-28)

- Fixed SVG and MathML boundaries in the native Blood walker. Both `htmlwalk.Walker {}` and `htmlwalk.ranges(source)` now emit implicit closes when HTML leaves foreign content. Consumers that hide graphics can keep the following paragraphs visible. The events preserve source offsets and depths.
- HTML inside integration points such as SVG `foreignObject` stays embedded and follows HTML self-closing rules. Character references in foreign `script` and `style` text are decoded. The web parser's structural recovery settings are unchanged.

## 0.10.0 (2026-12-28)

### Migration from 0.9

- The parser, Markdown renderer and HTML cleaner now run in Blood. The npm package supplies an ESM adapter, TypeScript declarations and precompiled WebAssembly. It has no production or peer dependencies. Consumers need a Wasm runtime with SIMD and bulk memory. Node 22+ and Wrangler have dedicated loaders.
- The previous Markdown converter and plug-in API have been removed. Replace `markdown.plugins` with `mainOnly`, `include`, `exclude` or `contentOnly`, or apply custom rules to an editable AST. Rendering details can change.
- The built-in head checker supports a subset of Unhead's rules and configuration. It no longer loads an external validator. Review custom rule names and limits when upgrading.
- Byte input supports UTF-8, UTF-16LE/BE and Windows-1252 including Latin-1 aliases. Other labels fall back to UTF-8. Decode other encodings upstream.
- Buffered calls have a combined 48 MiB limit for input, configuration and output. `cleanHtml` and custom visibility callbacks buffer a page. For large inputs use the streaming APIs with declarative rules.

### Features

- All 0.9 runtime exports remain available. `cleanHtml` now works in both Node and Cloudflare Workers. The parser accepts `Uint8Array` views as well as strings, responses and streams.
- Return complete JSON, a streamed JSON document, batches as arrays or NDJSON, raw token events, UTF-8 Markdown or transformed HTML.
- Edit and project a versioned AST, annotate subtrees with named CSS rules, or use a native read-only tree. Structural recovery is opt-in. Audits can include detailed diagnostics and byte ranges from the original source.
- Install `htmlparser`, `htmltokens` and `htmlwalk` as native Blood packages from this Git tag. Import `@citation-media/html-parser/parser.wasm` or use the standalone Wasm release asset with zero host imports.
- The release includes the verified npm archive, `parser.wasm`, licenses and SHA-256 checksums.

## 0.9.0 (2026-11-10)

### Breaking changes

- `@mdream/js` 1 is no longer supported: the peer range is `^2.0.3`, the version the tests run against. Under mdream 1, move to mdream 2 and pass `markdown.plugins` as an array of plugin instances from `@mdream/js/plugins`.
- A link whose URL has any scheme but `http:` and `https:` is `special`, not only the schemes of a fixed list: `whatsapp:`, `callto:`, `sip:`, `fax:`, or an app's own scheme were `external`. `specialProtocol` returns that scheme, lower-cased.
- A link written as `/#team` is an `anchor` only on the home page, where it stays on the page; elsewhere it leads to the home page and is `internal`.
- `meta.description`, `meta.generator`, and `meta.image` are the first of their kind with content, as `meta.title` and `meta.properties` already were, not the last; a description in the body no longer replaces the head's. `meta.robots` joins every robots meta with commas, since search engines apply all of them. `meta.viewport` stays the last, the one a browser applies.
- `meta.image` is an absolute URL, like every other URL of the result; `meta.properties` keeps `og:image` as written.
- `resources.frames` and `resources.links` leave out elements whose `src` or `href` is empty, which resolved to the page's own address.
- `isResource`, and with it a link's `resource`, knows more downloads: OpenDocument files, `.rtf`, `.epub`, `.vcf`, `.ics`, `.7z`, `.bz2`, `.tgz`, installers, and more audio, video, and image formats.
- `engines` asks for Node.js 22 or later, the oldest maintained line, instead of 22.18, which only development needs.

### Features

- A response or stream is decoded by the encoding the page declares, as a browser settles it: a byte order mark, the response's `Content-Type`, a `<meta charset>` in the first 1,024 bytes, and UTF-8 otherwise. Pages served as ISO-8859-1 or Windows-1252 lost their umlauts, in the facts and the Markdown. The new `encoding` option names the encoding where the caller knows it, such as for a stream whose headers it has read.
- The first `<base href>` in the page's head is what the URLs after it resolve against, in the facts, the Markdown, and `cleanHtml`'s link filter. Internal and external links are still told by the page's own address.
- `readStyles` reads a colour function that holds a variable, such as Tailwind's `rgb(59 130 246 / var(--tw-bg-opacity))` or Bootstrap's `rgba(var(--bs-primary-rgb), var(--bs-bg-opacity))`. Such colours were missing from `colors`; one whose variable only sets the alpha counts as written by the declaration.
- `context` and `select` take CSS escapes in ids and classes, such as `.md\:flex` or `.w-\[200px\]`.
- The type `ReadCss`, what `readDeclarations` returns, is exported.

### Fixes

- A link's or heading's text no longer includes the markup of a `<noscript>`, the code of a script, or the CSS of a style inside it. A link around a lazy-loaded image with a `<noscript>` fallback had `<img src="…">` as its text.
- `forms`: the label wrapping a `<select>` or `<textarea>` no longer includes the options' texts or the textarea's content. A field's `aria-label` counts before its `<label>`, as documented now; an empty one no longer hides the label.
- `meta.canonical` is read from a `rel` in any case and among other tokens, such as `rel="Canonical"` or `rel="canonical nofollow"`.
- A mail link's URL keeps its subject and body as written; only the addresses are lowercased.
- `text.content` keeps a no-break space at the end of the page, which `text.length` counted.
- `cleanHtml` with `hyphenation` removes soft hyphens written as `&#173;` or `&#xAD;` too, not only `&shy;` and the character.
- `parseColor` reads a negative hue, such as `hsl(-120 100% 50%)`, as the colour it is.
- `readStyles` looks each variable's root value up once. A stylesheet whose rules define and read the same variable thousands of times, as Tailwind's utilities do, took seconds: 20,000 such rules about ten seconds in Node.js, now about 150 ms.

### Changes

- The entity table `cleanHtml` decodes attributes with is a module of its own, so a bundle that only parses leaves it out.
- unhead is required as `~3.4.2`: the `head` option reads how unhead numbers its tags, which a minor version may change.

## 0.8.2 (2026-11-04)

- Support `@mdream/js` 2. The peer range is now `^1.7.2 || ^2.0.3`, replacing `2.0.0-beta.1`. The `markdown` option passes its options to the installed mdream, so with mdream 2 `plugins` is an array of plugin instances from `@mdream/js/plugins`.

## 0.8.1 (2026-10-26)

- Fix relative Markdown links and images resolving against the site root instead of the full page URL. Explicit `markdown.origin` overrides remain supported.

## 0.8.0 (2026-10-13)

### Features

- The `select` option returns elements by CSS selector, as `selected` under the caller's keys: each match's tag, attributes, and text, at most 200 per key, read regardless of `context`. One pass answers questions a caller would otherwise regex the HTML for, such as `<address>` elements, `<time datetime>`, or links with `data-*` attributes. The selectors are those `context` takes.
- The `forms` option reads the page's forms: where each sends to, its method, its fields with type, name, autocomplete, placeholder, whether they are required, and their label by `for`, wrapping, or `aria-label`, and the texts of its buttons.

## 0.7.0 (2026-10-13)

### Features

- The `hidden` option marks each link, image, and heading inside hidden content: a `<template>`, a `<dialog>` without `open`, the `hidden` attribute, `aria-hidden="true"` or `inert`, or `display: none` or `visibility: hidden` in a `style` attribute. In place of `true`, a rule `(tag, attributes, byMarkup) => boolean` decides for each element given what the markup says, to keep popups or hide screen-reader-only classes as well; `positions` follows the same decision. A link or image repeated in plain sight is not hidden. `hidesContent(tag, attributes)` is the markup rule, exported beside `hiddenFromReaders`.
- `images[].sources`: the absolute URLs of an image's `srcset`, without data URLs; `resources.media`: the URLs of audio, video, their sources and tracks, a `<picture>`'s sources, embeds, and objects, so a mixed-content check reads every address a page loads from the result.
- `meta.properties`: every `<meta property>` such as `og:title` or `article:published_time` by its lower-cased property.
- `maxBlockLength`, the size limit of a JSON-LD block, is exported.
- `bench/parse.mjs` parses a directory of pages with every option on and prints the median per page, for comparing a change against `main`.

### Fixes

- `siteOf` knows `or.at` and `or.jp` as second levels, so `verein.or.at` is the site, not `or.at`, and the links of such a site are `internal`.

## 0.6.0 (2026-10-13)

### Features

- `consentSelectors` lists the dialogs, banners, and content blockers of widespread consent tools, the list `cleanHtml` removes with `cookieConsent`, now with Cookiebot, Complianz, CookieYes, Cookie Law Info, OneTrust, Klaro, CCM19, Real Cookie Banner, consentmanager, CookieConsent, Didomi, Sourcepoint, Quantcast, TrustArc, and Moove besides Borlabs Cookie and Usercentrics.
- `hiddenFromReaders(tag, attributes)` tells whether an element's `aria-hidden="true"` or `inert` hides its content from screen readers, leaving out the main landmark, which an open dialog marks for a moment and no page hides for good.

### Fixes

- `cleanHtml` with `ariaHidden` no longer removes the main landmark. An open modal dialog, such as a consent dialog on a first visit, marks every other child of the body `aria-hidden`, `<main>` included; a page rendered and saved in that state lost its whole content and kept only the dialog. `inert` elements are now removed like `aria-hidden` ones.
- `positions` takes images and islands inside `aria-hidden="true"` or `inert` elements, such as a slider's clones, as `hidden`, with the same exception for the main landmark.

## 0.5.1 (2026-10-13)

### Fixes

- `readDeclarations` and `readStyles` read past escaped characters outside strings. An escaped quote in a selector, such as Tailwind's `.before\:content-\[\'\/\/_\'\]`, no longer opens a string that swallows the rest of the stylesheet, and an escaped brace or parenthesis no longer opens a block. On Tailwind sites with such classes, the custom properties and colours after them, often the whole `:root` palette, were missing from the style map.

## 0.5.0 (2026-10-09)

### Features

- The new `ids` option returns the targets a fragment link can point to: every element's `id` and each `<a>`'s `name`, in page order and each once, read regardless of `context`. With the `anchor` links of a page, or the fragments of internal links to it, they show links whose target is missing.

## 0.4.1 (2026-10-06)

### Features

- `resources.links` carry the `<link>` element's `type` where it has one, so a Markdown version a page announces with `<link rel="alternate" type="text/markdown">` can be told from a feed or another alternate.

## 0.4.0 (2026-10-05)

### Breaking changes

- `parseHtml` reads pages with mdream's tokenizer instead of HTMLRewriter, about seven times faster with all options and in any JavaScript runtime. `@mdream/js` (`^1.7.2` or `2.0.0-beta.1`) is now a peer dependency; install it next to this package. `cleanHtml` still uses HTMLRewriter and runs only in Cloudflare's runtime.
- `meta.title` is the document's first `<title>`. An SVG's `<title>`, such as an icon's, no longer replaces it, and a page whose only titles name graphics has none.
- Elements close where an HTML parser closes them: an unclosed `<li>` or `<p>` ends where the next one starts, and a context, link, or heading no longer collects to the end of the page.
- `Script` carries `head`, whether the script stands in the `<head>`.

### Features

- `parseHtml` takes a `ReadableStream` as well as text and responses, and `parseHtmlSync` parses text without a promise.
- The new `markdown` option writes the page as Markdown with mdream from the same input; a response or stream is read once for both. mdream's filters shape only the Markdown.
- The new `text` option returns the visible text with its length, for telling server-rendered pages from app shells or reading a page's words.
- The new `inlineCode` option returns what a Content Security Policy has to allow: the exact text of inline scripts that run, event handler attributes, `javascript:` URLs, inline styles, and form targets.
- A `context` that matches nothing falls back to the whole page for responses and streams too, not only for text.
- The new `head` option hands the `<head>` to unhead's validator in page order: its elements with their Capo weights, and the issues unhead's rules find, such as render-blocking scripts, a late charset, or too many preloads. unhead is now a dependency.
- `parseHtml` collects the page's own CSS with the new `styles` option: each `<style>` block with its `id`, each `style` attribute with its element, and the stylesheets the page loads or preloads.
- `readStyles` builds a style map from CSS text without a browser: custom properties with their definitions, uses, and resolved colours; every colour a declaration paints with, written out or read through a variable; the font families declarations ask for; the `@font-face` rules with their weight, style, and `font-display`; and `@import`s. `readDeclarations` returns one stylesheet's declarations with their selectors and at-rules.
- `parseColor`, `colorsIn`, `toHex`, and `colorDistance` read and compare CSS colours, from hex to `oklch()`.
- `parseHtml` detects with the new `hydration` option which framework hydrates the page, Astro, Next.js, Nuxt, SvelteKit, Remix, or Angular, and measures the data it serializes into the HTML; for Astro, it lists the islands with their directive, component, and props.
- `parseHtml` estimates with the new `positions` option, without a browser, whether each image and Astro island is in the first screen of a desktop visit, below it, hidden, or unknown.

## 0.3.0 (2026-10-01)

### Features

- `parseHtml` reads the page's JSON-LD with the new `structuredData` option, in the same pass: the nodes of every `<script type="application/ld+json">` block, with lists and `@graph` expanded, and the blocks that are not valid JSON. `readStructuredData` does the same for block texts you already have.

## 0.2.0 (2026-10-01)

### Breaking changes

HTML-to-Markdown conversion is removed; this library now only extracts facts from HTML and cleans it. Use [mdream](https://github.com/harlan-zw/mdream) for Markdown: it converts tables, nested lists, and the languages of code blocks correctly, which the streaming writer did not.

- `parseHtml` no longer takes the `markdown` option and no longer returns `markdown`. Convert the page with `import { htmlToMarkdown } from "@mdream/js"`, or with `mdream` for the Rust/WASM engine. To limit the Markdown to the content, pass it the output of `cleanHtml` with `context`.
- `parseHtml` no longer takes `skipAriaHidden`, which affected only the Markdown. Remove it from the options; links, images, and headings inside `aria-hidden` elements were and still are collected.
- `markdownWithAi` and its types `AiMarkdownOptions` and `MarkdownConverter` are removed. Call Workers AI directly with the output of `cleanHtml`: `env.AI.toMarkdown([{ name: "index.html", blob: new Blob([html], { type: "text/html" }) }])`. For the same input as before, clean with `remove` set to `scripts`, `styles`, `comments`, `cookieConsent`, `ariaHidden`, `classes`, `ids`, `meta`, `linkTags`, `hyphenation`, and, unless you want images, `images`.
- The type `MarkdownOptions` is removed.

### Changes

- `parseHtml` registers the handlers for links, images, and class counts only when they are asked for.

## 0.1.2 (2026-09-29)

### Fixes

- Attribute values have their entities decoded, as a DOM parser would: `href="?a=1&amp;b=2"` becomes `?a=1&b=2`, and addresses obfuscated with numeric entities become readable. HTMLRewriter returns attributes as written in the source.
- Text and attributes decode every named entity of HTML 4, not only the most common ones.
- Lazy-loaded images are taken from `data-src` or `data-lazy-src` when `src` holds only a `data:` placeholder.
- `images` lists every image of the page; the limit of 500 is gone.

## 0.1.1 (2026-09-29)

### Fixes

- A context selector, a link, a heading, or a Markdown block that ended on the same element lost all but one of their end-tag actions, because HTMLRewriter keeps only the last end-tag handler per element. A context such as `main a` then collected everything after its first match, and headings collected together with Markdown lost their Markdown line break.
- An empty page returns empty results at once instead of starting a transform that some runtimes never finish.

## 0.1.0 (2026-09-29)

### Features

- `parseHtml` collects links, images, scripts, frames, link elements, metadata, headings, class-prefix counts, and Markdown in one HTMLRewriter pass, optionally limited to a CSS selector.
- `cleanHtml` removes scripts, styles, comments, consent banners, hidden helpers, images, classes, IDs, meta and link tags, and hyphenation on request, filters links, and always strips EXIF, XMP, and binary text.
- `headingCounts` counts headings per level without the limit of the `headings` list.
- `markdownWithAi` converts the cleaned page with Workers AI as the second way to Markdown.
- Link URLs keep the case of their paths; only scheme, host, and e-mail addresses are lowercased.
- Images report a missing `alt` as `null` and an empty one as `""`.
