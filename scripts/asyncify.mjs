import { readFileSync, writeFileSync } from "node:fs";

import binaryen from "binaryen";

// Blood's stack owns the streaming decoder, token cursor and collectors.
// Suspend only paths reaching the marker, then implement it in Wasm itself.
// No host callbacks, JSPI, WASI or asynchronous Wasm compilation in Workers.
export const addSuspension = (path) => {
  const m = binaryen.readBinary(readFileSync(path), binaryen.Features.All);
  m.setFeatures(binaryen.Features.All);
  const fn = binaryen.getFunctionInfo(m.getFunctionByIndex(0));
  if (fn.module !== "env" || fn.base !== "blood_yield") {
    throw new Error("Missing Blood yield marker");
  }
  binaryen.setPassArgument("asyncify-imports", "env.blood_yield");
  binaryen.setPassArgument("asyncify-ignore-indirect", "1");
  m.runPasses(["asyncify"]);
  const i32 = fn.results;
  const none = 0;
  m.removeFunction(fn.name);
  m.addFunction(
    fn.name,
    fn.params,
    fn.results,
    [],
    m.if(
      m.call("asyncify_get_state", [], i32),
      m.block(
        null,
        [
          m.call("asyncify_stop_rewind", [], none),
          m.i32.load(8, 4, m.local.get(0, i32)),
        ],
        i32
      ),
      m.block(
        null,
        [
          m.call("asyncify_start_unwind", [m.local.get(0, i32)], none),
          m.i32.const(0),
        ],
        i32
      )
    )
  );
  if (!m.validate()) {
    throw new Error("Invalid resumable Blood module");
  }
  writeFileSync(path, m.emitBinary());
  m.dispose();
};
