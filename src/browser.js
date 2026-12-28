// Load once at import so the synchronous API remains available in browsers.
const response = await fetch(new URL("parser.wasm", import.meta.url));
if (!response.ok) {
  throw new Error(`Failed to load parser.wasm (HTTP ${response.status})`);
}
const compiled = await WebAssembly.compile(await response.arrayBuffer());
export const parserModule = () => compiled;
