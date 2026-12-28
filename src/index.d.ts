/** Public contract of the Blood parser. All entry points use the same renderer. */
type BufferedHtml = string | Uint8Array;
export type HtmlInput = BufferedHtml | Response | ReadableStream<BufferedHtml>;

export type MarkdownOptions = {
  /** Base for Markdown links and images. Defaults to the page URL. */
  origin?: string | URL;
  /** Render only descendants of main elements and role="main" landmarks. */
  mainOnly?: boolean;
  /** CSS selector list. Render matching subtrees only. No matches yield empty Markdown. */
  include?: string;
  /** CSS selector list. Skip entire subtrees, including nested include matches. */
  exclude?: string;
} & (
  | {
      /** Preserve labels, omit images, and normalize whitespace and soft hyphens. */
      contentOnly: true;
      /** Omit navigation, page headers, footers and sidebars. */
      excludeLayout?: boolean;
      /** Preserve blocks hidden with hidden or inline CSS. */
      keepHidden?: boolean;
      /** UTF-16 limit after normalization. Zero or omitted means unlimited. */
      maxLength?: number;
    }
  | {
      contentOnly?: false;
      excludeLayout?: never;
      keepHidden?: never;
      maxLength?: never;
    }
);

export interface ParseOptions {
  /**
   * The page's address, to resolve relative URLs and tell internal links from external ones. A
   * `<base href>` in the page's head takes its place for the URLs after it, as in a browser.
   */
  url: string | URL;
  /**
   * UTF-8, UTF-16LE/BE or Windows-1252 (including ISO-8859-1). A byte order mark
   * takes precedence. Without an explicit label the decoder checks Content-Type
   * and the first 1,024 bytes for a meta charset. Other labels fall back to UTF-8.
   */
  encoding?: string;
  links?: boolean | LinkFilter;
  images?: boolean;
  resources?: boolean;
  meta?: boolean;
  headings?: boolean;
  /** Counts elements whose class starts with a prefix, such as page builders' `elementor-`. */
  classPrefixes?: string[];
  /**
   * Collects only inside elements matching this CSS selector, such as `main` or `article`. When
   * nothing matches, the whole page counts.
   */
  context?: string;
  /** Reads the page's JSON-LD blocks, wherever they are, as `structuredData`. */
  structuredData?: boolean;
  /** Collects the page's <style> blocks, style attributes, and stylesheet addresses as `styles`. */
  styles?: boolean;
  /** Detects the framework that hydrates the page and measures its data as `hydration`. */
  hydration?: boolean;
  /**
   * Estimates where images and Astro islands are on a desktop visit before scrolling, as their
   * `position`, from the markup alone. Read regardless of `context`.
   */
  positions?: boolean;
  /**
   * Marks links, images, and headings inside hidden content with `hidden`: what `hidesContent`
   * reads from the markup, or what a `HiddenRule` decides given it. With `positions`, the same
   * decision tells which containers hide their content.
   */
  hidden?: boolean | HiddenRule | "template";
  /** The visible text, as `text`; `maxLength` cuts its content, 100,000 characters by default. */
  text?:
    | boolean
    | {
        maxLength?: number;
      };
  /** What a Content Security Policy has to allow, as `inlineCode`. Read regardless of `context`. */
  inlineCode?: boolean;
  /**
   * The targets a fragment link can point to, as `ids`: every element's `id` and each `<a>`'s
   * `name`, once each. Read regardless of `context`.
   */
  ids?: boolean;
  /** true enables standard Markdown. Filters apply only to Markdown. */
  markdown?: boolean | MarkdownOptions;
  /**
   * Elements by CSS selector, as `selected` by the same keys: each match's tag, attributes, and
   * text, up to `selectLimit` per key. The selectors are those `context` takes. Read regardless
   * of `context`.
   */
  select?: Record<string, string>;
  /**
   * The page's forms, as `forms`: where each sends to, its method, its fields with their type,
   * name, autocomplete, placeholder, whether they are required, and their label, and the texts of
   * its buttons. Fields outside a `<form>` are not read.
   */
  forms?: boolean;
  /** Collect head elements and diagnostics regardless of context. */
  head?: boolean | HeadOptions;
  ast?: boolean;
  implicitTbody?: boolean;
  /** Preserve source evidence by default. "fragment" uses an HTML div context and implies tbody unless disabled. */
  repairHtml?: boolean | "fragment";
  /** true retains the original structural codes. "detailed" includes source and accessibility checks. */
  diagnostics?: boolean | "detailed";
  /** Record original opening tags and attribute ranges, even for discarded elements. */
  sourceLocations?: boolean;
  markup?: boolean;
  selectorStats?: boolean;
  /** 0 = counts only. Default and maximum 200 per selector. */
  selectLimit?: number;
  selectorHidden?: Record<string, "template" | "default">;
}
export interface ParseResult {
  links?: Link[];
  images?: Image[];
  resources?: Resources;
  meta?: Meta;
  /** The first headings with their text, in source order. */
  headings?: Heading[];
  /** How many headings of each level the page has, uncapped: `headingCounts[0]` counts `h1`. */
  headingCounts?: number[];
  classCounts?: Record<string, number>;
  structuredData?: StructuredData;
  styles?: PageStyles;
  /** The hydrating framework, or `null` when the page does not hydrate. */
  hydration?: Hydration | null;
  text?: VisibleText;
  inlineCode?: InlineCode;
  /** The page's `id`s and `<a name>`s in page order, each once, at most 5,000. */
  ids?: string[];
  markdown?: string;
  head?: PageHead;
  selected?: Record<string, SelectedElement[]>;
  forms?: Form[];
  ast?: HtmlAst;
  diagnostics?: HtmlDiagnostic[];
  sourceLocations?: SourceLocation[];
  markup?: { microdata: boolean; rdfa: boolean };
  selectorStats?: Record<string, { matched: number; truncated: boolean }>;
}

