import module from "@citation-media/html-parser/parser.wasm";

import { consume } from "./consumer.mjs";

export default {
  async fetch() {
    const { exports } = new WebAssembly.Instance(module);
    exports.__wasm_call_ctors();
    return Response.json({
      imports: WebAssembly.Module.imports(module),
      result: await consume(),
    });
  },
};
