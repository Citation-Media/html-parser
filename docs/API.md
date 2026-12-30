# HTML parser API

`@citation-media/html-parser` ships with TypeScript declarations and zero runtime npm dependencies. Blood implements decoding, parsing, tree traversal, output and cleaning. The JavaScript adapter loads the compiled module, moves bytes, drives streams and supports the visibility callback. You can also use [native Blood packages](BLOOD.md) or call [WebAssembly](WASM.md) directly.

## Choose a first call

| Goal | Start here | Cost |
| --- | --- | --- |
| Use values in application code | `await parseHtml(input, options)` or `parseHtmlSync(html, options)` | One result object. Request all known fields together. |
| Respond over HTTP | `parseHtmlJsonStream(input, options)` | Pull-based UTF-8 bytes. Pass directly to `new Response(body)` with a JSON content type. |
| Send a crawl | `streamHtmlPages(pages, { format: "ndjson" })` | One page at a time. Already complete lines survive a later error. The compatible default is a JSON array. |
| Work with a tree | `parseHtml(input, { url, ast: true })`, then `extractFromAst(ast, options)` | Include other fields in the initial call when known. |
| Return Markdown | `streamMarkdown(input, { url, markdown })` | Raw UTF-8 bytes for `text/markdown`. Stable content can be read before the last input byte. |
| Rewrite as HTML | `transformHtmlStream(input, { rules })` | Applies a fixed set of selector rules as tokens arrive. Copies untouched source spans. |
| Preserve source spelling and comments | `streamHtmlTokens(input)` | Incremental JSON array of raw events. Keep the original bytes separately for byte-exact storage of non-UTF-8 documents. |

All HTML entry points accept a string or a `Uint8Array`. Async and streaming entry points also accept a `Response` or a `ReadableStream` of strings or byte chunks. Use one chunk type per stream. Supply an absolute page URL for resolution. The lexical stream needs no URL.

If you already have a byte view, pass it directly. The adapter respects its offset and length. A `Uint8Array` over an existing `ArrayBuffer` can be created without copying. Blood decodes the bytes using the BOM, then the optional `encoding`, response headers, an early meta declaration and finally UTF-8. Decoded strings skip encoding detection. Supported byte encodings are UTF-8, UTF-16LE, UTF-16BE and Windows-1252, including Latin-1 aliases. Other labels fall back to UTF-8. Decode other charsets upstream if necessary. For an incoming response pass the response through so the parser can read it incrementally and use its headers.

```js
const fields = parseHtmlSync(bytes, { url, encoding: "utf-8", headings: true });
const body = parseHtmlJsonStream(response, { url, text: true });
```