/** Half-open byte range in the decoded UTF-8 input, starting at zero. */
export interface SourceRange {
  startByte: number;
  endByte: number;
}
export interface SourceAttribute extends SourceRange {
  key: string;
  /** Without quote characters. Absent for an attribute with no equals sign. */
  valueStartByte?: number;
  valueEndByte?: number;
}
/** Original opening tag, including delimiters. Lines and UTF-8 byte columns start at one. */
export interface SourceLocation extends SourceRange {
  tag: string;
  line: number;
  columnByte: number;
  attributes?: SourceAttribute[];
  /** First corresponding AST node, if retained and ast was requested. */
  astIndex?: number;
}
export interface HtmlDiagnostic extends SourceRange {
  code:
    | "incomplete-tag"
    | "nested-button"
    | "nested-form"
    | "misplaced-table-content"
    | "misnested-formatting"
    | "duplicate-attribute"
    | "duplicate-id"
    | "missing-lang"
    | "missing-alt"
    | "multiple-main"
    | "heading-level-skip"
    | "nested-interactive"
    | "non-void-self-closing"
    | "stray-end-tag"
    | "void-end-tag"
    | "misnested-tag"
    | "unclosed-tag";
  /** Present with detailed diagnostics. One-based, measured in UTF-8 bytes. */
  line?: number;
  columnByte?: number;
}

export interface HtmlAttribute {
  key: string;
  value: string;
}
export interface HtmlElementNode {
  type: "element";
  tag: string;
  /** Index immediately after the subtree. A leaf has end === index + 1. */
  end: number;
  /** Source order, normalized names and decoded values. Omitted on bare tags. */
  attributes?: HtmlAttribute[];
}
export interface HtmlTextNode {
  type: "text";
  value: string;
}
export type HtmlNode = HtmlElementNode | HtmlTextNode;
export interface HtmlAst {
  version: 1;
  url: string;
  nodes: HtmlNode[];
}
export type ProjectionOptions = Omit<
  ParseOptions,
  "url" | "encoding" | "ast" | "repairHtml" | "sourceLocations" | "diagnostics"
> & {
  diagnostics?: boolean;
  url?: string | URL;
};
export function parseHtmlSync(
  html: BufferedHtml,
  options: ParseOptions & { ast: true }
): ParseResult & { ast: HtmlAst };
export function parseHtmlSync(
  html: BufferedHtml,
  options: ParseOptions
): ParseResult;
export function parseHtml(
  input: HtmlInput,
  options: ParseOptions & { ast: true }
): Promise<ParseResult & { ast: HtmlAst }>;
export function parseHtml(
  input: HtmlInput,
  options: ParseOptions
): Promise<ParseResult>;
type AstOptions = Pick<
  ParseOptions,
  "url" | "implicitTbody" | "repairHtml" | "encoding"
