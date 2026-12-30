const encoder = new TextEncoder();
const decoder = new TextDecoder();

// Native encodeInto wins on ASCII and dense non-ASCII text. Sample eight
// short windows before copying anything. The estimate only chooses a
// converter. Both handle the entire string, including unpaired surrogates.
const mixedText = (Buffer, html) => {
  const stride = (html.length - 128) / 7;
  let bytes = 0;
  for (let i = 0; i < 8; i += 1) {
    const at = Math.round(i * stride);
    bytes += Buffer.byteLength(html.slice(at, at + 128));
  }
  // 1,024 code units with up to 25% expansion in UTF-8.
  return bytes > 1025 && bytes <= 1280;
};

const writeText = (wasm, html, buffer) => {
  const { Buffer } = globalThis;
  const { length } = html;
  if (
    length >= 8192 &&
    Buffer?.from &&
    Buffer.byteLength &&
    wasm.utf8 &&
    mixedText(Buffer, html)
  ) {
    // A Buffer view can copy the original code units directly into Wasm.
    // Keep the source aligned, at the end of the existing input allocation.
    const from = length + (length % 2);
    const size = length * 2;
    const ptr = buffer.byteOffset;
    const view = Buffer.from(buffer.buffer, ptr + from, size);
    if (view.buffer === buffer.buffer && view.write(html, "utf16le") === size) {
      const written = wasm.utf8(ptr, buffer.length, from, length);
      if (written) {
        return written;
      }
    }
  }
  return encoder.encodeInto(html, buffer).written;
};

// A trap retires the instance, including its allocator. Releasing memory then
// would raise a second trap and hide the original error.
const releasing = (wasm, ptr, size, run) => {
  let trapped = false;
  try {
    return run();
  } catch (error) {
    trapped = error instanceof WebAssembly.RuntimeError;
    throw error;
  } finally {
    if (!trapped) {
      wasm.blood_free(ptr, size);
    }
  }
};

export const transfer = (wasm, source, options, raw) => {
  let html = source;
  const config = encoder.encode(JSON.stringify(options));
  // Reserve the worst-case UTF-8 length on the fast path only. For long
  // ASCII strings this bound alone would otherwise reject valid requests.
  if (
    !(html instanceof Uint8Array) &&
    html.length <= 48 * 1024 * 1024 &&
    html.length * 3 + config.length + 5 > 48 * 1024 * 1024
  ) {
    html = encoder.encode(html);
  }
  const bytes = html instanceof Uint8Array;
  const input = bytes ? html.length : html.length * 3 + (html.length % 2);
  // The aligned first word receives the address of the exact-size result.
  // Reserve enough UTF-8 space even for lone surrogates in a JS string.
  const size = 4 + input + config.length;
  if (size > 48 * 1024 * 1024) {
    throw new RangeError("Blood parser I/O exceeds 48 MiB");
  }
  const ptr = wasm.blood_alloc(size, 16);
  if (!ptr) {
    throw new Error("Cannot allocate Blood parser input");
  }
  return releasing(wasm, ptr, size, () => {
    const buffer = new Uint8Array(wasm.memory.buffer, ptr + 4, size - 4);
    let written = input;
    if (bytes) {
      buffer.set(html);
    } else {
      written = writeText(wasm, html, buffer.subarray(0, input));
    }
    buffer.set(config, input);
    const n = wasm.parse(
      ptr + 4,
      written,
      ptr + 4 + input,
      config.length,
      ptr,
      1
    );
    if (n === -2) {
      throw new RangeError("Blood parser I/O exceeds 48 MiB");
    }
    if (n === -3) {
      throw new Error("Cannot allocate Blood parser output");
    }
    if (n <= 0) {
      throw new Error("Invalid Blood input");
    }
    // The parser can grow memory, detaching the original view.
    const [result] = new Uint32Array(wasm.memory.buffer, ptr, 1);
    if (raw === "bytes" && (n === 2 || n > 5)) {
      // The stream owns this instance. Never expose a view of Wasm memory
      // to the reader, which may transfer or retain the underlying buffer.
      return {
        copy: (start, length) =>
          new Uint8Array(wasm.memory.buffer, result + start, length).slice(),
        length: n,
        release: () => wasm.blood_free(result, n),
      };
    }
    return releasing(wasm, result, n, () => {
      const json = decoder.decode(
        new Uint8Array(wasm.memory.buffer, result, n)
      );
      // Error sentinels must still reach the public adapter.
      return raw && json !== "null" && json !== "false"
        ? json
        : JSON.parse(json);
    });
  });
};
