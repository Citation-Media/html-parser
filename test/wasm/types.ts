import {
  annotateAst,
  astToMarkdown,
  astToText,
  extractFromAst,
  parseAst,
  parseAstSync,
  parseHtmlJsonSync,
  parseHtmlSync,
  parseAstJsonSync,
  parseHtmlJsonStream,
  streamHtmlPages,
  streamHtmlTokens,
  streamMarkdown,
  transformHtmlStream,
} from "@citation-media/html-parser";
import type {
  HtmlAst,
  MarkdownOptions,
  ParseOptions,
  ParseResult,
  VisibleText,
} from "@citation-media/html-parser";
import parserModule from "@citation-media/html-parser/parser.wasm";

const url = new URL("https://example.org/");
const { ast }: { ast: HtmlAst } = parseHtmlSync("<p>Hello", { ast: true, url });
const tree: HtmlAst = await parseAst(new Response("hello"), {
  implicitTbody: true,
  repairHtml: true,
  url,
});
const text: VisibleText = astToText(tree, { maxLength: 4 });
const markdown: string = astToMarkdown(ast, { mainOnly: true });
const json: string = parseHtmlJsonSync(markdown, { url });
const fields: ParseResult = extractFromAst(JSON.stringify(tree), {
  links: true,
});
for (const node of tree.nodes) {
  if (node.type === "element") {
    node.attributes?.map(({ key }) => key.toLowerCase());
  } else {
    node.value = text.content;
  }
}
void fields;
void json;
// @ts-expect-error A version bump must be explicit in reader and writer.
ast.version = 2;
// @ts-expect-error Projecting a document cannot recursively request a new tree.
extractFromAst(tree, { ast: true });

const stored = parseAstJsonSync("<a/>", { url });
const report = extractFromAst(stored, { markup: true, selectorStats: true });
const out: ReadableStream<Uint8Array>[] = [
  parseHtmlJsonStream("", {
    hidden: "template",
    markdown: { contentOnly: true, maxLength: 100 },
    selectorHidden: { a: "default" },
    url,
  }),
  streamHtmlPages([{ input: "", options: { url } }], { format: "ndjson" }),
  streamHtmlTokens("<p/>"),
];
void out;
void report.markup;

const sections = annotateAst(stored, { quote: "blockquote" });
const parent: number | null | undefined = sections[0]?.parent;
void parent;
const { diagnostics } = parseHtmlSync("<a", { diagnostics: true, url });
void diagnostics;
void streamHtmlTokens(new Response("<a>"), { chunkSize: 1, encoding: "utf-8" });
// @ts-expect-error Content limits require the content renderer.
parseHtmlSync("abc", { markdown: { maxLength: 2 }, url });

const filters: MarkdownOptions = {
  contentOnly: true,
  exclude: "nav, .promotion",
  excludeLayout: true,
  include: "article",
  mainOnly: true,
  maxLength: 250,
  origin: url,
};
const request: ParseOptions = { markdown: filters, url };
void parseHtmlJsonStream("test", request);
void astToMarkdown(tree, filters);
// @ts-expect-error Plugin forwarding is not part of the Blood API.
void parseHtmlSync("", { markdown: { plugins: [] }, url });
// @ts-expect-error Selectors are CSS strings.
void astToMarkdown(tree, { include: ["main"] });
// @ts-expect-error Content filters need explicit content mode.
void parseHtmlJsonStream("", { markdown: { keepHidden: true }, url });

// A shared configuration may disable checks outside the native rule set.
void parseHtmlSync("", {
  head: {
    rules: {
      "defer-on-module-script": "off",
      "inline-style-size": "off",
      "preload-missing-as": "off",
      "too-many-preloads": ["info", { max: 10 }],
    },
  },
  url,
});

const located = parseHtmlSync("<p id=x id=y>value", {
  ast: true,
  diagnostics: "detailed",
  repairHtml: "fragment",
  select: { paragraph: "p" },
  sourceLocations: true,
  url,
});
const start: number | undefined =
  located.sourceLocations?.[0]?.attributes?.[1]?.startByte;
const sourceIndex: number | undefined =
  located.selected?.paragraph?.[0]?.sourceIndex;
void start;
void sourceIndex;
out.push(
  streamMarkdown(new Response("text"), { markdown: filters, url }),
  transformHtmlStream("<a>text</a>", {
    rules: [
      { remove: true, selector: ".ad" },
      { selector: "strong", unwrap: true },
      { selector: "img", setAttributes: { alt: "" } },
      { removeAttributes: ["title"], replaceText: "content", selector: "a" },
    ],
  })
);
// @ts-expect-error A transformation must specify an edit.
void transformHtmlStream("", { rules: [{ selector: "p" }] });
void transformHtmlStream("", {
  // @ts-expect-error Removing an element and rewriting its contents conflict.
  rules: [{ remove: true, replaceText: "x", selector: "p" }],
});
// @ts-expect-error Replayed trees do not contain raw opening-tag positions.
void extractFromAst(tree, { sourceLocations: true });
// @ts-expect-error Source diagnostics need the original HTML.
void extractFromAst(tree, { diagnostics: "detailed" });

const bytes = new TextEncoder().encode("<p>Bytes");
const encoded = { encoding: "utf-8", url };
const bufferedTree: HtmlAst = parseHtmlSync(bytes, {
  ...encoded,
  ast: true,
}).ast;
void bufferedTree;
void parseAstSync(bytes, encoded);
void parseAstJsonSync(bytes, { encoding: "utf-8", url });
void parseHtmlJsonSync(bytes, encoded);
void parseAst(bytes, encoded);
void parseHtmlJsonStream(bytes, encoded);
void streamMarkdown(bytes, encoded);
void transformHtmlStream(bytes, { rules: [{ remove: true, selector: "p" }] });
// @ts-expect-error Raw ArrayBuffers require an explicit byte view.
void parseHtmlSync(bytes.buffer, encoded);

const binary: WebAssembly.Module = parserModule;
void binary;
