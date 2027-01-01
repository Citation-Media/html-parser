# htmlwalk

`htmlwalk` exposes a native Blood traversal of a document or fragment. It uses [htmltokens](../htmltokens/README.md) for scanning and Blood's `html` package for entity decoding. There is no DOM, host capability, URL handling, content filter or selector dependency.

From the consuming package, run `blood pkg add github:Citation-Media/html-parser@v0.12.0 --name htmlwalk --path pkg/htmlwalk`. Commit the generated `package.lock`. For a local workspace add this directory and `pkg/htmltokens` to its members and add `Dep { name: "htmlwalk" }` to the consumer.

## Reading events

Use one walker per document. Push valid UTF-8 strings and drain `next()` through `.None` after every push. The last push sets `final` to true and can contain an empty string. A complete document can go in a single final push. Each returned event owns its strings and attributes, so consumers can retain individual events across pushes.

```blood
pub fn first_text(chunks: Vec<str>) -> Option<str> {
    let w = htmlwalk.Walker {}
    let first: Option<str> = .None
    for chunk in chunks {
        w.push(chunk,false)
        while w.next() is .Some(e) {
            if e.kind == "text" && first.is_none() { first = .Some(e.value) }
        }
        if w.failed { return .None }
    }
    w.push("",true)
    while w.next() is .Some(e) {
        if e.kind == "text" && first.is_none() { first = .Some(e.value) }
    }
    if w.failed { return .None }
    first
}
```

Check `w.failed` after every drain, including the final one. Discard partial results after a failure. The default limit is 1,024 open elements, including synthetic elements. Set `htmlwalk.Walker { max_depth:256 }` for a lower bound. Crossing the configured limit sets both `failed` and `depth_exceeded` and stops traversal. Other failures include pushing after the final chunk and exceeding the feed's 4 MiB limit on a pending incomplete tag or declaration.

## Event contract

| Field | Meaning |
| --- | --- |
| `kind` | `open`, `text`, `close`, `declaration` or `incomplete`. Declarations include comments and doctypes. An unfinished tag produces `incomplete` at EOF. |
| `start_byte`, `end_byte`, `raw` | Absolute, half-open UTF-8 source range and exact source slice, including delimiters. Concatenate the raw fields of a successful walk to recover the input. |
| `tag`, `name_start`, `name_end` | ASCII-lowercase tag and absolute range of its original spelling on explicit opens and closes. Name offsets are zero for synthetic events and non-tags. |
| `attributes` | Ordered opening attributes including duplicates. Each has a lowercase `key`, entity-decoded `value`, and undecoded `raw` value without quotes. Bare attributes have empty values. The enclosing event retains exact spelling and quoting. |
| `value` | Text with character references decoded, except CDATA and raw HTML text such as script and style. Whitespace, including the first newline in a preformatted element, is preserved. Empty for other event kinds. |
| `depth` | Number of parent elements. An opening tag and its matching close have equal depth. Top-level elements have depth zero. |
| `implicit` | A synthetic event with empty raw content and a zero-width source range at the insertion point. |
| `unmatched` | An explicit closing tag without a corresponding open element in scope. It retains its raw range and does not pop the stack. |

For a tree consumer, push every open, pop every close except unmatched closes, and attach remaining events at the current depth. Void elements immediately emit an implicit close. A trailing slash on a nonvoid HTML opening tag leaves the element open. Self-closing SVG and MathML descendants are recognized. A row directly inside a table opens an implicit `tbody`, which closes before the next section or at the table end. Elements still open at EOF close implicitly in reverse order.

The walker handles common omitted paragraph, list, option, heading and table ends, misnested closes and template boundaries. It preserves source order. Full browser tree construction, foster parenting and formatting-element reconstruction are outside its scope.

Text events span chunk boundaries until markup or EOF. Very long runs are split into blocks of at most 64 KiB at scalar boundaries, keeping ordinary named and numeric references together. A single numeric reference longer than a block can be split. For a lower-level view with lexical ranges and no implied nodes, use `htmltokens.Feed`.

Run `blood test -k htmlwalk` from the workspace to exercise split positions, raw text, explicit and implied closes, nested tables, malformed tags and limits.

## SVG and MathML boundaries

The same rules apply automatically to `htmlwalk.Walker {}` for chunks and `htmlwalk.ranges(source)` for a complete input.

When an HTML tag exits unclosed SVG or MathML, the walker emits one implicit close per open foreign element, innermost first. Each close has the depth of its opening tag and a zero-width range at the first byte of the triggering tag. The original tag follows. A later unmatched end tag keeps its source range. A stray `</p>` or `</br>` can trigger these closes without generating a missing opening tag.

For example, `<svg><path/><p>Keep.</p>` closes the path at byte 12 and the SVG at the same byte before opening a top-level paragraph. Inside `<svg><foreignObject><p>Drawing</p></foreignObject></svg>` the paragraph remains at depth two. Integration points also include SVG `desc` and `title`, MathML text elements and HTML-encoded `annotation-xml`. HTML children there use HTML rules for self-closing slashes.

## Integrating a mail parser

Compile the consumer, `htmlwalk` and `htmltokens` into one native program or Wasm module. Keep one walker and one stack of domain frames per message. A frame can track the current quote, signature, reply, list, table or formatting context.

1. For each open event, inherit the parent state, apply application rules to the tag and attributes, and push a frame. Include synthetic table bodies.
2. Append text from `value` once. Record the original `raw` range separately when exact reconstruction matters. Let the mail renderer choose whitespace, line breaks, script exclusion and history visibility.
3. For each close with `unmatched == false`, finalize and pop a frame, including implicit closes. Retain unmatched markup in the source map only.
4. Drain the final events. Discard partial output on `failed` or `depth_exceeded`. Return one document or batches of results across the Wasm boundary. No per-token JavaScript callbacks are needed.

Keep the original message immutable. Store annotations and the visible reply separately. Rules that recognize signatures across text nodes or continue formatting across invalid markup belong in the consumer. UTF-8 source offsets, UTF-16 text offsets and preorder node indices are different coordinate systems.

## Selective reads from a complete source

When the entire decoded input is available, `let w = htmlwalk.ranges(source)` moves it into the walker. Drain `w.next()` without pushing. The same events retain normalized tag names, decoded text, flags and absolute ranges. Their `raw` strings and `attributes` arrays are empty. Read `w.feed.src[e.start_byte..e.end_byte]` for source spelling. For explicit opens only, use `htmltokens.attribute(w.feed.src[e.name_end..e.end_byte-1],"href")` for one raw value. This skips allocation and decoding of unused attributes. Decode a selected value in attribute context before using it as text. Use the default walker for chunked input or owned copies of every attribute.

The range profile emits a complete lexical text node in one event, even above 64 KiB. It can therefore allocate a decoded string as large as the node. The default streaming profile keeps its bounded text blocks and avoids splitting CRLF between events. Consumers of the streaming profile should still coalesce adjacent text events when they represent a single editable field.
