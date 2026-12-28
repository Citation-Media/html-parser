# Local benchmark

`npm run bench` builds the production Wasm and native Blood executable. It measures the same five generated documents in both runtimes. Pass `npm run bench -- /path/to/pages` to use a directory of UTF-8 `.html` files instead. The Worker runs locally in Wrangler.

The report in `bench/dist/ast-results.json` contains the samples. Each console total sums per-document medians in milliseconds. Use a single machine for paired comparisons. Worker measurements include the local HTTP round trip amortized over a batch. Native samples time the operation in the benchmark process.

| Mode | Work |
| --- | --- |
| `direct` | Parse and render Markdown |
| `together` | Extract all configured fields including Markdown |
| `json` | Build an AST, serialized to JSON natively or loaded in JS in the Worker |
| `reuse` | Render Markdown from a previously parsed tree |
| `typed` | Construct an editable native Blood AST |
| `raw`, `stringify` | Compare Worker JSON output with constructing an object and serializing it |
| `stored` | Render Markdown from a stored AST string in the Worker |

The Worker compares direct extraction and both AST replay paths before timing. The native executable and its input files live in a temporary directory removed on exit.

For an additional per-file Node measurement use `node --expose-gc bench/parse.mjs /path/to/pages` after `npm run build`. Its heap sample covers JavaScript memory only. See [the historical comparison](COMPARISON.md) for the scope of earlier measurements.
