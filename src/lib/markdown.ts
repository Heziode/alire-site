/**
 * Long-description rendering (SPEC-DIGEST §6). Used by src/pages/crates/[name].astro.
 * - Plain Markdown (GFM) → HTML. Never MDX, never evaluated as a template/component.
 * - Literal-content invariant: raw HTML in the source (`<script>`, `<Foo/>`) is turned into TEXT,
 *   so it shows literally; `{{ x }}` / `{% %}` are plain text for this pipeline.
 * - Output passes rehype-sanitize (GitHub schema: drops javascript:/data: URLs, event handlers).
 * - User links get rel="nofollow ugc noopener noreferrer".
 * - E-mail addresses never reach the output in plaintext: obfuscateEmails (scripts/lib/docs.mts) runs after sanitize.
 * - No off-origin <img> is ever emitted (tools/check-third-party.mjs; no visitor tracking): an absolute or
 *   protocol-relative image becomes a plain link to it, its alt text (or "image") as the label. An image that is
 *   itself inside a link becomes plain text (links cannot nest). Images without a usable src are dropped to their alt
 *   text. Relative images stay (same-origin).
 */
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import { visit } from 'unist-util-visit';
import { obfuscateEmails } from '../../scripts/lib/docs.mts';

export function rawHtmlAsText() {
  return (tree: any) => {
    visit(tree, 'html', (node: any) => {
      node.type = 'text';
    });
  };
}

function userLinkRel() {
  return (tree: any) => {
    visit(tree, 'element', (node: any) => {
      if (node.tagName === 'a' && node.properties?.href) {
        node.properties.rel = ['nofollow', 'ugc', 'noopener', 'noreferrer'];
      }
      // Demote headings so the page keeps a single <h1> and a sane outline (h3+).
      const m = /^h([1-6])$/.exec(node.tagName);
      if (m) node.tagName = `h${Math.min(6, Number(m[1]) + 2)}`;
    });
  };
}

const OFF_ORIGIN = /^\s*(?:[a-z][a-z0-9+.-]*:)?\/\//i;
const textOf = (img: any) => (typeof img.properties?.alt === 'string' && img.properties.alt.trim() !== '' ? img.properties.alt.trim() : 'image');

/** Remote images become links; see the header comment. Runs after sanitize, so `src` is already scheme-checked. */
function remoteImagesAsLinks() {
  const walk = (node: any, inLink: boolean) => {
    if (!node.children) return;
    node.children = node.children.map((child: any) => {
      if (child.type === 'element' && child.tagName === 'img') {
        const src = child.properties?.src;
        if (typeof src !== 'string' || src.trim() === '') return { type: 'text', value: textOf(child) === 'image' ? '' : textOf(child) };
        if (OFF_ORIGIN.test(src)) {
          const label = { type: 'text', value: textOf(child) };
          if (inLink) return label;
          return { type: 'element', tagName: 'a', properties: { href: src, rel: ['nofollow', 'ugc', 'noopener', 'noreferrer'] }, children: [label] };
        }
        return child;
      }
      walk(child, inLink || (child.type === 'element' && child.tagName === 'a'));
      return child;
    });
  };
  return (tree: any) => walk(tree, false);
}

const processor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(rawHtmlAsText)
  .use(remarkRehype)
  .use(rehypeSanitize)
  .use(userLinkRel)
  .use(remoteImagesAsLinks)
  .use(obfuscateEmails)
  .use(rehypeStringify);

export function renderMarkdown(src: string): string {
  return String(processor.processSync(src));
}

// ---------------------------------------------------------------------------------------------------------------------
// README rendering (increment 4). Same stack as above, no new dependency, stricter in four ways:
//  - href schemes http/https/mailto/relative only (checked by rehype-sanitize on the entity-DECODED value);
//  - every id (headings get a GitHub-style slug first) and every in-page #fragment carries the `user-content-` prefix, `name` is
//    stripped, so nothing in a README can collide with an id of the page (banner, #readme, #install ...);
//  - relative links are resolved against the PINNED COMMIT (`base`, a blob URL prefix ending with "/") and must stay under it;
//    a relative image becomes a link to the pinned file, UNLESS the data step holds a validated copy of it (`images`: pinned URL ->
//    self-hosted asset): then it is an <img> of the site's own origin. No <img> ever leaves the origin (tools/check-third-party.mjs);
//  - task-list checkboxes become text (a disabled <input> without a label is an a11y defect).
// ---------------------------------------------------------------------------------------------------------------------
const USER_CONTENT = 'user-content-';
const readmeSchema = { ...defaultSchema, protocols: { ...defaultSchema.protocols, href: ['http', 'https', 'mailto'] } };
const REL_TOKENS = ['nofollow', 'ugc', 'noopener', 'noreferrer'];

