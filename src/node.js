import { readFileSync } from "node:fs";

let compiled;
export const parserModule = () => {
  compiled ??= new WebAssembly.Module(
    readFileSync(new URL("parser.wasm", import.meta.url))
  );
  return compiled;
};
