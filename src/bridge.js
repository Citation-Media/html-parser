import { parserModule } from "#parser-module";

import { transfer } from "./transfer.js";

// Workers supplies a compiled module. A call has no awaits or host imports,
// so requests can share the instance without sharing live parser state.
export const instantiate = () => {
  const { exports } = new WebAssembly.Instance(parserModule());
  exports.__wasm_call_ctors();
  return exports;
};
let shared;
const encoder = new TextEncoder();
export const linearBytes = () => shared?.memory.buffer.byteLength ?? 0;
const synchronous = () => {
  shared ??= instantiate();
  return shared;
};

export const invoke = (
  html,
  options,
  raw = false,
  instance = synchronous()
) => {
  try {
    return transfer(instance, html, options, raw);
  } catch (error) {
    if (instance === shared && error instanceof WebAssembly.RuntimeError) {
      shared = undefined;
    }
    throw error;
  }
};

// One private instance per response. Cancellation drops the suspended
// instance, never returning an unfinished Blood stack to another request.
export const pump = async function* pump(wasm, source, options, chunkSize) {
  const config = encoder.encode(JSON.stringify(options));
  const capacity = 65_536;
  let offset = 0;
  const stack = 65_536;
  const size = 16 + stack + capacity + config.length;
  const ptr = wasm.blood_alloc(size, 16);
  if (!ptr) {
    throw new RangeError("Cannot allocate Blood stream");
  }
  const io = ptr + 16 + stack;
  const arg = io + capacity;
  new Uint32Array(wasm.memory.buffer, ptr, 4).set([ptr + 16, io, 0, 0]);
  new Uint8Array(wasm.memory.buffer, arg, config.length).set(config);
  for (;;) {
    const result = wasm.pump(arg, config.length, ptr, 4, io, capacity);
    if (!wasm.asyncify_get_state()) {
      wasm.blood_free(ptr, size);
      if (result === -5) {
        throw new TypeError("Invalid transformation rule or target element");
      }
      if (result === -4) {
        throw new SyntaxError("Unsupported selector");
      }
      if (result === -2) {
        throw new RangeError("Blood token exceeds stream limits");
      }
      if (result !== 1) {
        throw new RangeError("Invalid parser configuration");
      }
      return;
    }
    wasm.asyncify_stop_unwind();
    const state = new Uint32Array(wasm.memory.buffer, ptr, 4);
    const { 3: n } = state;
    if (n) {
      for (let at = 0; at < n; at += chunkSize) {
        yield new Uint8Array(
          wasm.memory.buffer,
          io + at,
          Math.min(chunkSize, n - at)
        ).slice();
      }
      state[2] = 0;
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Dispatch string and byte iterator inputs at the Wasm boundary.
    } else if (typeof source === "string") {
      // Fill the borrowed input window directly. Bound the substring even on
      // engines that copy it and leave headroom for the first JSON prefix.
      // encodeInto stops before a partial UTF-8 scalar. One extra input unit
      // keeps the last possible surrogate pair intact at the slice boundary.
      const limit = offset ? capacity : capacity - 32;
      const { read, written } = encoder.encodeInto(
        source.slice(offset, offset + limit + 1),
        new Uint8Array(wasm.memory.buffer, io, limit)
      );
      offset += read;
      state[2] = written;
    } else {
      // oxlint-disable-next-line no-await-in-loop -- Resume when the parser requests more input.
      const { value } = await source.next();
      if (value) {
        new Uint8Array(wasm.memory.buffer, io, capacity).set(value);
      }
      state[2] = value?.length ?? 0;
    }
    wasm.asyncify_start_rewind(ptr);
  }
};