function textContent(n: any): string {
  return typeof n.value === 'string' ? n.value : (n.children ?? []).map(textContent).join('');
}

/** GitHub-style heading slug, deduplicated per document. Runs before sanitize, which adds the user-content- prefix. */
function headingIds() {
  return (tree: any) => {
    const used = new Map<string, number>();
    visit(tree, 'element', (node: any) => {
      if (!/^h[1-6]$/.test(node.tagName) || node.properties?.id) return;
      let slug = textContent(node).toLowerCase().replace(/[^\p{L}\p{N}\p{M}_ -]/gu, '').trim().replace(/ /g, '-');
      if (slug === '') slug = 'section';
      const n = used.get(slug);
      used.set(slug, (n ?? 0) + 1);
      node.properties = { ...node.properties, id: n === undefined ? slug : `${slug}-${n}` };
    });
  };
}

/** In-page links point at the prefixed ids (sanitize prefixed the ids, not the hrefs). */
function prefixFragments() {
  return (tree: any) => {
    visit(tree, 'element', (node: any) => {
      const h = node.properties?.href;
      if (node.tagName === 'a' && typeof h === 'string' && h.startsWith('#') && !h.startsWith(`#${USER_CONTENT}`)) node.properties.href = `#${USER_CONTENT}${h.slice(1).toLowerCase()}`;
    });
  };
}

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
/** A relative reference resolved under the pinned-commit prefix `base`, or null when it would leave it (../../x, //host, \\host). */
export function pinnedUrl(href: string, base: string): string | null {
  if (href.startsWith('//')) return null;
  try {
    const root = new URL(base);
    const target = new URL(href.startsWith('/') ? `.${href}` : href, root);
    return target.href.startsWith(root.href) ? target.href : null;
  } catch {
    return null;
  }
}

function pinRelativeUrls(base: string) {
  return (tree: any) => {
    visit(tree, 'element', (node: any) => {
      const p = node.properties;
      if (!p) return;
      const key = node.tagName === 'a' ? 'href' : node.tagName === 'img' ? 'src' : null;
      const v = key && p[key];
      if (typeof v !== 'string' || v.startsWith('#') || SCHEME.test(v)) return;
      const to = pinnedUrl(v, base);
      if (to) p[key!] = to;
      else delete p[key!];
    });
  };
}

/**
 * Marks the <img> nodes whose Markdown reference was RELATIVE as the author wrote it (`a.png`, `./a.png`, `docs/a.png`, `../a.png`), BEFORE
 * pinRelativeUrls rewrites every src: afterwards an absolute `https://github.com/o/r/blob/<commit>/a.png` and a relative path look alike, and a
 * root-absolute `/a.png` has become a repo path. Only marked images are ever fetched or inlined; absolute (any scheme, `//host`, `/path`,
 * backslash) references stay what they were: links.
 */
