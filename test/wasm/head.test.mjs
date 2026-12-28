import { parseHtmlSync } from "@citation-media/html-parser";
import { expect, test } from "vitest";

const headIssues = (markup, head = true) => {
  const html = `<head><title>Page</title>${markup}</head>`;
  const options = { head, url: "https://example.org/" };
  return parseHtmlSync(html, options).head.issues;
};

test("duplicate canonical URLs use the last value at the first diagnostic position", () => {
  const issues = headIssues(`
    <link rel="canonical" href="/first">
    <script src="/early.js"></script>
    <link rel="canonical" href="/last">
  `);
  expect(issues[0]).toMatchObject({
    element: 3,
    rule: "non-absolute-canonical",
  });
  expect(issues[1]).toMatchObject({
    element: 2,
    rule: "render-blocking-script",
  });
  for (const markup of [
    '<link rel="canonical" href="/first"><link rel="canonical" href="">',
    '<link rel="canonical">',
  ]) {
    expect(headIssues(markup).map(({ rule }) => rule)).toEqual([
      "missing-description",
    ]);
  }
});

test("social URLs retain the element index and respect the configured severity", () => {
  const issues = headIssues(
    `<meta property="og:url" content="https://example.org/">
     <meta property="og:url" content="/news">
     <meta name="twitter:image" content="//cdn.example.org/image.png">
     <meta property="og:video:url" content="https://cdn.example.org/v.mp4">`,
    {
      rules: {
        "deprecated-twitter-meta": "off",
        "non-absolute-og-url": "info",
      },
    }
  );
  expect(
    issues.slice(0, 2).map(({ element, severity }) => [element, severity])
  ).toEqual([
    [2, "info"],
    [3, "info"],
  ]);
});

test("meta suggestions distinguish property and name and skip unrelated namespaces", () => {
  const markup = `
    <meta name="Descriptin" content="Example">
    <meta property="og:imge" content="photo.png">
    <meta name="twitter:label2" content="Time">
    <meta name="custom:title" content="Title">
    <meta name="robots">
    <meta name="${"a".repeat(5000)}" content="Long">
  `;
  const issues = headIssues(markup);
  expect(issues.filter(({ rule }) => rule === "possible-typo")).toHaveLength(3);
  expect(
    headIssues(markup, { rules: { "possible-typo": "off" } }).map(
      ({ rule }) => rule
    )
  ).toEqual([
    "og-missing-title",
    "og-missing-description",
    "missing-description",
  ]);
});

test("head rules evaluate script attributes independently of Capo priority", () => {
  const issues = headIssues(`
    <script src="/parked.js" type="text/plain"></script>
    <script src="/module.js" type="module"></script>
    <script defer src="/later.js"></script>
    <script async src="/other.js"></script>
  `);
  expect(
    issues.filter(({ rule }) => rule === "render-blocking-script")
  ).toHaveLength(1);
});