Keep the view unchanged until the call or stream finishes. Buffered calls still copy into Wasm and have the [synchronous size limit](#memory-and-errors). Streaming a view copies at most one 64 KiB input window per read. Keeping the original view live still retains the caller's backing buffer.

For one pass, request all fields together. For a stored tree, combine related projections too.

```js
const { ast, links } = await parseHtml(input, { url, ast: true, links: true });
const { markdown, text } = extractFromAst(ast, {
  markdown: { contentOnly: true },
  text: { maxLength: 100_000 },
});
```

This crosses the Wasm boundary once per projection call. `astToText(ast)` and `astToMarkdown(ast)` separately would transfer the tree twice. The single-field helpers remain available for compatibility. The text shortcut defaults to the full visible length. The combined projection uses the normal extraction limit unless overridden.

## All runtime exports

| Area | Exports and return values |
| --- | --- |
| Extraction | `parseHtml`, `parseHtmlSync` return the requested fields as a promise or plain object. |
| Complete JSON | `parseHtmlJson`, `parseHtmlJsonSync` return the same fields as a promise of a string or a string. Useful for storage and APIs that require a complete value. |
| JSON streams | `parseHtmlJsonStream` writes a result, `streamHtmlPages` writes a collection and `streamHtmlTokens` writes lexical events. Each returns `ReadableStream<Uint8Array>`. |
| Text streams | `streamMarkdown` renders Markdown and `transformHtmlStream` rewrites HTML. Both return `ReadableStream<Uint8Array>`. |
| Standalone AST | `parseAst`, `parseAstSync`, `parseAstJson`, `parseAstJsonSync` return a versioned tree or its bare JSON. For a tree plus other fields use `ast: true` in the extraction call. |
| Projection | `extractFromAst` returns chosen fields. `astToMarkdown` and `astToText` select one field. `annotateAst` returns named element ranges. Each accepts the tree or its stored JSON. |
| Cleaning | `cleanHtml` returns a promise of rewritten HTML. `consentSelectors` is the built-in selector list. Cleaning needs the original source and provides no sanitization guarantee. |
| URLs | `absoluteUrl`, `linkKind`, `siteOf`, `specialProtocol`, `isResource` resolve and classify links. |
| Visibility | `hiddenFromReaders`, `hidesContent` evaluate markup-based rules. |
| Structured data | `readStructuredData`, `maxBlockLength` parse JSON-LD and expose the block limit. |
| Styles and colors | `readDeclarations`, `readStyles`, `parseColor`, `colorsIn`, `toHex`, `colorDistance` analyze CSS and RGB colors. |

A standalone `ast: true` request and `parseAstJsonSync` share the compact writer for complete, unrepaired input. The first wraps the tree in `{ ast }` and the second returns bare AST JSON. Asking for other fields, a context, implicit table bodies or repairs uses the general collector. Streaming inputs keep their incremental path.

The optional last argument for `parseHtmlJsonStream`, `streamMarkdown` and `transformHtmlStream` accepts `{ chunkSize }`. For `streamHtmlPages` and `streamHtmlTokens` this setting belongs in the second argument. It caps the bytes per output chunk and defaults to 65,536. A UTF-8 scalar may span output chunks. Use `TextDecoderStream` or a streaming decoder.

The AST shortcuts share the same collectors and renderer. The separate JSON entry points avoid constructing JS objects. Keeping a distinct byte-stream return type makes cancellation, asynchronous errors and ownership explicit. Existing callers can continue awaiting objects. There is no global streaming switch.

## Select the content

- Request `links`, `images`, `resources`, `meta`, `head`, `headings`, `styles`, `classPrefixes`, `ids`, `forms`, `inlineCode`, `structuredData`, `hydration`, `text`, `markdown` or `select`. Options also include link filters, `positions`, `hidden`, `context` and input `encoding`. Positions are estimates from markup. `markup: true` adds Microdata and RDFa presence flags.
- A named `select` map yields matched elements in document order. Groups follow declaration order. Each retained text sample has at most 2,000 UTF-16 units and ends at a visible character. Large selections keep a bounded text prefix, including for nested matches. `selectorStats: true` adds matched and truncated per key. `selectLimit` retains at most 200 elements per key, or zero for counts only. `selectorHidden` can override the default visibility policy for individual keys. Prefer `hidden: "template"` over a callback for template-only handling.
- `text: true` keeps up to 100,000 UTF-16 units and reports the full visible length. Use `text: { maxLength: 0 }` to count only. A cut keeps letters with their combining marks, flags and joined emoji whole, so the content can end a few units below the limit. Only sequences longer than 64 units are split. Text streams hold back the last visible character close to the limit. `astToText(ast)` returns the complete visible text by default. Pass an explicit limit to bound it.
- Use `markdown: true` for standard Markdown or configure [Markdown options](#markdown-options).
- `head: { rules: { "charset-not-early": ["warn", { maxPosition: 2 }] } }` changes the default charset limit from three elements to two. The head checker reports an empty final title as `empty-title` and flags empty meta content even without a name. The Blood validator implements a subset of Unhead’s rules. See the [field reference](EXTRACTION.md) for link semantics, hydration, CSS and cleaning.
- `implicitTbody: true` independently inserts a body for a row directly inside a table. The default extractor treats datalist contents as opaque. Both recovery modes and the native walker expose their HTML structure.

### HTML recovery

| `repairHtml` | Behavior | Typical use |
| --- | --- | --- |
| `false` (default) | Preserve misplaced markup and document wrappers in the semantic projection. | Site audits and error detection |
| `true` | Apply structural recovery to the supplied document. Retain explicit document wrappers. | Reading an entire page |
| `"fragment"` | Apply recovery in an HTML `div` context. Ignore document wrappers and out-of-context table syntax. Insert implied `tbody` by default. | Extracting a snippet in ordinary flow content |

An explicit `implicitTbody` overrides the default in all three modes. Use the context that describes the input. In particular, a table row fragment needs a surrounding table, and a single `div` context cannot model arbitrary browser insertion modes.

For audits, keep the default `repairHtml: false`. Request `diagnostics: true` to collect evidence during the original parse. For example, a descendant selector can still match nested buttons. The default semantic tree still decodes entities, keeps the first duplicate attribute, infers omitted element ends and excludes comments. Use `streamHtmlTokens` for original spelling, duplicate attributes and exact order.

```ts
const audit = parseHtmlSync(html, {
  url,
  diagnostics: true,
  select: { nestedButtons: "button button", nestedForms: "form form" },
});
const reading = parseHtmlSync(html, { url, repairHtml: true, markdown: true });
```

All ranges use half-open UTF-8 byte offsets in the decoded source. `diagnostics: true` retains the following five codes.

| Code | Source range |
| --- | --- |
| `incomplete-tag` | Unfinished tag through EOF |
| `nested-button` | Second button name within button scope |
| `nested-form` | Second form name outside templates |
| `misplaced-table-content` | Stray text run or element name directly inside a table, section or row. An `input` with `type=hidden` is allowed here. |
| `misnested-formatting` | Tag name that crosses an active formatting element or closes formatting across a block |

With `repairHtml: true`, the parser ignores nested form starts outside templates, closes a preceding button, treats a stray closing br as a line break and omits one initial LF in textarea, pre and listing. It reconstructs interrupted formatting, so `<p><b>A</p>B` yields a second bold element containing B. For a crossed block such as `<b><p>A</b>B`, the paragraph becomes a sibling of the original bold element and a copy of the bold element wraps A inside the paragraph. A valid anchor around a block keeps its children. Stray text and inline elements in table rows can move before the table. A cell directly inside a table or section gains a row. These changes apply before selectors, text, Markdown and AST extraction for complete and streaming inputs. They can change counts, parents, node indices and order. The option can be combined with diagnostics. A stored tree records the chosen structure. Replay cannot recover the original markup or change the mode.

Inside SVG and MathML, CDATA normally contains literal text. HTML rules resume inside SVG `foreignObject`, `desc` and `title`, MathML text integration points and HTML-encoded `annotation-xml`. MathML `mglyph` and `malignmark` retain their foreign behavior at math text points. In the web parser, `repairHtml` moves misplaced HTML such as `<svg><g><p>X` out of the foreign subtree. The native [Blood walker](BLOOD.md#walking-svg-and-mathml) reports the corresponding implicit closes automatically. The low-level [Blood tokenizer](https://github.com/Citation-Media/html-parser/blob/v0.11.0/pkg/htmltokens/README.md#fragments-and-foreign-content) also accepts an initial state and previous start tag when reading fragments.

### Site Check and source positions

`diagnostics: "detailed"` adds the following checks and includes `line` and `columnByte` on all findings. Both start at one. Use the zero-based `startByte` and exclusive `endByte` to highlight the evidence.

| Codes | Evidence |
| --- | --- |
| `duplicate-attribute`, `duplicate-id` | Later attribute name or repeated non-empty ID value. ID checks skip template content. |
| `missing-lang`, `missing-alt` | An explicit HTML element with no language, or an image lacking an alt attribute. An empty alt remains valid. |
| `multiple-main`, `heading-level-skip`, `nested-interactive` | Visible landmarks, heading order or interactive markup that merits review. |
| `non-void-self-closing`, `void-end-tag`, `stray-end-tag`, `misnested-tag`, `unclosed-tag` | Syntactic evidence such as a self-closing non-void element or an unmatched required end. |

The checks use markup and a separate stack for the source. They do not execute CSS or JavaScript or establish WCAG conformance. Optional ends such as adjacent `li` or table cells retire the previous element's visibility. Use `head` separately for metadata rules.

`sourceLocations: true` adds an ordered table of the actual start tags, including ignored ones. Each entry records its normalized tag, byte range including delimiters, and line and byte column. Duplicate attributes remain in the table. Attribute ranges cover names, and value ranges omit quotes. A boolean attribute has no value range. An explicitly empty value has equal start and end offsets. CRLF counts as one newline. Offsets refer to UTF-8 after decoding, so re-encode the decoded input before slicing bytes.

`selected[group][i].sourceIndex` points into this table. With `ast: true`, a row may also have an `astIndex` pointing to its first retained node after recovery. An ignored start has no node and an implied element has no original tag. Either index can be zero. AST v1 stays independent of source spelling, and `extractFromAst` rejects requests for detailed diagnostics or source locations.

```ts
const result = parseHtmlSync(html, {
  url,
  diagnostics: "detailed",
  sourceLocations: true,
  select: { images: "img" },
});
const index = result.selected?.images?.[0]?.sourceIndex;
if (index !== undefined) {
  const row = result.sourceLocations?.[index];
  if (row) {
    const bytes = new TextEncoder().encode(html);
    console.log(
      new TextDecoder().decode(bytes.subarray(row.startByte, row.endByte))
    );
  }
}
```

## Markdown options

The same `MarkdownOptions` apply to direct HTML extraction, JSON, streams and `astToMarkdown`. Omit `markdown` or pass `false` to skip rendering during extraction. Pass `true` for defaults.

```ts
import {
  parseHtmlJsonStream,
  type MarkdownOptions,
} from "@citation-media/html-parser";

const markdown: MarkdownOptions = {
  include: "main, article",
  exclude: "nav, .ad, [role='dialog']",
  contentOnly: true,
  maxLength: 20_000,
};
const body = parseHtmlJsonStream(input, { url, links: true, markdown });
```

| Option | Effect |
| --- | --- |
| `origin` | String or URL overriding the base for Markdown links and images. |
| `mainOnly` | Require a `main` element or a `role="main"` landmark. |
| `include` | CSS selector string. Render matching subtrees once, in document order. No match produces empty Markdown. |
| `exclude` | CSS selector string. Skip matching subtrees, including nested matches of `include`. |
| `contentOnly` | Keep link labels, omit images, filter common overlays and hidden blocks, and normalize whitespace and soft hyphens. |
| `excludeLayout` | In content mode, remove navigation, site headers, footers and sidebars. |
| `keepHidden` | In content mode, preserve blocks hidden by the hidden attribute or inline CSS. |
| `maxLength` | In content mode, limit the normalized result in UTF-16 units without splitting a visible character. Zero or omitted means unlimited. |

The two selectors use the same syntax as `select`. Use commas for alternatives. With both `mainOnly` and `include`, content must meet both conditions. All Markdown filters leave the AST, links and other extracted fields intact. For a page without a main landmark, use `include: "main, article"` if articles are also acceptable. The `context` fallback is independent.

To migrate from converter plugins, use `mainOnly: true` for main isolation and `include` or `exclude` for subtree filters. The renderer rejects unknown options, including `plugins`, with a TypeError. The last three options require `contentOnly: true`. Invalid length limits raise RangeError and unsupported selectors raise SyntaxError. For streams these errors surface while reading.

## Stream Markdown and rewrite HTML

Each call consumes its input once. These examples use independent request bodies.

```ts
import {
  streamMarkdown,
  transformHtmlStream,
} from "@citation-media/html-parser";

const markdown = streamMarkdown(article, {
  url,
  markdown: { contentOnly: true, excludeLayout: true },
});
const articleResponse = new Response(markdown, {
  headers: { "content-type": "text/markdown; charset=utf-8" },
});

const revised = transformHtmlStream(page, {
  rules: [
    { selector: ".advert", remove: true },
    { selector: "span.wrapper", unwrap: true },
    { selector: "p.status", replaceText: "Ready & checked" },
    {
      selector: "a",
      setAttributes: { rel: "nofollow" },
      removeAttributes: ["ping"],
    },
  ],
});
const pageResponse = new Response(revised, {
  headers: { "content-type": "text/html; charset=utf-8" },
});
```

Selectors see the original structure, attributes and sibling positions, including at the root. The first matching rule wins. `remove` drops the subtree, `unwrap` drops its surrounding tags, and `replaceText` replaces descendants with escaped text. Attribute edits can accompany `replaceText`. They remove duplicate occurrences and append each replacement once. Values are escaped in Blood. Unmatched text, attribute quoting, comments and incomplete trailing markup keep their original spelling after decoding.

Empty rules copy the decoded input. Each supplied rule needs an action. Invalid selectors raise `SyntaxError`. Conflicting actions and invalid attribute names raise `TypeError` on reading. Unwrapping a raw or escapable raw-text element could turn text into markup and is rejected. Replacing text in a void or raw-text element is rejected too. Title and textarea accept escaped text. Transformations preserve any unedited HTML, including unsafe attributes or scripts. Use a dedicated sanitizer for untrusted HTML. `cleanHtml` retains its own buffered removal and consent policies.

## Where web and email processing meet

Choose the entry point from the source of the document. For a URL response use the web extractor. For an HTML MIME part use the mail parser. Both may contain tables, inline styles, quoted conversations or no client markers at all. Guessing from these patterns can erase authored text or change output after a stream has already started. This package never chooses a medium automatically.

| Responsibility | Shared HTML layer | Web consumer | Mail consumer |
| --- | --- | --- | --- |
| Input | Decoded UTF-8 fragments or a complete source | Page URL, charset, Response or stream | MIME part and optional sender, subject and thread context |
| Structure | Tokenization, attribute ranges and raw-text delimiters | Extraction frames, selected element records or a preorder AST | Fragment walker, synthetic table bodies, quote and formatting frames |
| Interpretation | Source offsets and HTML syntax | URLs, metadata, resources, visibility and normalized page text | Authored replies, inline replies, signatures, forwarded messages, links and history |
| Output | Lexical ranges or structural events | Requested fields and Markdown | Sections with evidence or an editable mail document |

A mail parser can depend on [htmlwalk](BLOOD.md) to receive structural events, or call `htmlwalk.ranges(source)` for a complete message and read only the required attributes. The mail application owns MIME decoding and client-specific rules for signatures, forwards and quoted replies.

The web parser and the optional mail walker share the lexical layer. They have separate element stacks. `implicitTbody` controls HTML table structure, independently of message type. For example, an email archive served on a website is still a web page.

## MailBodyStructure and custom rules

Preserve the whole original message, including history, signatures and attachments. Use a semantic HTML tree for editing and keep application-specific classifications in a separate list. Parse MIME boundaries and transfer encoding in the mail layer before supplying an HTML part. Do not feed HTML entity-decoded text through a second decoder.

```js
import { annotateAst, parseAst } from "@citation-media/html-parser";

export async function inspectMail(input, url) {
  const ast = await parseAst(input, { url, implicitTbody: true });
  const candidates = annotateAst(ast, {
    history: '.gmail_quote, blockquote[type="cite" i]',
    signature: ".gmail_signature, .moz-signature",
    replyHeader: "#divRplyFwdMsg",
  });
  return { ast, candidates };
}
```

These are candidates for the mail consumer. A Gmail wrapper can contain a forward or a new inline reply. A quotation can be authored content. Inspect adjacent lines and nested elements before classifying a range.

Each hit contains `rule`, `startNode` (inclusive), `endNode` (exclusive), `parent` and `previousSibling`. The latter two are element indices or null. Hits include nested and overlapping matches, in document order, without the sample cap on `select`. Apply application precedence before hiding anything. To avoid rendering a quoted reply twice, skip a selected subtree by advancing to its end. To identify a signature separator across inline tags, walk text nodes within the candidate, retaining a mapping to node indices and local offsets. Keep unmatched text available. Recompute ranges after structural edits. No callback runs per node across the JS/Wasm boundary.

For an all-Blood consumer, use `htmlparser.annotate_ast(ast, selectors)?` on an existing typed tree. For a single pass, compile the `htmlwalk` and `htmltokens` workspace packages into the same module as the mail consumer. Push a frame on every open, consume text from `value`, and pop every close except unmatched closes, including synthetic closes. Discard partial results on `failed` or `depth_exceeded`. Keep source byte ranges alongside the original. Mail-specific reply history, quote collapsing, signatures and rich formatting stay in that consumer. Generic web Markdown and visible text have different layout rules.

## Memory and errors

For an HTTP API, start with `parseHtmlJsonStream`. It returns one valid JSON value without building the complete JavaScript string or object. Use `streamHtmlPages` with NDJSON for independent records. Existing object APIs keep their return types.

- **Early output.** A text-only request with the standard visibility policy or a Markdown-only request can emit content before input ends. So can `streamMarkdown`, `streamHtmlTokens` and `transformHtmlStream`. Decoding can wait for a BOM or up to the first 1,024 bytes. Output follows reader demand. Cancellation reaches the input reader.
- **Lookahead.** A Markdown code fence, open link label, unresolved backslash escape or pending whitespace may delay output. Large tokens, structural recovery and the largest individual replacement can use extra memory. Markdown limits apply after normalization.
- **Positions.** With `positions: true` the parser counts text as it arrives, even for one long text node. Combine `text: {maxLength: 0}` and `images: true` to place images without retaining all the visible text. The separate `sourceLocations` option keeps offsets and line information.
- **Scripts.** Hydration detection alone keeps up to 3,000 UTF-8 bytes per inline script and counts its full UTF-16 length. Combining hydration with positions, metadata or Markdown does not require the entire script. Head size counters use UTF-8 bytes. Requesting the AST or executable inline source retains that content. JSON-LD parsing and style extraction have separate limits of 524,288 and 2,000,000 UTF-16 units per block.
- **Aggregates.** Counts, sorted links, context fallback, AST subtree ends and mixed result fields finalize at EOF. The serializer then yields chunks. Retained trees, all unique links, diagnostic indexes and selected records still scale with those values. An unmatched context uses a parallel fallback until the first match.

The shared Wasm instance is initialized on the first synchronous operation. Async object and string APIs reuse it when a complete body fits one adapter fragment. Larger bodies replay the first two fragments into the incremental reader. The streaming APIs skip that lookahead.

The synchronous boundary limits input plus result and configuration to 48 MiB. Cleaning and custom visibility callbacks still buffer a page. The incremental path releases consumed input and has no whole-document byte limit. In both recovery modes the parser retains events for an unfinished outer table or a block that might move across a formatting element. Even a text-only stream can pause and use memory proportional to that section until it closes or input ends. Pending incomplete tags, declarations and unusually long numeric references on the visible-text path have a 4 MiB guard. Each stream has a private Wasm instance. Use a lazy iterable for page batches and cancel when finished. Reader errors can arrive after HTTP headers. An incomplete JSON object or array should be discarded. Check each complete NDJSON line independently.

See [the AST format and streaming examples](AST.md) and the [TypeScript declarations](https://github.com/Citation-Media/html-parser/blob/v0.11.0/src/index.d.ts) for the full TypeScript shapes.
