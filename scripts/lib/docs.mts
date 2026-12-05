// Alire user documentation -> HTML (the /docs/ section). Pure functions; scripts/build-docs.mts does the I/O.
// Legacy contract (Jekyll + kramdown): /docs/ is ONE page that concatenates INDEX_ORDER with a TOC; heading ids are
// kramdown's auto ids. We keep that page and add one page per doc/**/*.md (/docs/<name>.html) for the files the
// legacy index never included. Rendering reuses the sanitized remark/rehype pipeline of src/lib/markdown.ts.
import { posix } from 'node:path';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import { visit } from 'unist-util-visit';
import { rawHtmlAsText } from '../../src/lib/markdown.ts';

/** Sections of the legacy /docs/ page, in order (alire.ada.dev docs/index.md `include_relative` list). */
export const INDEX_ORDER = ['introduction', 'getting-started', 'toolchains', 'publishing', 'catalog-format-spec', 'settings', 'policies', 'user-changes'];

export interface Heading { depth: number; id: string; text: string }
export interface RenderResult {
  html: string;
  headings: (Heading & { slug: string })[];
  warnings: string[];
  imagesReplaced: number;
  /** internal links with a fragment: [page-relative target slug or '' for the index, fragment] */
  fragmentLinks: { from: string; target: string; hash: string }[];
}

