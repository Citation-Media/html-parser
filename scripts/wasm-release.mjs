import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";

import binaryen from "binaryen";

// Blood records each trap in a private function per kind. Their arguments
// are a compiler source line and ID, passed from every checked operation.
// Keep the trap kind, the checks and the retirement of the instance.
// The intermediate --symbols build retains both debugging coordinates.
const stripCompilerLocations = (module) => {
  const { i32, none } = binaryen.Type;
  const recorders = [];
  for (let at = 0; at < module.getNumFunctions(); at += 1) {
    const recorder = module.getFunctionByIndex(at);
    const { name, params, results, body } = binaryen.getFunctionInfo(recorder);
    if (!/^__blood_trap_\w+_id$/u.test(name)) {
      continue;
    }
    const coordinates = binaryen.expandType(params);
    assert.ok(coordinates.every((type) => type === i32));
    assert.equal(results, none);
    recorders.push(name);
    binaryen.Function.setBody(
      recorder,
      module.block(null, [
        ...coordinates.map((_, index) =>
          module.local.set(index, module.i32.const(0))
        ),
        body,
      ])
    );
  }
  assert.ok(
    recorders.includes("__blood_trap_bounds_check_id"),
    "Check the trap ABI after updating Blood"
  );
  module.runPasses(["simplify-locals", "dae", "vacuum"]);
};

// Sorted offsets in static tables are particularly expensive under gzip.
// Store adjoining 16-bit differences only in profitable regions. Rebuild
// them once on instantiation. No offsets, data sizes or heap pointers move.
const delta = (bytes, start, end) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = end - 2; at > start; at -= 2) {
    view.setUint16(
      at,
      view.getUint16(at, true) - view.getUint16(at - 2, true),
      true
    );
  }
};
const ranges = (bytes) => {
  const block = 512;
  const found = [];
  for (let at = 0; at + block <= bytes.length; at += block) {
    const source = bytes.subarray(at, at + block);
    const trial = new Uint8Array(source);
    delta(trial, 0, block);
    // Allow room for the initializer and loss of cross-block compression.
    if (deflateRawSync(source).length - deflateRawSync(trial).length < 85) {
      continue;
    }
    const last = found.at(-1);
    if (last?.end === at) {
      last.end += block;
    } else {
      found.push({ end: at + block, start: at });
    }
  }
  return found;
};

const restore = (module, start, end) => {
  const { i32, local } = module;
  const get = (index) => local.get(index, binaryen.Type.i32);
  const label = `table${start}`;
  return [
    local.set(0, i32.const(start)),
    local.set(1, i32.const(0)),
    module.loop(
      label,
      module.block(null, [
        local.set(1, i32.add(get(1), i32.load16_u(0, 2, get(0)))),
        i32.store16(0, 2, get(0), get(1)),
        local.set(0, i32.add(get(0), i32.const(2))),
        module.br(label, i32.lt_u(get(0), i32.const(end))),
      ])
    ),
  ];
};

const packTables = (module) => {
  const memory = module.getMemoryInfo();
  if (
    module.getStart() ||
    module.getNumDataSegments() !== 1 ||
    memory.is64 ||
    memory.shared ||
    memory.module
  ) {
    return;
  }
  const { data, offset, passive, name } = module.getDataSegmentInfo(
    module.getDataSegmentByIndex(0)
  );
  if (passive || offset === null) {
    return;
  }
  const bytes = new Uint8Array(data);
  const body = [];
  for (const { start, end } of ranges(bytes)) {
    delta(bytes, start, end);
    body.push(...restore(module, offset + start, offset + end));
  }
  if (body.length === 0) {
    return;
  }
  module.setMemory(memory.initial, memory.max ?? -1, null, [
    { data: bytes, name, offset: module.i32.const(offset) },
  ]);
  const { i32, none } = binaryen.Type;
  module.setStart(
    module.addFunction(
      "restore_tables",
      none,
      none,
      [i32, i32],
      module.block(null, body)
    )
  );
};

export const prepareRelease = (input, output) => {
  const original = readFileSync(input);
  const module = binaryen.readBinary(original);
  try {
    stripCompilerLocations(module);
    packTables(module);
    assert.ok(module.validate());
    writeFileSync(output, module.emitBinary());
  } finally {
    module.dispose();
  }
  return (finalModule) => {
    const before = new WebAssembly.Instance(new WebAssembly.Module(original), {
      env: {
        blood_yield() {
          throw new Error("Unexpected yield during startup");
        },
      },
    });
    const after = new WebAssembly.Instance(finalModule);
    assert.ok(
      Buffer.from(before.exports.memory.buffer).equals(
        Buffer.from(after.exports.memory.buffer)
      ),
      "Release build changed initial Wasm memory"
    );
    return after.exports;
  };
};
