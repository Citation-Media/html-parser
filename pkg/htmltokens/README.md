# htmltokens

This Blood package reads tag names, attributes, text and declarations as UTF-8 byte ranges. It has no package dependencies, FFI or host capabilities. Use it when your application owns the meaning of the markup and needs neither a document tree nor URL handling.

From the consuming package, run `blood pkg add github:Citation-Media/html-parser@v0.10.1 --name htmltokens --path pkg/htmltokens`. Commit the generated `package.lock`. For a local workspace add this directory to its members and add `Dep { name: "htmltokens" }` to the consumer.

```blood
pub fn first_href(src: str) -> Option<str> {
    let cursor = htmltokens.Cursor {}
    while cursor.at < src.len() {
        let t = cursor.next(src) ?? break
        if t.kind != htmltokens.OPEN && t.kind != htmltokens.EMPTY { continue }
        if !std.text.eq_ignore_ascii_case(src[t.start..t.end],"a") { continue }
        let attrs = src[t.end..t.after-1]
        if htmltokens.attribute(attrs,"href") is .Some(value) {
            return .Some(value.to_owned())
        }
    }
    .None
}
```

- Start a fresh cursor for each input. Pass the same complete string to each call. The cursor reads one token at a time without retaining a token list. It does not accept successive network chunks.
- Every range is half-open. For `OPEN`, `CLOSE` and `EMPTY` the slice `start..end` contains the name in its original case. `after` points just past the closing angle bracket. `EMPTY` means an explicit self-closing slash. Ordinary HTML void elements can produce `OPEN`.
- For `TEXT`, `DECL` (including comments) and `INCOMPLETE` the range contains the entire token. The last event for an unfinished tag is `INCOMPLETE`. A truncated comment is a declaration through EOF. Script and other raw text use matching end-tag delimiters.
- `attribute` searches a raw attribute slice case-insensitively. It returns the first value, `.Some("")` for a bare or empty attribute and `.None` if missing. The borrowed value keeps entity references as written. Callers decide when to decode.
- `Cursor.next_bytes` accepts a byte slice. The parser uses `Cursor.batch` to reuse an empty tape with a target word count. A single tag can cross the target to keep its attributes together. Callers must decrease the remaining budget and clear the tape between batches. Cleaning uses `tokenize` to fill an initially empty vector of four-word records in the same scan. Set a nonzero word limit divisible by four. Discard the vector on failure. This mode drops unfinished tags and can omit declarations.

This layer performs lexical scanning. Consumers own element nesting, implied end tags, entity decoding, layout decisions, URL policy and sanitization.

## Incremental input

For network fragments use a fresh `htmltokens.Feed {}` per document. Pass decoded UTF-8 to `feed.push(chunk, final)`. Drain `feed.next()` to `.None` before the next push. Finish with `final = true`, even for empty input. Discard the result if `feed.failed` is set. Never reuse a finished feed.

Token indices refer to the current `feed.src`. Save `feed.base + feed.begin` and `feed.base + token.after` for the complete absolute range. Copy any slices that must outlive the next push. Adjacent text fragments may belong to one logical text node. The feed carries a possible raw end tag, or up to 4 MiB of an incomplete tag or declaration. The caller chooses the chunk size. A whole unbounded string passed in one push still consumes memory.

`Cursor.opaque_datalist` is off by default. The default audit extractor and source-backed tree enable it for compatibility. Both repair modes parse datalist children. Lexical consumers and [htmlwalk](../htmlwalk/README.md) see child elements. Use `Cursor.diagnostics` to include incomplete tags in batch records.

## Fragments and foreign content

`htmltokens.fragment(state, last_start_tag)` initializes a cursor for a fragment that starts inside an element. Pass an empty string when there is no previous start tag. The last tag is matched ASCII case-insensitively. A matching closing tag returns the cursor to `.Data`. The available states are `.Data`, `.Rcdata`, `.Rawtext`, `.Script`, `.Plaintext` and `.Cdata`. The scanner keeps character references literal in the source ranges. A semantic consumer decodes them in Data and RCDATA only.

```blood
let cursor = htmltokens.fragment(.Rcdata,"textarea")
let feed = htmltokens.Feed { cursor:cursor }
```

Inside SVG or MathML, a case-sensitive `<![CDATA[` starts a CDATA section. The opening and closing delimiters produce separate `DECL` tokens. The interior yields `CDATA` tokens whose raw slices contain unescaped text, even when they look like tags or character references. The feed can release text before the closing delimiter and retains at most two trailing brackets. At EOF it emits any remaining text, including partial delimiters. The cursor tracks transitions at SVG and MathML integration points. HTML children use HTML text and CDATA rules. Setting `repair_html` also handles HTML tags that break out of foreign content. Arbitrary malformed nesting can still differ from the browser tree builder.

For a fragment, `Cursor.initial` is the mode of the surrounding element. It defaults to `.Html`. Use `.Svg` or `.Math` for ordinary foreign parents, `.SvgPoint` for SVG foreignObject, desc and title, and `.MathPoint` for mi, mn, mo, ms and mtext. Use `.HtmlAnnotation` for annotation-xml with an HTML or XHTML encoding and `.Annotation` for other encodings. `child_space(parent, lowercase_tag, encoded)` computes the mode from the parent and element. The context does not create an extra node that an end tag in the fragment can close.
