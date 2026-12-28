# Native Blood packages

The native parser works without Node, npm, Wasm, FFI permissions or host callbacks. Use Blood 0.0.25, the version pinned in this workspace. The compiler's own `html` package supplies character references, attribute checks and escaping. This repository implements the tokenizer, tree construction, extraction, Markdown and rewrites.

## Install from Git

Run the command inside the consuming package.

```sh
blood pkg add github:Citation-Media/html-parser@v0.10.1 --name htmlparser --path pkg/htmlparser
blood check --frozen
```

Keep the generated `package.lock` with the consumer. Use the package path because the repository root is a workspace. You can also pin an exact Git revision. For an unpublished checkout, add `pkg/htmlparser` and `pkg/htmltokens` as members of a local workspace and add `Dep { name: "htmlparser" }` to the consumer's dependencies.

| Package | Use | Dependencies |
| --- | --- | --- |
| `pkg/htmlparser` | Extraction, Markdown, cleaning, typed AST, replay and streaming | `htmltokens` and Blood `html` |
| [`pkg/htmlwalk`](https://github.com/Citation-Media/html-parser/tree/v0.10.1/pkg/htmlwalk) | A consumer-owned stack of HTML elements, events and ranges | `htmltokens` and Blood `html` |
| [`pkg/htmltokens`](https://github.com/Citation-Media/html-parser/tree/v0.10.1/pkg/htmltokens) | Tokenize UTF-8 fragments and inspect source ranges | None |

Only add a smaller package directly if you use its API.

```sh
blood pkg add github:Citation-Media/html-parser@v0.10.1 --name htmlwalk --path pkg/htmlwalk
blood pkg add github:Citation-Media/html-parser@v0.10.1 --name htmltokens --path pkg/htmltokens
```

## Walking SVG and MathML

Both `htmlwalk.ranges(source)` and the incremental `htmlwalk.Walker {}` track SVG and MathML boundaries automatically. The walker reports implicit closes at the first byte of the HTML tag that triggered them. Each close has the same depth as its opening tag.

If a mail renderer hides SVG or MathML, pop its visibility frame on each matched close, including implicit events. In `<svg><path/><p>Keep.</p>`, the SVG closes at the start of `<p>` and the paragraph is visible again. HTML inside `<foreignObject>` stays inside the SVG. Use `htmltokens.Feed` for lexical events without implied closes.

## Custom rules and editing

The AST is ordinary typed data. Annotating a tree returns matching ranges. Both the original content and the choice of which ranges to render remain under the caller’s control.

```blood
namespace app;

test "edit a reply and retain its history" {
    let source = "<main><p>Reply</p><blockquote>History</blockquote></main>"
    let ast = htmlparser.parse_ast(source,"https://example.org/") ?? fail std.NotFound {}
    let rules: Map<str,str> = Map.new()
    rules.insert("quoted","main > blockquote")
    let matches = htmlparser.annotate_ast(ast,rules)?
    assert(matches.len() == 1 && matches[0].start_node == 3 && matches[0].end_node == 5)
    ast.nodes[2].value = .Some("Edited")
    let options = htmlparser.Options { url:"", markdown:true }
    assert(htmlparser.extract_ast(ast,options) == r#"{"markdown":"Edited\n\n> History"}"#)
}
```

Node indexes are zero-based. The end of an element is exclusive. Editing a text value or existing attribute preserves those indexes. If you insert or remove nodes, update the affected ends and recompute annotations. [AST v1](AST.md#version-1-format) describes the format and the difference between decoded nodes and original source.

For lightweight read-only traversal, `htmlparser.parse_tree(bytes)` retains a decoded source and returns borrowed views. For direct JSON, use `htmlparser.run(source, configJson)` or `htmlparser.run_bytes(bytes, options)`. See the [native examples](AST.md#native-blood) for typed projection and incremental input. The [flat option format](WASM.md#configuration) also applies to the JSON configuration.

The Wasm transport lives in its own package. Neither the npm adapter nor the Wasm allocation and suspension protocol is part of native parsing.