>;
export function parseAstSync(html: BufferedHtml, options: AstOptions): HtmlAst;
export function parseAst(
  input: HtmlInput,
  options: AstOptions
): Promise<HtmlAst>;
export function extractFromAst(
  ast: HtmlAst | string,
  options?: ProjectionOptions
): ParseResult;
export function astToMarkdown(
  ast: HtmlAst | string,
  options?: Exclude<ParseOptions["markdown"], false>
): string;
export function astToText(
  ast: HtmlAst | string,
  options?: Exclude<ParseOptions["text"], false>
): VisibleText;
export function parseHtmlJsonSync(
  html: BufferedHtml,
  options: ParseOptions
): string;
export function parseHtmlJson(
  input: HtmlInput,
  options: ParseOptions
): Promise<string>;

export function parseAstJsonSync(
  html: BufferedHtml,
  options: AstOptions
): string;
export function parseAstJson(
  input: HtmlInput,
  options: AstOptions
): Promise<string>;
export interface JsonPage {
  input: HtmlInput;
  options: ParseOptions;
}
export interface JsonStreamOptions {
  chunkSize?: number;
}
export function parseHtmlJsonStream(
  input: HtmlInput,
  options: ParseOptions,
  stream?: JsonStreamOptions
): ReadableStream<Uint8Array>;
/** UTF-8 Markdown. Uses the same options and normalization as parseHtml. */
export function streamMarkdown(
  input: HtmlInput,
  options: Pick<
    ParseOptions,
    "url" | "encoding" | "repairHtml" | "implicitTbody"
  > & { markdown?: true | MarkdownOptions },
  stream?: JsonStreamOptions
): ReadableStream<Uint8Array>;
export function streamHtmlPages(
  pages: Iterable<JsonPage> | AsyncIterable<JsonPage>,
  stream?: JsonStreamOptions & { format?: "array" | "ndjson" }
): ReadableStream<Uint8Array>;

export interface HtmlToken {
  type: "open" | "close" | "empty" | "text" | "declaration" | "incomplete";
  /** Half-open byte range in the UTF-8 input. */
  start: number;
  end: number;
  raw: string;
}
/** Produces the UTF-8 bytes of a lossless JSON array of HtmlToken records. */
export function streamHtmlTokens(
  input: HtmlInput,
  options?: JsonStreamOptions & Pick<ParseOptions, "encoding">
): ReadableStream<Uint8Array>;

interface TransformEdits {
  /** Escaped text inside a non-void element. Raw-text elements reject replacements. */
  replaceText?: string;
  setAttributes?: Record<string, string>;
  removeAttributes?: readonly string[];
}
type TransformEdit = {
  [K in keyof TransformEdits]-?: Required<Pick<TransformEdits, K>> &
    TransformEdits;
}[keyof TransformEdits];

/** Rules run against original attributes and sibling positions. First match wins. */
export type TransformRule = { selector: string } & (
  | {
      remove: true;
      unwrap?: never;
      replaceText?: never;
      setAttributes?: never;
      removeAttributes?: never;
    }
  | {
      unwrap: true;
      remove?: never;
      replaceText?: never;
      setAttributes?: never;
      removeAttributes?: never;
    }
  | ({ remove?: never; unwrap?: never } & TransformEdit)
);
export interface TransformOptions extends Pick<ParseOptions, "encoding"> {
  rules: readonly TransformRule[];
}
/** UTF-8 output. Unmatched spans are copied as written. This is not a sanitizer. */
export function transformHtmlStream(
  input: HtmlInput,
  options: TransformOptions,
  stream?: JsonStreamOptions
): ReadableStream<Uint8Array>;

export interface HtmlAnnotation {
  rule: string;
  startNode: number;
  endNode: number;
  parent: number | null;
  previousSibling: number | null;
}
export function annotateAst(
  ast: HtmlAst | string,
  rules: Record<string, string>
): HtmlAnnotation[];