function markRelativeImages(relative: WeakSet<object>, unsafe: WeakMap<object, string>) {
  return (tree: any) => {
    visit(tree, 'element', (node: any) => {
      const v = node.tagName === 'img' ? node.properties?.src : null;
      if (typeof v !== 'string' || v.trim() === '' || /^\s*[/\\#]/.test(v) || SCHEME.test(v.trim())) return;
      if (hidesTraversal(v)) unsafe.set(node, v);
      else relative.add(node);
    });
  };
}

/**
 * A relative path AS WRITTEN (before any URL normalization) whose meaning a URL parser would change behind our back: a segment that is
 * not literally `.`/`..` but decodes (once) to one (`%2e%2e`, `%2E%2E`, `.%2e`, `%2e.`), a segment that decodes to a slash or backslash
 * (`%2f`, `%5c`), a literal backslash, or malformed percent-encoding. Literal `./` and `../` are ordinary relative syntax (resolved by
 * pinnedUrl, refused when they leave the repository). Only the path is checked: a query or fragment is refused later (imagePathOf).
 */
function hidesTraversal(src: string): boolean {
  const path = src.replace(/[?#].*$/s, '');
  if (path.includes('\\')) return true;
  for (const seg of path.split('/')) {
    if (seg === '.' || seg === '..') continue;
    let d: string;
    try { d = decodeURIComponent(seg); } catch { return true; }
    if (d === '.' || d === '..' || /[/\\]/.test(d)) return true;
  }
  return false;
}

function checkboxesAsText() {
  return (tree: any) => {
    const walk = (parent: any) => {
      if (!Array.isArray(parent.children)) return;
      parent.children = parent.children.map((c: any) => {
        if (c.type === 'element' && c.tagName === 'input' && c.properties?.type === 'checkbox') return { type: 'text', value: c.properties.checked ? '[x]' : '[ ]' };
        walk(c);
        return c;
      });
    };
    walk(tree);
  };
}

/** A validated, self-hosted copy of a README image (scripts/lib/readme-images.mts); `src` is a root-absolute path of this site. */
export interface ReadmeImageAsset { src: string; width: number | null; height: number | null }

/**
 * Relative images that have a self-hosted copy become <img> (alt from the Markdown: empty = decorative, lazy, async decoding,
 * width/height when known). Every pinned image URL met is added to `refs` (document order, once), so the data step knows what to
 * fetch. Runs after sanitize: these attributes are ours, never the author's. An image whose alt is empty inside a link would leave
 * the link without an accessible name: it gets the label "image" (the one a linked remote image gets, remoteImagesAsLinks).
 */
function inlineImages(base: string, images: Readonly<Record<string, ReadmeImageAsset>> | undefined, refs: Set<string>, relative: WeakSet<object>, unsafe: WeakMap<object, string>) {
  const walk = (node: any, inLink: boolean) => {
    for (const child of node.children ?? []) {
      if (child.type !== 'element') continue;
      if (child.tagName === 'img') {
        // a traversal hidden by encoding: reported to the data step AS WRITTEN (un-normalized, so imagePathOf refuses it: bad_path, no
        // request) and never inlined, whatever copies exist; it keeps the link rendering of an image without a copy
        const raw = unsafe.get(child);
        if (raw !== undefined) { refs.add(base + raw); continue; }
        const src = child.properties?.src;
        if (typeof src !== 'string' || !src.startsWith(base) || !relative.has(child)) continue;
        refs.add(src);
        const asset = images && Object.hasOwn(images, src) ? images[src]! : undefined;
        const alt = typeof child.properties.alt === 'string' ? child.properties.alt : '';
        if (!asset) continue;
        const props: Record<string, unknown> = { src: asset.src, alt: inLink && alt.trim() === '' ? 'image' : alt, loading: 'lazy', decoding: 'async', dataReadmeAsset: '' };
        if (asset.width && asset.height) { props.width = asset.width; props.height = asset.height; }
        if (typeof child.properties.title === 'string') props.title = child.properties.title;
        child.properties = props;
        continue;
      }
      walk(child, inLink || child.tagName === 'a');
    }
  };
  return (tree: any) => walk(tree, false);
}

function readmeRel() {
  return (tree: any) => {
    visit(tree, 'element', (node: any) => {
      if (node.tagName === 'a' && node.properties?.href) node.properties.rel = REL_TOKENS;
      const m = /^h([1-6])$/.exec(node.tagName);
      if (m) node.tagName = `h${Math.min(6, Number(m[1]) + 2)}`;
    });
  };
}

function makeReadmeProcessor(base: string, images: Readonly<Record<string, ReadmeImageAsset>> | undefined, refs: Set<string>) {
  const relative = new WeakSet<object>();
  const unsafe = new WeakMap<object, string>();
  return unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(rawHtmlAsText)
    .use(remarkRehype, { clobberPrefix: '' })
    .use(headingIds)
    .use(rehypeSanitize, readmeSchema)
    .use(prefixFragments)
    .use(markRelativeImages, relative, unsafe)
    .use(pinRelativeUrls, base)
    .use(checkboxesAsText)
    .use(inlineImages, base, images, refs, relative, unsafe)
    .use(remoteImagesAsLinks)
    .use(readmeRel)
    .use(obfuscateEmails)
    .use(rehypeStringify);
}

/** A README written in Markdown -> sanitized HTML. `base`: pinned-commit blob URL prefix ("https://github.com/o/r/blob/<sha>/"). */
export function renderReadmeMarkdown(src: string, base: string): string {
  return renderReadmeMarkdownFull(src, base).html;
}

/** Same, with the self-hosted copies of the relative images (`images`, keyed by pinned URL) and the pinned image URLs met (`refs`). */
export function renderReadmeMarkdownFull(src: string, base: string, images?: Readonly<Record<string, ReadmeImageAsset>>): { html: string; refs: string[] } {
  const refs = new Set<string>();
  const html = String(makeReadmeProcessor(base, images, refs).processSync(src));
  return { html, refs: [...refs] };
}

const textProcessor = unified().use(obfuscateEmails).use(rehypeStringify);
/** A README that is not Markdown (.rst, .txt, no extension): escaped preformatted text, nothing interpreted. */
export function renderReadmeText(src: string): string {
  const tree = { type: 'root', children: [{ type: 'element', tagName: 'pre', properties: { className: ['readme-text'] }, children: [{ type: 'element', tagName: 'code', properties: {}, children: [{ type: 'text', value: src }] }] }] };
  return String(textProcessor.stringify(textProcessor.runSync(tree as any) as any));
}
