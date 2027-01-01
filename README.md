# @citation-media/html-parser

Extract structured data, stream JSON, render Markdown or edit an HTML syntax tree. The parser is written in [Blood](https://github.com/anomalyco/blood) and runs natively or as a standalone WebAssembly module. Choose the fields you need. Most extractions never build a tree.

| Environment | How to use it |
| --- | --- |
| Node.js 22+ or Cloudflare Workers | `npm install @citation-media/html-parser`. Includes ESM, TypeScript declarations and the compiled Wasm. Zero runtime or peer npm dependencies. |
| Native Blood | `blood pkg add github:Citation-Media/html-parser@v0.11.0 --name htmlparser --path pkg/htmlparser`. See the [Git packages](docs/BLOOD.md). |
| Another Wasm host | Download `parser.wasm` from the [release](https://github.com/Citation-Media/html-parser/releases) or resolve `@citation-media/html-parser/parser.wasm`. The [binary interface](docs/WASM.md) requires no host imports, JavaScript or WASI. |

The npm entry point uses a JavaScript adapter for module loading, typed options, byte transfers and Web Streams. Node loads the sibling binary on first use. Wrangler imports a compiled Wasm module directly. Browser bundlers need package import conditions, top-level await and a way to serve `parser.wasm` beside the output module. When a bundler leaves the asset URL intact, copy `node_modules/@citation-media/html-parser/dist/parser.wasm` to that location. All targets require WebAssembly SIMD.

## Parse a page

```ts
import { parseHtml } from "@citation-media/html-parser";

const response = await fetch("https://example.org/");
const page = await parseHtml(response, {
  url: response.url,
  links: { kinds: ["internal"], resources: false },
  images: true,
  headings: true,
  markdown: { include: "main", exclude: "nav, .promotion" },
});
```

Pass a string, a `Uint8Array`, a `Response` or a readable stream of strings or bytes. `parseHtmlSync` accepts strings and byte views. `url` resolves relative links. The result includes only requested fields. A missing image alt is `null` and an empty alt is `""`.

- [Field reference](docs/EXTRACTION.md) covers URLs, metadata, head diagnostics, forms, CSS, hydration, visibility and cleaning.
- [API reference](docs/API.md) lists all exports, Markdown options, selector rules, memory behavior and errors.
- [Streaming and trees](docs/AST.md) explains JSON, raw events, edits, storage and replay.

## Stream an API response

Return `parseHtmlJsonStream` directly as the body of a `Response`. This avoids creating a large JavaScript object or string. In this Worker the request body contains HTML.

```js
import { parseHtmlJsonStream } from "@citation-media/html-parser";

export default {
  fetch(request) {
    const body = parseHtmlJsonStream(request.body ?? "", {
      url: request.url,
      links: true,
      meta: true,
      text: { maxLength: 20_000 },
    });
    return new Response(body, {
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  },
};
```

For many pages use `streamHtmlPages(pages, { format: "ndjson" })`. Use `streamMarkdown` for Markdown, `streamHtmlTokens` for the spelling of tags and comments, or `transformHtmlStream` for HTML edits. `parseHtmlJson` and `parseHtmlJsonSync` return complete JSON strings.

Streaming honors backpressure. Text, Markdown and raw tokens can arrive before input ends. Sorted links, mixed projections and trees can retain state until EOF. Buffered Wasm calls have a combined 48 MiB limit. `cleanHtml` and custom visibility callbacks buffer the page. See [memory limits](docs/API.md#memory-and-errors).

## Add rules to the AST

```ts
import {
  annotateAst,
  extractFromAst,
  parseAstSync,
} from "@citation-media/html-parser";

const tree = parseAstSync("<p>Reply</p><blockquote>Earlier</blockquote>", {
  url: "https://example.org/",
});
const ranges = annotateAst(tree, { history: "blockquote, .gmail_quote" });
const reply = tree.nodes[1];
if (reply?.type === "text") reply.value = "Edited";
const result = extractFromAst(tree, { text: true, markdown: true });
```

Rules return named, half-open node ranges and leave the content intact. A consumer can inspect or edit the tree and produce new outputs without parsing HTML again. [MailBodyStructure](docs/API.md#mailbodystructure-and-custom-rules) can apply its own rules for replies, quotations and signatures. Keep the original source for exact spelling and evidence.

## Audit or recover markup

Structural recovery is opt-in. For a site audit use `diagnostics: "detailed"` with `sourceLocations: true`. For reading malformed pages use `repairHtml: true`, or `repairHtml: "fragment"` for snippets in ordinary flow content. The [recovery modes](docs/API.md#html-recovery) cover a subset of browser tree construction. This library does not execute scripts, compute CSS layout, parse MIME or sanitize untrusted HTML.

The native Blood walker [tracks SVG and MathML boundaries](docs/BLOOD.md#walking-svg-and-mathml) automatically. It reports implicit closes at the original byte offsets so a consumer can keep the following HTML visible.

## Upgrade from 0.9

Remove the converter peer dependency if your application only needed it for this parser. Replace Markdown plug-ins with [declarative options](docs/API.md#markdown-options) or AST rules. The built-in head checker supports a defined subset of rules. `cleanHtml` now runs in Node and Workers. The byte decoder covers UTF-8, UTF-16LE/BE and Windows-1252 including Latin-1. Decode other charsets before parsing. See the [changelog](CHANGELOG.md).

## Develop and release

Development uses Node 24, Blood 0.0.30, Clang and `wasm-ld`. The [workspace](workspace.blood) pins Blood. The npm package needs no compiler after installation.

```sh
npm ci
npm run check
npm test
npm run test:blood
npm run bench
npm run release:prepare
```

`npm ci` builds `dist/`. Rebuild with `npm run build` after editing Blood, the Wasm interface or the adapter. The [benchmark](bench/README.md) runs native Blood and local Wrangler. `npm run release:prepare` builds, checks both runtimes, installs from a local Git fixture, tests the packed archive and writes artifacts to `release/`. It performs no publication.

Update the npm and Blood package versions together with `CHANGELOG.md`. A matching `v*` tag pushed to GitHub triggers [release.yml](.github/workflows/release.yml). It publishes the tested archive to npm via trusted publishing, then attaches that archive, `parser.wasm`, licenses and SHA-256 checksums to the GitHub release. The Git tag also identifies the native Blood sources.

## License

[MIT](LICENSE). Third-party notices are in [licenses](https://github.com/Citation-Media/html-parser/tree/v0.11.0/licenses).