/** kramdown (2.x) basic_generate_id + dedupe: strip leading non-letters, keep [a-zA-Z0-9 -], spaces -> '-', lowercase. */
export function kramdownId(text: string, used: Map<string, number>): string {
  // kramdown's typographic pass turns -- / --- / ... into non-ASCII symbols before the id is cut: they vanish from the id
  // (not inside a closed code span, where kramdown leaves the text alone)
  const typo = text.split(/(`[^`]*`)/).map((seg, i) => (i % 2 ? seg : seg.replace(/-{2,3}|\.\.\./g, ''))).join('');
  let id = typo.replace(/^[^a-zA-Z]+/, '').replace(/[^a-zA-Z0-9 -]/g, '').replace(/ /g, '-').toLowerCase();
  if (id === '') id = 'section';
  const seen = used.get(id);
  if (seen === undefined) { used.set(id, 0); return id; }
  used.set(id, seen + 1);
  return `${id}-${seen + 1}`;
}

function nodeText(n: any): string {
  if (typeof n.value === 'string') return n.value;
  return (n.children ?? []).map(nodeText).join('');
}

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
/** Anti-harvesting friction (NOT security, same spirit as scripts/lib/obfuscate.mts): '@' as an entity; renders identically. */
export const maskEmails = (html: string) => html.replace(EMAIL, (m) => m.replace('@', '&#64;'));

const schema = { ...defaultSchema, clobber: [], clobberPrefix: '' } as typeof defaultSchema; // keep kramdown ids verbatim

export interface Section { slug: string; source: string }
export interface Ctx {
  /** every page slug ('AEPs/aep-0001') */
  pages: Set<string>;
  /** non-md files under doc/ (relative paths), copied verbatim to /docs/ */
  assets: Set<string>;
}

/**
 * Render one or several sections as one document. `index` = the legacy single page (sections concatenated, ids deduped
 * across all of them, headings demoted one level under the page's own <h1>, links between sections become fragments).
 */
export function renderDocument(sections: Section[], ctx: Ctx, opts: { index: boolean; demote?: boolean; firstIds?: Map<string, string> }): RenderResult {
  const sep = '\n\n';
  const source = sections.map((s) => s.source).join(sep);
  const starts: { slug: string; at: number }[] = [];
  let off = 0;
  for (const s of sections) { starts.push({ slug: s.slug, at: off }); off += s.source.length + sep.length; }
  const sectionOf = (offset: number) => { let cur = starts[0]!.slug; for (const s of starts) if (s.at <= offset) cur = s.slug; return cur; };
  const inDoc = new Set(sections.map((s) => s.slug));

  const warnings: string[] = [];
  const headings: (Heading & { slug: string })[] = [];
  const fragmentLinks: RenderResult['fragmentLinks'] = [];
  let imagesReplaced = 0;
  const used = new Map<string, number>();

  const rewrite = (url: string, from: string): string => {
    if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('/') || url.startsWith('#') || url === '') return url;
    const m = /^([^#?]*)(\?[^#]*)?(#.*)?$/.exec(url)!;
    const path = m[1]!, query = m[2] ?? '', hash = m[3] ?? '';
    const joined = posix.normalize(posix.join(posix.dirname(from), path));
    const rel = (t: string) => posix.relative(opts.index ? '.' : posix.dirname(from), t) || '.';
    if (ctx.assets.has(joined)) return rel(joined) + query + hash;
    const slug = joined.replace(/\.md$/, '');
    if (!ctx.pages.has(slug)) { warnings.push(`${from}: link to unknown page '${url}'`); return url; }
    if (hash) fragmentLinks.push({ from, target: slug, hash: hash.slice(1) });
    if (opts.index && inDoc.has(slug)) {
      const frag = hash ? hash : opts.firstIds?.get(slug) ? `#${opts.firstIds.get(slug)}` : '';
      return frag || './';
    }
    return `${rel(slug)}.html${query}${hash}`;
  };

  const remarkDocs = () => (tree: any) => {
    visit(tree, 'heading', (node: any) => {
      const kids = node.children ?? [];
      const a = kids[0]?.position?.start?.offset, b = kids[kids.length - 1]?.position?.end?.offset;
      const raw = a !== undefined && b !== undefined ? source.slice(a, b) : nodeText(node);
      const id = kramdownId(raw, used);
      node.data = { ...(node.data ?? {}), hProperties: { id } };
      headings.push({ depth: node.depth, id, text: nodeText(node).trim(), slug: sectionOf(node.position.start.offset) });
    });
    visit(tree, ['link', 'definition'], (node: any) => {
      if (typeof node.url === 'string') node.url = rewrite(node.url, sectionOf(node.position?.start?.offset ?? 0));
    });
    // Off-origin images (shields.io badges) are not loaded: no third-party requests. Replaced by their alt text.
    visit(tree, 'image', (node: any, i: number | undefined, parent: any) => {
      if (!/^(https?:)?\/\//i.test(node.url) || i === undefined || !parent) return;
      imagesReplaced++;
      const label = { type: 'text', value: node.alt || 'image' };
      parent.children[i] = parent.type === 'link' ? label : { type: 'link', url: node.url, children: [label] };
    });
  };

  const demote = () => (tree: any) => {
    if (!(opts.demote ?? opts.index)) return;
    visit(tree, 'element', (n: any) => {
      const m = /^h([1-6])$/.exec(n.tagName);
      if (m) n.tagName = `h${Math.min(6, Number(m[1]) + 1)}`;
    });
  };

  // scrollable code blocks must be keyboard-reachable (WCAG 2.1.1; axe scrollable-region-focusable)
  const focusablePre = () => (tree: any) => {
    visit(tree, 'element', (n: any) => { if (n.tagName === 'pre') n.properties = { ...n.properties, tabIndex: 0 }; });
  };

  const parser = unified().use(remarkParse).use(remarkGfm);
  const tree = parser.parse(source);
  const proc = unified()
    .use(remarkGfm)
    .use(rawHtmlAsText)
    .use(remarkDocs)
    .use(remarkRehype)
    .use(rehypeSanitize, schema)
    .use(demote)
    .use(focusablePre)
    .use(rehypeStringify);
  const out = proc.stringify(proc.runSync(tree) as any);
  return { html: maskEmails(String(out)), headings, warnings, imagesReplaced, fragmentLinks };
}

/** First heading id per section (for index links that carry no fragment): from a first render of the index. */
export function firstIdsOf(headings: { id: string; slug: string }[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const h of headings) if (!m.has(h.slug)) m.set(h.slug, h.id);
  return m;
}

/** "AEP 1: Sample ..." from the `AEP:` and `Title:` lines of an AEP header block; null when absent. */
export function aepTitle(source: string): string | null {
  const n = /^\s*AEP:\s*(\d+)\s*$/m.exec(source)?.[1];
  const t = /^\s*Title:\s*(.+?)\s*$/m.exec(source)?.[1];
  return n && t ? `AEP ${n}: ${t}` : null;
}
