# Choosing an output with the Blood parser

Use the [API guide](API.md) to choose between extraction, raw events, streaming and stored trees. [Blood consumers](BLOOD.md) can work with typed trees directly.

## A Worker that returns JSON

```js
import { parseHtmlJsonStream } from "@citation-media/html-parser";

export default {
  fetch(request) {
    const json = parseHtmlJsonStream(request.body ?? "", {
      url: request.url,
      headings: true,
      links: true,
      markdown: { mainOnly: true },
    });
    return new Response(json, {
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  },
};
```

Use a request with an HTML body. The JSON methods expose Blood's serialized result, skipping the JavaScript object conversion. Passing that string to `Response.json` would encode it again. Both synchronous and async HTML methods accept strings and `Uint8Array` views. The async functions can also take a `Response` or a readable stream of strings or bytes. Stream inputs are decoded and parsed incrementally. See [runtime and compatibility limits](API.md#memory-and-errors).

## Stream API responses

Use `new Response(body, { headers: { "content-type": "application/json" } })` with any of the array or single-result streams. Each stream yields UTF-8 bytes. Passing a JSON string or stream to `Response.json` would serialize it again.

```js
import {
  parseHtmlJsonStream,
  streamHtmlPages,
} from "@citation-media/html-parser";

export function page(input, url) {
  const body = parseHtmlJsonStream(input, {
    url,
    markup: true,
    headings: true,
    text: { maxLength: 0 },
    select: { canonical: 'link[rel="canonical"]' },
    selectorStats: true,
  });
  return new Response(body, {
    headers: { "content-type": "application/json" },
  });
}

export function crawl(pages) {
  // Supply an async iterable of { input, options } with a URL per page.
  return new Response(streamHtmlPages(pages, { format: "ndjson" }), {
    headers: { "content-type": "application/x-ndjson" },
  });
}
```

