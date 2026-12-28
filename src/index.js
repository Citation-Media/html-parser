// oxlint-disable anti-slop/no-runtime-typeof -- Dispatch the public input and callback overloads at the Wasm boundary.
import { instantiate, invoke, pump } from "./bridge.js";

export { consentSelectors } from "./consent.js";
const call = (html, options, raw, instance) => {
  const result = invoke(html, options, raw, instance);
  if (result === false) {
    throw new SyntaxError("Unsupported selector");
  }
  if (
    result === null &&
    (options.operation === "fromAst" || options.operation === "annotate")
  ) {
    throw new TypeError("Invalid HTML AST, version or projection options");
  }
  if (result === null) {
    throw new RangeError("Invalid parser configuration or too many tokens");
  }
  return result;
};

const validateMarkdownField = (key, value) => {
  switch (key) {
    case "mainOnly":
    case "contentOnly":
    case "keepHidden":
    case "excludeLayout": {
      if (value !== undefined && typeof value !== "boolean") {
        throw new TypeError(`markdown.${key} must be a boolean`);
      }
      return;
    }
    case "include":
    case "exclude": {
      if (value !== undefined && (typeof value !== "string" || !value.trim())) {
        throw new TypeError(`markdown.${key} must be a non-empty CSS selector`);
      }
      return;
    }
    case "origin": {
      if (
        value !== undefined &&
        typeof value !== "string" &&
        !(value instanceof URL)
      ) {
        throw new TypeError("markdown.origin must be a string or URL");
      }
      return;
    }
    case "maxLength": {
      if (value !== undefined && (!Number.isSafeInteger(value) || value < 0)) {
        throw new RangeError(
          "markdown.maxLength must be a non-negative safe integer"
        );
      }
      return;
    }
    default: {
      throw new TypeError(`Unsupported Markdown option "${key}"`);
    }
  }
};

const validateMarkdown = (markdown) => {
  if (markdown === undefined || typeof markdown === "boolean") {
    return;
  }
  if (!markdown || typeof markdown !== "object" || Array.isArray(markdown)) {
    throw new TypeError("Expected a boolean or Markdown options");
  }
  for (const key of Object.keys(markdown)) {
    validateMarkdownField(key, markdown[key]);
  }
  if (
    !markdown.contentOnly &&
    (markdown.maxLength !== undefined ||
      markdown.keepHidden !== undefined ||
      markdown.excludeLayout !== undefined)
  ) {
    throw new TypeError(
      "Markdown maxLength, keepHidden and excludeLayout require contentOnly: true"
    );
  }
};

const configuration = (options, operation) => {
  const { head, hidden, links, markdown, text, url, ...rest } = options;
  validateMarkdown(markdown);
  const config = {
    ...rest,
    contentOnly: markdown?.contentOnly,
    detailedDiagnostics: options.diagnostics === "detailed" || undefined,
    diagnostics: options.diagnostics === "detailed" || options.diagnostics,
    downloads: links?.resources !== false,
    excludeLayout: markdown?.excludeLayout,
    fragmentHtml: options.repairHtml === "fragment",
    head: Boolean(head),
    hidden: Boolean(hidden),
    implicitTbody: options.implicitTbody ?? options.repairHtml === "fragment",
    keepHidden: markdown?.keepHidden,
    kinds: links?.kinds,
    links: Boolean(links),
    mainOnly: markdown?.mainOnly,
    markdown: Boolean(markdown),
    markdownExclude: markdown?.exclude,
    markdownInclude: markdown?.include,
    markdownMaxLength: markdown?.maxLength,
    maxLength: text?.maxLength ?? 100_000,
    operation,
    origin: markdown?.origin,
    repairHtml: options.repairHtml === "fragment" || options.repairHtml,
    rules: head?.rules,
    templateOnly: hidden === "template",
    text: Boolean(text),
    url,
  };
  return config;
};
const parse = (html, options, operation, raw, instance) => {
  const { hidden } = options;
  const config = configuration(options, operation);
  if (html instanceof Uint8Array) {
    config.bytes = true;
  }
  if (typeof hidden === "function") {
    const nodes = call(html, {
      bytes: config.bytes,
      contentType: config.contentType,
      encoding: config.encoding,
      hidden: true,
      inspect: true,
      operation: config.operation,
      url: config.url,
    });
    config.decisions = nodes.map((node) =>
      hidden(node.tag, node.attributes, node.hidden)
    );
  }
  return call(html, config, raw, instance);
};