// Collected fields
export interface Link {
  url: string;
  /** Visible text of the first link to this URL. */
  text: string;
  kind: LinkKind;
  /** Whether the URL points to a file download such as a PDF. */
  resource: boolean;
  /** How often the page links to this URL. */
  count: number;
  rel?: string;
  target?: string;
  /** `aria-label` of the first link, which names links whose text does not. */
  label?: string;
  /** With the `hidden` option: whether every link to this URL is in hidden content. */
  hidden?: boolean;
}
export interface Image {
  url: string;
  /** `null` when the attribute is missing, `""` when the image is marked as decorative. */
  alt: string | null;
  width?: string;
  height?: string;
  loading?: string;
  srcset: boolean;
  /** The absolute URLs of its `srcset`, where it has one, at most `maxSources`. */
  sources?: string[];
  /** Where its first occurrence is expected on a desktop visit, with the `positions` option. */
  position?: ScreenPosition;
  /** With the `hidden` option: whether every occurrence of this image is in hidden content. */
  hidden?: boolean;
}
export interface Script {
  src?: string;
  type?: string;
  /** Names of the element's attributes, for consent markers such as `data-cookieconsent`. */
  attributes: string[];
  /** Whether it stands in the `<head>`, where a classic script without `async` or `defer` blocks. */
  head: boolean;
}
export interface Resources {
  scripts: Script[];
  frames: string[];
  /**
   * `<link>` elements with their `rel`, such as stylesheets and preconnects, and their `type`
   * where they have one, such as `text/markdown` for a Markdown version of the page.
   */
  links: {
    href: string;
    rel: string;
    type?: string;
  }[];
  /**
   * The absolute URLs of audio, video, their `<source>`s and `<track>`s, a `<picture>`'s sources,
   * `<embed>`s, and `<object>`s, each once; what a page loads besides scripts, frames, and images.
   */
  media: string[];
}
export interface Meta {
  title?: string;
  /** The first `<meta name="description">` that has content. */
  description?: string;
  language?: string;
  canonical?: string;
  /** Every `<meta name="robots">`, joined by commas, as search engines apply all of them. */
  robots?: string;
  /** The last `<meta name="viewport">`, the one a browser applies. */
  viewport?: string;
  /** The first `<meta name="generator">` that has content. */
  generator?: string;
  /** The first Open Graph image, absolute. */
  image?: string;
  /**
   * Every `<meta property>` such as `og:title` or `article:published_time`, by its lower-cased
   * property, the first one where a property repeats, at most `maxProperties`.
   */
  properties?: Record<string, string>;
}
export interface Heading {
  level: number;
  text: string;
  /** With the `hidden` option: whether the heading is in hidden content. */
  hidden?: boolean;
}
/**
 * Decides whether an element hides its content, given what `hidesContent` says about its markup
 * (`byMarkup`). A caller keeps a popup's imprint with `(tag, attributes, byMarkup) => byMarkup &&
 * !attributes.class?.includes("popup")`, or hides screen-reader-only text as well.
 */
export type HiddenRule = (
  tag: string,
  attributes: Record<string, string>,
  byMarkup: boolean
) => boolean;
/** The page's own CSS, for `readStyles`: what it writes inline and which stylesheets it loads. */
export interface PageStyles {
  /** Each <style> block's text, with its `id` where it has one, such as `global-styles-inline-css`. */
  blocks: {
    css: string;
    id?: string;
  }[];
  /** Each style attribute with its element, such as `div#hero.banner`. */
  attributes: {
    css: string;
    element: string;
  }[];
  /** Stylesheets the page loads, absolute: `rel="stylesheet"` and stylesheets preloaded as styles. */
  stylesheets: string[];
}
/** The text a visitor reads, without the head, scripts, styles, templates, `<noscript>`, and SVG. */
export interface VisibleText {
  /** Characters of the whole text, with whitespace collapsed. */
  length: number;
  /** The text, cut at `maxLength`. */
  content: string;
}
/**
 * What a Content Security Policy has to allow for the page's own code: the inline scripts a
 * browser runs, which need hashes or a nonce, and the inline styles, event handler attributes,
 * `javascript:` URLs, and form targets.
 */