- **One result**. `parseHtmlJsonStream(input, options, { chunkSize })` returns the same JSON as `parseHtmlJson`. Text-only and Markdown-only requests without context or custom visibility can emit escaped content before EOF. Aggregates such as global counts, sorted links, mixed fields and ASTs finalize at EOF. Pulls copy up to `chunkSize` bytes (default 65,536) out of Wasm. There is no full JS string, result object or JSON re-encoding. Requesting an AST retains the complete tree. See the [limits](API.md#memory-and-errors).
- **Many pages**. `streamHtmlPages(pages, { format, chunkSize })` consumes a sync or async iterable in order. The default `"array"` yields one valid JSON array. `"ndjson"` yields one JSON object per line, including a final LF. Consumers can keep complete lines if a later page fails. An error in an array stream can leave incomplete JSON. Page URLs are options for resolution. Request a URL-bearing field or retain input order when correlating responses.
- **Backpressure**. Each output stream owns one Wasm instance. The next page is requested only after the current result drains. Provide a lazy source to avoid retaining all input pages. Cancel the reader when stopping early. This releases the active result, cancels an active input reader and closes the source iterator. External work already pending in an iterator may need its own abort signal. Concurrent streams each require memory. A stream reuses its Wasm capacity across pages, so the largest page affects its high-water mark.
- **Input**. Blood consumes input in fragments. Cleaning and custom visibility callbacks still buffer one page. The bridge rejects mixed chunk types. A byte chunk can split a UTF-8 character. Use a streaming decoder when consuming bytes. Errors during parsing reach the reader, potentially after HTTP headers were sent.

Use `streamMarkdown(input, { url, markdown })` to send UTF-8 Markdown directly. Use `transformHtmlStream(input, { rules })` to copy or edit decoded source without building a tree. See the [rule examples and limits](API.md#stream-markdown-and-rewrite-html).

## Stream a single document as tokens

`streamHtmlTokens(input, { encoding, chunkSize })` accepts the same inputs as extraction. It emits a JSON array incrementally. Even the raw string of one long token can span multiple output chunks. The scanner releases consumed source and retains potential closing delimiters and incomplete tags. The byte decoder can wait for up to 1,024 bytes unless the encoding is known. Each pull resumes the parser in Wasm.

Each `HtmlToken` contains `type`, `start`, `end` and `raw`. The half-open offsets are UTF-8 bytes. Types are `open`, `empty` (explicit slash), `close`, `text`, `declaration` (including comments) and `incomplete`. Concatenating the raw strings reconstructs the decoded document. Byte input can lose a BOM and malformed sequences can be replaced. Source case, entities and script contents are preserved. No HTML repair, hidden filtering or URL resolution is applied. Use an incremental JSON consumer for large arrays. A call to `response.json()` on the receiving side would materialize everything again.

Native Blood callers can create `htmlparser.TokenReader {}` and call `reader.read_json(src)` with the same UTF-8 source until `reader.finished`. Write each returned string to the sink before requesting another. A missing result before completion indicates invalid input.

## Small reports from one pass

```js
const facts = parseHtmlSync(html, {
  url,
  markup: true,
  hidden: "template",
  select: { buttons: "button", frames: "iframe", contact: 'a[href^="tel:" i]' },
  selectorHidden: { frames: "default", contact: "default" },
  selectorStats: true,
  selectLimit: 10,
  markdown: { contentOnly: true, excludeLayout: true, maxLength: 20_000 },
});
```

- `markup: true` reports `markup.microdata` for `itemscope` or `itemtype` attributes and `markup.rdfa` for `typeof` or `vocab`. These are presence signals on parsed elements, including hidden elements. They do not validate or expand vocabularies. Use `structuredData` for JSON-LD.
- `hidden: "template"` marks only templates and their descendants. `selectorHidden` overrides the hidden flag by selector key with either `"template"` or `"default"` (the `hidden: true` rules). Marking a result does not filter it out. Selectors can use a different policy from links and images without a callback or second pass.
- `selectorStats: true` returns `{ matched, truncated }` per selector key. `selectLimit` sets the retained count per key (default and maximum 200). Set it to zero for counts alone. A count of exactly 200 at the default limit is complete. Use `text: { maxLength: 0 }` for the overall text length without its contents.
- `markdown.contentOnly` keeps link labels, drops images and soft hyphens, and omits common hidden, modal, consent and embedded content. It retains `hidden="until-found"`. `keepHidden` keeps explicitly hidden blocks. `excludeLayout` skips navigation and common site headers, footers and sidebars. `maxLength` limits the final content projection in UTF-16 units, with zero meaning unlimited. It does not bound intermediate rendering memory. These three flags require `contentOnly`. `mainOnly` is independent. Simple tables render as Markdown. Nested tables and spans may differ. Use [Markdown options](API.md#markdown-options) to select or skip subtrees with CSS.

For source evidence, request `sourceLocations: true` together with `ast: true`. The ordered source table is outside the tree. A retained start tag can link to its first AST node by `astIndex`. Selected elements can point back through `sourceIndex`. See the [audit example](API.md#site-check-and-source-positions).

## Named AST rules

Use `annotateAst(ast, { quote: "blockquote", signature: ".gmail_signature" })` for element ranges with parent and previous sibling links. See [custom mail rules](API.md#mailbodystructure-and-custom-rules) for preserving and classifying the complete message. The `implicitTbody` parsing option adds table bodies for direct row children. The default tree preserves the previous table shape.

## One parse with editable output

```js
import {
  astToMarkdown,
  astToText,
  extractFromAst,
  parseHtmlSync,
} from "@citation-media/html-parser";

const { ast, links } = parseHtmlSync(
  '<main><a href="docs">Read me</a></main>',
  { url: "https://example.org/", ast: true, links: true }
);
for (const node of ast.nodes) {
  if (node.type === "text") node.value = node.value.toUpperCase();
}
const markdown = astToMarkdown(ast); // [READ ME](https://example.org/docs)
const saved = JSON.stringify(ast);
const text = astToText(saved); // { content: "READ ME", length: 7 }
const fields = extractFromAst(saved, {
  links: true,
  headings: true,
  select: { main: "main" },
});
```

Pass the tree itself or its JSON string to the readers. For storage use `parseAstJsonSync(html, { url })` or `await parseAstJson(input, { url })` to skip the JS object round trip. The combined result of `parseHtmlJsonSync` with `ast: true` wraps the tree in an `ast` field. Extract that field before replay. The original `links` remain unchanged after editing. Readers honor the stored document URL and any `<base>` in the tree. Pass a new `url` to `extractFromAst` to rebase the document. Use Markdown's `origin` for a Markdown-only override. The same renderer handles both paths, including ordered and nested lists, code delimiters and link labels. It accepts declarative filters only and does not implement a complete CommonMark serializer. Treat output from untrusted input as untrusted Markdown.

## Version 1 format

```json
{
  "version": 1,
  "url": "https://example.org/",
  "nodes": [
    { "type": "element", "tag": "main", "end": 3 },
    {
      "type": "element",
      "tag": "a",
      "attributes": [{ "key": "href", "value": "docs" }],
      "end": 3
    },
    { "type": "text", "value": "Read me" }
  ]
}
```

The root holds a forest in preorder. For example, `repairHtml: "fragment"` interprets `<html><body><p>one` as a snippet, so the first node is `p`. In both document modes the explicit wrapper nodes remain. [HTML repairs](API.md#html-recovery) are opt-in. With `repairHtml: true`, `<table>before<tr><td>C</td></tr>after</table>` yields a text node `beforeafter` followed by the table. The parser holds events for pending tables and blocks that might move across formatting elements until the structure resolves or input ends. An element at index `i` owns the nodes in `[i + 1, end)`. Jump to `end` to skip a subtree. A leaf ends at `i + 1`. Iterate without recursion, including for very deep input. Changing text or attribute values preserves the indices. Inserting, deleting or reordering nodes requires updating affected boundaries. Do not mix byte offsets and node indices.

Names are ASCII-lowercased. Attributes retain source order and the first duplicate wins. Elements with no attributes omit the array. Text keeps whitespace and decoded entities. Script, style, iframe, noembed, noframes, xmp and plaintext content keep character references literal. Title and textarea decode references. Outside script, style and noscript, literal CRLF and CR become LF before reference decoding, so `&#13;` still produces a carriage return. Attribute values follow the same newline rule. NUL in tag names, attributes and raw or escapable text elements becomes U+FFFD. With repairs enabled, a single initial LF in pre, listing and textarea is omitted after newline and character reference processing. Readers never reparse text as HTML. Implicit ends, void elements and unfinished nesting follow the same rules as extraction. Comments, declarations, quote style and source offsets are omitted. For source-preserving work, keep the input or the event stream. AST v1 supports extraction and editing a semantic projection.

The tree represents the entire document, even with `context`. It can include hidden content, scripts and private form data. Store it accordingly. No Wasm pointer or page cache survives in the object. The readers reject unknown versions, crossing or invalid boundaries, unknown node types, children on HTML void tags and duplicate attribute names with a `TypeError`. Unsupported selectors throw `SyntaxError`. Cleaning requires source markup and is separate from projection.

### Replaying stored trees

Pass the string from `parseAstJsonSync` or `parseAstJson` directly to `extractFromAst`, `astToText` or `astToMarkdown`. The Wasm reader projects nodes in wire order while checking each subtree end. It avoids materializing a second tree. It still needs the JSON input and the selected output. Reordered or pretty-printed JSON uses the general decoder. Both paths validate the tree and honor edits on the next call.

## Native Blood

`htmlparser.parse_tree(bytes)` builds a read-only tree with one owned, decoded source. Unmodified names and values are ranges within that string. Changed values, including decoded entities, live in a side table. Each preorder entry carries its exclusive end, index of its first attribute and attribute count. This uses the default document mode. Request the editable AST or repairs through `htmlparser.parse_ast`.

```blood
pub fn first_image_alt(input: [u8]) -> Option<str> {
    let tree = htmlparser.parse_tree(input) ?? return .None
    for i in 0..tree.len() {
        if tree.tag(i) != "img" { continue }
        for j in 0..tree.attribute_count(i) {
            if tree.attribute_name(i,j) == "alt" {
                return .Some(tree.attribute_value(i,j).to_owned())
            }
        }
        return .None
    }
    .None
}
```

`tree.tag(i)`, `tree.text(i)` and attribute accessors return borrowed views. Copy values that outlive the tree. A text node has an empty tag. `tree.end(i)` skips a subtree. `tree.to_ast(url)` materializes an independent AST without tokenizing again. Pass the canonical page URL. In the Worker build a standalone, complete AST request can write JSON directly from these ranges. Mixed projections, incremental input and opt-in recovery use the general collector. All paths share the version 1 wire format.

```blood
pub fn project(src: str, url: str) -> Option<str> {
    let tree = htmlparser.parse_ast(src,url) ?? return .None
    let opts = htmlparser.Options { url:url.clone(), markdown:true, links:true }
    .Some(htmlparser.extract_ast(tree,opts))
}
```

`htmlparser.parse_ast(src, url, repair_html, fragment)` defaults to `repair_html = false` and `fragment = .Html`. Native callers reading foreign fragments can also set `fragment` on `htmlparser.stream(opts, fragment)`. Choose the surrounding [tokenizer mode](https://github.com/Citation-Media/html-parser/blob/v0.12.0/pkg/htmltokens/README.md#fragments-and-foreign-content), for example `.SvgPoint` inside SVG desc. This context is external to the tree. AST v1 stores neither namespaces nor a fragment context, so standalone replay cannot infer every foreign root, especially a foreign element with the name of an HTML void element. It retains a typed, owned tree. `htmlparser.extract_ast` borrows it and returns the ordinary result as JSON. It uses the stored URL when the options specify an empty URL. Native callers can also traverse `tree.nodes` directly. Request independent views from the same tree or pass all known options in one call. The general extractor accepts parsed trees only. Use `htmlparser.run` with the original HTML for cleaning.

For incremental input use `let s = htmlparser.stream(opts)`, call `s.push(chunk, final)` with successive valid UTF-8 fragments and check `s.status == 0` after each call. After the final push, drain `s.next()` to `.None` and write each fragment before requesting another. For raw traversal and custom collectors use [htmlwalk](https://github.com/Citation-Media/html-parser/blob/v0.12.0/pkg/htmlwalk/README.md). For lexical spans without a nesting stack use [htmltokens.Feed](https://github.com/Citation-Media/html-parser/blob/v0.12.0/pkg/htmltokens/README.md#incremental-input).

For early Markdown use `htmlparser.stream(htmlparser.Options {url, operation:"markdownStream"})`. After each push, including the final one, take `s.take_markdown()` once. It returns an empty string while a decision is pending. For a streaming HTML edit, create `htmlparser.transformer(rules)?`, push valid UTF-8 fragments with the final flag, drain `next()` to `.None` before every subsequent push and check `status`. The [Worker API guide](API.md#stream-markdown-and-rewrite-html) describes the shared rule semantics.
