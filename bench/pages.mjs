import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const page = (content) =>
  `<!doctype html><html lang="de"><head>
<title>Grüße &amp; Photos</title><meta name="description" content="News">
<link rel="canonical" href="/news"><link rel="stylesheet" href="/main.css">
<style>.card { color: #369 }\n.hidden { display: none }</style>
<script type="application/ld+json">{"@type":"WebPage","name":"News"}</script>
</head><body><main><h1>News</h1>${content}</main>
<form action="/search"><input name="q" required><button>Search</button></form>
<script>if (a < b) console.log("one  two")</script></body></html>`;

const cards = (count) =>
  Array.from(
    { length: count },
    (_, i) =>
      `<article id="item-${i}" class="card" style="color:#369">
<h2><a href="/news/${i}?a=1&amp;b=2">Story ${i} ☀</a></h2>
<p>Photos from <strong>München</strong> &amp; Berlin.</p>
<img src="/${i}.jpg" alt="Photo ${i}" loading="lazy"></article>`
  ).join("\n");

export const pages = (directory) => {
  if (directory) {
    return readdirSync(directory)
      .filter((name) => name.endsWith(".html"))
      .toSorted()
      .map((name) => [name, readFileSync(path.join(directory, name), "utf-8")]);
  }
  return [
    ["small", page(cards(10))],
    [
      "text",
      page(
        `<p>${"The quick brown fox jumps over the lazy dog. ".repeat(2000)}</p>`
      ),
    ],
    ["catalog", page(cards(400))],
    [
      "scripts",
      page(
        `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { items: Array.from({ length: 5000 }, (_, id) => ({ id, title: "München & Berlin", visible: true })) } })}</script>${cards(20)}`
      ),
    ],
    ["large", page(cards(2000))],
  ];
};