export interface InlineCode {
  /** The text of each inline script a browser runs, exactly as written; data blocks are left out. */
  scripts: string[];
  /** Event handler attributes such as `onclick`. */
  eventHandlers: number;
  /** `javascript:` URLs in `href`, `src`, `action`, and `formaction`. */
  javascriptUrls: number;
  styleElements: number;
  /** Elements with a non-empty `style` attribute. */
  styleAttributes: number;
  /** The absolute targets forms send to, each once. */
  formActions: string[];
}
/** An element the `select` option asked for. */
export interface SelectedElement {
  /** Index into sourceLocations when requested and this start tag has a source. */
  sourceIndex?: number;
  tag: string;
  attributes: Record<string, string>;
  /** Descendant text without scripts and styles, limited to 2,000 UTF-16 units. */
  text: string;
  /** With the `hidden` option: whether it is in hidden content. */
  hidden?: boolean;
}
export interface FormField {
  tag: "input" | "select" | "textarea";
  /** The input's `type`, lower-cased, `text` by default; `select` and `textarea` for those. */
  type: string;
  name?: string;
  id?: string;
  autocomplete?: string;
  placeholder?: string;
  required: boolean;
  /**
   * Its `aria-label`, or else the text of its `<label>`, by `for` or wrapping it: the order in
   * which a browser computes the name assistive technology announces.
   */
  label?: string;
}
export interface Form {
  /** Where it sends to, absolute; the page's own address where it names none. */
  action: string;
  method: "dialog" | "get" | "post";
  id?: string;
  name?: string;
  /** Its fields in page order, without buttons, at most `maxFields`. */
  fields: FormField[];
  /** The texts of its buttons: a `<button>`'s text, a submit or button input's `value`. */
  buttons: string[];
  /** With the `hidden` option: whether the form is in hidden content. */
  hidden?: boolean;
}
export interface LinkFilter {
  /** Kinds to keep; all when not set. */
  kinds?: LinkKind[];
  /** Whether to keep links to downloads such as PDFs. Default true. */
  resources?: boolean;
}
export type ScreenPosition = "first-screen" | "below" | "hidden" | "unknown";
export type HydrationFramework =
  | "astro"
  | "next-pages"
  | "next-app"
  | "nuxt"
  | "sveltekit"
  | "angular"
  | "remix";
export interface AstroIsland {
  uid: string;
  client: string;
  component: string;
  propsBytes: number;
  serverRendered: boolean;
  position?: ScreenPosition;
}
export interface Hydration {
  framework: HydrationFramework;
  payloadBytes: number;
  islands: AstroIsland[];
}
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | JsonObject;
export interface JsonObject {
  [key: string]: JsonValue;
}
export interface StructuredData {
  items: JsonObject[];
  invalid: {
    index: number;
    error: string;
  }[];
}
export declare const maxBlockLength: number;
export declare const readStructuredData: (
  blocks: readonly string[]
) => StructuredData;

// Head diagnostics
type HeadRule =
  | "canonical-og-url-mismatch"
  | "charset-not-early"
  | "deprecated-twitter-meta"
  | "empty-meta-content"
  | "empty-title"
  | "missing-description"
  | "missing-title"
  | "non-absolute-canonical"
  | "non-absolute-og-url"
  | "og-image-missing-dimensions"
  | "og-missing-description"
  | "og-missing-title"
  | "possible-typo"
  | "preload-font-crossorigin"
  | "render-blocking-script"
  | "too-many-preloads"
  | "viewport-user-scalable";
// Keep existing head configurations assignable. Only HeadRule can appear
// in diagnostics. Additional settings can be shared with the JS parser.
type SharedHeadRule =
  | "defer-on-module-script"
  | "deprecated-option-mode"
  | "deprecated-prop-body"
  | "deprecated-prop-children"
  | "deprecated-prop-hid-vmid"
  | "duplicate-resource-hint"
  | "html-in-title"
  | "invalid-input-shape"
  | "missing-alias-sorting-plugin"
  | "missing-template-params-plugin"
  | "numeric-tag-priority"
  | "preconnect-missing-crossorigin"
  | "prefer-define-helpers"
  | "prefetch-preload-conflict"
  | "preload-async-defer-conflict"
  | "preload-fetchpriority-conflict"
  | "preload-missing-as"
  | "preload-not-modulepreload"
  | "redundant-dns-prefetch"
  | "robots-conflict"
  | "script-src-with-content"
  | "streamed-tag-hidden-from-bots"
  | "twitter-handle-missing-at"
  | "unresolved-template-param";
