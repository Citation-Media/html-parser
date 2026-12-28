// This file is copied into an empty project with just the packed dependency.
import {
  annotateAst,
  astToMarkdown,
  parseAstSync,
  parseHtmlJsonStream,
  parseHtmlSync,
} from "@citation-media/html-parser";

export const consume = async () => {
  const url = "https://example.org/";
  const html = "<main><p>Hi 🦊</p><blockquote>History</blockquote></main>";
  const ast = parseAstSync(html, { url });
  const [quote] = annotateAst(ast, { quoted: "main > blockquote" });
  ast.nodes[2].value = "Edited";
  const stream = parseHtmlJsonStream(new Response(html), { text: true, url });
  return {
    markdown: astToMarkdown(ast),
    quote,
    streamed: await new Response(stream).json(),
    sync: parseHtmlSync(html, { text: true, url }),
  };
};
