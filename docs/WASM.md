# Using parser.wasm directly

The npm subpath `@citation-media/html-parser/parser.wasm` and the `parser.wasm` asset of a matching [GitHub release](https://github.com/Citation-Media/html-parser/releases) contain the same bytes. Compare the file with `SHA256SUMS` from that release. Keep a copy of the bundled license notices when redistributing the binary.

This is a freestanding wasm32 library with an exported memory and zero imports. A host needs a WebAssembly runtime with SIMD and bulk memory. There is no JavaScript engine, WASI, filesystem, network or host callback requirement. Pin the version when using this low-level ABI. Most JavaScript applications should use the [typed API](API.md), which handles allocation, validation, streaming, errors and cancellation.

## A complete call without JavaScript

Save this example beside `parser.wasm`. It uses Python with the `wasmtime` package. The same pointer protocol works from any compatible host.

```python
import json
from wasmtime import Instance, Module, Store

store = Store()
module = Module.from_file(store.engine, "parser.wasm")
assert not module.imports
exports = Instance(store, module, []).exports(store)
exports["__wasm_call_ctors"](store)
memory = exports["memory"]


def parse(data, options):
    config = json.dumps(options).encode()
    size = 4 + len(data) + len(config)
    base = exports["blood_alloc"](store, size, 16)
    if base == 0:
        raise MemoryError("input allocation")
    start = base + 4
    arg = start + len(data)
    memory.write(store, data, start)
    memory.write(store, config, arg)
    # A trap raises here and retires the instance. Drop it without freeing.
    n = exports["parse"](store, start, len(data), arg, len(config), base, 1)
    output = b""
    if n > 0:
        result = int.from_bytes(memory.read(store, base, base + 4), "little")
        output = memory.read(store, result, result + n)
        exports["blood_free"](store, result, n)
    exports["blood_free"](store, base, size)
    if n <= 0:
        raise ValueError(f"parse returned {n}")
    return json.loads(output)


options = {"url": "https://example.org/", "markdown": True}
print(parse(b"<h1>News &amp; notes</h1>", options)["markdown"])
```

The result is `# News & notes`. Reuse an instance for sequential calls. Drop it after a trap. Every later call, including `blood_alloc` and `blood_free`, traps as well. Never use a suspended instance for another document.

## Loading the binary from npm

In Wrangler, import a compiled module and instantiate it with no imports.

```js
import parser from "@citation-media/html-parser/parser.wasm";

const { exports: wasm } = new WebAssembly.Instance(parser);
wasm.__wasm_call_ctors();
```

In Node, resolve the file directly. This also works without experimental Wasm module flags.

```js
import { readFileSync } from "node:fs";

const url = import.meta.resolve("@citation-media/html-parser/parser.wasm");
const parser = new WebAssembly.Module(readFileSync(new URL(url)));
```

## Buffered ABI

All parameters and status values are 32-bit integers. Pointers are offsets into the exported `memory`. Use little-endian words. Initialize each instance with `__wasm_call_ctors()` once.

1. Allocate with `blood_alloc(byteCount, 16)`. Zero means allocation failed. Reserve one aligned 4-byte result slot and space for the input and configuration.
2. Write input bytes and UTF-8 JSON. Call `parse(inputPtr, inputBytes, configPtr, configBytes, resultSlotPtr, 1)`. The last argument counts 32-bit slots.
3. A positive return value gives the result length in bytes. Read the result pointer from the slot and copy exactly that many bytes of UTF-8 JSON. Memory can grow during any call. Reacquire memory views after calling Wasm.
4. Release the result with `blood_free(resultPtr, resultBytes)` and the original allocation with `blood_free(base, byteCount)`. On a negative return only the original allocation needs releasing.

`-1` indicates invalid input or configuration. `-2` indicates a wrong slot count or more than 48 MiB of combined input, configuration and output. `-3` indicates output allocation failure. For extraction, JSON `null` signals an invalid request or a limit, and `false` an unsupported selector. Some helpers legitimately return these values. Validate before consuming a result.

### Configuration

Pass a flat JSON object. The `url` key is required. Use an absolute URL for parsing. Input defaults to UTF-8. For byte decoding set `bytes: true` and optionally pass `encoding` or `contentType`. Fields correspond to the camelCase names of [Blood Options](https://github.com/Citation-Media/html-parser/blob/v0.11.0/pkg/htmlparser/model.blood). The npm adapter expands its nested options into this format.

| Goal | Configuration example |
| --- | --- |
| Extract fields | `{"url":"https://example.org/","links":true,"text":true,"maxLength":5000}` |
| Markdown for a subtree | `{"url":"https://example.org/","markdown":true,"markdownInclude":"main","markdownExclude":"nav"}` |
| Return the bare AST | `{"url":"https://example.org/","operation":"astJson","ast":true}` |
| Project a serialized AST | `{"url":"","operation":"fromAst","markdown":true}` |
| Mark matching subtrees in an AST | `{"url":"","operation":"annotate","select":{"quote":"blockquote"}}` |

The last two operations take UTF-8 [AST JSON](AST.md) as input. An empty URL preserves the stored URL during projection. Use `repairHtml: true` only when recovery is desired. For HTML fragments also set `fragmentHtml: true` and `implicitTbody: true`.

## Streaming ABI

Use `pump` for incremental input and output. The reference loop is in [bridge.js](https://github.com/Citation-Media/html-parser/blob/v0.11.0/src/bridge.js). Keep the same arguments on every resume. Each document needs an exclusive instance until completion. Allocate one block aligned to 16 bytes with four 32-bit state words, 65,536 bytes of suspension stack, a 65,536-byte I/O window, then the configuration. Initialize the words to `[stackStart, windowStart, 0, 0]`. No overlap is permitted.

1. Call `pump(configPtr, configBytes, statePtr, 4, windowStart, 65536)`. When `asyncify_get_state()` is zero the call is complete. Release the block. The return value is `1` on success. Negative codes mean invalid configuration or input (`-1`), a stream limit (`-2`), an unsupported selector (`-4`), or an invalid transform (`-5`).
2. On suspension call `asyncify_stop_unwind()` and reacquire the state and window views. When word 3 is positive, consume that many bytes from the window and set word 2 to zero. Otherwise fill the window with the next input bytes and set word 2 to the number written. Zero input bytes indicate EOF.
3. Call `asyncify_start_rewind(statePtr)` and repeat from step 1. On cancellation drop the suspended instance.

Use the default `parse` operation for JSON, `tokens` for raw token JSON, `markdownStream` for plain UTF-8 Markdown or `transform` with `transforms` for HTML. Stream chunks can split Unicode characters and JSON tokens. Buffer only what the consumer needs. Aggregated results and unfinished markup can retain state until the document ends.