type HeadLimits = {
  "charset-not-early": { maxPosition: number };
  "meta-beyond-1mb": { maxBytes: number };
  "inline-script-size": { maxKB: number };
  "inline-style-size": { maxKB: number };
} & Record<
  | "too-many-fetchpriority-high"
  | "too-many-preconnects"
  | "too-many-prefetches"
  | "too-many-preloads",
  { max: number }
>;
type Severity = "warn" | "info" | "off";
export interface HeadOptions {
  /** The native validator honors limits for too-many-preloads and charset-not-early. */
  rules?: {
    [Key in HeadRule | SharedHeadRule | keyof HeadLimits]?:
      | Severity
      | (Key extends keyof HeadLimits
          ? readonly [Severity, HeadLimits[Key]]
          : never);
  };
}
export type HeadTagName =
  | "base"
  | "link"
  | "meta"
  | "noscript"
  | "script"
  | "style"
  | "title";
export interface HeadElement {
  tag: HeadTagName;
  attributes: Record<string, string>;
  size?: number;
  text?: string;
  weight: number;
}
export interface HeadIssue {
  rule: HeadRule;
  message: string;
  severity: "warn" | "info";
  element?: number;
}
export interface PageHead {
  elements: HeadElement[];
  issues: HeadIssue[];
}

// Cleanup, visibility and URLs
export interface CleanOptions extends Pick<ParseOptions, "encoding"> {
  url: string | URL;
  remove?: {
    scripts?: boolean;
    styles?: boolean;
    comments?: boolean;
    cookieConsent?: boolean;
    ariaHidden?: boolean;
    images?: boolean;
    classes?: boolean;
    ids?: boolean;
    meta?: boolean;
    linkTags?: boolean;
    hyphenation?: boolean;
  };
  links?: LinkFilter;
  context?: string;
}
export declare const consentSelectors: readonly string[];
export declare const cleanHtml: (
  input: HtmlInput,
  options: CleanOptions
) => Promise<string>;
export declare const hiddenFromReaders: (
  tag: string,
  attributes: Record<string, string>
) => boolean;
export declare const hidesContent: (
  tag: string,
  attributes: Record<string, string>
) => boolean;
export type LinkKind = "internal" | "external" | "special" | "anchor";
export declare const specialProtocol: (url: string) => string | undefined;
export declare const siteOf: (host: string) => string;
export declare const absoluteUrl: (url: string, base: URL) => string;
export declare const isResource: (url: string) => boolean;
export declare const linkKind: (
  href: string,
  resolved: string,
  base: URL
) => LinkKind;

// Styles and colors
export interface StyleSource {
  css: string;
  origin: string;
  element?: string;
}
export interface StyleDeclaration {
  property: string;
  value: string;
  selector: string;
  origin: string;
  atRules: string[];
  block: number;
}
export interface ReadCss {
  declarations: StyleDeclaration[];
  imports: string[];
}
export interface StyleVariable {
  name: string;
  definitions: {
    value: string;
    selector: string;
    origin: string;
  }[];
  color?: string;
  uses: number;
}
export interface ColorUse {
  property: string;
  color: string;
  alpha: number;
  selector: string;
  origin: string;
  variable?: string;
}
export interface FontUse {
  family: string;
  stack: string;
  selector: string;
  origin: string;
  variable?: string;
}
export interface FontFace {
  family: string;
  origin: string;
  weight?: string;
  style?: string;
  display?: string;
  src?: string;
}
export interface StyleMap {
  variables: StyleVariable[];
  colors: ColorUse[];
  fonts: FontUse[];
  fontFaces: FontFace[];
  imports: string[];
}
export declare const readDeclarations: (css: string, origin: string) => ReadCss;
export declare const readStyles: (sources: readonly StyleSource[]) => StyleMap;
export interface Rgb {
  r: number;
  g: number;
  b: number;
  alpha: number;
}
export declare const parseColor: (value: string) => Rgb | null;
export declare const toHex: (color: Rgb) => string;
export declare const colorsIn: (value: string) => Rgb[];
export declare const colorDistance: (first: Rgb, second: Rgb) => number;