// Cleaning and inspection callbacks need complete input. Bound before the ABI
// check, propagate cancellation, and avoid a Blob copy of byte chunks.
const readInput = async (stream, state) => {
  const reader = stream.getReader();
  if (state) {
    state.reader = reader;
  }
  const chunks = [];
  let length = 0;
  let strings;
  try {
    for (;;) {
      // oxlint-disable-next-line no-await-in-loop -- One outstanding read per stream.
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      strings ??= typeof value === "string";
      if (
        strings ? typeof value !== "string" : !(value instanceof Uint8Array)
      ) {
        throw new TypeError(
          "Expected a stream of strings or Uint8Array chunks"
        );
      }
      length += value.length;
      if (length > 48 * 1024 * 1024) {
        throw new RangeError("Blood parser I/O exceeds 48 MiB");
      }
      if (value.length) {
        chunks.push(value);
      }
    }
  } catch (error) {
    try {
      await reader.cancel(error);
    } catch {
      // Preserve the original read error if the stream is already errored.
    }
    throw error;
  } finally {
    if (state) {
      state.reader = undefined;
    }
    reader.releaseLock();
  }
  if (strings) {
    return chunks.join("");
  }
  if (chunks.length === 1) {
    return chunks[0];
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
};

const buffered = (input) =>
  typeof input === "string" || input instanceof Uint8Array;

const bufferedInput = async (
  input,
  options,
  operation,
  raw,
  instance,
  state
) => {
  const response = input instanceof Response;
  const source = response ? input.body : input;
  let html = source ?? new Uint8Array();
  if (source && !buffered(source)) {
    html = await readInput(source, state);
  }
  if (state?.cancelled) {
    return;
  }
  const opts = response
    ? { ...options, contentType: input.headers.get("content-type") ?? "" }
    : options;
  return parse(html, opts, operation, raw, instance);
};

const encoder = new TextEncoder();
const encodePart = function* encodePart(carry, part) {
  const str = carry + part;

  let i = 0;
  while (i < str.length) {
    let end = Math.min(i + 16_384, str.length);
    // oxlint-disable-next-line unicorn/prefer-code-point -- Check the final UTF-16 unit even inside a pair.
    const last = str.charCodeAt(end - 1);
    if (last >= 0xd8_00 && last <= 0xdb_ff) {
      end -= 1;
    }
    if (i === end) {
      return str.slice(i);
    }
    yield encoder.encode(str.slice(i, end));
    i = end;
  }
  return "";
};
// Borrow only the view's own range. The pump copies one window at a time.
const byteWindows = function* byteWindows(view) {
  for (let i = 0; i < view.length; i += 65_536) {
    yield view.subarray(i, i + 65_536);
  }
};
const fragments = async function* fragments(input, config, state) {
  if (input instanceof Uint8Array) {
    config.bytes = true;
    yield* byteWindows(input);
    return;
  }
  const response = input instanceof Response;
  const source = response ? input.body : input;
  if (response) {
    config.contentType = input.headers.get("content-type") ?? "";
  }
  if (!source) {
    return;
  }
  const reader = source.getReader();
  state.reader = reader;
  let carry = "";
  let ended = false;
  try {
    while (!state.cancelled) {
      // oxlint-disable-next-line no-await-in-loop -- Backpressure allows only one read in flight.
      const next = await reader.read();
      if (next.done) {
        ended = true;
        break;
      }
      const part = next.value;
      config.bytes ??= typeof part !== "string";
      if (config.bytes) {
        if (!(part instanceof Uint8Array)) {
          throw new TypeError("Expected Uint8Array chunks");
        }
        if (part.length > 65_536) {
          yield* byteWindows(part);
        } else if (part.length) {
          yield part;
        }
      } else {
        if (typeof part !== "string") {
          throw new TypeError("Expected string chunks");
        }
        if (!part.length) {
          continue;
        }
        carry = yield* encodePart(carry, part);
      }
    }
    if (carry) {
      yield encoder.encode(carry);
    }
  } finally {
    state.reader = undefined;
    try {
      if (!ended && !state.cancelled) {
        await reader.cancel();
      }
    } finally {
      reader.releaseLock();
    }
  }
};

const pageChunks = async function* pageChunks(
  input,
  options,
  operation,
  instance,
  chunkSize,
  state
) {
  // A user callback needs the inspection pass before replaying decisions.
  if (typeof options.hidden === "function") {
    const data = await bufferedInput(
      input,
      options,
      operation,
      "bytes",
      instance,
      state
    );
    if (!data) {
      return;
    }
    try {
      for (let at = 0; at < data.length; at += chunkSize) {
        yield data.copy(at, Math.min(chunkSize, data.length - at));
      }
    } finally {
      data.release();
    }
    return;
  }
  const config = configuration(options, operation);
  if (typeof input === "string") {
    yield* pump(instance, input, config, chunkSize);
    return;
  }
  const source = fragments(input, config, state);
  try {
    let first = await source.next();
    if (state.cancelled) {
      return;
    }
    const chunks = async function* chunks() {
      if (!first.done) {
        yield first.value;
        first = undefined;
      }
      yield* source;
    };
    yield* pump(instance, chunks(), config, chunkSize);
  } finally {
    await source.return();
  }
};

// Only the current page can have a live allocation. A private instance
// isolates long-running or abandoned responses from synchronous calls.
const jsonChunks = async function* jsonChunks(
  pages,
  format,
  chunkSize,
  state,
  operation
) {
  const instance = instantiate();
  let first = true;
  for await (const { input, options } of pages) {
    if (state.cancelled) {
      return;
    }
    let prefix = true;
    for await (const part of pageChunks(
      input,
      options,
      operation,
      instance,
      chunkSize,
      state
    )) {
      if (state.cancelled) {
        return;
      }
      if (prefix && format === "array") {
        yield Uint8Array.of(first ? 91 : 44);
      }
      prefix = false;
      yield part;
    }
    if (state.cancelled) {
      return;
    }
    first = false;
    if (format === "ndjson") {
      yield Uint8Array.of(10);
    }
  }
  if (format === "array") {
    if (first) {
      yield Uint8Array.of(91);
    }
    yield Uint8Array.of(93);
  }
};

const readable = (chunks, state = {}) =>
  new ReadableStream(
    {
      async cancel(reason) {
        state.cancelled = true;
        await Promise.all([state.reader?.cancel(reason), chunks.return()]);
      },
      async pull(controller) {
        const next = await chunks.next();
        if (state.cancelled) {
          return;
        }
        if (next.done) {
          controller.close();
          controller.byobRequest?.respond(0);
        } else {
          controller.enqueue(next.value);
        }
      },
      type: "bytes",
    },
    { highWaterMark: 0 }
  );

const byteStream = (pages, format, chunkSize = 65_536, operation = "parse") => {
  if (!Number.isSafeInteger(chunkSize) || chunkSize < 1) {
    throw new RangeError("chunkSize must be a positive safe integer");
  }
  const state = {};
  return readable(
    jsonChunks(pages, format, chunkSize, state, operation),
    state
  );
};

const parseInput = async (input, options, operation, raw) => {
  if (
    buffered(input) ||
    operation === "clean" ||
    typeof options.hidden === "function"
  ) {
    return bufferedInput(input, options, operation, raw);
  }
  // Object and string results have no output until EOF. If the first
  // bounded fragment is the entire input, reuse the synchronous instance.
  // Streaming APIs never look ahead. No reliance on Content-Length.
  const config = configuration(options, operation);
  const source = fragments(input, config, {});
  try {
    let first = await source.next();
    if (first.done) {
      return call(new Uint8Array(), config, raw);
    }
    let second = await source.next();
    if (second.done) {
      return call(first.value, config, raw);
    }
    const replay = async function* replay() {
      yield first.value;
      first = undefined;
      yield second.value;
      second = undefined;
      yield* source;
    };
    const chunks = pump(instantiate(), replay(), config, 65_536);
    const json = await new Response(readable(chunks)).text();
    return raw ? json : JSON.parse(json);
  } finally {
    await source.return();
  }
};
export const parseHtmlSync = (html, options) => parse(html, options, "parse");
export const parseHtml = (input, options) =>
  parseInput(input, options, "parse");
export const parseHtmlJsonSync = (html, options) =>
  parse(html, options, "parse", true);
export const parseHtmlJson = (input, options) =>
  parseInput(input, options, "parse", true);
export const cleanHtml = (input, options) =>
  parseInput(input, options, "clean");
const helper = (operation, src, extra = {}) =>
  invoke(src, { operation, url: "https://localhost/", ...extra });
export const absoluteUrl = (src, url) => helper("absolute", src, { url });
export const linkKind = (href, resolved, url) =>
  helper("kind", href, { resolved, url });
export const siteOf = (host) => helper("site", host);
export const specialProtocol = (src) => helper("protocol", src) ?? undefined;
export const isResource = (src) => helper("download", src);
export const hiddenFromReaders = (tag, attributes) =>
  helper("readers", tag, { attributes });
export const hidesContent = (tag, attributes) =>
  helper("hidden", tag, { attributes });
export const readStructuredData = (blocks) =>
  helper("structured", JSON.stringify(blocks));
export const maxBlockLength = 524_288;
export const parseColor = (value) => helper("color", value);
export const colorsIn = (value) => helper("colors", value);
export const toHex = (color) => helper("hex", JSON.stringify([color]));
export const colorDistance = (a, b) =>
  helper("distance", JSON.stringify([a, b]));
export const readDeclarations = (css, origin) => helper("css", css, { origin });
export const readStyles = (sources) =>
  helper("styles", JSON.stringify(sources));

// Trees are ordinary data. A round-trip through storage or an edit always
// takes effect, with no identity cache or persistent Wasm allocations.
export const parseAstSync = (
  html,
  { encoding, implicitTbody, repairHtml, url }
) =>
  parse(
    html,
    { ast: true, encoding, implicitTbody, repairHtml, url },
    "astJson",
    false
  );

export const parseAst = (input, { encoding, implicitTbody, repairHtml, url }) =>
  parseInput(
    input,
    { ast: true, encoding, implicitTbody, repairHtml, url },
    "astJson",
    false
  );

export const extractFromAst = (ast, options = {}) => {
  if (options.sourceLocations || options.diagnostics === "detailed") {
    throw new TypeError(
      "Source locations and diagnostics require the original HTML"
    );
  }
  const stored = typeof ast === "string";
  if (!stored && (ast?.version !== 1 || !Array.isArray(ast.nodes))) {
    throw new TypeError(
      "Expected an HTML AST with version 1 and a nodes array"
    );
  }
  return parse(
    stored ? ast : JSON.stringify(ast),
    {
      ...options,
      ast: false,
      bytes: false,
      url: options.url ?? (stored ? "" : ast.url),
    },
    "fromAst"
  );
};

export const astToMarkdown = (ast, markdown = true) =>
  extractFromAst(ast, { markdown }).markdown;

export const annotateAst = (ast, rules) =>
  call(typeof ast === "string" ? ast : JSON.stringify(ast), {
    operation: "annotate",
    select: rules,
    url: "",
  });
export const astToText = (ast, text) =>
  extractFromAst(ast, { text: text ?? { maxLength: Number.MAX_SAFE_INTEGER } })
    .text;

export const parseAstJsonSync = (
  html,
  { encoding, implicitTbody, repairHtml, url }
) =>
  parse(
    html,
    { ast: true, encoding, implicitTbody, repairHtml, url },
    "astJson",
    true
  );
export const parseAstJson = (
  input,
  { encoding, implicitTbody, repairHtml, url }
) =>
  parseInput(
    input,
    { ast: true, encoding, implicitTbody, repairHtml, url },
    "astJson",
    true
  );

export const parseHtmlJsonStream = (input, options, { chunkSize } = {}) =>
  byteStream([{ input, options }], "single", chunkSize);
export const streamHtmlPages = (
  pages,
  { chunkSize, format = "array" } = {}
) => {
  if (format !== "array" && format !== "ndjson") {
    throw new TypeError("Expected array or ndjson");
  }
  return byteStream(pages, format, chunkSize);
};

export const streamMarkdown = (
  input,
  { url, encoding, repairHtml, implicitTbody, markdown = true },
  { chunkSize } = {}
) => {
  if (markdown === false) {
    throw new TypeError("streamMarkdown requires Markdown output");
  }
  return byteStream(
    [
      {
        input,
        options: { encoding, implicitTbody, markdown, repairHtml, url },
      },
    ],
    "single",
    chunkSize,
    "markdownStream"
  );
};

export const streamHtmlTokens = (input, { encoding, chunkSize } = {}) =>
  byteStream(
    [{ input, options: { encoding, url: "" } }],
    "single",
    chunkSize,
    "tokens"
  );

export const transformHtmlStream = (
  input,
  { rules, encoding },
  { chunkSize } = {}
) => {
  if (!Array.isArray(rules)) {
    throw new TypeError("Expected an array of transformation rules");
  }
  return byteStream(
    [{ input, options: { encoding, transforms: rules, url: "" } }],
    "single",
    chunkSize,
    "transform"
  );
};
