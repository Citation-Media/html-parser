import {
  astToMarkdown,
  extractFromAst,
  parseAstSync,
  parseHtmlSync,
  parseHtmlJsonSync,
} from "@citation-media/html-parser";

import { options } from "./options.mjs";

const md = { markdown: true, url: options.url };
const all = { ...options, markdown: true };
let html;
let ast;
let stored;
const actions = {
  direct: () => parseHtmlSync(html, md).markdown.length,
  json: () => parseAstSync(html, md).nodes.length,
  raw: () => parseHtmlJsonSync(html, options).length,
  reuse: () => astToMarkdown(ast).length,
  stored: () => astToMarkdown(stored).length,
  stringify: () => JSON.stringify(parseHtmlSync(html, options)).length,
  together: () => parseHtmlSync(html, all).markdown.length,
};
export default {
  async fetch(request) {
    const { pathname, searchParams } = new URL(request.url);
    if (pathname === "/load") {
      html = await request.text();
      ast = parseAstSync(html, md);
      stored = JSON.stringify(ast);
      const raw = parseHtmlJsonSync(html, options);
      const direct = parseHtmlSync(html, all);
      const replay = extractFromAst(ast, all);
      return Response.json({
        astBytes: new TextEncoder().encode(stored).length,
        direct,
        nodes: ast.nodes.length,
        raw,
        replay,
        storedReplay: extractFromAst(stored, all),
        stringify: JSON.stringify(parseHtmlSync(html, options)),
      });
    }
    const action = actions[pathname.slice(1)];
    const n = Number(searchParams.get("n"));
    let count = 0;
    for (let i = 0; i < n; i += 1) {
      count += action();
    }
    return Response.json(count);
  },
};
