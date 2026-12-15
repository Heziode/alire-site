/**
 * Markdown rendering for BOTH the README and the manifest long-description (SPEC-DIGEST §6, D-J28, D-J30, L6). ONE processor factory
 * (makeProcessor, below): the same parse, rehype-raw, allow-list sanitize, forge-image rewrite, highlight and e-mail steps. A
 * long-description differs in one place only: when the release has no forge git origin `base` is null: a relative link loses its href and a relative image becomes its label as plain text (no commit to point at).
 * The rules themselves are described in the README section below.
 */
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import { visit } from 'unist-util-visit';
import { obfuscateEmails } from '../../scripts/lib/docs.mts';
import { README_BADGE_HOSTS, isImageHostAllowed } from './readme-forges.ts';
import { NEW_TAB_HINT, USER_REL_TOKENS, isExternalHref, siteOrigin as siteOriginOf } from './external-link.ts';
import { highlightCode, normalizeLanguageClass } from './highlight.ts';

export function rawHtmlAsText() {
  return (tree: any) => {
    visit(tree, 'html', (node: any) => {
      node.type = 'text';
    });
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// README rendering (increment 4, D-J28). The README is a Markdown document that may contain HTML:
//  - remark parses the Markdown, rehype-raw (parse5, a real HTML parser: no regex touches markup) parses the HTML in it;
//  - rehype-sanitize applies an explicit allow-list (readmeSchema below). A tag outside it is REMOVED, never escaped: its text
//    children stay (an unknown wrapper), except script/style/iframe/... whose content is dropped with them;
//  - href schemes http/https/mailto/relative only, img src https/relative only (checked on the entity-DECODED value);
//  - every id (headings get a GitHub-style slug first) and every in-page #fragment carries the `user-content-` prefix, `name` is
//    stripped, so nothing in a README can collide with an id of the page (banner, #readme, #install ...);
//  - relative links are resolved against the PINNED COMMIT (`base`, a blob URL prefix ending with "/") and must stay under it;
//  - images (readmeImages): absolute on a forge or badge host of src/lib/readme-forges.ts -> remote <img> (lazy, async, no-referrer);
//    any other absolute host -> a link (the image is not loaded); relative -> the forge's RAW URL at the pinned commit
//    (`imageBase`), refused when it leaves the repository; no raw URL known for the forge -> a link to the pinned file;
//  - task-list checkboxes become text (a disabled <input> without a label is an a11y defect).
// ---------------------------------------------------------------------------------------------------------------------
const USER_CONTENT = 'user-content-';
const HEADINGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'];
const REL_TOKENS = [...USER_REL_TOKENS];

/** Tags the sanitizer keeps. Anything else is removed (see the header comment). */
export const README_TAGS: readonly string[] = [
  'p', 'a', 'img', 'strong', 'em', 'code', 'pre', 'ul', 'ol', 'li', ...HEADINGS, 'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'blockquote', 'br', 'hr', 'span', 'div', 'sup', 'sub', 'figure', 'figcaption',
];
/** Elements removed together with everything inside them (their content is text that is never meant to be read). */
const README_STRIP = ['script', 'style', 'iframe', 'noscript', 'object', 'embed', 'svg', 'math', 'template', 'textarea'];

const readmeSchema = {
  tagNames: [...README_TAGS],
  strip: README_STRIP,
  attributes: {
    // `rel` is not here: readmeRel sets it on every link, whatever the author wrote. `id` (prefixed by `clobber`) is what in-page
    // links and footnotes point at; it stays only where those anchors live.
    a: ['href', 'id'],
    img: ['src', 'alt', 'width', 'height'], // loading / decoding / referrerpolicy are set by readmeImages, never taken from the author
    code: [['className', /^language-[a-z0-9+#-]+$/]], // the one `class` kept: the language of a code block (syntax highlighting)
    li: ['id'],
    ...Object.fromEntries(HEADINGS.map((h) => [h, ['id']])),
  },
  protocols: { href: ['http', 'https', 'mailto'], src: ['http', 'https'] },
  clobber: ['id', 'name'],
  clobberPrefix: USER_CONTENT,
  allowComments: false,
  allowDoctypes: false,
};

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

/** Empty `class` removed; an id may appear once per document: an author's anchor (`<a id="install">`) next to a heading of the same slug keeps the first, the later element loses its id. */
function uniqueIds() {
  return (tree: any) => {
    const seen = new Set<string>();
    visit(tree, 'element', (node: any) => {
      // sanitize leaves `class=""` when no class of a <code> was a language-* one
      if (Array.isArray(node.properties?.className) && node.properties.className.length === 0) delete node.properties.className;
      const id = node.properties?.id;
      if (typeof id !== 'string') return;
      if (seen.has(id)) delete node.properties.id;
      else seen.add(id);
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

function pinRelativeLinks(base: string | null) {
  return (tree: any) => {
    visit(tree, 'element', (node: any) => {
      const v = node.tagName === 'a' && node.properties?.href;
      if (typeof v !== 'string' || v.startsWith('#') || SCHEME.test(v)) return;
      const to = base === null ? null : pinnedUrl(v, base);
      if (to) node.properties.href = to;
      else delete node.properties.href;
    });
  };
}

/**
 * A relative path AS WRITTEN (before any URL normalization) whose meaning a URL parser would change behind our back: a segment that is
 * not literally `.`/`..` but decodes (once) to one (`%2e%2e`, `%2E%2E`, `.%2e`, `%2e.`), a segment that decodes to a slash or backslash
 * (`%2f`, `%5c`), a literal backslash, or malformed percent-encoding. Literal `./` and `../` are ordinary relative syntax (resolved by
 * pinnedUrl, refused when they leave the repository).
 */
export function hidesTraversal(src: string): boolean {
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

/** Task-list checkboxes (GFM, or a raw <input type=checkbox>) become text. Runs BEFORE sanitize, which would drop the <input> silently. */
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

const DIMENSION = /^\d{1,5}$/;
const text = (value: string) => ({ type: 'text', value });
const link = (href: string, label: string) => ({ type: 'element', tagName: 'a', properties: { href, rel: REL_TOKENS }, children: [text(label)] });

/**
 * Decides what each <img> of the (already sanitized) tree becomes; see the header comment for the rules. An image inside a link never
 * becomes a second link (links cannot nest): its label is text. An image whose alt is empty inside a link would leave the link without an
 * accessible name: it gets the label "image". Runs after sanitize, so `src` is already scheme-checked; the attributes written here are
 * ours, never the author's.
 */
function readmeImages(base: string | null, imageBase: string | null) {
  const resolve = (img: any, inLink: boolean): any => {
    const p = img.properties ?? {};
    const alt = typeof p.alt === 'string' ? p.alt : '';
    const label = alt.trim() === '' ? 'image' : alt.trim();
    const asLink = (href: string) => (inLink ? text(label) : link(href, label));
    const dropped = () => text(alt.trim());
    const show = (src: string) => {
      // Deliberate owner decision (2026-12-09): badges stay hot-linked from the allowlisted hosts; visitor IP exposed to badge hosts is accepted.
      const props: Record<string, unknown> = { src, alt: inLink && alt.trim() === '' ? 'image' : alt, loading: 'lazy', decoding: 'async', referrerPolicy: 'no-referrer' };
      for (const k of ['width', 'height']) if (DIMENSION.test(String(p[k] ?? ''))) props[k] = String(p[k]);
      return { type: 'element', tagName: 'img', properties: props, children: [] };
    };
    const src = typeof p.src === 'string' ? p.src.trim() : '';
    if (src === '') return dropped(); // no usable src (a data: / javascript: URL was removed by the sanitizer)
    if (SCHEME.test(src) || src.startsWith('//')) {
      const abs = src.startsWith('//') ? `https:${src}` : src; // a scheme-relative reference is https on this site
      let u: URL;
      try { u = new URL(abs); } catch { return dropped(); }
      // an old http:// badge URL (http://img.shields.io/...) is upgraded: badge services serve the same image over https
      if (u.protocol === 'http:' && README_BADGE_HOSTS.includes(u.hostname)) u.protocol = 'https:';
      if (u.protocol === 'https:' && u.username === '' && u.password === '' && u.port === '' && isImageHostAllowed(u.hostname)) return show(u.href);
      return asLink(abs);
    }
    if (hidesTraversal(src)) return dropped();
    if (imageBase === null) {
      if (base === null) return text(label); // no forge origin: a relative path points nowhere; the label stays
      const pinned = pinnedUrl(src, base);
      return pinned ? asLink(pinned) : dropped();
    }
    const raw = pinnedUrl(src, imageBase);
    return raw ? show(raw) : dropped();
  };
  const walk = (node: any, inLink: boolean) => {
    if (!node.children) return;
    node.children = node.children.map((child: any) => {
      if (child.type === 'element' && child.tagName === 'img') return resolve(child, inLink);
      walk(child, inLink || (child.type === 'element' && child.tagName === 'a'));
      return child;
    });
  };
  return (tree: any) => walk(tree, false);
}

/** A link that still has an absolute http(s) href once every other step has run (an href holding an address was removed by obfuscateEmails)
 * opens in a new tab and carries the visually hidden "(opens in a new tab)" hint (owner feedback 2026-12-09 #2, src/lib/external-link.ts).
 * In-page #fragments and absolute links to the site's own origin (SITE_URL) stay in the tab. The author's own `target` never survives
 * the sanitizer: this one is ours. */
function externalLinks() {
  const siteOrigin = siteOriginOf(process.env.SITE_URL);
  return (tree: any) => {
    visit(tree, 'element', (node: any) => {
      if (node.tagName !== 'a' || typeof node.properties?.href !== 'string' || !isExternalHref(node.properties.href, siteOrigin)) return;
      node.properties.target = '_blank';
      node.children = [...(node.children ?? []), { type: 'element', tagName: 'span', properties: { className: ['sr-only'], dataNewTabHint: '' }, children: [text(NEW_TAB_HINT)] }];
    });
  };
}

/**
 * A block that scrolls sideways (a code block, a wide table: overflow-x in global.css) takes the keyboard and has a name, so a reader without
 * a pointer can read it (axe scrollable-region-focusable; WCAG 2.1.1, 1.3.1). Set after the sanitizer: the allow-list does not keep these.
 */
function focusableScrollers() {
  return (tree: any) => {
    const walk = (n: any) => {
      if (n.type === 'element' && (n.tagName === 'pre' || n.tagName === 'table')) {
        n.properties = { ...(n.properties ?? {}), tabIndex: 0, ariaLabel: n.tagName === 'pre' ? 'Code block, scrollable' : 'Table, scrollable' };
      }
      for (const c of n.children ?? []) walk(c);
    };
    walk(tree);
  };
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

interface ProcessorOptions {
  /** pinned-commit blob URL prefix, or null (no forge git origin: relative links lose their href, relative images become text) */
  base: string | null;
  imageBase: string | null;
  unknown?: Map<string, number>;
}

/** The ONE processor behind both renderers (README and long-description). */
function makeProcessor({ base, imageBase, unknown }: ProcessorOptions) {
  return unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkRehype, { allowDangerousHtml: true, clobberPrefix: '' })
    .use(rehypeRaw)
    .use(checkboxesAsText)
    .use(headingIds) // README and long-description alike (the crate-page Sections menu links to them, D-UX2)
    .use(normalizeLanguageClass, { unknown })
    .use(rehypeSanitize, readmeSchema)
  .use(focusableScrollers)
    .use(uniqueIds)
    .use(highlightCode, { unknown })
    .use(prefixFragments)
    .use(pinRelativeLinks, base)
    .use(readmeImages, base, imageBase)
    .use(readmeRel)
    .use(obfuscateEmails)
    .use(externalLinks)
    .use(rehypeStringify);
}

/**
 * A README written in Markdown -> sanitized HTML. `base`: pinned-commit blob URL prefix ("https://github.com/o/r/blob/<sha>/").
 * `imageBase`: the forge's raw-file prefix at the same commit (rawImageBase, src/lib/readme-forges.ts), or null: relative images then
 * stay links to the pinned file.
 * `unknown`: receives the count of each code-fence language that has no grammar (src/lib/highlight.ts); those blocks stay plain.
 */
export function renderReadmeMarkdown(src: string, base: string, imageBase: string | null = null, unknown?: Map<string, number>): string {
  return String(makeProcessor({ base, imageBase, unknown }).processSync(src));
}

/**
 * A manifest long-description -> sanitized HTML, through the same processor as the README (D-J28 / D-J30 apply unchanged).
 * `pinned`: the release's pinned-commit bases (pinnedBases, scripts/lib/readme.mts) when it has a forge git origin; without it relative
 * links and images cannot point anywhere and are dropped to their label.
 */
export function renderMarkdown(src: string, pinned: { base: string; imageBase: string | null } | null = null): string {
  return String(makeProcessor({ base: pinned?.base ?? null, imageBase: pinned?.imageBase ?? null }).processSync(src));
}

const textProcessor = unified().use(obfuscateEmails).use(rehypeStringify);
/** A README that is not Markdown (.rst, .txt, no extension): escaped preformatted text, nothing interpreted. */
export function renderReadmeText(src: string): string {
  const tree = { type: 'root', children: [{ type: 'element', tagName: 'pre', properties: { className: ['readme-text'] }, children: [{ type: 'element', tagName: 'code', properties: {}, children: [{ type: 'text', value: src }] }] }] };
  return String(textProcessor.stringify(textProcessor.runSync(tree as any) as any));
}
